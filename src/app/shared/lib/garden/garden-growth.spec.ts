import { describe, expect, it } from 'vitest';
import { gameDayStart } from '@singularity/pmd-contracts';
import { BALANCE } from '../../config/balance.config';
import { flowerColour } from '../../config/flower-genetics';
import type { FlowerStage } from '../../config/flower-genetics';
import {
    asFlower,
    dayKeyAdd,
    dryDays,
    initialFlowerState,
    plantedFlower,
    rollGarden,
    settleGrowth,
    sownBedState,
    wateredState,
} from './garden';
import type { FlowerState } from './garden';
import {
    HOUR_MS,
    boostCeiling,
    bloomedAtMs,
    growMsFor,
    nextStageAtMs,
    stageForGrown,
    withBoost,
} from './garden-growth';
import type { GrowthFields } from './garden-growth';
import { gardenHelpers } from './garden-tend';
import type { PlacedItem, RoomLayout } from '../home-layout/placement';

/**
 * Growth on the server clock (owner playtest #4607: "I just bought pink
 * lavender seeds, and when I planted them, they became a flower immediately
 * … should start out as a little dirt mound … grow to a flower after 1 day
 * … real life server time (24 hours)").
 *
 * What this file holds: the mound-to-bloom timeline in hours, the watered
 * boost, the migration of a save's growing beds onto the clock (and its
 * blooms staying blooms), and the promise the day roll has always made, now
 * with hours in it: an offline garden is the garden daily visits grow.
 */

const PINK_LAVENDER = 'flowers_lavender_2';
const DAY = '2026-11-22';
/** 3 PM on DAY in New York: the afternoon the bed is planted. */
const T = Date.UTC(2026, 10, 22, 20);

function yard(placed: PlacedItem[]): RoomLayout {
    return { id: 'yard', w: 8, h: 4, placed };
}

function bed(instanceId: string, x: number, state: FlowerState, furnitureId = PINK_LAVENDER): PlacedItem {
    return { instanceId, furnitureId, x, y: 1, rot: 0, layer: 'floor', state };
}

/** The stage `item` is settled to at `atMs`. */
function stageAt(item: PlacedItem, atMs: number): FlowerStage {
    return asFlower(settleGrowth(yard([item]), atMs).room.placed[0])!.state.stage;
}

describe('a bed the player plants (#4607)', () => {
    it('is a pink lavender mound at t, a sprout at t+8 h, a bud at t+16 h and in bloom at t+24 h', () => {
        const state = sownBedState(PINK_LAVENDER, T, DAY)!;
        expect(flowerColour('lavender', state.genes)).toBe('pink');
        expect(state).toEqual({ genes: '101', stage: 'seed', birthDay: DAY, plantedAt: T });
        // Unwatered: growth no longer needs water.
        expect(state.wateredDay).toBeUndefined();
        const item = bed('l', 1, state);
        expect(stageAt(item, T)).toBe('seed');
        expect(stageAt(item, T + 8 * HOUR_MS - 1)).toBe('seed');
        expect(stageAt(item, T + 8 * HOUR_MS)).toBe('sprout');
        expect(stageAt(item, T + 16 * HOUR_MS)).toBe('bud');
        expect(stageAt(item, T + 24 * HOUR_MS - 1)).toBe('bud');
        expect(stageAt(item, T + 24 * HOUR_MS)).toBe('bloom');
    });

    it('blooms at t+18 h when it is watered on its first day', () => {
        const planted = sownBedState(PINK_LAVENDER, T, DAY)!;
        // Watered an hour after planting: the stamp and the 6-hour boost.
        const watered = wateredState(planted, PINK_LAVENDER, DAY, T + HOUR_MS);
        expect(watered).toMatchObject({ wateredDay: DAY, boostMs: BALANCE.gardenGrowth.wateredBoostHours * HOUR_MS });
        const item = bed('l', 1, watered);
        expect(stageAt(item, T + 18 * HOUR_MS - 1)).toBe('bud');
        expect(stageAt(item, T + 18 * HOUR_MS)).toBe('bloom');
        expect(bloomedAtMs(watered, growMsFor(PINK_LAVENDER))).toBe(T + 18 * HOUR_MS);
        expect(nextStageAtMs(watered, growMsFor(PINK_LAVENDER))).toBe(T + 2 * HOUR_MS);
    });

    it('waits as a mound with no plantedAt on an untrusted clock, and grows only from its first trusted settle', () => {
        const offline = sownBedState(PINK_LAVENDER, undefined, DAY)!;
        expect(offline.plantedAt).toBeUndefined();
        const item = bed('l', 1, offline);
        // Neither the roll nor a settle without `migrate` (the untrusted
        // clock's) moves it, however long it waits.
        const room = yard([item]);
        expect(settleGrowth(room, T + 72 * HOUR_MS).room).toBe(room);
        expect(rollGarden({ room, tier: 4, plotSeed: 7, from: DAY, to: dayKeyAdd(DAY, 3), rain: false }).room.placed[0].state)
            .toMatchObject({ stage: 'seed' });
        // The first trusted settle plants it then, as a mound.
        const anchored = settleGrowth(room, T + 72 * HOUR_MS, { migrate: true }).room.placed[0];
        expect(anchored.state).toMatchObject({ stage: 'seed', plantedAt: T + 72 * HOUR_MS });
        expect(stageAt(anchored, T + 96 * HOUR_MS)).toBe('bloom');
    });

    it('is a crop bed planted the same way, and nothing at all for a sofa', () => {
        expect(sownBedState('crop_bed_reviver', T, DAY)).toEqual({ genes: '000', stage: 'seed', birthDay: DAY, plantedAt: T });
        expect(sownBedState('chest', T, DAY)).toBeUndefined();
    });
});

