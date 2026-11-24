import { describe, expect, it } from 'vitest';

import { CELL_PX } from '../../../shared/lib/home-draw/furniture-draw';
import { getFurnitureDef, type FurnitureDef } from '../../../shared/config/furniture-registry';
import { HOME_3D } from '../../../shared/config/home-3d.config';
import { roomModelId } from '../../../shared/config/model-registry';
import { EXTERIOR_ID, footprintSize, type PlacedItem, type RoomLayout } from '../../../shared/lib/home-layout/placement';
import { campTestField, FLAT_YARD_ORIGIN } from '../../../../testing/camp-3d-field';
import { furnitureFitAuditRow } from '../../../../testing/furniture-3d-fit-audit';
import { furniture3dTopWorld } from '../config/furniture-3d-heights.config';
import { camp3dYardPieces } from '../view-3d/camp/camp-3d-props';
import { home3dPiece } from '../view-3d/home/home-3d-layout';
import { home3dModelSpot } from '../view-3d/home/home-3d-models';
import { FURNITURE_3D_FIT, furniture3dStoodBox, furniture3dTuck, furniture3dTucks, furniture3dSpotPlan, type Furniture3dTuckView } from './furniture-3d-fit';

/**
 * Chairs tuck under tables (part of #4859): a small seat flush against a
 * table's edge, facing it, is DRAWN a little under it, and a chair taller
 * than the top only up to the table model's side. Its cell, and so
 * walking, collision and every saved layout, stay its own.
 */

const def = (id: string): FurnitureDef => getFurnitureDef(id)!;
const shift = FURNITURE_3D_FIT.tuckCells;

function place(furnitureId: string, x: number, y: number, pose: Partial<Pick<PlacedItem, 'rot' | 'heading'>> = {}): PlacedItem {
    return { instanceId: `${furnitureId}@${x},${y}`, furnitureId, x, y, rot: pose.rot ?? 0, layer: def(furnitureId).layer, ...(pose.heading !== undefined ? { heading: pose.heading } : {}) };
}

function room(...placed: PlacedItem[]): RoomLayout {
    return { id: 'main', w: 12, h: 10, placed };
}

const cw = HOME_3D.cellWorld;
/** The hair two flush neighbors keep between their models (`footprintFill`). */
const hair = (1 - FURNITURE_3D_FIT.footprintFill) * cw;

/** How the room stands each piece (`home3dModelSpot`): its model, at its picture's height. */
function roomView(layout: RoomLayout): Furniture3dTuckView {
    return { stand: piece => ({ modelId: roomModelId(piece.furnitureId)!, maxH: home3dPiece(layout, piece)!.h }) };
}

/** The tuck of `seat` in a room holding `others` (and the seat itself, as a placed piece is). */
function tuckOf(seat: PlacedItem, ...others: PlacedItem[]) {
    const layout = room(...others, seat);
    return furniture3dTuck(layout, seat, def(seat.furnitureId), roomView(layout));
}

/** A piece's stood box, as the fit audit stands it at rot 0 away from the walls. */
function audited(id: string) {
    return furnitureFitAuditRow(def(id))!;
}

// The 2 × 2 table at (4, 4): its top edge y = 4, its bottom y = 6, its sides x = 4 and x = 6.
const TABLE = place('table', 4, 4);

describe('furniture3dTucks: which seats tuck', () => {
    it('is a small seat you sit on: the stools and the stump chairs, never a sofa, a bench or an armchair', () => {
        for (const id of ['rustic_stool', 'pokeball_stool', 'cottage_mushroom_stool', 'stump_chair', 'chair_wood']) expect(furniture3dTucks(def(id)), id).toBe(true);
        for (const id of ['sofa_cozy', 'snorlax_beanbag', 'bench', 'extra_armchair_leather', 'chair_soft', 'table']) expect(furniture3dTucks(def(id)), id).toBe(false);
    });

    it('never tucks a beanbag or a sofa, even one a row calls small', () => {
        expect(furniture3dTucks({ ...def('rustic_stool'), id: 'tiny_beanbag' })).toBe(false);
        expect(furniture3dTucks({ ...def('rustic_stool'), id: 'sofa_mini' })).toBe(false);
    });
});

