import { turnaroundFrame } from '../home-layout/furniture-3d-kind';
import { boxView } from './box-views';
import { rotatedFootprint } from '../../config/furniture-registry';
import type { FurnitureDef } from '../../config/furniture-registry';
import { quarterTurnAnchor } from '../home-layout/placement';
import type { PlacedItem } from '../home-layout/placement';

/**
 * Where a placed piece's picture goes (design doc 31 §2.3, ticket D2) — a
 * PURE module, so the maths that decides whether a statue is a statue or a
 * squashed statue can be spec'd without a scene, a texture or a browser.
 *
 * THE PROBLEM THIS SOLVES. Until D2 the renderer stretched every sprite to
 * exactly its footprint and anchored it at the centre
 * (`interior-set.ts:218-234`, doc 31 §1): a 32² statue on a 1×1 base drew at
 * 16×16, a bookshelf drew as tall as the floor it stood on, and a painting
 * hung wherever the middle of its cell happened to be. Three ideas fix it,
 * and they are the whole of this file:
 *
 *  1. **`art` is a display size, not a footprint.** A row may declare how big
 *     its picture DRAWS (`FurnitureDef.art`, world px) independently of how
 *     many cells it takes. The default is `footprint × CELL_PX`, which is
 *     what every row drew before, so a row that says nothing is unchanged.
 *
 *     `art` is deliberately NOT the sheet's frame size. The dump's object
 *     frames carry padding — `Fence.Flip` is a 48² frame holding a post the
 *     size of one cell — so "draw it at its native frame size" would inflate
 *     half the catalogue. A frame size is a fact about a PNG; `art` is a
 *     decision about the game, and a human makes it per row.
 *
 *  2. **Feet-anchoring.** The sprite's origin is bottom-centre, planted on
 *     the bottom row of the footprint. Art may overhang UPWARD (that is what
 *     makes a tall thing read as tall) and never sideways (doc 31 §3's spec
 *     for a new sheet). A PNG with empty rows under its feet declares
 *     `feet` (doc 56 §1.2), and the sprite drops by that much so the feet,
 *     not the padding, meet the floor. Wall items hang instead (below).
 *
 *  3. **Depth by the BOTTOM cell.** Doc 31 §2.3 says "depth by the
 *     footprint's bottom cell so a tall bookshelf sorts with the residents
 *     walking past it". The row term is scaled to a hundredth
 *     (`ROW_DEPTH_STEP`) rather than added whole, because the layer bands it
 *     refines are one apart — adding the row outright would put a rug on row
 *     two above a bookshelf on row one. Same ordering, no band collisions.
 */

/** World pixels per placement cell — the game's native tile. */
export const CELL_PX = 16;

/**
 * How tall the back wall DRAWS, in world px (ticket #1583).
 *
 * The wall is still one row of cells to the rules — row 0, where wall pieces
 * hang and nobody walks (`isWallCell`) — but a 16px strip read as a skirting
 * board, not a wall. So the picture is two cells tall: row 0 plus the row
 * above it, which is why the room scene's origin sits one row down
 * (`ROOM_ORIGIN` in `room-map.ts`). A style wall sheet is 24×48 source drawn
 * at 16×32, i.e. exactly one column of this face.
 */
export const WALL_FACE_PX = 2 * CELL_PX;

/**
 * How much one cell of "further down the room" is worth in depth.
 *
 * A hundredth: room heights are ≤ 12 cells (BALANCE.homeRoomsByTier), so a
 * whole room's worth of rows moves a sprite by 0.12 and can never reach the
 * next layer band one unit up.
 */
export const ROW_DEPTH_STEP = 0.01;

export interface ArtSize {
    w: number;
    h: number;
}

/** Where and how big one piece's sprite is drawn, in world pixels. */
export interface PropDrawBox {
    /** Sprite position — with origin (0.5, 1), i.e. the art's FEET. */
    x: number;
    y: number;
    /** Display size. Never the raw frame size (see the file header). */
    w: number;
    h: number;
    /** Footprint row the piece stands on — the depth key. */
    bottomRow: number;
    /**
     * How far `y` sits below the contact line, in display px — the PNG's
     * empty space under the feet (`FurnitureDef.feet`). The piece TOUCHES the
     * floor at `y - feet`, which is where its shadow and any mark at its feet
     * go.
     */
    feet: number;
    /**
     * Turnaround strips use the 3D frame picker's mirror. Other art is
     * mirrored at rot 1 and 2 — a SQUARE footprint only (doc 56 §1.1). A
     * mirrored square stands on the same cells; a non-square piece turned a
     * quarter does not, so it never mirrors and gets `artRot` instead.
     */
    flipX: boolean;
    /** The `objects/` key: turnaround at rot 1–3, else the legacy front/side art. */
    sheet: string;
    /** Named strip region for a turned turnaround; absent for the front-on picture. */
    frame?: string;
}

/** Room origin in world pixels (top-left of cell 0,0). */
export interface RoomOrigin {
    x: number;
    y: number;
}

