import { BALANCE } from '../../config/balance.config';
import {
    canSpendDojoTickets,
    claimDojoPrize,
    dojoPrizesOwned,
    dojoRecordForDay,
    dojoTicketsFor,
    earnDojoTickets,
    emptyDojoRecord,
    recordSparGame,
    refundDojoTickets,
    sparOutcome,
    sparTally,
    spendDojoTickets,
    ticketsEarnableToday,
} from './dojo-tickets';
import type { PmdDojoRecord } from './dojo-tickets';

// Game days (02:00 America/New_York, #1453); September is EDT, UTC-4.
/** 10:00 EDT — game day 2026-09-09. */
const MORNING = new Date('2026-09-09T14:00:00Z');
/** 01:30 EDT on the 10th — still game day 2026-09-09. */
const EVENING = new Date('2026-09-10T05:30:00Z');
/** 02:30 EDT on the 10th — game day 2026-09-10. */
const NEXT_DAY = new Date('2026-09-10T06:30:00Z');

/** Win `count` bouts on one instant. */
function winStreak(record: PmdDojoRecord, count: number, now = MORNING): PmdDojoRecord {
    let current = record;
    for (let i = 0; i < count; i++) {
        current = earnDojoTickets(current, BALANCE.dojoTicketsPerWin, now).record;
    }
    return current;
}

