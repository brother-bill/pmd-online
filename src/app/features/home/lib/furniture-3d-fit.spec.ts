import { describe, expect, it } from 'vitest';

import { getFurnitureDef } from '../../../shared/config/furniture-registry';
import { HOME_3D } from '../../../shared/config/home-3d.config';
import { MODEL_REGISTRY } from '../../../shared/config/model-registry';
import { EXTERIOR_ID, footprintSize, type PlacedItem, type RoomLayout } from '../../../shared/lib/home-layout/placement';
import { decorOnHost } from '../../../../testing/decor-on-host';
import { FURNITURE_3D_FIT_ROWS, furniture3dFitRow } from '../config/furniture-3d-fit.config';
import { FURNITURE_3D_FIT, furniture3dAnchorShift, furniture3dFit, furniture3dSpotPlan, furniture3dWalls } from './furniture-3d-fit';
import { useFurnitureShapes } from '../../../../testing/furniture-shapes';

useFurnitureShapes();

/**
 * The one fit rule (owner 2026-11-24: "can nothing sit flush next to each
 * other?"): a model fills its footprint to `footprintFill`, its short axis
 * stretched by up to `maxStretch`, and indoors a footprint on a wall puts
 * the model's box against that wall. Three-free: the math alone, as both
 * views stand by it.
 */

const fill = FURNITURE_3D_FIT.footprintFill;
const room: RoomLayout = { id: 'main', w: 6, h: 5, placed: [] };

describe('FURNITURE_3D_FIT', () => {
    it('fills the footprint to a hair, so neighbors read as flush without their faces meeting', () => {
        expect(fill).toBe(0.99);
        expect(fill).toBeLessThan(1);
    });

    it('stretches a short axis by up to a tenth by default', () => {
        expect(FURNITURE_3D_FIT.maxStretch).toBe(1.1);
    });
});

describe('furniture3dFit: per-axis fill', () => {
    it('fills the tighter axis uniformly and stretches the other to its footprint when that is within the cap', () => {
        // A 1 × 1 × 1 model on a 1 × 1.05 footprint: x is tighter, z falls 5% short.
        const fit = furniture3dFit({ x: 1, y: 1, z: 1 }, { w: 1, d: 1.05, maxH: 10 });
        expect(fit.scale).toBeCloseTo(fill, 9);
        expect(fit.stretchX).toBe(1);
        expect(fit.stretchZ).toBeCloseTo(1.05, 9);
        // The stretched depth is the footprint's, to the same fill.
        expect(1 * fit.scale * fit.stretchZ).toBeCloseTo(1.05 * fill, 9);
    });

    it('stretches no further than maxStretch, leaving the rest of a long footprint empty', () => {
        const fit = furniture3dFit({ x: 1, y: 1, z: 1 }, { w: 1, d: 2, maxH: 10 });
        expect(fit.stretchZ).toBeCloseTo(FURNITURE_3D_FIT.maxStretch, 9);
        expect(fit.scale * fit.stretchZ).toBeLessThan(2 * fill);
    });

    it('stretches both axes when the picture\'s height held the model down', () => {
        // Held to half its footprint by height: each axis may grow by the cap, never to fill.
        const fit = furniture3dFit({ x: 1, y: 1, z: 1 }, { w: 1, d: 1, maxH: 0.5 / FURNITURE_3D_FIT.heightAllowance });
        expect(fit.scale).toBeCloseTo(0.5, 9);
        expect(fit.stretchX).toBeCloseTo(FURNITURE_3D_FIT.maxStretch, 9);
        expect(fit.stretchZ).toBeCloseTo(FURNITURE_3D_FIT.maxStretch, 9);
        // Height is never stretched.
        expect(fit.press).toBe(1);
    });

    it('takes a row\'s own cap, 1 turning the stretch off, and its scale on the uniform fit', () => {
        const off = furniture3dFit({ x: 1, y: 1, z: 1 }, { w: 1, d: 1.05, maxH: 10 }, { stretch: 1 });
        expect([off.stretchX, off.stretchZ]).toEqual([1, 1]);
        const smaller = furniture3dFit({ x: 1, y: 1, z: 1 }, { w: 1, d: 1, maxH: 10 }, { scale: 0.5 });
        expect(smaller.scale).toBeCloseTo(fill * 0.5, 9);
    });

    it('shrinks a model whole to its row\'s heightCells, never pressing it, and stretches what that leaves short', () => {
        const cells = 1;
        const capped = furniture3dFit({ x: 1, y: 2, z: 1 }, { w: 1, d: 1, maxH: 10 }, { heightCells: cells });
        expect(capped.press).toBe(1);
        expect(2 * capped.scale).toBeCloseTo(cells * HOME_3D.cellWorld, 9);
        expect(capped.stretchX).toBeCloseTo(FURNITURE_3D_FIT.maxStretch, 9);
        // Off with the stretch, it keeps its proportions; a model under its cap is left alone.
        const kept = furniture3dFit({ x: 1, y: 2, z: 1 }, { w: 1, d: 1, maxH: 10 }, { heightCells: cells, stretch: 1 });
        expect([kept.stretchX, kept.stretchZ]).toEqual([1, 1]);
        expect(furniture3dFit({ x: 1, y: 0.2, z: 1 }, { w: 1, d: 1, maxH: 10 }, { heightCells: cells }).scale).toBeCloseTo(fill, 9);
    });

    it('never stretches on a heading off the quarter-turns, whose footprint axes are not the model\'s', () => {
        const turned = furniture3dFit({ x: 1, y: 1, z: 1 }, { w: 1, d: 1.05, maxH: 10, heading: 45 });
        expect([turned.stretchX, turned.stretchZ]).toEqual([1, 1]);
        const quarter = furniture3dFit({ x: 1, y: 1, z: 1 }, { w: 1, d: 1.05, maxH: 10, heading: 270 });
        expect(quarter.stretchZ).toBeCloseTo(1.05, 9);
    });

    it('keeps the uniform scale it always had, so the materials script\'s numbers move only by the fill', () => {
        const fit = furniture3dFit({ x: 2, y: 1, z: 1 }, { w: 1, d: 1.5, maxH: 10 });
        expect(fit.scale).toBeCloseTo(Math.min(fill / 2, (1.5 * fill) / 1), 9);
    });
});

