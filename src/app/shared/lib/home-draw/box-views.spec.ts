import { describe, expect, it } from 'vitest';
import { getFurnitureDef } from '../../config/furniture-registry';
import {
    BOX_BACK_EDGE, BOX_FACE_FLOOR, boxBack, boxSide, boxSilhouette, boxView, composeBoxView, composeFloorTop, floorTopExtension, shadeBoxFace,
} from './box-views';

const def = { ...getFurnitureDef('table')!, footprint: { w: 2, h: 1 }, art: { w: 32, h: 24 }, boxTop: 4, feet: 2 };

describe('box views', () => {
    it('pins strips, quarter turns and foreshortening at every rotation', () => {
        for (const rot of [1, 2, 3]) {
            const view = boxView(def, rot);
            expect(view.top).toEqual({ x: 0, y: 0, w: 32, h: 4 });
            expect(view.front).toEqual({ x: 0, y: 4, w: 32, h: 18 });
            expect(view.turn).toBe(rot);
            expect(view.back).toBe(rot === 2);
            expect([view.w, view.h, view.topHeight, view.scaleX, view.scaleY]).toEqual(rot === 2 ? [32, 24, 4, 1, 1] : [16, 28, 8, 4, 0.25]);
        }
    });

    it('turns labelled top pixels exactly and keeps the feet transparent', () => {
        const row = { ...def, art: { w: 2, h: 4 }, boxTop: 2, feet: 1, footprint: { w: 1, h: 1 } };
        const data = new Uint8Array(2 * 4 * 4);
        [10, 20, 30, 40, 80, 80].forEach((r, i) => data.set([r, 0, 0, 255], i * 4));
        const image = { width: 2, height: 4, data };
        const half = composeBoxView(row, image, 2);
        expect([half.data[0], half.data[4], half.data[8], half.data[12]]).toEqual([40, 30, 20, 10]);
        expect(half.data.slice(-8)).toEqual(new Uint8Array(8));
    });

    it('resamples both quarter turns from the rotated top, and shades only the side', () => {
        const row = { ...def, art: { w: 16, h: 24 }, boxTop: 8, feet: 0, footprint: { w: 1, h: 1 } };
        const data = new Uint8Array(4 * 6 * 4);
        for (let i = 0; i < 24; i++) data.set([i < 8 ? (i + 1) * 10 : 100, 0, 0, 255], i * 4);
        const image = { width: 4, height: 6, data };
        const reds = (rot: number) => Array.from(composeBoxView(row, image, rot).data).filter((_, i) => i % 4 === 0);
        expect(reds(1).slice(0, 8)).toEqual([60, 60, 20, 20, 80, 80, 40, 40]);
        expect(reds(3).slice(0, 8)).toEqual([30, 30, 70, 70, 10, 10, 50, 50]);
        expect(reds(1).slice(8)).toEqual(Array<number>(16).fill(80));
    });

    it('cuts the back to the mirrored silhouette, in shaded edge colors with a one-pixel outline', () => {
        // Six columns: the first clear (a margin), the second outline ink, the rest body.
        const width = 6;
        const data = new Uint8Array(width * 4 * 4);
        for (let y = 0; y < 4; y++) for (let x = 1; x < width; x++) {
            data.set([...(x === 1 ? [30, 16, 13] : [200, 100, 40]), 255], (y * width + x) * 4);
        }
        const back = boxBack({ width, height: 4, data }, 0, 4);
        const at = (x: number, y: number) => Array.from(back.data.slice((y * width + x) * 4, (y * width + x + 1) * 4));
        // Seen from behind the margin is on the right, and clear.
        for (let y = 0; y < 4; y++) expect(at(5, y)).toEqual([0, 0, 0, 0]);
        expect(at(0, 1)).toEqual([...BOX_BACK_EDGE, 255]);
        expect(at(4, 1)).toEqual([...BOX_BACK_EDGE, 255]);
        // Inside, the edge's body color (never the ink) shaded 35%.
        expect(at(1, 1)).toEqual([130, 65, 26, 255]);
        expect(at(3, 2)).toEqual([130, 65, 26, 255]);
    });

    it('stands the sides on the art, not the canvas, and leaves a row that does not reach a side clear', () => {
        const width = 10;
        const height = 5;
        const data = new Uint8Array(width * height * 4);
        // Rows 0-3 span columns 2-7; row 4 only columns 4-5.
        for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
            if (y < 4 ? x >= 2 && x <= 7 : x === 4 || x === 5) data.set([x < 5 ? 160 : 90, 120, 80, 255], (y * width + x) * 4);
        }
        const image = { width, height, data };
        const silhouette = boxSilhouette(image, 0, height);
        expect([silhouette.left, silhouette.right]).toEqual([2, 8]);
        const left = boxSide(silhouette, 'left');
        const right = boxSide(silhouette, 'right');
        expect(Array.from(left.data.slice(0, 4))).toEqual([128, 96, 64, 255]);
        expect(Array.from(right.data.slice(0, 4))).toEqual([72, 96, 64, 255]);
        expect(left.data[4 * 4 + 3]).toBe(0);
        expect(right.data[4 * 4 + 3]).toBe(0);
        // A fully clear front draws neither side nor back.
        const clear = { width, height, data: new Uint8Array(width * height * 4) };
        const none = boxSilhouette(clear, 0, height);
        expect(boxSide(none, 'left').data.every(v => v === 0)).toBe(true);
        expect(boxBack(clear, 0, height).data.every(v => v === 0)).toBe(true);
    });

    it('lifts a shaded color that would land near black, keeping its hue', () => {
        expect(shadeBoxFace([200, 100, 40], 0.65)).toEqual([130, 65, 26]);
        expect(shadeBoxFace([80, 40, 20], 0.65)).toEqual([BOX_FACE_FLOOR, 32, 16]);
        expect(shadeBoxFace([0, 0, 0], 0.65)).toEqual([BOX_FACE_FLOOR, BOX_FACE_FLOOR, BOX_FACE_FLOOR]);
    });

    it('borrows a neighbor row\'s body color for a row that is all ink at its edge', () => {
        const width = 4;
        const data = new Uint8Array(width * 3 * 4);
        for (let y = 0; y < 3; y++) for (let x = 0; x < width; x++) {
            data.set([...(y === 1 ? [20, 20, 20] : [150, 90, 50]), 255], (y * width + x) * 4);
        }
        const silhouette = boxSilhouette({ width, height: 3, data }, 0, 3);
        expect(silhouette.rows[1]!.left).toEqual([150, 90, 50]);
        expect(silhouette.rows[1]!.right).toEqual([150, 90, 50]);
    });
});

