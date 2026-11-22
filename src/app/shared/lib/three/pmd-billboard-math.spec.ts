import { describe, expect, it } from 'vitest';

import {
    feetFromLowestOpaqueRow,
    feetFromShadow,
    handTexel,
    integerTexelScale,
    opaqueHalfWidths,
    pmdDirectionForView,
    pmdFrameAt,
    pmdFrameOnce,
    PMD_DIRECTIONS,
    rimBacklight,
    rimTexelStep,
    snappedFrameOrigin,
    texelToScreenPx,
    type RgbaBlock,
} from './pmd-billboard-math';

/**
 * The spike's `spike-logic.spec.ts`, moved with its subject (F3D-2), every
 * case kept. The timing-bar cases now exercise the functions F3D-4 promoted
 * into `fishing-machine-3d.ts` — same maths, one home.
 */

const NORTH = { x: 0, z: -1 };
const dir = (row: number) => PMD_DIRECTIONS[row];

describe('pmdDirectionForView', () => {
    it('shows the back of a leader facing the water to a camera behind them', () => {
        // Camera at +z looking towards -z, the same way the leader faces.
        expect(dir(pmdDirectionForView(NORTH, { x: 0, z: -1 }))).toBe('up');
    });

    it('shows the front to a camera across the water looking back', () => {
        expect(dir(pmdDirectionForView(NORTH, { x: 0, z: 1 }))).toBe('down');
    });

    it('shows a side profile to a camera orbited a quarter turn', () => {
        // Camera to the east looking west: its right hand is north.
        expect(dir(pmdDirectionForView(NORTH, { x: -1, z: 0 }))).toBe('right');
        // Camera to the west looking east: north is on its left.
        expect(dir(pmdDirectionForView(NORTH, { x: 1, z: 0 }))).toBe('left');
    });

    it('walks all eight rows, in PMD order, as the camera orbits', () => {
        const seen: string[] = [];
        for (let i = 0; i < 8; i++) {
            // Camera azimuth steps -45 degrees around the leader each time.
            const az = (-i * Math.PI) / 4;
            const camPos = { x: Math.sin(az), z: Math.cos(az) };
            seen.push(dir(pmdDirectionForView(NORTH, { x: -camPos.x, z: -camPos.z })));
        }
        expect(seen).toEqual(['up', 'up-left', 'left', 'down-left', 'down', 'down-right', 'right', 'up-right']);
    });

    it('keeps the current row across a sector edge until the hysteresis is spent', () => {
        // 22.5 degrees off "behind" is exactly the up / up-right edge.
        const justPast = (Math.PI / 8) + 0.05;
        const cam = { x: -Math.sin(-justPast), z: -Math.cos(-justPast) };
        const fresh = pmdDirectionForView(NORTH, cam);
        const held = pmdDirectionForView(NORTH, cam, PMD_DIRECTIONS.indexOf('up'));
        expect(dir(held)).toBe('up');
        expect(fresh).not.toBe(held);

        const wellPast = (Math.PI / 8) + 0.2;
        const cam2 = { x: -Math.sin(-wellPast), z: -Math.cos(-wellPast) };
        expect(pmdDirectionForView(NORTH, cam2, PMD_DIRECTIONS.indexOf('up'))).toBe(fresh);
    });
});

describe('pmdFrameAt', () => {
    // Pikachu's Idle, from the CDN manifest: 40 + 2 + 3 + 3 + 3 + 2 ticks.
    const idle = [40, 2, 3, 3, 3, 2];
    const tick = 1000 / 60;

    it('holds each frame for its tick count and loops', () => {
        expect(pmdFrameAt(idle, 0)).toBe(0);
        expect(pmdFrameAt(idle, 39.5 * tick)).toBe(0);
        expect(pmdFrameAt(idle, 40.5 * tick)).toBe(1);
        expect(pmdFrameAt(idle, 52.5 * tick)).toBe(5);
        expect(pmdFrameAt(idle, 53.5 * tick)).toBe(0);
    });

    it('survives empty and negative input', () => {
        expect(pmdFrameAt([], 1234)).toBe(0);
        expect(pmdFrameAt(idle, -tick / 2)).toBe(5);
    });
});

