import { describe, expect, it, vi } from 'vitest';
import { BALANCE } from '../../../../shared/config/balance.config';
import { chatBubbleAnchor, drawnBoxAboutCentre, drawnFrameBoxes, drawnTopAboveCentre } from './bubble-anchor';
import type { AlphaBlock, BubbleAnchorSprite, MeasurableTexture } from './bubble-anchor';

/**
 * The chat bubble's tail sits just over the speaker's drawn head (owner
 * 2026-09-29: "lowered more, like the whole bubble height"), for a small
 * species and a tall one alike.
 *
 * The atlases are synthetic but shaped like the real ones: one row of
 * equal-sized frames, the Pokémon's topmost drawn row at the offsets measured
 * off the CDN for bubble-anchor.ts's table (Pikachu 20 px above the frame
 * centre, Rayquaza 55).
 */

/** The tail may sit at most this far over the head: the gap, plus rounding. */
const MAX_TAIL_CLEARANCE_PX = BALANCE.chatBubbleHeadGapPx + 1;

/**
 * An atlas of `tops.length` frames of `w` x `h`, frame `i` drawing a single
 * opaque pixel column from row `tops[i]` down to the bottom.
 */
function atlas(key: string, w: number, h: number, tops: readonly (number | null)[]) {
    const image = { width: w * tops.length, height: h };
    const data = new Uint8ClampedArray(image.width * image.height * 4);
    const frames: Record<string, { cutX: number; cutY: number; cutWidth: number; cutHeight: number }> = {
        __BASE: { cutX: 0, cutY: 0, cutWidth: image.width, cutHeight: image.height },
    };
    tops.forEach((top, i) => {
        frames[`Anim-${i}`] = { cutX: i * w, cutY: 0, cutWidth: w, cutHeight: h };
        if (top === null) return;
        for (let y = top; y < h; y++) data[(y * image.width + i * w + w / 2) * 4 + 3] = 255;
    });
    const texture: MeasurableTexture = { key, frames, getSourceImage: () => image };
    const block: AlphaBlock = { data, w: image.width, h: image.height };
    const readAlpha = vi.fn((source: unknown) => (source === image ? block : null));
    return { texture, readAlpha };
}

/** A sprite showing `texture` at (x, y), origin (0.5, 0.5) unless told. */
function sprite(
    texture: MeasurableTexture | null | undefined,
    frameH: number,
    at: { x: number; y: number },
    originY = 0.5,
): BubbleAnchorSprite {
    return { ...at, height: frameH, displayOriginY: frameH * originY, scaleY: 1, texture };
}

