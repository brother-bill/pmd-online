import { afterEach, describe, expect, it, vi } from 'vitest';

import { BALANCE } from '../../config/balance.config';
import { drawsPerCast3d, FishingMachine3d, fishingMachine3dConfig } from './fishing-machine-3d';

describe('FishingMachine3d single-strike flow', () => {
    afterEach(() => vi.restoreAllMocks());

    it('uses one random draw for a cast and waits within the configured interval', () => {
        const random = vi.spyOn(Math, 'random').mockReturnValue(0.5);
        const config = fishingMachine3dConfig();
        const machine = new FishingMachine3d(config, 1_000);
        expect(drawsPerCast3d(config)).toBe(1);
        expect(random).toHaveBeenCalledTimes(1);
        expect(machine.tick(1_000 + config.waitMinMs - 1)).toBe('wait');
        expect(machine.tick(1_000 + config.waitMaxMs)).toBe('bite');
    });

    it('keeps the catch tier through the bite and lands on one configured strike', () => {
        vi.spyOn(Math, 'random').mockReturnValue(0);
        const config = { ...fishingMachine3dConfig(), waitMinMs: 10, waitMaxMs: 10, strikeWindowMs: 20_000 };
        const machine = new FishingMachine3d(config, 500);
        expect(machine.tick(510)).toBe('bite');
        machine.setTier('rare');
        expect(machine.snapshot()).toEqual({ phase: 'bite', tier: 'rare' });
        expect(machine.press(1_234)).toBe('landed');
        expect(machine.snapshot()).toEqual({ phase: 'landed', tier: 'rare' });
        expect(machine.press(1_500)).toBe('landed');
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
        expect(machine.press(10 + 3_600_001)).toBe('landed');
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
