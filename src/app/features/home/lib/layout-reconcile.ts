import { getFurnitureDef } from '../../../shared/config/furniture-registry';
import type { FurnitureDef } from '../../../shared/config/furniture-registry';
import { EXTERIOR_ID, validatePlacement } from '../../../shared/lib/home-layout/placement';
import type { PlacedItem, RoomLayout } from '../../../shared/lib/home-layout/placement';
import { headingPose } from '../../../shared/lib/home-snapshot/placement-pose';

export interface ReconciledRooms {
    rooms: RoomLayout[];
    /** Original placements, in save order; instance ids identify storage transfers. */
    evicted: PlacedItem[];
}

/** Rebuild a saved layout against today's registry (doc 58 §2.6), without terrain data. */
export function reconcileRooms(rooms: RoomLayout[], tier: number): ReconciledRooms {
    const evicted: PlacedItem[] = [];
    let interiorCount = 0;
    let yardCount = 0;
    let changed = false;
    const reconciled = rooms.map(room => {
        const acceptedRoom: RoomLayout = { ...room, placed: [] };
        const exterior = room.id === EXTERIOR_ID;
        let roomChanged = false;
        for (const original of room.placed) {
            const def = getFurnitureDef(original.furnitureId);
            const candidate = def ? consistentTurn(def, original) : original;
            const result = validatePlacement({
                room: acceptedRoom,
                tier,
                placedInBucket: exterior ? yardCount : interiorCount,
            }, candidate);
            if (result.ok) {
                acceptedRoom.placed.push(candidate);
                if (exterior) yardCount++;
                else interiorCount++;
                if (candidate !== original) roomChanged = true;
            } else {
                evicted.push(original);
                roomChanged = true;
            }
        }
        if (roomChanged) changed = true;
        return roomChanged ? acceptedRoom : room;
    });
    return { rooms: changed ? reconciled : rooms, evicted };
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
