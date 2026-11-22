import { hashString, mulberry32 } from '@singularity/pmd-contracts';
import { BALANCE } from '../../../../../shared/config/balance.config';
import type { ZoneAmbienceQuality } from '../../../../../shared/lib/zone-ambience/zone-ambience-contract';
import type { PixelBuffer } from '../../district-water-mask';
import { wrapWater } from './water-frame';
import type { RasterWaterRegion } from './water-regions';

const tuning = BALANCE.zoneAmbience.water.glint;

/**
 * One moonlight glint on the water (parent #4613): a native pixel the
 * glint's plus is centered on, and its own twinkle clock. Every field comes
 * from a hash of the zone and region, never the gameplay RNG, so two players
 * see the same glints in the same places.
 */
export interface WaterGlintSpot {
    readonly region: string;
    readonly x: number;
    readonly y: number;
    /** Where in its period the glint starts, in [0, 1). */
    readonly phase: number;
    readonly periodSeconds: number;
    /** The steady level a reduced-motion glint holds, in (0, 1]. */
    readonly rest: number;
}

/** Glints are made only on surfaces that lie flat under the sky: a fall has its streaks and spray instead. */
export function regionGlints(raster: RasterWaterRegion): boolean {
    return raster.region.kind !== 'falling';
}

/**
 * The whole plus at its longest arm (`armPx` either way from the center)
 * lies on this region's own mask and on painted pixels, so a glint never
 * spills onto a bank, an island or a seam's other owner.
 */
function plusFits(pixels: PixelBuffer, raster: RasterWaterRegion, x: number, y: number, arm: number): boolean {
    const { mask } = raster;
    for (let d = -arm; d <= arm; d++) {
        for (const [px, py] of [[x + d, y], [x, y + d]]) {
            if (px < 0 || py < 0 || px >= mask.width || py >= mask.height) return false;
            const p = py * mask.width + px;
            if (!mask.data[p] || !pixels.data[p * 4 + 3]) return false;
        }
    }
    return true;
}

/**
 * One region's glints: about one per `pxPerGlint` of its water, each tried
 * at a hashed spot inside its box and kept when its plus fits and it is
 * `spacingPx` from every glint already kept. Bounded tries; a narrow region
 * may keep fewer than it asked for, and a falling one keeps none.
 */
export function placeRegionGlints(pixels: PixelBuffer, raster: RasterWaterRegion, slug: string): WaterGlintSpot[] {
    const bounds = raster.mask.bounds;
    if (!bounds || !regionGlints(raster)) return [];
    const wanted = Math.floor(raster.mask.px / tuning.pxPerGlint);
    if (!wanted) return [];
    const random = mulberry32(hashString(`${slug}:${raster.region.id}:glint`));
    const kept: WaterGlintSpot[] = [];
    for (let attempt = 0; attempt < wanted * tuning.attemptsPerGlint && kept.length < wanted; attempt++) {
        const x = bounds.x + Math.floor(random() * bounds.w), y = bounds.y + Math.floor(random() * bounds.h);
        // Drawn on every try, kept or not, so a spot's clock never depends on the tries before it.
        const phase = random(), period = random(), rest = random();
        if (!plusFits(pixels, raster, x, y, tuning.armPx)) continue;
        if (kept.some(spot => Math.hypot(spot.x - x, spot.y - y) < tuning.spacingPx)) continue;
        kept.push({ region: raster.region.id, x, y, phase,
            periodSeconds: tuning.periodMinSeconds + period * (tuning.periodMaxSeconds - tuning.periodMinSeconds),
            rest: tuning.restMin + rest * (1 - tuning.restMin) });
    }
    return kept;
}

/** At most `max`, taken evenly through the list, so every region keeps its share. */
export function thinWaterGlints(spots: readonly WaterGlintSpot[], max: number): WaterGlintSpot[] {
    if (spots.length <= max) return [...spots];
    return Array.from({ length: Math.max(0, max) }, (_, i) => spots[Math.floor((i + 0.5) * spots.length / max)]);
}

/** Light keeps every `lightEvery`th glint of Full's: a subset, so a quality change never moves one. */
export function glintsForQuality(spots: readonly WaterGlintSpot[], quality: ZoneAmbienceQuality): WaterGlintSpot[] {
    return quality === 'light' ? spots.filter((_, index) => index % tuning.lightEvery === 0) : [...spots];
}

/** The twinkle's steps per quality: Full `frames` with arms to `armPx`, Light `lightFrames` to `lightArmPx`. */
export function glintShape(quality: ZoneAmbienceQuality): { frames: number; armPx: number } {
    return quality === 'light' ? { frames: tuning.lightFrames, armPx: tuning.lightArmPx } : { frames: tuning.frames, armPx: tuning.armPx };
}

/**
 * The glint's level in [0, 1], stepped to `frames` levels so it twinkles in
 * pixel-art frames rather than fading smoothly. Lit for the first `duty` of
 * its period (one sine hump), dark for the rest. Reduced motion holds each
 * glint at its own `rest` level: still moonlit water, nothing blinks.
 */
export function waterGlintLevel(spot: WaterGlintSpot, elapsedMs: number, frames: number, reduced: boolean): number {
    const step = (level: number) => Math.round(level * frames) / frames;
    if (reduced) return Math.max(1 / frames, step(spot.rest));
    const t = wrapWater(elapsedMs / 1000 / spot.periodSeconds + spot.phase, 1);
    return t < tuning.duty ? step(Math.sin(Math.PI * t / tuning.duty)) : 0;
}

/** Arm length in whole native pixels for a level: 0 is a single lit pixel. */
export function glintArmLength(level: number, armPx: number): number {
    return Math.round(level * armPx);
}
