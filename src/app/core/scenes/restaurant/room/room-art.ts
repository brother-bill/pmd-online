import type { CellKind } from '../../../../shared/config/restaurant/blueprints';
import {
    CAFE_COUNTER_ITEM_RISE,
    CAFE_COUNTER_ITEMS,
    CAFE_PIECES,
    CAFE_PLANT,
    CAFE_RECORDS_PLAQUE,
    cafeCounterArt,
} from '../../../../shared/config/restaurant/cafe-furniture';
import type { CafeFrame } from '../../../../shared/config/restaurant/cafe-furniture';
import { isWallKind } from '../../../../shared/lib/kitchen/kitchen-grid';

/**
 * Spinda's Café room, as the owner-approved art draws it (doc 45 §4.2, the
 * concept in `docs/design/cafe-art/`): a list of atlas pieces and where each
 * stands. Nothing here is Phaser — `RestaurantScene.drawRoom` mounts the
 * list, and `room-art.spec.ts` holds the art bar to it (nothing overhangs
 * its cell sideways, nothing stands on the customers' path or in a doorway).
 *
 * ## The room, top to bottom
 *
 * - **The back wall is two cells tall.** The grid's row 0 is the wall's
 *   lower half (wainscot and chair rail); one more row is drawn ABOVE the
 *   grid, y = −1, for the plaster: bunting, two windows, two brass sconces
 *   and the menu board. Walking is unchanged — row −1 is art only.
 * - **Floors.** Cream kitchen tiles where the layout's kitchen is
 *   (`KITCHEN_FLOOR`), honey-oak boards everywhere else, each board cell a
 *   quadrant of the 32 px repeat so the grid never shows. A brass threshold
 *   runs wherever tile meets board.
 * - **The runner** on the customers' path (`,`), joined into one red carpet
 *   (`rug_<mask>`: which neighbours are runner too), running out through the
 *   door; the door cell has the mat and a brass-capped post each side.
 * - **Walls** seen from above, a dark wood top with its lit edge facing the
 *   room; a `partition` or a wall inside the room wears the same top.
 * - **Furniture**, feet on its cell's bottom edge: the counter run as one
 *   piece of joinery (a finished left end, middles, a finished right end)
 *   with each station's appliance standing on it; the stove, sink, pass,
 *   crates and bin as blocks of their own; round tables with red stools.
 *
 * The furniture y-sorts with every Pokémon (`feetY`), so a chef behind the
 * counter is cut at the waist and one in front stands over it.
 */

/** World px per cell — `ROOM_CELL_PX`, restated so this file needs nothing but the grid. */
const PX = 16;

/** Which part of the room a piece is in, back to front; `prop` y-sorts with the Pokémon. */
export type RoomBand = 'floor' | 'threshold' | 'rug' | 'wall' | 'decor' | 'prop';

export interface RoomPiece {
    frame: string;
    /** The anchor, world px. */
    x: number;
    y: number;
    /** Phaser origin: (0.5, 1) is feet-on-the-cell-bottom, (0, 0) a tile's top-left. */
    originX: number;
    originY: number;
    band: RoomBand;
    /** A prop's feet, for the y-sort. */
    feetY?: number;
    /** The cell it belongs to (-1 for the wall above the grid). */
    cell: number;
    /** Size in world px, for the spec's checks (the frame's own size). */
    w: number;
    h: number;
}

/** A flat rule the room draws in its own colour: the threshold's brass and ink lines. */
export interface RoomRule {
    x: number;
    y: number;
    w: number;
    h: number;
    colour: number;
}

/** The style guide's two threshold colours: the ink line on the tile, the brass on the boards. */
export const THRESHOLD = { ink: 0x282018, brass: 0xe8b030 } as const;

/**
 * Where each launch layout's KITCHEN floor is (inclusive cell rect). The
 * blueprints are what the machine walks; tile or board is presentation, as
 * the lobby's anchors are (`LOBBY_ANCHORS`), so it lives here. The concept's
 * rule — the rows down to the last full counter run — is what each is:
 * the Diner's and the Split's kitchen down to the counter (or partition) the
 * dining room starts under, the Open Kitchen's down to its short pass, and
 * the Terrace's whole middle, the dining tables round its edge.
 */
