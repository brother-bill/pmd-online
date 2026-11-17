import { FURNITURE_SETS, type FurnitureSetDef } from '../config/furniture-sets.config';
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

/**
 * Every set, in table order, with the room's progress on it. A set the room
 * has none of is still listed (0 placed), so a Sets panel can show the
 * whole catalogue. Two copies of one member count once.
 */
export function furnitureSetsIn(room: RoomLayout | undefined): FurnitureSetProgress[] {
    const ids = new Set(room?.placed.map(item => item.furnitureId) ?? []);
    return FURNITURE_SETS.map(set => {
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