describe('original bed top extension', () => {
    it('inserts only blanket rows: every original pixel survives at the same scale', () => {
        const bed = getFurnitureDef('bed')!;
        const width = 48;
        const height = 54;
        const data = new Uint8Array(width * height * 4);
        for (let y = 0; y < height; y++) {
            for (let x = 0; x < width; x++) data.set([x, y, 99, 255], (y * width + x) * 4);
        }
        const view = composeFloorTop(bed, { width, height, data });
        expect(floorTopExtension(bed, height)).toBe(24);
        expect([view.width, view.height]).toEqual([48, 90]);
        expect(view.data.slice(0, 24 * width * 4)).toEqual(data.slice(0, 24 * width * 4));
        expect(view.data.slice(60 * width * 4)).toEqual(data.slice(24 * width * 4));
        for (let y = 24; y < 60; y++) {
            for (let x = 0; x < width; x++) {
                const pixel = [...view.data.slice((y * width + x) * 4, (y * width + x + 1) * 4)];
                expect(pixel).toEqual(x >= 6 && x < 42 ? [x, 24 + (y - 24) % 12, 99, 255] : [0, 0, 0, 0]);
            }
        }
        // Original 48×54 picture and inserted 48×36 band both use 2/3 display px per source px.
        expect(60 / view.height).toBe(36 / height);
    });
});
