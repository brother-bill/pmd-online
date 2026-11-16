import { describe, expect, it } from 'vitest';
import { BALANCE } from '../../../../shared/config/balance.config';
import { bakeShearFrames, gustAt, packShearSheets, plantMotion, plantShift, rustleShift, shearFrameIndex, shearOffset } from './plant-sway';

/**
 * Plants that each move their own way (square v5, owner 2026-10-23: "each
 * flower isn't moving in its own way"): seeded motion, a shear around the
 * base, a travelling gust, a rustle, and reduced motion standing still.
 */

const tuning = BALANCE.plantSway;

describe('plantMotion', () => {
    it('is the plant\'s own: different seeds, different period, amplitude and phase', () => {
        const motions = [1, 2, 3, 4, 5, 6, 7, 8].map(seed => plantMotion('flower', seed));
        expect(new Set(motions.map(m => m.periodMs.toFixed(2))).size).toBe(motions.length);
        expect(new Set(motions.map(m => m.phase.toFixed(3))).size).toBe(motions.length);
        expect(new Set(motions.map(m => m.amplitudePx.toFixed(3))).size).toBe(motions.length);
    });

    it('is the same on every client, and inside its kind\'s ranges', () => {
        expect(plantMotion('bush', 42)).toEqual(plantMotion('bush', 42));
        for (const kind of ['flower', 'bush', 'tuft'] as const) {
            for (let seed = 0; seed < 50; seed++) {
                const m = plantMotion(kind, seed * 7919);
                expect(m.periodMs).toBeGreaterThanOrEqual(tuning[kind].periodMs.min);
                expect(m.periodMs).toBeLessThanOrEqual(tuning[kind].periodMs.max);
                expect(m.amplitudePx).toBeGreaterThanOrEqual(tuning[kind].amplitudePx.min);
                expect(m.amplitudePx).toBeLessThanOrEqual(tuning[kind].amplitudePx.max);
            }
        }
    });

    it('two neighbours in one bed are out of step (not one block sliding, as v4\'s sheets did)', () => {
        const a = plantMotion('flower', 977);
        const b = plantMotion('flower', 2654436738);
        let differ = 0;
        for (let t = 0; t < 10_000; t += 50) if (plantShift(a, 100, t, false) !== plantShift(b, 104, t, false)) differ++;
        expect(differ).toBeGreaterThan(40);
    });
});

describe('the shear', () => {
    it('the base never moves, the tip moves the whole offset, and nothing between moves more', () => {
        const pivot = 12;
        expect(shearOffset(pivot, pivot, 2)).toBe(0);
        expect(shearOffset(pivot + 3, pivot, 2)).toBe(0);
        expect(shearOffset(0, pivot, 2)).toBe(2);
        expect(shearOffset(0, pivot, -2)).toBe(-2);
        let last = 2;
        for (let row = 0; row <= pivot; row++) {
            const dx = shearOffset(row, pivot, 2);
            expect(dx).toBeLessThanOrEqual(last);
            last = dx;
        }
    });

    it('bakes whole-pixel frames: the rest frame is the sheet exactly, every frame keeps every pixel', () => {
        const w = 3;
        const h = 4;
        const pixels = new Uint8ClampedArray(w * h * 4);
        for (let i = 0; i < w * h; i++) pixels.set([i * 10, 255 - i, i, 255], i * 4);
        const sheet = bakeShearFrames(pixels, w, h, 3, 2);
        expect(sheet.frames).toBe(5);
        expect(sheet.frameWidth).toBe(7);
        const rowOf = (frame: number, y: number) =>
            Array.from(sheet.pixels.subarray((y * sheet.frameWidth * 5 + frame * sheet.frameWidth) * 4, (y * sheet.frameWidth * 5 + (frame + 1) * sheet.frameWidth) * 4));
        const rest = shearFrameIndex(0, 2);
        for (let y = 0; y < h; y++) {
            const row = rowOf(rest, y);
            expect(row.slice(2 * 4, 5 * 4)).toEqual(Array.from(pixels.subarray(y * w * 4, (y + 1) * w * 4)));
        }
        // Frame +2: the top row sits 2 px right, the base row where it was.
        expect(rowOf(shearFrameIndex(2, 2), 0).slice(4 * 4, 7 * 4)).toEqual(Array.from(pixels.subarray(0, w * 4)));
        expect(rowOf(shearFrameIndex(2, 2), 3).slice(2 * 4, 5 * 4)).toEqual(Array.from(pixels.subarray(3 * w * 4, 4 * w * 4)));
        // Every frame holds exactly the sheet's opaque pixels, no more, no fewer.
        for (let frame = 0; frame < 5; frame++) {
            let opaque = 0;
            for (let y = 0; y < h; y++) for (let x = 0; x < 7; x++) if (rowOf(frame, y)[x * 4 + 3] === 255) opaque++;
            expect(opaque).toBe(w * h);
        }
    });
});