describe('a save from before #4607', () => {
    it('keeps a growing bed on its stage when the first trusted settle gives it a plantedAt', () => {
        const legacy = bed('s', 1, { genes: '101', stage: 'sprout', birthDay: '2026-11-20', wateredDay: '2026-11-21' });
        const migrated = settleGrowth(yard([legacy]), T, { migrate: true });
        const state = asFlower(migrated.room.placed[0])!.state;
        // Anchored at the START of its rung: a sprout is 8 h grown, at T.
        expect(state).toMatchObject({ stage: 'sprout', plantedAt: T - 8 * HOUR_MS });
        expect(migrated.events).toEqual([]);
        // …and it grows from there: a bud 8 h later, a bloom 16 h later.
        expect(stageAt(migrated.room.placed[0], T + 8 * HOUR_MS)).toBe('bud');
        expect(stageAt(migrated.room.placed[0], T + 16 * HOUR_MS)).toBe('bloom');
    });

    it('leaves an existing bloom a bloom, untouched', () => {
        const bloom = bed('b', 1, { genes: '101', stage: 'bloom', birthDay: '2026-11-01', wateredDay: DAY });
        const wilted = bed('w', 3, { genes: '101', stage: 'wilted', birthDay: '2026-11-01', wateredDay: '2026-11-18' });
        const room = yard([bloom, wilted]);
        const settled = settleGrowth(room, T + 1000 * HOUR_MS, { migrate: true });
        expect(settled.room).toBe(room);
        expect(settled.events).toEqual([]);
    });

    it('still plants the camp\'s own beds and the starter garden grown (initialFlowerState)', () => {
        expect(initialFlowerState(PINK_LAVENDER, DAY)).toMatchObject({ stage: 'bloom', wateredDay: DAY });
        const camp = plantedFlower({ instanceId: 'camp', furnitureId: PINK_LAVENDER, x: 1, y: 1, rot: 0, layer: 'floor' }, DAY);
        expect(asFlower(camp)!.state.stage).toBe('bloom');
    });
});

describe('the boost and its bound', () => {
    const growMs = growMsFor(PINK_LAVENDER);

    it('never carries growth past bloom from a boost alone', () => {
        // 20 h along: only 4 h are left to take off.
        const late: GrowthFields = { stage: 'bud', plantedAt: T - 20 * HOUR_MS };
        expect(boostCeiling(late, T, growMs)).toBe(4 * HOUR_MS);
        expect(withBoost(late, 6 * HOUR_MS, T, growMs).boostMs).toBe(4 * HOUR_MS);
        // A bed already past 1 gains nothing; a bloom, a wilt and an unplanted bed take no boost.
        const due: GrowthFields = { stage: 'bud', plantedAt: T - 30 * HOUR_MS };
        expect(withBoost(due, 6 * HOUR_MS, T, growMs)).toBe(due);
        const resting: GrowthFields[] = [{ stage: 'bloom', plantedAt: T }, { stage: 'seed' }];
        for (const fields of resting) {
            expect(withBoost(fields, 6 * HOUR_MS, T, growMs)).toBe(fields);
        }
        expect(stageForGrown(growMs, growMs)).toBe('bloom');
    });

    it('counts a bloom\'s dry days from no earlier than the day it opened', () => {
        // Planted on DAY, never watered, opened 24 h later on the next game day.
        const opened: FlowerState = { genes: '101', stage: 'bloom', birthDay: DAY, plantedAt: T };
        const next = dayKeyAdd(DAY, 1);
        expect(dryDays(opened, dayKeyAdd(DAY, 3), growMs)).toBe(2);
        // Without the growing time it reads from the birth day, as before #4607.
        expect(dryDays(opened, dayKeyAdd(DAY, 3))).toBe(3);
        expect(dryDays(opened, next, growMs)).toBe(0);
    });
});