describe('pmdFrameOnce', () => {
    // A one-shot of 4 + 4 + 8 ticks (an emote's Dance, short).
    const dance = [4, 4, 8];
    const tick = 1000 / 60;

    it('plays each frame in turn, then holds the last, as 2D holds a one-shot', () => {
        expect(pmdFrameOnce(dance, 0)).toBe(0);
        expect(pmdFrameOnce(dance, 4.5 * tick)).toBe(1);
        expect(pmdFrameOnce(dance, 8.5 * tick)).toBe(2);
        expect(pmdFrameOnce(dance, 16.5 * tick)).toBe(2);
        expect(pmdFrameOnce(dance, 1000 * tick)).toBe(2);
    });

    it('starts on frame 0 before its start, and survives an empty strip', () => {
        expect(pmdFrameOnce(dance, -tick)).toBe(0);
        expect(pmdFrameOnce([], 1234)).toBe(0);
    });
});

describe('integerTexelScale', () => {
    const fov = (45 * Math.PI) / 180;

    it('rounds to whole pixels per texel and grows as the camera closes in', () => {
        const far = integerTexelScale(1 / 24, 16, fov, 1080);
        const near = integerTexelScale(1 / 24, 4, fov, 1080);
        expect(Number.isInteger(far)).toBe(true);
        expect(Number.isInteger(near)).toBe(true);
        expect(near).toBeGreaterThan(far);
    });

    it('never drops below one pixel per texel', () => {
        expect(integerTexelScale(1 / 24, 500, fov, 320)).toBe(1);
    });
});

/** A `w` x `h` RGBA block with the listed (x, y) pixels opaque. */
function block(w: number, h: number, opaque: readonly [number, number][]): RgbaBlock {
    const data = new Uint8ClampedArray(w * h * 4);
    for (const [x, y] of opaque) data[(y * w + x) * 4 + 3] = 255;
    return { data, w, h };
}

describe('snappedFrameOrigin / texelToScreenPx', () => {
    it('floors the frame onto whole pixels, so every corner and texel edge is an integer', () => {
        const frame = { w: 32, h: 40 };
        for (const anchor of [{ x: 640.37, y: 211.9 }, { x: 13.5, y: 0.49 }, { x: 999.999, y: 500 }]) {
            for (const scale of [1, 3, 6, 7]) {
                const origin = snappedFrameOrigin(anchor, frame, 9, scale);
                expect(Number.isInteger(origin.x)).toBe(true);
                expect(Number.isInteger(origin.y)).toBe(true);
                // The far corner is origin + frame * scale: whole pixels too.
                expect(Number.isInteger(origin.x + frame.w * scale)).toBe(true);
                // The feet row sits on the anchor, to within the snap.
                expect(Math.abs(origin.y + 9 * scale - anchor.y)).toBeLessThanOrEqual(0.5);
                expect(Math.abs(origin.x + 16 * scale - anchor.x)).toBeLessThanOrEqual(0.5);
            }
        }
    });

    it('puts a texel at its block centre, y flipped from atlas-down to GL-up', () => {
        const origin = { x: 100, y: 50 };
        expect(texelToScreenPx(origin, { x: 0, y: 0 }, 40, 6)).toEqual({ x: 103, y: 50 + 39.5 * 6 });
        expect(texelToScreenPx(origin, { x: 31, y: 39 }, 40, 6)).toEqual({ x: 100 + 31.5 * 6, y: 53 });
    });
});

