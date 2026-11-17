import { afterEach, describe, expect, it, vi } from 'vitest';
import { TestBed } from '@angular/core/testing';
import type { Provider } from '@angular/core';
import { DatabaseService } from '../../../core/services/database/database.service';
import { TownRecordsService } from '../../../core/services/town-ledger/town-records.service';
import { FakeCollection } from '../../../core/services/database/database.testing';
import type { PmdProfile, PmdTownRecords } from '../../../core/services/database/database.service';
import { PmdAuthService } from '../../../core/services/auth/pmd-auth.service';
import { ServerClock } from '../../../core/services/clock/server-clock.service';
import { BALANCE } from '../../../shared/config/balance.config';
import { emptyGardenRecord } from '../../../shared/lib/garden/garden';
import { FakeServerClock } from '../../../../testing/fake-server-clock';

/**
 * Well rested (doc 58 §4.2, item 5), over the real save layer: a night in
 * your own bed that ADVANCED the game day stamps `home.rested`, and
 * `takeRested` spends it once, within `BALANCE.home.restedValidGameDays`.
 */

/** 19:00 EDT — game day 2026-09-09. */
const DAY_9 = '2026-09-09T23:00:00Z';
/** 01:00 EDT on the 10th — still game day 2026-09-09. */
const DAY_9_LATE = '2026-09-10T05:00:00Z';
/** 02:00 EDT — game day 2026-09-10. */
const DAY_10 = '2026-09-10T06:00:00Z';
/** 16:00 EDT — still game day 2026-09-10. */
const DAY_10_EVENING = '2026-09-10T20:00:00Z';
/** 12:00 EDT — game day 2026-09-11. */
const DAY_11 = '2026-09-11T16:00:00Z';

function setup(seed: Partial<PmdTownRecords>, clock: Provider[]) {
    const town = new FakeCollection<PmdTownRecords & Record<string, unknown>>('id', [
        {
            id: 'main',
            pendingRegistrations: [],
            pendingReleases: [],
            pendingRunReports: [],
            pendingPrizes: [],
            collectedIds: [],
            updatedAt: 'seeded',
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
            ...clock,
        ],
    });
    return {
        records: TestBed.inject(TownRecordsService),
        stored: () => town.rows[0] as unknown as PmdTownRecords,
    };
}

/** The harness on a `FakeServerClock` standing at `at`. */
function onFakeClock(at: string, seed: Partial<PmdTownRecords> = {}) {
    const clock = new FakeServerClock(at);
    return { clock, ...setup(seed, [clock.provider()]) };
}

