import { describe, expect, it } from 'vitest';
import { TestBed } from '@angular/core/testing';
import { SaveService } from '../../../core/services/save/save.service';
import { DatabaseService } from '../../../core/services/database/database.service';
import { TownRecordsService } from '../../../core/services/town-ledger/town-records.service';
import { FakeCollection } from '../../../core/services/database/database.testing';
import type { PmdProfile, PmdTownRecords } from '../../../core/services/database/database.service';
import { awardTickets, emptyFishingRecord } from '../../../shared/lib/fishing-records/fishing-records';
import { emptyYardRecords } from '../../../shared/lib/minigames/yard-tickets';
import { BALANCE } from '../../../shared/config/balance.config';
import { FakeServerClock } from '../../../../testing/fake-server-clock';

/**
 * The heal write-back (#1453), over the real save layer: a pacing-cap stamp
 * the device-local build wrote AHEAD of today's game day is clamped to today
 * when it is read, and that clamp is persisted on the read.
 *
 * Why the write matters: Tokyo's 10th is New York's 9th until 02:00 EDT, so a
 * save stamped "2026-09-10" in Tokyo is read on game day 2026-09-09. Healed
 * only in memory, that stamp would read as "today" again on game day
 * 2026-09-10, and the tickets it counts would count against two days' caps.
 * The dojo's half of this is in `dojo-writes-nothing.spec.ts`; the pond, the
 * bed and the yard are here.
 */

/** 19:00 EDT — game day 2026-09-09, already the 10th in Tokyo. */
const NOW = '2026-09-09T23:00:00Z';
/** 02:00 EDT — game day 2026-09-10. */
const TOMORROW = '2026-09-10T06:00:00Z';

function setup(seed: Partial<PmdTownRecords>) {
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
    const clock = new FakeServerClock(NOW);
    TestBed.resetTestingModule();
    TestBed.configureTestingModule({
        providers: [
            {
                provide: DatabaseService,
                useValue: { collections: async () => collections, listRunStates: async () => [] },
            },
            clock.provider(),
        ],
    });
    return {
        clock,
        save: TestBed.inject(SaveService),
        records: TestBed.inject(TownRecordsService),
        stored: () => town.rows[0] as unknown as PmdTownRecords,
    };
}

describe('game-day heal write-back (#1453)', () => {
    it('the pond: a read persists the healed stamps, so tomorrow is a fresh allowance', async () => {
        const h = setup({
            fishing: {
                ...emptyFishingRecord(),
                tickets: 6,
                ticketDayKey: '2026-09-10',
                ticketsToday: 6,
                contestDayKey: '2026-09-10',
            },
        });

        const read = await h.records.getFishing();

        expect(read).toMatchObject({ ticketDayKey: '2026-09-09', ticketsToday: 6, tickets: 6 });
        expect(h.stored().fishing).toMatchObject({
            ticketDayKey: '2026-09-09',
            contestDayKey: '2026-09-09',
        });

        // Tomorrow, the 6 are yesterday's: a full allowance again.
        h.clock.set(TOMORROW);
        const cap = BALANCE.fishTicketCapPerDay;
        const awarded = await h.records.mutateFishing(rec => {
            const award = awardTickets(rec, '2026-09-10', cap, cap);
            return { rec: award.rec, result: award.awarded };
        });
        expect(awarded).toBe(cap);
    });

    it('the pond: an updater that declines still writes the heal, and nothing else', async () => {
        const h = setup({
            fishing: {
                ...emptyFishingRecord(),
                tickets: 6,
                ticketDayKey: '2026-09-10',
                ticketsToday: 6,
            },
        });

        await h.records.updateFishing(rec => rec);

        expect(h.stored().fishing).toMatchObject({
            ticketDayKey: '2026-09-09',
            ticketsToday: 6,
            tickets: 6,
        });
    });

    it('the pond: a read with nothing to heal writes nothing', async () => {
        const h = setup({
            fishing: { ...emptyFishingRecord(), ticketDayKey: '2026-09-08', ticketsToday: 9 },
        });

        await h.records.getFishing();

        expect(h.stored().updatedAt).toBe('seeded');
    });

    it('the bed: a night already slept ahead of New York is healed, not slept twice', async () => {
        const h = setup({ home: { sleptDay: '2026-09-10' } });

        expect(await h.records.recordHomeSleep()).toEqual({
            sleptDay: '2026-09-09',
            advanced: false,
        });
        expect(h.stored().home?.sleptDay).toBe('2026-09-09');

        // The next game day is a real night.
        h.clock.set(TOMORROW);
        expect(await h.records.recordHomeSleep()).toEqual({
            sleptDay: '2026-09-10',
            advanced: true,
        });
    });

    it('the bed: a past stamp advances, and the read-only getter heals on read', async () => {
        const past = setup({ home: { sleptDay: '2026-09-08' } });
        expect(await past.records.homeSleptDay()).toBe('2026-09-08');
        expect(past.stored().updatedAt).toBe('seeded');
        expect(await past.records.recordHomeSleep()).toEqual({
            sleptDay: '2026-09-09',
            advanced: true,
        });

        const ahead = setup({ home: { sleptDay: '2026-09-10' } });
        expect(await ahead.records.homeSleptDay()).toBe('2026-09-09');
        expect(ahead.stored().home?.sleptDay).toBe('2026-09-09');
    });

    it('the yard: a read persists the healed stamp, keeping its count', async () => {
        const h = setup({
            yard: { ...emptyYardRecords(), tickets: 9, day: '2026-09-10', earnedToday: 9 },
        });

        const read = await h.save.getYardRecords(h.clock.now());

        expect(read).toMatchObject({ day: '2026-09-09', earnedToday: 9, tickets: 9 });
        expect(h.stored().yard).toMatchObject({ day: '2026-09-09', earnedToday: 9, tickets: 9 });

        // Today's cap still counts the 9; tomorrow's does not.
        const today = await h.save.recordYardTable('chess', 'win', h.clock.now());
        expect(today.granted).toBe(
            Math.min(BALANCE.yardTicketsPerWin, BALANCE.yardTicketCapPerDay - 9),
        );
        h.clock.set(TOMORROW);
        const tomorrow = await h.save.recordYardTable('chess', 'win', h.clock.now());
        expect(tomorrow.granted).toBe(BALANCE.yardTicketsPerWin);
    });
});
