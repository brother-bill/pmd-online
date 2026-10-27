import { BALANCE } from '../../config/balance.config';
import { mixSeed } from '../dungeon/rng';
import { hashString } from '@singularity/pmd-contracts';
import type { GridPosition } from '../dungeon/turn-system/entity-types';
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
 * the priced lift of the kit it carries (`kitPriceLift`, doc 64 §4.4),
 * because the kit goes on the side you back and the book must not pay for
 * the kit as if it were not there.
 */
export function bookProbability(odds: Pick<ColosseumOdds, 'red' | 'blue'>, side: ColosseumSide, kitLift = 0): number {
    return Math.min(0.99, odds[side] + kitLift);
}

/**
 * The payout multiple (stake included) for backing `side`, with a kit of
 * priced lift `kitLift` on it. A draw is a push (stake returned), so the
 * price is set on the decided bouts:
 * EV = p·m + draw = 1 − edge·(1 − draw) when m = (1 − edge)(1 − draw)/p.
 * Rounded down to the step, then clamped; the Finale's clamp is the
 * "double or nothing, less the house" band, and the bank only ships Finale
 * rows whose price sits inside it unclamped (§1.3). With a kit, any bout
 * (the Finale too) prices down to `kitMultipleMin` (×1.00), so a kitted
 * near-certainty is never a riskless profit.
 */
export function payoutMultiple(
    odds: ColosseumOdds,
    side: ColosseumSide,
    bout: number,
    edge: number = C.edgeOpen,
    kitLift = 0,
): number {
    return multipleAt(bookProbability(odds, side, kitLift), odds.draw, bout, edge, kitLift > 0 ? C.kitMultipleMin : undefined);
}

/**
 * The stepped, clamped multiple at book probability `p`. Below
 * `multipleFineBelow` it steps by `multipleFineStep` (a 0.05 step on ×1.05
 * would be a tenth of the whole payout). `pricedFloor`: the price is the
 * book's own estimate of a kit (`kitMultipleMin`) or a formation
 * (`multipleMin`), and that floor replaces the bout's, the Finale's
 * double-or-nothing band included.
 */
export function multipleAt(p: number, draw: number, bout: number, edge: number, pricedFloor?: number): number {
    const fair = ((1 - edge) * (1 - draw)) / Math.max(p, 1e-6);
    const step = fair < C.multipleFineBelow ? C.multipleFineStep : C.multipleStep;
    const stepped = Math.floor(fair / step + 1e-9) * step;
    const isFinale = bout >= C.ladder.length - 1;
    const lo = pricedFloor ?? (isFinale ? C.finaleMultipleMin : C.multipleMin);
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
        const p = bookProbability(odds, side);
        return stakeEv(p, odds.draw, payoutMultiple(odds, side, bout, edge)) <= 1 - edge / 2;
    });
}

// ─── A placed formation (doc 64 §1.6) ──────────────────────────────────────

/** The formation's own seed: the same placement always prices the same. */
export function formationSeed(matchup: ColosseumMatchup, side: ColosseumSide, tiles: readonly GridPosition[]): number {
    return hashString(`${matchup.id}|${side}|${tiles.map(t => `${t.x},${t.y}`).join(';')}`);
}

/**
 * The upper estimate of a placed formation's win share: the measured share
 * plus `formationNoiseK` standard errors (the variance floored at one
 * trial's, so a side that won every trial still carries a margin). This
 * is what keeps a player who re-places and re-prices from finding a price
 * the noise flattered.
 */
export function formationUpperShare(odds: ColosseumOdds, side: ColosseumSide): number {
    const share = odds[side];
    const n = Math.max(1, odds.sims);
    const se = Math.sqrt(Math.max(share * (1 - share), 1 / n) / n);
    return Math.min(1, share + C.formationNoiseK * se);
}

/**
 * The price of backing `side` on its placed formation (owner, 2026-10-27:
 * price it, don't refuse it). Any legal formation gets a multiple, down to
 * ×1.01 when it is nearly certain. The kit is in the sims, so no kit lift
 * is added; the noise margin is.
 *
 * `null` only for a LOCK: a formation whose upper share is so high that
 * even the lowest multiple would return more than `formationMaxEv` per Poké
 * staked (with 400 trials, one that wins about 96% of them or more). That
 * is the one thing a player could farm: a bet that cannot lose.
 */
export function formationMultiple(odds: ColosseumOdds, side: ColosseumSide, bout: number, edge: number = C.edgeOpen): number | null {
    const upper = formationUpperShare(odds, side);
    const multiple = multipleAt(Math.min(0.99, upper), odds.draw, bout, edge, C.multipleMin);
    return stakeEv(upper, odds.draw, multiple) <= C.formationMaxEv ? multiple : null;
}

/**
 * `estimateOdds` with `side` on its placed formation, a bout at a time,
 * handing the frame back every `sliceMs` (`formationPriceSliceMs`) so the
 * arena keeps drawing (a 30v30 is ~45 ms a bout). `onProgress` gets the share done; `cancelled`
 * stops it early (the scene left) and the result is then null.
 */
export async function estimateFormationOdds(
    matchup: ColosseumMatchup,
    side: ColosseumSide,
    tiles: readonly GridPosition[],
    kits: ColosseumKits,
    opts: { sims: number; sliceMs?: number; onProgress?: (done: number) => void; cancelled?: () => boolean },
): Promise<ColosseumOdds | null> {
    const seed = formationSeed(matchup, side, tiles);
    const slice = opts.sliceMs ?? C.formationPriceSliceMs;
    let red = 0;
    let blue = 0;
    const turns: number[] = [];
    let mark = performance.now();
    for (let i = 0; i < opts.sims; i++) {
        if (opts.cancelled?.()) return null;
        const result = new ColosseumSim(matchup, { seed: mixSeed(seed, i), kits, formation: { [side]: tiles } }).run();
        if (result.winner === 'red') red++;
        else if (result.winner === 'blue') blue++;
        turns.push(result.turns);
        if (performance.now() - mark >= slice) {
            opts.onProgress?.((i + 1) / opts.sims);
            await new Promise<void>(resolve => setTimeout(resolve, 0));
            mark = performance.now();
        }
    }
    opts.onProgress?.(1);
    turns.sort((a, b) => a - b);
    const sims = opts.sims;
    return { red: red / sims, blue: blue / sims, draw: (sims - red - blue) / sims, sims, medianTurns: turns[Math.floor(sims / 2)] ?? 0 };
}
