import { CAMP_3D } from '../../config/camp-3d.config';
import type { PlotExitFact, PlotPoint, PlotTap } from '../../services/plot-scene-source';
import type { Camp3dRay } from './camp-3d-walk-pick';

/** A rect in plot px. */
export interface CampExitRect {
    readonly x: number;
    readonly y: number;
    readonly w: number;
    readonly h: number;
}

/** The exit's drawn shaft, as a click hits it: its radius and height, world units (`CAMP_3D.exit.beacon`, padded). */
export interface CampExitShaft {
    readonly radius: number;
    readonly height: number;
}

/** What a 3D click needs of the camp to find an exit under it. Three-free, so a spec walks it over a made-up camp. */
export interface CampExitHitSource {
    readonly exits: readonly PlotExitFact[];
    /** World units per plot px (`CAMP_3D.worldPerPx`). */
    readonly worldPerPx: number;
    /** The ground the walker stands on at a WORLD point (`CampWorld.walkHeightAt`): the shaft's foot. */
    heightAt(x: number, z: number): number;
}

/** The shaft as a click hits it: the drawn beacon, `CAMP_3D.exit.hit.shaftPad` wider all round. */
export const CAMP_EXIT_SHAFT: CampExitShaft = {
    radius: CAMP_3D.exit.beacon.radius + CAMP_3D.exit.hit.shaftPad,
    height: CAMP_3D.exit.beacon.height,
};

/**
 * The exit's whole road mouth on the ground, plot px (owner report
 * 2026-12-06: the West Road's way to Pokémon Square was "a tiny click
 * target"). The 2D map's click hits the trigger (an 8 px strip on the Forest)
 * and the road patch in front of it; in 3D the player also sees the trail
 * running on into the bank and the gold wash, so the mouth runs from the
 * patch's start to the trail's end (`CAMP_3D.exit.trailBeyondPx` past the
 * trigger's middle, `exitTrail`), and is never narrower across than
 * `CAMP_3D.exit.hit.minAcrossPx`, centered on the road. It covers only the
 * road: the camp's own ground beside it stays the walk's.
 */
export function campExitMouth(exit: PlotExitFact): CampExitRect {
    const { trigger, path, dir } = exit;
    const { trailBeyondPx, hit } = CAMP_3D.exit;
    const horizontal = dir === 'left' || dir === 'right';
    const cx = trigger.x + trigger.w / 2;
    const cy = trigger.y + trigger.h / 2;
    // Along the road: the patch, the trigger, and the trail on past its middle.
    let from: number;
    let to: number;
    switch (dir) {
        case 'right':
            from = Math.min(path.x, trigger.x);
            to = Math.max(trigger.x + trigger.w, cx + trailBeyondPx);
            break;
        case 'left':
            from = Math.min(trigger.x, cx - trailBeyondPx);
            to = Math.max(path.x + path.w, trigger.x + trigger.w);
            break;
        case 'down':
            from = Math.min(path.y, trigger.y);
            to = Math.max(trigger.y + trigger.h, cy + trailBeyondPx);
            break;
        case 'up':
            from = Math.min(trigger.y, cy - trailBeyondPx);
            to = Math.max(path.y + path.h, trigger.y + trigger.h);
            break;
    }
    // Across it: the road as wide as it is drawn, or the floor, centered.
    const across = Math.max(horizontal ? path.h : path.w, horizontal ? trigger.h : trigger.w, hit.minAcrossPx);
    const middle = horizontal ? cy : cx;
    return horizontal
        ? { x: from, y: middle - across / 2, w: to - from, h: across }
        : { x: middle - across / 2, y: from, w: across, h: to - from };
}

function inRect(at: PlotPoint, rect: CampExitRect): boolean {
    return at.x >= rect.x && at.x <= rect.x + rect.w && at.y >= rect.y && at.y <= rect.y + rect.h;
}

/**
 * Where along a vertical shaft standing at `foot` (world) a ray first meets
 * it: the distance along the ray's UNIT direction, or null for a miss. The
 * shaft is a solid cylinder, sides and top, so a camera looking down on it
 * hits its top as well.
 */
