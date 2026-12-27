import type { MoveCategoryRule } from './move-rule';

/**
 * Counters (doc 83 §3.15): the moves whose power is what happened to the
 * user or what it holds (Counter, Mirror Coat, Metal Burst, Bide,
 * Comeuppance, Shell Trap, Beat Up, Fling, Payback, Pursuit, Revenge,
 * Avalanche, Assurance, Rage, Vital Throw) and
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
 *    So does Pursuit: the ROM's `DoMoveCounter` is all three moves' handler.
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
 * Read from the ROM (pret/pmd-sky, 2026-12-25):
 *  - Rage (`DoMoveRage`) enrages its user for 4 to 9 turns, and any damage it
 *    survives meanwhile raises its Attack one stage (`ApplyDamageAndEffects`):
 *    a state, not an attack (`ENRAGED_RULE`).
 *  - Vital Throw (`TryInflictVitalThrowStatus`) readies its user for 15 to 19
 *    turns (`VITAL_THROW_TURN_RANGE`). An adjacent physical hit it survives is
 *    answered by throwing the attacker (`TryHurl`, Fling's own throw), and the
 *    state stays up.
 *
 * Comeuppance has no Mystery Dungeon row and keeps the main series' 1.5×
 * payback of the last hit taken (doc 83's rule for a move EoS never had).
 *
 * Shell Trap has no Mystery Dungeon row either. The main series' trap
 * ("if a foe's physical move hits it that turn, it blasts every adjacent
 * foe") is a reactive state here, read to this family's rules: the cast lays
 * it until the holder's next turn, a physical hit from a foe next to the
 * holder springs it, and the holder answers with the move itself, a real
 * Fire strike at every foe around it (`reply: 'strike'`), not a flat share.
 * Where nothing can strike out of turn (a party floor, the Colosseum) the
 * move stays the plain strike on its own turn (`TurnEngineContext.trapsSpring`).
 *
 * Reflected and stored damage is flat: no calc, no enemy tuning layer. It is
 * bounded by what the holder survived, so a holder above its attacker's
 * level can send back more than the attacker's whole HP. The move audit
 * flags these moves `KO reflected` (`reflectedShare`).
 */

/** The reactive states a counter move puts on its user. */
export type ReactiveState = 'vitalThrow' | 'counter' | 'mirrorCoat' | 'metalBurst' | 'shellTrap';

interface ReactiveStateBase {
    /** The move category it answers. The regular attack is physical. */
    readonly answers: 'Physical' | 'Special' | 'any';
    /**
     * How long the state lasts, `[min, max]` turns of the floor's clock, one
     * draw when it lands. A striking state also ends as its holder's next
     * turn starts (`STATUS_META.endsAtOwnTurn`), so its turns are only the
     * bound for a holder that never gets one.
     */
    readonly turns: readonly [number, number];
}

/**
 * What a reactive state answers, and how:
 *  - `reflect`: `reflectScalar` of a survived hit goes back at the attacker,
 *    flat (floored, at least 1);
 *  - `strike`: the holder uses the move that laid the state at once, once,
 *    out of its own turn, as a strike through the damage calc (Shell Trap).
 *    The state is spent by the hit that springs it;
 *  - `throw`: the attacker is thrown, as Fling throws (Vital Throw). The
 *    state stays up for the next one.
 */
export type ReactiveStateRule =
    | (ReactiveStateBase & { readonly reply: 'reflect'; readonly reflectScalar: number })
    | (ReactiveStateBase & { readonly reply: 'strike' | 'throw' });

/**
 * The reactive states, in the order they answer: one state answers one hit.
 * Each answers only an attacker next to the holder (EoS: "adjacent").
 */
export const REACTIVE_STATE_RULES: Readonly<Record<ReactiveState, ReactiveStateRule>> = {
    vitalThrow: { reply: 'throw', answers: 'Physical', turns: [15, 19] },
    counter: { reply: 'reflect', answers: 'Physical', reflectScalar: 1, turns: [7, 12] },
    mirrorCoat: { reply: 'reflect', answers: 'Special', reflectScalar: 1, turns: [7, 12] },
    metalBurst: { reply: 'reflect', answers: 'any', reflectScalar: 0.5, turns: [8, 11] },
    // Until the holder's next turn. Two turns of the floor's clock is the
    // bound: a foe's trap is laid in the foes' phase, and the round's end
    // ticks once before the leader's next turn can spring it.
    shellTrap: { reply: 'strike', answers: 'Physical', turns: [2, 2] },
};