describe('chatBubbleAnchor — the tail just over the drawn head', () => {
    it('goes up the way the body stands when the view is turned, and says the turn', () => {
        const straight = chatBubbleAnchor(sprite(null, 40, { x: 100, y: 200 }));
        expect(straight).not.toHaveProperty('rotation');
        const half = chatBubbleAnchor({ ...sprite(null, 40, { x: 100, y: 200 }), rotation: -Math.PI });
        expect(half.x).toBeCloseTo(100, 9);
        expect(half.y - 200).toBeCloseTo(200 - straight.y, 9);
        expect(half.rotation).toBe(-Math.PI);
    });

    it('sits within a few px over a small species (Pikachu, Idle 40x56)', () => {
        // Drawn top 20 px above the centre of a 56 px frame: row 8.
        const { texture, readAlpha } = atlas('Idle_Anim_0025_0000', 40, 56, [8, 9, 8, 10]);
        const pikachu = sprite(texture, 56, { x: 100.5, y: 200.25 });
        const headTop = pikachu.y - 20;

        const tail = chatBubbleAnchor(pikachu, readAlpha);

        expect(tail.x).toBe(100.5);
        expect(tail.y).toBeLessThan(headTop);
        expect(headTop - tail.y).toBeLessThanOrEqual(MAX_TAIL_CLEARANCE_PX);
        // The dungeon's old 0.55 x frame height floated it this much higher:
        // most of a one-line bubble (14 px box + 4 px tail).
        expect(tail.y - (pikachu.y - Math.round(56 * 0.55))).toBe(9);
    });

    it('sits within a few px over a tall species (Rayquaza, Idle 80x120)', () => {
        // Drawn top 55 px above the centre of a 120 px frame: row 5.
        const { texture, readAlpha } = atlas('Idle_Anim_0384_0000', 80, 120, [5, 6, 7]);
        const rayquaza = sprite(texture, 120, { x: 40, y: 300 });
        const headTop = rayquaza.y - 55;

        const tail = chatBubbleAnchor(rayquaza, readAlpha);

        expect(tail.y).toBeLessThan(headTop);
        expect(headTop - tail.y).toBeLessThanOrEqual(MAX_TAIL_CLEARANCE_PX);
        // What a fixed pixel offset does to a tall Pokémon: the square's old
        // 26 put the tail 29 px down inside its body.
        expect(rayquaza.y - 26).toBeGreaterThan(headTop);
    });

    it('does not move when a taller Idle frame swaps in for Walk (same head)', () => {
        // Pikachu: Walk 32x40 and Idle 40x56 both draw their top 20 px above
        // the centre. The old 0.55 x h anchor jumped 9 px between them.
        const walk = atlas('Walk_Anim_0025_0000', 32, 40, [0, 1, 0, 1]);
        const idle = atlas('Idle_Anim_0025_0000', 40, 56, [8, 9, 8, 9]);
        const at = { x: 64, y: 96 };

        expect(chatBubbleAnchor(sprite(walk.texture, 40, at), walk.readAlpha)).toEqual(
            chatBubbleAnchor(sprite(idle.texture, 56, at), idle.readAlpha),
        );
    });

    it('takes the highest drawn row of ANY frame, so it cannot bob through a cycle', () => {
        // Frame 2 (a breath, or facing up) reaches 3 px higher than the rest.
        const { texture, readAlpha } = atlas('Idle_Anim_0133_0000', 32, 32, [6, 6, 3, 6, null]);
        expect(drawnTopAboveCentre(texture, readAlpha)).toBe(13);
    });

    it('offsets by a WHOLE px, so the bubble and its sprite share a device pixel', () => {
        const { texture, readAlpha } = atlas('Walk_Anim_0143_0000', 32, 48, [3]);
        for (const y of [10.2, 10.5, 10.75, 311.49]) {
            const tail = chatBubbleAnchor(sprite(texture, 48, { x: 0, y }), readAlpha);
            expect(Number.isInteger(Math.round((y - tail.y) * 1e9) / 1e9)).toBe(true);
        }
    });

    it("measures from the sprite's own origin, not an assumed centre", () => {
        const { texture, readAlpha } = atlas('Idle_Anim_0025_0000', 40, 56, [8]);
        // Origin at the frame's bottom edge: y is the frame bottom, the drawn
        // top is 48 px above it.
        const tail = chatBubbleAnchor(sprite(texture, 56, { x: 0, y: 500 }, 1), readAlpha);
        expect(tail.y).toBe(500 - 48 - BALANCE.chatBubbleHeadGapPx);
    });

    it('reads each atlas once, however many frames ask', () => {
        const { texture, readAlpha } = atlas('Walk_Anim_0001_0000', 40, 40, [26, 27, 26]);
        const body = sprite(texture, 40, { x: 0, y: 0 });
        for (let frame = 0; frame < 30; frame++) chatBubbleAnchor(body, readAlpha);
        expect(readAlpha).toHaveBeenCalledTimes(1);
    });

    it('falls back to the frame top when the atlas cannot be read — high, never in the head', () => {
        const { texture } = atlas('Idle_Anim_0025_0000', 40, 56, [8]);
        const tail = chatBubbleAnchor(sprite(texture, 56, { x: 0, y: 100 }), () => null);
        expect(tail.y).toBe(100 - 28 - BALANCE.chatBubbleHeadGapPx);
    });

    it.each([undefined, null])('uses the frame top for a missing texture (%s)', texture => {
        const body = sprite(texture, 56, { x: 12, y: 100 });
        for (let frame = 0; frame < 3; frame++) {
            expect(chatBubbleAnchor(body)).toEqual({ x: 12, y: 100 - 28 - BALANCE.chatBubbleHeadGapPx });
        }
    });

    it('measures the current texture after loading, eviction and replacement on the same sprite', () => {
        const first = atlas('idle', 40, 56, [8]);
        const replacement = atlas('idle', 40, 56, [4]);
        const body = sprite(undefined, 56, { x: 0, y: 100 });
        expect(chatBubbleAnchor(body).y).toBe(100 - 28 - BALANCE.chatBubbleHeadGapPx);
        body.texture = first.texture;
        expect(chatBubbleAnchor(body, first.readAlpha).y).toBe(100 - 20 - BALANCE.chatBubbleHeadGapPx);
        body.texture = undefined;
        expect(chatBubbleAnchor(body).y).toBe(100 - 28 - BALANCE.chatBubbleHeadGapPx);
        body.texture = replacement.texture;
        expect(chatBubbleAnchor(body, replacement.readAlpha).y).toBe(100 - 24 - BALANCE.chatBubbleHeadGapPx);
        chatBubbleAnchor(body, replacement.readAlpha);
        expect(first.readAlpha).toHaveBeenCalledTimes(1);
        expect(replacement.readAlpha).toHaveBeenCalledTimes(1);
    });

    it('uses the frame top when an evicted texture source throws', () => {
        const { texture } = atlas('idle', 40, 56, [8]);
        texture.getSourceImage = () => { throw new TypeError('source destroyed'); };
        expect(chatBubbleAnchor(sprite(texture, 56, { x: 0, y: 100 })).y)
            .toBe(100 - 28 - BALANCE.chatBubbleHeadGapPx);
    });

    it("never measures Phaser's own placeholder texture", () => {
        const { texture, readAlpha } = atlas('__MISSING', 32, 32, [0]);
        expect(drawnTopAboveCentre(texture, readAlpha)).toBeNull();
        expect(readAlpha).not.toHaveBeenCalled();
    });
});

