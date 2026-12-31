import { mixSeed } from '../../../shared/lib/util/rng';
import { ColosseumSim } from './colosseum-sim';
import { COLOSSEUM_RULES, type ColosseumRules } from './colosseum-rules';
import type { ColosseumKits, ColosseumMatchup } from './colosseum-types';

/**
 * Win shares measured by simulation (doc 64 §6.2 B6): what the bank's rows
 * record, and what the generator and the harness measure with. Nothing
 * here prices a bet: v2 has no book, and the Final bet is a flat double or
 * nothing that never reads these.
 */

export interface ColosseumOdds {
    /** Share of sims each side won, and drawn (they sum to 1). */
    red: number;
    blue: number;
    draw: number;
    sims: number;
    /** Median bout length in turns (the calibrate command's check). */
    medianTurns: number;
}

/** Simulate `sims` bouts with seeds `mixSeed(seed, i)` and count, by the rules a new bout is fought by unless told others. */
export function estimateOdds(
    matchup: ColosseumMatchup,
    sims: number,
    seed: number,
    kits?: ColosseumKits,
    rules: ColosseumRules = COLOSSEUM_RULES,
): ColosseumOdds {
    let red = 0;
    let blue = 0;
    const turns: number[] = [];
    for (let i = 0; i < sims; i++) {
        const result = new ColosseumSim(matchup, { seed: mixSeed(seed, i), kits, rules }).run();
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
