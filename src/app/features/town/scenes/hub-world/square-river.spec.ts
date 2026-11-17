import { describe, expect, it } from 'vitest';
import SQUARE from '../../../../../../public/maps/square.json';
import { belowTextureKey } from '../../../../core/scenes/district-kit/district-descriptor';
import { readDistrictMap } from '../../../../core/scenes/district-kit/district-map';
import type { MapRect, TiledMapJson } from '../../../../core/scenes/district-kit/district-map';
import { isWaterPixel } from '../../../../core/scenes/district-kit/district-water-mask';
import { HUB_DESCRIPTOR, SQUARE_RIVER } from './square-stations';

/**
 * The square's river, as numbers (W6).
 *
 * `district-water-mask.spec.ts` proves the RULE on a fixture crop. This is
 * the other half: the square's own instance of it, checked against the two
 * things about the square that are in the repo — the shipped map
 * (`public/maps/square.json`) and the frozen obstacle layer
 * (`pnpm run emit:map-obstacles hub`). The painting itself is on the CDN and
 * cannot be read offline, so every claim here is one that survives without
 * it: the bridge is inside the map,
 * the colour window admits the river's palette and refuses everything the
 * shoreline is made of, and the slice re-laid over the water covers the whole
 * stretch of river the player CAN walk across.
 */

/** The painting's own extent, as the shipped map states it. */
const PAINTING: MapRect = {
    x: 0,
    y: 0,
    w: SQUARE.width * SQUARE.tilewidth,
    h: SQUARE.height * SQUARE.tileheight,
};

/** The square's palette, read off `feature/hub-world/5327.png`. */
const PALETTE = {
    water: [0, 192, 248],
    sparkle: [64, 232, 248],
    darkEdge: [24, 96, 120],
    shade: [72, 120, 144],
    bridge: [232, 184, 88],
    path: [248, 248, 232],
    grass: [136, 224, 112],
} as const;

const contains = (outer: MapRect, inner: MapRect): boolean =>
    inner.x >= outer.x &&
    inner.y >= outer.y &&
    inner.x + inner.w <= outer.x + outer.w &&
    inner.y + inner.h <= outer.y + outer.h;

/**
 * The two colliders the river IS either side of the bridge — the reaches the
 * mask comes back as (`hub-ambient-props.spec.ts` leans on the same fact:
 * "the river IS a collider"). Everything below is measured against these
 * rather than against numbers typed twice.
 */
const REACH_ABOVE_BRIDGE = { x: 128, y: 208, w: 32, h: 88 };
const REACH_BELOW_BRIDGE = { x: 128, y: 336, w: 40, h: 224 };

describe('the river belongs to the map the square actually draws', () => {
    it('cuts its water from the same painting the map draws', () => {
        // One texture, so the bridge frames cut for the river are frames of
        // the map's own painting (`addPaintingFrame` keeps `__BASE` first).
        expect(SQUARE_RIVER.textureKey).toBe(belowTextureKey(HUB_DESCRIPTOR));
        expect(SQUARE_RIVER.imageUrl).toBe(HUB_DESCRIPTOR.image);
        expect(readDistrictMap(SQUARE as unknown as TiledMapJson).belowImage).toBe(SQUARE_RIVER.imageUrl);
    });

    it('uses the painting’s flat water colour beneath stationary glints', () => {
        expect(SQUARE_RIVER.surface).toEqual(PALETTE.water);
    });
});

describe('the colour window', () => {
    const spec = SQUARE_RIVER.mask;

    it('admits the lit surface and its glints', () => {
        expect(isWaterPixel(...PALETTE.water, spec)).toBe(true);
        expect(isWaterPixel(...PALETTE.sparkle, spec)).toBe(true);
    });

    it('refuses everything the shoreline and the bridge are made of', () => {
        // Two of these share the water's hue and each is held out by a
        // different floor — the shade band by saturation (0.33), the dark
        // water line against the near bank by lightness (0.28). Widen either
        // and the shoreline starts moving with the river.
        expect(isWaterPixel(...PALETTE.shade, spec)).toBe(false);
        expect(isWaterPixel(...PALETTE.darkEdge, spec)).toBe(false);
        expect(isWaterPixel(...PALETTE.bridge, spec)).toBe(false);
        expect(isWaterPixel(...PALETTE.path, spec)).toBe(false);
        expect(isWaterPixel(...PALETTE.grass, spec)).toBe(false);
    });

    it('leaves a pixel of shoreline painted', () => {
        expect(spec.erode).toBeGreaterThanOrEqual(1);
    });
});

describe('the bridge stays over the water', () => {
    const above = SQUARE_RIVER.above[0];

    it('re-lays exactly one slice of the painting', () => {
        expect(SQUARE_RIVER.above).toHaveLength(1);
        expect(contains(PAINTING, above)).toBe(true);
    });

    it('covers the whole stretch of river the player can walk across', () => {
        // The bridge is the GAP the obstacle layer leaves between the river's
        // two reaches: the one place a walker crosses the water. Every pixel
        // of it has to be above the moving surface, or the river runs over
        // the planks.
        const crossing: MapRect = {
            x: REACH_ABOVE_BRIDGE.x,
            y: REACH_ABOVE_BRIDGE.y + REACH_ABOVE_BRIDGE.h,
            w: Math.max(REACH_ABOVE_BRIDGE.w, REACH_BELOW_BRIDGE.w),
            h: REACH_BELOW_BRIDGE.y - (REACH_ABOVE_BRIDGE.y + REACH_ABOVE_BRIDGE.h),
        };
        expect(crossing.h).toBeGreaterThan(0);
        expect(contains(above, crossing)).toBe(true);
    });

    it('carries the shadow the bridge throws downstream with it', () => {
        // The cast shadow is painted ON the water below the planks, inside
        // the lower reach — so the slice has to reach past the crossing.
        expect(above.y + above.h).toBeGreaterThan(REACH_BELOW_BRIDGE.y);
    });

    it('spans the river, not just the part of it the colliders round to', () => {
        expect(above.x).toBeLessThanOrEqual(REACH_BELOW_BRIDGE.x);
        expect(above.x + above.w).toBeGreaterThanOrEqual(
            REACH_BELOW_BRIDGE.x + REACH_BELOW_BRIDGE.w,
        );
    });
});
