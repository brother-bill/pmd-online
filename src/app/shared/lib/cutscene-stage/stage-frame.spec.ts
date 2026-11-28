import { describe, expect, it } from 'vitest';
import { BALANCE } from '../../config/balance.config';
import { STAGE_CURTAIN_DEPTH, STAGE_CURTAIN_REACH_PX, clampToFrame, curtainRects, onArt, wingReach } from './stage-frame';

/**
 * The frame rule as plain math (owner R1): an actor is held to the art and
 * its wings, and the curtain covers everything past the art and nothing on
 * it. The stage that applies it is `cutscene-stage.spec.ts`; the beach's
 * sweep over every screen shape is `beach-stage.spec.ts`.
 */
const { spriteWidthFloorPx: floor, marginPx: margin } = BALANCE.cutsceneOffView;
const ART = { x: 0, y: 0, width: 640, height: 360 };

describe('wingReach', () => {
    it('is the floor plus the margin for an actor not drawn yet, or drawn under the floor', () => {
        expect(wingReach()).toEqual({ x: floor + margin, y: floor + margin });
        expect(wingReach({ width: 20, height: 24 })).toEqual({ x: floor + margin, y: floor + margin });
    });

    it('is a wide actor\'s whole width sideways and a tall one\'s whole height up and down', () => {
        expect(wingReach({ width: floor + 30, height: floor + 50 })).toEqual({ x: floor + 30 + margin, y: floor + 50 + margin });
    });

    it('counts a size that is not a number as none', () => {
        expect(wingReach({ width: Number.NaN, height: Number.POSITIVE_INFINITY })).toEqual(wingReach());
    });
});

describe('clampToFrame', () => {
    const reach = floor + margin;

    it('leaves a spot on the art, and one within the wing, where it is', () => {
        for (const point of [{ x: 0, y: 0 }, { x: 320, y: 200 }, { x: 640, y: 360 }, { x: 640 + reach, y: 188 }, { x: -reach, y: -reach }]) {
            expect(clampToFrame(point, ART)).toEqual(point);
        }
    });

    it('pulls a spot out in the black back to the wing, one axis at a time', () => {
        expect(clampToFrame({ x: 900, y: 188 }, ART)).toEqual({ x: 640 + reach, y: 188 });
        expect(clampToFrame({ x: -500, y: 212 }, ART)).toEqual({ x: -reach, y: 212 });
        expect(clampToFrame({ x: 320, y: -999 }, ART)).toEqual({ x: 320, y: -reach });
        expect(clampToFrame({ x: 9999, y: 9999 }, ART)).toEqual({ x: 640 + reach, y: 360 + reach });
    });

    it('gives a bigger actor a wider wing', () => {
        expect(clampToFrame({ x: 2000, y: 0 }, ART, { width: 200 }).x).toBe(640 + 200 + margin);
    });

    it('holds to an art that does not start at the origin', () => {
        const art = { x: 100, y: 50, width: 200, height: 100 };
        expect(clampToFrame({ x: 0, y: -100 }, art)).toEqual({ x: 100 - reach, y: 50 - reach });
        expect(clampToFrame({ x: 120, y: 0 }, art)).toEqual({ x: 120, y: 0 });
    });
});

describe('onArt', () => {
    it('is the art with its edges', () => {
        expect(onArt({ x: 0, y: 360 }, ART)).toBe(true);
        expect(onArt({ x: -0.5, y: 10 }, ART)).toBe(false);
        expect(onArt({ x: 10, y: 360.5 }, ART)).toBe(false);
    });
});

describe('curtainRects', () => {
    const curtains = curtainRects(ART);
    const inside = (point: { x: number; y: number }) =>
        curtains.some(rect => point.x >= rect.x && point.x <= rect.x + rect.width && point.y >= rect.y && point.y <= rect.y + rect.height);

    it('covers every side and corner past the art, out to its reach', () => {
        const out = STAGE_CURTAIN_REACH_PX - 1;
        for (const point of [
            { x: -1, y: 180 }, { x: 641, y: 180 }, { x: 320, y: -1 }, { x: 320, y: 361 },
            { x: -out, y: -out }, { x: 640 + out, y: -out }, { x: -out, y: 360 + out }, { x: 640 + out, y: 360 + out },
        ]) {
            expect(inside(point), JSON.stringify(point)).toBe(true);
        }
    });

    it('covers none of the art', () => {
        for (const rect of curtains) {
            const overlapX = Math.min(rect.x + rect.width, ART.width) - Math.max(rect.x, ART.x);
            const overlapY = Math.min(rect.y + rect.height, ART.height) - Math.max(rect.y, ART.y);
            expect(overlapX <= 0 || overlapY <= 0, JSON.stringify(rect)).toBe(true);
        }
    });

    it('reaches far past the widest view the game shows and the widest wing', () => {
        // 22:9 at zoom 1 is 2640 world px; half of it past a 0-wide art is 1320.
        expect(STAGE_CURTAIN_REACH_PX).toBeGreaterThan(1320 + floor * 4);
    });

    it('hangs over the cast and the emotes (8000), under the stripe wipe (9000)', () => {
        expect(STAGE_CURTAIN_DEPTH).toBeGreaterThan(8000);
        expect(STAGE_CURTAIN_DEPTH).toBeLessThan(9000);
    });
});
