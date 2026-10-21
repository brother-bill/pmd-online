import type { MapRect } from './district-map';

/**
 * Finding the water in a painted map (doc 32 §2, W6).
 *
 * The square is one painted image with a river hand-painted down its west
 * third (`feature/hub-world/5327.png`). There is no animation strip for it
 * and no object layer marking it, so the only place the river is written down
 * is the painting itself — which is also the only place it can be read back
 * from without the map and the animation drifting apart the next time the
 * operator re-exports the art.
 *
 * So the region is DERIVED, not declared: the lit surface of the water is the
 * one strongly saturated, bright cyan on the map, and the blue-ish things
 * that are NOT it fall out on one floor or the other — the shade band along
 * the far bank and the shadow under a ledge on saturation, the dark water
 * line against the near bank on lightness. Measured on the shipped 944×704
 * painting, `SQUARE_RIVER`'s window keeps 14608px in exactly TWO regions (the
 * reach above the bridge and the reach below it), every one of those pixels
 * one of the water's own four colours, and nothing else on the map at all.
 *
 * ## What the erosion is for
 *
 * The animation is drawn over the region and the painting is left alone
 * everywhere else, so the region's BORDER is the shoreline: erode it and the
 * painted bank, the dark water line against it and the far-bank shade band
 * all keep a pixel's clearance, and only the interior moves. `minRegionPx` is
 * a backstop under that — on a map whose painting has, say, a blue roof on
 * it — and not the primary filter.
 *
 * Nothing here is Phaser: it is a pure function over an RGBA buffer, so the
 * spec judges the real rule against a fixture crop rather than a screenshot.
 */

/** An RGBA pixel buffer — `ImageData`, and anything a spec builds by hand. */
export interface PixelBuffer {
    width: number;
    height: number;
    /** RGBA, row-major, four bytes per pixel. */
    data: Uint8ClampedArray | Uint8Array;
}

/** The colour window the lit surface of a map's water sits in. */
export interface WaterMaskSpec {
    /**
     * Hue window in degrees, inclusive. The square's water is h≈193; the
     * things that share its hue and must NOT be kept (the far-bank shade at
     * rgb 72,120,144, the shadow under the north ledge) sit at h≈200 and are
     * excluded by saturation, not by this.
     */
    hue: readonly [number, number];
    /**
     * Saturation floor, 0…1. THE discriminator: the square's water is s=1.0
     * and every blue-ish thing that is not water is s≈0.33.
     */
    minSaturation: number;
    /** Lightness window, 0…1 — keeps black and white out of a wide hue box. */
    minLightness: number;
    maxLightness: number;
    /** Pixels of shoreline to leave painted (see the file header). */
    erode: number;
    /** A kept region smaller than this is a speck of sky, not a river. */
    minRegionPx: number;
    /**
     * Only water inside this rect animates. The shimmer is baked as one
     * strip of frames the size of the kept water's bounding box, so two far
     * apart pools make one huge, mostly empty box: square v3's river (west
     * edge) and its moat (north-east) would be a 9864 px strip, past a
     * mobile GPU's texture limit, which draws it as a black rectangle over
     * the map. Absent: the whole painting.
     */
    region?: MapRect;
}

/** One connected run of water, in painting coordinates. */
export interface WaterRegion {
    px: number;
    bounds: MapRect;
}

export interface WaterMask {
    width: number;
    height: number;
    /** 1 = animate this pixel, 0 = leave the painting alone. Row-major. */
    data: Uint8Array;
    /** Kept pixels — `regions` summed. */
    px: number;
    /** Kept regions, largest first. The report a spec asserts on. */
    regions: WaterRegion[];
    /** Union of every region's bounds; null when nothing matched. */
    bounds: MapRect | null;
}

/**
 * Hue (degrees) / saturation / lightness of one RGB triple.
 *
 * The HSL of the painter's palette, not a colour-science conversion: these
 * are 8-bit indexed colours off a GBA-era tileset, so the cheap formula is
 * the right one and the numbers in `WaterMaskSpec` are quoted against it.
 */
export function rgbToHsl(r: number, g: number, b: number): [number, number, number] {
    const rn = r / 255;
    const gn = g / 255;
    const bn = b / 255;
    const max = Math.max(rn, gn, bn);
    const min = Math.min(rn, gn, bn);
    const lightness = (max + min) / 2;
    const chroma = max - min;
    if (chroma === 0) return [0, 0, lightness];
    const saturation =
        lightness > 0.5 ? chroma / (2 - max - min) : chroma / (max + min);
    let hue: number;
    if (max === rn) hue = (gn - bn) / chroma + (gn < bn ? 6 : 0);
    else if (max === gn) hue = (bn - rn) / chroma + 2;
    else hue = (rn - gn) / chroma + 4;
    return [hue * 60, saturation, lightness];
}

