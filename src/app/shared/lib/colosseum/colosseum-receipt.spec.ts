import { BALANCE } from '../../config/balance.config';
import {
    COLOSSEUM_DAY_KEY,
    COLOSSEUM_RUN_KEY,
    acceptFinale,
    buyIn,
    buyStallPiece,
    cashOutRun,
    closeStall,
    placeBet,
    readColosseumDay,
    readColosseumReceipt,
    receiptPhase,
    resolveSpoils,
    settleBet,
    settleStranded,
    spoilsOffer,
    stallOffer,
    type ColosseumDay,
    type ColosseumReceipt,
    type ColosseumStepResult,
} from './colosseum-receipt';
import { FINALE_BOUT, anteFor, stakeLimits } from './colosseum-run';

const C = BALANCE.colosseum;
const TODAY: ColosseumDay = { dayKey: '2026-10-26', net: 0 };

function ok(result: ColosseumStepResult) {
    if (!result.ok) throw new Error(`refused: ${result.reason}`);
    return result.step;
}

const expectOf = (r: ColosseumReceipt) => ({ id: r.id, rev: r.rev });

/** A player with `money` carried who bought in for `amount`. */
function boughtIn(amount = 1000, money = 5000) {
    const step = ok(buyIn(null, money, amount, TODAY, 1234, 'v1'));
    return { receipt: step.receipt, money: money + step.moneyDelta, day: step.day };
}

/** Bet on red (the ante, or the table limit) with `seed`, then settle on `winner`. */
function playBout(
    r: ColosseumReceipt,
    day: ColosseumDay,
    winner: 'red' | 'blue' | null,
    seed = 7,
    multiple = 2,
    stake: 'min' | 'max' = 'min',
) {
    const limits = stakeLimits(r.run);
    const bet = ok(placeBet(r, expectOf(r), { side: 'red', stake: limits[stake], multiple, seed, matchupId: 'm' }, day));
    return ok(settleBet(bet.receipt, seed, winner, bet.day));
}

/** Clear Spoils, the stall and the Finale offer until a bet is due. */
function toBet(r: ColosseumReceipt, day: ColosseumDay): ColosseumReceipt {
    let next = r;
    for (;;) {
        const phase = receiptPhase(next);
        if (phase === 'spoils') next = ok(resolveSpoils(next, expectOf(next), -1, undefined, day)).receipt;
        else if (phase === 'stall') next = ok(closeStall(next, expectOf(next), day)).receipt;
        else if (phase === 'finaleOffer') next = ok(acceptFinale(next, expectOf(next), day)).receipt;
        else return next;
    }
}

describe('Colosseum receipts: buy-in', () => {
    it('debits the buy-in into a new run and refuses a second while it is live', () => {
        const { receipt, money } = boughtIn(1000, 5000);
        expect(money).toBe(4000);
        expect(receipt.run.purse).toBe(1000);
        expect(receiptPhase(receipt)).toBe('bet');
        expect(buyIn(receipt, money, 1000, TODAY, 1, 'v1')).toEqual({ ok: false, reason: 'liveRun' });
    });

    it('refuses a buy-in the rules or the carried Poké do not allow', () => {
        expect(buyIn(null, 400, 500, TODAY, 1, 'v1')).toEqual({ ok: false, reason: 'buyIn' });
        expect(buyIn(null, 99_999, 10_100, TODAY, 1, 'v1')).toEqual({ ok: false, reason: 'buyIn' });
        expect(buyIn(null, 5000, 550, TODAY, 1, 'v1')).toEqual({ ok: false, reason: 'buyIn' });
    });

    it('numbers runs, so a new run after a paid one is id + 1', () => {
        const { receipt, day } = boughtIn();
        const paid = ok(cashOutRun(receipt, expectOf(receipt), day));
        expect(paid.receipt.paid).toBe(true);
        expect(ok(buyIn(paid.receipt, 5000, 500, paid.day, 2, 'v1')).receipt.id).toBe(receipt.id + 1);
    });
});

