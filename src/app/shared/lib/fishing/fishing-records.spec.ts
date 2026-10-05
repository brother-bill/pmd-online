import {
    applyCatch,
    applyLineFound,
    applyRod,
    awardTickets,
    buyPrize,
    claimContest,
    emptyFishingRecord,
    fishingRecordForDay,
} from './fishing-records';

describe('fishing records (doc 27 §7 — the Log, tickets, contest, lines)', () => {
    it('applyCatch bumps totals, keeps the best size, and latches shiny', () => {
        let rec = emptyFishingRecord();
        rec = applyCatch(rec, 'Magikarp', 80, false);
        rec = applyCatch(rec, 'Magikarp', 120, true);
        rec = applyCatch(rec, 'Magikarp', 60, false);
        expect(rec.totalCatches).toBe(3);
        expect(rec.bySpecies['Magikarp']).toEqual({ count: 3, best: 120, shiny: true });
    });

    it('awardTickets enforces the daily cap under one game day key', () => {
        let rec = emptyFishingRecord();
        for (let i = 0; i < 12; i++) {
            rec = awardTickets(rec, '2026-09-09', 1, 10).rec;
        }
        expect(rec.tickets).toBe(10);
        expect(rec.ticketsToday).toBe(10);
        const capped = awardTickets(rec, '2026-09-09', 1, 10);
        expect(capped.awarded).toBe(0);
    });

    it('a new day key resets the ticket counter — identical offline', () => {
        const rec = awardTickets(emptyFishingRecord(), '2026-09-09', 10, 10).rec;
        const nextDay = awardTickets(rec, '2026-09-10', 1, 10);
        expect(nextDay.awarded).toBe(1);
        expect(nextDay.rec.tickets).toBe(11);
        expect(nextDay.rec.ticketDayKey).toBe('2026-09-10');
        expect(nextDay.rec.ticketsToday).toBe(1);
    });

    it('claimContest pays once per day key and again the next day', () => {
        const first = claimContest(emptyFishingRecord(), '2026-09-09');
        expect(first.claimed).toBe(true);
        const again = claimContest(first.rec, '2026-09-09');
        expect(again.claimed).toBe(false);
        expect(claimContest(first.rec, '2026-09-10').claimed).toBe(true);
    });

    describe('the game-day heal (#1453)', () => {
        /** 18:00 EDT — game day 2026-09-09, already the 10th in Tokyo. */
        const NOW = new Date('2026-09-09T22:00:00Z');

        it('a future JST ticket stamp heals to today, keeping its count', () => {
            const jst = {
                ...emptyFishingRecord(),
                tickets: 10,
                ticketDayKey: '2026-09-10',
                ticketsToday: 10,
            };
            const healed = fishingRecordForDay(jst, NOW);
            expect(healed).toMatchObject({
                ticketDayKey: '2026-09-09',
                ticketsToday: 10,
                tickets: 10,
            });
            // No second allowance today…
            expect(awardTickets(healed, '2026-09-09', 1, 10).awarded).toBe(0);
            // …and none lost: a partial day keeps exactly its room.
            const partial = fishingRecordForDay({ ...jst, ticketsToday: 4 }, NOW);
            expect(awardTickets(partial, '2026-09-09', 10, 10).awarded).toBe(6);
        });

        it('a contest stamp from the UTC day ahead heals too, so the bonus is not paid twice', () => {
            // Claimed at 01:00Z on the 10th (21:00 EDT on the 9th) by the UTC build.
            const utc = { ...emptyFishingRecord(), contestDayKey: '2026-09-10' };
            const healed = fishingRecordForDay(utc, NOW);
            expect(healed.contestDayKey).toBe('2026-09-09');
            expect(claimContest(healed, '2026-09-09').claimed).toBe(false);
        });

        it('a past stamp resets, and an unhealed record comes back as the same object', () => {
            const yesterday = {
                ...emptyFishingRecord(),
                ticketDayKey: '2026-09-08',
                ticketsToday: 10,
            };
            expect(fishingRecordForDay(yesterday, NOW)).toBe(yesterday);
            expect(awardTickets(yesterday, '2026-09-09', 1, 10).awarded).toBe(1);
            const fresh = emptyFishingRecord();
            expect(fishingRecordForDay(fresh, NOW)).toBe(fresh);
            expect(
                Object.keys(fishingRecordForDay({ ...yesterday, ticketDayKey: '2026-09-10' }, NOW)),
            ).not.toContain('contestDayKey');
        });
    });

    it('applyLineFound counts to the total and completes exactly once', () => {
        let rec = emptyFishingRecord();
        for (let i = 1; i <= 6; i++) {
            const result = applyLineFound(rec, 6);
            rec = result.rec;
            expect(result.found).toBe(true);
            expect(result.complete).toBe(i === 6);
        }
        const overflow = applyLineFound(rec, 6);
        expect(overflow.found).toBe(false);
        expect(overflow.complete).toBe(false);
        expect(overflow.rec.linesFound).toBe(6);
    });

    it('the rod ladder only moves up', () => {
        let rec = applyRod(emptyFishingRecord(), 'good');
        expect(rec.rod).toBe('good');
        rec = applyRod(rec, 'old');
        expect(rec.rod).toBe('good');
        rec = applyRod(rec, 'super');
        expect(rec.rod).toBe('super');
    });

    it('buyPrize spends tickets once and refuses when broke or owned', () => {
        let rec = { ...emptyFishingRecord(), tickets: 20 };
        const bought = buyPrize(rec, 'skin-reed', 15);
        expect(bought.bought).toBe(true);
        rec = bought.rec;
        expect(rec.tickets).toBe(5);
        expect(buyPrize(rec, 'skin-reed', 15).bought).toBe(false);
        expect(buyPrize(rec, 'aquarium', 100).bought).toBe(false);
    });
});
