import { BALANCE } from '../../config/balance.config';
import { mixSeed } from '../dungeon/rng';
import { ColosseumSim } from './colosseum-sim';
import type { ColosseumKits, ColosseumMatchup, ColosseumSide } from './colosseum-types';

/**
 * Odds and prices (doc 64 §1.3). The book is the only thing between a real
 * Poké buy-in and an economy leak, so every price is derived here from one
 * rule: a side's payout multiple returns `1 − edge` per Poké staked at the
 * book's own probability, rounded DOWN to the step, never up.
 */

const C = BALANCE.colosseum;

export interface ColosseumOdds {
    /** Share of sims each side won, and drawn (they sum to 1). */
    red: number;
    blue: number;
    draw: number;
    sims: number;
    /** Median bout length in turns (the calibrate command's check). */
    medianTurns: number;
}

/** Simulate `sims` bouts with seeds `mixSeed(seed, i)` and count. */
export function estimateOdds(
    matchup: ColosseumMatchup,
    sims: number,
    seed: number,
    kits?: ColosseumKits,
): ColosseumOdds {
    let red = 0;
    let blue = 0;
    const turns: number[] = [];
    for (let i = 0; i < sims; i++) {
        const result = new ColosseumSim(matchup, { seed: mixSeed(seed, i), kits }).run();
        if (result.winner === 'red') red++;
        else if (result.winner === 'blue') blue++;
        turns.push(result.turns);
    }
    turns.sort((a, b) => a - b);
    return {
        red: red / sims,
        blue: blue / sims,
        draw: (sims - red - blue) / sims,
        sims,
        medianTurns: turns[Math.floor(turns.length / 2)] ?? 0,
    };
}

/** The favourite's win share, whichever side it is. */
export function favouriteShare(odds: Pick<ColosseumOdds, 'red' | 'blue'>): number {
    return Math.max(odds.red, odds.blue);
}

/**
 * The win probability the book prices a BACKED side at: its sim share plus
 * the allowance kit's measured lift for that bout (doc 64 §4.4), because a
 * backer brings a kit and the book must not pay for the average one.
 */
export function bookProbability(odds: ColosseumOdds, side: ColosseumSide, bout: number): number {
    const lift = C.allowancePp[Math.min(bout, C.allowancePp.length - 1)] ?? 0;
    return Math.min(0.99, odds[side] + lift);
}

/**
 * The payout multiple (stake included) for backing `side`. A draw is a push
 * (stake returned), so the price is set on the decided bouts:
 * EV = p·m + draw = 1 − edge·(1 − draw) when m = (1 − edge)(1 − draw)/p.
 * Rounded down to `multipleStep`, then clamped; the Finale's clamp is the
 * "double or nothing, less the house" band and the bank only ships Finale
 * rows whose price sits inside it unclamped (§1.3).
 */
export function payoutMultiple(odds: ColosseumOdds, side: ColosseumSide, bout: number, edge: number = C.edgeOpen): number {
    const p = bookProbability(odds, side, bout);
    const fair = ((1 - edge) * (1 - odds.draw)) / Math.max(p, 1e-6);
    const stepped = Math.floor(fair / C.multipleStep + 1e-9) * C.multipleStep;
    const isFinale = bout >= C.ladder.length - 1;
    const lo = isFinale ? C.finaleMultipleMin : C.multipleMin;
    const hi = isFinale ? C.finaleMultipleMax : C.multipleMax;
    return Math.round(Math.min(hi, Math.max(lo, stepped)) * 100) / 100;
}

/**
 * The expected return per Poké of a stake on `side` at `multiple` when the
 * TRUE win chance is `pWin` (the harness's bots know it; players see the book).
 */
export function stakeEv(pWin: number, pDraw: number, multiple: number): number {
    return pWin * multiple + pDraw;
}

/**
 * Does a row's price stay honest? Every side's EV at the book's own
 * probability must leave the house at least half the edge — the clamp at
 * `multipleMin` / `finaleMultipleMin` is the only way it could not.
 */
export function priceIsHonest(odds: ColosseumOdds, bout: number, edge: number = C.edgeOpen): boolean {
    return (['red', 'blue'] as const).every(side => {
        const p = bookProbability(odds, side, bout);
        return stakeEv(p, odds.draw, payoutMultiple(odds, side, bout, edge)) <= 1 - edge / 2;
    });
}
