import { getFurnitureDef } from '../../config/furniture-registry';
import { EXTERIOR_ID, validatePlacement } from './placement';
import type { PlacedItem, RoomLayout } from './placement';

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
            const candidate = def && original.rot >= def.rotations
                ? { ...original, rot: 0 as const }
                : original;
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
