import { BALANCE } from './balance.config';
import { HOME_TIERS, homeGateSatisfied, homeTier } from './home.config';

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
});
