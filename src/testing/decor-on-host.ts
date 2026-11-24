import { getFurnitureDef } from '../app/shared/config/furniture-registry';
import { EXTERIOR_ID, type PlacedItem, type RoomLayout } from '../app/shared/lib/home-layout/placement';

/**
 * An object-layer row standing on a host's top (#4859, decor on tables).
 * Its row says `object` and its placement says `surface`, which no load
 * produces today (loading and a visitor's read both force the row's layer),
 * so the specs that show a reader asks the placement, never the row, build
 * the case here.
 *
 * `clay_vase` is a small 1×1 object row, a plain card picture, with a model
 * slot of its own, allowed indoors and in the yard. Its host is `table`
 * (2×2) in a room and `plank_table` (2×1) in the yard, both real registry
 * rows, because `surfaceHostAt` reads the registry for a host.
 */
export const DECOR_ON_HOST = { decor: 'clay_vase', roomHost: 'table', yardHost: 'plank_table' } as const;

export interface DecorOnHost {
    readonly room: RoomLayout;
    readonly host: PlacedItem;
    /** The object-layer row, placed on the host's top (`layer: 'surface'`). */
    readonly decor: PlacedItem;
    /** The same row on the floor beside the host, at its own layer. */
    readonly floor: PlacedItem;
}

/** A room (or, with `yard`, the yard) holding the host, the decor on its top, and the decor's row again on the floor. */
export function decorOnHost(options: { readonly yard?: boolean; readonly decor?: string } = {}): DecorOnHost {
    const decorId = options.decor ?? DECOR_ON_HOST.decor;
    const row = getFurnitureDef(decorId);
    if (row?.layer !== 'object') throw new Error(`${decorId} is not an object-layer row`);
    const hostId = options.yard ? DECOR_ON_HOST.yardHost : DECOR_ON_HOST.roomHost;
    const host: PlacedItem = { instanceId: `${hostId}-host`, furnitureId: hostId, x: 1, y: 2, rot: 0, layer: 'object' };
    const decor: PlacedItem = { instanceId: `${decorId}-on-host`, furnitureId: decorId, x: 2, y: 2, rot: 0, layer: 'surface' };
    const floor: PlacedItem = { instanceId: `${decorId}-on-floor`, furnitureId: decorId, x: 4, y: 4, rot: 0, layer: 'object' };
    const room: RoomLayout = options.yard
        ? { id: EXTERIOR_ID, w: 6, h: 6, placed: [host, decor, floor] }
        : { id: 'room_1', w: 8, h: 8, placed: [host, decor, floor] };
    return { room, host, decor, floor };
}
