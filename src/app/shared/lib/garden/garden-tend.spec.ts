import { describe, expect, it } from 'vitest';
import { BALANCE } from '../../config/balance.config';
import { CAMP_SEASONS, seasonOfDay } from '../../config/week-season';
import {
    GARDEN_SEASONS,
    bestWateringCan,
    breedChance,
    carriesLuckyCharm,
    gardenHelpers,
    gardenSeason,
    isWateringCan,
    luckyCharmBonus,
    pruneTendMarks,
    sanitizeGardenRecord,
    seasonModifiers,
    startsRadiantChain,
    tendBonus,
    wateringCanAt,
    withTendMark,
} from './garden-tend';
import { emptyGardenRecord } from './garden';
import type { PmdGardenRecord } from '../../types/records/garden';

/**
 * Garden v2's tending rules (doc 31 §2.4): the cans, friends, residents,
 * seasons and Lucky Charm that move a breed chance, and the clamp on the v2
 * record fields.
 */

const CANS = BALANCE.gardenV2.wateringCans;

describe('watering can tiers', () => {
    it('picks the best can the bag holds, by its place in the table', () => {
        expect(bestWateringCan([])).toBe(-1);
        expect(bestWateringCan(['apple'])).toBe(-1);
        expect(bestWateringCan([CANS[0].itemId])).toBe(0);
        expect(bestWateringCan([CANS[2].itemId, CANS[0].itemId])).toBe(2);
        expect(bestWateringCan([CANS[1].itemId])).toBe(1);
    });

    it('starts with D4\'s can, which waters one bed and adds nothing', () => {
        expect(CANS[0].itemId).toBe('watering_can');
        expect(CANS[0].reach).toBe(0);
        expect(CANS[0].breedBonus).toBe(0);
        expect(CANS[0].radiant).toBe(false);
    });

    it('gets better up the table, never worse', () => {
        for (let i = 1; i < CANS.length; i++) {
            expect(CANS[i].reach).toBeGreaterThanOrEqual(CANS[i - 1].reach);
            expect(CANS[i].breedBonus).toBeGreaterThan(CANS[i - 1].breedBonus);
        }
        expect(CANS.filter(can => can.radiant)).toHaveLength(1);
        expect(CANS[CANS.length - 1].radiant).toBe(true);
        for (const can of CANS) expect(isWateringCan(can.itemId)).toBe(true);
        expect(isWateringCan('shovel')).toBe(false);
        expect(wateringCanAt(-1)).toBeUndefined();
        expect(wateringCanAt(99)).toBeUndefined();
    });
});

describe('seasons', () => {
    it("are the camps' own, a week each, turning on Monday (owner 2026-12-24)", () => {
        expect([...GARDEN_SEASONS].sort()).toEqual([...CAMP_SEASONS].sort());
        expect(gardenSeason('2026-12-27')).toBe('winter');
        expect(gardenSeason('2026-12-28')).toBe('spring');
        expect(gardenSeason('2027-01-03')).toBe('spring');
        expect(gardenSeason('2027-01-04')).toBe('summer');
        expect(gardenSeason('2027-01-11')).toBe('autumn');
        expect(gardenSeason('2027-01-18')).toBe('winter');
        for (const day of ['2026-04-10', '2026-07-01', '2027-02-01']) expect(gardenSeason(day)).toBe(seasonOfDay(day));
        expect(gardenSeason('not a day')).toBeUndefined();
        expect(seasonModifiers('nope')).toEqual({ breedBonus: 0, weedFactor: 1, cloverFactor: 1 });
    });

    it('grows no weeds in winter and breeds best in spring', () => {
        expect(seasonModifiers('2027-01-18').weedFactor).toBe(0);
        const bonuses = GARDEN_SEASONS.map(season => BALANCE.gardenV2.seasons[season].breedBonus);
        expect(seasonModifiers('2026-12-28').breedBonus).toBe(Math.max(...bonuses));
    });
});

