import { mulberry32 } from '@singularity/pmd-contracts';

import { CAMP_3D } from '../config/camp-3d.config';
import { FLOWER_SWAY } from '../config/flower-sway.config';
import { mixSeed } from '../../../shared/lib/util/rng';
import { clamp01 } from '../../../shared/lib/util/clamp';
import type { FlowerLook } from '../../../shared/lib/garden/garden';
import {
    FLOWER_CELL_HALF,
    FLOWER_FIT_TOLERANCE,
    budLiftFor,
    type FlowerLeanRange,
    type FlowerModelBounds,
    type FlowerPlantBounds,
    type FlowerPose,
} from './flower-pose-fit';

/**
 * A flower model's sway in the camp's 3D view, as pure numbers: the 2D
 * bed's sway (`flower-strip-sway.ts`) carried onto the models' head nodes.
 * `view-3d/camp/camp-3d-flower-sway.ts` turns the nodes; the numbers are
 * `config/flower-sway.config.ts`'s.
 *
 * - **Seeded by the bed.** A bed's seed is its instance id, hashed as the
 *   2D bed's is (`flowerSwaySeed` in `flower-strip-sway.ts`), and each head
 *   takes its own stream off it by its place in the model
 *   (`flowerHeadSway`): its period, its swing and its phase. The owner
 *   and a visitor see the same bed sway alike, and no two heads of one
 *   plant, or two plants of one bed, sway in step.
 * - **On the camp's wind.** Every frame a head leans by its own swing times
 *   the camp's gust where its bed stands (`campWindGust`, the foliage
 *   shader's gust), times `uWind`, which is 0 under Reduce Motion: so the
 *   gust that bends the grass bends the flowers, and Reduce Motion holds
 *   every head at its pose.
 * - **Inside its range.** A head swings inside its own lean range
 *   (`flowerLeanRange`), so a head whose petals reach the cell's side edge
 *   swings from rest inward and back rather than out of the cell
 *   (`flowerLean`). `flowerSwayFaults` holds every range, at the swing's
 *   extreme, to the pose rule's bounds.
 * - **Not a seed, not a wilt** (`FlowerLook.still`, as 2D rules), and a bud
 *   sways `budFactor` of a bloom's swing.
 */

/** One head's own swing. */
export interface FlowerHeadSway {
    readonly periodMs: number;
    /** Radians. */
    readonly phase: number;
    /** The half-swing before its range and the gust, degrees. */
    readonly degrees: number;
}

/** Head `index` of a bed (its place in the model, every plant's heads in turn), off the bed's seed. */
export function flowerHeadSway(bedSeed: number, index: number): FlowerHeadSway {
    const draw = mulberry32(mixSeed(bedSeed, index) >>> 0);
    const { periodMs, degrees } = FLOWER_SWAY;
    return {
        periodMs: periodMs.min + (periodMs.max - periodMs.min) * draw(),
        degrees: degrees.min + (degrees.max - degrees.min) * draw(),
        phase: draw() * Math.PI * 2,
    };
}

/** How much of a bloom's swing a flower at this stage sways: 0 for a still one (a seed, a wilt). */
export function flowerSwayShare(look: Pick<FlowerLook, 'stage' | 'still'>): number {
    if (look.still) return 0;
    if (look.stage === 'bud') return FLOWER_SWAY.budFactor;
    if (look.stage === 'sprout') return FLOWER_SWAY.sproutFactor;
    return 1;
}

/** The camp's gust at world (x, z) and `seconds` (the foliage shader's, `CAMP_3D.wind.gust`): 0.3 to 1. */
export function campWindGust(seconds: number, x: number, z: number): number {
    const gust = CAMP_3D.wind.gust;
    return gust.base + gust.swing * Math.sin(seconds * gust.rate + x * gust.x + z * gust.z);
}

/**
 * The span a head swings over: its range, cut to its own half-swing times
 * `share` either side of rest. It always holds 0.
 */
export function flowerSwaySpan(range: FlowerLeanRange, degrees: number, share: number): FlowerLeanRange {
    const reach = Math.max(0, degrees * share);
    return [Math.min(0, Math.max(range[0], -reach)) || 0, Math.max(0, Math.min(range[1], reach)) || 0];
}

/**
 * A head's lean now, degrees. Its swing (`sin` plus a quicker flutter, held
 * to -1..1) runs over its span (`flowerSwaySpan`), scaled toward rest by
 * `wind` (the scene's `uWind` times the gust, 0..1). The span holds 0 and
 * `wind` is at most 1, so the lean never leaves the span, and a still wind
 * is rest exactly.
 */
export function flowerLean(sway: FlowerHeadSway, span: FlowerLeanRange, seconds: number, wind: number): number {
    const strength = clamp01(wind);
    if (strength === 0) return 0;
    const { share, rate } = FLOWER_SWAY.flutter;
    const turn = (2 * Math.PI * seconds * 1000) / sway.periodMs + sway.phase;
    const swing = (1 - share) * Math.sin(turn) + share * Math.sin(turn * rate + sway.phase * 1.7);
    const middle = (span[0] + span[1]) / 2;
    const half = (span[1] - span[0]) / 2;
    return strength * (middle + half * swing);
}

/** The leans `flowerSwayFaults` tries across a span: both ends and the steps between. */
const SPAN_SAMPLES = 8;

