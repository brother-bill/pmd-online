import { HOME_3D } from '../../shared/config/home-3d.config';
import { getFurnitureDef, rotatedFootprint, type FurnitureDef } from '../../shared/config/furniture-registry';
import {
    CELL_PX,
    WALL_FACE_PX,
    castsShadow,
    propDrawBox,
    shadowBox,
} from '../../shared/lib/home/furniture-draw';
import { roomDoor, surfaceHostAt, type Cell, type PlacedItem, type RoomLayout } from '../../shared/lib/home/placement';
import { gridToWorld, worldToGrid, type WorldGrid } from '../../shared/lib/three/grid-world';
import {
    isOutdoorRoom,
    yardMarginBands,
    yardPaneRect,
    type YardGroundCut,
    type YardRect,
} from '../../shared/lib/home/yard-ground';

/**
 * The home's room in world units (ticket #1583, step 2) — THREE-FREE, so a
 * spec can pin where every piece stands without a renderer.
 *
 * The 2D room is the source of truth and nothing here is a second opinion
 * about it: every piece goes through `propDrawBox`, the same feet-anchored
 * box the 2D scene draws, and the only step taken is pixels → world. Room
 * row 0 is the back wall (`isWallCell`), so the wall's FACE stands on the
 * line between rows 0 and 1, where the 2D wall face ends, and the floor is
 * rows 1 and down. The front is open: the camera stands there.
 *
 * Four kinds of piece, by layer:
 *  - `object`: a CARD, standing on its footprint's bottom-centre — the 2D
 *    sprite's origin — with the art's size and its `feet` drop;
 *  - `surface`: a card too, standing on its host's top, just in front of
 *    the host's card;
 *  - `floor` and `rug`: decals flat on the floor, the art's bottom edge on
 *    the footprint's front edge, as the 2D picture's is;
 *  - `wall`: a decal on the wall face, at the height the 2D room hangs it.
 *
 * THE YARD IS NOT A ROOM (owner playtest 2026-10-07). It has no wall row, so
 * its ground is every row, 0 included, and it has no face (`outdoors`,
 * `faceHeight` 0): a pick or a cursor on row 0 is on the ground. What it
 * stands on is `home3dYardShell`'s — the camp's own ground, not a floor.
 */

/** World units per 2D world pixel. */
export const HOME_3D_WORLD_PER_PX = HOME_3D.cellWorld / CELL_PX;

export interface Home3dPieceBase {
    readonly instanceId: string;
    readonly furnitureId: string;
    /** `objects/` key of the picture; null for a placeholder (drawn in `tint`). */
    readonly sheet: string | null;
    /** An animated strip: the picture is its first frame. */
    readonly animated: boolean;
    readonly flipX: boolean;
    readonly tint: number;
    /** Art size, world units. */
    readonly w: number;
    readonly h: number;
}

/** A standing piece: a card turning about the vertical axis only. */
export interface Home3dCard extends Home3dPieceBase {
    readonly kind: 'card';
    /** The card's bottom-centre: x, the height its bottom edge sits at, z. */
    readonly x: number;
    readonly y: number;
    readonly z: number;
    /** On a host's top (`layer: 'surface'`). */
    readonly surface: boolean;
    /** The contact shadow under it (centre x/z, size), or null. */
    readonly shadow: { readonly x: number; readonly z: number; readonly w: number; readonly d: number } | null;
}

/** Flat on the floor; `y` is its lift over the floor plane. */
export interface Home3dFloorDecal extends Home3dPieceBase {
    readonly kind: 'floor';
    readonly x: number;
    readonly y: number;
    /** Centre. */
    readonly z: number;
}

/** Flat on the wall face; `y` is its centre's height. */
export interface Home3dWallDecal extends Home3dPieceBase {
    readonly kind: 'wall';
    readonly x: number;
    readonly y: number;
    readonly z: number;
}

export type Home3dPiece = Home3dCard | Home3dFloorDecal | Home3dWallDecal;

