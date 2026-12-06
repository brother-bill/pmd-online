import type { MoveCategoryRule } from './move-rule';

/**
 * Counters (doc 83 §3.15): the moves whose power is what happened to the
 * user or what it holds (Counter, Mirror Coat, Metal Burst, Bide,
 * Comeuppance, Beat Up, Fling, Payback, Revenge, Avalanche, Assurance) and
 * the callers (Metronome, Assist, Copycat, Mimic, Me First).
 *
 * This file is the table from move to effect, with each move's numbers
 * (`COUNTER_EFFECTS`, `REACTIVE_STATE_RULES`). The turn system reads it
 * through `counterEffect`. The handlers stay in the combat resolver.
 * Beat Up, Fling and the callers are still dispatched by name there
 * (`move-support.ts`; `move-rules-parity.spec.ts` holds this list to it).
 *
 * Explorers of Sky, read off each move's Bulbapedia page ("Pokémon Mystery
 * Dungeon series", the Explorers rows; read 2026-12-05):
 *  - Counter: "the Counter status condition … reflect any damage taken from
 *    physical moves (including the regular A button attack) back to any
 *    adjacent opponents equal to the damage received … 7-12 turns".
 *  - Payback "gives the user the Counter status condition": the same move.
 *  - Mirror Coat: the same for special moves, 7-12 turns.
 *  - Metal Burst: "8-11 turns, causing any adjacent attacks to be reflected
 *    back at adjacent enemies for half the damage".
 *  - Bide: "any damage received during this time will be dealt back at 2×
 *    to the enemy in front". Revenge and Avalanche give "the Bide status":
 *    the same move.
 *  - Assurance "deals double damage if the target's HP is at half or below":
 *    a damage rule (`'target-half-hp'`, `pmd-move-power.ts`), not an effect
 *    here.
 *
 * Comeuppance has no Mystery Dungeon row and keeps the main series' 1.5×
 * payback of the last hit taken (doc 83's rule for a move EoS never had).
 *
 * Reflected and stored damage is flat: no calc, no enemy tuning layer. It is
 * bounded by what the holder survived, so a holder above its attacker's
 * level can send back more than the attacker's whole HP. The move audit
 * flags these moves `KO reflected` (`reflectedShare`).
 */

/** The three reactive states a counter move puts on its user. */
export type ReactiveState = 'counter' | 'mirrorCoat' | 'metalBurst';

/** What a reactive state answers, and how hard. */
export interface ReactiveStateRule {
    /** The move category it answers. The regular attack is physical. */
    readonly answers: 'Physical' | 'Special' | 'any';
    /** The share of a survived hit sent back at the attacker (floored, at least 1). */
    readonly reflectScalar: number;
    /** How long the state lasts, `[min, max]` turns, one draw when it lands. */
    readonly turns: readonly [number, number];
}

/**
 * The reactive states, in the order they answer: one state answers one hit.
 * Each answers only an attacker next to the holder (EoS: "adjacent").
 */
export const REACTIVE_STATE_RULES: Readonly<Record<ReactiveState, ReactiveStateRule>> = {
    counter: { answers: 'Physical', reflectScalar: 1, turns: [7, 12] },
    mirrorCoat: { answers: 'Special', reflectScalar: 1, turns: [7, 12] },
    metalBurst: { answers: 'any', reflectScalar: 0.5, turns: [8, 11] },
};

/** The order the reactive states answer a hit in. */
export const REACTIVE_STATES: readonly ReactiveState[] = ['counter', 'mirrorCoat', 'metalBurst'];

/**
 * What a counter move does when cast:
 *  - `reactive`: puts `state` on the user;
 *  - `store`: the Bide wait, then `releaseMultiplier` times what the user
 *    took meanwhile, at the foe in front;
 *  - `payback`: `scalar` times the last hit the user took, at the foe in front.
 */
export type CounterEffect =
    | { readonly kind: 'reactive'; readonly state: ReactiveState }
    | { readonly kind: 'store'; readonly releaseMultiplier: number }
    | { readonly kind: 'payback'; readonly scalar: number };

/** The Bide status's release: twice what the user took while it waited (EoS). */
export const BIDE_RELEASE_MULTIPLIER = 2;

const BIDE_STATUS: CounterEffect = { kind: 'store', releaseMultiplier: BIDE_RELEASE_MULTIPLIER };

/** Each counter move with an effect of its own, by dex id. */
export const COUNTER_EFFECTS: Readonly<Record<string, CounterEffect>> = {
    counter: { kind: 'reactive', state: 'counter' },
    payback: { kind: 'reactive', state: 'counter' },
    mirrorcoat: { kind: 'reactive', state: 'mirrorCoat' },
    metalburst: { kind: 'reactive', state: 'metalBurst' },
    bide: BIDE_STATUS,
    revenge: BIDE_STATUS,
    avalanche: BIDE_STATUS,
    comeuppance: { kind: 'payback', scalar: 1.5 },
};

/** `@pkmn/data`'s id rule, so a display name and a dex id find one row. */
function toMoveId(moveIdOrName: string): string {
    return moveIdOrName.toLowerCase().replace(/[^a-z0-9]/g, '');
}

/** The counter effect a move has, by dex id or display name, or null. */
export function counterEffect(moveIdOrName: string | undefined): CounterEffect | null {
    if (!moveIdOrName) return null;
    const id = toMoveId(moveIdOrName);
    return Object.hasOwn(COUNTER_EFFECTS, id) ? COUNTER_EFFECTS[id] : null;
}

/** Whether the move is the Bide wait (Bide, Revenge, Avalanche). */
export function isStoringMove(moveIdOrName: string | undefined): boolean {
    return counterEffect(moveIdOrName)?.kind === 'store';
}

/**
 * The most one use can send back, as a share of the HP the holder had: a
 * reflection is at most the hit it survived, Bide's release twice what it
 * survived over its wait, Comeuppance half again the last hit. Null for a
 * move with no such effect.
 */
export function reflectedShare(moveIdOrName: string): number | null {
    const effect = counterEffect(moveIdOrName);
    if (!effect) return null;
    if (effect.kind === 'reactive') return REACTIVE_STATE_RULES[effect.state].reflectScalar;
    if (effect.kind === 'store') return effect.releaseMultiplier;
    return effect.scalar;
}

/** The counter and caller moves, keyed by dex id. */
export const COUNTER_MOVE_IDS: readonly string[] = [
    'counter',
    'mirrorcoat',
    'metalburst',
    'bide',
    'comeuppance',
    'beatup',
    'fling',
    'payback',
    'revenge',
    'avalanche',
    'assurance',
    'metronome',
    'assist',
    'copycat',
    'mimic',
    'mefirst',
];

export const counterRule: MoveCategoryRule = {
    category: 'counter',
    matches: input => COUNTER_MOVE_IDS.includes(input.id),
};