export const KITCHEN_FLOOR: Readonly<Record<string, { x0: number; y0: number; x1: number; y1: number }>> = {
    diner: { x0: 1, y0: 1, x1: 22, y1: 5 },
    open: { x0: 1, y0: 1, x1: 22, y1: 4 },
    split: { x0: 1, y0: 1, x1: 22, y1: 5 },
    terrace: { x0: 3, y0: 1, x1: 20, y1: 11 },
};

/**
 * A potted plant per layout, on a cell nobody needs (§ the concept's "in a
 * dining corner, not on a walk cell"): never the path, a walk-up, the
 * arrival, a chef's spawn or the queue, and never where it would overlap a
 * seat, a table, the runner or the doorway — not with its leaves, which rise
 * 7 px into the cell above, and not under a customer, who rises into the
 * cell above theirs (`decor-clearance.ts`, held by `room-art.spec.ts` for
 * every layout). The lobby walker meets it as it meets a table
 * (`restaurantLayout`).
 *
 * The Diner's and the Split's corner plant (1, 6) sat with its leaves over
 * the counter or partition above and beside the first stool, so it moved to
 * the dining room's free end, left of the chef's table. The Terrace has no
 * free cell: its edge is tables, its middle the working kitchen, and its
 * pillars are walls between table stacks.
 */
export const ROOM_PLANTS: Readonly<Record<string, readonly (readonly [number, number])[]>> = {
    diner: [[14, 10]],
    open: [[1, 5]],
    split: [[14, 10]],
    terrace: [],
};

/** Runner join bits — `scripts/assets/cafe-art.ts`'s, the frame is `rug_<mask>`. */
const RUG_N = 1;
const RUG_E = 2;
const RUG_S = 4;
const RUG_W = 8;

export interface RoomShape {
    id: string;
    w: number;
    h: number;
    kinds: readonly CellKind[];
    door: number;
    doorSide: 'up' | 'down' | 'left' | 'right';
}

export function isKitchenFloor(shape: Pick<RoomShape, 'id' | 'w'>, c: number): boolean {
    const rect = KITCHEN_FLOOR[shape.id];
    if (!rect) return false;
    const x = c % shape.w;
    const y = Math.floor(c / shape.w);
    return x >= rect.x0 && x <= rect.x1 && y >= rect.y0 && y <= rect.y1;
}

/** One of the 32 px plank repeat's four quadrants, by cell parity. */
function woodFrame(x: number, y: number): string {
    return `floor_wood_${(x % 2) + 2 * (y % 2)}`;
}

/** Feet on the cell's bottom edge, centred. */
function standing(art: CafeFrame, c: number, w: number, rise = 0): RoomPiece {
    const x = (c % w) * PX + PX / 2;
    const feetY = (Math.floor(c / w) + 1) * PX;
    return { frame: art.frame, x, y: feetY - rise, originX: 0.5, originY: 1, band: 'prop', feetY, cell: c, w: art.w, h: art.h };
}

function tile(frame: string, c: number, w: number, band: RoomBand, x = (c % w) * PX, y = Math.floor(c / w) * PX): RoomPiece {
    return { frame, x, y, originX: 0, originY: 0, band, cell: c, w: PX, h: PX };
}

/**
 * The room's pieces. `kinds` is the grid the room is drawn in: the layout's
 * own, or in a service the machine's resolved one (a slot that became a stove).
 */