/** The room's shell, world units. */
export interface Home3dShell {
    readonly grid: WorldGrid;
    /** The yard: ground on every row, no wall face (`faceHeight` is 0). */
    readonly outdoors: boolean;
    /** The floor: rows 1 and down (every row outdoors). Centre and size; `cells` is its repeat count. */
    readonly floor: {
        readonly x: number;
        readonly z: number;
        readonly w: number;
        readonly d: number;
        readonly cells: { readonly w: number; readonly h: number };
    };
    /** The back wall's face plane (z) and its height. */
    readonly wallZ: number;
    readonly faceHeight: number;
    /** The orbit's pivot. */
    readonly centre: { readonly x: number; readonly y: number; readonly z: number };
    /** The door cell's centre, on the open front. */
    readonly door: { readonly x: number; readonly z: number };
    /** The room's larger side, for the camera's fit. */
    readonly span: number;
}

export interface Home3dResidentSpot {
    readonly species: string;
    readonly shiny: boolean;
    readonly x: number;
    readonly z: number;
}

export function homeGrid(room: Pick<RoomLayout, 'w' | 'h'>): WorldGrid {
    return { w: room.w, h: room.h, cellWorld: HOME_3D.cellWorld };
}

/** A room's size, and its id when the caller has it — the yard is told apart by id. */
export type Home3dRoomShape = Pick<RoomLayout, 'w' | 'h'> & Partial<Pick<RoomLayout, 'id'>>;

function outdoors(room: Home3dRoomShape): boolean {
    return room.id !== undefined && isOutdoorRoom({ id: room.id });
}

export function home3dShell(room: Home3dRoomShape): Home3dShell {
    const grid = homeGrid(room);
    const open = outdoors(room);
    const firstRow = open ? 0 : 1;
    const floorRows = Math.max(1, room.h - firstRow);
    const back = gridToWorld(grid, 0, firstRow);
    const front = gridToWorld(grid, room.w, room.h);
    const door = roomDoor(room);
    const doorAt = gridToWorld(grid, door.x + 0.5, door.y + 0.5);
    const w = front.x - back.x;
    const d = front.z - back.z;
    return {
        grid,
        outdoors: open,
        floor: { x: (back.x + front.x) / 2, z: (back.z + front.z) / 2, w, d, cells: { w: room.w, h: floorRows } },
        wallZ: back.z,
        faceHeight: open ? 0 : WALL_FACE_PX * HOME_3D_WORLD_PER_PX,
        centre: { x: (back.x + front.x) / 2, y: HOME_3D.pivotRise, z: (back.z + front.z) / 2 },
        door: doorAt,
        span: Math.max(w, d),
    };
}

/** Where a cell-space pixel point (origin at the room's corner) lands on the ground. */
function ground(grid: WorldGrid, px: number, py: number): { x: number; z: number } {
    return gridToWorld(grid, px / CELL_PX, py / CELL_PX);
}

/** A flat rectangle on the ground, world units: centre and size (`d` runs along z). */
export interface Home3dGroundRect {
    readonly x: number;
    readonly z: number;
    readonly w: number;
    readonly d: number;
}

function groundRect(grid: WorldGrid, rect: YardRect): Home3dGroundRect {
    const centre = ground(grid, rect.x + rect.w / 2, rect.y + rect.h / 2);
    return { ...centre, w: rect.w * HOME_3D_WORLD_PER_PX, d: rect.h * HOME_3D_WORLD_PER_PX };
}

/**
 * What the yard stands on, world units (owner playtest 2026-10-07) — the 2D
 * yard pane's pictures, laid on the ground plane where the 2D pane draws
 * them, so the two views of one yard cannot disagree:
 *
 *  - `pane`: generic grass under the grid and its margin (`yardPaneRect`);
 *  - `ground`: the camp painting's cut, where `cut.at` puts it, or null;
 *  - `bands`: the margin's four bands, which the view dims — the open plot;
 *  - `house`: the structure's facade, its bottom edge on the door point, as
 *    the plot stands its sprite; null without one.
 */
export interface Home3dYardShell {
    readonly pane: Home3dGroundRect;
    readonly ground: Home3dGroundRect | null;
    readonly bands: readonly Home3dGroundRect[];
    readonly house: { readonly x: number; readonly z: number; readonly w: number; readonly h: number } | null;
}

export function home3dYardShell(
    room: Pick<RoomLayout, 'w' | 'h'>,
    cut: YardGroundCut | null,
    house: { readonly w: number; readonly h: number; readonly door: { readonly x: number; readonly y: number } } | null,
): Home3dYardShell {
    const grid = homeGrid(room);
    const door = house ? ground(grid, house.door.x, house.door.y) : null;
    return {
        pane: groundRect(grid, yardPaneRect(room)),
        ground: cut ? groundRect(grid, { x: cut.at.x, y: cut.at.y, w: cut.region.w, h: cut.region.h }) : null,
        bands: yardMarginBands(room).map(band => groundRect(grid, band)),
        house: house && door
            ? { x: door.x, z: door.z, w: house.w * HOME_3D_WORLD_PER_PX, h: house.h * HOME_3D_WORLD_PER_PX }
            : null,
    };
}

