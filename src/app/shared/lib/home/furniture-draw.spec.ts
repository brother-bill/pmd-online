import { describe, expect, it } from 'vitest';
import { getFurnitureDef } from '../../config/furniture-registry';
import type { FurnitureDef } from '../../config/furniture-registry';
import {
    CELL_PX,
    ROW_DEPTH_STEP,
    WALL_FACE_PX,
    artSize,
    castsShadow,
    cellToWorld,
    propDepth,
    propDrawBox,
    shadowBox,
    worldToCell,
} from './furniture-draw';
import type { PlacedItem } from './placement';

/**
 * Feet-anchoring (design doc 31 §2.3, ticket D2).
 *
 * The bug this replaces was invisible to every test the app had: a statue
 * drew at 16×16 instead of 32×32 and nothing about that is an error, a
 * warning, or a changed signal — it is simply a squashed picture, and the
 * only thing that ever noticed was a human looking at the screen. So the
 * maths is a pure module and these are the numbers a human would check.
 */

const ORIGIN = { x: 100, y: 200 };

/** A placement, with the fields the draw maths reads. */
function at(furnitureId: string, x: number, y: number, rot: 0 | 1 | 2 | 3 = 0): PlacedItem {
    const def = getFurnitureDef(furnitureId)!;
    return { instanceId: `${furnitureId}-1`, furnitureId, x, y, rot, layer: def.layer };
}

describe('artSize (doc 31 §2.3)', () => {
    // `rug_long` got real art on 2026-10-04, so the 3×1 row with no `art`
    // these two need is built from it: a non-square footprint is what makes
    // the rotated case say anything.
    const artless = (): FurnitureDef => ({ ...getFurnitureDef('rug_long')!, art: undefined });

    it('defaults to the footprint, so every pre-D2 row draws exactly as it did', () => {
        const rug = artless(); // 3×1, no art declared
        expect(rug.art).toBeUndefined();
        expect(artSize(rug, 0)).toEqual({ w: 3 * CELL_PX, h: 1 * CELL_PX });
        // …and the one real row still drawing as a labelled primitive.
        const tiles = getFurnitureDef('floor_tiles')!;
        expect(tiles.art).toBeUndefined();
        expect(artSize(tiles, 0)).toEqual({ w: 2 * CELL_PX, h: 2 * CELL_PX });
    });

    it('follows the ROTATED footprint when it is defaulting', () => {
        expect(artSize(artless(), 1)).toEqual({ w: 1 * CELL_PX, h: 3 * CELL_PX });
    });

    it('uses a declared art size as is — the statues are 32² on one cell', () => {
        const statue = getFurnitureDef('statue_guild')!;
        expect(statue.footprint).toEqual({ w: 1, h: 1 });
        expect(artSize(statue, 0)).toEqual({ w: 32, h: 32 });
    });

    it('does not rotate a declared art size: the sheet is mirrored, not turned', () => {
        const statue = getFurnitureDef('statue_guild')!;
        for (const rot of [0, 1, 2, 3]) {
            expect(artSize(statue, rot)).toEqual({ w: 32, h: 32 });
        }
    });
});

describe('propDrawBox — the feet land on the footprint (doc 31 §2.3)', () => {
    it('plants a 1×1 piece with 24×48 art on the cells bottom-centre', () => {
        // The ticket's own example. `art` is declared here rather than taken
        // from a row, because the POINT is the maths, not the catalogue: any
        // row D6 draws a tall bookshelf for lands on exactly this.
        const tall = { ...getFurnitureDef('bookshelf')!, art: { w: 24, h: 48 } } as FurnitureDef;
        const box = propDrawBox(tall, { x: 3, y: 5, rot: 0 }, ORIGIN);

        // Bottom-centre of cell (3,5): x = 100 + 3.5×16, y = 200 + 6×16.
        expect(box.x).toBe(ORIGIN.x + 3.5 * CELL_PX);
        expect(box.y).toBe(ORIGIN.y + 6 * CELL_PX);
        expect({ w: box.w, h: box.h }).toEqual({ w: 24, h: 48 });
        // The art is three cells tall on a one-cell base: it overhangs
        // UPWARD (doc 31 §3) and its top is above the cell it stands in.
        expect(box.y - box.h).toBeLessThan(cellToWorld(ORIGIN, 3, 5).y);
    });

    it('centres a multi-cell piece across its width and stands it on its last row', () => {
        const bed = getFurnitureDef('bed')!; // 2×3
        const box = propDrawBox(bed, { x: 2, y: 1, rot: 0 }, ORIGIN);
        expect(box.x).toBe(ORIGIN.x + 3 * CELL_PX); // 2 + 2/2
        expect(box.y).toBe(ORIGIN.y + 4 * CELL_PX); // 1 + 3 rows down
        expect(box.bottomRow).toBe(3);
    });

    it('hangs a wall item centred on the two-cell wall face (#1583)', () => {
        // Wall pieces may only be placed on row 0 (`isWallCell`), and the
        // face that row draws is `WALL_FACE_PX` tall: row 0 plus the row
        // above it. A painting stood feet-first on the wall line sat on the
        // skirting board; it hangs in the middle of the face instead.
        const painting = getFurnitureDef('painting_large')!;
        const box = propDrawBox(painting, { x: 1, y: 0, rot: 0 }, ORIGIN);
        const faceBottom = ORIGIN.y + CELL_PX;
        const faceTop = faceBottom - WALL_FACE_PX;
        expect(WALL_FACE_PX).toBe(32);
        // Origin (0.5, 1): the picture spans [y - h, y], centred on the face.
        expect(box.y - box.h / 2).toBe((faceTop + faceBottom) / 2);
        expect(box.y).toBeLessThanOrEqual(faceBottom);
        expect(box.y - box.h).toBeGreaterThanOrEqual(faceTop);
        expect(box.bottomRow).toBe(0);
    });

    it('never hangs art taller than the face below the wall line', () => {
        const tall = { ...getFurnitureDef('painting_large')!, art: { w: 16, h: 48 } };
        const box = propDrawBox(tall, { x: 1, y: 0, rot: 0 }, ORIGIN);
        expect(box.y).toBe(ORIGIN.y + CELL_PX);
    });

    it('stands everything that is not wall art on its own cell, as before', () => {
        const stool = getFurnitureDef('stump_chair_indoors')!;
        expect(stool.layer).not.toBe('wall');
        expect(propDrawBox(stool, { x: 1, y: 2, rot: 0 }, ORIGIN).y).toBe(ORIGIN.y + 3 * CELL_PX);
    });

    it('mirrors the 2- and 4-rotation art, and never the 1-rotation art', () => {
        const pot = getFurnitureDef('pot')!; // rotations: 2
        expect(propDrawBox(pot, { x: 0, y: 0, rot: 0 }, ORIGIN).flipX).toBe(false);
        expect(propDrawBox(pot, { x: 0, y: 0, rot: 1 }, ORIGIN).flipX).toBe(true);
    });

    it('is the inverse of the cell round trip it shares an origin with', () => {
        const cell = worldToCell(ORIGIN, ORIGIN.x + 2.5 * CELL_PX, ORIGIN.y + 3.5 * CELL_PX);
        expect(cell).toEqual({ x: 2, y: 3 });
    });
});