describe('furniture3dWalls', () => {
    const at = (x: number, y: number): Pick<PlacedItem, 'x' | 'y'> => ({ x, y });

    it('reads the back wall off row 1 and the sides off x = 0 and x = the room\'s width', () => {
        expect(furniture3dWalls(room, at(2, 1), { w: 1, h: 1 })).toEqual({ back: true });
        expect(furniture3dWalls(room, at(0, 3), { w: 1, h: 1 })).toEqual({ left: true });
        expect(furniture3dWalls(room, at(4, 3), { w: 2, h: 1 })).toEqual({ right: true });
        expect(furniture3dWalls(room, at(0, 1), { w: 2, h: 1 })).toEqual({ back: true, left: true });
        expect(furniture3dWalls(room, at(0, 1), { w: 6, h: 1 })).toEqual({ back: true, left: true, right: true });
    });

    it('is undefined away from every wall, and always outdoors', () => {
        expect(furniture3dWalls(room, at(2, 2), { w: 1, h: 1 })).toBeUndefined();
        expect(furniture3dWalls({ id: EXTERIOR_ID, w: 6 }, at(0, 1), { w: 6, h: 1 })).toBeUndefined();
    });

    it('takes a float anchor that lies on the wall, and not one a fraction off it', () => {
        expect(furniture3dWalls(room, at(4.5, 1), { w: 1.5, h: 1 })).toEqual({ back: true, right: true });
        expect(furniture3dWalls(room, at(0.25, 1.25), { w: 1, h: 1 })).toBeUndefined();
    });
});

