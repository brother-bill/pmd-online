import { pmdTownRecordsSchema } from './database.schema';
import type { PmdHomeRecord, PmdTownRecords } from './database.service';
import type { PmdFishingRecord } from '../../../shared/types/records/fishing';
import type { YardRecords } from '../../../shared/lib/minigames/yard-tickets';
import type { PmdDojoRecord } from '../../../shared/lib/records/dojo-tickets';
import type { PmdDailyRecord } from '../../../shared/lib/records/daily-records';
import type { PmdRestaurantRecord } from '../../../features/restaurant/lib/economy/restaurant-records';
import type { PmdWardrobeRecord } from '../wardrobe/wardrobe-records';
import type { PmdCraftingRecord } from '../../../shared/lib/records/crafting-records';
import type { PmdPlaytimeRecord } from '../../../shared/lib/records/playtime-records';
import type { PmdEggsRecord } from '../../../shared/lib/records/egg-records';

/**
 * Every field the `PmdTownRecords` type can carry must be declared in the
 * RxDB schema, because the schema has `additionalProperties: false` and RxDB
 * rejects the WHOLE document (error VD2) when a write carries a key the
 * schema does not know.
 *
 * That is not hypothetical: the shop-refresh feature (a5dea3a) added
 * `shopRefreshes` to the TypeScript type and to the dialog's write path, but
 * not to this schema. Lint, tsc and every unit spec stayed green — the fake
 * collections do not validate — and in production every refresh write was
 * rejected, so the shop never refreshed (2026-09-22).
 *
 * `Required<PmdTownRecords>` forces this literal to name every field of the
 * type. Adding a field to the type without adding it here fails typecheck;
 * adding it here without adding it to the schema fails this spec. Values are
 * irrelevant — only the keys are checked — so the nested records are cast.
 */
const everyField: Required<PmdTownRecords> = {
    id: 'main',
    tickets: {},
    ticketDay: {},
    quickChatUnlocked: [],
    mutedPeers: [],
    chatOptIn: false,
    fishing: {} as PmdFishingRecord,
    yard: {} as YardRecords,
    dojo: {} as PmdDojoRecord,
    daily: {} as PmdDailyRecord,
    home: {} as PmdHomeRecord,
    restaurant: {} as PmdRestaurantRecord,
    wardrobe: {} as PmdWardrobeRecord,
    crafting: {} as PmdCraftingRecord,
    playtime: {} as PmdPlaytimeRecord,
    eggs: {} as PmdEggsRecord,
    bossesTaken: { v: 1, marks: [] },
    dungeonClears: { v: 1, byDungeon: {} },
    shopRefreshes: { dateUtc: '2026-09-22', counts: { items: 1 } },
    shopSales: { dateUtc: '2026-09-27', sold: { items: { '0': { 'oran-berry': 1 } } } },
    pendingRegistrations: [],
    pendingAcquisitions: [],
    pendingReceipts: [],
    pendingReleases: [],
    pendingRunReports: [],
    pendingPrizes: [],
    collectedIds: [],
    attestation: null,
    updatedAt: '2026-09-22T00:00:00.000Z',
};

describe('pmdTownRecordsSchema', () => {
    it('declares every field of PmdTownRecords, so no write is rejected as an additional property', () => {
        const declared = new Set(Object.keys(pmdTownRecordsSchema.properties));
        const missing = Object.keys(everyField).filter(key => !declared.has(key));
        expect(missing).toEqual([]);
    });

    it('is at version 13, the bump that added dungeonClears (v12 pendingReceipts, v11 bossesTaken, v10 eggs, v9 playtime, v8 pendingAcquisitions, v7 crafting, v6 shopSales, v5 wardrobe, v4 restaurant, v3 shopRefreshes)', () => {
        expect(pmdTownRecordsSchema.version).toBe(13);
        expect(pmdTownRecordsSchema.properties.dungeonClears).toEqual({ type: 'object' });
        expect(pmdTownRecordsSchema.properties.bossesTaken).toEqual({ type: 'object' });
        expect(pmdTownRecordsSchema.properties.eggs).toEqual({ type: 'object' });
        expect(pmdTownRecordsSchema.properties.playtime).toEqual({ type: 'object' });
        expect(pmdTownRecordsSchema.properties.pendingAcquisitions).toEqual({
            type: 'array',
            items: { type: 'object' },
        });
        expect(pmdTownRecordsSchema.properties.crafting).toEqual({ type: 'object' });
        expect(pmdTownRecordsSchema.properties.shopRefreshes).toEqual({ type: 'object' });
        expect(pmdTownRecordsSchema.properties.shopSales).toEqual({ type: 'object' });
        expect(pmdTownRecordsSchema.properties.restaurant).toEqual({ type: 'object' });
        expect(pmdTownRecordsSchema.properties.wardrobe).toEqual({ type: 'object' });
    });
});
