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
 * Bomb, and the rampages (Outrage, Thrash, Petal Dance, Raging Fury). Each
 * strike checks accuracy and crits on its own and a miss does not end the
 * run (doc 16); the targets are locked at the first strike.
 */

const TWO_TO_FIVE: MoveHitCount = Object.freeze({ min: 2, max: 5 });
const TWICE: MoveHitCount = Object.freeze({ min: 2, max: 2 });

/**
 * Rollout and Ice Ball (`DoMoveDamageMultihitUntilMiss`): up to five strikes
 * in one use, over at the first that deals nothing, each stronger than the
 * last. The factors are the first five of the ROM's
 * `ROLLOUT_DAMAGE_MULT_TABLE`, 8-bit fixed point (0x100, 0x119, 0x133,
 * 0x14C, 0x166: about ×1 to ×1.4), read 2026-12-25 from pret/pmd-sky's
 * `asm/overlay_29_rodata_02352A6C.s`.
 */
const ROLLING: MoveHitCount = Object.freeze({
    min: 5,
    max: 5,
    untilMiss: true,
    factors: Object.freeze([0x100, 0x119, 0x133, 0x14c, 0x166].map(factor => factor / 0x100)),
});

/**
 * Explorers of Sky's strike count for every move it has that strikes more
 * than once, read off each move's Bulbapedia page ("In the Mystery Dungeon
 * series", the Explorers rows) on 2026-12-05. Each says "2 to 5 times",
 * "twice" or "3 times". Two play differently for being here: Explorers
 * gives Triple Kick's second and third kicks 2× and 3× damage, and Fury
 * Cutter, one strike in the dex whose power doubles on each consecutive
 * use, strikes twice in every Mystery Dungeon game from Rescue Team to
 * Explorers (added 2026-12-19, Discord report: its text said twice and it
 * hit once). Its power per strike is its override's
 * (pmd-move-overrides.ts). The three rampages (2026-12-19) are one strike
 * in the dex too. Keyed by dex id.
 */
const EOS_HITS: Readonly<Record<string, MoveHitCount>> = Object.freeze({
    armthrust: TWO_TO_FIVE,
    barrage: TWO_TO_FIVE,
    bonerush: TWO_TO_FIVE,
    bulletseed: TWO_TO_FIVE,
    cometpunch: TWO_TO_FIVE,
    doubleslap: TWO_TO_FIVE,
    furyattack: TWO_TO_FIVE,
    furyswipes: TWO_TO_FIVE,
    iciclespear: TWO_TO_FIVE,
    pinmissile: TWO_TO_FIVE,
    rockblast: TWO_TO_FIVE,
    spikecannon: TWO_TO_FIVE,
    bonemerang: TWICE,
    doublehit: TWICE,
    doublekick: TWICE,
    furycutter: TWICE,
    twineedle: TWICE,
    triplekick: Object.freeze({ min: 3, max: 3, rising: true }),
    // The rampages: the dex gives them one strike and a 2 or 3 turn lock
    // (`lockedmove`), which no dungeon turn has. Explorers' Outrage and Petal
    // Dance strike 2 to 5 times in one use, and its Thrash three times
    // (Bulbapedia's Explorers rows, doc 83 §3.1); each then confuses the user
    // (`EOS_CONFUSES_USER`), and each strike is weaker (`RAMPAGE_SPLIT`).
    outrage: TWO_TO_FIVE,
    petaldance: TWO_TO_FIVE,
    thrash: Object.freeze({ min: 3, max: 3 }),
    // One strike in the dex, doubling over five turns; one use here (EoS).
    rollout: ROLLING,
    iceball: ROLLING,
});

/** Explorers of Sky's rampages: once the use is over, the user is confused (doc 83 §3.1). */
const EOS_CONFUSES_USER: ReadonlySet<string> = new Set(['outrage', 'petaldance', 'thrash']);

/**
 * Moves Explorers never had that rampage as its Outrage does (doc 83 §3.1,
 * doc 83a): the same 2 to 5 strikes in one use, then the user is confused.
 * Raging Fury is Outrage's rule in the main series.
 */
const RAMPAGE_NON_EOS: ReadonlySet<string> = new Set(['ragingfury']);

/**
 * The rampages whose strikes split one strong hit (doc 83 §3.1, owner
 * 2026-12-21): Explorers' three and Raging Fury. Each strike is the dex's
 * power times `BALANCE.rampageStrikePowerFactor`, so a use's strikes add up,
 * on average, to about one hit of the move's listed power.
 */
const RAMPAGE_SPLIT: ReadonlySet<string> = new Set([...EOS_CONFUSES_USER, ...RAMPAGE_NON_EOS]);

/**
 * One strike's power for a move whose dex power is `power`: a rampage's
 * share (`RAMPAGE_SPLIT`, rounded, never below 1), any other move's own
 * power. The move adapter reads it, so the move card and the damage calc
 * agree, and every user (partner, enemy, boss, spar) strikes the same.
 */
export function rampageStrikePower(id: string, power: number): number {
    if (!RAMPAGE_SPLIT.has(id) || power <= 0) return power;
    return Math.max(1, Math.round(power * BALANCE.rampageStrikePowerFactor));
}