export function shaftHitDistance(
    ray: Camp3dRay,
    foot: { readonly x: number; readonly y: number; readonly z: number },
    shaft: CampExitShaft,
): number | null {
    const length = Math.hypot(ray.direction.x, ray.direction.y, ray.direction.z);
    if (!(length > 0) || !(shaft.radius > 0) || !(shaft.height > 0)) return null;
    const dx = ray.direction.x / length;
    const dy = ray.direction.y / length;
    const dz = ray.direction.z / length;
    const ox = ray.origin.x - foot.x;
    const oy = ray.origin.y - foot.y;
    const oz = ray.origin.z - foot.z;
    // Across: |o + t·d|² = r² in x and z.
    let near = -Infinity;
    let far = Infinity;
    const a = dx * dx + dz * dz;
    const c = ox * ox + oz * oz - shaft.radius * shaft.radius;
    if (a < 1e-12) {
        if (c > 0) return null;
    } else {
        const b = ox * dx + oz * dz;
        const disc = b * b - a * c;
        if (disc < 0) return null;
        const root = Math.sqrt(disc);
        near = (-b - root) / a;
        far = (-b + root) / a;
    }
    // Up: between the foot and the top.
    if (Math.abs(dy) < 1e-12) {
        if (oy < 0 || oy > shaft.height) return null;
    } else {
        const t0 = -oy / dy;
        const t1 = (shaft.height - oy) / dy;
        near = Math.max(near, Math.min(t0, t1));
        far = Math.min(far, Math.max(t0, t1));
    }
    if (near > far || far < 0) return null;
    return Math.max(near, 0);
}

/**
 * The exit a 3D click means, as the tap the plot reads (`PlotTap`), or null.
 * `ground` is where the ray meets the ground (`camp3dGroundAt`), null for a
 * click that missed it. An exit is hit on its whole road mouth
 * (`campExitMouth`), or on its gold shaft where the ray meets the shaft
 * before the ground. The tap's point is the hit held inside the road patch,
 * which is the rect the plot's own click test reads as that exit
 * (`DistrictScene.clickTargetAt`), so the walk to the road and the departure
 * at its end are the 2D map's, unchanged.
 *
 * Run AFTER the camp's pieces (`Camp3dProps.walkHit`): a piece, the house,
 * the sign or a pickup under the pointer keeps its click.
 */
export function camp3dExitAt(
    ray: Camp3dRay,
    ground: PlotPoint | null,
    source: CampExitHitSource,
    shaft: CampExitShaft = CAMP_EXIT_SHAFT,
): PlotTap | null {
    const perPx = source.worldPerPx;
    if (!(perPx > 0) || !source.exits.length) return null;
    const groundDistance = ground
        ? Math.hypot(ground.x * perPx - ray.origin.x, source.heightAt(ground.x * perPx, ground.y * perPx) - ray.origin.y, ground.y * perPx - ray.origin.z)
        : Infinity;
    let best: { exit: PlotExitFact; at: PlotPoint; distance: number } | null = null;
    for (const exit of source.exits) {
        if (ground && inRect(ground, campExitMouth(exit)) && (!best || groundDistance < best.distance)) {
            best = { exit, at: ground, distance: groundDistance };
        }
        const { x, y, w, h } = exit.trigger;
        const fx = (x + w / 2) * perPx;
        const fz = (y + h / 2) * perPx;
        const distance = shaftHitDistance(ray, { x: fx, y: source.heightAt(fx, fz), z: fz }, shaft);
        if (distance !== null && distance <= groundDistance && (!best || distance < best.distance)) {
            best = { exit, at: { x: x + w / 2, y: y + h / 2 }, distance };
        }
    }
    if (!best) return null;
    const { path } = best.exit;
    return {
        point: {
            x: Math.min(Math.max(best.at.x, path.x), path.x + path.w),
            y: Math.min(Math.max(best.at.y, path.y), path.y + path.h),
        },
        piece: null,
    };
}
