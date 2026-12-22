import {
    byId,
    resolveLayers,
    type DamageFraction,
    type MoveCategoryRule,
    type MoveExplosion,
    type MoveHpCost,
    type MoveRuleInput,
    type MoveSelfKo,
    type MoveTypeCost,
    type Resolved,
} from './move-rule';
import { EOS_EXPLOSIONS, explosionOf } from './explosion';

export {
    EOS_EXPLOSION_FOE_DAMAGE,
    EOS_EXPLOSIONS,
    explosionDamage,
    explosionOf,
    guardExplosion,
    type ExplosionBody,
    type ExplosionGuard,
} from './explosion';

/**
 * Self-KO and HP cost (doc 83 §3.16): the moves that hurt their own user
 * on purpose. The EoS facts are read from the ROM as the pret/pmd-sky
 * decompilation has it (the function names are pmdsky-debug's):
 *
 * - **No Explorers of Sky move faints its own user outright.** Explosion
 *   (`DoMoveExplosion`) and Self-Destruct (`DoMoveSelfdestruct`) call
 *   `TryExplosion` centered on the user, radius 2 and 1. Damp on any
 *   Pokémon on the floor, or rain at the user, stops the whole explosion.
 *   Otherwise every body in the square takes `CalcExplosionDamage`, and the
 *   user takes it last, like everyone else: a TEAM member loses half its
 *   current HP (at least 1), anyone else a flat `EXPLOSION_FIXED_DAMAGES`
 *   by radius (40 for 1, 80 for 2), and a Fire type halves either. The
 *   number goes through `CalcDamageFixedNoCategory`, which reads no type
 *   matchup (only Wonder Guard's), so a Ghost is hit too. The blast also
 *   breaks the breakable walls and destroys the items in its square; this
 *   game does not do that yet (doc 83 §3.16).
 * - Memento (`DoMoveMemento`) sets its user's HP to 1 for each target it
 *   reaches and raises `memento_warp_flag`, so the user is warped once the
 *   move is done.
 * - Healing Wish and Lunar Dance (`DoMoveHealingWish`, `DoMoveLunarDance`)
 *   skip their own user as a target, and after the move `ExecuteMoveEffect`
 *   deals the user `hp - 1` (`IsHealingWishOrLunarDance`): 1 HP, always.
 * - A Ghost's Curse (`TryInflictCurseStatus`) halves its user's CURRENT HP,
 *   rounded down and never below 1, unless Safeguard or a status guard
 *   turns the curse away first, which costs nothing.
 * - Belly Drum (`DoMoveBellyDrum`) costs Belly, not HP: Attack to the top
 *   and Belly to 1, failing at a Belly of 1 or less. Substitute makes a
 *   Decoy and costs nothing.
 *
 * Doc 83 §4.5's rule for the moves EoS never had follows those shapes. A
 * dex self-KO that blows up (Misty Explosion) is an EoS explosion as wide
 * as its dex reach (all adjacent: Self-Destruct's radius 1). One that
 * faints when it works (Final Gambit) leaves the user at 1 HP instead, as
 * Memento does. The mainline HP prices (Mind Blown, Steel Beam, Chloroblast,
 * Shed Tail, Clangorous Soul, Fillet Away) keep their share of max HP, and
 * like a Ghost's Curse never leave the user below 1 HP.
 */

/** Moves paid for in the user's HP (or Belly), keyed by dex id: the category's members beside the dex flags. */
export const HP_COST_MOVE_IDS: readonly string[] = [
    'bellydrum',
    'curse',
    'substitute',
    'shedtail',
    'clangoroussoul',
    'filletaway',
];

const HALF: DamageFraction = Object.freeze([1, 2] as const);
const THIRD: DamageFraction = Object.freeze([1, 3] as const);

/** Explorers of Sky's HP prices, by dex id (the file comment). */
export const EOS_HP_COSTS: Readonly<Record<string, MoveHpCost>> = Object.freeze({
    memento: Object.freeze({ kind: 'to-one-hp', when: 'if-hit', warp: true } as const),
    healingwish: Object.freeze({ kind: 'to-one-hp', when: 'always' } as const),
    lunardance: Object.freeze({ kind: 'to-one-hp', when: 'always' } as const),
    // Only a Ghost's Curse is paid for; `resolveCurse` reads this for one.
    curse: Object.freeze({ kind: 'current-hp', share: HALF } as const),
});

/**
 * The mainline HP prices of the moves EoS never had, by dex id. The dex
 * carries these in callbacks rather than as data, so they are transcribed
 * here: Steel Beam and Mind Blown pay half the user's max HP hit or miss,
 * Chloroblast half when it dealt damage, and Shed Tail (half), Clangorous
 * Soul (a third) and Fillet Away (half) before they act, failing at or
 * below the price. Mind Blown's own dex flag (`mindBlownRecoil`) is read
 * for it, so it is not listed.
 */
export const DEX_HP_COSTS: Readonly<Record<string, MoveHpCost>> = Object.freeze({
    steelbeam: Object.freeze({ kind: 'max-hp', share: HALF, when: 'always' } as const),
    chloroblast: Object.freeze({ kind: 'max-hp', share: HALF, when: 'if-hit' } as const),
    shedtail: Object.freeze({ kind: 'max-hp', share: HALF, when: 'up-front' } as const),
    clangoroussoul: Object.freeze({ kind: 'max-hp', share: THIRD, when: 'up-front' } as const),
    filletaway: Object.freeze({ kind: 'max-hp', share: HALF, when: 'up-front' } as const),
});