describe('Colosseum receipts: a bout', () => {
    it('holds the stake to [ante, table limit]', () => {
        const { receipt, day } = boughtIn();
        const { min, max } = stakeLimits(receipt.run);
        const at = (stake: number) =>
            placeBet(receipt, expectOf(receipt), { side: 'blue', stake, multiple: 2, seed: 1, matchupId: 'm' }, day);
        expect(at(min - 1)).toEqual({ ok: false, reason: 'stake' });
        expect(at(max + 1)).toEqual({ ok: false, reason: 'stake' });
        expect(at(min).ok).toBe(true);
        expect(at(max).ok).toBe(true);
    });

    it('seals the seed with the bet, and a stale caller cannot place a second', () => {
        const { receipt, day } = boughtIn();
        const bet = ok(placeBet(receipt, expectOf(receipt), { side: 'red', stake: 50, multiple: 1.5, seed: 99, matchupId: 'm' }, day));
        expect(bet.receipt.bet).toEqual({ bout: 0, side: 'red', stake: 50, multiple: 1.5, seed: 99, matchupId: 'm' });
        expect(receiptPhase(bet.receipt)).toBe('bout');
        expect(bet.moneyDelta).toBe(0);
        expect(placeBet(bet.receipt, expectOf(receipt), { side: 'red', stake: 50, multiple: 1.5, seed: 1, matchupId: 'm' }, day)).toEqual({
            ok: false,
            reason: 'stale',
        });
    });

    it('seals a placed formation with the bet, and it survives a reload', () => {
        const { receipt, day } = boughtIn();
        const formation = [
            { x: 4, y: 0 },
            { x: 6, y: 5 },
        ];
        const bet = ok(placeBet(receipt, expectOf(receipt), { side: 'red', stake: 50, multiple: 2, seed: 5, matchupId: 'm', formation }, day));
        const reloaded = readColosseumReceipt({ [COLOSSEUM_RUN_KEY]: JSON.stringify(bet.receipt) })!;
        expect(reloaded.bet?.formation).toEqual(formation);
        for (const bad of [[], [{ x: -1, y: 0 }], [{ x: 1.5, y: 0 }], 'tiles', Array.from({ length: C.maxPerSide + 1 }, (_, y) => ({ x: 0, y }))]) {
            const value = JSON.stringify({ ...bet.receipt, bet: { ...bet.receipt.bet, formation: bad } });
            expect(() => readColosseumReceipt({ [COLOSSEUM_RUN_KEY]: value })).toThrow('Invalid Colosseum receipt');
        }
    });

    it('pays a win at the frozen multiple, takes a loss, and pushes a draw', () => {
        const { receipt, day } = boughtIn(1000);
        const ante = anteFor(receipt.run);
        expect(playBout(receipt, day, 'red', 7, 2.5).receipt.run.purse).toBe(1000 + Math.floor(ante * 2.5) - ante);
        expect(playBout(receipt, day, 'blue').receipt.run.purse).toBe(1000 - ante);
        expect(playBout(receipt, day, null).receipt.run.purse).toBe(1000);
        expect(playBout(receipt, day, null).receipt.last?.outcome).toBe('draw');
    });

    it('a reload replays the sealed bout and settles it exactly once', () => {
        const { receipt, day } = boughtIn();
        const bet = ok(placeBet(receipt, expectOf(receipt), { side: 'red', stake: 50, multiple: 2, seed: 4242, matchupId: 'm' }, day));
        // The reload: the receipt round-trips through the save as a string.
        const reloaded = readColosseumReceipt({ [COLOSSEUM_RUN_KEY]: JSON.stringify(bet.receipt) })!;
        expect(reloaded.bet?.seed).toBe(4242);
        const settled = ok(settleBet(reloaded, 4242, 'red', day));
        expect(settled.receipt.run.purse).toBe(1050);
        // The same bout again (the scene replaying, a second tab): refused.
        expect(settleBet(settled.receipt, 4242, 'red', day)).toEqual({ ok: false, reason: 'phase' });
        // And a seed that is not the sealed one never settles it.
        expect(settleBet(reloaded, 1, 'red', day)).toEqual({ ok: false, reason: 'mismatch' });
    });

    it('offers Spoils after every bout and the stall before bouts 4 and 7', () => {
        let { receipt, day } = boughtIn(10_000, 20_000);
        const stalls: number[] = [];
        for (let bout = 0; bout < FINALE_BOUT; bout++) {
            const settled = playBout(receipt, day, 'red');
            expect(receiptPhase(settled.receipt)).toBe('spoils');
            expect(settled.receipt.spoils).toEqual(spoilsOffer(receipt.runSeed, bout));
            const spoiled = ok(resolveSpoils(settled.receipt, expectOf(settled.receipt), 0, 0, settled.day));
            if (receiptPhase(spoiled.receipt) === 'stall') stalls.push(spoiled.receipt.run.bout);
            receipt = toBet(spoiled.receipt, spoiled.day);
            day = spoiled.day;
        }
        expect(stalls).toEqual([...C.stallAfter]);
        expect(receipt.run.kit).toHaveLength(C.kitSlots);
        expect(receipt.run.bout).toBe(FINALE_BOUT);
    });
});