/** Supported cardinal strips, including the eight-view pilot (doc 58 §2.5). */
export function turnaroundStripFrames(sheet: string): number | null {
    const match = /^Turn([248])_/.exec(sheet);
    return match ? Number(match[1]) : null;
}

/**
 * Same cardinal pick as 3D (`turnaroundFrame`: the frame facing where the
 * model faces); rot 0 deliberately keeps the front-on picture.
 */
export function turnedFrame(def: Pick<FurnitureDef, 'turnaround' | 'facing'>, rot: number): { frame: number; flipX: boolean } | null {
    if (!def.turnaround || rot === 0 || turnaroundStripFrames(def.turnaround.sheet) === null) return null;
    const { frame, flipX } = turnaroundFrame(def.turnaround.frames, rot as PlacedItem['rot'], def.facing);
    return { frame, flipX };
}

/** Name added to the loaded strip, rather than creating another texture. */
export function turnaroundRegionName(frame: number): string {
    return `turnaround-${frame}`;
}

/**
 * The display size of a piece's art.
 *
 * Turnaround views at rot 1–3 fit the rotated footprint width and retain
 * the frame aspect. Otherwise, at rot 1 and 3 a declared `artRot` wins: that is the turned view's own box
 * (doc 56 §1.1, ticket #1583). Otherwise a declared `art` is used AS IS at
 * every rotation — a square piece mirrors one sheet, so the picture's size
 * does not change with `rot`. An undeclared one follows the rotated
 * footprint, which is exactly what the pre-D2 renderer drew.
 */
export function artSize(def: FurnitureDef, rot: number): ArtSize {
    if (turnedFrame(def, rot)) {
        const w = rotatedFootprint(def, rot).w * CELL_PX;
        return { w, h: w * def.turnaround!.art.h / def.turnaround!.art.w };
    }
    if (def.boxTop !== undefined && rot > 0) {
        const view = boxView(def, rot);
        return { w: view.w, h: view.h };
    }
    if (rot % 2 === 1 && def.artRot) return { w: def.artRot.w, h: def.artRot.h };
    if (def.art) return { w: def.art.w, h: def.art.h };
    const footprint = rotatedFootprint(def, rot);
    return { w: footprint.w * CELL_PX, h: footprint.h * CELL_PX };
}

/** True when this rotation draws the turned view's own PNG (`rotatedTexture`). */
export function drawsRotatedTexture(def: FurnitureDef, rot: number): boolean {
    return rot % 2 === 1 && !!def.rotatedTexture;
}

/**
 * Display px the sprite drops below the contact line at this rotation
 * (`FurnitureDef.feet`, or `artRot.feet` for the turned view). Zero for a
 * wall piece, which hangs.
 */
export function feetOffset(def: FurnitureDef, rot: number): number {
    if (def.layer === 'wall') return 0;
    if (turnedFrame(def, rot)) {
        return (def.turnaround!.feet ?? 0) * (artSize(def, rot).w / def.turnaround!.art.w);
    }
    if (rot % 2 === 1 && def.artRot) return def.artRot.feet ?? 0;
    return def.feet ?? 0;
}

/** Where a room cell sits in world pixels. */
export function cellToWorld(origin: RoomOrigin, x: number, y: number): RoomOrigin {
    return { x: origin.x + x * CELL_PX, y: origin.y + y * CELL_PX };
}

/** The inverse — used by touch tap-to-move and by the yard's walk-up. */
export function worldToCell(origin: RoomOrigin, worldX: number, worldY: number): RoomOrigin {
    return {
        x: Math.floor((worldX - origin.x) / CELL_PX),
        y: Math.floor((worldY - origin.y) / CELL_PX),
    };
}

/** The same point in room tiles, unfloored: where the editor's Free pointer is (doc 73 §6). */
export function worldToTile(origin: RoomOrigin, worldX: number, worldY: number): RoomOrigin {
    return { x: (worldX - origin.x) / CELL_PX, y: (worldY - origin.y) / CELL_PX };
}

/**
 * The nearest quarter-turn's footprint, in room tiles, centred on the box
 * the piece really takes at its heading (doc 73 §6).
 *
 * 2D has at most four views of a piece, so a free heading is DRAWN as its
 * nearest quarter-turn (`rot`), and that picture is stood on the middle of
 * the turned box the rules test (`footprintSize`) rather than on its
 * corner: a table turned 30° is drawn front-on where it actually stands.
 * On a quarter-turn the two boxes are the same box, so every piece without
 * a free heading is drawn exactly where it always was.
 */
export function quarterTurnBox(
    def: FurnitureDef,
    item: Pick<PlacedItem, 'x' | 'y' | 'rot' | 'heading'>,
): { x: number; y: number; w: number; h: number } {
    return { ...quarterTurnAnchor(def, item), ...rotatedFootprint(def, item.rot) };
}

/**
 * Feet-anchored draw box for one placement (doc 31 §2.3).
 *
 * The sprite stands with its bottom edge on the bottom of its LAST footprint
 * row and its centre on the middle of the footprint's width, so the art grows
 * upward out of the cells it occupies rather than being squeezed into them.
 * A declared `feet` lowers it by the PNG's empty rows below the feet.
 *
 * Wall pieces are the one exception: they HANG, centred on the
 * `WALL_FACE_PX` face rather than standing on the wall line, because a
 * painting with its frame on the skirting board is a painting on the floor.
 * Art taller than the face still never hangs below the wall line.
 */