/**
 * The moves paid for with one of the user's types, by dex id (doc 98). No
 * Mystery Dungeon game has one, and the dex keeps the main series' rule in
 * callbacks, so it is transcribed here: Double Shock fails unless its user
 * is Electric, and a use that lands leaves the user without Electric. (Burn
 * Up is the same with Fire; gen 9 has no learner for it, so it is not in
 * this game.)
 */
export const DEX_TYPE_COSTS: Readonly<Record<string, MoveTypeCost>> = Object.freeze({
    doubleshock: Object.freeze({ type: 'Electric', status: 'discharged' } as const),
});

const MIND_BLOWN_COST: MoveHpCost = Object.freeze({ kind: 'max-hp', share: HALF, when: 'always' } as const);
const FAINTS_IF_IT_WORKS: MoveHpCost = Object.freeze({ kind: 'to-one-hp', when: 'if-hit' } as const);

/**
 * The dex's `selfdestruct`: `'always'` is kept, and `'ifHit'` (or a bare
 * `true`, which no gen-9 move carries) is a self-KO only when it works.
 */
function dexSelfKo(selfdestruct: boolean | 'ifHit' | 'always' | undefined): MoveSelfKo | null {
    if (selfdestruct === 'always') return 'always';
    return selfdestruct ? 'ifHit' : null;
}

/** The self-KO flag: override, then the dex. What the user pays is `resolveExplosion` / `resolveHpCost`. */
export function resolveSelfKo(input: MoveRuleInput): Resolved<MoveSelfKo | null> {
    return resolveLayers({ override: input.mechanics?.selfKo, dex: dexSelfKo(input.dex?.selfdestruct) });
}

/**
 * The explosion, in doc 83 §2's order: the override, EoS's own
 * (`EOS_EXPLOSIONS`), then §4.5's rule for a dex `'always'` self-KO EoS
 * never had: an EoS explosion as wide as the dex's reach (all adjacent is
 * radius 1, anything wider is 2).
 */
export function resolveExplosion(input: MoveRuleInput): Resolved<MoveExplosion | null> {
    const blowsUp = !input.isEos && input.dex?.selfdestruct === 'always';
    return resolveLayers({
        override: input.mechanics?.explosion,
        eos: byId(EOS_EXPLOSIONS, input.id),
        rule: blowsUp ? explosionOf(input.dex?.target === 'allAdjacent' ? 1 : 2) : undefined,
        dex: null,
    });
}

/**
 * The HP price, in doc 83 §2's order: the override, EoS's own
 * (`EOS_HP_COSTS`), then §4.5's rule for a move EoS never had: a dex
 * self-KO that works (Final Gambit) leaves 1 HP, and a mainline price
 * (`DEX_HP_COSTS`, Mind Blown's flag) keeps its share of max HP.
 */
export function resolveHpCost(input: MoveRuleInput): Resolved<MoveHpCost | null> {
    const eos = byId(EOS_HP_COSTS, input.id);
    let rule: MoveHpCost | undefined;
    if (!input.isEos && eos === undefined) {
        if (input.dex?.selfdestruct === 'ifHit') rule = FAINTS_IF_IT_WORKS;
        else if (input.dex?.mindBlownRecoil) rule = MIND_BLOWN_COST;
        else rule = byId(DEX_HP_COSTS, input.id);
    }
    return resolveLayers({ override: input.mechanics?.hpCost, eos, rule, dex: null });
}

/** The type price (doc 98): override, then the transcribed main-series rule (`DEX_TYPE_COSTS`). */
export function resolveTypeCost(input: MoveRuleInput): Resolved<MoveTypeCost | null> {
    return resolveLayers({
        override: input.mechanics?.typeCost,
        rule: byId(DEX_TYPE_COSTS, input.id),
        dex: null,
    });
}

/**
 * What an HP price takes from a user at `hp` of `maxHp`, never leaving it
 * below 1 HP. `0` is nothing to pay. An `'up-front'` price the user cannot
 * afford is `null`: the move fails before it does anything.
 */
export function hpCostAmount(cost: MoveHpCost, hp: number, maxHp: number): number | null {
    const spare = Math.max(0, hp - 1);
    switch (cost.kind) {
        case 'to-one-hp':
            return spare;
        case 'current-hp':
            return Math.min(spare, Math.floor((hp * cost.share[0]) / cost.share[1]));
        case 'max-hp': {
            const price = Math.max(1, Math.floor((maxHp * cost.share[0]) / cost.share[1]));
            if (cost.when === 'up-front') return hp > price ? price : null;
            return Math.min(spare, price);
        }
    }
}

export const selfKoRule: MoveCategoryRule = {
    category: 'self-ko',
    matches: (input, fields) =>
        fields.selfKo !== null ||
        fields.explosion !== null ||
        fields.hpCost !== null ||
        fields.typeCost !== null ||
        !!input.dex?.mindBlownRecoil ||
        HP_COST_MOVE_IDS.includes(input.id),
};
