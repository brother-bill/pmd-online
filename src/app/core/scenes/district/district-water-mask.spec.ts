import { describe, expect, it } from 'vitest';
import type { PixelBuffer, WaterMaskSpec } from './district-water-mask';
import { extractWaterMask, isWaterPixel, rgbToHsl } from './district-water-mask';

/**
 * Finding the river in a painting (doc 32 §2, W6).
 *
 * The real input is a 944×704 CDN painting, which a unit spec cannot fetch,
 * so the fixture is a 60×60 crop BUILT from the square's actual palette —
 * every colour below was read out of `feature/hub-world/5327.png` with a
 * pixel dump, and the cross-section is the river's real one: a dark water
 * line against the near bank, nineteen pixels of lit surface with a sparkle
 * in it, an eleven-pixel shade band along the far bank, another dark line.
 *
 * What the fixture is FOR is the four ways this can go wrong, none of which
 * a screenshot would catch on its own:
 *
 *  1. the shade band is the same HUE as the water (h 200° against h 193°) and
 *     a third of its saturation — so a spec that only proved "blue is kept"
 *     would pass while the whole far half of the river flattened out;
 *  2. the dark water line against the near bank is the same hue AND two
 *     thirds of the saturation (h 195°, s 0.67), and is held out by lightness
 *     alone (l 0.28 against the water's 0.49);
 *  3. the bridge breaks the river in two, and the run below it must come back
 *     as its own region rather than be swallowed or dropped;
 *  4. the shoreline must survive, which is what the erosion is for.
 */

// ── the square's palette, as measured ──
const WATER = [0, 192, 248] as const; // the lit surface — h 193°, s 1.00
const SPARKLE = [64, 232, 248] as const; // a glint on it
const DARK_EDGE = [24, 96, 120] as const; // the water line against the bank
const SHADE = [72, 120, 144] as const; // the band along the far bank — s 0.33
const BRIDGE = [232, 184, 88] as const; // planks
const GRASS = [136, 224, 112] as const;

/** `SQUARE_RIVER.mask`, which `square-river.spec.ts` holds the square to. */
const SQUARE_LIKE: WaterMaskSpec = {
    hue: [175, 215],
    minSaturation: 0.55,
    minLightness: 0.35,
    maxLightness: 0.95,
    erode: 1,
    minRegionPx: 64,
};

const W = 60;
const H = 60;

/** Columns of the fixture's river, left to right. */
const NEAR_EDGE = 10;
const CORE = { from: 11, to: 29 }; // 19px, as the painting's is
const SHADE_BAND = { from: 30, to: 40 };
const FAR_EDGE = 41;

/** Rows the bridge and the shadow it casts cover the water. */
const PLANKS = { from: 25, to: 30 };
const CAST_SHADOW = { from: 31, to: 35 };

function buildCrop(): PixelBuffer {
    const data = new Uint8ClampedArray(W * H * 4);
    const put = (x: number, y: number, rgb: readonly [number, number, number]) => {
        const i = (y * W + x) * 4;
        data[i] = rgb[0];
        data[i + 1] = rgb[1];
        data[i + 2] = rgb[2];
        data[i + 3] = 255;
    };

    for (let y = 0; y < H; y++) {
        for (let x = 0; x < W; x++) put(x, y, GRASS);
    }
    for (let y = 0; y < H; y++) {
        put(NEAR_EDGE, y, DARK_EDGE);
        for (let x = CORE.from; x <= CORE.to; x++) put(x, y, WATER);
        for (let x = SHADE_BAND.from; x <= SHADE_BAND.to; x++) put(x, y, SHADE);
        put(FAR_EDGE, y, DARK_EDGE);
    }
    // The bridge, and the shadow it throws downstream of itself.
    for (let y = PLANKS.from; y <= PLANKS.to; y++) {
        for (let x = NEAR_EDGE - 4; x <= FAR_EDGE + 4; x++) put(x, y, BRIDGE);
    }
    for (let y = CAST_SHADOW.from; y <= CAST_SHADOW.to; y++) {
        for (let x = NEAR_EDGE; x <= FAR_EDGE; x++) put(x, y, SHADE);
    }
    // A glint on the surface: in the window, and must not be punched out.
    put(20, 15, SPARKLE);
    // A decoy — the same slate the shade band is, well away from the river
    // (the square has one of these under its north ledge).
    for (let y = 4; y <= 12; y++) {
        for (let x = 46; x <= 56; x++) put(x, y, SHADE);
    }
    // …and a puddle of real water too small to be a river.
    for (let y = 48; y <= 50; y++) {
        for (let x = 50; x <= 52; x++) put(x, y, WATER);
    }
    return { width: W, height: H, data };
}

const CROP = buildCrop();
const at = (mask: { data: Uint8Array }, x: number, y: number) => mask.data[y * W + x];

