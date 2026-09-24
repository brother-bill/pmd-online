import { BALANCE } from '../../config/balance.config';
import { resetGameplayRng, seedGameplayRng, setGameplayRng } from '../dungeon/rng';
import {
    COUNTER_PULL_3D,
    type Fish3dTier,
    FishingMachine3d,
    type FishingMachine3dConfig,
    type FishingSnapshot3d,
    type RodPull3d,
    drawsPerCast3d,
    fishingMachine3dConfig,
    resolveTimingWindowScale,
    timingMarker,
    timingWindowMs,
    timingZoneHalf,
} from './fishing-machine-3d';

const flat = (n: number): Record<Fish3dTier, number> => ({
    junk: n,
    common: n,
    uncommon: n,
    rare: n,
    veryRare: n,
    legendary: n,
});

/**
 * Small round numbers — the machine is pure time-stepping, so ms are free.
 * Wait 100..200, a 1s swim segment, 2s of correct hold to finish the
 * wrangle, 1.25s of wrong hold to snap it, a 1s sweep with a 0.2 zone
 * (marker in [0.4, 0.6] = 400..600ms into a sweep).
 */
function cfg(overrides: Partial<FishingMachine3dConfig> = {}): FishingMachine3dConfig {
    return {
        waitMinMs: 100,
        waitMaxMs: 200,
        strikeWindowMs: 70,
        wrangleSegments: 4,
        wrangleSegmentMs: flat(1_000),
        wrangleGainPerSec: 0.5,
        wrangleTensionPerSec: 0.8,
        wrangleSlackPerSec: 0.1,
        timingReps: { junk: 1, common: 1, uncommon: 2, rare: 3, veryRare: 4, legendary: 5 },
        timingSweepMs: flat(1_000),
        timingZoneFraction: flat(0.2),
        timingMaxMisses: 2,
        patient: false,
        simpleReel: false,
        timingWindowScale: 1,
        ...overrides,
    };
}

/** Draw values that `pick(['left', 'right', 'away'])` maps to each direction. */
const LEFT = 0.1;
const RIGHT = 0.5;
const AWAY = 0.9;

/** Feed the stream exactly these draws, then fail loudly on an extra one. */
function scriptDraws(draws: number[]): () => number {
    const queue = [...draws];
    let taken = 0;
    setGameplayRng(() => {
        taken++;
        const next = queue.shift();
        if (next === undefined) throw new Error(`unexpected draw #${taken}`);
        return next;
    });
    return () => taken;
}

/** Drive wait → bite and strike at the bite's first tick. Returns the strike time. */
function strike(machine: FishingMachine3d, tier: Fish3dTier = 'common'): number {
    let t = 0;
    for (; t < 1_000; t += 10) {
        if (machine.tick(t) === 'bite') break;
    }
    expect(machine.tick(t)).toBe('bite');
    machine.setTier(tier);
    machine.press(t);
    return t;
}

/** Hold the counter-pull to whatever the fish does until the wrangle ends. */
function winWrangle(machine: FishingMachine3d, fromMs: number, stepMs = 10): number {
    let t = fromMs;
    for (; t < fromMs + 60_000; t += stepMs) {
        const phase = machine.tick(t);
        if (phase !== 'wrangle') return t;
        const swim = machine.snapshot().swim;
        const want = swim ? COUNTER_PULL_3D[swim] : null;
        if (machine.snapshot().pull !== want) machine.setPull(want, t);
    }
    throw new Error('wrangle never ended');
}

/** Stop the marker at the centre of the zone (half a sweep after it restarted). */
function hitCentre(machine: FishingMachine3d, sweepStartMs: number, sweepMs = 1_000): number {
    const t = sweepStartMs + sweepMs / 2;
    machine.press(t);
    return t;
}

