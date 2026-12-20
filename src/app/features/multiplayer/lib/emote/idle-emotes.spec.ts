import { BALANCE } from '../../../../shared/config/balance.config';
import {
    AfkClock,
    CircleDetector,
    IDLE_NAP_EMOTE,
    IDLE_SPIN_EMOTE,
    IdleEmotes,
    idleNapAnimation,
    padHasInput,
    wrapAngle,
    type IdleEmoteWalker,
} from './idle-emotes';

const FRAME_MS = 1000 / 60;
const TAU = Math.PI * 2;
const { spinCircleMs, afkNapMs, spinSendDelayMs } = BALANCE.idleEmotes;

/** Frame times from `fromMs` for `forMs`. */
function frames(fromMs: number, forMs: number): number[] {
    const out: number[] = [];
    for (let t = fromMs; t <= fromMs + forMs; t += FRAME_MS) out.push(t);
    return out;
}

/** Feed a heading path; the times at which the detector fired. */
function run(detector: CircleDetector, path: { t: number; heading: number; moving?: boolean }[]): number[] {
    return path.filter(({ t, heading, moving }) => detector.sample(t, heading, moving ?? true)).map(({ t }) => t);
}

/** A smooth circle, one full turn every `periodMs`, `way` 1 or -1. */
function circle(fromMs: number, forMs: number, periodMs = 1200, way = 1, start = 0) {
    return frames(fromMs, forMs).map(t => ({ t, heading: wrapAngle(start + (way * TAU * (t - fromMs)) / periodMs) }));
}

describe('idle emotes: running in circles (owner 2026-12-19)', () => {
    it('fires once, at the threshold, for five seconds of circling', () => {
        const fired = run(new CircleDetector(), circle(0, 20_000));
        expect(fired).toHaveLength(1);
        expect(fired[0]).toBeGreaterThanOrEqual(spinCircleMs);
        expect(fired[0]).toBeLessThan(spinCircleMs + 2 * FRAME_MS);
    });

    it('fires for keyboard circling too: 45° steps a few hundred ms apart, either way round', () => {
        for (const way of [1, -1]) {
            const path = frames(0, 8_000).map(t => ({ t, heading: wrapAngle(way * (Math.PI / 4) * Math.floor(t / 200)) }));
            const fired = run(new CircleDetector(), path);
            expect(fired).toHaveLength(1);
            expect(fired[0]).toBeGreaterThanOrEqual(spinCircleMs);
        }
    });

    it('does not fire under five seconds of circling', () => {
        expect(run(new CircleDetector(), circle(0, spinCircleMs - 100))).toEqual([]);
    });

    it('never fires for a straight walk, however long', () => {
        expect(run(new CircleDetector(), frames(0, 30_000).map(t => ({ t, heading: 0.7 })))).toEqual([]);
    });

    it('never fires for a single turn, or a square walked round a building', () => {
        const oneTurn = frames(0, 10_000).map(t => ({ t, heading: t < 3_000 ? 0 : Math.PI / 2 }));
        expect(run(new CircleDetector(), oneTurn)).toEqual([]);
        // Each side held two seconds: four turns a lap, a straight walk between.
        const square = frames(0, 30_000).map(t => ({ t, heading: wrapAngle((Math.PI / 2) * Math.floor(t / 2_000)) }));
        expect(run(new CircleDetector(), square)).toEqual([]);
    });

    it('never fires standing still, or turning in place (no step taken)', () => {
        const standing = frames(0, 10_000).map(t => ({ t, heading: 0, moving: false }));
        expect(run(new CircleDetector(), standing)).toEqual([]);
        const turning = circle(0, 10_000).map(sample => ({ ...sample, moving: false }));
        expect(run(new CircleDetector(), turning)).toEqual([]);
    });

    it('does not fire for a figure-eight under five seconds', () => {
        // One lobe each way, two seconds a lobe.
        const lobeA = circle(0, 2_000, 2_000, 1);
        const lobeB = circle(2_000 + FRAME_MS, 2_000, 2_000, -1);
        expect(run(new CircleDetector(), [...lobeA, ...lobeB])).toEqual([]);
    });

    it('a figure-eight kept up past five seconds does not count as circling either', () => {
        const path = [];
        for (let lobe = 0; lobe < 6; lobe++) {
            path.push(...circle(lobe * 2_000, 2_000 - FRAME_MS, 2_000, lobe % 2 === 0 ? 1 : -1));
        }
        expect(run(new CircleDetector(), path)).toEqual([]);
    });

    it('starts the count again after a stop, and fires again for a second run', () => {
        const detector = new CircleDetector();
        const first = circle(0, 6_000);
        const stop = frames(6_100, 500).map(t => ({ t, heading: 0, moving: false }));
        const second = circle(7_000, 6_000);
        const fired = run(detector, [...first, ...stop, ...second]);
        expect(fired).toHaveLength(2);
        expect(fired[1] - 7_000).toBeGreaterThanOrEqual(spinCircleMs);
    });

    it('a straight stretch in the middle starts the count again', () => {
        const before = circle(0, 3_000);
        const straight = frames(3_000 + FRAME_MS, 2_000).map(t => ({ t, heading: 0 }));
        const after = circle(5_100, 3_000);
        expect(run(new CircleDetector(), [...before, ...straight, ...after])).toEqual([]);
    });
});

