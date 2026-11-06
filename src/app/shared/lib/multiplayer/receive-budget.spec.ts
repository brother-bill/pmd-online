import { ReceiveBudgets, Strikes, TokenBucket } from './receive-budget';
import type { ReceiveBudgetTable } from './receive-budget';

const TABLE: ReceiveBudgetTable = {
    default: { rate: 10, burst: 20 },
    snapReq: { rate: 1, burst: 3 },
};

/** Charge `count` messages at one instant and tally the verdicts. */
function charge(budgets: ReceiveBudgets, peerId: string, channel: string, count: number, now: number) {
    const tally = { deliver: 0, drop: 0, refuse: 0 };
    for (let i = 0; i < count; i++) tally[budgets.admit(peerId, channel, now)] += 1;
    return tally;
}

describe('TokenBucket', () => {
    it('starts full, spends one token a message, and refills at its rate up to its burst', () => {
        const bucket = new TokenBucket({ rate: 2, burst: 3 }, 0);

        expect([bucket.take(0), bucket.take(0), bucket.take(0), bucket.take(0)]).toEqual([true, true, true, false]);
        // Half a second at 2/s is one token, and no more.
        expect([bucket.take(500), bucket.take(500)]).toEqual([true, false]);
        // A long quiet spell refills to the burst, never past it.
        expect([bucket.take(60_000), bucket.take(60_000), bucket.take(60_000), bucket.take(60_000)])
            .toEqual([true, true, true, false]);
    });

    it('gains nothing from a clock that steps backwards', () => {
        const bucket = new TokenBucket({ rate: 1, burst: 1 }, 10_000);

        expect(bucket.take(10_000)).toBe(true);
        expect(bucket.take(5_000)).toBe(false);
    });
});

describe('Strikes', () => {
    it('reaches its limit only inside the window', () => {
        const strikes = new Strikes(3, 60_000);

        expect([strikes.add(0), strikes.add(1_000)]).toEqual([false, false]);
        expect(strikes.add(2_000)).toBe(true);
    });

    it('forgets a strike once it falls out of the window', () => {
        const strikes = new Strikes(3, 60_000);
        strikes.add(0);
        strikes.add(1_000);

        // The first strike is a minute old: two inside the window, not three.
        expect(strikes.add(60_000)).toBe(false);
        expect(strikes.add(60_500)).toBe(true);
    });
});

describe('ReceiveBudgets', () => {
    it('uses a channel’s own row, and `default` for every other channel', () => {
        const budgets = new ReceiveBudgets(TABLE, 20, 60_000);

        expect(budgets.specFor('snapReq')).toBe(TABLE['snapReq']);
        expect(budgets.specFor('emote')).toBe(TABLE.default);
        // Only own rows: an inherited member is not a budget.
        expect(budgets.specFor('constructor')).toBe(TABLE.default);
        expect(budgets.specFor('toString')).toBe(TABLE.default);
    });

    it('delivers a burst, then drops with a strike', () => {
        const budgets = new ReceiveBudgets(TABLE, 20, 60_000);

        expect(charge(budgets, 'a', 'snapReq', 5, 0)).toEqual({ deliver: 3, drop: 2, refuse: 0 });
        // One second at 1/s: one more.
        expect(charge(budgets, 'a', 'snapReq', 2, 1_000)).toEqual({ deliver: 1, drop: 1, refuse: 0 });
    });

    it('refuses on the strike that reaches the limit, and drops what follows', () => {
        const budgets = new ReceiveBudgets(TABLE, 20, 60_000);

        // 3 delivered, then strikes 1…19 dropped, the 20th refuses.
        expect(charge(budgets, 'a', 'snapReq', 23, 0)).toEqual({ deliver: 3, drop: 19, refuse: 1 });
    });

    it('counts a sender’s strikes across its channels, but keeps a bucket per channel', () => {
        const budgets = new ReceiveBudgets(TABLE, 20, 60_000);

        expect(charge(budgets, 'a', 'snapReq', 13, 0)).toEqual({ deliver: 3, drop: 10, refuse: 0 });
        // `emote` has its own full bucket (the default row's 20)…
        expect(charge(budgets, 'a', 'emote', 20, 0)).toEqual({ deliver: 20, drop: 0, refuse: 0 });
        // …and its overruns join the same ten strikes.
        expect(charge(budgets, 'a', 'emote', 10, 0)).toEqual({ deliver: 0, drop: 9, refuse: 1 });
    });

    it('keeps each sender’s books apart', () => {
        const budgets = new ReceiveBudgets(TABLE, 20, 60_000);
        charge(budgets, 'flooder', 'snapReq', 23, 0);

        expect(charge(budgets, 'honest', 'snapReq', 3, 0)).toEqual({ deliver: 3, drop: 0, refuse: 0 });
    });

    it('never strikes a sender that keeps to its rate', () => {
        const budgets = new ReceiveBudgets(TABLE, 20, 60_000);
        const verdicts = new Set<string>();

        for (let t = 0; t <= 10 * 60_000; t += 1_000) verdicts.add(budgets.admit('a', 'snapReq', t));

        expect([...verdicts]).toEqual(['deliver']);
    });

    it('starts a forgotten sender, or a cleared room, afresh', () => {
        const budgets = new ReceiveBudgets(TABLE, 20, 60_000);
        charge(budgets, 'a', 'snapReq', 22, 0);
        budgets.forget('a');

        expect(charge(budgets, 'a', 'snapReq', 4, 0)).toEqual({ deliver: 3, drop: 1, refuse: 0 });

        budgets.clear();
        expect(charge(budgets, 'a', 'snapReq', 3, 0)).toEqual({ deliver: 3, drop: 0, refuse: 0 });
    });
});