export function roomArt(shape: RoomShape, kinds: readonly CellKind[] = shape.kinds): RoomPiece[] {
    const { w, h } = shape;
    const pieces: RoomPiece[] = [];
    const at = (x: number, y: number): CellKind | undefined =>
        x < 0 || y < 0 || x >= w || y >= h ? undefined : kinds[y * w + x];
    const runner = (x: number, y: number) => {
        const kind = at(x, y);
        return kind === 'path' || kind === 'door';
    };

    kinds.forEach((kind, c) => {
        const x = c % w;
        const y = Math.floor(c / w);
        const ring = x === 0 || y === 0 || x === w - 1 || y === h - 1;

        if (kind === 'wall' && ring) {
            if (y === 0 && x > 0 && x < w - 1) {
                // The back wall: plaster, rail and wainscot, two cells from y = −1.
                pieces.push({ ...tile('wall_back', c, w, 'wall', x * PX, -PX), h: PX * 2 });
            } else if (y === h - 1 && x > 0 && x < w - 1) {
                pieces.push(tile('wall_bottom', c, w, 'wall'));
            } else if (y === h - 1) {
                pieces.push(tile('wall_corner', c, w, 'wall'));
            } else {
                // A side wall, its lit edge to the room, up through the plaster row too.
                const side = x === 0 ? 'wall_left' : 'wall_right';
                pieces.push(tile(side, c, w, 'wall'));
                if (y === 0) pieces.push(tile(side, -1, w, 'wall', x * PX, -PX));
            }
            return;
        }
        if (isWallKind(kind)) {
            // A partition, or a wall standing inside the room (the Terrace's
            // pillars between its tables): the walls' dark top. A pillar no
            // longer carries a plant: the plant's leaves rose over the stool
            // above it and the customer on the stool below rose into them
            // (#1341's review), so the plants stand on free cells instead.
            const across = isWallKind(at(x - 1, y) ?? 'floor') || isWallKind(at(x + 1, y) ?? 'floor');
            pieces.push(tile(across ? 'wall_bottom' : 'wall_corner', c, w, 'wall'));
            return;
        }

        // Every other cell stands on floor.
        pieces.push(tile(isKitchenFloor(shape, c) ? 'floor_kitchen' : woodFrame(x, y), c, w, 'floor'));

        if (kind === 'path') {
            const mask =
                (runner(x, y - 1) ? RUG_N : 0) |
                (runner(x + 1, y) ? RUG_E : 0) |
                (runner(x, y + 1) ? RUG_S : 0) |
                (runner(x - 1, y) ? RUG_W : 0);
            pieces.push(tile(`rug_${mask}`, c, w, 'rug'));
            return;
        }
        if (kind === 'door') {
            pieces.push({ ...tile(CAFE_PIECES.door!.frame, c, w, 'rug') });
            return;
        }

        const counter = cafeCounterArt(kinds, c, w);
        if (counter) {
            pieces.push(standing(counter, c, w));
            const item = CAFE_COUNTER_ITEMS[kind];
            if (item) pieces.push(standing(item, c, w, CAFE_COUNTER_ITEM_RISE));
            return;
        }
        const piece = CAFE_PIECES[kind];
        if (piece) pieces.push(standing(piece, c, w));
    });

    pieces.push(...doorPosts(shape));
    pieces.push(...backWallDecor(w));
    for (const [px, py] of ROOM_PLANTS[shape.id] ?? []) pieces.push(standing(CAFE_PLANT, py * w + px, w));
    return pieces;
}

/** A brass-capped post each side of the doorway, in the wall cells either side of it. */
function doorPosts(shape: RoomShape): RoomPiece[] {
    const { w, door, doorSide } = shape;
    const x = (door % w) * PX;
    const y = Math.floor(door / w) * PX;
    if (doorSide === 'left' || doorSide === 'right') {
        // Across the wall: one at the foot of the cell above, one at the head of the cell below.
        return [
            { frame: 'door_post', x, y: y - 6, originX: 0, originY: 0, band: 'decor', cell: door - w, w: 16, h: 6 },
            { frame: 'door_post', x, y: y + PX, originX: 0, originY: 0, band: 'decor', cell: door + w, w: 16, h: 6 },
        ];
    }
    return [
        { frame: 'door_post_v', x: x - 6, y, originX: 0, originY: 0, band: 'decor', cell: door - 1, w: 6, h: 16 },
        { frame: 'door_post_v', x: x + PX, y, originX: 0, originY: 0, band: 'decor', cell: door + 1, w: 6, h: 16 },
    ];
}

/**
 * The plaster row above the grid (the concept's mockup): bunting along the
 * beam, a window a little in from each end, a brass sconce inside each
 * window and the menu board in the middle. Placed by fractions of the width,
 * so a narrower room keeps the same rhythm.
 */