describe('idle emotes: the AFK clock', () => {
    it('is not due at 119 s and is due, once, at 120 s', () => {
        const clock = new AfkClock(0);
        expect(clock.due(afkNapMs - 1_000, true)).toBe(false);
        expect(clock.due(afkNapMs, true)).toBe(true);
        expect(clock.due(afkNapMs + 60_000, true)).toBe(false);
    });

    it('any input starts it again', () => {
        const clock = new AfkClock(0);
        clock.input(60_000);
        expect(clock.due(afkNapMs, true)).toBe(false);
        expect(clock.due(60_000 + afkNapMs, true)).toBe(true);
        clock.input(200_000);
        expect(clock.due(200_000 + afkNapMs - 1, true)).toBe(false);
        expect(clock.due(200_000 + afkNapMs, true)).toBe(true);
    });

    it('a check that is not allowed (a dialog is open) does not use the stretch up', () => {
        const clock = new AfkClock(0);
        expect(clock.due(afkNapMs, false)).toBe(false);
        expect(clock.due(afkNapMs + 5_000, true)).toBe(true);
    });
});

describe('idle emotes: which species can nap', () => {
    it('plays Sleep, or Laying where there is no Sleep', () => {
        expect(idleNapAnimation(name => ['Sleep', 'Laying', 'Idle'].includes(name))).toBe('Sleep');
        expect(idleNapAnimation(name => ['Laying', 'Idle'].includes(name))).toBe('Laying');
    });

    it('is null for a species that would only stand at Idle', () => {
        expect(idleNapAnimation(name => name === 'Idle')).toBeNull();
        expect(idleNapAnimation(() => false)).toBeNull();
    });
});

describe('idle emotes: pad input', () => {
    const pad = (pressed: boolean, axes: number[]) =>
        ({ buttons: [{ pressed }], axes }) as unknown as Gamepad;

    it('counts a held button or a tilted stick, not drift inside the deadzone', () => {
        expect(padHasInput(null)).toBe(false);
        expect(padHasInput(pad(false, [0.05, -0.05]))).toBe(false);
        expect(padHasInput(pad(true, [0, 0]))).toBe(true);
        expect(padHasInput(pad(false, [0.8, 0]))).toBe(true);
    });
});

