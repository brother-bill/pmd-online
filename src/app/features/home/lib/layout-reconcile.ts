import { getFurnitureDef } from '../../../shared/config/furniture-registry';
import type { FurnitureDef } from '../../../shared/config/furniture-registry';
import { EXTERIOR_ID, cellKey, footprintCells, isNewerLayoutRules, reservedDoorCells, validatePlacement } from '../../../shared/lib/home-layout/placement';
import type { PlacedItem, RoomLayout } from '../../../shared/lib/home-layout/placement';
import { headingPose } from '../../../shared/lib/home-snapshot/placement-pose';

export interface ReconciledRooms {
    rooms: RoomLayout[];
    /** Original placements, in save order; instance ids identify storage transfers. */
    evicted: PlacedItem[];
    /**
     * The evicted pieces that stood on the back room's door (`backRoomDoor`,
     * owner playtest 2026-11-21): a layout saved before the door existed can
     * have a painting on its wall cell or a chair on its step. Their ids, so
     * the notice can say why they went back to storage.
     */
    doorway: Set<string>;
}

/**
 * Rebuild a saved layout against today's registry (doc 58 §2.6), without terrain data.
 *
 * A row laid out under newer placement rules (`isNewerLayoutRules`, #4859)
 * is passed through untouched, in its place: never evicted, never turned,
 * and left out of the room the other rows are judged against (its cells and
 * its slot), because this build cannot know what those rules allow.
 */
export function reconcileRooms(rooms: RoomLayout[], tier: number): ReconciledRooms {
    const evicted: PlacedItem[] = [];
    const doorway = new Set<string>();
    let interiorCount = 0;
    let yardCount = 0;
    let changed = false;
    const reconciled = rooms.map(room => {
        // What the next row is judged against: today's rows only.
        const acceptedRoom: RoomLayout = { ...room, placed: [] };
        // What the room keeps, in save order: those plus every newer-rules row.
        const kept: PlacedItem[] = [];
        const exterior = room.id === EXTERIOR_ID;
        let roomChanged = false;
        for (const original of room.placed) {
            if (isNewerLayoutRules(original)) {
                kept.push(original);
                continue;
            }
            const def = getFurnitureDef(original.furnitureId);
            const candidate = def ? consistentTurn(def, original) : original;
            const result = validatePlacement({
                room: acceptedRoom,
                tier,
                placedInBucket: exterior ? yardCount : interiorCount,
            }, candidate);
            if (result.ok) {
                acceptedRoom.placed.push(candidate);
                kept.push(candidate);
                if (exterior) yardCount++;
                else interiorCount++;
                if (candidate !== original) roomChanged = true;
            } else {
                evicted.push(original);
                if (def && onDoorway(room, tier, def, candidate)) doorway.add(original.instanceId);
                roomChanged = true;
            }
        }
        if (roomChanged) changed = true;
        return roomChanged ? { ...room, placed: kept } : room;
    });
    return { rooms: changed ? reconciled : rooms, evicted, doorway };
}

/** Does this piece cover a cell of the room's back-room door? */
function onDoorway(room: RoomLayout, tier: number, def: FurnitureDef, item: PlacedItem): boolean {
    const reserved = reservedDoorCells(room, tier);
    return reserved.size > 0 && footprintCells(def, item).some(cell => reserved.has(cellKey(cell.x, cell.y)));
}

/**
 * A saved row's turn, made to agree with itself (doc 73 §5, H1).
 *
 * A heading is the pose, so `rot` is written from it (`headingPose`), and a
 * heading that is not a number at all is dropped, leaving `rot`. Without a
 * heading, a whole `rot` the piece has no art for falls back to the authored
 * front, as it always has. A `rot` that is not a whole number is left as it
 * is, so `validatePlacement` refuses it (`bad-rotation`) and the piece goes
 * back to storage: no quarter-turn is the honest reading of 1.5, and the
 * contract would refuse it on upload.
 */
function consistentTurn(def: FurnitureDef, original: PlacedItem): PlacedItem {
    if (original.heading !== undefined) {
        const turned = headingPose(def, original.heading);
        if (!turned) {
            const { heading: _dropped, ...rest } = original;
            return consistentTurn(def, rest);
        }
        return turned.rot === original.rot && turned.heading === original.heading
            ? original
            : { ...original, ...turned };
    }
    return Number.isInteger(original.rot) && original.rot >= def.rotations
        ? { ...original, rot: 0 }
        : original;
}
