import type * as THREE from 'three';

/**
 * Keeping the camp's camera out of the forest (owner playtest 2026-11-04:
 * turning right from the east road put the lens inside a conifer, and the
 * whole frame went flat green).
 *
 * The stage-set camera orbits the leader at a fixed pitch, three yaw stops
 * and a clamped zoom, so every pose is a straight ARM from the pivot out to
 * the lens. Each standing model is an upright cylinder here
 * (`FoliageBound`, `Camp3dScenery.bounds`). The arm is shortened to the
 * farthest point on it that stands clear of every bound, grown by a margin:
 * the lens slides in toward the leader, as a third-person spring arm does,
 * and never sits inside one. A tree of the forest's own
 * (`CampFoliage.solidBounds`) it does not move for: the foliage shader fades
 * the ones the lens is in, and what stands between it and the leader
 * (`stylize`'s dither, `camp-3d-materials.ts`).
 *
 * Plain numbers, no renderer: the spec walks every stop and zoom from the
 * arrival point with these functions.
 */

/** A plant's solid volume for the camera: an upright cylinder, world units. */
export interface FoliageBound {
    readonly x: number;
    readonly z: number;
    /** Radius about (x, z). */
    readonly r: number;
    /** Bottom and top. */
    readonly y0: number;
    readonly y1: number;
}

export interface ArmClearance {
    /** How far clear of a bound the lens must stand, world units. */
    readonly margin: number;
    /** The arm never shortens below this (world units); a pivot boxed in on every side keeps this much. */
    readonly minLength: number;
}

type Point = THREE.Vector3Like;

/** Is `p` inside `bound` grown by `margin`? */
export function insideBound(p: Point, bound: FoliageBound, margin = 0): boolean {
    if (p.y < bound.y0 - margin || p.y > bound.y1 + margin) return false;
    const r = bound.r + margin;
    return (p.x - bound.x) ** 2 + (p.z - bound.z) ** 2 < r * r;
}

/** Is `p` inside any of `bounds`, each grown by `margin`? */
export function insideAnyBound(p: Point, bounds: readonly FoliageBound[], margin = 0): boolean {
    return bounds.some(bound => insideBound(p, bound, margin));
}

/**
 * The stretch of the arm `pivot + (lens − pivot)·t`, t in [0, 1], that lies
 * inside `bound` grown by `margin`, or null when it misses.
 */
export function armInterval(pivot: Point, lens: Point, bound: FoliageBound, margin: number): readonly [number, number] | null {
    const dx = lens.x - pivot.x;
    const dy = lens.y - pivot.y;
    const dz = lens.z - pivot.z;
    let lo = 0;
    let hi = 1;
    // Height: y0 - m <= py + dy t <= y1 + m.
    const y0 = bound.y0 - margin;
    const y1 = bound.y1 + margin;
    if (Math.abs(dy) < 1e-9) {
        if (pivot.y < y0 || pivot.y > y1) return null;
    } else {
        const a = (y0 - pivot.y) / dy;
        const b = (y1 - pivot.y) / dy;
        lo = Math.max(lo, Math.min(a, b));
        hi = Math.min(hi, Math.max(a, b));
    }
    if (lo >= hi) return null;
    // Round: |(px, pz) + (dx, dz) t − (x, z)|² <= r².
    const r = bound.r + margin;
    const ox = pivot.x - bound.x;
    const oz = pivot.z - bound.z;
    const qa = dx * dx + dz * dz;
    const qb = 2 * (ox * dx + oz * dz);
    const qc = ox * ox + oz * oz - r * r;
    if (qa < 1e-12) {
        if (qc > 0) return null;
    } else {
        const disc = qb * qb - 4 * qa * qc;
        if (disc <= 0) return null;
        const root = Math.sqrt(disc);
        lo = Math.max(lo, (-qb - root) / (2 * qa));
        hi = Math.min(hi, (-qb + root) / (2 * qa));
    }
    return lo < hi ? [lo, hi] : null;
}

/**
 * How much of the arm from `pivot` to `lens` the camera may use, as a
 * fraction of it: 1 when the lens is already clear, else the FARTHEST
 * clear point on the arm, so a gap between two trees keeps the lens out
 * where it was framed and the nearer tree is the shader's to fade. Never
 * below `minLength` of arm.
 */
export function clearArm(pivot: Point, lens: Point, bounds: readonly FoliageBound[], clearance: ArmClearance): number {
    const length = Math.hypot(lens.x - pivot.x, lens.y - pivot.y, lens.z - pivot.z);
    if (length < 1e-6) return 1;
    const reach = length + clearance.margin;
    const intervals: (readonly [number, number])[] = [];
    for (const bound of bounds) {
        // Cheap reject: the whole arm is farther than this off the bound's axis.
        if (Math.abs(bound.x - pivot.x) > reach + bound.r || Math.abs(bound.z - pivot.z) > reach + bound.r) continue;
        const hit = armInterval(pivot, lens, bound, clearance.margin);
        if (hit) intervals.push(hit);
    }
    const floor = Math.min(1, clearance.minLength / length);
    let t = 1;
    // Step inward past every stretch that holds t until none does.
    for (let moved = true; moved && t > floor;) {
        moved = false;
        for (const [lo, hi] of intervals) {
            if (t > lo && t <= hi) {
                t = lo;
                moved = true;
            }
        }
    }
    return Math.max(floor, t);
}
