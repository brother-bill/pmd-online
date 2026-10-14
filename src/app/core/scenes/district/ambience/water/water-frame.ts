import { BALANCE } from '../../../../../shared/config/balance.config';
import type { ZoneAmbiencePoint, ZoneWaterRegion } from '../../../../../shared/lib/zones/zone-ambience-contract';
import type { PixelBuffer } from '../../district-water-mask';
import { waterShimmerFrame } from '../../district-water-shimmer';
import type { RasterWaterRegion } from './water-regions';

export function wrapWater(value: number, period: number): number { return ((value % period) + period) % period; }
export function normalizedWaterDirection(direction: ZoneAmbiencePoint): ZoneAmbiencePoint {
    const length = Math.hypot(direction.x, direction.y);
    return length ? { x: direction.x / length, y: direction.y / length } : { x: 0, y: 0 };
}
/** A crest travels WITH the authored direction: position dot direction minus distance travelled. */
export function flowWaterPhase(x: number, y: number, direction: ZoneAmbiencePoint, distance: number, wavelength: number): number {
    const unit = normalizedWaterDirection(direction);
    return wrapWater(x * unit.x + y * unit.y - distance, wavelength) / wavelength;
}
export function waterCycleSeconds(region: ZoneWaterRegion): number {
    const tuning = BALANCE.zoneAmbience.water;
    if (region.kind === 'flowing') return tuning.flowing.wavelengthPx / region.speed;
    if (region.kind === 'falling') return tuning.falling.wavelengthPx / tuning.falling.speedPxPerSecond;
    return BALANCE.districtWaterShimmerFrames / BALANCE.districtWaterShimmerFps;
}
export function waterFrameIndex(elapsedMs: number, region: ZoneWaterRegion): number {
    return Math.floor(wrapWater(elapsedMs / 1000, waterCycleSeconds(region)) / waterCycleSeconds(region) * BALANCE.zoneAmbience.water.frameCount);
}

/** Fixed destination mask. Highlight sampling scrolls; the land and painting never do. */
export function bakeWaterFrame(pixels: PixelBuffer, raster: RasterWaterRegion, frame: number): Uint8ClampedArray {
    const { region, mask, shore, foot } = raster;
    if (!mask.bounds) return new Uint8ClampedArray();
    const tuning = BALANCE.zoneAmbience.water;
    const cycle = frame / tuning.frameCount;
    const seconds = cycle * waterCycleSeconds(region);
    const surface: [number, number, number] = [0, 0, 0];
    for (let p = 0; p < mask.data.length; p++) if (mask.data[p]) {
        for (let c = 0; c < 3; c++) surface[c] += pixels.data[p * 4 + c] / mask.px;
    }
    const out = region.kind === 'still' ? waterShimmerFrame(pixels, mask, surface,
        cycle * BALANCE.districtWaterShimmerFrames) : new Uint8ClampedArray(mask.bounds.w * mask.bounds.h * 4);
    const { x, y, w, h } = mask.bounds;
    for (let row = 0; row < h; row++) for (let column = 0; column < w; column++) {
        const px = x + column, py = y + row, source = py * pixels.width + px;
        if (!mask.data[source] || !pixels.data[source * 4 + 3]) continue;
        const target = (row * w + column) * 4;
        if (region.kind !== 'still') {
            const wavelength = region.kind === 'flowing' ? tuning.flowing.wavelengthPx : tuning.falling.wavelengthPx;
            const phase = region.kind === 'flowing' ? flowWaterPhase(px, py, region.direction, region.speed * seconds, wavelength)
                : wrapWater(py - y - seconds * tuning.falling.speedPxPerSecond, wavelength) / wavelength;
            // Falling streaks attenuate with authored height, ending in the authored foot polygon.
            const heightGain = region.kind === 'falling' ? Math.min(1, (py - y + 1) / region.height) : 1;
            const highlight = (1 + Math.cos(phase * Math.PI * 2)) / 2 * heightGain;
            for (let c = 0; c < 3; c++) out[target + c] = pixels.data[source * 4 + c] + (255 - pixels.data[source * 4 + c]) * highlight;
            out[target + 3] = pixels.data[source * 4 + 3] * (region.kind === 'falling' ? tuning.falling.opacity : tuning.opacity);
        }
        if (shore[source] || foot[source]) {
            const wave = (1 + Math.cos((px / tuning.shoreline.wavelengthPx - cycle) * Math.PI * 2)) / 2;
            for (let c = 0; c < 3; c++) out[target + c] += (255 - out[target + c]) * wave;
            out[target + 3] = Math.max(out[target + 3], pixels.data[source * 4 + 3] * tuning.shoreline.opacity * wave);
        }
    }
    return out;
}