describe('furniture3dStoodBox', () => {
    it('reads each seat and table as the fit audit stands it, from its measured box', () => {
        for (const id of ['rustic_stool', 'stump_chair', 'chair_wood', 'cottage_log_stool', 'table', 'dining_table']) {
            const piece = place(id, 3, 3);
            const plan = furniture3dSpotPlan(room(piece), piece, def(id), false);
            const audit = audited(id);
            const box = furniture3dStoodBox(id, { w: plan.w, d: plan.d, maxH: audit.pictureH, ...(plan.topH !== undefined ? { topH: plan.topH } : {}) });
            expect(box.w, id).toBeCloseTo(audit.stood.w, 9);
            expect(box.d, id).toBeCloseTo(audit.stood.d, 9);
            expect(box.h, id).toBeCloseTo(audit.stood.h, 9);
            expect([box.dx, box.dz], id).toEqual([0, 0]);
        }
    });

    it('puts the box against the wall its footprint lies on, as the room stands it', () => {
        const chair = place('chair_wood', 0, 1);
        const plan = furniture3dSpotPlan(room(chair), chair, def('chair_wood'), false);
        const box = furniture3dStoodBox('chair_wood', { w: plan.w, d: plan.d, maxH: audited('chair_wood').pictureH, ...(plan.walls ? { walls: plan.walls } : {}) });
        expect(box.dx).toBeCloseTo(-(plan.w * FURNITURE_3D_FIT.footprintFill - box.w) / 2, 9);
        expect(box.dz).toBeCloseTo(-(plan.d * FURNITURE_3D_FIT.footprintFill - box.d) / 2, 9);
    });

    it('with no measured box, is the most the fit lets it take: its whole footprint, as tall as its picture allows', () => {
        const fill = FURNITURE_3D_FIT.footprintFill;
        expect(furniture3dStoodBox('no_such_model', { w: 0.5, d: 0.5, maxH: 0.4 })).toEqual({
            w: 0.5 * fill, d: 0.5 * fill, h: 0.4 * FURNITURE_3D_FIT.heightAllowance, dx: 0, dz: 0,
        });
    });
});