describe('Colosseum receipts: the stall', () => {
    function atStall() {
        let { receipt, day } = boughtIn(10_000, 20_000);
        while (receiptPhase(receipt) !== 'stall') {
            const settled = playBout(receipt, day, 'red');
            receipt = ok(resolveSpoils(settled.receipt, expectOf(settled.receipt), -1, undefined, settled.day)).receipt;
            day = settled.day;
        }
        return { receipt, day };
    }

    it('sells from the purse and keeps the rest of the stall open', () => {
        const { receipt, day } = atStall();
        // The stall is drawn beside the kit (empty: every Spoils was declined) and the Spoils
        // offered after the bout just won, never repeating one of them.
        const offered = spoilsOffer(receipt.runSeed, receipt.run.bout - 1);
        expect(receipt.stall).toEqual(stallOffer(receipt.runSeed, receipt.run.bout, [], offered));
        const bought = ok(buyStallPiece(receipt, expectOf(receipt), 0, undefined, day));
        expect(bought.receipt.run.kit).toEqual([receipt.stall![0]]);
        expect(bought.receipt.run.purse).toBeLessThan(receipt.run.purse);
        expect(bought.receipt.stall).toHaveLength(C.stallSize - 1);
        expect(bought.moneyDelta).toBe(0);
        expect(receiptPhase(ok(closeStall(bought.receipt, expectOf(bought.receipt), day)).receipt)).toBe('bet');
    });
});

describe('Colosseum receipts: paying out', () => {
    it('pays the purse once, with the terminal state, and counts the day', () => {
        const { receipt, day } = boughtIn(1000, 5000);
        const won = playBout(receipt, day, 'red', 7, 3);
        const between = toBet(won.receipt, won.day);
        const out = ok(cashOutRun(between, expectOf(between), won.day));
        expect(out.receipt.paid).toBe(true);
        expect(out.moneyDelta).toBe(between.run.purse);
        expect(out.day.net).toBe(between.run.purse - 1000);
        // A second cash-out (a double click, a stale dialog) pays nothing.
        expect(cashOutRun(out.receipt, expectOf(out.receipt), out.day).ok).toBe(false);
        expect(settleStranded(out.receipt, out.day).ok).toBe(false);
    });

    it('cannot cash out mid-bout', () => {
        const { receipt, day } = boughtIn();
        const bet = ok(placeBet(receipt, expectOf(receipt), { side: 'red', stake: 50, multiple: 2, seed: 1, matchupId: 'm' }, day));
        expect(cashOutRun(bet.receipt, expectOf(bet.receipt), day)).toEqual({ ok: false, reason: 'phase' });
    });

    it('a bust pays the remainder out in the settling step', () => {
        // Half the purse lost a bout empties a 500 buy-in in a few bouts.
        let { receipt, day } = boughtIn(500, 500);
        let paidOut = 0;
        while (!receipt.paid) {
            const step = playBout(receipt, day, 'blue', 7, 2, 'max');
            paidOut += step.moneyDelta;
            receipt = step.receipt.paid ? step.receipt : toBet(step.receipt, step.day);
            day = step.day;
        }
        expect(receipt.run.endReason).toBe('bust');
        expect(paidOut).toBe(receipt.run.purse);
        expect(day.net).toBe(receipt.run.purse - 500);
    });

    it('the Finale is offered, then ends the run either way', () => {
        let { receipt, day } = boughtIn(1000, 5000);
        for (let bout = 0; bout < FINALE_BOUT; bout++) {
            const step = playBout(receipt, day, null);
            day = step.day;
            receipt = step.receipt;
            if (receipt.run.bout === FINALE_BOUT) break;
            receipt = toBet(receipt, day);
        }
        receipt = ok(resolveSpoils(receipt, expectOf(receipt), -1, undefined, day)).receipt;
        expect(receiptPhase(receipt)).toBe('finaleOffer');
        const accepted = ok(acceptFinale(receipt, expectOf(receipt), day)).receipt;
        expect(stakeLimits(accepted.run)).toEqual({ min: 1000, max: 1000 });
        const finale = playBout(accepted, day, 'red', 3, 1.9);
        expect(finale.receipt.paid).toBe(true);
        expect(finale.receipt.run.endReason).toBe('finale');
        expect(finale.moneyDelta).toBe(1900);
    });
});