function base(def: FurnitureDef, item: PlacedItem, box: ReturnType<typeof propDrawBox>): Home3dPieceBase {
    return {
        instanceId: item.instanceId,
        furnitureId: item.furnitureId,
        sheet: def.placeholder || !box.sheet ? null : box.sheet,
        animated: !!def.animated,
        flipX: box.flipX,
        tint: def.tint,
        w: box.w * HOME_3D_WORLD_PER_PX,
        h: box.h * HOME_3D_WORLD_PER_PX,
    };
}

const ORIGIN = { x: 0, y: 0 } as const;

/**
 * One placed piece in world units, or null for an id the registry does not
 * know (the 2D room draws nothing for one either).
 */
export function home3dPiece(room: RoomLayout, item: PlacedItem): Home3dPiece | null {
    const def = getFurnitureDef(item.furnitureId);
    if (!def) return null;
    const grid = homeGrid(room);
    const box = propDrawBox(def, item, ORIGIN);
    const shared = base(def, item, box);
    // The contact line: `y` is the art's bottom, `feet` px below the floor
    // the piece touches (`propDrawBox`).
    const contactPx = box.y - box.feet;

    if (def.layer === 'wall') {
        // Hung on the face: its bottom is `wallLine - box.y` px up the wall.
        const wallLinePx = (box.bottomRow + 1) * CELL_PX;
        const at = ground(grid, box.x, wallLinePx);
        return {
            ...shared,
            kind: 'wall',
            x: at.x,
            y: (wallLinePx - box.y) * HOME_3D_WORLD_PER_PX + shared.h / 2,
            z: home3dShell(room).wallZ + HOME_3D.wallDecalOffset,
        };
    }

    if (def.layer === 'floor' || def.layer === 'rug') {
        // The picture lies down with its bottom edge on the front of the
        // footprint and the rest of it reaching back, as it reads in 2D.
        const centre = ground(grid, box.x, box.y - box.h / 2);
        return {
            ...shared,
            kind: 'floor',
            x: centre.x,
            y: HOME_3D.floorLift[def.layer],
            z: centre.z,
        };
    }

    const feet = ground(grid, box.x, contactPx);
    if (def.layer === 'surface') {
        const host = surfaceHostAt(room, { x: item.x, y: item.y });
        const hostDef = host ? getFurnitureDef(host.furnitureId) : undefined;
        if (host && hostDef) {
            const hostBox = propDrawBox(hostDef, host, ORIGIN);
            const hostFeet = ground(grid, hostBox.x, hostBox.y - hostBox.feet);
            const hostHeight = (hostBox.h - hostBox.feet) * HOME_3D_WORLD_PER_PX;
            return {
                ...shared,
                kind: 'card',
                x: feet.x,
                // The item's own `feet` drop still applies on the table top.
                y: hostHeight * HOME_3D.surfaceTopFraction - box.feet * HOME_3D_WORLD_PER_PX,
                z: hostFeet.z + HOME_3D.surfaceNudge,
                surface: true,
                shadow: null,
            };
        }
    }

    let shadow: Home3dCard['shadow'] = null;
    if (castsShadow(def)) {
        const blob = shadowBox(def, item, ORIGIN);
        const at = ground(grid, blob.x, blob.y);
        const footprint = rotatedFootprint(def, item.rot);
        shadow = {
            x: at.x,
            // Under the piece, not in front of it: half a blob back from the contact line.
            z: at.z - (blob.h * HOME_3D_WORLD_PER_PX) / 2,
            w: blob.w * HOME_3D_WORLD_PER_PX,
            d: Math.min(blob.h * HOME_3D_WORLD_PER_PX * 2, footprint.h * HOME_3D.cellWorld),
        };
    }
    return {
        ...shared,
        kind: 'card',
        x: feet.x,
        y: -box.feet * HOME_3D_WORLD_PER_PX,
        z: feet.z,
        surface: false,
        shadow,
    };
}