/** Whether `id` is a rampage whose strikes split one hit (`RAMPAGE_SPLIT`). */
export function splitsRampagePower(id: string): boolean {
    return RAMPAGE_SPLIT.has(id);
}

/**
 * Moves Explorers never had whose strikes rise the way its Triple Kick's do
 * (doc 83 §4.4). Mainline Triple Axel is 20, 40 and 60 power; here its
 * second and third strikes deal 2× and 3×, as Triple Kick's.
 */
const RISING_NON_EOS: ReadonlySet<string> = new Set(['tripleaxel']);

/** The dex's `multihit` as a count, or `null` for a single strike. */
export function dexHitCount(multihit: number | readonly number[] | undefined): MoveHitCount | null {
    if (!multihit) return null;
    if (typeof multihit === 'number') return Object.freeze({ min: multihit, max: multihit });
    return Object.freeze({ min: multihit[0], max: multihit[1] });
}

/**
 * Doc 83 §4.4 for a move Explorers never had: a count above
 * `BALANCE.moveRules.hitCap` is cut to it (Population Bomb's 10 is 5, power
 * unchanged), and Triple Axel rises. `undefined` when the rule changes
 * nothing, so an untouched move still says its count is the dex's. A
 * [2, 5] count (Scale Shot, Water Shuriken, Tail Slap) is under the cap and
 * keeps `BALANCE.multihitDistribution`; Dragon Darts' 2 land on its one
 * target, and Surging Strikes keeps its 3.
 */
export function cappedHitCount(input: MoveRuleInput, dex: MoveHitCount | null): MoveHitCount | undefined {
    if (input.isEos || !dex) return undefined;
    const cap = BALANCE.moveRules.hitCap;
    const rising = RISING_NON_EOS.has(input.id);
    if (dex.max <= cap && !rising) return undefined;
    return Object.freeze({
        min: Math.min(dex.min, cap),
        max: Math.min(dex.max, cap),
        ...(rising ? { rising: true as const } : {}),
    });
}

/**
 * The move's strike count: override, then EoS, then the rule (a rampage's
 * 2 to 5, the hit cap of doc 83 §4.4), then the dex.
 */
export function resolveHits(input: MoveRuleInput): Resolved<MoveHitCount | null> {
    const dex = dexHitCount(input.dex?.multihit);
    return resolveLayers({
        override: input.mechanics?.hits,
        eos: byId(EOS_HITS, input.id),
        rule: RAMPAGE_NON_EOS.has(input.id) ? TWO_TO_FIVE : cappedHitCount(input, dex),
        dex,
    });
}

/**
 * Whether the user is confused once the use is over: override, then EoS's
 * rampages, then the rule's (Raging Fury), then no (the dex's `lockedmove`
 * is a turn lock, which the dungeon does not play).
 */
export function resolveConfusesUser(input: MoveRuleInput): Resolved<boolean> {
    return resolveLayers({
        override: input.mechanics?.confusesUser,
        eos: EOS_CONFUSES_USER.has(input.id) ? true : undefined,
        rule: RAMPAGE_NON_EOS.has(input.id) ? true : undefined,
        dex: false,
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

/**
 * The factor on one strike's damage, by its place in the use (0 for the
 * first): the move's own table (`factors`), `n` for the nth strike of a
 * rising move, 1 otherwise. Draws nothing.
 */
export function strikeDamageFactor(hits: MoveHitCount | null, strikeIndex: number): number {
    if (hits?.factors) return hits.factors[strikeIndex] ?? 1;
    return hits?.rising ? strikeIndex + 1 : 1;
}

/** Every strike's factor together, for a use whose `count` strikes all land. */
export function totalStrikeFactor(hits: MoveHitCount, count: number): number {
    let total = 0;
    for (let strike = 0; strike < count; strike++) total += strikeDamageFactor(hits, strike);
    return total;
}

/**
 * What the ally AI expects one use to land, in strikes of the move's own
 * damage: the mean of `rollHitCount`'s odds, or for a rising fixed count the
 * sum of its strikes' factors (Triple Kick's 1 + 2 + 3 = 6). Every rising
 * move has a fixed count.
 *
 * `hitChance` is one strike's odds, and matters only to a use that ends at a
 * miss: its nth strike happens when the ones before it all landed. The
 * caller multiplies by the odds of a strike itself, for every move alike.
 */
export function expectedHitCount(hits: MoveHitCount | null, hitChance = 1): number {
    if (!hits) return 1;
    const { min, max } = hits;
    if (hits.untilMiss) {
        let mean = 0;
        for (let strike = 0; strike < max; strike++) mean += strikeDamageFactor(hits, strike) * hitChance ** strike;
        return mean;
    }
    if (min === max) return totalStrikeFactor(hits, max);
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

/**
 * The fewest strikes one use makes, in strikes of the move's own damage: a
 * fixed count's strikes (their factors summed for a rising move and for
 * Rollout), a range's lowest. What a use is sure to add up to when every strike hits.
 */
export function fewestHitCount(hits: MoveHitCount | null): number {
    if (!hits) return 1;
    return totalStrikeFactor(hits, hits.min);
}

export const multiHitRule: MoveCategoryRule = {
    category: 'multi-hit',
    matches: (_input, fields) => fields.hits !== null,
};