describe('the gust', () => {
    it('crosses the map west to east: a western plant leans first, its eastern neighbour after', () => {
        const peakAt = (x: number) => {
            let best = 0;
            let when = 0;
            for (let t = 0; t < tuning.gust.everyMs; t += 10) {
                const g = gustAt(x, t);
                if (g > best) { best = g; when = t; }
            }
            return when;
        };
        const west = peakAt(100);
        const east = peakAt(300);
        expect(east).toBeGreaterThan(west);
        expect(east - west).toBeCloseTo((200 / tuning.gust.speedPxPerS) * 1000, -2);
    });

    it('is 0..1, and 0 away from its front', () => {
        for (let t = 0; t < 20_000; t += 333) {
            for (const x of [0, 200, 500, 900]) {
                const g = gustAt(x, t);
                expect(g).toBeGreaterThanOrEqual(0);
                expect(g).toBeLessThanOrEqual(1);
            }
        }
        expect(gustAt(900, 0)).toBe(0);
    });
});

describe('plantShift', () => {
    const motion = plantMotion('bush', 12);

    it('reduced motion: every plant stands still, gust, rustle and all', () => {
        for (let t = 0; t < 10_000; t += 77) expect(plantShift(motion, 200, t, true, 100)).toBe(0);
    });

    it('is whole px and held to the baked frames', () => {
        for (let t = 0; t < 20_000; t += 41) {
            const s = plantShift(motion, 200, t, false, t % 500);
            expect(Number.isInteger(s)).toBe(true);
            expect(Math.abs(s)).toBeLessThanOrEqual(tuning.maxShiftPx);
        }
    });

    it('a rustle shakes and settles: nothing before it, nothing after its time', () => {
        expect(rustleShift(-1)).toBe(0);
        expect(rustleShift(tuning.rustle.ms)).toBe(0);
        const peak = Math.max(...Array.from({ length: 50 }, (_, i) => Math.abs(rustleShift((i / 50) * tuning.rustle.ms))));
        expect(peak).toBeGreaterThan(1);
        expect(Math.abs(rustleShift(tuning.rustle.ms * 0.95))).toBeLessThan(peak / 2);
    });
});

describe('packShearSheets', () => {
    it('places every baked sheet on one canvas, none overlapping, each a pad clear of the next and of the edge', () => {
        const sheets = [
            { id: 'a', w: 300, h: 40 }, { id: 'b', w: 500, h: 12 }, { id: 'c', w: 700, h: 30 },
            { id: 'd', w: 120, h: 40 }, { id: 'e', w: 1000, h: 5 }, { id: 'f', w: 64, h: 64 },
        ];
        const { cells, width, height } = packShearSheets(sheets, 1024, 1);
        expect(width).toBe(1024);
        const rects = sheets.map(sheet => ({ ...sheet, ...cells.get(sheet.id)! }));
        for (const r of rects) {
            expect(r.x).toBeGreaterThanOrEqual(1);
            expect(r.y).toBeGreaterThanOrEqual(1);
            expect(r.x + r.w + 1).toBeLessThanOrEqual(width);
            expect(r.y + r.h + 1).toBeLessThanOrEqual(height);
            for (const o of rects) {
                if (o === r) continue;
                const apart = r.x + r.w + 1 <= o.x - 1 || o.x + o.w + 1 <= r.x - 1 || r.y + r.h + 1 <= o.y - 1 || o.y + o.h + 1 <= r.y - 1;
                expect(apart, `${r.id} and ${o.id}`).toBe(true);
            }
        }
    });

    it('a sheet wider than the canvas widens it rather than spilling off', () => {
        const { cells, width } = packShearSheets([{ id: 'wide', w: 1500, h: 3 }], 1024, 1);
        expect(width).toBe(1502);
        expect(cells.get('wide')).toEqual({ x: 1, y: 1 });
    });

    it('is the same layout for the same sheets in any order', () => {
        const sheets = [{ id: 'a', w: 30, h: 4 }, { id: 'b', w: 30, h: 4 }, { id: 'c', w: 50, h: 9 }];
        const one = packShearSheets(sheets, 64);
        const two = packShearSheets([...sheets].reverse(), 64);
        expect([...two.cells.entries()].sort()).toEqual([...one.cells.entries()].sort());
    });
});
