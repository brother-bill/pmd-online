import type Phaser from 'phaser';
import { ensureTurnaroundRegions } from '../../../features/home/scenes/placed-props';
import { propKey } from '../../../features/home/scenes/interior-set';
import { describe, expect, it, vi } from 'vitest';
import { getFurnitureDef } from '../../config/furniture-registry';
import type { FurnitureDef } from '../../config/furniture-registry';
import {
    CELL_PX,
    floorTopDrawBox,
    ROW_DEPTH_STEP,
    WALL_FACE_PX,
    artSize,
    castsShadow,
    cellToWorld,
    feetOffset,
    propDepth,
    propDrawBox,
    quarterTurnBox,
    shadowBox,
    worldToCell,
    worldToTile,
    turnedFrame,
} from './furniture-draw';
import { footprintSize } from '../home-layout/placement';
import type { PlacedItem } from '../home-layout/placement';
import { useFurnitureShapes } from '../../../../testing/furniture-shapes';

useFurnitureShapes();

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
        // …which is exactly the size `floor_tiles` declares for its 2×2 art.
        const tiles = getFurnitureDef('floor_tiles')!;
        expect(artSize(tiles, 0)).toEqual({ w: 2 * CELL_PX, h: 2 * CELL_PX });
        expect(artSize({ ...tiles, art: undefined }, 0)).toEqual(artSize(tiles, 0));
    });

    it('follows the ROTATED footprint when it is defaulting', () => {
        expect(artSize(artless(), 1)).toEqual({ w: 1 * CELL_PX, h: 3 * CELL_PX });
    });

    it('uses a declared art size as is — the statues are 32² on two cells', () => {
        const statue = getFurnitureDef('statue_guild')!;
        expect(statue.footprint).toEqual({ w: 2, h: 1 });
        expect(artSize(statue, 0)).toEqual({ w: 32, h: 32 });
    });

    it('does not rotate a declared art size: the sheet is mirrored, not turned', () => {
        const statue = getFurnitureDef('statue_guild')!;
        for (const rot of [0, 1, 2, 3]) {
            expect(artSize(statue, rot)).toEqual({ w: 32, h: 32 });
        }
    });

    it('draws the turned view at its own box when the row declares artRot (doc 56 §1.1)', () => {
        // A 2×1 bench turned a quarter stands on 1×2 cells. One 32×16 box
        // for both would stick out a cell sideways; `artRot` is rot 1's own.
        const bench = { ...getFurnitureDef('bench')!, turnaround: undefined, art: { w: 32, h: 20 }, artRot: { w: 16, h: 36 } };
        expect(artSize(bench, 0)).toEqual({ w: 32, h: 20 });
        expect(artSize(bench, 1)).toEqual({ w: 16, h: 36 });
        expect(artSize(bench, 2)).toEqual({ w: 32, h: 20 });
        expect(artSize(bench, 3)).toEqual({ w: 16, h: 36 });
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

    it('mirrors a turned SQUARE piece at rot 1 and 2', () => {
        const pot = getFurnitureDef('pot')!; // 1×1, rotations: 2
        expect(propDrawBox(pot, { x: 0, y: 0, rot: 0 }, ORIGIN).flipX).toBe(false);
        expect(propDrawBox(pot, { x: 0, y: 0, rot: 1 }, ORIGIN).flipX).toBe(true);
        const square = { ...getFurnitureDef('bed')!, turnaround: undefined, footprint: { w: 2, h: 2 } }; // rotations: 4
        expect([0, 1, 2, 3].map(rot => propDrawBox(square, { x: 0, y: 0, rot: rot as PlacedItem['rot'] }, ORIGIN).flipX))
            .toEqual([false, true, true, false]);
    });

    it('never mirrors a non-square footprint, at any rotation (doc 56 §1.1)', () => {
        // A mirrored 2×1 bench at rot 1 is the rot-0 picture on 1×2 cells —
        // which sticks out sideways.
        for (const id of ['bench', 'stove', 'bed', 'rug_long']) {
            const def = getFurnitureDef(id)!;
            expect(def.footprint.w, id).not.toBe(def.footprint.h);
            for (const rot of [0, 1, 2, 3] as const) {
                expect(propDrawBox(def, { x: 0, y: 0, rot }, ORIGIN).flipX, `${id} rot ${rot}`).toBe(false);
            }
        }
    });

    it('draws the rotatedTexture at rot 1 and 3, and the base sheet otherwise', () => {
        const bench = { ...getFurnitureDef('bench')!, turnaround: undefined };
        expect(propDrawBox(bench, { x: 0, y: 0, rot: 1 }, ORIGIN).sheet).toBe(bench.baseTexture);
        const turned = { ...bench, artRot: { w: 16, h: 36 }, rotatedTexture: 'Bench_Wood_Side.None' };
        expect(propDrawBox(turned, { x: 0, y: 0, rot: 0 }, ORIGIN).sheet).toBe(bench.baseTexture);
        expect(propDrawBox(turned, { x: 0, y: 0, rot: 1 }, ORIGIN).sheet).toBe('Bench_Wood_Side.None');
        // …stood on the TURNED cells: 1 wide, 2 deep, from (3, 2).
        const box = propDrawBox(turned, { x: 3, y: 2, rot: 1 }, ORIGIN);
        expect({ x: box.x, y: box.y, w: box.w, h: box.h }).toEqual({
            x: ORIGIN.x + 3.5 * CELL_PX,
            y: ORIGIN.y + 4 * CELL_PX,
            w: 16,
            h: 36,
        });
    });

    it('is the inverse of the cell round trip it shares an origin with', () => {
        const cell = worldToCell(ORIGIN, ORIGIN.x + 2.5 * CELL_PX, ORIGIN.y + 3.5 * CELL_PX);
        expect(cell).toEqual({ x: 2, y: 3 });
    });
});

