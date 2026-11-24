import { getFurnitureDef, type FurnitureDef } from '../../../shared/config/furniture-registry';
import { HOME_3D } from '../../../shared/config/home-3d.config';
import { headingToQuarterTurn } from '../../../shared/lib/grid/heading';
import { isOutdoorRoom } from '../../../shared/lib/home-draw/yard-ground';
import { footprintSize, poseHeading, surfaceHostAt, type PlacedItem, type RoomLayout } from '../../../shared/lib/home-layout/placement';
import { furniture3dFitRow, type Furniture3dAnchor, type Furniture3dFitRow } from '../config/furniture-3d-fit.config';
import {
    FURNITURE_3D_SURFACE_FALLBACK_Y,
    furniture3dIsTable,
    furniture3dIsTall,
    furniture3dPress,
    furniture3dTopWorld,
} from '../config/furniture-3d-heights.config';
import { FURNITURE_MODEL_BOUNDS } from '../config/furniture-model-bounds.generated';

/**
 * How a furniture model is fitted to its piece, with no three.js: the room
 * (`home3dStandModel`, `home3dSeat`) and the yard (`Camp3dProps`) both
 * stand their models by these, so a table and the candle on it come out
 * the same in either view. The heights themselves are
 * `furniture-3d-heights.config.ts`, and each model's exceptions (its front's
 * turn, its stretch, its anchor, a yard row at its own size)
 * `furniture-3d-fit.config.ts`.
 *
 * One rule, room and yard alike (owner 2026-11-24: "can nothing sit flush
 * next to each other?"): the model's box is centered on its footprint and
 * fills it, uniformly to the tighter side and then stretched a little along
 * the other, and indoors a footprint against a wall puts the model's box
 * against that wall.
 */
export const FURNITURE_3D_FIT = {
    /** A model may stand this much taller than its piece's 2D picture before it is scaled down to it. */
    heightAllowance: 1.15,
    /**
     * A model fills this share of its footprint: two neighbors read as
     * flush, and the hair left between them keeps their faces from z-fighting.
     */
    footprintFill: 0.99,
    /**
     * After the uniform fit, the axis that falls short of its footprint is
     * stretched to fill it, by up to this factor; 1 turns it off. A model's
     * row may cap it lower (`Furniture3dFitRow.stretch`).
     */
    maxStretch: 1.1,
    /** A surface piece's model fills this share of its one cell: it is an ornament on a table top, not a floor piece. */
    surfaceFill: 0.62,
    /** The share of a host model's box, about its middle, that is its flat top. */
    surfaceTopShare: 0.8,
    /**
     * How far a small seat flush against a table's edge is drawn in under
     * it, cells (`furniture3dTuck`): its model's spot moves this much
     * towards the table, and its cell stays where it was.
     */
    tuckCells: 0.35,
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
    /** The walls its footprint lies against, indoors (`furniture3dWalls`); absent when none. */
    readonly walls?: Furniture3dWalls;
}

/**
 * The walls a footprint's edges lie on: the back wall (its top edge on
 * row 1, the first floor row under the wall row) and the two sides (its
 * left edge on x = 0, its right edge on x = the room's width).
 */
export interface Furniture3dWalls {
    readonly back?: true;
    readonly left?: true;
    readonly right?: true;
}

/** How near an edge must be to a wall to lie on it, cells: a float anchor's rounding. */
const WALL_EPSILON = 1e-6;

/**
 * The walls `item`'s footprint (`w` × `h` cells, turned) lies against in
 * `room`, or undefined for none. The yard has no walls, so outdoors it is
 * always undefined.
 */
export function furniture3dWalls(room: Pick<RoomLayout, 'id' | 'w'>, item: Pick<PlacedItem, 'x' | 'y'>, footprint: { readonly w: number; readonly h: number }): Furniture3dWalls | undefined {
    if (isOutdoorRoom(room)) return undefined;
    const back = Math.abs(item.y - 1) < WALL_EPSILON;
    const left = Math.abs(item.x) < WALL_EPSILON;
    const right = Math.abs(item.x + footprint.w - room.w) < WALL_EPSILON;
    if (!back && !left && !right) return undefined;
    return { ...(back ? { back: true as const } : {}), ...(left ? { left: true as const } : {}), ...(right ? { right: true as const } : {}) };
}