describe('furniture3dTuck: Snap mode, whole tiles', () => {
    it('draws a stool on the table\'s far side in, towards the table, by tuckCells', () => {
        // Facing the open front (rot 0): its front edge is its bottom, y = 4, the table's top edge.
        expect(tuckOf(place('rustic_stool', 4, 3), TABLE)).toEqual({ col: 0, row: shift, under: TABLE.instanceId });
        expect(tuckOf(place('stump_chair', 5, 3), TABLE)).toEqual({ col: 0, row: shift, under: TABLE.instanceId });
    });

    it('tucks a seat turned to face the table from each side', () => {
        // Facing back (rot 2), south of the table: its front edge is its top, y = 6.
        expect(tuckOf(place('rustic_stool', 4, 6, { rot: 2 }), TABLE)).toEqual({ col: 0, row: -shift, under: TABLE.instanceId });
        // A quarter clockwise faces -x: east of the table, its left edge on x = 6.
        expect(tuckOf(place('rustic_stool', 6, 5, { rot: 1 }), TABLE)).toEqual({ col: -shift, row: 0, under: TABLE.instanceId });
        // Three quarters faces +x: west of the table, its right edge on x = 4.
        expect(tuckOf(place('rustic_stool', 3, 4, { rot: 3 }), TABLE)).toEqual({ col: shift, row: 0, under: TABLE.instanceId });
    });

    it('does not tuck a seat facing away from the table, its back against it', () => {
        // South of the table at rot 0: its BACK edge is on the table's bottom edge.
        expect(tuckOf(place('rustic_stool', 4, 6), TABLE)).toBeNull();
        // North of it facing back: its back on the table's top edge.
        expect(tuckOf(place('rustic_stool', 4, 3, { rot: 2 }), TABLE)).toBeNull();
        // East of it facing +x, away.
        expect(tuckOf(place('rustic_stool', 6, 4, { rot: 3 }), TABLE)).toBeNull();
    });

    it('does not tuck a seat a cell short of the table, or one beside a corner', () => {
        expect(tuckOf(place('rustic_stool', 4, 2), TABLE)).toBeNull();
        // Its front edge on the table's line, but past the table's side: no overlap.
        expect(tuckOf(place('rustic_stool', 6, 3), TABLE)).toBeNull();
    });

    it('tucks under every table-class piece, a desk and a counter too', () => {
        for (const id of ['dining_table', 'desk_study', 'kitchen_counter', 'chess_table']) {
            const table = place(id, 4, 4);
            expect(tuckOf(place('rustic_stool', 4, 3), table), id).toEqual({ col: 0, row: shift, under: table.instanceId });
        }
    });

    it('does not tuck under a tall bar table: no top holds it, so nothing stays under one', () => {
        const bar = place('spinda_juice_bar', 4, 4);
        expect(tuckOf(place('rustic_stool', 4, 3), bar)).toBeNull();
    });

    it('does not tuck under a piece that is not a table', () => {
        expect(tuckOf(place('rustic_stool', 4, 3), place('bench', 4, 4))).toBeNull();
        expect(tuckOf(place('rustic_stool', 4, 3), place('extra_side_table_lamp', 4, 4))).toBeNull();
    });

    it('tucks a stool exactly as tall as the table\'s top all the way, which is what a stool is held to', () => {
        expect(audited('pokeball_stool').stood.h).toBeCloseTo(furniture3dTopWorld(def('table'))!, 9);
        expect(tuckOf(place('pokeball_stool', 4, 3), TABLE)).toEqual({ col: 0, row: shift, under: TABLE.instanceId });
    });
    it('never tucks a sofa or a bench', () => {
        expect(tuckOf(place('sofa_cozy', 4, 3), TABLE)).toBeNull();
        expect(tuckOf(place('bench', 4, 3), TABLE)).toBeNull();
    });

    it('is never its own table, and asks nothing of whether the seat stands in the room (the editor\'s piece in hand)', () => {
        const stool = place('rustic_stool', 4, 3);
        // Not in the room at all.
        expect(furniture3dTuck(room(TABLE), stool, def('rustic_stool'), roomView(room(TABLE)))).toEqual({ col: 0, row: shift, under: TABLE.instanceId });
        // Its own old placement under the same id is no table to it.
        expect(furniture3dTuck(room(TABLE, { ...stool, x: 9, y: 9 }), stool, def('rustic_stool'), roomView(room(TABLE)))).toEqual({ col: 0, row: shift, under: TABLE.instanceId });
    });
});

