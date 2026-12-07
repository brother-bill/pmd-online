import { describe, expect, it } from 'vitest';
import { TestBed } from '@angular/core/testing';
import { SaveService } from '../../../core/services/save/save.service';
import { DatabaseService } from '../../../core/services/database/database.service';
import { TownRecordsService } from '../../../core/services/town-ledger/town-records.service';
import { FakeCollection } from '../../../core/services/database/database.testing';
import type { PmdProfile, PmdTownRecords } from '../../../core/services/database/database.service';
import { ServerClock } from '../../../core/services/clock/server-clock.service';
import { ShopRefreshService } from './shop-refresh.service';

/**
 * A dungeon clear brings the green Kecleon counter a delivery (owner
 * 2026-12-04, counted per game day since 2026-12-06), written through `TownRecordsService.recordFoodRestock`
 * onto `shopRefreshes.food`, beside the paid refreshes' day counts.
 */
let today = '2026-12-04';

function setup(seed: Partial<PmdTownRecords> = {}) {
    today = '2026-12-04';
    const town = new FakeCollection<PmdTownRecords & Record<string, unknown>>('id', [
        {
            id: 'main',
            pendingRegistrations: [],
            pendingReleases: [],
            pendingRunReports: [],
            pendingPrizes: [],
            collectedIds: [],
            updatedAt: '2026-12-04T00:00:00.000Z',
            ...seed,
        } as PmdTownRecords & Record<string, unknown>,
    ]);
    const collections = {
        pmdRoster: new FakeCollection('id', []),
        pmdProfile: new FakeCollection<PmdProfile & Record<string, unknown>>('id', []),
        pmdBag: new FakeCollection('itemId', []),
        pmdStorage: new FakeCollection('itemId', []),
        pmdMissions: new FakeCollection('id', []),
        pmdTownRecords: town,
    };
    TestBed.resetTestingModule();
    TestBed.configureTestingModule({
        providers: [
            {
                provide: DatabaseService,
                useValue: { collections: async () => collections, listRunStates: async () => [] },
            },
            { provide: ServerClock, useValue: { now: () => new Date(`${today}T12:00:00Z`) } },
        ],
    });
    TestBed.inject(SaveService);
    return {
        records: TestBed.inject(TownRecordsService),
        stored: () => town.rows[0] as unknown as PmdTownRecords,
    };
}

describe('TownRecordsService.recordFoodRestock', () => {
    it('records the first delivery on a save that never refreshed a counter', async () => {
        const { records, stored } = setup();
        await records.recordFoodRestock(77);
        expect(stored().shopRefreshes).toEqual({
            dateUtc: '',
            counts: {},
            food: { restock: 1, run: 77, sold: {}, told: false, day: '2026-12-04', ofDay: 1 },
        });
    });

    it("replaces the last delivery and leaves today's paid refreshes alone", async () => {
        const { records, stored } = setup({
            shopRefreshes: {
                dateUtc: '2026-12-04',
                counts: { items: 1 },
                food: { restock: 2, run: 5, sold: { apple_red: 1 }, told: true, day: '2026-12-04', ofDay: 1 },
            },
        });
        await records.recordFoodRestock(6);
        expect(stored().shopRefreshes).toEqual({
            dateUtc: '2026-12-04',
            counts: { items: 1 },
            food: { restock: 3, run: 6, sold: {}, told: false, day: '2026-12-04', ofDay: 2 },
        });
    });

    it("counts the game day's deliveries, and starts again on the next day", async () => {
        const { records, stored } = setup();
        await records.recordFoodRestock(1);
        await records.recordFoodRestock(2);
        await records.recordFoodRestock(3);
        expect(stored().shopRefreshes!.food).toMatchObject({ restock: 3, day: '2026-12-04', ofDay: 3 });
        today = '2026-12-05';
        await records.recordFoodRestock(4);
        expect(stored().shopRefreshes!.food).toMatchObject({ restock: 4, day: '2026-12-05', ofDay: 1 });
    });

    it('counts one clear once, however often it is recorded', async () => {
        const { records, stored } = setup();
        await records.recordFoodRestock(9);
        await records.recordFoodRestock(9);
        expect(stored().shopRefreshes!.food!.restock).toBe(1);
    });
});

describe('ShopRefreshService keeps the delivery over a new day', () => {
    it("drops yesterday's paid refresh counts and keeps the food delivery", () => {
        const food = { restock: 4, run: 1, sold: {}, told: true, day: '2026-12-03', ofDay: 2 };
        const next = new ShopRefreshService().recordRefresh(
            { dateUtc: '2026-12-03', counts: { items: 2 }, food },
            'items',
            '2026-12-04',
        );
        expect(next).toEqual({ dateUtc: '2026-12-04', counts: { items: 1 }, food });
    });
});