describe('residents who help', () => {
    it('sends Grass types to water, Bug types to pollinate, and a Combee for honey', () => {
        const help = gardenHelpers([
            { species: 'Oddish', types: ['Grass', 'Poison'] },
            { species: 'Ledyba', types: ['Bug', 'Flying'] },
            { species: 'Combee', types: ['Bug', 'Flying'] },
            { species: 'Machop', types: ['Fighting'] },
        ]);
        expect(help.waters).toBe(BALANCE.gardenV2.helpers.grassWatersEach);
        expect(help.waterers).toEqual(['Oddish']);
        expect(help.breedBonus).toBeCloseTo(2 * BALANCE.gardenV2.helpers.bugBreedBonus);
        expect(help.honey).toBe(true);
    });

    it('counts each kind of helper only up to its cap', () => {
        const grass = Array.from({ length: 6 }, (_, i) => ({ species: `Grass${i}`, types: ['Grass'] }));
        const bugs = Array.from({ length: 6 }, (_, i) => ({ species: `Bug${i}`, types: ['Bug'] }));
        const help = gardenHelpers([...grass, ...bugs]);
        expect(help.waters).toBe(BALANCE.gardenV2.helpers.grassMax * BALANCE.gardenV2.helpers.grassWatersEach);
        expect(help.breedBonus).toBeCloseTo(BALANCE.gardenV2.helpers.bugMax * BALANCE.gardenV2.helpers.bugBreedBonus);
        expect(help.honey).toBe(false);
    });

    it('does not care what order the residents moved in', () => {
        const a = [{ species: 'Bellsprout', types: ['Grass'] }, { species: 'Oddish', types: ['Grass'] }, { species: 'Sunkern', types: ['Grass'] }];
        expect(gardenHelpers(a)).toEqual(gardenHelpers([...a].reverse()));
        expect(gardenHelpers([])).toEqual({ waters: 0, waterers: [], breedBonus: 0, honey: false });
    });
});

describe('the breed chance', () => {
    const day = '2026-05-01';

    it('adds the can and the friends who watered, on that day only', () => {
        expect(tendBonus(undefined, day)).toBe(0);
        expect(tendBonus({ day, can: 0 }, day)).toBe(0);
        expect(tendBonus({ day, can: 2 }, day)).toBeCloseTo(CANS[2].breedBonus);
        expect(tendBonus({ day, visitors: ['a'] }, day)).toBeCloseTo(BALANCE.gardenV2.visitorBreedBonus);
        expect(tendBonus({ day, can: 2, visitors: ['a', 'b', 'c', 'd'] }, day)).toBeCloseTo(
            CANS[2].breedBonus + BALANCE.gardenV2.visitorBonusMax * BALANCE.gardenV2.visitorBreedBonus,
        );
        expect(tendBonus({ day: '2026-04-30', can: 2, visitors: ['a'] }, day)).toBe(0);
    });

    it('keeps the base when there is no bonus, and caps a stack of them', () => {
        expect(breedChance(BALANCE.flowerBreedChance, 0)).toBe(BALANCE.flowerBreedChance);
        expect(breedChance(0.25, 0.1)).toBeCloseTo(0.35);
        expect(breedChance(0.25, 5)).toBe(BALANCE.gardenV2.breedChanceCap);
        expect(breedChance(0.25, -5)).toBe(0);
        // A base already over the cap is never cut by v2.
        expect(breedChance(0.9, 0.1)).toBe(0.9);
    });

    it('lets a Lucky Charm in the bag add a little, once, and never past the cap', () => {
        expect(carriesLuckyCharm([])).toBe(false);
        expect(carriesLuckyCharm(['lucky_clover', 'string'])).toBe(false);
        expect(carriesLuckyCharm(new Set(['watering_can', 'lucky_charm']))).toBe(true);
        expect(carriesLuckyCharm(['lucky_charm', 'lucky_charm'])).toBe(true);
        expect(luckyCharmBonus(false)).toBe(0);
        const lift = luckyCharmBonus(true);
        expect(lift).toBe(BALANCE.gardenV2.luckyCharmBreedBonus);
        // A little: above nothing, and below the smallest thing a player
        // works for (a Copper can, a Bug resident, one friend's water).
        expect(lift).toBeGreaterThan(0);
        expect(lift).toBeLessThan(Math.min(CANS[1].breedBonus, BALANCE.gardenV2.helpers.bugBreedBonus, BALANCE.gardenV2.visitorBreedBonus));
        expect(breedChance(BALANCE.flowerBreedChance, lift)).toBeCloseTo(BALANCE.flowerBreedChance + lift);
        // On top of every other bonus it is still held to the cap.
        const everything = tendBonus({ day, can: 2, visitors: ['a', 'b'] }, day) + 2 * BALANCE.gardenV2.helpers.bugBreedBonus;
        expect(breedChance(BALANCE.flowerBreedChance, everything + lift)).toBeLessThanOrEqual(BALANCE.gardenV2.breedChanceCap);
    });

    it('starts the radiant chain only from a hybrid genotype watered with the radiant can', () => {
        const radiantCan = CANS.findIndex(can => can.radiant);
        expect(startsRadiantChain('daisy', '222', { day, can: radiantCan }, day)).toBe(true);
        expect(startsRadiantChain('daisy', '222+', { day, can: radiantCan }, day)).toBe(true);
        expect(startsRadiantChain('daisy', '221', { day, can: radiantCan }, day)).toBe(false);
        expect(startsRadiantChain('daisy', '222', { day, can: 0 }, day)).toBe(false);
        expect(startsRadiantChain('daisy', '222', { day: '2026-04-01', can: radiantCan }, day)).toBe(false);
        expect(startsRadiantChain('daisy', '222', undefined, day)).toBe(false);
        // Hibiscus has no hybrid, so its 222 is not a hybrid and starts nothing.
        expect(startsRadiantChain('hibiscus', '222', { day, can: radiantCan }, day)).toBe(false);
    });
});

