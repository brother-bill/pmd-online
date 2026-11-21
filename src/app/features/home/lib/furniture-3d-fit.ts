import type { FurnitureDef } from '../../../shared/config/furniture-registry';
import { HOME_3D } from '../../../shared/config/home-3d.config';
import { footprintSize, surfaceHostAt, type PlacedItem, type RoomLayout } from '../../../shared/lib/home-layout/placement';
import { FURNITURE_3D_SURFACE_FALLBACK_Y, furniture3dPress, furniture3dTopWorld } from '../config/furniture-3d-heights.config';

/**
 * How a furniture model is fitted to its piece, with no three.js: the room
 * (`home3dStandModel`, `home3dSeat`) and the yard (`Camp3dProps`) both
 * stand their models by these, so a table and the candle on it come out
 * the same in either view. The heights themselves are
 * `furniture-3d-heights.config.ts`.
 */
export const FURNITURE_3D_FIT = {
    /** A model may stand this much taller than its piece's 2D picture before it is scaled down to it. */
    heightAllowance: 1.15,
    /** A model fills this share of its footprint, so neighbors never touch. */
    footprintFill: 0.92,
    /** A surface piece's model fills this share of its one cell: it is an ornament on a table top, not a floor piece. */
    surfaceFill: 0.62,
    /** The share of a host model's box, about its middle, that is its flat top. */
    surfaceTopShare: 0.8,
} as const;

/**
 * A piece's model spot on its grid, before a view puts it in its world:
 * its middle as a grid point (`col`, `row`, fractional cells), its
 * footprint in world units, the height its top is held to (`topH`) and,
 * for a surface piece, the instance it stands on (`on`).
 */
export interface Furniture3dSpotPlan {
    readonly col: number;
    readonly row: number;
    readonly w: number;
    readonly d: number;
    readonly topH?: number;
    readonly on?: string;
}

/**
 * The spot plan of `item` in `room` (a room or the yard). A surface piece
 * stands small on its own cell of its host's top; any other on the middle
 * of its turned footprint, filling it, its top held by the height table
 * unless it is a flower bed (`flower`), which stands as its plants.
 */
export function furniture3dSpotPlan(room: RoomLayout, item: PlacedItem, def: FurnitureDef, flower: boolean): Furniture3dSpotPlan {
    if (def.layer === 'surface') {
        const host = surfaceHostAt(room, { x: item.x, y: item.y });
        const side = HOME_3D.cellWorld * (FURNITURE_3D_FIT.surfaceFill / FURNITURE_3D_FIT.footprintFill);
        return { col: item.x + 0.5, row: item.y + 0.5, w: side, d: side, ...(host ? { on: host.instanceId } : {}) };
    }
    const footprint = footprintSize(def, item);
    const topH = flower ? undefined : furniture3dTopWorld(def);
    return {
        col: item.x + footprint.w / 2,
        row: item.y + footprint.h / 2,
        w: footprint.w * HOME_3D.cellWorld,
        d: footprint.h * HOME_3D.cellWorld,
        ...(topH !== undefined ? { topH } : {}),
    };
}

/** What a fit reads off a spot: its footprint, its picture's height and the top it is held to. */
export interface Furniture3dFitSpot {
    readonly w: number;
    readonly d: number;
    readonly maxH: number;
    readonly topH?: number;
}

/**
 * How a model `size` big (its box, turned) is fitted to `spot`: scaled
 * uniformly to fill the footprint and no taller than the picture allows,
 * then, a top held low (a table), pressed down first so it keeps its
 * footprint and shrunk for what is left over (`furniture3dPress`). The
 * model's x and z scale by `scale`, its y by `scale * press`.
 */
export function furniture3dFit(size: { readonly x: number; readonly y: number; readonly z: number }, spot: Furniture3dFitSpot): { readonly scale: number; readonly press: number } {
    let scale = Math.min((spot.w * FURNITURE_3D_FIT.footprintFill) / size.x, (spot.d * FURNITURE_3D_FIT.footprintFill) / size.z);
    if (size.y > 0 && spot.maxH > 0) scale = Math.min(scale, (spot.maxH * FURNITURE_3D_FIT.heightAllowance) / size.y);
    const { press, shrink } = furniture3dPress(size.y * scale, spot.topH);
    return { scale: scale * shrink, press };
}

/** A host model's box, world units (a three `Box3`'s `min` and `max` will do). */
export interface Furniture3dBox {
    readonly min: { readonly x: number; readonly y: number; readonly z: number };
    readonly max: { readonly x: number; readonly y: number; readonly z: number };
}

/**
 * Where a surface piece's model stands: on the top of its host's model
 * (`host`, its box as it stands) and pulled in over it, since a model rarely
 * covers its whole footprint (a stump table's round top) and a piece on an
 * outer cell would hang in the air beside it. With no host model it stands
 * on its own cell at a table-high point over `floorY` (the room's floor is
 * 0; the yard passes the ground's height under the piece).
 */
export function furniture3dSeat(
    spot: { readonly x: number; readonly z: number; readonly w: number; readonly d: number },
    host: Furniture3dBox | null,
    floorY = 0,
): { x: number; y: number; z: number } {
    if (!host) return { x: spot.x, y: floorY + FURNITURE_3D_SURFACE_FALLBACK_Y, z: spot.z };
    const share = FURNITURE_3D_FIT.surfaceTopShare;
    const within = (at: number, min: number, max: number, half: number): number => {
        // The flat of a top is the middle of the model's box: its rim, roots and feet reach further out.
        const reach = Math.max(0, ((max - min) * share) / 2 - Math.min(half, (max - min) / 2) * (1 - share));
        const middle = (min + max) / 2;
        return Math.min(middle + reach, Math.max(middle - reach, at));
    };
    const half = (Math.min(spot.w, spot.d) * FURNITURE_3D_FIT.footprintFill) / 2;
    return { x: within(spot.x, host.min.x, host.max.x, half), y: host.max.y, z: within(spot.z, host.min.z, host.max.z, half) };
}
