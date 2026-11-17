import { describe, expect, it } from 'vitest';
import { TestBed } from '@angular/core/testing';
import { SaveService } from '../../../core/services/save/save.service';
import { DatabaseService } from '../../../core/services/database/database.service';
import { TownRecordsService } from '../../../core/services/town-ledger/town-records.service';
import { FakeCollection } from '../../../core/services/database/database.testing';
import type { PmdProfile, PmdTownRecords } from '../../../core/services/database/database.service';
import {
    digPlayed,
    digResult,
    emptyDailyRecord,
    recordDailyDig,
} from '../../../shared/lib/records/daily-records';

/**
 * "Today's Dig is played" — the half of the daily that lives in the save.
 *
 * This record used to mirror a server claim row and merely REPORT what
 * api-time had already decided. It is now the authority: the Daily Dig is a
 * skill round the server cannot score, so both the play-once and the
 * pay-once bounds are enforced here (`daily-records.ts` says why). Three
 * things it has to get right:
 *
 * 1. Played-ness is keyed by the game day the round was stamped with, and an
 *    exact match — a row for another day neither blocks nor permits. A
 *    reload re-reads the same row and reports the same answer.
 * 2. A day that already has a row is NOT overwritten, so a second dialog
 *    (another tab, a reopen mid-credit) can neither replace a score nor buy
 *    a second payout.
 * 3. Reading it writes nothing: opening the tab on a save that has never
 *    played must not create a row that then reads as played.
 */

const DAY = '2026-09-11';
const NEXT_DAY = '2026-09-12';

function setup(seed: Partial<PmdTownRecords> = {}) {
    const town = new FakeCollection<PmdTownRecords & Record<string, unknown>>('id', [
        {
            id: 'main',
            pendingRegistrations: [],
            pendingReleases: [],
            pendingRunReports: [],
            pendingPrizes: [],
            collectedIds: [],
            updatedAt: '2026-09-11T00:00:00.000Z',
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
        ],
    });
    // SaveService is injected for its side of the wiring: TownRecordsService
    // writes through it, and this proves the document it lands in is the one
    // a later read returns.
    TestBed.inject(SaveService);
    return {
        records: TestBed.inject(TownRecordsService),
        stored: () => town.rows[0] as unknown as PmdTownRecords,
    };
}

/** A finished round, in the shape the dialog hands over. */
function round(dayKey: string, tier: 'gold' | 'none', score = tier === 'gold' ? 16 : 0) {
    return {
        dayKey,
        score,
        tier,
        itemId: tier === 'gold' ? 'oran_berry' : null,
        money: tier === 'gold' ? 300 : 0,
        at: `${dayKey}T09:00:00.000Z`,
    } as const;
}

describe('the daily record (pure)', () => {
    it('reads a fresh save as never played', () => {
        expect(digPlayed(emptyDailyRecord(), DAY)).toBe(false);
        expect(digResult(emptyDailyRecord(), DAY)).toBeNull();
    });

    it('marks exactly the day the round was stamped with', () => {
        const { record } = recordDailyDig(emptyDailyRecord(), round(DAY, 'gold'));
        expect(digPlayed(record, DAY)).toBe(true);
        expect(digPlayed(record, NEXT_DAY)).toBe(false);
    });

    it('refuses a second round on a day that already has one', () => {
        const first = recordDailyDig(emptyDailyRecord(), round(DAY, 'gold'));
        expect(first.pay).toBe(true);
        // A better score on the same day changes nothing: the day is spent.
        const again = recordDailyDig(first.record, round(DAY, 'gold', 40));
        expect(again.pay).toBe(false);
        expect(again.record).toBe(first.record);
        expect(digResult(again.record, DAY)).toEqual({
            score: 16,
            tier: 'gold',
            itemId: 'oran_berry',
            money: 300,
        });
    });

    it('pays nothing for a scoreless round, and still spends the day', () => {
        const { record, pay } = recordDailyDig(emptyDailyRecord(), round(DAY, 'none'));
        expect(pay).toBe(false);
        expect(digPlayed(record, DAY)).toBe(true);
        expect(digResult(record, DAY)).toEqual({
            score: 0,
            tier: 'none',
            itemId: null,
            money: 0,
        });
    });

    it('lets the next day through — a played day is played for one day only', () => {
        const yesterday = recordDailyDig(emptyDailyRecord(), round(DAY, 'gold')).record;
        const today = recordDailyDig(yesterday, round(NEXT_DAY, 'gold'));
        expect(today.pay).toBe(true);
        expect(digPlayed(today.record, NEXT_DAY)).toBe(true);
    });
});

describe('the daily record, through the save layer', () => {
    it('reading it writes nothing', async () => {
        const { records, stored } = setup();
        expect(await records.dailyDigPlayed(DAY)).toBe(false);
        expect(stored().daily).toBeUndefined();
    });

    it('survives a reload: the answer comes back out of the document', async () => {
        const { records, stored } = setup();
        const { pay } = await records.recordDailyDig(round(DAY, 'gold'));
        expect(pay).toBe(true);

        // A reload is a fresh service over the same stored row.
        const reopened = setup({ daily: stored().daily });
        expect(await reopened.records.dailyDigPlayed(DAY)).toBe(true);
        expect(await reopened.records.dailyDigResult(DAY)).toEqual({
            score: 16,
            tier: 'gold',
            itemId: 'oran_berry',
            money: 300,
        });
    });

    it('a second round after a reload pays nothing and writes nothing', async () => {
        const first = setup();
        await first.records.recordDailyDig(round(DAY, 'gold'));

        const reopened = setup({ daily: first.stored().daily });
        const { pay } = await reopened.records.recordDailyDig(round(DAY, 'gold', 40));
        expect(pay).toBe(false);
        // The refusal is the row coming back untouched, score and all.
        expect(reopened.stored().daily?.digScore).toBe(16);
    });

    it('a device clock wound forward does not resurrect the day', async () => {
        const { records, stored } = setup();
        await records.recordDailyDig(round(DAY, 'gold'));
        // Winding the clock changes which day the NEXT round is stamped
        // with, and `DailyCycleService` prefers the server's clock for
        // exactly that reason — but the row for this day stays spent.
        expect(await records.dailyDigPlayed(DAY)).toBe(true);
        const replay = await records.recordDailyDig(round(DAY, 'gold'));
        expect(replay.pay).toBe(false);
        expect(stored().daily?.digDay).toBe(DAY);
    });

    it('leaves the rest of the town document alone', async () => {
        const { records, stored } = setup({ dojo: { belts: ['white'] } as never });
        await records.recordDailyDig(round(DAY, 'none'));
        expect(stored().dojo).toEqual({ belts: ['white'] });
        expect(stored().daily?.digTier).toBe('none');
    });
});
