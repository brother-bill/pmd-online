import { describe, expect, it } from 'vitest';

import { BALANCE } from '../../../shared/config/balance.config';
import { ReelSim, type ReelTier, reelAutoHold, reelParamsFor, reelRand01 } from './reel-sim';

const TIERS: readonly ReelTier[] = ['junk', 'common', 'uncommon', 'rare', 'veryRare', 'legendary'];
/** Two minutes of reel: far past any real fight, so a loop here always ends. */
const MAX_STEPS = 60 * 120;
const SEEDS = Array.from({ length: 40 }, (_, i) => 1 + i * 7919);

function play(sim: ReelSim, controller: (sim: ReelSim) => boolean): ReelSim {
    while (!sim.outcome && sim.stepN < MAX_STEPS) sim.step(controller(sim));
    return sim;
}

function reelFor(tier: ReelTier, seed: number): ReelSim {
    return new ReelSim(reelParamsFor({ tier, seed, species: 'Magikarp', rod: 'old' }));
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

    it('with no input the fish always gets away, and quickly, on every rod', () => {
        // Wide on purpose: an untouched band used to land about 1 reel in 5
        // with today's calm numbers, which 40 seeds never met.
        const seeds = Array.from({ length: 500 }, (_, i) => 1 + i * 104_729);
        for (const rod of ['old', 'good', 'super'] as const) {
            for (const tier of TIERS) {
                for (const seed of seeds) {
                    const sim = new ReelSim(reelParamsFor({ tier, seed, species: 'Magikarp', rod }));
                    play(sim, () => false);
                    const label = `${tier} ${rod} seed ${seed}`;
                    expect(sim.outcome, label).toBe('escaped');
                    // The free second, then a steady drain: well under ten seconds.
                    expect(sim.stepN, label).toBeLessThan(60 * 10);
                    // The band never left the bottom.
                    expect(sim.zonePos, label).toBe(0);
                }
            }
        }
    });

    it('a band left on the bottom lands nothing, even when the fish darts into it', () => {
        // Seed 674966233 is one whose darts sit low enough that, before
        // `reeled`, the untouched band filled the meter and landed it.
        const sim = reelFor('common', 674_966_233);
        let metFish = false;
        while (!sim.outcome && sim.stepN < MAX_STEPS) {
            sim.step(false);
            if (sim.inZone) metFish = true;
        }
        expect(metFish).toBe(true);
        expect(sim.outcome).toBe('escaped');
    });

    it('holding without letting go pins the band to the top', () => {
        // Where the band goes, not whether the fish lands: with the calm
        // numbers every reel has (owner 2026-11-20) a band held at the top
        // lands most fish whose darts stay high (measured over 500 seeds on an
        // Old Rod: 452 commons, 175 legendaries), and seed 6 is one that
        // darts low and gets away.
        const sim = reelFor('common', 6);
        for (let i = 0; i < 120 && !sim.outcome; i++) sim.step(true);
        expect(sim.zonePos + sim.zoneSize).toBeCloseTo(1, 9);
        expect(play(sim, () => true).outcome).toBe('escaped');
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

    it('every reel is the calm one (the old Easy reel numbers), and a better rod widens the band on top', () => {
        const R = BALANCE.fishReel;
        expect(R.calm).toEqual({ zone: 0.12, speed: 0.6, fill: 1.25, drain: 0.5 });
        const none = reelParamsFor({ tier: 'rare', seed: 1 });
        const old = reelParamsFor({ tier: 'rare', seed: 1, rod: 'old' });
        const sup = reelParamsFor({ tier: 'rare', seed: 1, rod: 'super' });
        for (const p of [none, old, sup]) {
            expect(p.speed).toBe(R.calm.speed);
            expect(p.fill).toBe(R.calm.fill);
            expect(p.drain).toBe(R.calm.drain);
        }
        expect(old.zone).toBeCloseTo(R.zoneBase - R.zonePerDiff * old.diff + R.calm.zone, 9);
        expect(sup.zone).toBeCloseTo(old.zone + R.rodZone.super, 9);
        expect(sup.zone).toBeGreaterThan(old.zone);
        // The rod changes the band, not the fish.
        expect(sup.diff).toBe(old.diff);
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