/** Every placed piece the 3D room draws, in the save's order. */
export function home3dPieces(room: RoomLayout): Home3dPiece[] {
    return room.placed.map(item => home3dPiece(room, item)).filter((piece): piece is Home3dPiece => piece !== null);
}

/** A resident stands on the centre of its cell, as the 2D room's do. */
export function home3dResidentSpots(
    room: Pick<RoomLayout, 'w' | 'h'>,
    residents: readonly { species: string; shiny: boolean; x: number; y: number }[],
): Home3dResidentSpot[] {
    const grid = homeGrid(room);
    return residents.map(resident => {
        const at = gridToWorld(grid, resident.x + 0.5, resident.y + 0.5);
        return { species: resident.species, shiny: resident.shiny, x: at.x, z: at.z };
    });
}

/**
 * The yaw that turns a card at (x, z) to face a camera at (cx, cz): about
 * the vertical axis ONLY, so a card never tips back to meet a camera above
 * it (which is what a `THREE.Sprite` would do, and why it is not one).
 */
export function cardYaw(x: number, z: number, cx: number, cz: number): number {
    return Math.atan2(cx - x, cz - z);
}

/** A ray in world units: where it starts and which way it goes (`THREE.Ray`'s shape). */
export interface Home3dRay {
    readonly origin: { readonly x: number; readonly y: number; readonly z: number };
    readonly direction: { readonly x: number; readonly y: number; readonly z: number };
}

const EPSILON = 1e-9;

/**
 * The cell a pick ray points at (ticket #1583, step 3) — the 3D twin of the
 * 2D scene's `worldToCell`, and like it a mapping only: whether the cell is
 * in the room, or can take the piece, is the store's to say.
 *
 * The ray meets the floor (y = 0) first. On the floor proper (in front of
 * the back wall's face) that is the cell. Behind the face line it went
 * through the wall first, so a hit on the face (between the floor and the
 * face's top) is row 0, the wall row, at that column — where wall pieces
 * hang, as in 2D. Anything else is the floor point's cell, which may be
 * outside the room: the store refuses that out loud (`placeAt`). Null only
 * for a ray that meets neither plane in front of the camera.
 */
export function home3dPickCell(room: Home3dRoomShape, ray: Home3dRay): Cell | null {
    const shell = home3dShell(room);
    const { origin: o, direction: d } = ray;
    let floor: { x: number; z: number } | null = null;
    if (d.y < -EPSILON) {
        const t = -o.y / d.y;
        if (t > 0) floor = { x: o.x + t * d.x, z: o.z + t * d.z };
    }
    if (floor && (floor.z >= shell.wallZ || shell.outdoors)) return groundCell(shell.grid, floor.x, floor.z);
    if (Math.abs(d.z) > EPSILON) {
        const t = (shell.wallZ - o.z) / d.z;
        const y = o.y + t * d.y;
        if (t > 0 && y >= 0 && y <= shell.faceHeight) {
            return { x: Math.floor(worldToGrid(shell.grid, o.x + t * d.x, shell.wallZ).col), y: 0 };
        }
    }
    return floor ? groundCell(shell.grid, floor.x, floor.z) : null;
}

function groundCell(grid: WorldGrid, x: number, z: number): Cell {
    const at = worldToGrid(grid, x, z);
    return { x: Math.floor(at.col), y: Math.floor(at.row) };
}

/**
 * Where the cursor's outline goes, in world units: on the floor for a
 * floor cell, on the back wall's face for the wall row (the 2D room draws
 * a wall piece's cell there too). `u` runs along x on both; `v` is z on the
 * floor and height on the wall. A footprint is `w` x `h` cells from `cell`.
 */
export interface Home3dCursorRect {
    readonly surface: 'floor' | 'wall';
    readonly u0: number;
    readonly u1: number;
    readonly v0: number;
    readonly v1: number;
}

export function home3dCursorRect(room: Home3dRoomShape, cell: Cell, w: number, h: number): Home3dCursorRect {
    const shell = home3dShell(room);
    const from = gridToWorld(shell.grid, cell.x, cell.y);
    const to = gridToWorld(shell.grid, cell.x + Math.max(1, w), cell.y + Math.max(1, h));
    if (cell.y <= 0 && !shell.outdoors) return { surface: 'wall', u0: from.x, u1: to.x, v0: 0, v1: shell.faceHeight };
    return { surface: 'floor', u0: from.x, u1: to.x, v0: from.z, v1: to.z };
}