describe('Well rested (doc 58 §4.2, item 5)', () => {
    afterEach(() => {
        TestBed.resetTestingModule();
        vi.useRealTimers();
    });

    it('the window is the night itself and the game day after', () => {
        expect(BALANCE.home.restedValidGameDays).toBe(2);
    });

    it('a real night marks rested, in the same write as sleptDay', async () => {
        const h = onFakeClock(DAY_9, { home: { sleptDay: '2026-09-08' } });

        expect(await h.records.recordHomeSleep()).toEqual({
            sleptDay: '2026-09-09',
            advanced: true,
        });
        expect(h.stored().home).toEqual({
            sleptDay: '2026-09-09',
            rested: { day: '2026-09-09' },
        });
    });

    it('a nap on the same game day marks nothing new', async () => {
        const h = onFakeClock(DAY_9, { home: { sleptDay: '2026-09-09' } });

        expect((await h.records.recordHomeSleep()).advanced).toBe(false);
        expect(h.stored().home?.rested).toBeUndefined();
        expect(h.stored().updatedAt).toBe('seeded');

        // …and a nap after a real night, once that night's rest is spent,
        // does not hand it back.
        h.clock.set(DAY_10);
        await h.records.recordHomeSleep();
        expect(await h.records.takeRested()).toBe(true);
        h.clock.set(DAY_10_EVENING);
        expect((await h.records.recordHomeSleep()).advanced).toBe(false);
        expect(h.stored().home?.rested).toBeUndefined();
        expect(await h.records.takeRested()).toBe(false);
    });

    it('rested is taken once, and clearing it keeps sleptDay and the garden', async () => {
        const garden = emptyGardenRecord();
        const h = onFakeClock(DAY_9, { home: { sleptDay: '2026-09-08', garden } });
        await h.records.recordHomeSleep();

        expect(await h.records.takeRested()).toBe(true);
        expect(await h.records.takeRested()).toBe(false);
        expect(h.stored().home).toEqual({ sleptDay: '2026-09-09', garden });
    });

    it('nobody who never slept is rested, and asking writes nothing', async () => {
        const h = onFakeClock(DAY_9);

        expect(await h.records.takeRested()).toBe(false);
        expect(h.stored().updatedAt).toBe('seeded');
    });

    it('holds through the next game day, and expires after the window', async () => {
        const next = onFakeClock(DAY_9, { home: { sleptDay: '2026-09-08' } });
        await next.records.recordHomeSleep();
        next.clock.set(DAY_10);
        expect(await next.records.takeRested()).toBe(true);

        const stale = onFakeClock(DAY_9, { home: { sleptDay: '2026-09-08' } });
        await stale.records.recordHomeSleep();
        stale.clock.set(DAY_11);
        expect(await stale.records.takeRested()).toBe(false);
        // An expired stamp is cleared, not left to be read again.
        expect(stale.stored().home).toEqual({ sleptDay: '2026-09-09' });
    });

    it('the window is game days, not hours: 01:00 ET is still the night before', async () => {
        const h = onFakeClock(DAY_9_LATE, { home: { sleptDay: '2026-09-08' } });
        await h.records.recordHomeSleep();
        expect(h.stored().home?.rested).toEqual({ day: '2026-09-09' });

        // Noon ET on the 11th is game day 2026-09-11, two days on: expired.
        h.clock.set(DAY_11);
        expect(await h.records.takeRested()).toBe(false);
    });

    it('a stamp that does not parse is spent, never honoured', async () => {
        const h = onFakeClock(DAY_9, {
            home: { sleptDay: '2026-09-09', rested: { day: 'not-a-day' } },
        });

        expect(await h.records.takeRested()).toBe(false);
        expect(h.stored().home).toEqual({ sleptDay: '2026-09-09' });
    });

    it('an untrusted clock behaves like sleptDay: the device day, healed when wound back', async () => {
        // The real ServerClock, never synced: `now()` is the device's clock
        // and `trusted()` is false. `vi.setSystemTime` is the player winding
        // that clock.
        vi.useFakeTimers({ toFake: ['Date'], now: new Date(DAY_10) });
        const h = setup({ home: { sleptDay: '2026-09-09' } }, [
            { provide: PmdAuthService, useValue: { isSignedIn: () => false, renewSession: async () => false } },
        ]);
        expect(TestBed.inject(ServerClock).trusted()).toBe(false);

        // The device's game day advances sleptDay, so it marks rested too.
        expect(await h.records.recordHomeSleep()).toEqual({
            sleptDay: '2026-09-10',
            advanced: true,
        });
        expect(h.stored().home?.rested).toEqual({ day: '2026-09-10' });

        // Wound back a day: sleptDay is healed onto the earlier day and the
        // sleep is a nap. The rested stamp is read the same way — ahead of
        // today means today — so it still counts, once.
        vi.setSystemTime(new Date(DAY_9));
        expect(await h.records.recordHomeSleep()).toEqual({
            sleptDay: '2026-09-09',
            advanced: false,
        });
        expect(await h.records.takeRested()).toBe(true);

        // Back to the real day: sleptDay was healed to the 9th, so the 10th
        // is a new night again — exactly the advance `sleptDay` reports, and
        // the rested stamp follows it, no more.
        vi.setSystemTime(new Date(DAY_10));
        expect((await h.records.recordHomeSleep()).advanced).toBe(true);
        expect(await h.records.takeRested()).toBe(true);
        expect((await h.records.recordHomeSleep()).advanced).toBe(false);
        expect(await h.records.takeRested()).toBe(false);
    });
});
