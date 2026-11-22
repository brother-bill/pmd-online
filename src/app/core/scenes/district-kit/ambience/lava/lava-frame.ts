import { BALANCE } from '../../../../../shared/config/balance.config';
import { lampFlame, lampSeed } from '../../../../../shared/lib/lighting/lamp-lights';
import type { ZoneAmbiencePoint, ZoneLavaRegion } from '../../../../../shared/lib/zone-ambience/zone-ambience-contract';
import type { PixelBuffer } from '../../district-water-mask';
import { normalizedWaterDirection, wrapWater } from '../water/water-frame';
import type { RasterLavaRegion } from './lava-regions';

const TAU = Math.PI * 2;
export type LavaRgb = readonly [number, number, number];

/** Seconds one loop of the region's strip takes: a pool's pulse, a flow's or a fall's wavelength at its speed. */
export function lavaCycleSeconds(region: ZoneLavaRegion): number {
    const tuning = BALANCE.zoneAmbience.lava;
    if (region.kind === 'pool') return region.pulse ?? BALANCE.zoneNight.lava.pulseSeconds;
    if (region.kind === 'flowing') return tuning.flowing.wavelengthPx / region.speed;
    return tuning.falling.wavelengthPx / tuning.falling.speedPxPerSecond;
}

/** Which of `frameCount` frames shows after `elapsedMs` of the loop. */
export function lavaFrameIndex(elapsedMs: number, region: ZoneLavaRegion, frameCount: number): number {
    const cycle = lavaCycleSeconds(region);
    return Math.min(frameCount - 1, Math.floor(wrapWater(elapsedMs / 1000, cycle) / cycle * frameCount));
}

/** The region's hottest painted pixel (the highest luma inside its mask): where a pulse or a churn eases toward. */
export function lavaHotColor(pixels: PixelBuffer, raster: RasterLavaRegion): LavaRgb {
    let best = -1, hot: LavaRgb = [255, 255, 255];
    for (let p = 0; p < raster.mask.length; p++) {
        if (!raster.mask[p] || !pixels.data[p * 4 + 3]) continue;
        const r = pixels.data[p * 4], g = pixels.data[p * 4 + 1], b = pixels.data[p * 4 + 2];
        const luma = 0.2126 * r + 0.7152 * g + 0.0722 * b;
        if (luma > best) { best = luma; hot = [r, g, b]; }
    }
    return hot;
}

/** The direction a region's crust slides: a flow's authored one, a fall's straight down, a pool's none. */
function slide(region: ZoneLavaRegion): ZoneAmbiencePoint | null {
    if (region.kind === 'flowing') return normalizedWaterDirection(region.direction);
    if (region.kind === 'falling') return { x: 0, y: 1 };
    return null;
}

/**
 * Frame `frame` of `frameCount`, cropped to the region's box: the painting's
 * own pixels, moved and heated. Nothing outside the mask is drawn, and the
 * mask never moves; only what is sampled inside it does.
 *
 * - A flow or a fall samples the painting behind each pixel along its slide,
 *   two copies half a wavelength apart, each faded out as it wraps, so the
 *   loop has no seam. A sample that would leave the region (or land in a
 *   fall's foot) keeps the pixel's own color. At frame 0 the second copy
 *   sits at offset 0 with all the weight: the painting exactly.
 * - A pool, and a fall's foot band, ease toward `hot` by a heat that is 0 at
 *   frame 0 and peaks mid-loop: a pool's breathes and rolls across it, a
 *   foot's churns in sideways waves.
 */
export function bakeLavaFrame(pixels: PixelBuffer, raster: RasterLavaRegion, frame: number, frameCount: number,
    hot: LavaRgb = lavaHotColor(pixels, raster)): Uint8ClampedArray {
    const { region, mask, foot, bounds, width } = raster;
    if (!bounds) return new Uint8ClampedArray();
    const tuning = BALANCE.zoneAmbience.lava;
    const t = frame / frameCount;
    const envelope = (1 - Math.cos(t * TAU)) / 2;
    const direction = slide(region);
    const wavelength = region.kind === 'flowing' ? tuning.flowing.wavelengthPx : tuning.falling.wavelengthPx;
    // Two copies half a cycle apart; each one's weight is 0 where its offset wraps.
    const phaseA = t, phaseB = (t + 0.5) % 1;
    const offsetA = (phaseA - 0.5) * wavelength, offsetB = (phaseB - 0.5) * wavelength;
    const weightA = 1 - Math.abs(2 * phaseA - 1), weightB = 1 - weightA;
    const height = pixels.height;
    const sample = (px: number, py: number, offset: number, own: number): number => {
        if (!direction) return own;
        const sx = Math.round(px - direction.x * offset), sy = Math.round(py - direction.y * offset);
        if (sx < 0 || sy < 0 || sx >= width || sy >= height) return own;
        const p = sy * width + sx;
        return mask[p] && !foot[p] && pixels.data[p * 4 + 3] ? p : own;
    };
    const out = new Uint8ClampedArray(bounds.w * bounds.h * 4);
    for (let row = 0; row < bounds.h; row++) for (let column = 0; column < bounds.w; column++) {
        const px = bounds.x + column, py = bounds.y + row, own = py * width + px;
        if (!mask[own] || !pixels.data[own * 4 + 3]) continue;
        const target = (row * bounds.w + column) * 4;
        const footPixel = foot[own] === 1;
        const a = footPixel ? own : sample(px, py, offsetA, own);
        const b = footPixel ? own : sample(px, py, offsetB, own);
        const heat = region.kind === 'pool'
            ? tuning.pool.heat * envelope * (0.6 + 0.4 * Math.cos(((px + py * 0.5) / tuning.pool.wavelengthPx - t) * TAU))
            : footPixel ? tuning.falling.churn * envelope * (1 + Math.cos((px / tuning.falling.churnWavelengthPx - t) * TAU)) / 2 : 0;
        for (let c = 0; c < 3; c++) {
            const base = pixels.data[a * 4 + c] * weightA + pixels.data[b * 4 + c] * weightB;
            out[target + c] = base + (hot[c] - base) * heat;
        }
        out[target + 3] = pixels.data[own * 4 + 3];
    }
    return out;
}

/**
 * The halo's level around 1 at `elapsedMs`: a pool breathes with its own
 * surface (brightest mid-loop, by `zoneNight.lava.pulseAmount`, the same depth
 * the night's lava light breathes by); a flow or a fall flickers like a
 * flame, seeded by the same `lava:<id>` the night's light is.
 */
export function lavaGlowLevel(region: ZoneLavaRegion, elapsedMs: number): number {
    if (region.kind === 'pool') {
        const cycle = lavaCycleSeconds(region) * 1000;
        return 1 - BALANCE.zoneNight.lava.pulseAmount * Math.cos(elapsedMs / cycle * TAU);
    }
    return lampFlame(elapsedMs, lampSeed(`lava:${region.id}`));
}

/** A white disc, `size` square, its alpha falling to nothing at the rim by the lighting glow's falloff: geometry, not art. */
export function bakeLavaGlow(size: number): Uint8ClampedArray {
    const out = new Uint8ClampedArray(size * size * 4);
    const radius = size / 2;
    for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
        const distance = Math.hypot(x + 0.5 - radius, y + 0.5 - radius) / radius;
        const target = (y * size + x) * 4;
        out.fill(255, target, target + 3);
        out[target + 3] = 255 * Math.max(0, 1 - distance) ** BALANCE.lighting.glow.falloffPower;
    }
    return out;
}
