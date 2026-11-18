import { describe, expect, it } from 'vitest';
import { BALANCE } from '../../../shared/config/balance.config';
import { FLOWER_STRIP_FRAME_COUNT, FLOWER_STRIP_FRAME_PX } from './flower-strip';
import {
    bakeFlowerStripSway,
    FLOWER_STRIP_PIVOT_ROW,
    flowerStripSwayFrameName,
    flowerStripSwayKey,
    flowerStripSways,
    flowerStripSwayWidth,
    flowerSwayMotion,
    flowerSwayShift,
} from './flower-strip-sway';

/**
 * The 2D strip beds' sway (flowers v2 follow-up): a whole-pixel shear about
 * the feet, baked per strip, the same motion for a bed's base and petals,
 * none for a seed or a wilt, and none under Reduce Motion.
 */

const MAX = BALANCE.plantSway.maxShiftPx;
const W = FLOWER_STRIP_FRAME_PX * FLOWER_STRIP_FRAME_COUNT;
const H = FLOWER_STRIP_FRAME_PX;

/** A strip whose every pixel says where it came from: R = stage, G = column, B = row, A = 255. */
function strip(): Uint8ClampedArray {
    const pixels = new Uint8ClampedArray(W * H * 4);
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
        pixels.set([Math.floor(x / FLOWER_STRIP_FRAME_PX), x % FLOWER_STRIP_FRAME_PX, y, 255], (y * W + x) * 4);
    }
    return pixels;
}

function pixelAt(sheet: ReturnType<typeof bakeFlowerStripSway>, name: string, x: number, y: number): number[] {
    const frame = sheet.frames.find(candidate => candidate.name === name)!;
    const at = ((frame.y + y) * sheet.width + frame.x + x) * 4;
    return [...sheet.pixels.subarray(at, at + 4)];
}

describe('the flower strip sway bake', () => {
    const sheet = bakeFlowerStripSway(strip(), W, H);

    it('cuts every stage into 2·max + 1 frames, each the frame plus max px either side', () => {
        expect(sheet.frames).toHaveLength(FLOWER_STRIP_FRAME_COUNT * (2 * MAX + 1));
        expect(sheet.frameWidth).toBe(FLOWER_STRIP_FRAME_PX + 2 * MAX);
        expect(new Set(sheet.frames.map(frame => frame.name)).size).toBe(sheet.frames.length);
        for (let stage = 0; stage < FLOWER_STRIP_FRAME_COUNT; stage++) {
            for (let shift = -MAX; shift <= MAX; shift++) {
                expect(sheet.frames.some(frame => frame.name === flowerStripSwayFrameName(stage, shift))).toBe(true);
            }
        }
        // Past the cap, the name holds at the last frame.
        expect(flowerStripSwayFrameName(2, MAX + 3)).toBe(flowerStripSwayFrameName(2, MAX));
    });

    it('keeps the rest frame the stage frame exactly', () => {
        for (let stage = 0; stage < FLOWER_STRIP_FRAME_COUNT; stage++) {
            for (const [x, y] of [[0, 0], [17, 9], [31, 31]]) {
                expect(pixelAt(sheet, flowerStripSwayFrameName(stage, 0), x + MAX, y)).toEqual([stage, x, y, 255]);
            }
        }
    });

    it('never moves the feet or the soil under them, and moves the top the whole tip', () => {
        const name = flowerStripSwayFrameName(3, MAX);
        for (let y = FLOWER_STRIP_PIVOT_ROW; y < H; y++) {
            expect(pixelAt(sheet, name, 10 + MAX, y)).toEqual([3, 10, y, 255]);
        }
        // Row 0 is shifted MAX px east: what was at column 10 is now at 10 + MAX.
        expect(pixelAt(sheet, name, 10 + MAX + MAX, 0)).toEqual([3, 10, 0, 255]);
        expect(FLOWER_STRIP_PIVOT_ROW).toBe(28);
    });

    it('moves whole rows, never resampling a pixel', () => {
        const name = flowerStripSwayFrameName(1, -1);
        for (let y = 0; y < H; y++) {
            const row: number[][] = [];
            for (let x = 0; x < sheet.frameWidth; x++) row.push(pixelAt(sheet, name, x, y));
            const drawn = row.filter(pixel => pixel[3] === 255);
            expect(drawn).toHaveLength(FLOWER_STRIP_FRAME_PX);
            expect(drawn.map(pixel => pixel[1])).toEqual(Array.from({ length: FLOWER_STRIP_FRAME_PX }, (_, i) => i));
        }
    });

    it('draws a sway frame that much wider about the same middle', () => {
        expect(flowerStripSwayWidth(32)).toBe(32 + 2 * MAX);
        expect(flowerStripSwayWidth(16)).toBe(16 + MAX);
    });

    it('keys its texture beside the strip, under the furniture prefix the budget counts', () => {
        expect(flowerStripSwayKey('furniture-strip-Flower_Rose_Base.None')).toBe('furniture-strip-Flower_Rose_Base.None:sway');
    });
});

describe('the flower strip sway motion', () => {
    it('holds a seed and a wilt still, and lets the rest sway', () => {
        expect(flowerStripSways({ still: true })).toBe(false);
        expect(flowerStripSways({ still: false })).toBe(true);
    });

    it('is the bed\'s own, the same for everyone, and different from its neighbor\'s', () => {
        expect(flowerSwayMotion({ instanceId: 'rose-1' })).toEqual(flowerSwayMotion({ instanceId: 'rose-1' }));
        expect(flowerSwayMotion({ instanceId: 'rose-1' }).phase).not.toBe(flowerSwayMotion({ instanceId: 'rose-2' }).phase);
    });

    it('stands at rest under Reduce Motion, and moves within the baked frames otherwise', () => {
        const motion = flowerSwayMotion({ instanceId: 'tulip-7' });
        const shifts = new Set<number>();
        for (let t = 0; t < 20_000; t += 97) {
            expect(flowerSwayShift(motion, 120, t, true)).toBe(0);
            const shift = flowerSwayShift(motion, 120, t, false);
            expect(Math.abs(shift)).toBeLessThanOrEqual(MAX);
            shifts.add(shift);
        }
        expect(shifts.size).toBeGreaterThan(1);
    });
});