describe('feet — the PNG\'s empty rows below the contact line (doc 56 §1.2)', () => {
    it('drops the sprite by `feet`, so the drawn feet meet the footprint\'s bottom edge', () => {
        // The chest's 40² frame draws at 16² with 8 clear source rows under
        // it: 3 display px of air the audit's `fix-anchor` took away.
        const chest = getFurnitureDef('chest')!;
        expect(chest.feet).toBe(3);
        const box = propDrawBox(chest, { x: 2, y: 3, rot: 0 }, ORIGIN);
        const contact = ORIGIN.y + 4 * CELL_PX;
        expect(box.feet).toBe(3);
        expect(box.y).toBe(contact + 3);
        // Same row, same depth: dropping the picture does not move the piece.
        expect(box.bottomRow).toBe(3);
    });

    it('is zero for a row that declares none', () => {
        const stool = getFurnitureDef('stump_chair_indoors')!;
        expect(stool.feet).toBeUndefined();
        const box = propDrawBox(stool, { x: 1, y: 2, rot: 0 }, ORIGIN);
        expect(box.feet).toBe(0);
        expect(box.y).toBe(ORIGIN.y + 3 * CELL_PX);
    });

    it('keeps the shadow on the contact line, not under the dropped sprite', () => {
        const chest = getFurnitureDef('chest')!;
        const stool = getFurnitureDef('stump_chair_indoors')!;
        // Two pieces on the same row stand on the same floor, whatever
        // padding their PNGs carry.
        expect(shadowBox(chest, at('chest', 2, 3), ORIGIN).y).toBe(shadowBox(stool, at('stump_chair_indoors', 2, 3), ORIGIN).y);
        expect(shadowBox(chest, at('chest', 2, 3), ORIGIN).y).toBe(ORIGIN.y + 4 * CELL_PX - 2);
    });

    it('uses the turned view\'s own feet at rot 1 and 3', () => {
        const turned = {
            ...getFurnitureDef('bench')!, turnaround: undefined,
            feet: 2,
            artRot: { w: 16, h: 36, feet: 5 },
            rotatedTexture: 'Bench_Wood_Side.None',
        };
        expect([0, 1, 2, 3].map(rot => feetOffset(turned, rot))).toEqual([2, 5, 2, 5]);
        expect(propDrawBox(turned, { x: 0, y: 0, rot: 1 }, ORIGIN).y).toBe(ORIGIN.y + 2 * CELL_PX + 5);
        // An artRot with no feet of its own drops nothing: it is another PNG.
        expect(feetOffset({ ...turned, artRot: { w: 16, h: 36 } }, 1)).toBe(0);
    });

    it('never moves a wall piece, which hangs and has no feet', () => {
        const painting = { ...getFurnitureDef('painting_large')!, feet: 4 };
        expect(feetOffset(painting, 0)).toBe(0);
        expect(propDrawBox(painting, { x: 1, y: 0, rot: 0 }, ORIGIN))
            .toEqual(propDrawBox(getFurnitureDef('painting_large')!, { x: 1, y: 0, rot: 0 }, ORIGIN));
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

    it('is not drawn under a piece standing on a host\'s top (#4859)', () => {
        const doll = getFurnitureDef('doll_eevee')!;
        expect(castsShadow(doll, { layer: 'object' })).toBe(true);
        expect(castsShadow(doll, { layer: 'surface' })).toBe(false);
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
        // The statue occupies two floor cells, so its shadow spans both;
        // the feet offset lowers the picture without moving its contact line.
        const statue = getFurnitureDef('statue_guild')!;
        const blob = shadowBox(statue, at('statue_guild', 4, 4), ORIGIN);
        expect(blob.w).toBe(2 * CELL_PX * 0.75);
        expect(blob.h).toBeLessThan(CELL_PX);
        // Under the feet, not under the row behind them.
        const box = propDrawBox(statue, at('statue_guild', 4, 4), ORIGIN);
        expect(blob.x).toBe(box.x);
        expect(box.feet).toBe(3);
        expect(blob.y).toBe(box.y - 3 - 2);
        expect(blob.y).toBeLessThan(box.y);
        expect(box.y - blob.y).toBeLessThan(CELL_PX / 2);
    });
});

it('draws composed box views at their own size without mirroring', () => {
    const def = { ...getFurnitureDef('table')!, footprint: { w: 2, h: 1 }, art: { w: 32, h: 24 }, boxTop: 4, feet: 2 };
    for (const rot of [1, 2, 3] as const) {
        const box = propDrawBox(def, { x: 1, y: 2, rot }, ORIGIN);
        expect([box.w, box.h]).toEqual(rot === 2 ? [32, 24] : [16, 28]);
        expect(box.flipX).toBe(false);
        expect(box.y - box.feet).toBe(ORIGIN.y + (2 + (rot === 2 ? 1 : 2)) * CELL_PX);
    }
});

vi.mock('phaser', async () => (await import('../../../../testing/phaser.mock')).phaserModuleMock());

describe('2D turnaround views (doc 58 §2.5–2.6)', () => {
    const piece = (frames: number): FurnitureDef => ({
        ...getFurnitureDef('bench')!, footprint: { w: 2, h: 1 }, rotations: 4,
        art: { w: 32, h: 20 }, feet: 2, boxTop: 4,
        turnaround: { sheet: `Turn${frames}_fixture`, art: { w: 32, h: 48 }, feet: 4, frames: frames === 8 ? ['S', null, 'W', null, 'N', null, 'E', null] : frames === 4 ? ['S', 'W', 'N', 'E'] : ['S', 'W'] },
    });

    it.each([2, 4, 8])('keeps front-on art at rot 0 and picks E/N/W from a %i-frame strip', frames => {
        const def = piece(frames);
        const front = propDrawBox(def, { x: 3, y: 2, rot: 0 }, ORIGIN);
        expect(front).toMatchObject({ w: 32, h: 20, feet: 2, sheet: def.baseTexture, flipX: false });
        expect(front.frame).toBeUndefined();
        expect(propKey(def, 0)).toBe(`furniture-${def.id}`);
        for (const rot of [1, 2, 3] as const) {
            const frame = frames === 8 ? rot * 2 : frames === 4 ? rot : rot % 2;
            const flipX = frames === 2 && rot >= 2;
            const w = rot === 2 ? 32 : 16;
            const box = propDrawBox(def, { x: 3, y: 2, rot }, ORIGIN);
            expect(turnedFrame(def, rot)).toEqual({ frame, flipX });
            expect(box).toEqual({
                x: ORIGIN.x + (3 + w / CELL_PX / 2) * CELL_PX,
                y: ORIGIN.y + (rot === 2 ? 3 : 4) * CELL_PX + w / 8,
                w, h: w * 1.5, feet: w / 8, bottomRow: rot === 2 ? 2 : 3,
                sheet: def.turnaround!.sheet, frame: `turnaround-${frame}`, flipX,
            });
            expect(propKey(def, rot)).toBe(`furniture-${def.id}-turnaround`);
            expect(shadowBox(def, { x: 3, y: 2, rot }, ORIGIN).y).toBe(box.y - box.feet - 2);
        }
    });

    it('adds named regions to the loaded strip once, without allocating textures', () => {
        const regions = new Set<string>();
        const add = vi.fn((name: string) => { regions.add(name); });
        const texture = {
            get: () => ({ cutWidth: 256, cutHeight: 48, cutX: 0, cutY: 0, sourceIndex: 0 }),
            has: (name: string) => regions.has(name), add,
        } as unknown as Phaser.Textures.Texture;
        ensureTurnaroundRegions(texture, 'Turn8_fixture');
        ensureTurnaroundRegions(texture, 'Turn8_fixture');
        expect(add).toHaveBeenCalledTimes(8);
        for (let frame = 0; frame < 8; frame++) {
            expect(add).toHaveBeenNthCalledWith(frame + 1, `turnaround-${frame}`, 0, frame * 32, 0, 32, 48);
        }
    });

    it('does not treat unsupported strip names as turned art', () => {
        expect(turnedFrame(piece(3), 1)).toBeNull();
    });
});

describe('the bed floor face', () => {
    it('covers its saved three rows while retaining the original sprite aspect and contact', () => {
        const bed = getFurnitureDef('bed')!;
        const item = at('bed', 2, 3);
        expect(floorTopDrawBox(bed, item, ORIGIN)).toEqual({ x: 132, y: 248, w: 32, h: 48 });
        expect(propDrawBox(bed, item, ORIGIN)).toMatchObject({ x: 148, y: 296, w: 32, h: 36, sheet: 'Bed_Wood.None' });
        for (const rot of [1, 2, 3] as const) {
            expect(floorTopDrawBox(bed, { ...item, rot }, ORIGIN)).toBeNull();
        }
        expect(floorTopDrawBox(getFurnitureDef('bench')!, item, ORIGIN)).toBeNull();
    });
});

describe('3D source padding is not a 2D drawing input', () => {
    it('keeps original art, cut, feet, position and saved footprint drawing at every rotation', () => {
        const def = getFurnitureDef('table')!;
        const opted = { ...def, boxTopSourceInset: 10 };
        for (const rot of [0, 1, 2, 3] as const) {
            const item = { x: 2, y: 2, rot };
            expect(propDrawBox(opted, item, { x: 0, y: 0 })).toStrictEqual(propDrawBox(def, item, { x: 0, y: 0 }));
        }
    });
});

describe('a free heading is drawn as its nearest quarter-turn, where it stands (doc 73 §6)', () => {
    it('is the plain footprint on a quarter-turn, so no layout before doc 73 moves', () => {
        for (const id of ['bench', 'bed', 'table', 'crate']) {
            const def = getFurnitureDef(id)!;
            for (const rot of [0, 1, 2, 3] as const) {
                const size = footprintSize(def, { rot });
                expect(quarterTurnBox(def, { x: 3, y: 2, rot })).toEqual({ x: 3, y: 2, ...size });
                expect(quarterTurnBox(def, { x: 3, y: 2, rot, heading: rot * 90 })).toEqual({ x: 3, y: 2, ...size });
            }
        }
    });

    it('centres the quarter-turn picture on the turned box the rules test', () => {
        const bench = getFurnitureDef('bench')!;
        const item = { x: 2, y: 2, rot: 0 as const, heading: 30 };
        const taken = footprintSize(bench, item);
        const drawn = quarterTurnBox(bench, item);
        expect(drawn.w).toBe(2);
        expect(drawn.h).toBe(1);
        expect(drawn.x + drawn.w / 2).toBeCloseTo(item.x + taken.w / 2, 9);
        expect(drawn.y + drawn.h / 2).toBeCloseTo(item.y + taken.h / 2, 9);
        const box = propDrawBox(bench, item, ORIGIN);
        expect(box.x).toBeCloseTo(ORIGIN.x + (item.x + taken.w / 2) * CELL_PX, 9);
        expect(box.bottomRow).toBeCloseTo(drawn.y + drawn.h - 1, 9);
        expect(box.sheet).toBe(propDrawBox(bench, { x: 2, y: 2, rot: 0 }, ORIGIN).sheet);
    });

    it('reads a point between grid lines as tiles, unfloored', () => {
        expect(worldToTile(ORIGIN, ORIGIN.x + 40, ORIGIN.y + 4)).toEqual({ x: 2.5, y: 0.25 });
        expect(worldToCell(ORIGIN, ORIGIN.x + 40, ORIGIN.y + 4)).toEqual({ x: 2, y: 0 });
    });
});