/** Is this pixel the lit surface of the water? */
export function isWaterPixel(r: number, g: number, b: number, spec: WaterMaskSpec): boolean {
    const [hue, saturation, lightness] = rgbToHsl(r, g, b);
    return (
        hue >= spec.hue[0] &&
        hue <= spec.hue[1] &&
        saturation >= spec.minSaturation &&
        lightness >= spec.minLightness &&
        lightness <= spec.maxLightness
    );
}

/**
 * Shrink a mask by one pixel: a pixel survives only with all four of its
 * neighbours set. The image border never survives, which is deliberate — a
 * region running off the edge of the painting has no shoreline there to
 * protect, but it also has no pixel to read a neighbour from.
 */
function erodeOnce(mask: Uint8Array, width: number, height: number): Uint8Array {
    const out = new Uint8Array(mask.length);
    for (let y = 1; y < height - 1; y++) {
        for (let x = 1; x < width - 1; x++) {
            const p = y * width + x;
            if (
                mask[p] &&
                mask[p - 1] &&
                mask[p + 1] &&
                mask[p - width] &&
                mask[p + width]
            ) {
                out[p] = 1;
            }
        }
    }
    return out;
}

/**
 * Split a mask into 4-connected regions, dropping any smaller than
 * `minRegionPx` from BOTH the report and the mask itself.
 *
 * Iterative, with an explicit stack: a river is tens of thousands of pixels
 * long and a recursive fill would blow the stack on the real painting.
 */
function keptRegions(
    mask: Uint8Array,
    width: number,
    height: number,
    minRegionPx: number,
): WaterRegion[] {
    const seen = new Uint8Array(mask.length);
    const regions: WaterRegion[] = [];
    const stack: number[] = [];
    for (let start = 0; start < mask.length; start++) {
        if (!mask[start] || seen[start]) continue;
        stack.push(start);
        seen[start] = 1;
        const members: number[] = [];
        let minX = width;
        let minY = height;
        let maxX = -1;
        let maxY = -1;
        while (stack.length) {
            const p = stack.pop()!;
            members.push(p);
            const x = p % width;
            const y = (p - x) / width;
            if (x < minX) minX = x;
            if (x > maxX) maxX = x;
            if (y < minY) minY = y;
            if (y > maxY) maxY = y;
            const visit = (q: number) => {
                if (!mask[q] || seen[q]) return;
                seen[q] = 1;
                stack.push(q);
            };
            if (x > 0) visit(p - 1);
            if (x < width - 1) visit(p + 1);
            if (y > 0) visit(p - width);
            if (y < height - 1) visit(p + width);
        }
        if (members.length < minRegionPx) {
            for (const p of members) mask[p] = 0;
            continue;
        }
        regions.push({
            px: members.length,
            bounds: { x: minX, y: minY, w: maxX - minX + 1, h: maxY - minY + 1 },
        });
    }
    return regions.sort((a, b) => b.px - a.px);
}

/**
 * Derive the animatable water of a painting: threshold, erode the shoreline
 * back off it, then keep the regions big enough to be water.
 *
 * Never throws and never reports a region it did not also keep in `data` —
 * a painting with no water in it comes back empty, and the caller's map is
 * simply not one with a river on it.
 */
export function extractWaterMask(image: PixelBuffer, spec: WaterMaskSpec): WaterMask {
    const { width, height } = image;
    let mask: Uint8Array = new Uint8Array(width * height);
    const region = spec.region;
    for (let p = 0, i = 0; p < mask.length; p++, i += 4) {
        if (region) {
            const x = p % width;
            const y = (p - x) / width;
            if (x < region.x || y < region.y || x >= region.x + region.w || y >= region.y + region.h) continue;
        }
        if (isWaterPixel(image.data[i], image.data[i + 1], image.data[i + 2], spec)) mask[p] = 1;
    }
    for (let pass = 0; pass < spec.erode; pass++) mask = erodeOnce(mask, width, height);

    const regions = keptRegions(mask, width, height, spec.minRegionPx);
    let px = 0;
    let bounds: MapRect | null = null;
    for (const region of regions) {
        px += region.px;
        bounds = bounds ? unionRect(bounds, region.bounds) : { ...region.bounds };
    }
    return { width, height, data: mask, px, regions, bounds };
}

function unionRect(a: MapRect, b: MapRect): MapRect {
    const x = Math.min(a.x, b.x);
    const y = Math.min(a.y, b.y);
    return {
        x,
        y,
        w: Math.max(a.x + a.w, b.x + b.w) - x,
        h: Math.max(a.y + a.h, b.y + b.h) - y,
    };
}
