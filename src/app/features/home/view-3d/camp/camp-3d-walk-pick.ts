import type { PlotPoint } from '../../services/camp-3d-walk.service';

/** A ray in the camp's world: x east, y up, z south (`CampHeightfield.toWorld`'s axes). */
export interface Camp3dRay {
    readonly origin: { readonly x: number; readonly y: number; readonly z: number };
    /** Need not be unit length; it is normalised here. */
    readonly direction: { readonly x: number; readonly y: number; readonly z: number };
}

/** The ground a click is put on: its height at a world point, and the plot's scale. */
export interface Camp3dGroundSource {
    /** World units per plot px (`CAMP_3D.worldPerPx`). */
    readonly worldPerPx: number;
    /** The ground's height at a WORLD point (x, z): `CampWorld.walkHeightAt`, the ground the walker stands on. */
    heightAt(x: number, z: number): number;
}

/** How the march finds the ground: its step, how far it looks, and how finely it closes in. */
export interface Camp3dGroundMarch {
    /** World units a march step covers along the ray: under the heightfield's texel, so no ripple is stepped over. */
    readonly stepWorld: number;
    /** The furthest along the ray the ground is looked for, world units. */
    readonly maxWorld: number;
    /** Halvings once the ray has gone under the ground. */
    readonly refine: number;
}

/**
 * A quarter of a world unit (8 plot px, one heightmap texel) a step, as far
 * as the camp's far plane, and twelve halvings: the answer lands within a
 * sixteen-thousandth of a step of the true crossing.
 */
export const CAMP_3D_GROUND_MARCH: Camp3dGroundMarch = { stepWorld: 0.25, maxWorld: 400, refine: 12 };

/**
 * Where a ray first meets the camp's ground, as a plot px: the click to walk
 * of the 3D camp (owner 2026-11-21: "Using left/right mouse click in 3D mode
 * should also move my character in 3D space"). The camp's ground is a
 * heightfield, not a plane, so the ray is marched from the lens in steps
 * shorter than a texel until it is under the ground, then halved down to
 * the crossing. Three-free, so a spec walks it over a made-up field.
 *
 * Null for a ray that never comes down to the ground within `maxWorld`
 * (aimed at the sky), or that starts under it. The point can lie outside
 * the plot: the walk goes to the nearest spot it can stand on
 * (`StageGround.route`), as a 2D click past a wall does.
 */
export function camp3dGroundAt(ray: Camp3dRay, ground: Camp3dGroundSource, march: Camp3dGroundMarch = CAMP_3D_GROUND_MARCH): PlotPoint | null {
    const { origin } = ray;
    const length = Math.hypot(ray.direction.x, ray.direction.y, ray.direction.z);
    if (!(length > 0) || !(ground.worldPerPx > 0)) return null;
    const dx = ray.direction.x / length;
    const dy = ray.direction.y / length;
    const dz = ray.direction.z / length;
    /** How far over the ground the ray is at `t` along it (below 0: under it). */
    const clearance = (t: number): number => origin.y + dy * t - ground.heightAt(origin.x + dx * t, origin.z + dz * t);
    if (!(clearance(0) > 0)) return null;
    let near = 0;
    let far = -1;
    for (let t = march.stepWorld; t <= march.maxWorld; t += march.stepWorld) {
        if (clearance(t) <= 0) {
            far = t;
            break;
        }
        near = t;
    }
    if (far < 0) return null;
    for (let i = 0; i < march.refine; i++) {
        const mid = (near + far) / 2;
        if (clearance(mid) > 0) near = mid;
        else far = mid;
    }
    const t = (near + far) / 2;
    return { x: (origin.x + dx * t) / ground.worldPerPx, y: (origin.z + dz * t) / ground.worldPerPx };
}
