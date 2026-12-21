import { flatPanelDepth, flatPictureHeld, flatPictureSlanted, type FlatPanelDepth } from '../../../../shared/config/flat-furniture-3d.config';
import { HOME_3D } from '../../../../shared/config/home-3d.config';
import { furnitureAnimation, getFurnitureDef, rotatedFootprint, type FurnitureDef } from '../../../../shared/config/furniture-registry';
import { cellPhase } from '../../../dungeon/lib/sheets/animated-prop';
import type { Home3dStripPlay } from './home-3d-strip';
import { furniture3dKind, turnaroundFrame } from '../../../../shared/lib/home-layout/furniture-3d-kind';
import {
    CELL_PX,
    WALL_FACE_PX,
    propDrawBox,
} from '../../../../shared/lib/home-draw/furniture-draw';
import { snapPlacementCoord, type PlacementMode } from '../../../../shared/lib/home-snapshot/placement-pose';
import {
    footprintSize,
    itemAt,
    poseHeading,
    quarterTurnAnchor,
    roomDoor,
    surfaceHostAt,
    type Cell,
    type PlacedItem,
    type RoomLayout,
} from '../../../../shared/lib/home-layout/placement';
import { gridToWorld, headingYaw, turnOnPlan, worldToGrid, type WorldGrid } from '../../../../shared/lib/three/grid-world';
import {
    isOutdoorRoom,
    yardMarginBands,
    yardPaneRect,
    type YardGroundCut,
    type YardRect,
} from '../../../../shared/lib/home-draw/yard-ground';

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
 * Five kinds of piece, by layer and `furniture3dKind`:
 *  - `object`: a CARD, standing on its footprint's bottom-centre — the 2D
 *    sprite's origin — with the art's size and its `feet` drop;
 *  - …or a BOX when the row is boxy (doc 58 §2.3): its top and front cut
 *    from the same picture at the row's `boxTop`, standing on its footprint
 *    and turning with it (`home3dBoxFaces`);
 *  - `surface`: a card too, standing on its host's top — a box host's real
 *    top, on the item's own cell, or just in front of a card host's card;
 *  - `floor` and `rug`: decals flat on the floor, the art's bottom edge on
 *    the footprint's front edge, as the 2D picture's is (a picture drawn at
 *    the 2D view's slant, `flatPictureSlanted`, stretched to fill its
 *    footprint's depth); one with something standing in its art is
 *    `pictureless` (`flatPictureHeld`): it stands as its model or nothing;
 *  - `wall`: on the wall face, at the height the 2D room hangs it: a lit
 *    PANEL standing proud of the face by its row's depth class
 *    (`flatPanelDepth`, `HOME_3D.wallPanel.depth`), its front the picture
 *    (`home-3d-panel.ts`); one with something standing out of its art (a
 *    shelf, a bag on its hook) is `pictureless` and stands as its model on
 *    the face (`home3dModelSpot`) or nothing.
 *
 * A piece stands at its float anchor and its heading (doc 73 §5, H3). A box
 * and its contact shadow turn by the TRUE heading, as a model does
 * (`home3dModelSpots`); a picture with only quarter-turn art (a card, a
 * turnaround, a decal) shows the nearest quarter-turn, centred on the true
 * footprint (`quarterTurnAnchor`), as 2D shows it (doc 73 §6). On whole
 * tiles and quarter-turns every number here is the one it was before.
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
    /**
     * How an animated strip plays (`Home3dStrips`): its row's rate and loop
     * (`furnitureAnimation`) and its cell's phase (`cellPhase`), as the 2D
     * prop plays it. Absent for a still picture and a strip with no rate.
     */
    readonly strip?: Home3dStripPlay;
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
    /** Its drawn footprint, what its contact shadow is laid over (`Home3dContactShadow`), or null. */
    readonly shadow: Home3dContactShadow | null;
}

/**
 * A piece's drawn footprint, what its contact shadow is laid over
 * (`contactBlobOver`, #4819): its centre and size, `w` along x and `d`
 * along z. `yaw` (a `rotation.y`) turns it with a piece on a heading off the
 * quarter-turns; absent, it lies square to the grid, as every shadow did
 * before doc 73. `y`: how high over the floor it lies, for a piece on a
 * host's top; absent, on the floor.
 */
export interface Home3dContactShadow {
    readonly x: number;
    readonly y?: number;
    readonly z: number;
    readonly w: number;
    readonly d: number;
    readonly yaw?: number;
}

/**
 * Does this piece stand on the ground in 3D, and so lay a contact shadow
 * (#4819)? Every object row does, a placeholder too: the 2D room leaves a
 * placeholder's labelled rectangle without a blob (`castsShadow` in `furniture-draw.ts`), but in
 * 3D it stands as a model, card or box like any other piece. A floor or rug
 * row never does (#4720: it lies on the ground), and a wall row hangs. A
 * piece on a host's top lays its blob on the top (`home3dPiece`).
 */
