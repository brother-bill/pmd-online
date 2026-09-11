import { describe, expect, it } from 'vitest';
import { TestBed } from '@angular/core/testing';
import { SaveService } from '../save/save.service';
import { DatabaseService } from '../database/database.service';
import { TownRecordsService } from './town-records.service';
import { FakeCollection } from '../database/database.testing';
import type { PmdProfile, PmdTownRecords } from '../database/database.service';
import {
    coinFlipResult,
    coinFlipSpent,
    emptyDailyRecord,
    recordCoinFlip,
} from '../../../shared/lib/economy/daily-records';

/**
 * "Today's flip is spent" — the half of the coin toss that lives in the save.
 *
 * The server owns the outcome and refuses a second roll; this record is what
 * makes that visible without asking, and what makes it survive a reload. Two
 * things it has to get right, and a third it must not get wrong:
 *
 * 1. Spent-ness is keyed by the day the CLAIM landed on — the server's UTC
 *    day, carried back in the response — so moving the device clock moves
 *    nothing. A reload re-reads the same row and reports the same answer.
 * 2. The prize is paid exactly once. A replayed claim (`alreadyClaimed`, the
 *    shape a lost response comes back as) re-reports the same win, and
 *    without the pay-once bound the second read would credit it again.
 * 3. Reading it writes nothing: opening the panel on a save that has never
 *    flipped must not create a row that then reads as a flip.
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

/** The claim outcome shape, as the dialog hands it over. */
function claim(dayKey: string, won: boolean) {
    return {
        dayKey,
        won,
        itemId: won ? 'oran_berry' : null,
        money: won ? 300 : 0,
        at: `${dayKey}T09:00:00.000Z`,
    };
}

describe('the daily record (pure)', () => {
    it('reads a fresh save as never flipped', () => {
        expect(coinFlipSpent(emptyDailyRecord(), DAY)).toBe(false);
        expect(coinFlipResult(emptyDailyRecord(), DAY)).toBeNull();
    });

    it('marks exactly the day the claim landed on', () => {
        const { record } = recordCoinFlip(emptyDailyRecord(), claim(DAY, true));
        expect(coinFlipSpent(record, DAY)).toBe(true);
        expect(coinFlipSpent(record, NEXT_DAY)).toBe(false);
    });

    it('pays a win once, however many times the claim is replayed', () => {
        const first = recordCoinFlip(emptyDailyRecord(), claim(DAY, true));
        expect(first.pay).toBe(true);
        const replay = recordCoinFlip(first.record, claim(DAY, true));
        expect(replay.pay).toBe(false);
        expect(coinFlipResult(replay.record, DAY)).toEqual({
            won: true,
            itemId: 'oran_berry',
            money: 300,
        });
    });

    it('pays nothing for a loss, and still spends the day', () => {
        const { record, pay } = recordCoinFlip(emptyDailyRecord(), claim(DAY, false));
        expect(pay).toBe(false);
        expect(coinFlipSpent(record, DAY)).toBe(true);
        expect(coinFlipResult(record, DAY)).toEqual({ won: false, itemId: null, money: 0 });
    });

    it('lets the next day through — a spent flip is spent for one day only', () => {
        const yesterday = recordCoinFlip(emptyDailyRecord(), claim(DAY, true)).record;
        const today = recordCoinFlip(yesterday, claim(NEXT_DAY, true));
        expect(today.pay).toBe(true);
        expect(coinFlipSpent(today.record, NEXT_DAY)).toBe(true);
    });
});

describe('the daily record, through the save layer', () => {
    it('reading it writes nothing', async () => {
        const { records, stored } = setup();
        expect(await records.coinFlipSpentToday(DAY)).toBe(false);
        expect(stored().daily).toBeUndefined();
    });

    it('survives a reload: the answer comes back out of the document', async () => {
        const { records, stored } = setup();
        const { pay } = await records.recordCoinFlip(claim(DAY, true));
        expect(pay).toBe(true);

        // A reload is a fresh service over the same stored row.
        const reopened = setup({ daily: stored().daily });
        expect(await reopened.records.coinFlipSpentToday(DAY)).toBe(true);
        expect(await reopened.records.coinFlipOutcome(DAY)).toEqual({
            won: true,
            itemId: 'oran_berry',
            money: 300,
        });
    });

    it('a replayed claim after a reload pays nothing a second time', async () => {
        const first = setup();
        await first.records.recordCoinFlip(claim(DAY, true));

        // The exact shape of a lost response: the client re-claims, the
        // server answers with the stored roll, and this must not re-credit.
        const reopened = setup({ daily: first.stored().daily });
        const { pay } = await reopened.records.recordCoinFlip(claim(DAY, true));
        expect(pay).toBe(false);
    });

    it('a device clock wound forward does not resurrect the flip', async () => {
        const { records, stored } = setup();
        await records.recordCoinFlip(claim(DAY, true));
        // The clock says tomorrow, but the SERVER's day is what the record is
        // keyed by and what the next claim will be stamped with — so the only
        // thing a wound-forward clock changes locally is that the panel asks,
        // and the server answers `alreadyClaimed` with the same roll.
        expect(await records.coinFlipSpentToday(DAY)).toBe(true);
        const replay = await records.recordCoinFlip(claim(DAY, true));
        expect(replay.pay).toBe(false);
        expect(stored().daily?.coinFlipDay).toBe(DAY);
    });

    it('leaves the rest of the town document alone', async () => {
        const { records, stored } = setup({ dojo: { belts: ['white'] } as never });
        await records.recordCoinFlip(claim(DAY, false));
        expect(stored().dojo).toEqual({ belts: ['white'] });
        expect(stored().daily?.coinFlipWon).toBe(false);
    });
});