describe('furniture3dTuck: a chair taller than the table\'s top', () => {
    // The wooden chair stands 1.1 cells, over the crate-high top: its back must never go under it.
    const chair = audited('chair_wood');

    it('stands taller than the top, and is never shrunk for a tuck', () => {
        expect(chair.stood.h).toBeGreaterThan(furniture3dTopWorld(def('table'))!);
        const seat = place('chair_wood', 4, 3);
        const alone = home3dModelSpot(room(seat), seat)!;
        const tucked = home3dModelSpot(room(TABLE, seat), seat)!;
        expect(tucked.z).toBeGreaterThan(alone.z);
        expect({ ...tucked, z: 0 }).toEqual({ ...alone, z: 0 });
    });

    it('is pulled up until its box meets the table model\'s box, a hair short, short of a full tuck', () => {
        const table = audited('table');
        // Seat middle on row 3.5, the table's on row 5: the gap between the two boxes, centered in their footprints.
        const gap = 1.5 * cw - chair.stood.d / 2 - table.stood.d / 2 - hair;
        expect(gap).toBeLessThan(shift * cw);
        const tuck = tuckOf(place('chair_wood', 4, 3), TABLE)!;
        expect(tuck.col).toBe(0);
        expect(tuck.row).toBeCloseTo(gap / cw, 9);
        expect(tuck.under).toBe(TABLE.instanceId);
    });

    it('stops at a table that fills its footprint after a hair, from every side', () => {
        const dining = place('dining_table', 4, 4);
        const near = (cw - chair.stood.d) / 2 + (cw - audited('dining_table').stood.d) / 2 - hair;
        expect(tuckOf(place('chair_wood', 4, 3), dining)!.row).toBeCloseTo(near / cw, 9);
        expect(tuckOf(place('chair_wood', 4, 5, { rot: 2 }), dining)!.row).toBeCloseTo(-near / cw, 9);
        // Turned a quarter its box is turned too: its depth lies across.
        const across = (cw - chair.stood.d) / 2 + (2 * cw - audited('dining_table').stood.w) / 2 - hair;
        expect(tuckOf(place('chair_wood', 6, 4, { rot: 1 }), dining)!.col).toBeCloseTo(-across / cw, 9);
        expect(tuckOf(place('chair_wood', 3, 4, { rot: 3 }), dining)!.col).toBeCloseTo(across / cw, 9);
    });

    it('against a table the view draws as its picture, stops at that picture\'s whole footprint', () => {
        const seat = place('chair_wood', 4, 3);
        const layout = room(TABLE, seat);
        const view = roomView(layout);
        const pictured: Furniture3dTuckView = { stand: piece => (piece.instanceId === TABLE.instanceId ? null : view.stand(piece)) };
        // The 2 × 2 table's picture fills its two cells' depth to `footprintFill`.
        const near = (cw - chair.stood.d) / 2 + (2 * cw * (1 - FURNITURE_3D_FIT.footprintFill)) / 2 - hair;
        expect(furniture3dTuck(layout, seat, def('chair_wood'), pictured)!.row).toBeCloseTo(near / cw, 9);
    });

    it('is not moved when its box is already a hair from the table\'s', () => {
        const seat = place('chair_wood', 4, 3);
        const chess = place('chess_table', 4, 4);
        const layout = room(chess, seat);
        // A seat filling its cell, beside a one-cell-deep table filling its own: the two keep only the hair.
        const full: Furniture3dTuckView = { stand: () => null };
        expect(furniture3dTuck(layout, seat, def('chair_wood'), full)).toBeNull();
    });

    it('still does not tuck facing away, or under a tall bar table', () => {
        expect(tuckOf(place('chair_wood', 4, 6), TABLE)).toBeNull();
        expect(tuckOf(place('chair_wood', 4, 3), place('spinda_juice_bar', 4, 4))).toBeNull();
    });
});

