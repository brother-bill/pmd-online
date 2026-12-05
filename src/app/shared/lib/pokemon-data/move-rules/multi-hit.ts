import { BALANCE } from '../../../config/balance.config';
import { gameplayRng, randInt } from '../../util/rng';
import {
    byId,
    resolveLayers,
    type MoveCategoryRule,
    type MoveHitCount,
    type MoveRuleInput,
    type Resolved,
} from './move-rule';

/**
 * Multi-hit (doc 83 §3.1): Fury Attack, Double Kick, Bullet Seed, Population
 * Bomb. Each strike checks accuracy and crits on its own and a miss does not
 * end the run (doc 16); the targets are locked at the first strike.
 */

/** Explorers of Sky hit counts that differ from the dex. None transcribed yet. */
const EOS_HITS: Readonly<Record<string, MoveHitCount>> = {};

/** The dex's `multihit` as a count, or `null` for a single strike. */
export function dexHitCount(multihit: number | readonly number[] | undefined): MoveHitCount | null {
    if (!multihit) return null;
    if (typeof multihit === 'number') return Object.freeze({ min: multihit, max: multihit });
    return Object.freeze({ min: multihit[0], max: multihit[1] });
}

/**
 * The move's strike count: override, then EoS, then the hit cap (doc 83
 * §4.4, not built yet, so no rule), then the dex.
 */
export function resolveHits(input: MoveRuleInput): Resolved<MoveHitCount | null> {
    return resolveLayers({
        override: input.mechanics?.hits,
        eos: byId(EOS_HITS, input.id),
        rule: undefined,
        dex: dexHitCount(input.dex?.multihit),
    });
}

/**
 * How many strikes one use makes. The mainline [2, 5] spread is
 * `BALANCE.multihitDistribution` (2 or 3 strikes 35% each, 4 or 5 strikes
 * 15% each); a fixed count is that count; any other range is uniform. One
 * draw for a range, none otherwise.
 */
export function rollHitCount(hits: MoveHitCount | null): number {
    if (!hits) return 1;
    const { min, max } = hits;
    if (min === max) return min;
    if (min === 2 && max === 5) {
        const r = gameplayRng();
        for (const entry of BALANCE.multihitDistribution) {
            if (r < entry.cumulativeChance) return entry.hits;
        }
        return max;
    }
    return min + randInt(max - min + 1);
}

/** The mean of `rollHitCount`'s odds: what the ally AI expects a use to land. */
export function expectedHitCount(hits: MoveHitCount | null): number {
    if (!hits) return 1;
    const { min, max } = hits;
    if (min === max) return min;
    if (min === 2 && max === 5) {
        let mean = 0;
        let below = 0;
        for (const entry of BALANCE.multihitDistribution) {
            mean += entry.hits * (entry.cumulativeChance - below);
            below = entry.cumulativeChance;
        }
        return mean;
    }
    return (min + max) / 2;
}

export const multiHitRule: MoveCategoryRule = {
    category: 'multi-hit',
    matches: (_input, fields) => fields.hits !== null,
};