describe('the square palette, in HSL', () => {
    it('separates the water from the shade band by saturation, not by hue', () => {
        const [waterHue, waterSaturation] = rgbToHsl(...WATER);
        const [shadeHue, shadeSaturation] = rgbToHsl(...SHADE);
        // Same hue family — a hue-only rule would keep both.
        expect(Math.abs(waterHue - shadeHue)).toBeLessThan(10);
        expect(waterSaturation).toBeCloseTo(1, 2);
        expect(shadeSaturation).toBeLessThan(0.4);
    });

    it('separates it from the dark water line by lightness, not by saturation', () => {
        const [edgeHue, edgeSaturation, edgeLightness] = rgbToHsl(...DARK_EDGE);
        const [, , waterLightness] = rgbToHsl(...WATER);
        expect(Math.abs(edgeHue - rgbToHsl(...WATER)[0])).toBeLessThan(10);
        // Saturated enough to clear the floor the shade band trips over…
        expect(edgeSaturation).toBeGreaterThan(SQUARE_LIKE.minSaturation);
        // …so the lightness floor is the only thing keeping the bank painted.
        expect(edgeLightness).toBeLessThan(SQUARE_LIKE.minLightness);
        expect(waterLightness).toBeGreaterThan(SQUARE_LIKE.minLightness);
    });

    it('keeps the lit surface and its glints, and nothing else on the map', () => {
        expect(isWaterPixel(...WATER, SQUARE_LIKE)).toBe(true);
        expect(isWaterPixel(...SPARKLE, SQUARE_LIKE)).toBe(true);
        expect(isWaterPixel(...SHADE, SQUARE_LIKE)).toBe(false);
        expect(isWaterPixel(...DARK_EDGE, SQUARE_LIKE)).toBe(false);
        expect(isWaterPixel(...BRIDGE, SQUARE_LIKE)).toBe(false);
        expect(isWaterPixel(...GRASS, SQUARE_LIKE)).toBe(false);
    });
});

describe('extractWaterMask on a fixture crop', () => {
    const mask = extractWaterMask(CROP, SQUARE_LIKE);

    it('returns the reach above the bridge and the reach below it, and no more', () => {
        expect(mask.regions).toHaveLength(2);
        // Eroded: one column in from each bank, one row in from the bridge,
        // and the image's own border never survives.
        expect(mask.regions[0].bounds).toEqual({ x: 12, y: 1, w: 17, h: 23 });
        expect(mask.regions[1].bounds).toEqual({ x: 12, y: 37, w: 17, h: 22 });
        expect(mask.px).toBe(17 * 23 + 17 * 22);
        expect(mask.bounds).toEqual({ x: 12, y: 1, w: 17, h: 58 });
    });

    it('leaves every shoreline pixel painted', () => {
        expect(at(mask, NEAR_EDGE, 10)).toBe(0); // the dark water line
        expect(at(mask, CORE.from, 10)).toBe(0); // the lit pixel against it
        expect(at(mask, SHADE_BAND.from, 10)).toBe(0); // the far-bank shade
        expect(at(mask, FAR_EDGE, 10)).toBe(0);
        expect(at(mask, 20, 10)).toBe(1); // …and the interior does move
    });

    it('keeps a glint on the surface rather than punching a hole in it', () => {
        expect(at(mask, 20, 15)).toBe(1);
    });

    it('leaves the bridge and the shadow it casts alone', () => {
        expect(at(mask, 20, PLANKS.from)).toBe(0);
        expect(at(mask, 20, PLANKS.to)).toBe(0);
        expect(at(mask, 20, CAST_SHADOW.from)).toBe(0);
        expect(at(mask, 20, CAST_SHADOW.to)).toBe(0);
    });

    it('is not fooled by slate that is not water', () => {
        expect(at(mask, 51, 8)).toBe(0);
    });

    it('drops a region too small to be a river, from the mask as well as the report', () => {
        expect(at(mask, 51, 49)).toBe(0);
        expect(mask.regions.every(region => region.px >= SQUARE_LIKE.minRegionPx)).toBe(true);
    });
});

describe('what each knob is actually doing', () => {
    const strict = extractWaterMask(CROP, SQUARE_LIKE);

    it('drops the saturation floor and the far-bank shade joins the river', () => {
        const loose = extractWaterMask(CROP, { ...SQUARE_LIKE, minSaturation: 0.2 });
        expect(at(loose, SHADE_BAND.from + 4, 10)).toBe(1);
        expect(loose.regions[0].bounds.w).toBeGreaterThan(strict.regions[0].bounds.w);
    });

    it('drops the lightness floor and the water line against the bank goes too', () => {
        const low = extractWaterMask(CROP, { ...SQUARE_LIKE, minLightness: 0.2 });
        // The dark line is now in the threshold, so the erosion spends itself
        // on IT and the lit pixel it was protecting starts moving.
        expect(at(low, CORE.from, 10)).toBe(1);
        expect(at(strict, CORE.from, 10)).toBe(0);
    });

    it('without the erosion the shoreline animates too', () => {
        const raw = extractWaterMask(CROP, { ...SQUARE_LIKE, erode: 0 });
        expect(at(raw, CORE.from, 10)).toBe(1);
        expect(raw.regions[0].bounds.x).toBe(CORE.from);
    });

    it('a region keeps only the water inside it, and its box shrinks to match', () => {
        const left = strict.regions[0].bounds;
        const clipped = extractWaterMask(CROP, { ...SQUARE_LIKE, region: { x: 0, y: 0, w: left.x + 2, h: CROP.height } });
        expect(at(clipped, left.x + 2, 10)).toBe(0);
        expect(clipped.bounds === null || clipped.bounds.x + clipped.bounds.w <= left.x + 2).toBe(true);
        const whole = extractWaterMask(CROP, { ...SQUARE_LIKE, region: { x: 0, y: 0, w: CROP.width, h: CROP.height } });
        expect(whole.data).toEqual(strict.data);
    });

    it('reports nothing at all for a painting with no water in it', () => {
        const dry = extractWaterMask(CROP, { ...SQUARE_LIKE, hue: [280, 320] });
        expect(dry.regions).toEqual([]);
        expect(dry.bounds).toBeNull();
        expect(dry.px).toBe(0);
    });
});