export function backWallDecor(w: number): RoomPiece[] {
    const top = -PX;
    const centre = (cells: number) => Math.round(cells * PX);
    const pieces: RoomPiece[] = [
        { frame: 'wall_bunting', x: PX, y: top + 3, originX: 0, originY: 0, band: 'decor', cell: -1, w: 352, h: 8 },
    ];
    for (const cells of [3.5, w - 3.5]) {
        pieces.push({ frame: 'wall_window', x: centre(cells), y: top + 4, originX: 0.5, originY: 0, band: 'decor', cell: -1, w: 14, h: 13 });
    }
    for (const cells of [6, w - 6]) {
        pieces.push({ frame: 'sconce', x: centre(cells), y: top + 6, originX: 0.5, originY: 0, band: 'decor', cell: -1, w: 5, h: 7 });
    }
    pieces.push({ frame: 'wall_menu', x: centre(w / 2), y: top + 3, originX: 0.5, originY: 0, band: 'decor', cell: -1, w: 12, h: 12 });
    return pieces;
}

/**
 * The threshold: an ink line on the tile and a brass line on the boards,
 * along every edge where an open kitchen cell meets an open dining one (a
 * wall or a piece of furniture on either side hides the edge).
 */
export function thresholdRules(shape: RoomShape, kinds: readonly CellKind[] = shape.kinds): RoomRule[] {
    const { w, h } = shape;
    const rules: RoomRule[] = [];
    // Open floor only: under a counter the line would read as a skirting board.
    const open = new Set<CellKind>(['floor', 'path', 'door', 'seat']);
    const floor = (x: number, y: number) => x >= 0 && y >= 0 && x < w && y < h && open.has(kinds[y * w + x]);
    for (let y = 0; y < h; y++) {
        for (let x = 0; x < w; x++) {
            const c = y * w + x;
            if (!floor(x, y) || !isKitchenFloor(shape, c)) continue;
            // Board below the tile: the lines run along the tile's foot.
            if (floor(x, y + 1) && !isKitchenFloor(shape, c + w)) {
                rules.push({ x: x * PX, y: (y + 1) * PX - 1, w: PX, h: 1, colour: THRESHOLD.ink });
                rules.push({ x: x * PX, y: (y + 1) * PX, w: PX, h: 1, colour: THRESHOLD.brass });
            }
            if (floor(x, y - 1) && !isKitchenFloor(shape, c - w)) {
                rules.push({ x: x * PX, y: y * PX, w: PX, h: 1, colour: THRESHOLD.ink });
                rules.push({ x: x * PX, y: y * PX - 1, w: PX, h: 1, colour: THRESHOLD.brass });
            }
            if (floor(x - 1, y) && !isKitchenFloor(shape, c - 1)) {
                rules.push({ x: x * PX, y: y * PX, w: 1, h: PX, colour: THRESHOLD.ink });
                rules.push({ x: x * PX - 1, y: y * PX, w: 1, h: PX, colour: THRESHOLD.brass });
            }
            if (floor(x + 1, y) && !isKitchenFloor(shape, c + 1)) {
                rules.push({ x: (x + 1) * PX - 1, y: y * PX, w: 1, h: PX, colour: THRESHOLD.ink });
                rules.push({ x: (x + 1) * PX, y: y * PX, w: 1, h: PX, colour: THRESHOLD.brass });
            }
        }
    }
    return rules;
}

/** The plant cells of a layout, as grid indices (the lobby walks round them). */
export function plantCells(shape: Pick<RoomShape, 'id' | 'w'>): number[] {
    return (ROOM_PLANTS[shape.id] ?? []).map(([x, y]) => y * shape.w + x);
}

/** The records board's plaque on its wall cell, centred. */
export function recordsPlaque(w: number, wallCell: number): RoomPiece {
    const x = (wallCell % w) * PX + PX / 2;
    const y = Math.floor(wallCell / w) * PX + PX / 2;
    return {
        frame: CAFE_RECORDS_PLAQUE.frame,
        x,
        y,
        originX: 0.5,
        originY: 0.5,
        band: 'decor',
        cell: wallCell,
        w: CAFE_RECORDS_PLAQUE.w,
        h: CAFE_RECORDS_PLAQUE.h,
    };
}