describe('drawnBoxAboutCentre — the box a sheet draws in, over the frames asked for', () => {
    it('is the union of every frame by default, about the frame centre', () => {
        // Each frame draws one column at x = w/2 from its top row down.
        const { texture, readAlpha } = atlas('Idle_Anim_0007_0000', 32, 40, [12, 6, 10]);
        expect(drawnBoxAboutCentre(texture, undefined, readAlpha)).toEqual({ left: 0, right: 1, top: 6 - 20, bottom: 20 });
        // Cached per texture: the atlas is read once.
        drawnBoxAboutCentre(texture, undefined, readAlpha);
        expect(readAlpha).toHaveBeenCalledTimes(1);
    });

    it('covers only the frames named (the pose on screen, not a flier\'s highest hop)', () => {
        const { texture, readAlpha } = atlas('Walk_Anim_0016_0000', 32, 40, [12, 2, 10]);
        expect(drawnBoxAboutCentre(texture, ['Anim-0', 'Anim-2'], readAlpha)).toEqual({ left: 0, right: 1, top: 10 - 20, bottom: 20 });
        expect(drawnFrameBoxes(texture, readAlpha)?.get('Anim-1')).toEqual({ left: 0, right: 1, top: 2 - 20, bottom: 20 });
        // Frames that draw nothing (or are not in the sheet) are skipped.
        expect(drawnBoxAboutCentre(texture, ['nope'], readAlpha)).toBeNull();
    });

    it('is null for an unreadable or placeholder texture', () => {
        const { texture } = atlas('Idle_Anim_0008_0000', 32, 40, [12]);
        expect(drawnBoxAboutCentre(texture, undefined, () => null)).toBeNull();
        expect(drawnBoxAboutCentre({ ...texture, key: '__MISSING' })).toBeNull();
        expect(drawnBoxAboutCentre(null)).toBeNull();
    });
});

describe('a trimmed atlas (a spotted Spinda\'s repacked copy, doc 94 §6.1)', () => {
    /**
     * Frame `i` of a stock 40x48 grid draws a filled box; its trimmed twin
     * keeps only that box, packed side by side, with the trim saying where
     * the box sat in the 40x48 frame.
     */
    const BOXES = [{ x: 10, y: 6, w: 18, h: 30 }, { x: 4, y: 12, w: 25, h: 24 }];
    function pair() {
        const stockImage = { width: 40 * BOXES.length, height: 48 };
        const stockData = new Uint8ClampedArray(stockImage.width * stockImage.height * 4);
        const packedImage = { width: BOXES.reduce((sum, b) => sum + b.w + 1, 0), height: 48 };
        const packedData = new Uint8ClampedArray(packedImage.width * packedImage.height * 4);
        const stockFrames: Record<string, object> = {};
        const packedFrames: Record<string, object> = {};
        let px = 0;
        BOXES.forEach((b, i) => {
            stockFrames[`Anim-${i}`] = { cutX: i * 40, cutY: 0, cutWidth: 40, cutHeight: 48 };
            packedFrames[`Anim-${i}`] = { cutX: px, cutY: 0, cutWidth: b.w, cutHeight: b.h, trimmed: true, x: b.x, y: b.y, realWidth: 40, realHeight: 48 };
            for (let y = 0; y < b.h; y++) {
                for (let x = 0; x < b.w; x++) {
                    stockData[((b.y + y) * stockImage.width + i * 40 + b.x + x) * 4 + 3] = 255;
                    packedData[(y * packedImage.width + px + x) * 4 + 3] = 255;
                }
            }
            px += b.w + 1;
        });
        const read = (data: Uint8ClampedArray, image: { width: number; height: number }) =>
            (source: unknown): AlphaBlock | null => (source === image ? { data, w: image.width, h: image.height } : null);
        return {
            stock: { texture: { key: 'Walk_Anim_0327_0000', frames: stockFrames, getSourceImage: () => stockImage } as MeasurableTexture, readAlpha: read(stockData, stockImage) },
            packed: { texture: { key: 'Walk_Anim_0327_0000:spots:7', frames: packedFrames, getSourceImage: () => packedImage } as MeasurableTexture, readAlpha: read(packedData, packedImage) },
        };
    }

    it('measures the same drawn top and frame boxes as its stock atlas', () => {
        const { stock, packed } = pair();
        expect(drawnTopAboveCentre(packed.texture, packed.readAlpha)).toBe(drawnTopAboveCentre(stock.texture, stock.readAlpha));
        expect(drawnTopAboveCentre(packed.texture, packed.readAlpha)).toBe(24 - 6);
        const boxes = drawnFrameBoxes(packed.texture, packed.readAlpha);
        expect(boxes).toEqual(drawnFrameBoxes(stock.texture, stock.readAlpha));
        expect(boxes?.get('Anim-1')).toEqual({ left: 4 - 20, right: 29 - 20, top: 12 - 24, bottom: 36 - 24 });
    });
});