describe('an offline garden is the garden daily visits grow (#4607)', () => {
    const FROM = '2026-04-10';
    const DAYS = 5;
    /** A visit at 9 AM New York on `day`: an instant inside it, after its 2 AM boundary. */
    const morning = (day: string) => gameDayStart(day)!.getTime() + 7 * HOUR_MS;
    const start = gameDayStart(FROM)!.getTime();

    /** Beds planted through the first day, a legacy bloom pair to breed, and a crop. */
    function garden(): RoomLayout {
        return {
            id: 'yard', w: 10, h: 6, placed: [
                bed('p1', 1, { genes: '101', stage: 'seed', birthDay: FROM, plantedAt: start + 3 * HOUR_MS, wateredDay: FROM, boostMs: 6 * HOUR_MS }),
                bed('p2', 2, { genes: '011', stage: 'seed', birthDay: FROM, plantedAt: start + 13 * HOUR_MS }),
                bed('p3', 6, { genes: '101', stage: 'sprout', birthDay: FROM, plantedAt: start - 5 * HOUR_MS }),
                bed('b1', 4, { genes: '111', stage: 'bloom', birthDay: '2026-04-01', wateredDay: FROM }, 'flowers_town_3'),
                { ...bed('b2', 5, { genes: '111', stage: 'bloom', birthDay: '2026-04-01', wateredDay: FROM }, 'flowers_town_3'), y: 2 },
                bed('c', 8, { genes: '000', stage: 'seed', birthDay: FROM, plantedAt: start + 20 * HOUR_MS }, 'crop_bed_reviver'),
            ],
        };
    }

    it('after a 5-day catch-up equals 5 daily visits, rain, residents, weeds and breeding included', () => {
        const helpers = gardenHelpers([{ species: 'Oddish', types: ['Grass', 'Poison'] }]);
        const until = dayKeyAdd(FROM, DAYS);
        let bred = 0;
        let bloomed = 0;
        for (let plotSeed = 1; plotSeed <= 40; plotSeed++) {
            const options = { tier: 4, plotSeed, helpers, seasons: true, weeds: true };
            // Daily: each morning's roll, then the live settle at the visit.
            let daily = garden();
            for (let day = 0; day < DAYS; day++) {
                const to = dayKeyAdd(FROM, day + 1);
                daily = rollGarden({ ...options, room: daily, from: dayKeyAdd(FROM, day), to }).room;
                daily = settleGrowth(daily, morning(to), { migrate: true }).room;
                daily = JSON.parse(JSON.stringify(daily)) as RoomLayout;
            }
            // Offline: one catch-up roll and one settle, at the same last morning.
            const rolled = rollGarden({ ...options, room: garden(), from: FROM, to: until });
            const offline = settleGrowth(rolled.room, morning(until), { migrate: true }).room;
            expect(JSON.parse(JSON.stringify(offline)), `plot seed ${plotSeed}`).toEqual(daily);
            bred += rolled.events.filter(event => event.kind === 'seeded').length;
            bloomed += rolled.events.filter(event => event.kind === 'bloomed').length;
        }
        // The walk has to exercise what it claims to.
        expect(bred).toBeGreaterThan(0);
        expect(bloomed).toBeGreaterThan(0);
    });

    it('settles growth at each boundary first, so a bed that opened offline breeds the day after', () => {
        // Two seeds planted together at the start of FROM open at the next
        // boundary; watered on day 2 they are parents at the end of it.
        const pair = (): RoomLayout => yard([
            bed('a', 2, { genes: '101', stage: 'seed', birthDay: FROM, plantedAt: start }),
            bed('b', 3, { genes: '101', stage: 'seed', birthDay: FROM, plantedAt: start }),
        ]);
        let seeded = 0;
        for (let plotSeed = 1; plotSeed <= 60; plotSeed++) {
            // Rain every day stands in for a watering can nobody is holding.
            const result = rollGarden({ room: pair(), tier: 4, plotSeed, from: FROM, to: dayKeyAdd(FROM, 2), rain: true });
            const kinds = result.events.map(event => `${event.dayKey}:${event.kind}`);
            expect(kinds.slice(0, 2)).toEqual([`${dayKeyAdd(FROM, 1)}:bloomed`, `${dayKeyAdd(FROM, 1)}:bloomed`]);
            // Never a seed the morning they opened: a bloom is a parent from the day after.
            expect(kinds).not.toContain(`${dayKeyAdd(FROM, 1)}:seeded`);
            seeded += result.events.filter(event => event.kind === 'seeded').length;
            for (const child of result.room.placed.slice(2)) {
                expect(child.state).toMatchObject({ stage: 'seed', plantedAt: gameDayStart(dayKeyAdd(FROM, 2))!.getTime() });
            }
        }
        expect(seeded).toBeGreaterThan(0);
    });
});