describe('propDepth — a tall prop sorts against a walker (doc 31 §2.3)', () => {
    const BAND = 100;

    it('sorts two pieces in the same band by the row they stand on', () => {
        expect(propDepth(BAND, 3)).toBeGreaterThan(propDepth(BAND, 2));
    });

    it('keeps a whole rooms worth of rows inside its own band', () => {
        // Rooms are at most 12 cells deep (BALANCE.homeRoomsByTier), so the
        // row term can never reach the next band one unit up. That is the
        // reason it is a hundredth and not a whole number.
        expect(propDepth(BAND, 12)).toBeLessThan(BAND + 1);
        expect(ROW_DEPTH_STEP * 12).toBeLessThan(1);
    });

    it('puts a 2-tall prop BEHIND someone standing one row below it', () => {
        // The case doc 31 §2.3 names: a bookshelf at rows 2–3 and a resident
        // walking past on row 4. The shelf's art covers rows 1–3; the walker
        // is in front of it and must draw over it.
        const shelf = { ...getFurnitureDef('bookshelf')!, art: { w: 16, h: 32 } } as FurnitureDef;
        const box = propDrawBox(shelf, { x: 1, y: 3, rot: 0 }, ORIGIN);
        const shelfDepth = propDepth(BAND, box.bottomRow);
        const walkerBelow = propDepth(BAND, 4);
        const walkerAbove = propDepth(BAND, 2);

        expect(walkerBelow).toBeGreaterThan(shelfDepth);
        // …and someone on the row ABOVE is behind it, which is the half of
        // this that a fixed "residents above furniture" band always got wrong.
        expect(walkerAbove).toBeLessThan(shelfDepth);
    });
});

describe('the ground shadow (doc 31 §1)', () => {
    it('is drawn for standing objects only', () => {
        expect(castsShadow(getFurnitureDef('chest')!)).toBe(true); // object
        expect(castsShadow(getFurnitureDef('rug_round')!)).toBe(false); // rug
        expect(castsShadow(getFurnitureDef('flowers_town_1')!)).toBe(false); // floor
        expect(castsShadow(getFurnitureDef('painting_small')!)).toBe(false); // wall
        expect(castsShadow(getFurnitureDef('vase')!)).toBe(false); // surface
    });

    it('never shadows a labelled placeholder — a diagram casts nothing', () => {
        // A STANDING placeholder: an object-layer row that would cast one if
        // it had art (bookshelf did, as a placeholder, until 2026-10-04).
        const standing = getFurnitureDef('bookshelf')!;
        expect(castsShadow(standing)).toBe(true);
        const placeholder = { ...standing, baseTexture: '', placeholder: true };
        expect(castsShadow(placeholder)).toBe(false);
    });

    it('sizes the blob from the FOOTPRINT, not from the picture', () => {
        // A statue is 32² of art on a 16px base: the thing it touches the
        // floor with is one cell wide, and so is its shadow.
        const statue = getFurnitureDef('statue_guild')!;
        const blob = shadowBox(statue, at('statue_guild', 4, 4), ORIGIN);
        expect(blob.w).toBe(CELL_PX * 0.75);
        expect(blob.h).toBeLessThan(CELL_PX);
        // Under the feet, not under the row behind them.
        const box = propDrawBox(statue, at('statue_guild', 4, 4), ORIGIN);
        expect(blob.x).toBe(box.x);
        expect(blob.y).toBeLessThan(box.y);
        expect(box.y - blob.y).toBeLessThan(CELL_PX / 2);
    });
});
