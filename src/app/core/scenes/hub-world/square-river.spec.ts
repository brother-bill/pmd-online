import { describe, expect, it } from 'vitest';
import OBSTACLES from '../../../../testing/fixtures/hub-obstacles.json';
import SQUARE from '../../../../../public/maps/square.json';
import type { MapRect } from '../district/district-map';
import { isWaterPixel } from '../district/district-water-mask';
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
 * it: the crop is inside the map and inside water the player cannot walk on,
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

const rects = (OBSTACLES.colliders as { kind: string; x?: number; y?: number; w?: number; h?: number }[])
    .filter(collider => collider.kind === 'rect')
    .map(collider => ({
        x: collider.x ?? 0,
        y: collider.y ?? 0,
        w: collider.w ?? 0,
        h: collider.h ?? 0,
    }));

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
    it('cuts its water from the same painting the tilemap is drawn from', () => {
        expect(SQUARE_RIVER.textureKey).toBe(HUB_DESCRIPTOR.tileset?.textureKey);
        expect(SQUARE_RIVER.imageUrl).toBe(HUB_DESCRIPTOR.tileset?.imageUrl);
    });

    it('takes its crop from inside the painting', () => {
        expect(contains(PAINTING, SQUARE_RIVER.tile)).toBe(true);
    });

    it('takes it from water, not from a bank', () => {
        // A collider over the river is the map's own statement that the
        // player cannot stand there — which is exactly where open water is.
        expect(rects.some(rect => contains(rect, SQUARE_RIVER.tile))).toBe(true);
        expect(contains(REACH_BELOW_BRIDGE, SQUARE_RIVER.tile)).toBe(true);
    });

    it('runs down the map, the way this river does', () => {
        expect(SQUARE_RIVER.scroll).toEqual({ dx: 0, dy: 1 });
    });
});

describe('the crop a TileSprite can actually repeat', () => {
    /**
     * Both axes power-of-two. On WebGL a `TileSprite` redraws its frame into
     * a POT fill canvas, so a 19×191 crop — the full width of the river and
     * its longest straight reach, which is what you reach for first — would
     * be stretched to 32×256 and every sparkle in it smeared. This is the
     * same trap `LandingScene.createPierDeck` documents from the other side.
     */
    it('is power-of-two on both axes', () => {
        const isPot = (value: number) => value > 0 && (value & (value - 1)) === 0;
        expect(isPot(SQUARE_RIVER.tile.w)).toBe(true);
        expect(isPot(SQUARE_RIVER.tile.h)).toBe(true);
    });

    it('is narrower than the river it repeats across', () => {
        // The lit core is 19px wide; a wider crop could not sit inside it.
        expect(SQUARE_RIVER.tile.w).toBeLessThanOrEqual(19);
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
