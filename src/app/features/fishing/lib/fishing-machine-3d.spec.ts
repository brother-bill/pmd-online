import { afterEach, describe, expect, it, vi } from 'vitest';

import { BALANCE } from '../../../shared/config/balance.config';
import { FishingMachine3d, fishingMachine3dConfig } from './fishing-machine-3d';

/** Play the reel on 60 Hz frames until it ends; returns the final phase and time. */
function reelOut(machine: FishingMachine3d, fromMs: number, hold: (snap: ReturnType<FishingMachine3d['snapshot']>) => boolean | null) {
    let t = fromMs;
    let phase = machine.snapshot().phase;
    while (phase === 'reel' && t < fromMs + 120_000) {
        t += 1000 / 60;
        const h = hold(machine.snapshot());
        phase = h === null ? machine.tick(t) : machine.setHold(h, t);
    }
    return { phase, t };
}

describe('FishingMachine3d: cast, bite, strike, reel', () => {
    afterEach(() => vi.restoreAllMocks());

    it('uses one random draw for a cast and waits within the configured interval', () => {
        const random = vi.spyOn(Math, 'random').mockReturnValue(0.5);
        const config = fishingMachine3dConfig();
        const machine = new FishingMachine3d(config, 1_000);
        expect(random).toHaveBeenCalledTimes(1);
        expect(machine.tick(1_000 + config.waitMinMs - 1)).toBe('wait');
        expect(machine.tick(1_000 + config.waitMaxMs)).toBe('bite');
    });

    it('keeps the catch tier through the bite; the strike hooks it and the reel lands it', () => {
        vi.spyOn(Math, 'random').mockReturnValue(0);
        const config = { ...fishingMachine3dConfig(), waitMinMs: 10, waitMaxMs: 10, strikeWindowMs: 20_000 };
        const machine = new FishingMachine3d(config, 500);
        expect(machine.tick(510)).toBe('bite');
        machine.setTier('rare', 'Feebas');
        expect(machine.snapshot()).toEqual({ phase: 'bite', tier: 'rare', reel: null, escaped: false });
        expect(machine.press(1_234)).toBe('reel');
        const reel = machine.snapshot().reel!;
        expect(reel.progress).toBe(BALANCE.fishReel.startProgress);
        expect(reel.diff).toBeGreaterThan(BALANCE.fishReel.tierDiff.uncommon);
        // A second press is not a second strike: the reel is held, not pressed.
        expect(machine.press(1_240)).toBe('reel');
        machine.setAutoReel(true);
        const { phase } = reelOut(machine, 1_240, () => null);
        expect(phase).toBe('landed');
        expect(machine.snapshot()).toMatchObject({ phase: 'landed', tier: 'rare', escaped: false });
        expect(machine.snapshot().reel?.progress).toBe(1);
        expect(machine.press(200_000)).toBe('landed');
    });

    it('a reel with nobody holding gets away, and says it escaped', () => {
        vi.spyOn(Math, 'random').mockReturnValue(0.25);
        const config = { ...fishingMachine3dConfig(), waitMinMs: 10, waitMaxMs: 10 };
        const machine = new FishingMachine3d(config, 0);
        expect(machine.tick(10)).toBe('bite');
        machine.setTier('common');
        expect(machine.press(20)).toBe('reel');
        const { phase, t } = reelOut(machine, 20, () => false);
        expect(phase).toBe('missed');
        expect(machine.snapshot().escaped).toBe(true);
        expect(machine.snapshot().reel?.progress).toBe(0);
        expect(t - 20).toBeLessThan(10_000);
    });

    it('the hold is played from the moment it changed: the same holds at the same times give the same reel', () => {
        const run = () => {
            vi.spyOn(Math, 'random').mockReturnValue(0.5);
            const config = { ...fishingMachine3dConfig(), waitMinMs: 10, waitMaxMs: 10 };
            const machine = new FishingMachine3d(config, 0);
            machine.tick(10);
            machine.setTier('uncommon', 'Goldeen');
            machine.press(10);
            // Irregular frames (a phone dropping some): 7, 23, 41 ms apart.
            const gaps = [7, 23, 41];
            let t = 10;
            for (let i = 0; i < 300 && machine.snapshot().phase === 'reel'; i++) {
                t += gaps[i % 3];
                machine.setHold(i % 11 < 6, t);
            }
            vi.restoreAllMocks();
            return machine.snapshot();
        };
        expect(run()).toEqual(run());
    });

    it('a long gap (a backgrounded tab) pauses the reel instead of playing it out unseen', () => {
        vi.spyOn(Math, 'random').mockReturnValue(0);
        const config = { ...fishingMachine3dConfig(), waitMinMs: 10, waitMaxMs: 10 };
        const machine = new FishingMachine3d(config, 0);
        machine.tick(10);
        machine.setTier('common');
        machine.press(10);
        expect(machine.tick(10 + 60_000)).toBe('reel');
        // A minute away played only maxCatchUpMs of reel: still inside the
        // free first second, so the meter has not moved at all.
        expect(BALANCE.fishReel.maxCatchUpMs / (1000 / 60)).toBeLessThan(BALANCE.fishReel.graceSteps);
        expect(machine.snapshot().reel!.progress).toBe(BALANCE.fishReel.startProgress);
    });

    it('takes the rod and Easy reel from its config into the reel', () => {
        vi.spyOn(Math, 'random').mockReturnValue(0);
        const bandFor = (settings: Parameters<typeof fishingMachine3dConfig>[0]) => {
            const machine = new FishingMachine3d({ ...fishingMachine3dConfig(settings), waitMinMs: 1, waitMaxMs: 1 }, 0);
            machine.tick(1);
            machine.setTier('rare');
            machine.press(1);
            return machine.snapshot().reel!.zoneSize;
        };
        const old = bandFor({ patient: false, rod: 'old' });
        expect(bandFor({ patient: false, rod: 'super' })).toBeGreaterThan(old);
        expect(bandFor({ patient: false, rod: 'old', easyReel: true })).toBeGreaterThan(old);
    });

    it('misses after the configured strike window and ignores later presses', () => {
        vi.spyOn(Math, 'random').mockReturnValue(0);
        const config = { ...fishingMachine3dConfig(), waitMinMs: 10, waitMaxMs: 10, strikeWindowMs: 20_000 };
        const machine = new FishingMachine3d(config, 0);
        expect(machine.tick(10)).toBe('bite');
        expect(machine.tick(10 + 20_000 - 1)).toBe('bite');
        expect(machine.tick(10 + 20_000)).toBe('missed');
        expect(machine.press(40_000)).toBe('missed');
    });

    it('gives a bite a second and a half (owner playtest 2026-09-27)', () => {
        expect(fishingMachine3dConfig().strikeWindowMs).toBe(BALANCE.fishStrikeWindowMs);
        expect(BALANCE.fishStrikeWindowMs).toBe(1_500);
        vi.spyOn(Math, 'random').mockReturnValue(0);
        const config = { ...fishingMachine3dConfig(), waitMinMs: 10, waitMaxMs: 10 };
        const machine = new FishingMachine3d(config, 0);
        expect(machine.tick(10)).toBe('bite');
        expect(machine.tick(10 + 1_499)).toBe('bite');
        expect(machine.tick(10 + 1_500)).toBe('missed');
    });

    it('Patient fishing lifts the time limit: the bite waits for the strike (WCAG 2.2.1)', () => {
        vi.spyOn(Math, 'random').mockReturnValue(0);
        const config = { ...fishingMachine3dConfig({ patient: true }), waitMinMs: 10, waitMaxMs: 10 };
        expect(config.strikeWindowMs).toBe(Number.POSITIVE_INFINITY);
        const machine = new FishingMachine3d(config, 0);
        expect(machine.tick(10)).toBe('bite');
        expect(machine.tick(10 + 3_600_000)).toBe('bite');
        expect(machine.press(10 + 3_600_001)).toBe('reel');
    });

    it('Patient fishing changes the timer only — the wait draws exactly as it does without it', () => {
        const random = vi.spyOn(Math, 'random').mockReturnValue(0.5);
        const quick = new FishingMachine3d(fishingMachine3dConfig({ patient: false }), 0);
        const patient = new FishingMachine3d(fishingMachine3dConfig({ patient: true }), 0);
        expect(random).toHaveBeenCalledTimes(2);
        const biteAt = (machine: FishingMachine3d) => {
            for (let t = 0; t <= BALANCE.fishWaitMaxMs; t += 1) if (machine.tick(t) === 'bite') return t;
            return -1;
        };
        expect(biteAt(patient)).toBe(biteAt(quick));
    });
});
