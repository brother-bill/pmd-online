import { HOME_3D } from '../../shared/config/home-3d.config';
import { getFurnitureDef, rotatedFootprint, type FurnitureDef } from '../../shared/config/furniture-registry';
import {
    CELL_PX,
    WALL_FACE_PX,
    castsShadow,
    propDrawBox,
    shadowBox,
} from '../../shared/lib/home/furniture-draw';
import { roomDoor, surfaceHostAt, type PlacedItem, type RoomLayout } from '../../shared/lib/home/placement';
import { gridToWorld, type WorldGrid } from '../../shared/lib/three/grid-world';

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
    /** The floor: rows 1 and down. Centre and size; `cells` is its repeat count. */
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

export function home3dShell(room: Pick<RoomLayout, 'w' | 'h'>): Home3dShell {
    const grid = homeGrid(room);
    const floorRows = Math.max(1, room.h - 1);
    const back = gridToWorld(grid, 0, 1);
    const front = gridToWorld(grid, room.w, room.h);
    const door = roomDoor(room);
    const doorAt = gridToWorld(grid, door.x + 0.5, door.y + 0.5);
    const w = front.x - back.x;
    const d = front.z - back.z;
    return {
        grid,
        floor: { x: (back.x + front.x) / 2, z: (back.z + front.z) / 2, w, d, cells: { w: room.w, h: floorRows } },
        wallZ: back.z,
        faceHeight: WALL_FACE_PX * HOME_3D_WORLD_PER_PX,
        centre: { x: (back.x + front.x) / 2, y: HOME_3D.pivotRise, z: (back.z + front.z) / 2 },
        door: doorAt,
        span: Math.max(w, d),
    };
}

/** Where a cell-space pixel point (origin at the room's corner) lands on the ground. */
function ground(grid: WorldGrid, px: number, py: number): { x: number; z: number } {
    return gridToWorld(grid, px / CELL_PX, py / CELL_PX);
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