/**
 * The spot plan of `item` in `room` (a room or the yard). A surface piece
 * stands small on its own cell of its host's top; any other on the middle
 * of its turned footprint, filling it, its top held by the height table
 * unless it is a flower bed (`flower`), which stands as its plants. Indoors
 * a floor piece also carries the walls its footprint lies against.
 */
export function furniture3dSpotPlan(room: RoomLayout, item: PlacedItem, def: FurnitureDef, flower: boolean): Furniture3dSpotPlan {
    if (def.layer === 'surface') {
        const host = surfaceHostAt(room, { x: item.x, y: item.y });
        const side = HOME_3D.cellWorld * (FURNITURE_3D_FIT.surfaceFill / FURNITURE_3D_FIT.footprintFill);
        return { col: item.x + 0.5, row: item.y + 0.5, w: side, d: side, ...(host ? { on: host.instanceId } : {}) };
    }
    const footprint = footprintSize(def, item);
    const topH = flower ? undefined : furniture3dTopWorld(def);
    const walls = flower ? undefined : furniture3dWalls(room, item, footprint);
    return {
        col: item.x + footprint.w / 2,
        row: item.y + footprint.h / 2,
        w: footprint.w * HOME_3D.cellWorld,
        d: footprint.h * HOME_3D.cellWorld,
        ...(topH !== undefined ? { topH } : {}),
        ...(walls ? { walls } : {}),
    };
}

/**
 * What a fit reads off a spot: its footprint, its picture's height, the top
 * it is held to and the heading it turns by (degrees; absent, a quarter-turn).
 */
export interface Furniture3dFitSpot {
    readonly w: number;
    readonly d: number;
    readonly maxH: number;
    readonly topH?: number;
    readonly heading?: number;
}

/** A fit: the uniform scale, the press on y, and the stretch on each footprint axis (world x and z). */
export interface Furniture3dFitResult {
    readonly scale: number;
    readonly press: number;
    readonly stretchX: number;
    readonly stretchZ: number;
}

/**
 * How a model `size` big (its box, turned) is fitted to `spot`: scaled
 * uniformly to fill the footprint and no taller than the picture allows,
 * then, a top held low (a table), pressed down first so it keeps its
 * footprint and shrunk for what is left over (`furniture3dPress`),
 * scaled by its row's `scale`, and shrunk whole to its row's `heightCells`
 * when it stands taller than that. Last, each footprint axis the model falls
 * short of is stretched to fill it, by no more than the row's `stretch` (or
 * `FURNITURE_3D_FIT.maxStretch`); only on a quarter-turn, where the
 * footprint's axes are the model's own. The model's x scales by
 * `scale * stretchX`, its z by `scale * stretchZ`, its y by `scale * press`.
 */
export function furniture3dFit(
    size: { readonly x: number; readonly y: number; readonly z: number },
    spot: Furniture3dFitSpot,
    row: Pick<Furniture3dFitRow, 'scale' | 'stretch' | 'heightCells'> = {},
): Furniture3dFitResult {
    const fill = FURNITURE_3D_FIT.footprintFill;
    let scale = Math.min((spot.w * fill) / size.x, (spot.d * fill) / size.z);
    if (size.y > 0 && spot.maxH > 0) scale = Math.min(scale, (spot.maxH * FURNITURE_3D_FIT.heightAllowance) / size.y);
    const { press, shrink } = furniture3dPress(size.y * scale, spot.topH);
    scale *= shrink * (row.scale ?? 1);
    // A row's own height cap (a fridge, a stool): scaled down whole to it, never pressed.
    const heightCap = row.heightCells !== undefined ? row.heightCells * HOME_3D.cellWorld : undefined;
    if (heightCap !== undefined && heightCap > 0 && size.y * scale * press > heightCap) scale *= heightCap / (size.y * scale * press);
    const quarter = spot.heading === undefined || spot.heading % 90 === 0;
    const cap = quarter ? Math.max(1, row.stretch ?? FURNITURE_3D_FIT.maxStretch) : 1;
    const stretch = (footprint: number, side: number): number => (side > 0 ? Math.min(cap, Math.max(1, (footprint * fill) / (side * scale))) : 1);
    return { scale, press, stretchX: stretch(spot.w, size.x), stretchZ: stretch(spot.d, size.z) };
}

/**
 * Where a fitted model's box stands off its footprint's middle, world units
 * (+x right, +z towards the open front): centered, or against each wall in
 * `walls` its `anchor` lets it reach. Against a wall the box keeps the same
 * hair off it that a model filling the footprint keeps off its neighbors
 * (`footprintFill`), so a model that already fills the footprint does not
 * move. A footprint against both sides stays centered between them.
 */
