import type { TypeName } from '@pkmn/data';
import { getMoveMechanics } from '../../../../shared/lib/pokemon-data/pmd-move-mechanics';
import type { PMDDamageContext } from '../../../../shared/lib/pokemon-data/pmd-types';
import type { StatusType } from '../../../../shared/types/status';

/**
 * Live type changes (doc 98): the types a body has RIGHT NOW.
 *
 * What a move changes is a status, never `EntityStats.types`, and this file
 * reads the two together, so a change ends with its status, a new floor
 * starts clean, and a co-op copy works it out from the statuses it is
 * already sent, with no wire field of its own. Every rule that asks about a
 * type asks `liveTypes`.
 *
 * One thing does write `types`: AI Brooch, whose type the hit chooses (doc
 * 88 §8 EX-6g, `EntityStats.typeShift`). It stands in for the species' own
 * here. Between it and a state the latest change wins: a state laid after
 * the hit applies on top of the item's type until it ends, and a hit after
 * the state takes the state off (`typeStatesOn`, `takeTypeShift`).
 *
 * One rule reads the species' own types on purpose: which terrain a body may
 * cross (`traversalFor`). A Ghost turned Water inside a wall, or a flier
 * roosting over a chasm, would otherwise be stranded there.
 *
 * A leaf of the import graph: no engine, no RNG, nothing written.
 */

/** The part of a body these rules read. */
export interface TypedBody {
    readonly stats?: { readonly types?: readonly string[]; readonly typeShift?: object };
    readonly statuses?: readonly { readonly type: StatusType }[] | null;
}

/** The states that make their holder one pure type (Soak, Magic Powder). */
const PURE_TYPES: Partial<Record<StatusType, TypeName>> = { soaked: 'Water', magicPowdered: 'Psychic' };

/** The states that add a type to whatever the holder has (Forest's Curse, Trick-or-Treat). */
const ADDED_TYPES: Partial<Record<StatusType, TypeName>> = { forestCursed: 'Grass', trickOrTreated: 'Ghost' };

/** The states a foe lays that change a type: one replaces another (`typeStatesReplacedBy`). */
const LAID_TYPE_STATES: readonly StatusType[] = ['soaked', 'magicPowdered', 'forestCursed', 'trickOrTreated'];

/** Every state that changes its holder's types. */
export const TYPE_STATES: readonly StatusType[] = [...LAID_TYPE_STATES, 'discharged', 'roosting'];

/**
 * The body's types with its states applied, in this order: a pure type
 * replaces the species' own (or the one a bag item gave it); Double Shock takes Electric off the species'
 * own (not off what a pure type gave it); an added type joins; Roost takes
 * Flying off the result, and a body that was nothing but Flying is Normal
 * meanwhile, as in the main series since generation 5. An empty list is a
 * typeless body: no same-type bonus, and every hit on it is neutral.
 */
export function liveTypes(body: TypedBody): readonly TypeName[] {
    const own = (body.stats?.types ?? []) as readonly TypeName[];
    const states = body.statuses;
    if (!states || states.length === 0) return own;
    return retyped(own, states) ?? own;
}

function retyped(own: readonly TypeName[], states: readonly { readonly type: StatusType }[]): readonly TypeName[] | undefined {
    const held = states.filter(state => TYPE_STATES.includes(state.type)).map(state => state.type);
    if (held.length === 0) return undefined;
    const pure = held.map(type => PURE_TYPES[type]).find(type => type !== undefined);
    let types: TypeName[] = pure ? [pure] : own.filter(type => type !== 'Electric' || !held.includes('discharged'));
    for (const state of held) {
        const added = ADDED_TYPES[state];
        if (added && !types.includes(added)) types.push(added);
    }
    if (held.includes('roosting') && types.includes('Flying')) {
        types = types.filter(type => type !== 'Flying');
        if (types.length === 0) types = ['Normal'];
    }
    return types;
}

/** The types this body would have with `state` laid on it now, what it replaces taken off. */
export function typesUnder(body: TypedBody, state: StatusType): readonly TypeName[] {
    const replaced = typeStatesReplacedBy(state);
    const kept = (body.statuses ?? []).filter(held => !replaced.includes(held.type));
    return liveTypes({ stats: body.stats, statuses: [...kept, { type: state }] });
}

/** The type states on this body: what a type chosen by a hit takes off it, being the newer change. */
export function typeStatesOn(body: TypedBody): readonly StatusType[] {
    return (body.statuses ?? []).map(state => state.type).filter(type => TYPE_STATES.includes(type));
}

/** Is this body `type` and nothing else right now? */
export function isPurely(body: TypedBody, type: string): boolean {
    const types = liveTypes(body);
    return types.length === 1 && types[0] === type;
}

/** Does this body have `type` right now? */
export function hasLiveType(body: TypedBody, type: string): boolean {
    return (liveTypes(body) as readonly string[]).includes(type);
}

/**
 * Would `type` change nothing on this body? A Soak on a pure Water type, a
 * Forest's Curse on a Grass type, a Double Shock's price on a body with no
 * Electric left: the main series fails each. False for a state that is not
 * a type change. `statusRefused` asks it.
 */
export function typeStateChangesNothing(body: TypedBody, type: StatusType): boolean {
    const pure = PURE_TYPES[type];
    if (pure) return isPurely(body, pure);
    const added = ADDED_TYPES[type];
    if (added) return hasLiveType(body, added);
    if (type === 'discharged') return !hasLiveType(body, 'Electric');
    if (type === 'roosting') return !hasLiveType(body, 'Flying');
    return false;
}

/**
 * The laid type states a new `type` takes off its holder. A pure type
 * replaces every other one, an added type included. The two added types
 * replace each other, and sit on top of a pure one. (The main series' rule:
 * Soak clears an added type, and a body has one added type at a time.)
 */
export function typeStatesReplacedBy(type: StatusType): readonly StatusType[] {
    if (PURE_TYPES[type]) return LAID_TYPE_STATES.filter(state => state !== type);
    if (ADDED_TYPES[type]) return LAID_TYPE_STATES.filter(state => state !== type && ADDED_TYPES[state]);
    return [];
}

/**
 * Does `moveName` fail because its user lacks the type it pays with
 * (`MoveMechanics.typeCost`: Double Shock on a body with no Electric)? The
 * resolver fails the use, and no AI chooses one that would.
 */
export function lacksTypeCost(user: TypedBody, moveName: string): boolean {
    const cost = getMoveMechanics(moveName).typeCost;
    return cost !== null && !hasLiveType(user, cost.type);
}

/**
 * The damage context's live types: written only for a body whose types a
 * state or its bag item changed, so every other strike keeps the context it always had and
 * the calc types that body from its species. The enemy AI's knockout
 * estimate passes it too.
 */
export function retypedContext(
    attacker: TypedBody,
    target: TypedBody,
): Pick<Partial<PMDDamageContext>, 'attackerRetyped' | 'defenderRetyped'> {
    const changed = (body: TypedBody): TypeName[] | undefined => {
        const own = (body.stats?.types ?? []) as readonly TypeName[];
        const types = retyped(own, body.statuses ?? []) ?? (body.stats?.typeShift ? own : undefined);
        return types && [...types];
    };
    const attackerRetyped = changed(attacker);
    const defenderRetyped = changed(target);
    return {
        ...(attackerRetyped ? { attackerRetyped } : {}),
        ...(defenderRetyped ? { defenderRetyped } : {}),
    };
}
