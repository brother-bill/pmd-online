import { BALANCE } from '../../config/balance.config';
import {
    FINALE_BOUT,
    anteFor,
    buyPiece,
    canPlay,
    cashOut,
    gateOpenToday,
    piecePrice,
    runNet,
    settleBout,
    stakeLimits,
    startRun,
    takePiece,
    validBuyIn,
    type ColosseumRun,
} from './colosseum-run';
import type { KitPiece } from './colosseum-types';

const C = BALANCE.colosseum;
const piece = (id: string, rarity: KitPiece['rarity'] = 'common'): KitPiece => ({ id, rarity, affixes: [{ kind: 'atkPct', value: 1 }] });

describe('the Poké buy-in', () => {
    it('accepts 500–10,000 in steps, from carried Poké only', () => {
        expect(validBuyIn(500, 500)).toBe(true);
        expect(validBuyIn(10_000, 50_000)).toBe(true);
        expect(validBuyIn(10_100, 50_000)).toBe(false);
        expect(validBuyIn(400, 50_000)).toBe(false);
        expect(validBuyIn(550, 50_000)).toBe(false);
        expect(validBuyIn(2000, 1999)).toBe(false);
    });
});

describe('a run', () => {
    it('antes a share of the buy-in and limits a stake to the table share of the purse', () => {
        const run = startRun(10_000);
        expect(anteFor(run)).toBe(Math.round(10_000 * C.anteShare[0]!));
        expect(stakeLimits(run)).toEqual({ min: anteFor(run), max: Math.min(C.maxStake, 10_000 * C.tableLimitShare) });
    });

    it('never moves more than the cap in one stake, however big the purse', () => {
        let run: ColosseumRun = { ...startRun(10_000), purse: 80_000 };
        expect(stakeLimits(run).max).toBe(C.maxStake);
        run = settleBout(run, 1e9, 2, 'win');
        expect(run.purse).toBe(80_000 + C.maxStake);
    });

    it('settles wins, losses and pushes', () => {
        const run = startRun(2000);
        const ante = anteFor(run);
        expect(settleBout(run, ante, 2.5, 'win').purse).toBe(2000 + Math.floor(ante * 2.5) - ante);
        expect(settleBout(run, ante, 2.5, 'lose').purse).toBe(2000 - ante);
        expect(settleBout(run, ante, 2.5, 'draw').purse).toBe(2000);
        expect(settleBout(run, ante, 2.5, 'draw').bout).toBe(1);
    });

    it('clamps a stake below the ante up to it', () => {
        const run = startRun(2000);
        expect(settleBout(run, 1, 2, 'lose').purse).toBe(2000 - anteFor(run));
    });

    it('rides the whole purse, capped, on the Finale and then ends', () => {
        const run: ColosseumRun = { ...startRun(10_000), bout: FINALE_BOUT, purse: 14_000 };
        expect(stakeLimits(run)).toEqual({ min: C.maxStake, max: C.maxStake });
        const won = settleBout(run, 0, 1.9, 'win');
        expect(won.purse).toBe(14_000 + Math.floor(C.maxStake * 1.9) - C.maxStake);
        expect(won.over).toBe(true);
        expect(won.endReason).toBe('finale');
        expect(settleBout(run, 0, 1.9, 'lose').purse).toBe(4000);
    });

    it('busts when the purse cannot cover the next ante', () => {
        let run: ColosseumRun = { ...startRun(1000), purse: anteFor(startRun(1000)) };
        run = settleBout(run, 0, 2, 'lose');
        expect(run.over).toBe(true);
        expect(run.endReason).toBe('bust');
        expect(canPlay(run)).toBe(false);
        expect(settleBout(run, 100, 2, 'win')).toBe(run);
    });

    it('cashes out at the purse', () => {
        const run = cashOut({ ...startRun(1000), purse: 1500 });
        expect(run.over).toBe(true);
        expect(runNet(run)).toBe(500);
    });
});

describe('the kit on a run', () => {
    it('fills three slots, then only replaces', () => {
        let run = startRun(1000);
        for (const id of ['a', 'b', 'c', 'd']) run = takePiece(run, piece(id));
        expect(run.kit.map(p => p.id)).toEqual(['a', 'b', 'c']);
        run = takePiece(run, piece('d'), 1);
        expect(run.kit.map(p => p.id)).toEqual(['a', 'd', 'c']);
    });

    it('sells at the stall only when it is open and leaves the next ante covered', () => {
        const closed = startRun(1000);
        expect(buyPiece(closed, piece('x', 'rare'))).toBe(closed);
        const open: ColosseumRun = { ...startRun(1000), bout: C.stallAfter[0] };
        const bought = buyPiece(open, piece('x', 'rare'));
        expect(bought.kit).toHaveLength(1);
        expect(bought.purse).toBe(1000 - piecePrice(open, 'rare'));
        const broke: ColosseumRun = { ...open, purse: anteFor(open) };
        expect(buyPiece(broke, piece('x'))).toBe(broke);
    });
});

describe('the daily guard', () => {
    it('closes the gate once the day’s net winnings reach the cap', () => {
        expect(gateOpenToday(0)).toBe(true);
        expect(gateOpenToday(C.dailyNetWinCap - 1)).toBe(true);
        expect(gateOpenToday(C.dailyNetWinCap)).toBe(false);
    });
});