describe('feet', () => {
    it('stands on the centre of the Shadow blob', () => {
        // A 3-row blob on rows 30..32 of a 40-row frame: centre row 31, which
        // is 8.5 texels up from the bottom edge — rounded to 9 (8.5 + 0.5 → the row's middle).
        const shadow = block(32, 40, [[15, 30], [16, 31], [15, 32]]);
        expect(feetFromShadow(shadow)).toBe(Math.round(40 - 31.5));
    });

    it('re-centres a shadow frame of another height onto the body frame', () => {
        // A 20-row shadow frame centred on a 40-row body sits 10 rows down
        // it: shadow rows 10..12 are body rows 20..22.
        const shadow = block(32, 20, [[15, 10], [15, 11], [15, 12]]);
        const direct = feetFromShadow(block(32, 40, [[15, 20], [15, 21], [15, 22]]));
        expect(direct).toBe(Math.round(40 - 21.5));
        expect(feetFromShadow(shadow, 40)).toBe(direct);
    });

    it('says null for an empty shadow, and the body fallback reads the lowest opaque row', () => {
        expect(feetFromShadow(block(8, 8, []))).toBeNull();
        expect(feetFromLowestOpaqueRow(block(8, 10, [[3, 2], [4, 6]]))).toBe(3);
        expect(feetFromLowestOpaqueRow(block(8, 10, []))).toBe(0);
    });
});

describe('opaqueHalfWidths (owner 2026-11-21: keep a body of any size inside the walls)', () => {
    it('is the widest reach either side of the frame\'s middle column, over every frame on the sheet', () => {
        // Two 16-wide frames side by side on a 32x8 sheet; the middle column is 8.
        // Frame A reaches columns 3..9, frame B columns 6..13 (sheet 22..29).
        const sheet = block(32, 8, [[3, 2], [9, 5], [16 + 6, 1], [16 + 13, 7]]);
        const frames = [{ x: 0, y: 0, w: 16, h: 8 }, { x: 16, y: 0, w: 16, h: 8 }];
        // Left: max(8 - 3, 8 - 6) = 5. Right: max(9 + 1 - 8, 13 + 1 - 8) = 6.
        expect(opaqueHalfWidths(sheet, frames, 16)).toEqual({ left: 5, right: 6 });
    });

    it('skips empty frames, reads a rect off the sheet\'s edge as far as it goes, and is null with nothing drawn', () => {
        const sheet = block(16, 8, [[15, 0]]);
        expect(opaqueHalfWidths(sheet, [{ x: 0, y: 0, w: 16, h: 8 }, { x: 16, y: 0, w: 16, h: 8 }], 16)).toEqual({ left: 0, right: 8 });
        expect(opaqueHalfWidths(block(16, 8, []), [{ x: 0, y: 0, w: 16, h: 8 }], 16)).toBeNull();
    });
});

describe('handTexel', () => {
    const offsets = [
        { direction: 0, frames: [{ blue: [{ x: 10, y: 20 }, { x: 12, y: 22 }], red: [{ x: 1, y: 1 }] }] },
        { direction: 4, frames: [{ red: [{ x: 5, y: 6 }] }, {}] },
    ];

    it('takes the right hand, as a cluster centroid, matched by direction id', () => {
        expect(handTexel(offsets, 0, 0)).toEqual({ x: 11, y: 21 });
    });

    it('falls back to the left hand, then to null', () => {
        expect(handTexel(offsets, 4, 0)).toEqual({ x: 5, y: 6 });
        expect(handTexel(offsets, 4, 1)).toBeNull();
        expect(handTexel(offsets, 2, 0)).toBeNull();
        expect(handTexel(undefined, 0, 0)).toBeNull();
    });
});

describe('rim light (doc 44 §5.4)', () => {
    it('snaps the light as the camera sees it to one of the eight neighbouring texels', () => {
        expect(rimTexelStep(0, 1)).toEqual({ x: 0, y: 1 });
        expect(rimTexelStep(-0.2, 1)).toEqual({ x: 0, y: 1 });
        expect(rimTexelStep(1, 0.9)).toEqual({ x: 1, y: 1 });
        expect(rimTexelStep(-1, 0.1)).toEqual({ x: -1, y: 0 });
        expect(rimTexelStep(0.3, -2)).toEqual({ x: 0, y: -1 });
    });

    it('lights the top edge when the light is dead ahead or behind', () => {
        expect(rimTexelStep(0, 0)).toEqual({ x: 0, y: 1 });
    });

    it('is full when backlit and a trace when front-lit', () => {
        expect(rimBacklight(1)).toBe(1);
        expect(rimBacklight(-1)).toBeCloseTo(0.35);
        expect(rimBacklight(0.5)).toBeGreaterThan(rimBacklight(0));
    });
});
