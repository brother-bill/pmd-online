/**
 * AI Brooch (doc 88 §8 EX-6g, `typeShiftResist`): when a move hits its holder,
 * the holder becomes the one type that resists that move, until another move
 * changes it again, the item leaves the bag or the floor ends.
 *
 * It is Explorers of Sky's Conversion 2 as a permanent state (pret/pmd-sky at
 * 0952645: `EXCLUSIVE_EFF_CONVERSION_2_WHEN_HIT`, `Conversion2IsActive` in
 * `src/inflict_status.c`, `TryActivateConversion2` in
 * `asm/overlay_29_022F9744.s`), with its rules:
 *
 *  - the hit lands on the types the holder had, and the change comes after it,
 *    so a multi-hit move meets the new type from its second strike on;
 *  - the answer is a table and no roll (`CONVERSION2_TYPE_TABLE`), so nothing
 *    here draws;
 *  - the new type is the holder's only one: it loses its own same-type bonus
 *    and gains the new type's;
 *  - the regular attack has no type and changes nothing;
 *  - the item leaving gives the holder its own types back.
 *
 * The change is WRITTEN into `EntityStats.types`, which `liveTypes`
 * (`live-types.ts`, doc 98) reads, so all that asks a body's types follows it
 * (the AI, a status a type refuses, the weather's chip, and the damage calc
 * through `retypedContext`). Beside a type a move laid (Soak and its five
 * siblings), the latest change wins: a Soak after the hit makes the holder
 * Water until it ends, and a hit after the Soak takes the Soak off.
 */
import { BALANCE } from '../../../../shared/config/balance.config';
import type { EosType, ExclusiveType } from '../../../../shared/config/exclusive-items/exclusive-effects';
import { pokemonType } from '../../../../shared/config/type-labels.config';
import { logLine, type AddMessage } from '../../../../shared/lib/log-line/log-line';
import type { StatusType } from '../../../../shared/types/status';
import type { DungeonEntity, EntityStats } from '../turn-system/entity-types';
import { isPurely, typeStatesOn } from '../turn-system/live-types';
import { who } from '../turn-system/log-ref';
import { exclusiveItemOfKind } from './exclusive-mechanics';

/** Explorers of Sky's `CONVERSION2_TYPE_TABLE` (`asm/main_rodata_020A190C.s`): a move's type, and the type it turns its target into. */
export const CONVERSION_2_TYPES: Readonly<Record<EosType, EosType>> = {
    Normal: 'Ghost',
    Fire: 'Water',
    Water: 'Grass',
    Grass: 'Bug',
    Electric: 'Ground',
    Ice: 'Fire',
    Fighting: 'Ghost',
    Poison: 'Steel',
    Ground: 'Flying',
    Flying: 'Rock',
    Psychic: 'Dark',
    Bug: 'Poison',
    Rock: 'Fighting',
    Ghost: 'Normal',
    Dragon: 'Steel',
    Dark: 'Dark',
    Steel: 'Electric',
};

/**
 * A type's name as a log param. Its own keys beside the log's others, since a
 * strike's log crosses the party's wire and only the log's namespaces pass
 * `parseLogLine`. `exclusive-type-shift.spec.ts` holds the words to
 * `TYPE_LABEL_KEYS`'.
 */
export const LOG_TYPE_KEYS: Readonly<Record<ExclusiveType, string>> = {
    Normal: 'dungeon.log.type.normal',
    Fire: 'dungeon.log.type.fire',
    Water: 'dungeon.log.type.water',
    Electric: 'dungeon.log.type.electric',
    Grass: 'dungeon.log.type.grass',
    Ice: 'dungeon.log.type.ice',
    Fighting: 'dungeon.log.type.fighting',
    Poison: 'dungeon.log.type.poison',
    Ground: 'dungeon.log.type.ground',
    Flying: 'dungeon.log.type.flying',
    Psychic: 'dungeon.log.type.psychic',
    Bug: 'dungeon.log.type.bug',
    Rock: 'dungeon.log.type.rock',
    Ghost: 'dungeon.log.type.ghost',
    Dragon: 'dungeon.log.type.dragon',
    Dark: 'dungeon.log.type.dark',
    Steel: 'dungeon.log.type.steel',
    Fairy: 'dungeon.log.type.fairy',
};

/** The type that resists a move of `moveType`, or undefined for a hit with no type. */
export function resistingType(moveType: string | undefined): ExclusiveType | undefined {
    const type = pokemonType(moveType);
    if (!type) return undefined;
    return type === 'Fairy' ? BALANCE.exclusiveItems.fairyResistType : CONVERSION_2_TYPES[type];
}

/**
 * Make `to` the body's only type, or give its own types back with undefined.
 * Returns whether its types changed. `types` is replaced, never edited: a
 * fresh body shares its array with the species table.
 */
export function shiftBodyType(stats: Pick<EntityStats, 'types' | 'typeShift'>, to: ExclusiveType | undefined): boolean {
    const own = stats.typeShift?.own ?? stats.types;
    if (!to) {
        if (!stats.typeShift) return false;
        stats.types = [...own];
        delete stats.typeShift;
        return true;
    }
    if (stats.types.length === 1 && stats.types[0] === to) return false;
    stats.types = [to];
    stats.typeShift = { to, own: [...own] };
    return true;
}

/** The change is over once the bag no longer gives the item: the holder's own types back. */
export function endTypeShiftWithoutItem(stats: EntityStats): boolean {
    if (!stats.typeShift || exclusiveItemOfKind(stats, 'typeShiftResist')) return false;
    return shiftBodyType(stats, undefined);
}

/**
 * How a type state (Soak, doc 98) comes off the holder as a newer type takes
 * its place. Without its own line, which says the old types are back.
 */
export type LiftTypeState = (holder: DungeonEntity, state: StatusType) => void;

/**
 * The holder's answer to a move of `moveType` that hit it and left it
 * standing: the type it took, for the hit to carry to its other copies, or
 * undefined when nothing changed.
 */
export function answerWithTypeShift(
    holder: DungeonEntity,
    moveType: string | undefined,
    lift: LiftTypeState,
    addMessage?: AddMessage,
): ExclusiveType | undefined {
    const item = exclusiveItemOfKind(holder.stats, 'typeShiftResist');
    const to = item ? resistingType(moveType) : undefined;
    return to && takeTypeShift(holder, to, lift, addMessage) ? to : undefined;
}

/**
 * `holder` takes the type `to` a hit gave it, with the line that names its
 * item, and loses every type state on it: the hit is the newer change. Nobody
 * without the item does, and a holder that is purely `to` already, by a Soak
 * too, is left as it is.
 */
export function takeTypeShift(holder: DungeonEntity, to: ExclusiveType, lift: LiftTypeState, addMessage?: AddMessage): boolean {
    const item = exclusiveItemOfKind(holder.stats, 'typeShiftResist');
    if (!item || isPurely(holder, to)) return false;
    for (const state of typeStatesOn(holder)) lift(holder, state);
    shiftBodyType(holder.stats, to);
    addMessage?.('dungeon.log.item.exclusive-type-shift', { name: who(holder), item, type: logLine(LOG_TYPE_KEYS[to]) });
    return true;
}