/**
 * What is wrong with these lean ranges on this file, one line a fault;
 * empty when every head stays in the cell at every lean of its span. A head
 * is tried at bloom (its full swing) and as a bud (scaled and lifted as
 * `poseFlowerHead` poses it, at `budFactor` of the swing), at its span's
 * ends and between, over its stored (x, y) hull: no vertex past the cell's
 * side edge or below the ground. A lean about Z moves no vertex across Z,
 * so the cell's front and back are the pose rule's (`flowerPoseFaults`),
 * checked at rest here too.
 */
export function flowerSwayFaults(
    bounds: FlowerModelBounds,
    pose: FlowerPose,
    rangeFor: (head: string) => FlowerLeanRange,
): string[] {
    const faults: string[] = [];
    const edge = FLOWER_CELL_HALF + FLOWER_FIT_TOLERANCE;
    const stages = [
        { stage: 'bloom', scale: 1, lift: () => 0, share: 1 },
        { stage: 'bud', scale: pose.budScale, lift: (head: string) => budLiftFor(pose, head), share: FLOWER_SWAY.budFactor },
    ] as const;
    for (const head of bounds.heads) {
        const [px, py, pz] = head.pivot;
        for (const zz of head.yz.map(([, z]) => z)) {
            if (Math.abs(pz + zz) > edge) faults.push(`${head.name}: at rest it spans z ${round(pz + zz)}, outside the cell`);
        }
        for (const { stage, scale, lift, share } of stages) {
            const span = flowerSwaySpan(rangeFor(head.name), FLOWER_SWAY.degrees.max, share);
            for (let step = 0; step <= SPAN_SAMPLES; step++) {
                const lean = span[0] + ((span[1] - span[0]) * step) / SPAN_SAMPLES;
                const extent = leanedExtent(head.xy, lean, scale);
                const minX = px + extent.minX;
                const maxX = px + extent.maxX;
                const minY = py + lift(head.name) + extent.minY;
                if (minX < -edge || maxX > edge) {
                    faults.push(`${head.name}: a ${stage} leaning ${round(lean)} degrees spans x ${round(minX)} to ${round(maxX)}, outside the cell`);
                }
                if (minY < -FLOWER_FIT_TOLERANCE) {
                    faults.push(`${head.name}: a ${stage} leaning ${round(lean)} degrees reaches y = ${round(minY)}, below the ground`);
                }
            }
        }
    }
    return [...new Set(faults)];
}

/** A hull turned by `degrees` about Z through its origin (three's `rotateZ`) after a scale: its x range and lowest y. */
export function leanedExtent(
    xy: readonly (readonly [number, number])[],
    degrees: number,
    scale = 1,
): { readonly minX: number; readonly maxX: number; readonly minY: number } {
    const angle = (degrees * Math.PI) / 180;
    const cos = Math.cos(angle);
    const sin = Math.sin(angle);
    let minX = Infinity;
    let maxX = -Infinity;
    let minY = Infinity;
    for (const [x0, y0] of xy) {
        const x = x0 * scale;
        const y = y0 * scale;
        const turnedX = x * cos - y * sin;
        const turnedY = x * sin + y * cos;
        minX = Math.min(minX, turnedX);
        maxX = Math.max(maxX, turnedX);
        minY = Math.min(minY, turnedY);
    }
    return { minX, maxX, minY };
}

/**
 * The sprout's lean as a shear about its feet: a vertex moves across X by
 * `-tan(lean)` times its height, so the soil at the ground never moves and
 * no vertex rises or sinks (a lean of the whole plant, the 2D shear's).
 */
export function sproutShear(degrees: number): number {
    return -Math.tan((degrees * Math.PI) / 180) || 0;
}

/** What is wrong with the sprout's swing on its file: no vertex past the cell's side edge at either extreme. */
export function sproutSwayFaults(bounds: FlowerPlantBounds, range: FlowerLeanRange): string[] {
    const faults: string[] = [];
    const edge = FLOWER_CELL_HALF + FLOWER_FIT_TOLERANCE;
    const span = flowerSwaySpan(range, FLOWER_SWAY.degrees.max, FLOWER_SWAY.sproutFactor);
    for (const lean of span) {
        const k = sproutShear(lean);
        const xs = bounds.xy.map(([x, y]) => x + k * y);
        if (Math.min(...xs) < -edge || Math.max(...xs) > edge) {
            faults.push(`a sprout leaning ${round(lean)} degrees spans x ${round(Math.min(...xs))} to ${round(Math.max(...xs))}, outside the cell`);
        }
    }
    if (bounds.z[0] < -edge || bounds.z[1] > edge) faults.push(`the sprout spans z ${bounds.z[0]} to ${bounds.z[1]}, outside the cell`);
    if (Math.min(...bounds.xy.map(([, y]) => y)) < -FLOWER_FIT_TOLERANCE) faults.push('the sprout reaches below the ground');
    return faults;
}

/**
 * The widest range, in quarter degrees out to the swing's maximum, that
 * `flowerSwayFaults` passes for one head: what the measure script suggests
 * for `FLOWER_LEAN_ROWS`.
 */
export function widestLeanRange(bounds: FlowerModelBounds, pose: FlowerPose, head: string): FlowerLeanRange {
    const only: FlowerModelBounds = { ...bounds, heads: bounds.heads.filter(h => h.name === head) };
    const max = FLOWER_SWAY.degrees.max;
    const fits = (range: FlowerLeanRange) => flowerSwayFaults(only, pose, () => range).every(fault => !fault.includes('leaning'));
    let low = 0;
    while (low > -max && fits([low - 0.25, 0])) low -= 0.25;
    let high = 0;
    while (high < max && fits([0, high + 0.25])) high += 0.25;
    return [low, high];
}

function round(value: number): number {
    return Math.round(value * 1000) / 1000;
}
