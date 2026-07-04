import { bossRecruitChance, wildRecruitBase, wildRecruitChance } from './recruitment';

describe('recruitment math', () => {
    it('bands wild base chance by BST (doc 03 §3)', () => {
        expect(wildRecruitBase(250)).toBe(0.12);
        expect(wildRecruitBase(300)).toBe(0.12);
        expect(wildRecruitBase(301)).toBe(0.08);
        expect(wildRecruitBase(420)).toBe(0.08);
        expect(wildRecruitBase(421)).toBe(0.04);
        expect(wildRecruitBase(540)).toBe(0.04);
        expect(wildRecruitBase(600)).toBe(0.02);
    });

    it('adds +0.1% per leader level over the enemy, capped at +5%', () => {
        expect(wildRecruitChance(300, 20, 10)).toBeCloseTo(0.12 + 0.01, 10);
        expect(wildRecruitChance(300, 100, 1)).toBeCloseTo(0.12 + 0.05, 10); // capped
        expect(wildRecruitChance(300, 5, 10)).toBeCloseTo(0.12, 10); // never negative
    });

    it('stacks rank and Friend Bow modifiers', () => {
        expect(
            wildRecruitChance(300, 10, 10, { rankBonus: 0.05, friendBowBonus: 0.1 }),
        ).toBeCloseTo(0.27, 10);
    });

    it('boss recruitment: 20% base, hard cap 40%', () => {
        expect(bossRecruitChance()).toBeCloseTo(0.2, 10);
        expect(bossRecruitChance({ rankBonus: 0.05, friendBowBonus: 0.1 })).toBeCloseTo(0.35, 10);
        expect(bossRecruitChance({ rankBonus: 0.5, friendBowBonus: 0.5 })).toBe(0.4);
    });
});
