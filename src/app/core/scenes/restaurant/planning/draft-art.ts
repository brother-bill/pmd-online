import type { BlueprintDef, CellKind } from '../../../../shared/config/restaurant/blueprints';
import { CAFE_MOP_STAND } from '../../../../shared/config/restaurant/cafe-furniture';
import { ROOM_CELL_PX } from '../restaurant-map';
import type { RoomBand, RoomPiece, RoomShape } from '../room/room-art';
import { LAYER_DRAWN_KINDS, roomArt } from '../room/room-art';
import type { HeldPiece } from './layout-editor';
import { footprint } from './layout-editor';

/**
 * The layout editor's draft in the café's own art (doc 45 §15.2, R11): the
 * pieces `roomArt` lists for the room as the DRAFT would leave it, which is
 * the list the scene's `drawRoom` mounts for the live room, so a piece in
 * the editor looks exactly like the piece *Done* puts there. Nothing here is
 * Phaser; `planning/index.ts` mounts the lists.
 *
 * Two additions to `roomArt`, both because the editor has no service layer
 * under it: a mop's stand (`LAYER_DRAWN_KINDS`, which the modifiers layer
 * draws on shift) is drawn at the draft's mop cell, home in its bucket; and
 * the HELD piece is listed on its own (`heldArt`), for the ghost under the
 * cursor.
 */

/** Back to front inside the planning layer, as the scene's own bands are. */
export const DRAFT_BAND_ORDER: Readonly<Record<Exclude<RoomBand, 'prop'>, number>> = {
    floor: 0,
    threshold: 1,
    rug: 2,
    wall: 3,
    decor: 4,
};

/** A mop's stand on `cell`, feet on its bottom edge, the mop home in it. */
function mopStand(cell: number, w: number): RoomPiece {
    const art = CAFE_MOP_STAND.home;
    const feetY = (Math.floor(cell / w) + 1) * ROOM_CELL_PX;
    return {
        frame: art.frame,
        x: (cell % w) * ROOM_CELL_PX + ROOM_CELL_PX / 2,
        y: feetY,
        originX: 0.5,
        originY: 1,
        band: 'prop',
        feetY,
        cell,
        w: art.w,
        h: art.h,
    };
}

/** The whole room as the draft's grid (`draftKinds`) would draw it. */
export function draftArt(shape: RoomShape, kinds: readonly CellKind[]): RoomPiece[] {
    const pieces = roomArt(shape, kinds);
    kinds.forEach((kind, c) => {
        if (LAYER_DRAWN_KINDS.has(kind)) pieces.push(mopStand(c, shape.w));
    });
    return pieces;
}

/**
 * The held piece alone, standing with its origin at `cell` (a table with
 * both its seats): what it would look like put down there. Out-of-room
 * footprint cells are left out. A counter-run piece is drawn as a lone
 * counter, since what it joins is only known once it is down.
 */
export function heldArt(shape: RoomShape, blueprint: BlueprintDef, held: Pick<HeldPiece, 'kind' | 'rot'>, cell: number): RoomPiece[] {
    const cells = footprint(blueprint, held, cell);
    const kinds: CellKind[] = new Array<CellKind>(shape.w * shape.h).fill('floor');
    cells.forEach((c, i) => {
        if (c >= 0) kinds[c] = i === 0 ? held.kind : 'seat';
    });
    const wanted = new Set(cells.filter(c => c >= 0));
    return draftArt(shape, kinds).filter(piece => wanted.has(piece.cell) && (piece.band === 'prop' || piece.band === 'wall'));
}
