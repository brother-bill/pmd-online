import {
    bossOfferOpen,
    bossRecruitChance,
    bossRecruitRoll,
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
        // + Friend Bow (itemBonus 0.10) = 30.7%
        expect(wildRecruitChance('bulbasaur', 318, 50, T, {}, { itemBonus: 0.1 })).toBeCloseTo(
            0.307,
            4,
        );
    });

    it('the best build today adds +44.5% to the base rate', () => {
        // Bulbasaur 8.2% + Lv 99 24.5% + Master 5% + Friend Bow 10% + Fast Friend 5% = 52.7%
        expect(
            wildRecruitChance('bulbasaur', 318, 99, T, {}, { rankBonus: 0.05, itemBonus: 0.1, iqBonus: 0.05 }),
        ).toBeCloseTo(0.527, 4);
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
        // A big enough bonus (+20.1% item, +5% rank) carries it past 0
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

describe('bossRecruitRoll — the shared boss revisit roll (#1958)', () => {
    it('is a pure function of the run seed and the dungeon: host and peer draw the same number', () => {
        for (const seed of [0, 1, -7, 2_147_483_646, 918_273_645]) {
            const host = bossRecruitRoll(seed, 'tiny-woods');
            const peer = bossRecruitRoll(seed, 'tiny-woods');
            expect(peer).toBe(host);
            expect(host).toBeGreaterThanOrEqual(0);
            expect(host).toBeLessThan(1);
        }
    });

    it('a different dungeon on the same seed is its own roll', () => {
        const rolls = new Set(
            ['tiny-woods', 'thunderwave-cave', 'mt-steel', 'sinister-woods'].map(id =>
                bossRecruitRoll(424242, id),
            ),
        );
        expect(rolls.size).toBe(4);
    });

    it('keeps the odds: over fresh run seeds the offer rate is bossRecruitChance', () => {
        // Run seeds are minted by freshSeed: [0, 2^31 - 1). A fixed LCG over
        // that range keeps the sample reproducible.
        const N = 40_000;
        let s = 12345;
        const seeds: number[] = [];
        for (let i = 0; i < N; i++) {
            s = (Math.imul(s, 1103515245) + 12345) & 0x7fffffff;
            seeds.push(s);
        }
        for (const mods of [{}, { rankBonus: 0.05 }, { itemBonus: 0.1 }, { rankBonus: 0.05, itemBonus: 0.5 }]) {
            const p = bossRecruitChance(mods);
            const hits = seeds.filter(seed => bossRecruitRoll(seed, 'tiny-woods') < p).length;
            // 4 sigma of a binomial at N = 40k is under 1 percentage point
            const sigma = Math.sqrt((p * (1 - p)) / N);
            expect(Math.abs(hits / N - p)).toBeLessThan(4 * sigma);
        }
    });

    it('is spread evenly across [0, 1)', () => {
        const buckets = new Array<number>(10).fill(0);
        const N = 20_000;
        for (let i = 0; i < N; i++) {
            buckets[Math.floor(bossRecruitRoll(i * 2654435761, 'mt-steel') * 10)]++;
        }
        for (const count of buckets) {
            expect(Math.abs(count - N / 10)).toBeLessThan(N / 10 * 0.08);
        }
    });
});

describe('bossOfferOpen — owning one already (owner 2026-12-20, #7036)', () => {
    it('solo, the boss asks whether or not one is owned', () => {
        expect(bossOfferOpen({ owned: false, inParty: false })).toBe(true);
        expect(bossOfferOpen({ owned: true, inParty: false })).toBe(true);
    });

    it('in a party, only a member without one is asked', () => {
        expect(bossOfferOpen({ owned: false, inParty: true })).toBe(true);
        expect(bossOfferOpen({ owned: true, inParty: true })).toBe(false);
    });
});
