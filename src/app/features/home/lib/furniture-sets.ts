import { FURNITURE_SETS, type FurnitureSetDef } from '../config/furniture-sets.config';
import { isConvertedFurniture } from '../../../shared/config/furniture-old.config';
import type { RoomEffects } from '../../../shared/config/room-effects.config';
import type { RoomLayout } from '../../../shared/lib/home-layout/placement';

/**
 * Which furniture sets a room has, and how far along each one is (design doc
 * 58 §4.2.1).
 *
 * PURE over a `RoomLayout`, like `room-effects.ts`: the owner passes the
 * editor's live room and a visitor passes the snapshot's, and both get the
 * same answer because a set is nothing but the furniture ids placed in the
 * room. Nothing here is stored.
 */

export interface FurnitureSetProgress {
    set: FurnitureSetDef;
    /** Distinct members placed in the room, in the set's own order. */
    placed: readonly string[];
    /** Members not placed yet, in the set's own order — the shopping list. */
    missing: readonly string[];
    /** At least `set.minPieces` distinct members are placed. */
    complete: boolean;
}

/** The sets there are: once the old furniture is converted, one needs enough pieces that were not. */
export function furnitureSetsOffered(): readonly FurnitureSetDef[] {
    return FURNITURE_SETS.filter(set => set.members.filter(id => !isConvertedFurniture(id)).length >= set.minPieces);
}

/**
 * Every set, in table order, with the room's progress on it. A set the room
 * has none of is still listed (0 placed), so a Sets panel can show the
 * whole catalogue. Two copies of one member count once.
 */
export function furnitureSetsIn(room: RoomLayout | undefined): FurnitureSetProgress[] {
    const ids = new Set(room?.placed.map(item => item.furnitureId) ?? []);
    return furnitureSetsOffered().map(set => {
        const placed = set.members.filter(id => ids.has(id));
        return {
            set,
            placed,
            missing: set.members.filter(id => !ids.has(id)),
            complete: placed.length >= set.minPieces,
        };
    });
}

/**
 * The effect bundles of the room's COMPLETED sets, in table order — the
 * order `room-effects.ts` reads them in when two sets name the same field.
 */
export function setEffects(room: RoomLayout | undefined): RoomEffects[] {
    return furnitureSetsIn(room)
        .filter(progress => progress.complete)
        .map(progress => progress.set.effects);
}

/**
 * Each member's place in the table, built once. A piece is in at most one
 * set (`furniture-sets.config.spec.ts` holds the table to that), so the
 * first set that names it is its only one.
 */
const SET_INDEX_OF_PIECE: ReadonlyMap<string, number> = new Map(
    FURNITURE_SETS.flatMap((set, index) => set.members.map(id => [id, index] as const)).reverse(),
);

/** The set a furniture piece belongs to, or undefined for a piece in none. */
export function furnitureSetOf(furnitureId: string): FurnitureSetDef | undefined {
    const index = SET_INDEX_OF_PIECE.get(furnitureId);
    return index === undefined ? undefined : FURNITURE_SETS[index];
}

/**
 * Orders two pieces by their sets: the table's order, a piece in no set
 * after every set. Pieces of one set (or two pieces in none) compare equal,
 * so the caller breaks the tie, by name, in the language it shows them in.
 * The Bag's Furniture tab and the Wares shelves both sort with it.
 */
export function compareBySet(aFurnitureId: string, bFurnitureId: string): number {
    return setRank(aFurnitureId) - setRank(bFurnitureId);
}

function setRank(furnitureId: string): number {
    return SET_INDEX_OF_PIECE.get(furnitureId) ?? FURNITURE_SETS.length;
}