describe('the v2 record (saves migrate by having nothing to migrate)', () => {
    it('hands a pre-v2 record back as the same object', () => {
        const rec: PmdGardenRecord = { ...emptyGardenRecord(), seed: 4, rolledDay: '2026-05-01', firstBloom: { 'daisy:red': '2026-05-01' } };
        expect(sanitizeGardenRecord(rec)).toBe(rec);
        const clean: PmdGardenRecord = {
            ...rec,
            radiant: { daisy: '2026-05-02' },
            tended: { a: { day: '2026-05-01', can: 1, visitors: ['x'] } },
            seedBags: [{ species: 'pansy', genes: '222' }],
        };
        expect(sanitizeGardenRecord(clean)).toBe(clean);
    });

    it('clamps everything a later build or a bad write could leave behind', () => {
        const dirty = {
            ...emptyGardenRecord(),
            radiant: { daisy: '2026-05-02', bramble: '2026-05-02', lily: 'soon' },
            tended: {
                a: { day: '2026-05-01', can: 99, visitors: ['x', 'x', 7, ''] },
                b: { day: 'yesterday' },
                c: 'nope',
            },
            seedBags: [
                { species: 'pansy', genes: '222' },
                { species: 'pansy', genes: '333' },
                { species: 'bramble', genes: '111' },
                { species: 'daisy', genes: '012+' },
                'pansy:222',
            ],
        } as unknown as PmdGardenRecord;
        const clean = sanitizeGardenRecord(dirty);
        expect(clean.radiant).toEqual({ daisy: '2026-05-02' });
        expect(clean.tended).toEqual({ a: { day: '2026-05-01', visitors: ['x'] } });
        expect(clean.seedBags).toEqual([{ species: 'pansy', genes: '222' }, { species: 'daisy', genes: '012+' }]);
    });

    it('caps the seed bags', () => {
        const many = Array.from({ length: BALANCE.gardenV2.seedBagCap + 5 }, () => ({ species: 'daisy' as const, genes: '111' }));
        expect(sanitizeGardenRecord({ ...emptyGardenRecord(), seedBags: many }).seedBags).toHaveLength(BALANCE.gardenV2.seedBagCap);
    });

    it('keeps a mark for one night, and replaces an old one rather than merging it', () => {
        const old = withTendMark(undefined, 'a', '2026-05-01', mark => ({ ...mark, can: 2, visitors: ['x'] }));
        const fresh = withTendMark(old, 'a', '2026-05-02', mark => ({ ...mark, composted: true }));
        expect(fresh['a']).toEqual({ day: '2026-05-02', composted: true });
        const both = withTendMark(fresh, 'b', '2026-05-01', mark => ({ ...mark, can: 1 }));
        expect(pruneTendMarks(both, '2026-05-02')).toEqual({ a: { day: '2026-05-02', composted: true } });
        const kept = { a: { day: '2026-05-02' } };
        expect(pruneTendMarks(kept, '2026-05-02')).toBe(kept);
        expect(pruneTendMarks(undefined, '2026-05-02')).toBeUndefined();
    });
});