describe('fishing machine 3D (doc 44 §2)', () => {
    beforeEach(() => seedGameplayRng(0x3df15));
    afterEach(() => resetGameplayRng());

    describe('fixed draw count (§2.1)', () => {
        it('draws 1 wait + wrangleSegments directions at the cast, and nothing else', () => {
            let draws = 0;
            setGameplayRng(() => {
                draws++;
                return 0.5;
            });
            const machine = new FishingMachine3d(cfg(), 0);
            expect(draws).toBe(1 + cfg().wrangleSegments);
            expect(drawsPerCast3d(cfg())).toBe(draws);

            // A whole reel — strike, wrangle, a miss, the hits — draws nothing more.
            const start = strike(machine, 'rare');
            const end = winWrangle(machine, start);
            expect(machine.tick(end)).toBe('timing');
            machine.press(end + 100);
            let sweep = end + 100;
            while (machine.snapshot().phase === 'timing') sweep = hitCentre(machine, sweep);
            expect(machine.snapshot().phase).toBe('landed');
            expect(draws).toBe(drawsPerCast3d(cfg()));
        });

        it('is the same count under every setting and every segment count', () => {
            for (const overrides of [
                { simpleReel: true },
                { patient: true },
                { timingWindowScale: 2 },
                { wrangleSegments: 9 },
                { wrangleSegments: 0 },
            ]) {
                let draws = 0;
                setGameplayRng(() => {
                    draws++;
                    return 0.5;
                });
                new FishingMachine3d(cfg(overrides), 0);
                expect(draws).toBe(drawsPerCast3d(cfg(overrides)));
            }
        });

        it('pre-draws the swim script in draw order, one pick per segment', () => {
            const taken = scriptDraws([0, LEFT, AWAY, RIGHT, LEFT]);
            const machine = new FishingMachine3d(cfg(), 0);
            expect(taken()).toBe(5);
            expect(machine.script).toEqual(['left', 'away', 'right', 'left']);
        });

        it('the BALANCE build draws 1 + fish3dWrangleSegments', () => {
            const built = fishingMachine3dConfig({
                patient: false,
                simpleReel: false,
                timingWindowScale: 1,
            });
            expect(drawsPerCast3d(built)).toBe(1 + BALANCE.fish3dWrangleSegments);
        });
    });

    describe('cast → bite → strike', () => {
        it('bites within the configured wait window', () => {
            const machine = new FishingMachine3d(cfg(), 0);
            expect(machine.tick(99)).toBe('wait');
            expect(machine.tick(201)).toBe('bite');
        });

        it('an early press during the wait does nothing', () => {
            const machine = new FishingMachine3d(cfg(), 0);
            expect(machine.press(50)).toBe('wait');
            expect(machine.tick(201)).toBe('bite');
        });

        it('misses when the strike window lapses', () => {
            const machine = new FishingMachine3d(cfg(), 0);
            machine.tick(250);
            expect(machine.tick(250 + 71)).toBe('missed');
            expect(machine.press(400)).toBe('missed');
        });

        it('Patient fishing holds the strike open until the press — no timer', () => {
            const machine = new FishingMachine3d(cfg({ patient: true }), 0);
            machine.tick(250);
            expect(machine.tick(60_000)).toBe('bite');
            expect(machine.press(60_000)).toBe('wrangle');
        });

        it('a strike inside the window starts the wrangle', () => {
            const machine = new FishingMachine3d(cfg(), 0);
            machine.tick(250);
            expect(machine.press(260)).toBe('wrangle');
        });

        it('Simple reel lands on the strike — no wrangle, no timing bar', () => {
            const machine = new FishingMachine3d(cfg({ simpleReel: true }), 0);
            machine.tick(250);
            machine.setTier('legendary');
            expect(machine.press(250)).toBe('landed');
        });

        it('takes the tier before the strike and ignores it afterwards', () => {
            const machine = new FishingMachine3d(cfg(), 0);
            const start = strike(machine, 'rare');
            machine.setTier('legendary');
            expect(machine.snapshot().tier).toBe('rare');
            expect(machine.snapshot().stopsTotal).toBe(3);
            expect(machine.tick(start)).toBe('wrangle');
        });
    });

    describe('the wrangle (§2.2)', () => {
        it('holding opposite the fish fills progress and moves on to the timing bar', () => {
            scriptDraws([0, LEFT, LEFT, LEFT, LEFT]);
            const machine = new FishingMachine3d(cfg(), 0);
            const start = strike(machine);
            machine.setPull('right', start);
            expect(machine.tick(start + 1_000)).toBe('wrangle');
            expect(machine.snapshot().progress).toBeCloseTo(0.5, 6);
            expect(machine.snapshot().swim).toBe('left');
            expect(machine.tick(start + 2_000)).toBe('timing');
        });

        it('pulling the same way as the fish raises tension and snaps the line', () => {
            scriptDraws([0, RIGHT, RIGHT, RIGHT, RIGHT]);
            const machine = new FishingMachine3d(cfg(), 0);
            const start = strike(machine);
            machine.setPull('right', start);
            expect(machine.tick(start + 1_000)).toBe('wrangle');
            expect(machine.snapshot().tension).toBeCloseTo(0.8, 6);
            expect(machine.tick(start + 1_250)).toBe('escaped');
        });

        it('an away fish wants the rod held back; forward is the wrong way', () => {
            scriptDraws([0, AWAY, AWAY, AWAY, AWAY]);
            const back = new FishingMachine3d(cfg(), 0);
            const start = strike(back);
            back.setPull('back', start);
            expect(back.tick(start + 2_000)).toBe('timing');

            scriptDraws([0, AWAY, AWAY, AWAY, AWAY]);
            const forward = new FishingMachine3d(cfg(), 0);
            const start2 = strike(forward);
            forward.setPull('forward', start2);
            expect(forward.tick(start2 + 1_250)).toBe('escaped');
        });

        it('a slack or sideways rod drains progress but never raises tension or escapes', () => {
            scriptDraws([0, LEFT, LEFT, LEFT, LEFT]);
            const machine = new FishingMachine3d(cfg(), 0);
            const start = strike(machine);
            machine.setPull('right', start);
            machine.setPull(null, start + 1_000);
            expect(machine.tick(start + 2_000)).toBe('wrangle');
            expect(machine.snapshot().progress).toBeCloseTo(0.4, 6);
            machine.setPull('back', start + 2_000);
            // 0.4 drains in 4s; a fifth second shows it floors at empty.
            expect(machine.tick(start + 7_000)).toBe('wrangle');
            expect(machine.snapshot().progress).toBe(0);
            expect(machine.snapshot().tension).toBe(0);
            // No deadline: an idle wrangle only costs time.
            machine.setPull(null, start + 7_000);
            expect(machine.tick(start + 600_000)).toBe('wrangle');
        });

        it('follows the script segment by segment, and loops it', () => {
            scriptDraws([0, LEFT, RIGHT, AWAY, LEFT]);
            const machine = new FishingMachine3d(cfg(), 0);
            const start = strike(machine);
            const seen: (string | null)[] = [];
            for (let s = 0; s < 6; s++) {
                machine.tick(start + s * 1_000 + 500);
                seen.push(machine.snapshot().swim);
            }
            expect(seen).toEqual(['left', 'right', 'away', 'left', 'left', 'right']);
            expect(machine.snapshot().segment).toBe(5);
        });

        it('rarer tiers turn faster (per-tier segment length)', () => {
            const fast = cfg({ wrangleSegmentMs: { ...flat(1_000), legendary: 250 } });
            scriptDraws([0, LEFT, RIGHT, AWAY, LEFT]);
            const machine = new FishingMachine3d(fast, 0);
            const start = strike(machine, 'legendary');
            machine.tick(start + 300);
            expect(machine.snapshot().swim).toBe('right');
        });

        it('splits a long frame at segment edges — one tick equals many small ones', () => {
            const run = (stepMs: number): FishingSnapshot3d => {
                scriptDraws([0, LEFT, RIGHT, LEFT, RIGHT]);
                const machine = new FishingMachine3d(cfg(), 0);
                const start = strike(machine);
                // Hold right throughout: right on left segments, wrong on right ones.
                machine.setPull('right', start);
                for (let t = start + stepMs; t <= start + 1_900; t += stepMs) machine.tick(t);
                machine.tick(start + 1_900);
                return machine.snapshot();
            };
            const fine = run(10);
            const coarse = run(1_900);
            expect(coarse.phase).toBe(fine.phase);
            expect(coarse.progress).toBeCloseTo(fine.progress, 9);
            expect(coarse.tension).toBeCloseTo(fine.tension, 9);
            expect(fine.progress).toBeCloseTo(0.5, 9);
            expect(fine.tension).toBeCloseTo(0.72, 9);
        });

        it('a setPull integrates the elapsed time under the OLD pull first', () => {
            scriptDraws([0, LEFT, LEFT, LEFT, LEFT]);
            const machine = new FishingMachine3d(cfg(), 0);
            const start = strike(machine);
            machine.setPull('right', start);
            machine.setPull('left', start + 1_000);
            expect(machine.snapshot().progress).toBeCloseTo(0.5, 9);
            expect(machine.snapshot().tension).toBe(0);
        });

        it('the timing sweep starts at the exact moment the wrangle filled, whatever the frame', () => {
            const markerAt = (stepMs: number): number => {
                scriptDraws([0, LEFT, LEFT, LEFT, LEFT]);
                const machine = new FishingMachine3d(cfg(), 0);
                const start = strike(machine);
                machine.setPull('right', start);
                for (let t = start + stepMs; t <= start + 2_300; t += stepMs) machine.tick(t);
                machine.tick(start + 2_300);
                return machine.snapshot().marker;
            };
            expect(markerAt(7)).toBeCloseTo(0.3, 9);
            expect(markerAt(2_300)).toBeCloseTo(0.3, 9);
        });

        it('a press during the wrangle does nothing', () => {
            const machine = new FishingMachine3d(cfg(), 0);
            const start = strike(machine);
            expect(machine.press(start + 100)).toBe('wrangle');
        });
    });

    describe('the timing bar (§2.3) and D5 (b)', () => {
        /** A machine standing at the start of its timing phase; returns the sweep start. */
        function reachTiming(tier: Fish3dTier, overrides: Partial<FishingMachine3dConfig> = {}) {
            scriptDraws([0, LEFT, LEFT, LEFT, LEFT]);
            const machine = new FishingMachine3d(cfg(overrides), 0);
            const start = strike(machine, tier);
            machine.setPull('right', start);
            const sweepStart = start + 2_000;
            expect(machine.tick(sweepStart)).toBe('timing');
            return { machine, sweepStart };
        }

        it('the marker sweeps linearly bottom → top → bottom', () => {
            const { machine, sweepStart } = reachTiming('common');
            machine.tick(sweepStart + 250);
            expect(machine.snapshot().marker).toBeCloseTo(0.25, 9);
            machine.tick(sweepStart + 1_500);
            expect(machine.snapshot().marker).toBeCloseTo(0.5, 9);
            expect(timingMarker(1_750, 1_000)).toBeCloseTo(0.25, 9);
        });

        it('a stop in the zone lands a one-stop tier', () => {
            const { machine, sweepStart } = reachTiming('common');
            expect(machine.snapshot().stopsTotal).toBe(1);
            expect(machine.press(sweepStart + 500)).toBe('landed');
            expect(machine.snapshot().lastStop).toBe('hit');
        });

        it('needs timingReps stops by tier, and every stop restarts the sweep', () => {
            const { machine, sweepStart } = reachTiming('rare');
            expect(machine.snapshot().stopsLeft).toBe(3);
            let t = hitCentre(machine, sweepStart);
            expect(machine.snapshot()).toMatchObject({ phase: 'timing', stopsLeft: 2, lastStop: 'hit' });
            machine.tick(t);
            expect(machine.snapshot().marker).toBe(0);
            t = hitCentre(machine, t);
            expect(machine.snapshot().stopsLeft).toBe(1);
            hitCentre(machine, t);
            expect(machine.snapshot().phase).toBe('landed');
        });

        it('D5 (b): a miss costs nothing but the stop; two are survived, the third loses it', () => {
            const { machine, sweepStart } = reachTiming('uncommon');
            machine.press(sweepStart + 100); // marker 0.1 — outside [0.4, 0.6]
            expect(machine.snapshot()).toMatchObject({ phase: 'timing', misses: 1, stopsLeft: 2, lastStop: 'miss' });
            machine.press(sweepStart + 200);
            expect(machine.snapshot()).toMatchObject({ phase: 'timing', misses: 2, stopsLeft: 2 });
            expect(machine.press(sweepStart + 300)).toBe('escaped');
        });

        it('D5 (b): two misses and then every stop still lands it', () => {
            const { machine, sweepStart } = reachTiming('uncommon');
            machine.press(sweepStart + 100);
            machine.press(sweepStart + 200);
            const t = hitCentre(machine, sweepStart + 200);
            expect(machine.snapshot().phase).toBe('timing');
            hitCentre(machine, t);
            expect(machine.snapshot().phase).toBe('landed');
            expect(machine.snapshot().misses).toBe(2);
        });

        it('the window scale widens the zone, not the sweep', () => {
            // 350ms in: marker 0.35. Outside a ×1 zone [0.4, 0.6], inside ×2 [0.3, 0.7].
            const narrow = reachTiming('common', { timingWindowScale: 1 });
            expect(narrow.machine.press(narrow.sweepStart + 350)).toBe('timing');
            const wide = reachTiming('common', { timingWindowScale: 2 });
            expect(wide.machine.snapshot().zoneHalf).toBeCloseTo(0.2, 9);
            expect(wide.machine.press(wide.sweepStart + 350)).toBe('landed');
        });

        it('doc 44 §2.3 table: the window per pass at ×1, from BALANCE', () => {
            const window = (tier: Fish3dTier, scale = 1) =>
                Math.round(
                    timingWindowMs(
                        BALANCE.fish3dTimingSweepMs[tier],
                        timingZoneHalf(BALANCE.fish3dTimingZoneFraction[tier], scale),
                    ),
                );
            expect(window('junk')).toBe(450);
            expect(window('common')).toBe(364);
            expect(window('uncommon')).toBe(312);
            expect(window('rare')).toBe(264);
            expect(window('veryRare')).toBe(220);
            // F3D-5's parity run moved legendary from 1000 ms × 0.18 (180 ms)
            // to veryRare's pass: its five stops are what make it harder.
            expect(window('legendary')).toBe(220);
            expect(window('legendary', 2)).toBe(440);
        });
    });

    describe('determinism', () => {
        /** A scripted player: a fixed reaction lag on the wrangle, fixed stop times. */
        function play(seed: number, tier: Fish3dTier): { trace: string[]; end: FishingSnapshot3d } {
            seedGameplayRng(seed);
            const machine = new FishingMachine3d(cfg({ wrangleSegments: 6 }), 0);
            const trace: string[] = [];
            const start = strike(machine, tier);
            let lastSwim: string | null = null;
            let reactAt = start;
            let t = start;
            for (; t < start + 30_000 && machine.tick(t) === 'wrangle'; t += 16) {
                const swim = machine.snapshot().swim;
                if (swim !== lastSwim) {
                    lastSwim = swim;
                    reactAt = t + 180;
                }
                if (swim && t >= reactAt) {
                    const want: RodPull3d = COUNTER_PULL_3D[swim];
                    if (machine.snapshot().pull !== want) machine.setPull(want, t);
                }
                trace.push(`${t}:${machine.snapshot().progress.toFixed(6)}:${machine.snapshot().tension.toFixed(6)}`);
            }
            for (let k = 0; k < 12 && machine.snapshot().phase === 'timing'; k++) {
                t += 437;
                machine.press(t);
                trace.push(`${t}:${machine.snapshot().lastStop}`);
            }
            return { trace, end: machine.snapshot() };
        }

        it('the same seed and the same inputs give the same catch, step for step', () => {
            const a = play(0xbeef, 'rare');
            const b = play(0xbeef, 'rare');
            expect(b.trace).toEqual(a.trace);
            expect(b.end).toEqual(a.end);
            expect(['landed', 'escaped']).toContain(a.end.phase);
        });

        it('fractional timestamps across segment edges always finish the step (performance.now())', () => {
            // Frame times a display actually produces: 1000/60 ms apart, never
            // whole. One of these once landed exactly on a segment edge that
            // floored to the segment before it, and tick() never returned.
            for (const seed of [1, 2, 3, 0xf3d5]) {
                seedGameplayRng(seed);
                const machine = new FishingMachine3d(cfg({ wrangleSegmentMs: flat(1_000 / 3) }), 0.1);
                const start = strike(machine, 'rare');
                const frame = 1_000 / 60;
                let t = start;
                let steps = 0;
                for (; steps < 5_000 && machine.tick(t) === 'wrangle'; steps++) {
                    const swim = machine.snapshot().swim;
                    if (swim) machine.setPull(COUNTER_PULL_3D[swim], t);
                    t += frame;
                }
                expect(steps).toBeLessThan(5_000);
                expect(machine.snapshot().phase).toBe('timing');
            }
        });

        it('a different seed swims a different script', () => {
            seedGameplayRng(1);
            const one = new FishingMachine3d(cfg({ wrangleSegments: 12 }), 0).script;
            seedGameplayRng(2);
            const two = new FishingMachine3d(cfg({ wrangleSegments: 12 }), 0).script;
            expect(two).not.toEqual(one);
        });
    });

    describe('settings (§2.4)', () => {
        it('the stored timing-window scale is kept when valid, else the pointer default', () => {
            expect(resolveTimingWindowScale(2, false)).toBe(2);
            expect(resolveTimingWindowScale(1, true)).toBe(1);
            expect(resolveTimingWindowScale(undefined, false)).toBe(1);
            expect(resolveTimingWindowScale(undefined, true)).toBe(1.5);
            expect(resolveTimingWindowScale(7, false)).toBe(1);
            expect(resolveTimingWindowScale('2', true)).toBe(1.5);
        });

        it('the BALANCE config carries the player settings through untouched', () => {
            const built = fishingMachine3dConfig({ patient: true, simpleReel: true, timingWindowScale: 1.5 });
            expect(built).toMatchObject({ patient: true, simpleReel: true, timingWindowScale: 1.5 });
            expect(built.strikeWindowMs).toBe(BALANCE.fishStrikeWindowMs);
            expect(built.timingMaxMisses).toBe(2);
        });
    });
});