export function furniture3dAnchorShift(
    spot: { readonly w: number; readonly d: number; readonly walls?: Furniture3dWalls },
    box: { readonly w: number; readonly d: number },
    anchor: Furniture3dAnchor = 'wall',
): { readonly dx: number; readonly dz: number } {
    const walls = spot.walls;
    if (!walls || anchor === 'center') return { dx: 0, dz: 0 };
    const fill = FURNITURE_3D_FIT.footprintFill;
    const slackX = Math.max(0, (spot.w * fill - box.w) / 2);
    const slackZ = Math.max(0, (spot.d * fill - box.d) / 2);
    const sides = anchor === 'wall' && walls.left !== walls.right;
    return {
        dx: sides ? (walls.left ? -slackX : slackX) : 0,
        dz: walls.back ? -slackZ : 0,
    };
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

/**
 * How near two edges must be to count as flush, cells. Snap mode stands on
 * whole tiles and Free mode on the 1/16-tile quantum, both exact in binary,
 * so this only forgives a float anchor's rounding.
 */
const FLUSH_EPSILON = 1e-6;

/** A seat that tucks under a table, by a word of its id: never a sofa or a beanbag, whatever its row says. */
const UNTUCKED_SEAT_WORD = /(^|_)(sofa|beanbag)(_|$)/;

/**
 * Is this a seat that tucks under a table (`furniture3dTuck`): a small
 * standing seat you sit on, a chair or a stool, never a sofa or a beanbag.
 */
export function furniture3dTucks(def: Pick<FurnitureDef, 'id' | 'layer' | 'interact' | 'category' | 'size'>): boolean {
    return def.layer === 'object'
        && def.interact === 'sit'
        && def.category === 'seating'
        && def.size === 'small'
        && !UNTUCKED_SEAT_WORD.test(def.id);
}

/**
 * How tall `modelId` stands on `spot`, world units, by the one fit rule
 * (`furniture3dFit`) over its measured box (`FURNITURE_MODEL_BOUNDS`),
 * turned by its row's `yaw` and the spot's heading as `home3dStandModel`
 * turns it. With no measured box, the tallest the fit lets it stand:
 * its picture's height allowance, or its row's `heightCells` when lower.
 */
export function furniture3dStoodHeight(modelId: string, spot: Furniture3dFitSpot): number {
    const row = furniture3dFitRow(modelId);
    const bounds = FURNITURE_MODEL_BOUNDS[modelId];
    if (!bounds) {
        const picture = spot.maxH * FURNITURE_3D_FIT.heightAllowance;
        return row.heightCells !== undefined ? Math.min(picture, row.heightCells * HOME_3D.cellWorld) : picture;
    }
    const [x, y, z] = [0, 1, 2].map(i => bounds.max[i] - bounds.min[i]);
    // The row's yaw, then the heading: the box on the plan is the turned box's bounds.
    const turned = (w: number, d: number, radians: number): { x: number; z: number } => {
        const c = Math.abs(Math.cos(radians));
        const s = Math.abs(Math.sin(radians));
        return { x: c * w + s * d, z: s * w + c * d };
    };
    const yawed = turned(x, z, row.yaw ?? 0);
    const plan = turned(yawed.x, yawed.z, ((spot.heading ?? 0) * Math.PI) / 180);
    const size = { x: plan.x, y, z: plan.z };
    const fit = furniture3dFit(size, spot, row);
    return size.y * fit.scale * fit.press;
}

/** A seat's tuck (`furniture3dTuck`): its model spot's move on the grid, in cells, and the table it tucks under. */
export interface Furniture3dTuck {
    readonly col: number;
    readonly row: number;
    readonly under: string;
}

/** A footprint's box on the grid, cells: its top-left corner and its turned size. */
interface GridBox {
    readonly x: number;
    readonly y: number;
    readonly w: number;
    readonly h: number;
}

function gridBox(def: FurnitureDef, item: PlacedItem): GridBox {
    const size = footprintSize(def, item);
    return { x: item.x, y: item.y, w: size.w, h: size.h };
}

/**
 * A seat's front, by its nearest quarter-turn: the direction it faces on
 * the plan (+row towards the open front at 0; a quarter clockwise faces -col),
 * the gap from its front edge to `table`'s near edge (0 when flush), and how
 * far the two edges overlap sideways, over the seat's width along them.
 */
function frontFacing(seat: GridBox, table: GridBox, quarter: 0 | 1 | 2 | 3): { dCol: number; dRow: number; gap: number; overlap: number } {
    const along = (a0: number, a1: number, b0: number, b1: number): number => Math.min(a1, b1) - Math.max(a0, b0);
    const acrossX = along(seat.x, seat.x + seat.w, table.x, table.x + table.w) / seat.w;
    const acrossY = along(seat.y, seat.y + seat.h, table.y, table.y + table.h) / seat.h;
    switch (quarter) {
        case 0: return { dCol: 0, dRow: 1, gap: table.y - (seat.y + seat.h), overlap: acrossX };
        case 1: return { dCol: -1, dRow: 0, gap: seat.x - (table.x + table.w), overlap: acrossY };
        case 2: return { dCol: 0, dRow: -1, gap: seat.y - (table.y + table.h), overlap: acrossX };
        case 3: return { dCol: 1, dRow: 0, gap: table.x - (seat.x + seat.w), overlap: acrossY };
    }
}

/** What a tuck reads besides the room: the seat's model and picture height as the view stands it, and the furniture lookup. */
export interface Furniture3dTuckSeat {
    /** The seat's model (the yard's slot may differ from the room's). */
    readonly modelId: string;
    /** The seat's 2D picture's height, world units: the spot's `maxH`. */
    readonly maxH: number;
    readonly defs?: (furnitureId: string) => FurnitureDef | undefined;
}

/**
 * Where a small seat's model is drawn in under the table it is pulled up
 * to (part of #4859, "chairs tuck under tables"), or null when it is not.
 * A seat that tucks (`furniture3dTucks`), its front edge (by its nearest
 * quarter-turn) flush against the edge of a table-class piece in `room`
 * (`furniture3dIsTable`, never a tall one), the two overlapping sideways by
 * at least half the seat's width, moves its model's spot
 * `FURNITURE_3D_FIT.tuckCells` towards the table. Only while it stays under
 * the table's top: a seat that stands taller than that top
 * (`furniture3dStoodHeight` against `furniture3dTopWorld`) is not tucked
 * at all. Of two tables at its front, the one it overlaps most wins.
 *
 * Drawing only: the placement, its cell, walking and collision are the
 * seat's own, so no layout an older build reads changes. `item` need not
 * stand in `room` (the editor's piece in hand); a placement with its
 * instance id is never its own table. `seat` is its model and picture
 * height as the view asks for them (`home3dModelSpot`, `yardModelSlot`).
 */
export function furniture3dTuck(room: RoomLayout, item: PlacedItem, def: FurnitureDef, seat: Furniture3dTuckSeat): Furniture3dTuck | null {
    if (!furniture3dTucks(def)) return null;
    const defs = seat.defs ?? getFurnitureDef;
    const box = gridBox(def, item);
    const quarter = headingToQuarterTurn(poseHeading(item));
    let best: { readonly tuck: Furniture3dTuck; readonly overlap: number; readonly topH: number } | null = null;
    for (const other of room.placed) {
        if (other.instanceId === item.instanceId) continue;
        const table = defs(other.furnitureId);
        if (!table || !furniture3dIsTable(table) || furniture3dIsTall(table)) continue;
        const topH = furniture3dTopWorld(table);
        if (topH === undefined) continue;
        const front = frontFacing(box, gridBox(table, other), quarter);
        if (Math.abs(front.gap) > FLUSH_EPSILON || front.overlap < 0.5 - FLUSH_EPSILON) continue;
        if (best && best.overlap >= front.overlap) continue;
        const shift = FURNITURE_3D_FIT.tuckCells;
        best = { tuck: { col: front.dCol * shift + 0, row: front.dRow * shift + 0, under: other.instanceId }, overlap: front.overlap, topH };
    }
    if (!best) return null;
    // The seat's top under the table's: as tall as its model stands on its own footprint.
    const plan = furniture3dSpotPlan(room, item, def, false);
    const stood = furniture3dStoodHeight(seat.modelId, { w: plan.w, d: plan.d, maxH: seat.maxH, heading: poseHeading(item), ...(plan.topH !== undefined ? { topH: plan.topH } : {}) });
    return stood <= best.topH + FLUSH_EPSILON ? best.tuck : null;
}