describe('furniture3dAnchorShift', () => {
    // A 1 × 1 world-unit footprint holding a 0.6 × 0.4 box: slack on both axes.
    const box = { w: 0.6, d: 0.4 };
    const slackX = (1 * fill - box.w) / 2;
    const slackZ = (1 * fill - box.d) / 2;

    it('centers a model away from the walls, and a `center` row anywhere', () => {
        expect(furniture3dAnchorShift({ w: 1, d: 1 }, box)).toEqual({ dx: 0, dz: 0 });
        expect(furniture3dAnchorShift({ w: 1, d: 1, walls: { back: true, left: true } }, box, 'center')).toEqual({ dx: 0, dz: 0 });
    });

    it('puts the box against the back wall (-z) and either side, the fill\'s hair off it', () => {
        const back = furniture3dAnchorShift({ w: 1, d: 1, walls: { back: true } }, box);
        expect(back.dx).toBe(0);
        expect(back.dz).toBeCloseTo(-slackZ, 9);
        // Its back face lands the fill's half-gap in front of the footprint's back edge.
        expect(back.dz - box.d / 2).toBeCloseTo(-0.5 + (1 - fill) / 2, 9);
        expect(furniture3dAnchorShift({ w: 1, d: 1, walls: { left: true } }, box).dx).toBeCloseTo(-slackX, 9);
        expect(furniture3dAnchorShift({ w: 1, d: 1, walls: { right: true } }, box).dx).toBeCloseTo(slackX, 9);
    });

    it('stays centered between two side walls, and a `back` row reaches the back wall only', () => {
        expect(furniture3dAnchorShift({ w: 1, d: 1, walls: { left: true, right: true } }, box).dx).toBe(0);
        const backOnly = furniture3dAnchorShift({ w: 1, d: 1, walls: { back: true, left: true } }, box, 'back');
        expect(backOnly.dx).toBe(0);
        expect(backOnly.dz).toBeCloseTo(-slackZ, 9);
    });

    it('does not move a model that already fills its footprint', () => {
        const full = furniture3dAnchorShift({ w: 1, d: 1, walls: { back: true, left: true } }, { w: fill, d: fill });
        expect(full.dx).toBeCloseTo(0, 12);
        expect(full.dz).toBeCloseTo(0, 12);
    });
});

describe('furniture3dSpotPlan: walls', () => {
    const def = getFurnitureDef('bookshelf')!;
    const piece = (x: number, y: number): PlacedItem => ({ instanceId: 'b1', furnitureId: def.id, x, y, rot: 0, layer: def.layer });

    it('carries the walls a room piece lies on, and none in the yard', () => {
        const fp = footprintSize(def, { rot: 0 });
        expect(furniture3dSpotPlan(room, piece(0, 1), def, false).walls).toEqual({ back: true, left: true });
        expect(furniture3dSpotPlan(room, piece(room.w - fp.w, 2), def, false).walls).toEqual({ right: true });
        expect(furniture3dSpotPlan(room, piece(2, 2), def, false).walls).toBeUndefined();
        expect(furniture3dSpotPlan({ id: EXTERIOR_ID, w: 6, h: 6, placed: [] }, piece(0, 1), def, false).walls).toBeUndefined();
    });

    it('does not change where the spot is or how big', () => {
        const plan = furniture3dSpotPlan(room, piece(0, 1), def, false);
        const fp = footprintSize(def, { rot: 0 });
        expect(plan.col).toBe(fp.w / 2);
        expect(plan.row).toBe(1 + fp.h / 2);
        expect(plan.w).toBe(fp.w * HOME_3D.cellWorld);
    });
});

describe('furniture3dSpotPlan: a piece on a host (#4859)', () => {
    it("asks the placement, not the row: an object-layer row on a table's top stands small on its own cell", () => {
        const { room: layout, host, decor, floor } = decorOnHost();
        const def = getFurnitureDef(decor.furnitureId)!;
        expect(def.layer).toBe('object');
        const side = HOME_3D.cellWorld * (FURNITURE_3D_FIT.surfaceFill / FURNITURE_3D_FIT.footprintFill);
        expect(furniture3dSpotPlan(layout, decor, def, false)).toEqual({ col: decor.x + 0.5, row: decor.y + 0.5, w: side, d: side, on: host.instanceId });
        // The same row on the floor fills its footprint, on no host.
        const own = furniture3dSpotPlan(layout, floor, def, false);
        expect(own.on).toBeUndefined();
        expect(own.w).toBe(HOME_3D.cellWorld);
    });
});

describe('FURNITURE_3D_FIT_ROWS', () => {
    it('keys every row to a model slot', () => {
        for (const id of Object.keys(FURNITURE_3D_FIT_ROWS)) expect(Object.prototype.hasOwnProperty.call(MODEL_REGISTRY, id), id).toBe(true);
    });

    it('turns the room\'s +x Tripo pieces to face the room, and stands the fence at its own size', () => {
        for (const id of ['bed', 'chair_wood', 'lamp', 'bookshelf']) expect(furniture3dFitRow(id).yaw, id).toBe(-Math.PI / 2);
        // The table was generated facing +Z: unturned, its planks run across the room as its 2D top's do (facing audit, 2026-11-29).
        expect(furniture3dFitRow('table').yaw).toBeUndefined();
        expect(furniture3dFitRow('fence').ownSize).toBe(true);
        expect(furniture3dFitRow('bench')).toEqual({});
    });
});
