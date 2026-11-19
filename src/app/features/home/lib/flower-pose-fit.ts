/**
 * Does a flower's bud and wilt pose stay in its bed? The rule the pose
 * table (`flower-pose.config.ts`) is held to, over the bounding numbers
 * measured off the CDN's phone-tier models
 * (`flower-model-bounds.generated.ts`, `scripts/measure-flower-models.ts`).
 * Pure numbers, no three.js: the spec reads it, and so does the script that
 * suggests a pose for a newly measured file.
 *
 * Units are the model file's own (the plant's root frame): the library
 * halves a flower to one cell (`flowerShipped`), so the cell is the square
 * |x|, |z| <= 0.5 and the ground is y = 0.
 *
 * The pose is `poseFlowerHead`'s: every head node turns about its own X axis
 * through its pivot for a wilt (three's `rotateX`, so a positive angle tips
 * the top toward +Z, the camera), and for a bud scales toward its pivot and
 * rises by `budLift`. A head node in these files carries no rotation or
 * scale of its own (the script refuses one that does), so its local frame
 * is the plant's, moved to the pivot.
 */

/** The ground and the cell's half width, in file units. */
export const FLOWER_CELL_HALF = 0.5;

/**
 * Slack on every comparison: the stored numbers are rounded to a
 * thousandth, and a petal resting exactly on the ground or the cell's edge
 * is in.
 */
export const FLOWER_FIT_TOLERANCE = 0.005;

/**
 * How far from a head's pivot, across the ground, a stem vertex counts as
 * that head's stem: the radius `stemTip` is measured in (0.04 world units,
 * about a pixel and a half of a cell).
 */
export const FLOWER_STEM_TIP_RADIUS = 0.08;

/**
 * How far a hanging head's pivot (the top of a bell) may sit from the
 * nearest stem vertex: 0.05 world units, about a pixel and a half. The arch
 * meets a bell from the side, so its nearest vertex is a little further off
 * than a stem's tip under an upright head (the bellflower's first bell,
 * 0.09 on 2026-11-18, reads as hanging from it in a render).
 */
export const FLOWER_HANG_REACH = 0.1;

/** One head node of a flower file, measured. */
export interface FlowerHeadBounds {
    /** `head`, `head_2`, ... */
    readonly name: string;
    /** The node's position in the plant's frame. */
    readonly pivot: readonly [number, number, number];
    /** Every vertex under the head (petals and center), head-local: the x range. */
    readonly x: readonly [number, number];
    /**
     * The same vertices' convex hull in the head-local (y, z) plane, which is
     * all a turn about X needs: x does not move.
     */
    readonly yz: readonly (readonly [number, number])[];
    /**
     * The same vertices' convex hull in the head-local (x, y) plane: what a
     * lean about Z needs (`flowerSwayFaults`), since z does not move.
     */
    readonly xy: readonly (readonly [number, number])[];
    /**
     * The highest stem vertex within `FLOWER_STEM_TIP_RADIUS` of the pivot
     * across the ground, in the plant's frame; null when no stem is under
     * the head at all.
     */
    readonly stemTip: number | null;
    /**
     * The distance from the pivot to the nearest stem vertex, in any
     * direction: how a hanging head (a bellflower bell, pivot at its top)
     * is held to its stem.
     */
    readonly stemGap: number;
}

/** One flower file, measured. */
export interface FlowerModelBounds {
    /** The CDN path measured. */
    readonly file: string;
    /** Its size, so a re-export is visible as a changed row. */
    readonly bytes: number;
    readonly heads: readonly FlowerHeadBounds[];
}

/** A plant with no head (the shared sprout), measured whole in its root's frame. */
export interface FlowerPlantBounds {
    /** The CDN path measured. */
    readonly file: string;
    readonly bytes: number;
    /** Every vertex's convex hull in the (x, y) plane: what its shear across X needs. */
    readonly xy: readonly (readonly [number, number])[];
    /** Its z range, which a shear across X does not move. */
    readonly z: readonly [number, number];
}

/**
 * A head's lean range in the camp's wind (`flower-sway.ts`), degrees about
 * its pivot's Z axis: `[min, max]`, a positive lean tipping the top toward -X.
 */
export type FlowerLeanRange = readonly [number, number];

/** How a species' heads pose for a bud and a wilt. */
export interface FlowerPose {
    /** A wilt's forward tip, in degrees. */
    readonly wiltDegrees: number;
    /** A bud's head scale toward its pivot. */
    readonly budScale: number;
    /** A bud's head raised by this much (file units), after the scale. */
    readonly budLift: number;
    /**
     * A head's own lift, by node name (`head_2`), where the heads of one
     * plant meet their stems at different heights; a head not listed takes
     * `budLift`.
     */
    readonly budLiftByHead?: Readonly<Record<string, number>>;
}

