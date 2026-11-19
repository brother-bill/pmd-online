import { BALANCE } from '../../../shared/config/balance.config';
import type { FurnitureEmissive } from '../../../shared/config/furniture-registry';
import { lampFlicker, lampSeed } from '../../../shared/lib/lighting/lamp-lights';
import { clamp01 } from '../../../shared/lib/util/clamp';

/**
 * A placed piece's night light in a 3D view (`FurnitureDef.emissive`) — a
 * PURE module, no three.js, so the home room's lamps (`home-3d-lamps.ts`)
 * and the camp's read one answer.
 *
 * The row is the 2D bloom's (`furniture-glow.ts`): its colour, its pool's
 * half width in world px, how far up the piece it sits and whether it is a
 * flame. Here it becomes a point light's colour, intensity, distance, decay
 * and lift, how strong the hour makes it, its flicker, and which of a room's
 * lamps get one of the few lights a frame can afford.
 */

/** One piece's point light, world units; `intensity` before the hour's strength and the flicker. */
export interface FurniturePointLight {
    readonly color: number;
    readonly intensity: number;
    /** Where it goes dark (three.js `PointLight.distance`). */
    readonly distance: number;
    readonly decay: number;
    /** Above the piece's base, world units. */
    readonly lift: number;
    /** A flame: `furnitureLightFlicker` moves it. Otherwise steady. */
    readonly flicker: boolean;
}

/**
 * The point light for a row's `emissive`. `worldPerPx` is the view's scale
 * (a 2D world px in world units), `heightWorld` the drawn piece's height:
 * the light sits `lift` of the way up it, as the 2D pool does.
 */
export function furniturePointLight(light: FurnitureEmissive, worldPerPx: number, heightWorld: number): FurniturePointLight {
    const tuning = BALANCE.furnitureLight3d;
    return {
        color: light.color,
        intensity: tuning.intensity,
        distance: light.radius * worldPerPx * tuning.reachOfRadius,
        decay: tuning.decay,
        lift: Math.max(0, heightWorld) * clamp01(light.lift ?? BALANCE.furnitureGlow.liftOfArt),
        flicker: light.flicker === true,
    };
}

/**
 * How strong a piece's light is at this hour, 0 to 1: the share of the day
 * gone, `1 - daylight` (a room's window daylight, or a yard's sky). A lamp
 * at noon gives no light; at midnight all of it.
 */
export function furnitureLightStrength(daylight: number): number {
    return 1 - clamp01(Number.isFinite(daylight) ? daylight : 1);
}

/**
 * A light's level now, around 1. A flame drifts by
 * `BALANCE.furnitureLight3d.flickerAmount` of the town lamps' flicker, on
 * its own seed (the piece's instance id), so two lanterns never breathe in
 * step. Reduce Motion, and any steady light, hold exactly 1.
 */
export function furnitureLightFlicker(light: Pick<FurniturePointLight, 'flicker'>, id: string, nowMs: number, reducedMotion: boolean): number {
    if (!light.flicker || reducedMotion) return 1;
    return 1 + BALANCE.furnitureLight3d.flickerAmount * lampFlicker(nowMs, lampSeed(`furniture:${id}`));
}

/**
 * How much of a piece's light reaches `distance` away, 1 at the piece to 0
 * at its `reach` (`FurniturePointLight.distance`), easing out as a light's
 * windowed falloff does: `(1 - d / reach)²`. What a view that cannot afford
 * the point light (a glow tier) tints an actor beside the piece by. Not a
 * finite positive reach, or past it, is none.
 */
export function furnitureLightFalloff(distance: number, reach: number): number {
    if (!(reach > 0) || !Number.isFinite(distance)) return 0;
    const share = 1 - clamp01(Math.abs(distance) / reach);
    return share * share;
}

/** What `pickNearestLights` ranks: an id and a spot on the ground plane. */
export interface FurnitureLightSpot {
    readonly id: string;
    readonly x: number;
    readonly z: number;
}

/**
 * At most `max` of `spots`, nearest the `focus` first (the camera's pivot:
 * the lamps the player is looking at), ties by id, so two frames over the
 * same room pick the same lamps in the same order. `out` is filled and
 * returned when given (a frame's scratch, no garbage).
 */
export function pickNearestLights<T extends FurnitureLightSpot>(
    spots: readonly T[],
    focus: { readonly x: number; readonly z: number },
    max: number,
    out: T[] = [],
): T[] {
    out.length = 0;
    const limit = Math.max(0, Math.floor(max));
    if (limit === 0) return out;
    const far = (spot: T) => (spot.x - focus.x) ** 2 + (spot.z - focus.z) ** 2;
    for (const spot of spots) {
        if (!Number.isFinite(spot.x) || !Number.isFinite(spot.z)) continue;
        const d = far(spot);
        // Insertion into a short sorted list: `max` is a handful.
        let at = out.length;
        while (at > 0) {
            const before = out[at - 1];
            const e = far(before);
            if (e < d || (e === d && before.id <= spot.id)) break;
            at--;
        }
        if (at >= limit) continue;
        out.splice(at, 0, spot);
        if (out.length > limit) out.length = limit;
    }
    return out;
}