function standsOnGround(def: FurnitureDef): boolean {
    return def.layer === 'object';
}

/** A card's drawn footprint across: its picture, no wider than the footprint it stands on. */
function cardAcross(pictureW: number, def: FurnitureDef, item: PlacedItem): number {
    return Math.min(pictureW, rotatedFootprint(def, item.rot).w * HOME_3D.cellWorld);
}

/** Flat on the floor; `y` is its lift over the floor plane. */
export interface Home3dFloorDecal extends Home3dPieceBase {
    readonly kind: 'floor';
    readonly x: number;
    readonly y: number;
    /** Centre. */
    readonly z: number;
    /**
     * Its picture is never drawn (#4720, `flatPictureHeld`): something stands
     * in its art (a basket on a blanket, a cushion, a weed patch), so the
     * piece stands as its model (`home3dModelSpots`, `camp3dPieceModelId`),
     * or as nothing while none stands or for a row hidden in 3D, never as a
     * flat sticker of a thing that stands, not even while the model loads.
     * Its footprint is still its cells: the editor's cell pick finds it.
     */
    readonly pictureless?: true;
    /**
     * Lies on this host's top (a `liesFlat` surface row, a diary): placed on
     * the host's picture's top here, and seated on its model's top by the
     * room once one stands (`Home3dRoom`'s `seatSurfaceModels`).
     */
    readonly on?: string;
}

/**
 * On the wall face; `y` is its centre's height. `z` is its picture's plane:
 * a panel's front, `panel.depth` proud of the face, or a plain decal's,
 * `HOME_3D.wallDecalOffset` proud of it.
 */
export interface Home3dWallDecal extends Home3dPieceBase {
    readonly kind: 'wall';
    readonly x: number;
    readonly y: number;
    readonly z: number;
    /**
     * A wall panel (#4720, `flatPanelDepth`): its depth class and how far its
     * front stands proud of the wall face, world units. Its edges run from
     * the front back into the wall (`home3dPanelGeometry`). Absent for a row
     * the flat table does not hold, which lies flat on the face as a decal.
     */
    readonly panel?: { readonly depth: number; readonly kind: FlatPanelDepth };
    /**
     * Its picture is never drawn (#4720, `flatPictureHeld`): something stands
     * out of its art (a shelf, a bag, a chime), so it stands as its model on
     * the face, or as nothing while none stands. Its cell still takes the pick.
     */
    readonly pictureless?: true;
}

/** Is this piece's picture never drawn (#4720): a floor or wall piece that stands as its model, or nothing? */
export function home3dPictureless(piece: Home3dPiece): boolean {
    return (piece.kind === 'floor' || piece.kind === 'wall') && piece.pictureless === true;
}

/**
 * A boxy piece (doc 58 §2.3): four faces cut from its one picture, standing
 * on its footprint. `w` and `h` are the picture's size, as on every piece;
 * the box itself is `w` wide (the art's width), `depth` deep (the unturned
 * footprint's) and `height` tall, before its turn. It never yaws to the
 * camera — it turns only with the piece's heading.
 */
export interface Home3dBox extends Home3dPieceBase {
    readonly kind: 'box';
    /** Requested native-source prefix; the loaded renderer must validate its alpha. */
    readonly boxTopSourceInset?: number;
    /** The footprint's centre on the floor: the box's pivot. `y` is its base, the floor. */
    readonly x: number;
    readonly y: number;
    readonly z: number;
    readonly depth: number;
    readonly height: number;
    /** The nearest quarter-turn: what the picture is cut for, and the turn its key names. */
    readonly rot: PlacedItem['rot'];
    /**
     * Degrees clockwise on the plan (doc 73 §2.2), what the box turns by:
     * `rot × 90` on every layout written before doc 73.
     */
    readonly heading: number;
    /**
     * The cut, in display px from the picture's top: the top face is rows
     * `[0, top)`, the front `[top, bottom)` — `boxTop`, and the art's height
     * less its `feet`.
     */
    readonly cut: { readonly top: number; readonly bottom: number };
    /** The contact shadow under its base, or null. */
    readonly shadow: Home3dCard['shadow'];
}

/** A camera-facing card whose strip view is fixed by placement rotation. */
export interface Home3dTurnaround extends Omit<Home3dCard, 'kind'> {
    readonly kind: 'turnaround';
    /** The nearest quarter-turn. */
    readonly rot: PlacedItem['rot'];
    /**
     * The strip frame it shows (`turnaroundFrame`: the view facing where a
     * model of it would face at `rot`), mirrored when `flipX`.
     */
    readonly frame: number;
    /** Degrees clockwise on the plan (doc 73 §2.2), what its contact shadow turns by. */
    readonly heading: number;
}

