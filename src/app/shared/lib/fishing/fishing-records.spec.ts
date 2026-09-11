import {
    applyCatch,
    applyLineFound,
    applyRod,
    awardTickets,
    buyPrize,
    claimContest,
    emptyFishingRecord,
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

    it('awardTickets enforces the daily cap under one UTC day key', () => {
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