describe('IdleEmotes: the scene glue', () => {
    class Walker implements IdleEmoteWalker {
        isMoving = false;
        heading = 0;
        held = 0;
        ended = 0;
        constructor(private readonly anims: readonly string[] = ['Sleep', 'Rotate', 'Idle']) {}
        holdUntilReleased(): void {
            this.held++;
            this.isMoving = false;
        }
        hasEmoteAnimation(name: string): boolean {
            return this.anims.includes(name);
        }
        endEmote(): void {
            this.ended++;
        }
    }

    function setup(walker: Walker | null = new Walker()) {
        const played: string[] = [];
        const gate = { allowed: true };
        const idle = new IdleEmotes(
            { walker: () => walker, allowed: () => gate.allowed, play: id => (played.push(id), true) },
            0,
        );
        return { idle, played, gate, walker };
    }

    it('circling five seconds stops the walker and sends the spin, once, through play', () => {
        const { idle, played, walker } = setup();
        let stoppedAt = -1;
        for (const { t, heading } of circle(0, 8_000)) {
            if (walker!.held === 0) {
                walker!.isMoving = true;
                walker!.heading = heading;
            } else if (stoppedAt < 0) {
                stoppedAt = t;
            }
            idle.frame(t);
        }
        expect(walker!.held).toBe(1);
        expect(played).toEqual([IDLE_SPIN_EMOTE]);
        expect(stoppedAt).toBeGreaterThanOrEqual(spinCircleMs);
    });

    it('does not send the spin when the walker walked on before it went out', () => {
        const { idle, played, walker } = setup();
        for (const { t, heading } of circle(0, spinCircleMs + 100)) {
            walker!.isMoving = walker!.held === 0;
            walker!.heading = heading;
            idle.frame(t);
        }
        expect(walker!.held).toBe(1);
        walker!.isMoving = true; // let go and walked straight off
        walker!.heading = 0;
        for (const t of frames(spinCircleMs + 200, spinSendDelayMs + 100)) idle.frame(t);
        expect(played).toEqual([]);
    });

    it('never circles while a menu, dialog or chat box holds input', () => {
        const { idle, played, gate, walker } = setup();
        gate.allowed = false;
        for (const { t, heading } of circle(0, 10_000)) {
            walker!.isMoving = true;
            walker!.heading = heading;
            idle.frame(t);
        }
        expect(walker!.held).toBe(0);
        expect(played).toEqual([]);
    });

    it('naps after two minutes with no input, and the next input wakes it', () => {
        const { idle, played, walker } = setup();
        idle.tick(afkNapMs - 1_000);
        expect(played).toEqual([]);
        idle.tick(afkNapMs);
        expect(played).toEqual([IDLE_NAP_EMOTE]);
        // One send per trigger, frames or timer.
        idle.tick(afkNapMs + 10_000);
        idle.frame(afkNapMs + 10_000);
        expect(played).toEqual([IDLE_NAP_EMOTE]);
        idle.input(afkNapMs + 20_000);
        expect(walker!.ended).toBe(1);
        idle.input(afkNapMs + 21_000);
        expect(walker!.ended).toBe(1);
    });

    it('a step counts as input: a walker that keeps moving never naps', () => {
        const { idle, played, walker } = setup();
        walker!.isMoving = true;
        for (let t = 0; t <= afkNapMs * 2; t += 1_000) idle.frame(t);
        expect(played).toEqual([]);
    });

    it('does nothing for a species without Sleep or Laying, and wakes nothing after', () => {
        const { idle, played, walker } = setup(new Walker(['Idle', 'Rotate']));
        idle.tick(afkNapMs);
        idle.tick(afkNapMs * 3);
        expect(played).toEqual([]);
        idle.input(afkNapMs * 3 + 1);
        expect(walker!.ended).toBe(0);
    });

    it('does not nap behind an open dialog, and naps once it is allowed again', () => {
        const { idle, played, gate } = setup();
        gate.allowed = false;
        idle.tick(afkNapMs + 5_000);
        expect(played).toEqual([]);
        gate.allowed = true;
        idle.tick(afkNapMs + 6_000);
        expect(played).toEqual([IDLE_NAP_EMOTE]);
    });

    it('with no walker on the map, nothing happens', () => {
        const { idle, played } = setup(null);
        idle.frame(afkNapMs * 2);
        idle.tick(afkNapMs * 2);
        expect(played).toEqual([]);
    });
});
