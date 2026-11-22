import type { ZoneAmbienceSpec, ZoneLavaRegion } from '../../../../../shared/lib/zone-ambience/zone-ambience-contract';
import { pointInWaterPolygon } from '../water/water-regions';

export interface LavaBounds { readonly x: number; readonly y: number; readonly w: number; readonly h: number }
/** One region's own pixels after precedence, its foot band (falls only) and the box they fill. */
export interface RasterLavaRegion {
    readonly region: ZoneLavaRegion;
    /** Painting-sized, 1 where this region owns the pixel. */
    readonly mask: Uint8Array;
    /** Painting-sized, 1 where an owned pixel is in a fall's foot band. */
    readonly foot: Uint8Array;
    readonly width: number;
    readonly px: number;
    readonly bounds: LavaBounds | null;
}

const PRECEDENCE = { pool: 0, flowing: 1, falling: 2 } as const;
/** Low precedence first, as water's: falls over flows over pools, and a later region of a kind over an earlier one. */
export function orderZoneLavaRegions(regions: readonly ZoneLavaRegion[]): ZoneLavaRegion[] {
    return [...regions].sort((a, b) => PRECEDENCE[a.kind] - PRECEDENCE[b.kind]);
}

/**
 * Pixel centers inside each outline and outside its holes, by precedence.
 * Each region scans only its outline's box, so a thin runnel on a big
 * painting costs its own box, not the painting.
 */
export function rasterLavaRegions(spec: ZoneAmbienceSpec): RasterLavaRegion[] {
    const { width, height } = spec.painting;
    const regions = orderZoneLavaRegions(spec.lava ?? []);
    const owners = new Int16Array(width * height).fill(-1);
    const boxes = regions.map(region => {
        const xs = region.outline.map(p => p.x), ys = region.outline.map(p => p.y);
        return { x0: Math.max(0, Math.floor(Math.min(...xs))), y0: Math.max(0, Math.floor(Math.min(...ys))),
            x1: Math.min(width - 1, Math.ceil(Math.max(...xs))), y1: Math.min(height - 1, Math.ceil(Math.max(...ys))) };
    });
    for (const [index, region] of regions.entries()) {
        const box = boxes[index];
        for (let y = box.y0; y <= box.y1; y++) for (let x = box.x0; x <= box.x1; x++) {
            if (pointInWaterPolygon(x + 0.5, y + 0.5, region.outline) &&
                !region.holes?.some(hole => pointInWaterPolygon(x + 0.5, y + 0.5, hole))) owners[y * width + x] = index;
        }
    }
    return regions.map((region, index) => {
        const mask = new Uint8Array(owners.length), foot = new Uint8Array(owners.length);
        const box = boxes[index];
        let minX = width, minY = height, maxX = -1, maxY = -1, px = 0;
        for (let y = box.y0; y <= box.y1; y++) for (let x = box.x0; x <= box.x1; x++) {
            const p = y * width + x;
            if (owners[p] !== index) continue;
            mask[p] = 1; px++;
            minX = Math.min(minX, x); minY = Math.min(minY, y); maxX = Math.max(maxX, x); maxY = Math.max(maxY, y);
            if (region.kind === 'falling' && pointInWaterPolygon(x + 0.5, y + 0.5, region.footBand)) foot[p] = 1;
        }
        const bounds = px ? { x: minX, y: minY, w: maxX - minX + 1, h: maxY - minY + 1 } : null;
        return { region, mask, foot, width, px, bounds };
    });
}