describe('dojo tickets — one ledger, one cap, one meaning (audit F3)', () => {
    it('starts every profile unbelted and ticketless', () => {
        const fresh = emptyDojoRecord();
        expect(fresh.tickets).toBe(0);
        expect(fresh.ticketsToday).toBe(0);
        expect(fresh.ticketDay).toBe('');
        expect(fresh.belts).toEqual([]);
        expect(fresh.marowakResident).toBe(false);
    });

    it('caps what a day can EARN, and says what it withheld', () => {
        const wins = Math.ceil(BALANCE.dojoTicketCapPerDay / BALANCE.dojoTicketsPerWin);
        const full = winStreak(emptyDojoRecord(), wins);
        expect(full.tickets).toBe(BALANCE.dojoTicketCapPerDay);
        expect(ticketsEarnableToday(full, MORNING)).toBe(0);

        const capped = earnDojoTickets(full, BALANCE.dojoTicketsPerWin, MORNING);
        expect(capped.granted).toBe(0);
        expect(capped.capped).toBe(BALANCE.dojoTicketsPerWin);
        expect(capped.record.tickets).toBe(BALANCE.dojoTicketCapPerDay);
    });

    it('the cap is six fights at dojoTicketsPerWin — the documented arithmetic', () => {
        expect(BALANCE.dojoTicketCapPerDay).toBe(BALANCE.dojoTicketsPerWin * 6);
    });

    it('rolls the allowance over at the game day boundary, not midnight', () => {
        const wins = Math.ceil(BALANCE.dojoTicketCapPerDay / BALANCE.dojoTicketsPerWin);
        const full = winStreak(emptyDojoRecord(), wins);
        expect(ticketsEarnableToday(full, EVENING)).toBe(0);
        expect(ticketsEarnableToday(full, NEXT_DAY)).toBe(BALANCE.dojoTicketCapPerDay);
        expect(full.ticketDay).toBe('2026-09-09');
    });

    it('a ticket earned at 05:59Z and one at 06:00Z (EDT) land on different days', () => {
        const before = earnDojoTickets(emptyDojoRecord(), 1, new Date('2026-09-10T05:59:00Z'));
        expect(before.record.ticketDay).toBe('2026-09-09');
        const after = earnDojoTickets(before.record, 1, new Date('2026-09-10T06:00:00Z'));
        expect(after.record.ticketDay).toBe('2026-09-10');
        // A new day, so its own count: the 05:59 ticket was yesterday's.
        expect(after.record.ticketsToday).toBe(1);
        expect(after.record.tickets).toBe(2);
    });

    it('spending draws down the same balance the mazes filled', () => {
        // This is the whole of F3: there is no second counter for sparring to
        // spend against. What the mazes earn is what sparring spends.
        const earned = winStreak(emptyDojoRecord(), 2);
        expect(earned.tickets).toBe(BALANCE.dojoTicketsPerWin * 2);

        const spent = spendDojoTickets(earned);
        expect(spent.spent).toBe(true);
        expect(spent.record.tickets).toBe(BALANCE.dojoTicketsPerWin * 2 - 1);
        // …and spending never buys back earning room: the cap counts EARNING.
        expect(spent.record.ticketsToday).toBe(earned.ticketsToday);
        expect(ticketsEarnableToday(spent.record, MORNING)).toBe(
            BALANCE.dojoTicketCapPerDay - BALANCE.dojoTicketsPerWin * 2,
        );
    });

    it('refuses a spend it cannot pay for, and changes nothing', () => {
        const broke = emptyDojoRecord();
        expect(canSpendDojoTickets(broke)).toBe(false);
        const refused = spendDojoTickets(broke);
        expect(refused.spent).toBe(false);
        expect(refused.record).toBe(broke);

        const one = { ...emptyDojoRecord(), tickets: 1 };
        expect(canSpendDojoTickets(one, 2)).toBe(false);
        expect(spendDojoTickets(one, 2).record.tickets).toBe(1);
        expect(canSpendDojoTickets(one, 0)).toBe(false);
    });

    it('a day of alternating cannot out-earn the cap', () => {
        // The promise doc 25 §5 makes the player, checked end to end: earn to
        // the cap, spend every ticket sparring, and the mazes still pay
        // nothing more until tomorrow.
        const wins = Math.ceil(BALANCE.dojoTicketCapPerDay / BALANCE.dojoTicketsPerWin);
        let record = winStreak(emptyDojoRecord(), wins);
        while (canSpendDojoTickets(record)) record = spendDojoTickets(record).record;
        expect(record.tickets).toBe(0);
        expect(earnDojoTickets(record, BALANCE.dojoTicketsPerWin, MORNING).granted).toBe(0);
        expect(earnDojoTickets(record, BALANCE.dojoTicketsPerWin, NEXT_DAY).granted).toBe(
            BALANCE.dojoTicketsPerWin,
        );
    });

    it('is pure — earning never mutates the record it was handed', () => {
        const record = emptyDojoRecord();
        const snapshot = JSON.stringify(record);
        earnDojoTickets(record, BALANCE.dojoTicketsPerWin, MORNING);
        spendDojoTickets({ ...record, tickets: 5 });
        expect(JSON.stringify(record)).toBe(snapshot);
    });

    it('heals a future JST stamp without granting a second allowance', () => {
        // A save from the device-local build in Tokyo: 2026-09-10 08:00 JST
        // is 2026-09-09 19:00 EDT, so its full counter is dated a day AHEAD
        // of the game day. Reading that as "not today" would be a free reset.
        const jst: PmdDojoRecord = {
            ...emptyDojoRecord(),
            ticketDay: '2026-09-10',
            ticketsToday: BALANCE.dojoTicketCapPerDay,
            tickets: BALANCE.dojoTicketCapPerDay,
        };
        expect(dojoRecordForDay(jst, MORNING).ticketDay).toBe('2026-09-09');
        expect(ticketsEarnableToday(jst, MORNING)).toBe(0);
        expect(earnDojoTickets(jst, BALANCE.dojoTicketsPerWin, MORNING).granted).toBe(0);
    });

    it('heals a future JST stamp without losing an allowance either', () => {
        const jst: PmdDojoRecord = {
            ...emptyDojoRecord(),
            ticketDay: '2026-09-10',
            ticketsToday: 4,
            tickets: 4,
        };
        // The heal moves the STAMP, never the balance or the count: the 4
        // earned stay earned, and today still has exactly cap − 4 of room.
        const healed = dojoRecordForDay(jst, MORNING);
        expect(healed).toMatchObject({ ticketDay: '2026-09-09', ticketsToday: 4, tickets: 4 });
        expect(ticketsEarnableToday(jst, MORNING)).toBe(BALANCE.dojoTicketCapPerDay - 4);
        expect(canSpendDojoTickets(healed, 4)).toBe(true);
        // …and once the stamp is the healed one, the next game day is fresh.
        expect(ticketsEarnableToday(healed, NEXT_DAY)).toBe(BALANCE.dojoTicketCapPerDay);
    });

    it('resets on a past stamp, and hands back the same record when nothing heals', () => {
        const yesterday: PmdDojoRecord = {
            ...emptyDojoRecord(),
            ticketDay: '2026-09-08',
            ticketsToday: BALANCE.dojoTicketCapPerDay,
        };
        expect(dojoRecordForDay(yesterday, MORNING)).toBe(yesterday);
        expect(ticketsEarnableToday(yesterday, MORNING)).toBe(BALANCE.dojoTicketCapPerDay);
        const fresh = emptyDojoRecord();
        expect(dojoRecordForDay(fresh, MORNING)).toBe(fresh);
    });

    it('refunds an aborted spar to the balance without touching the earn cap', () => {
        const full = winStreak(emptyDojoRecord(), 1);
        const { record: spent } = spendDojoTickets(full);
        const refunded = refundDojoTickets(spent);
        expect(refunded.tickets).toBe(full.tickets);
        // A refund was never EARNED: today's earn counter does not move.
        expect(refunded.ticketsToday).toBe(full.ticketsToday);
        expect(refundDojoTickets(spent, 0)).toBe(spent);
    });
});

