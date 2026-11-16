import { describe, expect, it } from 'vitest';
import { BALANCE } from '../../../../shared/config/balance.config';
import { placeEmoteParticle } from './emote-particle-placement';

/**
 * An emoji emote's glyph bubble and its PMD particle go up together, so the
 * particle is placed clear of the bubble: above it, or beside it when above
 * would leave the screen (owner 2026-09-29).
 *
 * The measurements the BALANCE numbers stand for, off the CDN sheets
 * (reach from the frame centre, world px): the furthest any sheet draws
 * BELOW its centre is 12 (Exclaim), and the widest/tallest is Sweating's
 * 64x64 frame — 32 either way.
 */

/** A one-line glyph bubble: 20 wide, 14 box + 4 tail above its anchor. */
const GLYPH_BUBBLE = { width: 20, height: 18 };
/** The tail tip — `chatBubbleAnchor`'s output for a speaker mid-screen. */
const HEAD = { x: 400, y: 300 };
/** A camera looking at x 0..960, y 0..540. */
const VIEW = { top: 0, right: 960 };

/** The particle's drawn extent around a centre, at the sheets' worst case. */
const particleBox = (at: { x: number; y: number }) => ({
    left: at.x - BALANCE.emoteParticleReachPx,
    right: at.x + BALANCE.emoteParticleReachPx,
    top: at.y - BALANCE.emoteParticleReachPx,
    bottom: at.y + BALANCE.emoteParticleOverBubblePx,
});

describe('placeEmoteParticle — clear of the bubble it is shown with', () => {
    it('plays on the head when there is no bubble to clear', () => {
        expect(placeEmoteParticle(HEAD, null, VIEW)).toEqual(HEAD);
    });

    it('sits ABOVE the bubble, centred over the speaker, clear of its top edge', () => {
        const at = placeEmoteParticle(HEAD, GLYPH_BUBBLE, VIEW);
        const bubbleTop = HEAD.y - GLYPH_BUBBLE.height;

        expect(at.x).toBe(HEAD.x);
        // Its lowest drawn pixel is at or above the bubble's top edge…
        expect(particleBox(at).bottom).toBeLessThanOrEqual(bubbleTop);
        // …and no further up than it needs to be.
        expect(at.y).toBe(bubbleTop - BALANCE.emoteParticleOverBubblePx);
    });

    it('clears a tall multi-line bubble the same way', () => {
        const paragraph = { width: 110, height: 4 + 6 + 8 * 4 };
        const at = placeEmoteParticle(HEAD, paragraph, VIEW);
        expect(at.x).toBe(HEAD.x);
        expect(particleBox(at).bottom).toBeLessThanOrEqual(HEAD.y - paragraph.height);
    });

    it('goes to the SIDE when above would leave the top of the screen', () => {
        // A speaker near the top edge: above, the particle would be cut off.
        const high = { x: 400, y: 40 };
        const at = placeEmoteParticle(high, GLYPH_BUBBLE, VIEW);
        const bubble = {
            left: high.x - GLYPH_BUBBLE.width / 2,
            right: high.x + GLYPH_BUBBLE.width / 2,
            top: high.y - GLYPH_BUBBLE.height,
        };

        // Beside the bubble, clear of its edge, level with it.
        expect(particleBox(at).left).toBeGreaterThanOrEqual(bubble.right);
        expect(at.y).toBeLessThan(high.y);
        expect(at.y).toBeGreaterThan(bubble.top);
    });

    it('takes the LEFT side when the right would leave the screen too', () => {
        const corner = { x: 940, y: 40 };
        const at = placeEmoteParticle(corner, GLYPH_BUBBLE, VIEW);
        expect(particleBox(at).right).toBeLessThanOrEqual(corner.x - GLYPH_BUBBLE.width / 2);
    });

    it('keeps "above" when the camera cannot be read', () => {
        const at = placeEmoteParticle({ x: 400, y: 10 }, GLYPH_BUBBLE, null);
        expect(at.x).toBe(400);
        expect(at.y).toBe(10 - GLYPH_BUBBLE.height - BALANCE.emoteParticleOverBubblePx);
    });

    it('uses "above" right up to the edge where it would start to clip', () => {
        // The lowest speaker for which above does NOT fit, and one px lower.
        const edgeY = GLYPH_BUBBLE.height + BALANCE.emoteParticleOverBubblePx + BALANCE.emoteParticleReachPx;
        expect(placeEmoteParticle({ x: 400, y: edgeY }, GLYPH_BUBBLE, VIEW).x).toBe(400);
        expect(placeEmoteParticle({ x: 400, y: edgeY - 1 }, GLYPH_BUBBLE, VIEW).x).not.toBe(400);
    });
});
