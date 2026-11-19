import { hashString } from '@singularity/pmd-contracts';
import { BALANCE } from '../../../shared/config/balance.config';
import { bakeShearFrames, plantMotion, plantShift, shearFrameIndex } from '../../../shared/lib/motion/plant-sway';
import type { PlantMotion } from '../../../shared/lib/motion/plant-sway';
import type { FlowerLook } from '../../../shared/lib/garden/garden';
import type { PlacedItem } from '../../../shared/lib/home-layout/placement';
import { FLOWER_STRIP_FEET_PX, FLOWER_STRIP_FRAME_COUNT, FLOWER_STRIP_FRAME_PX } from './flower-strip';

/**
 * A 2D flower bed's sway (the flowers v2 follow-up, 2026-11-18) — a PURE
 * module; `scenes/flower-strip-sway.ts` draws it.
 *
 * The stage strips have no sway frames (the art order says the sway is
 * code), and rotating pixel art reads badly, so a bed sways the way the
 * square's plants do (`shared/lib/motion/plant-sway.ts`): a whole-pixel
 * SHEAR about the plant's feet, baked once per strip into `2·maxShift + 1`
 * frames a stage, picked each frame by the plant's own seeded motion plus
 * the gust crossing the map. The base and the petals strip are baked the
 * same way and share one motion, so the tinted petals stay on the stem they
 * were drawn for. A seed and a wilt hold still (`FlowerLook.still`), and so
 * does every bed under Reduce Motion (`plantShift` answers 0).
 */

/** The strip row the shear turns on: the plant's feet (row 28 of 32), which never moves. */
export const FLOWER_STRIP_PIVOT_ROW = FLOWER_STRIP_FRAME_PX - FLOWER_STRIP_FEET_PX - 1;

/** The texture key a strip's baked sway frames go under. */
export function flowerStripSwayKey(stripKey: string): string {
    return `${stripKey}:sway`;
}

/** The baked frame for stage frame `stage` with the tip `shift` px over (east positive). */
export function flowerStripSwayFrameName(stage: number, shift: number): string {
    return `stage-${stage}~${shearFrameIndex(shift)}`;
}

/** Does this flower sway? Not a seed, not a wilt (`FlowerLook.still`). */
export function flowerStripSways(look: Pick<FlowerLook, 'still'>): boolean {
    return !look.still;
}

/** A bed's sway seed, from its instance id: the 2D bed's motion and every head of its 3D model (`flower-sway.ts`). */
export function flowerSwaySeed(instanceId: string): number {
    return hashString(`flower-sway:${instanceId}`);
}

/** A bed's own motion, seeded by its instance id: the owner and a visitor see it sway alike. */
export function flowerSwayMotion(item: Pick<PlacedItem, 'instanceId'>): PlantMotion {
    return plantMotion('flower', flowerSwaySeed(item.instanceId));
}

/** The tip's whole-px shift now: its own sway and the gust over world column `x`; 0 under Reduce Motion. */
export function flowerSwayShift(motion: PlantMotion, x: number, timeMs: number, reducedMotion: boolean): number {
    return plantShift(motion, x, timeMs, reducedMotion);
}

/** One baked sheet for a whole strip: a row per stage, a column per shift. */
export interface FlowerStripSwaySheet {
    readonly width: number;
    readonly height: number;
    /** RGBA, `width × height`. */
    readonly pixels: Uint8ClampedArray;
    /** Every frame's name and place on the sheet. */
    readonly frames: readonly { name: string; x: number; y: number; w: number; h: number }[];
    /** One frame's width: the strip frame's plus `maxShift` either side. */
    readonly frameWidth: number;
}

/**
 * Bake a stage strip (`w × h` RGBA, its frames side by side) into its sway
 * sheet. Each stage frame is sheared by `bakeShearFrames` about
 * `FLOWER_STRIP_PIVOT_ROW`, so every baked frame is the strip's own pixels
 * moved by whole rows, and the rest frame is the stage frame exactly, with
 * `maxShift` clear px either side.
 */
export function bakeFlowerStripSway(
    pixels: Uint8ClampedArray,
    w: number,
    h: number,
    maxShift = BALANCE.plantSway.maxShiftPx,
): FlowerStripSwaySheet {
    const stages = FLOWER_STRIP_FRAME_COUNT;
    const stageWidth = Math.floor(w / stages);
    const shifts = maxShift * 2 + 1;
    const frameWidth = stageWidth + maxShift * 2;
    const width = frameWidth * shifts;
    const height = h * stages;
    const out = new Uint8ClampedArray(width * height * 4);
    const frames: { name: string; x: number; y: number; w: number; h: number }[] = [];
    const one = new Uint8ClampedArray(stageWidth * h * 4);
    for (let stage = 0; stage < stages; stage++) {
        for (let row = 0; row < h; row++) {
            const from = (row * w + stage * stageWidth) * 4;
            one.set(pixels.subarray(from, from + stageWidth * 4), row * stageWidth * 4);
        }
        const sheared = bakeShearFrames(one, stageWidth, h, FLOWER_STRIP_PIVOT_ROW * (h / FLOWER_STRIP_FRAME_PX), maxShift);
        for (let row = 0; row < h; row++) {
            const from = row * width * 4;
            out.set(sheared.pixels.subarray(from, from + width * 4), ((stage * h + row) * width) * 4);
        }
        for (let index = 0; index < shifts; index++) {
            frames.push({
                name: flowerStripSwayFrameName(stage, index - maxShift),
                x: index * frameWidth,
                y: stage * h,
                w: frameWidth,
                h,
            });
        }
    }
    return { width, height, pixels: out, frames, frameWidth };
}

/**
 * The drawn width of a sway frame for a bed drawn `size` px square: the
 * strip frame's `size` plus the baked `maxShift` clear px either side, at
 * the bed's scale.
 */
export function flowerStripSwayWidth(size: number, maxShift = BALANCE.plantSway.maxShiftPx): number {
    return size * (FLOWER_STRIP_FRAME_PX + maxShift * 2) / FLOWER_STRIP_FRAME_PX;
}
