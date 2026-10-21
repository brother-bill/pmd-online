import { describe, expect, it } from 'vitest';

import { BALANCE } from '../../config/balance.config';
import { ReelSim, type ReelTier, reelAutoHold, reelParamsFor, reelRand01 } from './reel-sim';

const TIERS: readonly ReelTier[] = ['junk', 'common', 'uncommon', 'rare', 'veryRare', 'legendary'];
/** Two minutes of reel: far past any real fight, so a loop here always ends. */
const MAX_STEPS = 60 * 120;
const SEEDS = Array.from({ length: 40 }, (_, i) => 1 + i * 7919);

function play(sim: ReelSim, controller: (sim: ReelSim) => boolean): ReelSim {
    while (!sim.outcome && sim.stepN < MAX_STEPS) sim.step(controller(sim));
    return sim;
}

function reelFor(tier: ReelTier, seed: number, assist = false): ReelSim {
    return new ReelSim(reelParamsFor({ tier, seed, species: 'Magikarp', rod: 'old', assist }));
}

describe('the reel sim (FriendSlop FReelSim port)', () => {
    it('a perfect controller lands every tier, across seeds', () => {
        for (const tier of TIERS) {
            for (const seed of SEEDS) {
                const sim = play(reelFor(tier, seed), reelAutoHold);
                expect(sim.outcome, `${tier} seed ${seed}`).toBe('caught');
            }
        }
    });

    it('with no input the fish always gets away, and quickly', () => {
        for (const tier of TIERS) {
            for (const seed of SEEDS) {
                const sim = play(reelFor(tier, seed), () => false);
                expect(sim.outcome, `${tier} seed ${seed}`).toBe('escaped');
                // The free second, then a steady drain: well under ten seconds.
                expect(sim.stepN, `${tier} seed ${seed}`).toBeLessThan(60 * 10);
                // The band never left the bottom.
                expect(sim.zonePos).toBe(0);
            }
        }
    });

    it('holding without letting go pins the band to the top and loses the fish too', () => {
        const sim = play(reelFor('common', 3), () => true);
        expect(sim.outcome).toBe('escaped');
        expect(sim.zonePos + sim.zoneSize).toBeCloseTo(1, 9);
    });

    it('is deterministic: the same params and the same holds give the same reel, step for step', () => {
        const pattern = (sim: ReelSim) => sim.stepN % 37 < 20;
        const a = reelFor('rare', 12345);
        const b = reelFor('rare', 12345);
        while (!a.outcome && a.stepN < MAX_STEPS) {
            a.step(pattern(a));
            b.step(pattern(b));
            expect(b.view()).toEqual(a.view());
        }
        expect(b.outcome).toBe(a.outcome);
        expect(b.stepN).toBe(a.stepN);
    });

    it('a different seed gives a different fight', () => {
        const a = play(reelFor('rare', 1), () => false);
        const b = play(reelFor('rare', 2), () => false);
        expect(a.fishGoal).not.toBe(b.fishGoal);
    });

    it('rarer fish fight harder: higher difficulty, a smaller band, a slower fill', () => {
        const params = TIERS.map(tier => reelParamsFor({ tier, seed: 1 }));
        for (let i = 1; i < params.length; i++) {
            expect(params[i].diff).toBeGreaterThan(params[i - 1].diff);
            expect(params[i].zone).toBeLessThan(params[i - 1].zone);
        }
        // The perfect controller takes longer on a legend than on a Magikarp.
        const quick = play(reelFor('common', 9), reelAutoHold).stepN;
        const slow = play(reelFor('legendary', 9), reelAutoHold).stepN;
        expect(slow).toBeGreaterThan(quick);
    });

    it('each species has its own fixed nudge within its tier', () => {
        const a = reelParamsFor({ tier: 'rare', seed: 1, species: 'Feebas' });
        const b = reelParamsFor({ tier: 'rare', seed: 99, species: 'Feebas' });
        const c = reelParamsFor({ tier: 'rare', seed: 1, species: 'Dratini' });
        expect(a.diff).toBe(b.diff);
        expect(a.diff).not.toBe(c.diff);
        for (const p of [a, c]) {
            expect(Math.abs(p.diff - BALANCE.fishReel.tierDiff.rare)).toBeLessThanOrEqual(BALANCE.fishReel.speciesSpread);
        }
    });

    it('a better rod widens the band; Easy reel widens it more and calms the fish', () => {
        const old = reelParamsFor({ tier: 'rare', seed: 1, rod: 'old' });
        const sup = reelParamsFor({ tier: 'rare', seed: 1, rod: 'super' });
        const easy = reelParamsFor({ tier: 'rare', seed: 1, rod: 'old', assist: true });
        expect(sup.zone).toBeGreaterThan(old.zone);
        expect(easy.zone).toBeCloseTo(old.zone + BALANCE.fishReel.assist.zone, 9);
        expect(easy.speed).toBeLessThan(1);
        expect(easy.drain).toBeLessThan(1);
        expect(easy.fill).toBeGreaterThan(1);
        // Same species, same tier: Easy reel changes the fight, not the fish.
        expect(easy.diff).toBe(old.diff);
    });

    it('the first second is free: the meter does not drain before the band can reach the fish', () => {
        const sim = reelFor('legendary', 5);
        for (let i = 0; i < BALANCE.fishReel.graceSteps; i++) sim.step(false);
        expect(sim.progress).toBeGreaterThanOrEqual(BALANCE.fishReel.startProgress);
    });

    it('a finished reel does not move', () => {
        const sim = play(reelFor('junk', 4), reelAutoHold);
        const done = sim.view();
        sim.step(true);
        expect(sim.view()).toEqual(done);
    });

    it('the band bounces softly off the bottom and stops at the top', () => {
        const sim = reelFor('common', 1);
        for (let i = 0; i < 40; i++) sim.step(true);
        const lifted = sim.zonePos;
        expect(lifted).toBeGreaterThan(0);
        let bounced = false;
        for (let i = 0; i < 200; i++) {
            sim.step(false);
            if (sim.zonePos === 0 && sim.zoneVel > 0) bounced = true;
        }
        expect(bounced).toBe(true);
    });

    it('reelRand01 is a pure hash in [0, 1)', () => {
        for (let k = 0; k < 500; k++) {
            const v = reelRand01(42, k);
            expect(v).toBeGreaterThanOrEqual(0);
            expect(v).toBeLessThan(1);
            expect(reelRand01(42, k)).toBe(v);
        }
    });
});