describe('Colosseum receipts: the daily guard', () => {
    it('closes the gate across runs once the day nets the cap, and reopens tomorrow', () => {
        let day: ColosseumDay = { ...TODAY };
        let previous: ColosseumReceipt | null = null;
        let money = 100_000;
        // Two runs that each net 20,000 (half the purse at ×5): under the cap after
        // one, over it after two.
        for (let run = 0; run < 2; run++) {
            const start = ok(buyIn(previous, money, 10_000, day, run, 'v1'));
            money += start.moneyDelta;
            const won = playBout(start.receipt, day, 'red', 5, 5, 'max');
            const between = toBet(won.receipt, won.day);
            const out = ok(cashOutRun(between, expectOf(between), won.day));
            money += out.moneyDelta;
            previous = out.receipt;
            day = out.day;
            expect(day.net).toBe(20_000 * (run + 1));
        }
        expect(day.net).toBeGreaterThanOrEqual(C.dailyNetWinCap);
        expect(buyIn(previous, money, 500, day, 9, 'v1')).toEqual({ ok: false, reason: 'gateClosed' });
        const tomorrow = readColosseumDay({ [COLOSSEUM_DAY_KEY]: JSON.stringify(day) }, '2026-10-27');
        expect(tomorrow).toEqual({ dayKey: '2026-10-27', net: 0 });
        expect(buyIn(previous, money, 500, tomorrow, 9, 'v1').ok).toBe(true);
    });

    it("reads today's counter back from the save", () => {
        const settings = { [COLOSSEUM_DAY_KEY]: JSON.stringify({ dayKey: TODAY.dayKey, net: 1234 }) };
        expect(readColosseumDay(settings, TODAY.dayKey)).toEqual({ dayKey: TODAY.dayKey, net: 1234 });
    });
});

describe('Colosseum receipts: reading', () => {
    it('reads no receipt as no run', () => {
        expect(readColosseumReceipt({})).toBeNull();
        expect(readColosseumReceipt(undefined)).toBeNull();
    });

    it('fails closed on a corrupt receipt rather than offering a fresh run', () => {
        const { receipt } = boughtIn();
        const bad = [
            'not json',
            JSON.stringify({ ...receipt, run: { ...receipt.run, purse: -5 } }),
            JSON.stringify({ ...receipt, paid: true }),
            JSON.stringify({ ...receipt, bet: { bout: 3, side: 'red', stake: 50, multiple: 2, seed: 1, matchupId: 'm' } }),
            JSON.stringify({ ...receipt, run: { ...receipt.run, kit: [{ id: 'x', rarity: 'mythic', affixes: [] }] } }),
            42,
        ];
        for (const value of bad) {
            expect(() => readColosseumReceipt({ [COLOSSEUM_RUN_KEY]: value })).toThrow('Invalid Colosseum receipt');
        }
    });

    it('round-trips a receipt with a kit, an open stall and a settled bout', () => {
        let { receipt, day } = boughtIn(10_000, 20_000);
        while (receiptPhase(receipt) !== 'stall') {
            const settled = playBout(receipt, day, 'red');
            receipt = ok(resolveSpoils(settled.receipt, expectOf(settled.receipt), 1, 0, settled.day)).receipt;
            day = settled.day;
        }
        expect(readColosseumReceipt({ [COLOSSEUM_RUN_KEY]: JSON.stringify(receipt) })).toEqual(receipt);
    });

    it('pays out a run stranded short of its ante', () => {
        const { receipt, day } = boughtIn(1000);
        const stranded: ColosseumReceipt = { ...receipt, run: { ...receipt.run, purse: 10 } };
        const step = ok(settleStranded(stranded, day));
        expect(step.receipt.paid).toBe(true);
        expect(step.moneyDelta).toBe(10);
        expect(step.day.net).toBe(-990);
    });
});
