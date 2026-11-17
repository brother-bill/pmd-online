import type { ZoneAmbiencePolygon, ZoneAmbienceSpec, ZoneWaterRegion } from '../../../../../shared/lib/zone-ambience/zone-ambience-contract';
import { orderZoneWaterRegions } from '../../../../../shared/lib/zone-ambience/zone-ambience-contract';
import type { WaterMask } from '../../district-water-mask';
import { BALANCE } from '../../../../../shared/config/balance.config';

export function pointInWaterPolygon(x: number, y: number, polygon: ZoneAmbiencePolygon): boolean {
    let inside = false;
    for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i++) {
        const a = polygon[i], b = polygon[j];
        if ((a.y > y) !== (b.y > y) && x < (b.x - a.x) * (y - a.y) / (b.y - a.y) + a.x) inside = !inside;
    }
    return inside;
}

export interface RasterWaterRegion { region: ZoneWaterRegion; mask: WaterMask; shore: Uint8Array; foot: Uint8Array }

/** Pixel centres, authored holes, and last-writer precedence; colours never gate runtime water. */
export function* iterateWaterRegions(spec: ZoneAmbienceSpec, excludeHoleFoam: readonly string[] = []): Generator<RasterWaterRegion> {
    const { width, height } = spec.painting;
    const regions = orderZoneWaterRegions(spec.water);
    const owners = new Int16Array(width * height).fill(-1);
    for (const [index, region] of regions.entries()) {
        for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
            if (pointInWaterPolygon(x + 0.5, y + 0.5, region.outline) &&
                !region.holes?.some(hole => pointInWaterPolygon(x + 0.5, y + 0.5, hole))) owners[y * width + x] = index;
        }
    }
    for (const [index, region] of regions.entries()) {
        const data = new Uint8Array(owners.length), shore = new Uint8Array(owners.length), foot = new Uint8Array(owners.length);
        let minX = width, minY = height, maxX = -1, maxY = -1, px = 0;
        for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
            const p = y * width + x;
            if (owners[p] !== index) continue;
            data[p] = 1; px++;
            minX = Math.min(minX, x); minY = Math.min(minY, y); maxX = Math.max(maxX, x); maxY = Math.max(maxY, y);
            if (region.kind === 'falling' && pointInWaterPolygon(x + 0.5, y + 0.5, region.footBand)) foot[p] = 1;
            if (!region.shoreFoam) continue;
            const radius = BALANCE.zoneAmbience.water.shoreline.widthPx;
            for (let dy = -radius; dy <= radius; dy++) for (let dx = -radius; dx <= radius; dx++) {
                if (Math.abs(dx) + Math.abs(dy) > radius) continue;
                const nx = x + dx, ny = y + dy;
                // An outlet at the map edge is not a bank. Nor is a seam between water regions.
                if (nx < 0 || ny < 0 || nx >= width || ny >= height || owners[ny * width + nx] >= 0) continue;
                if (excludeHoleFoam.includes(region.id) && region.holes?.some(hole => pointInWaterPolygon(nx + 0.5, ny + 0.5, hole))) continue;
                shore[p] = 1;
            }
        }
        const bounds = px ? { x: minX, y: minY, w: maxX - minX + 1, h: maxY - minY + 1 } : null;
        yield { region, mask: { width, height, data, px, bounds, regions: bounds ? [{ px, bounds }] : [] }, shore, foot };
    }
}

export function rasterWaterRegions(spec: ZoneAmbienceSpec, excludeHoleFoam: readonly string[] = []): RasterWaterRegion[] {
    return [...iterateWaterRegions(spec, excludeHoleFoam)];
}