export function propDrawBox(
    def: FurnitureDef,
    item: Pick<PlacedItem, 'x' | 'y' | 'rot' | 'heading'>,
    origin: RoomOrigin,
): PropDrawBox {
    const footprint = quarterTurnBox(def, item);
    const art = artSize(def, item.rot);
    const feet = feetOffset(def, item.rot);
    const bottomRow = footprint.y + footprint.h - 1;
    const wallLine = origin.y + (bottomRow + 1) * CELL_PX;
    const square = def.footprint.w === def.footprint.h;
    const turned = turnedFrame(def, item.rot);
    return {
        x: origin.x + (footprint.x + footprint.w / 2) * CELL_PX,
        y: def.layer === 'wall'
            ? Math.min(wallLine, wallLine - WALL_FACE_PX / 2 + art.h / 2)
            : wallLine + feet,
        w: art.w,
        h: art.h,
        bottomRow,
        feet,
        flipX: turned ? turned.flipX : def.boxTop === undefined && square && (item.rot === 1 || item.rot === 2),
        sheet: turned ? def.turnaround!.sheet : drawsRotatedTexture(def, item.rot) ? def.rotatedTexture! : def.baseTexture,
        ...(turned ? { frame: turnaroundRegionName(turned.frame) } : {}),
    };
}

/** A layer band, refined by the row the piece stands on (doc 31 §2.3). */
export function propDepth(band: number, bottomRow: number): number {
    return band + bottomRow * ROW_DEPTH_STEP;
}

/**
 * The ground shadow under a standing prop (doc 31 §1: "`Shadows.png`: the
 * drop shadows every placed prop should sit on").
 *
 * Sized from the FOOTPRINT, never from the art: the shadow is the piece's
 * contact with the floor, so a tall shelf's blob is as wide as its base and
 * not as wide as its picture. Three quarters of the footprint keeps it clear
 * of the neighbouring cell, and the flat 6px height is the dump's own blob
 * proportion on a 16px tile.
 */
export function shadowBox(
    def: FurnitureDef,
    item: Pick<PlacedItem, 'x' | 'y' | 'rot' | 'heading'>,
    origin: RoomOrigin,
): { x: number; y: number; w: number; h: number } {
    const box = propDrawBox(def, item, origin);
    const footprint = rotatedFootprint(def, item.rot);
    return {
        x: box.x,
        // On the contact line, not the sprite's bottom: `feet` lowers the
        // picture onto the floor, and the floor has not moved. Two pixels up
        // from the cell edge, so the blob reads as being under the piece
        // rather than under the piece behind it.
        y: box.y - box.feet - 2,
        w: footprint.w * CELL_PX * 0.75,
        h: CELL_PX * 0.375,
    };
}

/**
 * True when this piece stands on the floor and should cast a blob.
 *
 * Rugs, floor decals and hung wall art do not: they ARE the floor (or the
 * wall), and a shadow under a rug is a smudge. Placeholders do not either —
 * a labelled rectangle is a diagram, and diagrams do not cast shadows.
 * Neither does an object row placed on a host's top (`item`, #4859).
 */
export function castsShadow(def: FurnitureDef, item?: Pick<PlacedItem, 'layer'>): boolean {
    // A piece on a host's top (#4859) stands on the top, not the floor.
    return def.layer === 'object' && item?.layer !== 'surface' && !def.placeholder;
}

/**
 * `objects/` manifest key for the blob the box above sizes (doc 31 §1:
 * "`Shadows.png`: the drop shadows every placed prop should sit on").
 *
 * Resolved through `SheetLoaderService`, which reads the LIVE manifest, so
 * until the operator uploads `objects/Shadow_Blob.None.png` this key is
 * simply not in the catalogue and nothing is ever requested for it — the
 * fallback ellipse is drawn instead and the network stays quiet. The day it
 * lands, the same code picks it up with no deploy.
 *
 * It lives HERE, in the pure half, rather than beside the Phaser code that
 * draws it: it is a name the art does not have yet, so doc 31 §7's ledger
 * counts it (`placeholder-art.ts`) — and a `core/services` reaching into
 * `core/scenes` for one string is a layer this app does not otherwise cross.
 */
export const SHADOW_SHEET = 'Shadow_Blob.None';

/** Floor depth supported by a composed rot-0 top; its original feet stay planted. */
export function floorTopDrawBox(
    def: FurnitureDef,
    item: Pick<PlacedItem, 'x' | 'y' | 'rot' | 'heading'>,
    origin: RoomOrigin,
): { x: number; y: number; w: number; h: number } | null {
    if (!def.floorTop || def.layer !== 'object' || item.rot !== 0) return null;
    const drawn = quarterTurnBox(def, item);
    return {
        x: origin.x + drawn.x * CELL_PX,
        y: origin.y + drawn.y * CELL_PX,
        w: def.footprint.w * CELL_PX,
        h: def.footprint.h * CELL_PX,
    };
}