describe('furniture3dTuck: Free mode, flush on the 1/16-tile quantum', () => {
    const table = place('table', 4.0625, 4.5);

    it('tucks a seat Free mode left flush against the table', () => {
        // Its bottom edge on 4.5, half over the table's top edge sideways.
        expect(tuckOf(place('rustic_stool', 3.5625, 3.5), table)).toEqual({ col: 0, row: shift, under: table.instanceId });
    });

    it('tucks a seat on a free heading, by its nearest quarter-turn and its turned box', () => {
        // 10° turns the 1 × 1 stool's box out (`footprintSize`); its front still faces the open front.
        const box = footprintSize(def('rustic_stool'), { rot: 0, heading: 10 });
        expect(box.h).toBeGreaterThan(1);
        expect(tuckOf(place('rustic_stool', 4.25, 4.5 - box.h, { heading: 10 }), table)).toEqual({ col: 0, row: shift, under: table.instanceId });
        // 80° is nearest a quarter clockwise, facing -x: east of the table, flush on its right edge (x = 6.0625).
        const turned = footprintSize(def('rustic_stool'), { rot: 1, heading: 80 });
        expect(tuckOf(place('rustic_stool', 6.0625, 5, { rot: 1, heading: 80 }), table)).toEqual({ col: -shift, row: 0, under: table.instanceId });
        expect(turned.w).toBeGreaterThan(1);
    });

    it('needs the two edges to overlap by half the seat\'s width at least', () => {
        // Half over the table's left corner: tucks.
        expect(tuckOf(place('rustic_stool', 3.5625, 3.5), table)).not.toBeNull();
        // A sixteenth less than half: does not.
        expect(tuckOf(place('rustic_stool', 3.5, 3.5), table)).toBeNull();
    });

    it('does not tuck a seat a sixteenth short of flush, nor one a sixteenth over the edge', () => {
        expect(tuckOf(place('rustic_stool', 4.25, 3.4375), table)).toBeNull();
        expect(tuckOf(place('rustic_stool', 4.25, 3.5625), table)).toBeNull();
    });

    it('does not tuck a seat facing away from the table it is flush against', () => {
        expect(tuckOf(place('rustic_stool', 4.25, 6.5), table)).toBeNull();
    });

    it('of two tables at its front, tucks under the one it overlaps most', () => {
        // Two tables end to end, their seam under the stool's left quarter.
        const left = place('chess_table', 2.25, 4);
        const right = place('chess_table', 4.25, 4);
        expect(tuckOf(place('rustic_stool', 4, 3), left, right)).toEqual({ col: 0, row: shift, under: right.instanceId });
    });
});

describe('the views draw a tucked seat in under its table', () => {
    it('moves the room\'s model spot, not the seat\'s cell', () => {
        const stool = place('rustic_stool', 4, 3);
        const alone = home3dModelSpot(room(stool), stool)!;
        const tucked = home3dModelSpot(room(TABLE, stool), stool)!;
        expect(tucked.x).toBeCloseTo(alone.x, 9);
        expect(tucked.z).toBeCloseTo(alone.z + shift * HOME_3D.cellWorld, 9);
        // Its footprint, its fit and its placement are its own.
        expect({ ...tucked, z: 0 }).toEqual({ ...alone, z: 0 });
        expect(stool).toEqual(place('rustic_stool', 4, 3));
    });

    it('leaves the room\'s spot where it was for a seat that does not tuck', () => {
        const away = place('rustic_stool', 4, 6);
        expect(home3dModelSpot(room(TABLE, away), away)).toEqual(home3dModelSpot(room(away), away));
    });

    it('stands the editor\'s ghost tucked as the placed seat will be: the same spot for a piece in hand', () => {
        const stool = place('rustic_stool', 4, 3);
        // The ghost asks for the piece at the cursor, in a room it does not stand in yet.
        expect(home3dModelSpot(room(TABLE), stool)).toEqual(home3dModelSpot(room(TABLE, stool), stool));
    });

    it('moves the yard\'s model slot onto the ground under its table', () => {
        const field = campTestField();
        const table = { ...place('stump_table', 1, 2) };
        const stool = place('stump_chair', 2, 1);
        const yard = (...placed: PlacedItem[]): RoomLayout => ({ id: EXTERIOR_ID, w: 6, h: 6, placed });
        const slotOf = (layout: RoomLayout) => camp3dYardPieces(layout, FLAT_YARD_ORIGIN, field).find(entry => entry.piece.instanceId === stool.instanceId)!.model!;
        const alone = slotOf(yard(stool));
        const tucked = slotOf(yard(table, stool));
        expect(tucked.x).toBeCloseTo(alone.x, 9);
        expect(tucked.z).toBeCloseTo(alone.z + shift * CELL_PX * field.worldPerPx, 9);
        expect(tucked.spot!.z).toBeCloseTo(tucked.z, 9);
        expect(tucked.cells).toEqual(alone.cells);
    });
});