describe('what a bout pays (owner decision 2026-09-28, doc 25 §5.3)', () => {
    it('a win pays 2, a loss and a draw pay 1', () => {
        expect(BALANCE.dojoTicketsPerWin).toBe(2);
        expect(BALANCE.dojoTicketsPerLoss).toBe(1);
        expect(dojoTicketsFor('win')).toBe(BALANCE.dojoTicketsPerWin);
        expect(dojoTicketsFor('loss')).toBe(BALANCE.dojoTicketsPerLoss);
        expect(dojoTicketsFor('draw')).toBe(BALANCE.dojoTicketsPerLoss);
    });

    it('keeps the challenge in winning: a loss always pays less than a win', () => {
        expect(BALANCE.dojoTicketsPerLoss).toBeGreaterThan(0);
        expect(BALANCE.dojoTicketsPerLoss).toBeLessThan(BALANCE.dojoTicketsPerWin);
    });

    it('reads a spar result from one fighter’s side', () => {
        expect(sparOutcome('a', 'a')).toBe('win');
        expect(sparOutcome('b', 'a')).toBe('loss');
        expect(sparOutcome(null, 'a')).toBe('draw');
        expect(sparOutcome(null, 'b')).toBe('draw');
    });

    it('pays losses and draws into the SAME daily cap as wins', () => {
        let record = emptyDojoRecord();
        const losses = BALANCE.dojoTicketCapPerDay / BALANCE.dojoTicketsPerLoss;
        for (let i = 0; i < losses; i++) {
            const award = earnDojoTickets(record, dojoTicketsFor(i % 2 ? 'loss' : 'draw'), MORNING);
            expect(award.granted).toBe(BALANCE.dojoTicketsPerLoss);
            record = award.record;
        }
        expect(record.tickets).toBe(BALANCE.dojoTicketCapPerDay);
        expect(ticketsEarnableToday(record, MORNING)).toBe(0);

        const capped = earnDojoTickets(record, dojoTicketsFor('loss'), MORNING);
        expect(capped.granted).toBe(0);
        expect(capped.capped).toBe(BALANCE.dojoTicketsPerLoss);
        // …and a win is no way round it
        expect(earnDojoTickets(record, dojoTicketsFor('win'), EVENING).granted).toBe(0);
    });

    it('a mixed day stops exactly at the cap, however it got there', () => {
        // 5 wins (10) + 1 loss (11) + a win that only 1 of fits
        let record = winStreak(emptyDojoRecord(), 5);
        record = earnDojoTickets(record, dojoTicketsFor('loss'), MORNING).record;
        const last = earnDojoTickets(record, dojoTicketsFor('win'), MORNING);
        expect(last.granted).toBe(BALANCE.dojoTicketCapPerDay - 11);
        expect(last.capped).toBe(BALANCE.dojoTicketsPerWin - (BALANCE.dojoTicketCapPerDay - 11));
        expect(last.record.tickets).toBe(BALANCE.dojoTicketCapPerDay);
    });
});

