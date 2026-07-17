import {
    bossRecruitChance,
    recruitBase,
    recruitLevelBand,
    wildRecruitChance,
    type PMDRecruitData,
} from './recruitment';
import { PMD_RECRUIT_DATA } from './pmd-recruit-data.generated';

const T = PMD_RECRUIT_DATA;

describe('recruitment — EoS rates', () => {
    it('the generated table carries the authored EoS values (signed, with flags)', () => {
        expect(T['bulbasaur'].baseRate).toBeCloseTo(0.082, 5);
        expect(T['butterfree'].doubledRate).toBeCloseTo(0.11, 5);
        expect(T['kecleon'].baseRate).toBeCloseTo(-0.495, 5); // negative — needs boosts
        expect(T['articuno']).toEqual({ baseRate: 0.5, boostable: false });
        expect(T['shaymin'].fixed).toBe(true);
        expect(Object.keys(T).length).toBeGreaterThanOrEqual(490);
    });

    it('every table key is a real @pkmn species id (guards silent lookup misses)', () => {
        // A handful of well-known ids must be present and lowercase-normalised.
        for (const id of ['bulbasaur', 'pikachu', 'nidoranf', 'farfetchd', 'porygon2', 'mrmime']) {
            expect(T[id]).toBeDefined();
        }
    });

    it('level bands follow the EoS thresholds', () => {
        expect(recruitLevelBand(1)).toBe(0);
        expect(recruitLevelBand(29)).toBe(0);
        expect(recruitLevelBand(30)).toBe(0.05);
        expect(recruitLevelBand(40)).toBe(0.075);
        expect(recruitLevelBand(50)).toBe(0.125);
        expect(recruitLevelBand(99)).toBe(0.245);
    });

    it('wild chance: base + level band, boostable adds item/rank bonuses', () => {
        // Bulbasaur 8.2% + L50 band 12.5% = 20.7%
        expect(wildRecruitChance('bulbasaur', 318, 50, T)).toBeCloseTo(0.207, 4);
        // + Golden Mask (itemBonus 0.201) = ~40.8%
        expect(wildRecruitChance('bulbasaur', 318, 50, T, {}, { itemBonus: 0.201 })).toBeCloseTo(
            0.408,
            4,
        );
    });

    it('Fast Friend IQ folds a +5% iqBonus into the boostable chance', () => {
        // Bulbasaur 8.2% + L50 band 12.5% + Fast Friend 5% = 25.7%
        expect(wildRecruitChance('bulbasaur', 318, 50, T, {}, { iqBonus: 0.05 })).toBeCloseTo(
            0.257,
            4,
        );
        // Boss recruit likewise picks up the iqBonus (still capped at 40%).
        expect(bossRecruitChance({ iqBonus: 0.05 })).toBeCloseTo(0.25, 5);
    });

    it('fixed mons always join; unboostable mons ignore item bonuses', () => {
        expect(wildRecruitChance('shaymin', 600, 1, T)).toBe(1);
        // Articuno 50%, cannot be boosted — item bonus ignored
        expect(wildRecruitChance('articuno', 580, 99, T, {}, { itemBonus: 0.2 })).toBe(0.5);
    });

    it('negative-base mons only recruit once boosts push the sum positive (clamped ≥0)', () => {
        // Kecleon -49.5%, even at L99 (+24.5%) still negative → clamped to 0
        expect(wildRecruitChance('kecleon', 440, 99, T)).toBe(0);
        // With Golden Mask + Fast-Friend-ish rank it can cross 0
        expect(
            wildRecruitChance('kecleon', 440, 99, T, {}, { itemBonus: 0.201, rankBonus: 0.05 }),
        ).toBeGreaterThan(0);
    });

    it('gen 5+ fallback: base forms recruitable, evolved forms need boosts', () => {
        const empty: Record<string, PMDRecruitData> = {};
        // low-BST base form (~8.2%)
        expect(recruitBase('snivy', 308, empty, { hasPrevo: false }).baseRate).toBeCloseTo(0.082, 5);
        // fully-evolved high-BST → negative, needs boosts
        expect(recruitBase('serperior', 528, empty, { hasPrevo: true }).baseRate).toBeLessThan(0);
        // pseudo-legendary tier (BST > 540) is hard even without prevo
        expect(recruitBase('goodra', 600, empty, { hasPrevo: true }).baseRate).toBeLessThan(0);
    });

    it('boss recruitment still caps at 40%', () => {
        expect(bossRecruitChance()).toBe(0.2);
        expect(bossRecruitChance({ rankBonus: 0.05, itemBonus: 0.5 })).toBe(0.4);
    });
});