/** The lift a bud puts on this head node. */
export function budLiftFor(pose: FlowerPose, head: string): number {
    return pose.budLiftByHead?.[head] ?? pose.budLift;
}

/** Where a wilted head's vertices reach, in the plant's frame. */
export interface FlowerExtent {
    readonly minX: number;
    readonly maxX: number;
    readonly minY: number;
    readonly minZ: number;
    readonly maxZ: number;
}

/** A head tipped forward by `degrees`, as `rotateX` turns it. */
export function wiltedHeadExtent(head: FlowerHeadBounds, degrees: number): FlowerExtent {
    const angle = (degrees * Math.PI) / 180;
    const cos = Math.cos(angle);
    const sin = Math.sin(angle);
    let minY = Infinity;
    let minZ = Infinity;
    let maxZ = -Infinity;
    for (const [y, z] of head.yz) {
        const turnedY = y * cos - z * sin;
        const turnedZ = y * sin + z * cos;
        minY = Math.min(minY, turnedY);
        minZ = Math.min(minZ, turnedZ);
        maxZ = Math.max(maxZ, turnedZ);
    }
    const [px, py, pz] = head.pivot;
    return { minX: px + head.x[0], maxX: px + head.x[1], minY: py + minY, minZ: pz + minZ, maxZ: pz + maxZ };
}

/** A head hangs when nothing of it rises above its pivot (the bellflower's bells). */
export function headHangs(head: FlowerHeadBounds): boolean {
    return Math.max(...head.yz.map(([y]) => y)) <= FLOWER_FIT_TOLERANCE;
}

/** A bud's head, scaled toward its pivot and lifted: its lowest and highest point. */
export function budHeadSpan(head: FlowerHeadBounds, pose: FlowerPose): { readonly bottom: number; readonly top: number } {
    const ys = head.yz.map(([y]) => y);
    const base = head.pivot[1] + budLiftFor(pose, head.name);
    return { bottom: base + pose.budScale * Math.min(...ys), top: base + pose.budScale * Math.max(...ys) };
}

/**
 * What is wrong with `pose` on this file, one line a fault; empty when the
 * pose stays in the bed.
 *
 * - A wilt: no vertex of any head below the ground or outside the cell.
 * - A bud on an upright head: it sits ON the stem's tip. Its bottom is not
 *   above the tip (no gap under a floating bud) and at least half of it
 *   stands above the tip (not sunk into the stem or the leaves).
 * - A bud on a hanging head: its top, where it hangs from, is still within
 *   `FLOWER_HANG_REACH` of the stem (`stemGap` plus its lift).
 * - An upright head with no stem under it at all is a fault of the file,
 *   reported.
 */
export function flowerPoseFaults(bounds: FlowerModelBounds, pose: FlowerPose): string[] {
    const faults: string[] = [];
    const tol = FLOWER_FIT_TOLERANCE;
    const edge = FLOWER_CELL_HALF + tol;
    for (const head of bounds.heads) {
        const wilt = wiltedHeadExtent(head, pose.wiltDegrees);
        if (wilt.minY < -tol) faults.push(`${head.name}: a wilt reaches y = ${round(wilt.minY)}, below the ground`);
        if (wilt.minX < -edge || wilt.maxX > edge) {
            faults.push(`${head.name}: a wilt spans x ${round(wilt.minX)} to ${round(wilt.maxX)}, outside the cell`);
        }
        if (wilt.minZ < -edge || wilt.maxZ > edge) {
            faults.push(`${head.name}: a wilt spans z ${round(wilt.minZ)} to ${round(wilt.maxZ)}, outside the cell`);
        }
        const bud = budHeadSpan(head, pose);
        if (bud.bottom < -tol) faults.push(`${head.name}: a bud reaches y = ${round(bud.bottom)}, below the ground`);
        if (headHangs(head)) {
            const gap = head.stemGap + Math.abs(budLiftFor(pose, head.name));
            if (gap > FLOWER_HANG_REACH + tol) {
                faults.push(`${head.name}: a hanging bud hangs ${round(gap)} from its stem`);
            }
        } else if (head.stemTip === null) {
            faults.push(`${head.name}: no stem within ${FLOWER_STEM_TIP_RADIUS} of the pivot`);
        } else {
            if (bud.bottom > head.stemTip + tol) {
                faults.push(`${head.name}: a bud floats, its bottom at ${round(bud.bottom)} over the stem's tip at ${round(head.stemTip)}`);
            }
            if ((bud.bottom + bud.top) / 2 < head.stemTip - tol) {
                faults.push(`${head.name}: a bud sinks, its middle at ${round((bud.bottom + bud.top) / 2)} under the stem's tip at ${round(head.stemTip)}`);
            }
        }
    }
    return faults;
}

function round(value: number): number {
    return Math.round(value * 1000) / 1000;
}