/**
 * The order the reactive states answer a hit in. Vital Throw is first, as in
 * EoS: an attacker thrown out of reach is not countered as well.
 */
export const REACTIVE_STATES: readonly ReactiveState[] = ['vitalThrow', 'counter', 'mirrorCoat', 'metalBurst', 'shellTrap'];

/** Rage's state (EoS): how long it lasts, `[min, max]`, and the Attack steps each hurt adds. */
export const ENRAGED_RULE = { turns: [4, 9], attackSteps: 1 } as const;

/**
 * What a counter move does when cast:
 *  - `reactive`: puts `state` on the user;
 *  - `store`: the Bide wait, then `releaseMultiplier` times what the user
 *    took meanwhile, at the foe in front;
 *  - `payback`: `scalar` times the last hit the user took, at the foe in front;
 *  - `rage`: puts `enraged` on the user (`ENRAGED_RULE`).
 */
export type CounterEffect =
    | { readonly kind: 'reactive'; readonly state: ReactiveState }
    | { readonly kind: 'store'; readonly releaseMultiplier: number }
    | { readonly kind: 'payback'; readonly scalar: number }
    | { readonly kind: 'rage'; readonly state: 'enraged' };

/** The Bide status's release: twice what the user took while it waited (EoS). */
export const BIDE_RELEASE_MULTIPLIER = 2;

const BIDE_STATUS: CounterEffect = { kind: 'store', releaseMultiplier: BIDE_RELEASE_MULTIPLIER };

/** Each counter move with an effect of its own, by dex id. */
export const COUNTER_EFFECTS: Readonly<Record<string, CounterEffect>> = {
    counter: { kind: 'reactive', state: 'counter' },
    payback: { kind: 'reactive', state: 'counter' },
    pursuit: { kind: 'reactive', state: 'counter' },
    vitalthrow: { kind: 'reactive', state: 'vitalThrow' },
    rage: { kind: 'rage', state: 'enraged' },
    mirrorcoat: { kind: 'reactive', state: 'mirrorCoat' },
    metalburst: { kind: 'reactive', state: 'metalBurst' },
    bide: BIDE_STATUS,
    revenge: BIDE_STATUS,
    avalanche: BIDE_STATUS,
    comeuppance: { kind: 'payback', scalar: 1.5 },
    shelltrap: { kind: 'reactive', state: 'shellTrap' },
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

/**
 * Whether the move lays a reactive state that answers with a strike of the
 * move itself (Shell Trap), read off its counter effect.
 */
export function answersWithStrike(moveIdOrName: string | undefined): boolean {
    const effect = counterEffect(moveIdOrName);
    return effect?.kind === 'reactive' && REACTIVE_STATE_RULES[effect.state].reply === 'strike';
}

/** Whether the move is the Bide wait (Bide, Revenge, Avalanche). */
export function isStoringMove(moveIdOrName: string | undefined): boolean {
    return counterEffect(moveIdOrName)?.kind === 'store';
}

/**
 * The most one use can send back, as a share of the HP the holder had: a
 * reflection is at most the hit it survived, Bide's release twice what it
 * survived over its wait, Comeuppance half again the last hit. Null for a
 * move with no such effect, for Shell Trap, whose answer is a strike through
 * the damage calc rather than a share of the hit, and for Vital Throw, whose
 * throw is a small set number.
 */
export function reflectedShare(moveIdOrName: string): number | null {
    const effect = counterEffect(moveIdOrName);
    if (!effect || effect.kind === 'rage') return null;
    if (effect.kind === 'reactive') {
        const rule = REACTIVE_STATE_RULES[effect.state];
        return rule.reply === 'reflect' ? rule.reflectScalar : null;
    }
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
    'shelltrap',
    'beatup',
    'fling',
    'payback',
    'pursuit',
    'vitalthrow',
    'rage',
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
