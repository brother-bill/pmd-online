import { FishingMachine, type FishingMachineConfig } from './fishing-machine';
import { resetGameplayRng, seedGameplayRng, setGameplayRng } from '../dungeon/rng';

/** Small, fast numbers — the machine is pure time-stepping, so ms are free. */
function cfg(overrides: Partial<FishingMachineConfig> = {}): FishingMachineConfig {
    return {
        waitMinMs: 100,
        waitMaxMs: 200,
        strikeWindowMs: 70,
        reelDurationMs: 600,
        tensionBreak: 1,
        pullBursts: 2,
        pullBurstMs: 90,
        tensionRisePerSec: 20,
        tensionDecayPerSec: 3,
        reelTimeoutMs: 5_000,
        patient: false,
        simpleReel: false,
        ...overrides,
    };
}

/** Run the reel with a strategy deciding hold state from each snapshot. */
function simulateReel(
    machine: FishingMachine,
    startMs: number,
    strategy: (pulling: boolean) => boolean,
    stepMs = 10,
    maxMs = 10_000,
): string {
    let holding = false;
    for (let t = startMs; t < startMs + maxMs; t += stepMs) {
        const phase = machine.tick(t);
        if (phase !== 'reel') return phase;
        const wantHold = strategy(machine.snapshot().pulling);
        if (wantHold && !holding) machine.press(t);
        if (!wantHold && holding) machine.release(t);
        holding = wantHold;
    }
    return machine.tick(startMs + maxMs);
}

/** Drive wait → bite → reel with a strike press. */
function reachReel(machine: FishingMachine): number {
    let t = 0;
    for (; t < 1_000; t += 10) {
        if (machine.tick(t) === 'bite') break;
    }
    expect(machine.tick(t)).toBe('bite');
    machine.press(t);
    return t;
}

describe('fishing machine (doc 27 §3)', () => {
    beforeEach(() => seedGameplayRng(0xf15));
    afterEach(() => resetGameplayRng());

    it('consumes a fixed number of seeded draws per cast (1 wait + bursts)', () => {
        let draws = 0;
        setGameplayRng(() => {
            draws++;
            return 0.5;
        });
        new FishingMachine(cfg(), 0);
        expect(draws).toBe(1 + cfg().pullBursts);
        draws = 0;
        new FishingMachine(cfg({ pullBursts: 5 }), 0);
        expect(draws).toBe(1 + 5);
    });

    it('bites within the configured wait window', () => {
        const machine = new FishingMachine(cfg(), 0);
        expect(machine.tick(99)).toBe('wait');
        expect(machine.tick(201)).toBe('bite');
    });

    it('misses when the strike window lapses (re-cast re-rolls)', () => {
        const machine = new FishingMachine(cfg(), 0);
        machine.tick(250);
        expect(machine.tick(250 + 200)).toBe('missed');
    });

    it('Patient fishing holds the window open until the press — same odds, no timer', () => {
        const machine = new FishingMachine(cfg({ patient: true }), 0);
        machine.tick(250);
        expect(machine.tick(60_000)).toBe('bite');
        expect(machine.press(60_000)).toBe('reel');
    });

    it('a strike press during the window starts the reel', () => {
        const machine = new FishingMachine(cfg(), 0);
        machine.tick(250);
        expect(machine.press(250)).toBe('reel');
    });

    it('Simple reel lands the catch on the single strike press', () => {
        const machine = new FishingMachine(cfg({ simpleReel: true }), 0);
        machine.tick(250);
        expect(machine.press(250)).toBe('landed');
    });

    it('reel sim: holding on slack and releasing on pulls lands the catch', () => {
        const machine = new FishingMachine(cfg(), 0);
        const start = reachReel(machine);
        expect(simulateReel(machine, start, pulling => !pulling)).toBe('landed');
    });

    it('reel sim: white-knuckling through the pulls snaps the line', () => {
        const machine = new FishingMachine(cfg(), 0);
        const start = reachReel(machine);
        expect(simulateReel(machine, start, () => true)).toBe('escaped');
    });

    it('reel sim: an idle line times out and the fish escapes', () => {
        const machine = new FishingMachine(cfg(), 0);
        const start = reachReel(machine);
        expect(simulateReel(machine, start, () => false)).toBe('escaped');
    });

    it('tension recovers on slack — a near-break player can still land it', () => {
        const machine = new FishingMachine(
            cfg({ tensionRisePerSec: 4, tensionDecayPerSec: 6 }),
            0,
        );
        const start = reachReel(machine);
        // Deliberately sloppy: keeps holding ~half of each pull before letting go.
        let pullTicks = 0;
        const phase = simulateReel(machine, start, pulling => {
            if (!pulling) {
                pullTicks = 0;
                return true;
            }
            pullTicks++;
            return pullTicks < 5;
        });
        expect(phase).toBe('landed');
    });
});
