import { BALANCE } from '../../../shared/config/balance.config';
import {
    HOME_TIERS,
    HOME_TIER_COUNT,
    clampHomeTier,
    homeGateSatisfied,
    homeTier,
} from './home.config';

describe('home.config', () => {
    it('defines the five tiers in order, campsite first', () => {
        expect(HOME_TIERS.map(t => t.id)).toEqual([
            'campsite',
            'cabin',
            'house',
            'extension',
            'yard',
        ]);
        expect(HOME_TIERS.map(t => t.tier)).toEqual([0, 1, 2, 3, 4]);
    });

    it('keeps every loan number in BALANCE (campsite free)', () => {
        expect(homeTier(0)?.loanPoke).toBe(0);
        expect(homeTier(1)?.loanPoke).toBe(BALANCE.homeLoanTier1);
        expect(homeTier(2)?.loanPoke).toBe(BALANCE.homeLoanTier2);
        expect(homeTier(3)?.loanPoke).toBe(BALANCE.homeLoanTier3);
        expect(homeTier(4)?.loanPoke).toBe(BALANCE.homeLoanTier4);
    });

    it('gates the campsite on the square.plot beat', () => {
        const gate = homeTier(0)!.unlock;
        expect(
            homeGateSatisfied(gate, { hasBeat: b => b === 'square.plot', ownedTier: -1 }),
        ).toBe(true);
        expect(homeGateSatisfied(gate, { hasBeat: () => false, ownedTier: -1 })).toBe(false);
    });

    it('gates each later tier on owning the previous one', () => {
        for (const def of HOME_TIERS.slice(1)) {
            expect(
                homeGateSatisfied(def.unlock, { hasBeat: () => false, ownedTier: def.tier - 1 }),
            ).toBe(true);
            expect(
                homeGateSatisfied(def.unlock, { hasBeat: () => false, ownedTier: def.tier - 2 }),
            ).toBe(false);
        }
    });

    it('lists a Persian hint line for every locked tier', () => {
        expect(homeTier(0)?.hintKey).toBeUndefined();
        for (const def of HOME_TIERS.slice(1)) {
            expect(def.hintKey).toBe(`story.home.persian.tier${def.tier}.hint`);
        }
    });

    describe('clampHomeTier', () => {
        it('counts the tiers HOME_TIERS defines', () => {
            expect(HOME_TIER_COUNT).toBe(HOME_TIERS.length);
        });

        it('passes every real tier through unchanged', () => {
            for (const def of HOME_TIERS) expect(clampHomeTier(def.tier)).toBe(def.tier);
        });

        it('clamps out-of-range, fractional and non-numeric tiers to a real one', () => {
            const last = HOME_TIER_COUNT - 1;
            expect(clampHomeTier(-1)).toBe(0);
            expect(clampHomeTier(-Infinity)).toBe(0);
            expect(clampHomeTier(Number.NaN)).toBe(0);
            expect(clampHomeTier(1.9)).toBe(1);
            expect(clampHomeTier(-0.5)).toBe(0);
            expect(clampHomeTier(last + 1)).toBe(last);
            expect(clampHomeTier(99)).toBe(last);
            expect(clampHomeTier(Infinity)).toBe(last);
        });
    });
});