export type Home3dPiece = Home3dTurnaround | Home3dCard | Home3dBox | Home3dFloorDecal | Home3dWallDecal;

/** Where a piece's row comes from: the registry, or a spec's fixture rows. */
export type Home3dDefLookup = (furnitureId: string) => FurnitureDef | undefined;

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

/** A room's way out (`home3dDoorway`), world units. */
export interface Home3dDoorway {
    /** The door cell's centre along x, and its two edges. */
    readonly x: number;
    readonly left: number;
    readonly right: number;
    /** The open front's line: the door cell's front edge, where the doorway stands. */
    readonly front: number;
    /** The outer edge of the step down outside it, past the lip: the frame holds it too. */
    readonly stepFront: number;
}

/**
 * Where a room's doorway stands (owner 2026-11-20): on the door cell
 * (`roomDoor`, `shell.door`), the cell where [E] Leave fires, opening onto
 * the open front. The dressing builds it (`buildHome3dDiorama`) and the
 * stage camera frames its step (`home3dFrameDistance`). Never the yard's.
 */
export function home3dDoorway(shell: Home3dShell): Home3dDoorway {
    const half = shell.grid.cellWorld / 2;
    const { x } = shell.door;
    const front = shell.floor.z + shell.floor.d / 2;
    const { lipThickness, door } = HOME_3D.diorama;
    return { x, left: x - half, right: x + half, front, stepFront: front + lipThickness + door.step.depth };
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
 *  - `house`: the structure's facade, its bottom edge on the door point and
 *    its drawn doorway over it, as the plot stands its sprite; null without
 *    one;
 *  - `sign`: a friend-plot slot's sign (doc 22 §6.4), feet on its point,
 *    the same way; absent everywhere but a slot's view.
 */
export interface Home3dYardShell {
    readonly pane: Home3dGroundRect;
    readonly ground: Home3dGroundRect | null;
    readonly bands: readonly Home3dGroundRect[];
    readonly house: Home3dUpright | null;
    readonly sign?: Home3dUpright | null;
}

/** Something standing upright on the ground: its bottom-centre (x, z) and its size, world units. */
export interface Home3dUpright {
    readonly x: number;
    readonly z: number;
    readonly w: number;
    readonly h: number;
}

/** A picture standing on a point of the yard: its display size and its feet, in the yard's own px. */
export interface Home3dYardStanding {
    readonly w: number;
    readonly h: number;
    readonly at: { readonly x: number; readonly y: number };
}

export function home3dYardShell(
    room: Pick<RoomLayout, 'w' | 'h'>,
    cut: YardGroundCut | null,
    house: {
        readonly w: number; readonly h: number;
        readonly door: { readonly x: number; readonly y: number };
        /** The picture's column over the door (`Home3dYardHouse.doorX`); absent, the middle. */
        readonly doorX?: number;
    } | null,
    sign: Home3dYardStanding | null = null,
): Home3dYardShell {
    const grid = homeGrid(room);
    // The facade's centre: its drawn doorway, not its middle, is over the door.
    const door = house ? ground(grid, house.door.x + house.w / 2 - (house.doorX ?? house.w / 2), house.door.y) : null;
    const signAt = sign ? ground(grid, sign.at.x, sign.at.y) : null;
    return {
        pane: groundRect(grid, yardPaneRect(room)),
        ground: cut ? groundRect(grid, { x: cut.at.x, y: cut.at.y, w: cut.region.w, h: cut.region.h }) : null,
        bands: yardMarginBands(room).map(band => groundRect(grid, band)),
        house: house && door
            ? { x: door.x, z: door.z, w: house.w * HOME_3D_WORLD_PER_PX, h: house.h * HOME_3D_WORLD_PER_PX }
            : null,
        ...(sign && signAt
            ? { sign: { x: signAt.x, z: signAt.z, w: sign.w * HOME_3D_WORLD_PER_PX, h: sign.h * HOME_3D_WORLD_PER_PX } }
            : {}),
    };
}

/**
 * Where a friend-plot slot's sign stands in its view, yard px (`HOME_3D.lotSign`):
 * in the front margin, on a column clamped into the lot.
 */
export function home3dLotSignPoint(room: Pick<RoomLayout, 'w' | 'h'>): { x: number; y: number } {
    const { column, rowsBelow } = HOME_3D.lotSign;
    const x = Math.min(Math.max(0, column), Math.max(0, room.w - 1));
    return { x: (x + 0.5) * CELL_PX, y: (room.h + rowsBelow) * CELL_PX };
}

function base(def: FurnitureDef, item: PlacedItem, box: ReturnType<typeof propDrawBox>): Home3dPieceBase {
    const animation = furnitureAnimation(def);
    return {
        instanceId: item.instanceId,
        furnitureId: item.furnitureId,
        sheet: def.placeholder || !box.sheet ? null : box.sheet,
        animated: !!def.animated,
        // The 2D prop's phase is its cell (`placed-props.ts`): the same bed sways the same way in both views.
        // The row's rate, loop and `onUse` as they stand (`AnimatedObject` is the strip's play less its phase).
        ...(animation ? { strip: { ...animation, phase: cellPhase(item.x, item.y) } } : {}),
        flipX: box.flipX,
        tint: def.tint,
        w: box.w * HOME_3D_WORLD_PER_PX,
        h: box.h * HOME_3D_WORLD_PER_PX,
    };
}

const ORIGIN = { x: 0, y: 0 } as const;

/** The row's `boxTop` when it draws as a box, else null (doc 58 §2.4's rule decides). */
function boxTopOf(def: FurnitureDef): number | null {
    return furniture3dKind(def) === 'box' && def.boxTop !== undefined ? def.boxTop : null;
}

/**
 * A box's standing height in display px: the front strip, `boxTop` down to
 * the feet. The cut is the unturned picture's at every rotation — the box
 * turns, its art does not change.
 */
function boxStandingPx(def: FurnitureDef, boxTop: number): number {
    const box = propDrawBox(def, { x: 0, y: 0, rot: 0 }, ORIGIN);
    return Math.max(0, box.h - boxTop - box.feet);
}

function home3dBox(grid: WorldGrid, def: FurnitureDef, item: PlacedItem, boxTop: number): Home3dBox {
    // The unturned picture: a box turns its faces rather than mirroring or
    // swapping its art, so `flipX` and `rotatedTexture` are the card's.
    const box = propDrawBox(def, { x: item.x, y: item.y, rot: 0 }, ORIGIN);
    const centre = footprintCentre(grid, def, item);
    const shared = base(def, item, box);
    const w = shared.w;
    const depth = def.footprint.h * HOME_3D.cellWorld;
    const heading = poseHeading(item);
    return {
        ...shared,
        kind: 'box',
        ...(def.boxTopSourceInset !== undefined && def.boxTopSourceInset !== 0
            ? { boxTopSourceInset: def.boxTopSourceInset } : {}),
        x: centre.x,
        y: 0,
        z: centre.z,
        depth,
        height: boxStandingPx(def, boxTop) * HOME_3D_WORLD_PER_PX,
        rot: item.rot,
        heading,
        cut: { top: boxTop, bottom: Math.max(boxTop, box.h - box.feet) },
        shadow: standsOnGround(def) ? turnedShadow(centre, w, depth, heading) : null,
    };
}

/** The middle of a placement's true footprint box (`footprintSize`), on the ground. */
function footprintCentre(grid: WorldGrid, def: FurnitureDef, item: PlacedItem): { x: number; z: number } {
    const size = footprintSize(def, item);
    return gridToWorld(grid, item.x + size.w / 2, item.y + size.h / 2);
}

/**
 * A shadow `w` x `d` before its turn, turned `heading` about `centre`. On a
 * quarter-turn it stays square to the grid, its sides swapped on an odd one,
 * exactly as before doc 73; any other heading carries a `yaw`.
 */
function turnedShadow(centre: { x: number; z: number }, w: number, d: number, heading: number): Home3dContactShadow {
    if (heading % 90 !== 0) return { x: centre.x, z: centre.z, w, d, yaw: headingYaw(heading) };
    const turned = (heading / 90) % 2 === 1;
    return { x: centre.x, z: centre.z, w: turned ? d : w, d: turned ? w : d };
}

/**
 * One placed piece in world units, or null for an id the registry does not
 * know (the 2D room draws nothing for one either). `defs` is the registry;
 * a spec can hand in fixture rows to pin its art and cuts.
 */
export function home3dPiece(room: RoomLayout, item: PlacedItem, defs: Home3dDefLookup = getFurnitureDef): Home3dPiece | null {
    const def = defs(item.furnitureId);
    if (!def) return null;
    const grid = homeGrid(room);
    // A piece on a host's top is a surface piece by its placement (`item.layer`), whatever its
    // row's layer: it stands as a card on that top, never as a box or a turnaround of its own.
    const surface = item.layer === 'surface';
    const boxTop = !surface && def.layer === 'object' ? boxTopOf(def) : null;
    if (boxTop !== null) return home3dBox(grid, def, item, boxTop);
    if (!surface && furniture3dKind(def) === 'turnaround' && def.turnaround) {
        // A picture shows the nearest quarter-turn, centred on the true footprint.
        const stand = quarterTurnAnchor(def, item);
        const { sheet, art, feet = 0 } = def.turnaround;
        const footprint = rotatedFootprint(def, item.rot);
        const at = gridToWorld(grid, stand.x + footprint.w / 2, stand.y + footprint.h);
        const turned = item.rot % 2 === 1;
        const heading = poseHeading(item);
        const view = turnaroundFrame(def.turnaround.frames, item.rot, def.facing);
        return {
            instanceId: item.instanceId, furnitureId: item.furnitureId,
            kind: 'turnaround', sheet, animated: true, flipX: view.flipX, frame: view.frame, tint: def.tint,
            w: (turned ? art.h : art.w) * HOME_3D_WORLD_PER_PX,
            h: (turned ? art.w : art.h) * HOME_3D_WORLD_PER_PX,
            x: at.x, y: -feet * HOME_3D_WORLD_PER_PX, z: at.z,
            rot: item.rot, heading, surface: false,
            shadow: standsOnGround(def)
                ? turnedShadow(
                    { x: at.x, z: at.z - footprint.h * HOME_3D.cellWorld / 2 },
                    def.footprint.w * HOME_3D.cellWorld, def.footprint.h * HOME_3D.cellWorld, heading,
                )
                : null,
        };
    }
    // `propDrawBox` stands the quarter-turn picture on the true footprint itself (`quarterTurnBox`).
    const box = propDrawBox(def, item, ORIGIN);
    const shared = base(def, item, box);
    // The contact line: `y` is the art's bottom, `feet` px below the floor
    // the piece touches (`propDrawBox`).
    const contactPx = box.y - box.feet;

    if (def.layer === 'wall') {
        // Hung on the face: its bottom is `wallLine - box.y` px up the wall.
        const wallLinePx = (box.bottomRow + 1) * CELL_PX;
        const at = ground(grid, box.x, wallLinePx);
        const wallZ = home3dShell(room).wallZ;
        const depthClass = flatPanelDepth(def);
        const panel = depthClass ? { depth: HOME_3D.wallPanel.depth[depthClass], kind: depthClass } : null;
        return {
            ...shared,
            kind: 'wall',
            x: at.x,
            y: (wallLinePx - box.y) * HOME_3D_WORLD_PER_PX + shared.h / 2,
            z: wallZ + (panel ? panel.depth : HOME_3D.wallDecalOffset),
            ...(panel ? { panel } : {}),
            ...(flatPictureHeld(def) ? { pictureless: true as const } : {}),
        };
    }

    if (def.layer === 'floor' || def.layer === 'rug') {
        const held = flatPictureHeld(def) ? { pictureless: true as const } : {};
        if (flatPictureSlanted(def)) {
            // Drawn at the 2D view's slant (a round rug as an ellipse): lying
            // flat in 3D it is stretched back to fill its footprint's depth.
            const centre = footprintCentre(grid, def, item);
            const depth = footprintSize(def, item).h * HOME_3D.cellWorld;
            return { ...shared, kind: 'floor', x: centre.x, y: HOME_3D.floorLift[def.layer], z: centre.z, h: depth, ...held };
        }
        // The picture lies down with its bottom edge on the front of the
        // footprint and the rest of it reaching back, as it reads in 2D.
        const centre = ground(grid, box.x, box.y - box.h / 2);
        return {
            ...shared,
            kind: 'floor',
            x: centre.x,
            y: HOME_3D.floorLift[def.layer],
            z: centre.z,
            ...held,
        };
    }

    const feet = ground(grid, box.x, contactPx);
    if (surface) {
        const host = surfaceHostAt(room, { x: item.x, y: item.y });
        const hostDef = host ? defs(host.furnitureId) : undefined;
        const hostBoxTop = hostDef ? boxTopOf(hostDef) : null;
        let card: Home3dCard | null = null;
        if (hostDef && hostBoxTop !== null) {
            // A box has a real top: stand on it, on the item's own cell.
            const cell = footprintCentre(grid, def, item);
            const top = boxStandingPx(hostDef, hostBoxTop) * HOME_3D_WORLD_PER_PX;
            card = {
                ...shared,
                kind: 'card',
                x: cell.x,
                y: top - box.feet * HOME_3D_WORLD_PER_PX,
                z: cell.z,
                surface: true,
                // On the box's top, over the item's own footprint.
                shadow: {
                    x: cell.x, y: top, z: cell.z,
                    w: cardAcross(shared.w, def, item), d: rotatedFootprint(def, item.rot).h * HOME_3D.cellWorld,
                },
            };
        } else if (host && hostDef) {
            const hostBox = propDrawBox(hostDef, host, ORIGIN);
            const hostFeet = ground(grid, hostBox.x, hostBox.y - hostBox.feet);
            const hostHeight = (hostBox.h - hostBox.feet) * HOME_3D_WORLD_PER_PX;
            const top = hostHeight * HOME_3D.surfaceTopFraction;
            const z = hostFeet.z + HOME_3D.surfaceNudge;
            const across = cardAcross(shared.w, def, item);
            card = {
                ...shared,
                kind: 'card',
                x: feet.x,
                // The item's own `feet` drop still applies on the table top.
                y: top - box.feet * HOME_3D_WORLD_PER_PX,
                z,
                surface: true,
                // A picture's top has no depth: on its line, under the item's feet, a flat thing's depth deep.
                shadow: { x: feet.x, y: top, z, w: across, d: across * HOME_3D.contactShadow.flatDepthShare },
            };
        }
        // A thing lying on the top (`liesFlat`, a diary): its picture laid flat at that top, where the card would
        // stand, and seated on the host's model by the room once one stands (`Home3dFloorDecal.on`).
        if (def.liesFlat) {
            if (card) return { ...shared, kind: 'floor', x: card.x, y: card.shadow!.y! + HOME_3D.floorLift.rug, z: card.z, on: host!.instanceId };
            // No host under it (a layout the editor would refuse): it still lies, on the floor of its own cell.
            const cell = footprintCentre(grid, def, item);
            return { ...shared, kind: 'floor', x: cell.x, y: HOME_3D.floorLift.rug, z: cell.z };
        }
        if (card) return card;
    }

    let shadow: Home3dCard['shadow'] = null;
    if (standsOnGround(def)) {
        // Its drawn footprint: the picture across, the footprint deep, reaching back from the contact line.
        const deep = rotatedFootprint(def, item.rot).h * HOME_3D.cellWorld;
        shadow = { x: feet.x, z: feet.z - deep / 2, w: cardAcross(shared.w, def, item), d: deep };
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
export function home3dPieces(room: RoomLayout, defs: Home3dDefLookup = getFurnitureDef): Home3dPiece[] {
    return room.placed.map(item => home3dPiece(room, item, defs)).filter((piece): piece is Home3dPiece => piece !== null);
}

export type Home3dBoxFaceName = 'top' | 'front' | 'left' | 'right';

/** One face of a box: four corners and their UVs, in the order bottom-left, bottom-right, top-right, top-left seen from outside. */
export interface Home3dBoxFace {
    readonly face: Home3dBoxFaceName;
    /** Relative to the box's pivot (`x`, `y`, `z`), turned. */
    readonly corners: readonly { readonly x: number; readonly y: number; readonly z: number }[];
    /** Into the whole picture: u left to right, v bottom (0) to top (1), as a three.js texture reads it. */
    readonly uv: readonly { readonly u: number; readonly v: number }[];
    /** The vertex colour: 1, or `HOME_3D.boxShade` for a face turned away from the light. */
    readonly shade: number;
    /** Its outward normal, turned. */
    readonly normal: { readonly x: number; readonly y: number; readonly z: number };
}

/**
 * A box's four faces (doc 58 §2.3), three-free so a spec reads the cut back
 * without a renderer:
 *
 *  - the TOP lies flat at the box's height, art rows `[0, boxTop)`, row 0 at
 *    the back;
 *  - the FRONT stands on the footprint's front edge, rows `[boxTop, art.h −
 *    feet)`;
 *  - the two SIDES are the front strip squeezed to the depth, each reading
 *    left to right from outside;
 *  - there is no back.
 *
 * Then the whole box turns `heading` clockwise on the plan (x right, z
 * towards the camera), about its pivot (`turnOnPlan`, exact on a
 * quarter-turn). The light is top-left (doc 31 §3), so a face whose turned
 * normal points along +x is shaded `HOME_3D.boxShade` — at heading 0, the
 * right side.
 */
export function home3dBoxFaces(box: Home3dBox): Home3dBoxFace[] {
    const hx = box.w / 2;
    const hz = box.depth / 2;
    const top = box.height;
    const artH = box.h / HOME_3D_WORLD_PER_PX;
    // Picture rows → v: row 0 is the top of the image, v = 1.
    const vTop = 1;
    const vCut = 1 - box.cut.top / artH;
    const vFoot = 1 - box.cut.bottom / artH;
    const strip = (left: number, right: number) => [
        { u: left, v: vFoot },
        { u: right, v: vFoot },
        { u: right, v: vCut },
        { u: left, v: vCut },
    ];
    const faces: { face: Home3dBoxFaceName; corners: [number, number, number][]; uv: { u: number; v: number }[]; normal: [number, number, number] }[] = [
        {
            face: 'top',
            corners: [[-hx, top, hz], [hx, top, hz], [hx, top, -hz], [-hx, top, -hz]],
            uv: [{ u: 0, v: vCut }, { u: 1, v: vCut }, { u: 1, v: vTop }, { u: 0, v: vTop }],
            normal: [0, 1, 0],
        },
        {
            face: 'front',
            corners: [[-hx, 0, hz], [hx, 0, hz], [hx, top, hz], [-hx, top, hz]],
            uv: strip(0, 1),
            normal: [0, 0, 1],
        },
        {
            // Seen from outside (-x), the back is on the left.
            face: 'left',
            corners: [[-hx, 0, -hz], [-hx, 0, hz], [-hx, top, hz], [-hx, top, -hz]],
            uv: strip(0, 1),
            normal: [-1, 0, 0],
        },
        {
            // Seen from outside (+x), the front is on the left.
            face: 'right',
            corners: [[hx, 0, hz], [hx, 0, -hz], [hx, top, -hz], [hx, top, hz]],
            uv: strip(0, 1),
            normal: [1, 0, 0],
        },
    ];
    const turn = ([x, y, z]: [number, number, number]) => {
        // A quarter clockwise on the plan takes the front (+z) to face -x.
        const turned = turnOnPlan(x, z, box.heading);
        return { x: turned.x, y, z: turned.z };
    };
    return faces.map(face => {
        const normal = turn(face.normal);
        return {
            face: face.face,
            corners: face.corners.map(turn),
            uv: face.uv,
            shade: normal.x > 0.5 ? HOME_3D.boxShade : 1,
            normal,
        };
    });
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
 *
 * `mode` is doc 73 §6's: `snap` (the default) floors the point to its cell,
 * as always; `free` keeps it on the placement quantum, a float cell, the
 * wall's still row 0. Either way it is the same point, so a free cell
 * floored is the snapped one.
 */
export function home3dPickCell(room: Home3dRoomShape, ray: Home3dRay, mode: PlacementMode = 'snap'): Cell | null {
    const shell = home3dShell(room);
    const { origin: o, direction: d } = ray;
    let floor: { x: number; z: number } | null = null;
    if (d.y < -EPSILON) {
        const t = -o.y / d.y;
        if (t > 0) floor = { x: o.x + t * d.x, z: o.z + t * d.z };
    }
    if (floor && (floor.z >= shell.wallZ || shell.outdoors)) return groundCell(shell.grid, floor.x, floor.z, mode);
    if (Math.abs(d.z) > EPSILON) {
        const t = (shell.wallZ - o.z) / d.z;
        const y = o.y + t * d.y;
        if (t > 0 && y >= 0 && y <= shell.faceHeight) {
            return { x: snapPlacementCoord(worldToGrid(shell.grid, o.x + t * d.x, shell.wallZ).col, mode), y: 0 };
        }
    }
    return floor ? groundCell(shell.grid, floor.x, floor.z, mode) : null;
}

/**
 * Where a Free pick aims a piece (doc 73 §6): the point `home3dPickCell`
 * found in `free` mode, half a tile up and left so the piece's first cell
 * sits under the pointer as a Snap cell does — `PlotScene.editorPoint`'s
 * offset, so a drag in 3D lands where the same drag in 2D would. The back
 * wall's face is a row, not a depth, so a wall point stays on row 0 (it
 * moves along x only); outdoors every row is ground. Half a tile is a
 * whole number of placement steps, so the point stays on the quantum.
 */
export function home3dFreePoint(room: Home3dRoomShape, point: Cell): Cell {
    const wall = !outdoors(room) && point.y < 1;
    return { x: point.x - 0.5, y: wall ? point.y : point.y - 0.5 };
}

function groundCell(grid: WorldGrid, x: number, z: number, mode: PlacementMode): Cell {
    const at = worldToGrid(grid, x, z);
    return { x: snapPlacementCoord(at.col, mode), y: snapPlacementCoord(at.row, mode) };
}

/**
 * Where the cursor's outline goes, in world units: on the floor for a
 * floor cell, on the back wall's face for the wall row (the 2D room draws
 * a wall piece's cell there too). `u` runs along x on both; `v` is z on the
 * floor and height on the wall. A footprint is `w` x `h` cells from `cell`,
 * a float cell under free placement (doc 73 §6), whose wall row is still
 * everything above row 1.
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
    if (cell.y < 1 && !shell.outdoors) return { surface: 'wall', u0: from.x, u1: to.x, v0: 0, v1: shell.faceHeight };
    return { surface: 'floor', u0: from.x, u1: to.x, v0: from.z, v1: to.z };
}

/** A block of cells: `w` x `h` from (`x`, `y`). */
export interface Home3dCells {
    readonly x: number;
    readonly y: number;
    readonly w: number;
    readonly h: number;
}

/** The empty-handed cursor: where its outline goes, the cells it covers, and the piece it is on. */
export interface Home3dEmptyHandCursor {
    readonly rect: Home3dCursorRect;
    readonly cells: Home3dCells;
    /** The piece under the cursor (`itemAt`), or null over bare floor. */
    readonly instanceId: string | null;
}

/**
 * The cursor with empty hands is a POINTER, as the 2D editor's is
 * (`plot.scene.ts`): over a piece it outlines that piece's WHOLE footprint,
 * turned as it stands — the piece `itemAt` finds, which is what Lift and
 * Put away take — and over bare floor the one cell. The registry's rows,
 * as `itemAt`'s are. A float cursor (doc 73 §6) points into the cell it is
 * in; a piece's outline is its true footprint box (`footprintSize`).
 */
export function home3dEmptyHandCursor(room: RoomLayout, at: Cell): Home3dEmptyHandCursor {
    const cell = { x: Math.floor(at.x), y: Math.floor(at.y) };
    const item = itemAt(room, cell);
    const def = item ? getFurnitureDef(item.furnitureId) : undefined;
    if (!item || !def) return { rect: home3dCursorRect(room, cell, 1, 1), cells: { ...cell, w: 1, h: 1 }, instanceId: null };
    const size = footprintSize(def, item);
    return {
        rect: home3dCursorRect(room, item, size.w, size.h),
        cells: { x: item.x, y: item.y, w: size.w, h: size.h },
        instanceId: item.instanceId,
    };
}

/**
 * The placed pieces whose footprint shares a cell with `cells`: what stands
 * AT the cursor (the piece it outlines, the host under a tabletop piece, a
 * blocker), as against what stands in front of it.
 */
export function home3dPiecesOn(room: RoomLayout, cells: Home3dCells, defs: Home3dDefLookup = getFurnitureDef): Set<string> {
    const on = new Set<string>();
    for (const item of room.placed) {
        const def = defs(item.furnitureId);
        if (!def) continue;
        const size = footprintSize(def, item);
        if (item.x < cells.x + cells.w && cells.x < item.x + size.w && item.y < cells.y + cells.h && cells.y < item.y + size.h) on.add(item.instanceId);
    }
    return on;
}

/** A point in world units. */
export interface Home3dPoint {
    readonly x: number;
    readonly y: number;
    readonly z: number;
}

/**
 * The corners of a piece's extent as drawn, world units: what a view
 * projects to find the piece's box on screen (the piece toolbar stands
 * centred on it, above its top or below its base).
 *
 * - a card (and a turnaround) is its picture's rectangle, upright at its
 *   bottom-centre. It turns to face the camera, so the rectangle is only
 *   exact square-on, but it stays symmetric about the card's middle, which
 *   is what the bar centres on;
 * - a box is its eight corners, turned with its heading (`home3dBoxFaces`);
 * - a wall decal is its rectangle on the wall, a floor decal its rectangle
 *   flat on the floor.
 */
export function home3dPieceCorners(piece: Home3dPiece): Home3dPoint[] {
    const hw = piece.w / 2;
    switch (piece.kind) {
        case 'card':
        case 'turnaround':
            return [
                { x: piece.x - hw, y: piece.y, z: piece.z },
                { x: piece.x + hw, y: piece.y, z: piece.z },
                { x: piece.x + hw, y: piece.y + piece.h, z: piece.z },
                { x: piece.x - hw, y: piece.y + piece.h, z: piece.z },
            ];
        case 'box': {
            const seen = new Map<string, Home3dPoint>();
            for (const face of home3dBoxFaces(piece)) {
                for (const c of face.corners) {
                    const point = { x: piece.x + c.x, y: piece.y + c.y, z: piece.z + c.z };
                    seen.set(`${point.x.toFixed(4)},${point.y.toFixed(4)},${point.z.toFixed(4)}`, point);
                }
            }
            return [...seen.values()];
        }
        case 'wall': {
            const hh = piece.h / 2;
            return [
                { x: piece.x - hw, y: piece.y - hh, z: piece.z },
                { x: piece.x + hw, y: piece.y - hh, z: piece.z },
                { x: piece.x + hw, y: piece.y + hh, z: piece.z },
                { x: piece.x - hw, y: piece.y + hh, z: piece.z },
            ];
        }
        case 'floor': {
            const hd = piece.h / 2;
            return [
                { x: piece.x - hw, y: piece.y, z: piece.z - hd },
                { x: piece.x + hw, y: piece.y, z: piece.z - hd },
                { x: piece.x + hw, y: piece.y, z: piece.z + hd },
                { x: piece.x - hw, y: piece.y, z: piece.z + hd },
            ];
        }
    }
}

/**
 * The top of a piece as drawn, at its middle: a card's or box's top edge,
 * a decal's centre. The name chip stands on it.
 */
export function home3dPieceTop(piece: Home3dPiece): { readonly x: number; readonly y: number; readonly z: number } {
    switch (piece.kind) {
        case 'card':
        case 'turnaround':
            return { x: piece.x, y: piece.y + piece.h, z: piece.z };
        case 'box':
            return { x: piece.x, y: piece.y + piece.height, z: piece.z };
        case 'wall':
            return { x: piece.x, y: piece.y + piece.h / 2, z: piece.z };
        case 'floor':
            return { x: piece.x, y: piece.y, z: piece.z };
    }
}