describe('the spar record (doc 25 §4.6)', () => {
    it('starts at no games, and reads no record yet as no games', () => {
        expect(sparTally(emptyDojoRecord())).toEqual({ wins: 0, losses: 0, draws: 0 });
        expect(sparTally(null)).toEqual({ wins: 0, losses: 0, draws: 0 });
    });

    it('reads an old save with no tally, or a malformed one, as 0', () => {
        const { spar: _none, ...old } = emptyDojoRecord();
        expect(sparTally(old)).toEqual({ wins: 0, losses: 0, draws: 0 });
        const odd = { spar: { wins: 2, losses: -1, draws: 1.5 } } as unknown as PmdDojoRecord;
        expect(sparTally(odd)).toEqual({ wins: 2, losses: 0, draws: 0 });
        expect(sparTally({ spar: { wins: '3' } } as unknown as PmdDojoRecord).wins).toBe(0);
    });

    it('counts each outcome in its own column and leaves the rest of the record alone', () => {
        const before = { ...emptyDojoRecord(), tickets: 4 };
        let record = recordSparGame(before, 'win');
        record = recordSparGame(record, 'win');
        record = recordSparGame(record, 'loss');
        record = recordSparGame(record, 'draw');
        expect(sparTally(record)).toEqual({ wins: 2, losses: 1, draws: 1 });
        expect(record.tickets).toBe(4);
        expect(sparTally(before)).toEqual({ wins: 0, losses: 0, draws: 0 });
    });

    it('starts an old save\'s tally from 0 on its first game', () => {
        const { spar: _none, ...old } = emptyDojoRecord();
        expect(recordSparGame(old, 'loss').spar).toEqual({ wins: 0, losses: 1, draws: 0 });
    });
});

describe('claiming a dojo prize (doc 25 §2.2)', () => {
    const rich: PmdDojoRecord = { ...emptyDojoRecord(), tickets: 30, ticketDay: '2026-09-09', ticketsToday: 12 };

    it('spends the balance, marks it owned, and leaves what was earned today alone', () => {
        const paid = claimDojoPrize(rich, 'hat', 24);
        expect(paid).toEqual({ ...rich, tickets: 6, prizes: ['hat'] });
        expect(claimDojoPrize(paid!, 'mat', 6)).toEqual({ ...rich, tickets: 0, prizes: ['hat', 'mat'] });
        expect(rich.prizes).toBeUndefined();
    });

    it('refuses one that is owned, and one the balance does not cover', () => {
        expect(claimDojoPrize({ ...rich, prizes: ['hat'] }, 'hat', 1)).toBeNull();
        expect(claimDojoPrize(rich, 'hat', 31)).toBeNull();
        expect(claimDojoPrize(rich, 'hat', 30)?.tickets).toBe(0);
    });

    it('reads a missing or malformed list as empty', () => {
        expect(dojoPrizesOwned(null)).toEqual([]);
        expect(dojoPrizesOwned(emptyDojoRecord())).toEqual([]);
        expect(dojoPrizesOwned({ ...rich, prizes: 'hat' } as unknown as PmdDojoRecord)).toEqual([]);
        expect(dojoPrizesOwned({ ...rich, prizes: ['hat', 3] } as unknown as PmdDojoRecord)).toEqual(['hat']);
    });
});
