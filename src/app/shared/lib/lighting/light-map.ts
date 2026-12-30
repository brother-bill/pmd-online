import { BALANCE } from '../../config/balance.config';
import { clamp01 } from '../util/clamp';
import type { LightingFrame } from './lighting.types';

/**
 * A 2D light map: the night drawn as light, not as a tint per sprite (owner
 * 2026-10-23, square v5: "the lighting should be post processing where it
 * illuminates the surrounding area more realistically like my character
 * getting lit up as I walk near the light").
 *
 * One texture the size of the map, in the map's own pixels, cleared to the
 * AMBIENT colour (the town's tint for the hour, `LightingFrame.tint`) and then
 * each light laid over it as a smooth radial falloff of its colour: at the
 * light the map IS the light's colour (warm, near full), at its radius it is
 * the ambient, and between them it mixes (an alpha "over", not an add: an
 * add of warm onto the night's blue reads white, where lamplight reads warm). The
 * texture is drawn over the world with a MULTIPLY blend, under the world's UI
 * (signposts, prompts, names, bubbles) and never over the HUD (which is DOM).
 * So everything in the world — painting, buildings, plants, the player, the
 * keepers, a teammate's ghost — is lit by whatever light is where it stands,
 * and a walker under a lamp brightens because the map there is bright.
 *
 * Nothing darkens twice: the map is the ONLY night. `TownLighting` on a map
 * that uses one (`LightingProfile.lightMap`) darkens nothing — no tint, no
 * grade, no dusk bake of the painting — so lit ground shows the day art and
 * unlit ground the ambient over it.
 *
 * This file is the Phaser-free half, so a spec pins the maths the GPU does:
 * `lightMapAt` is exactly what one texel of the map holds. `light-map-layer.ts`
 * draws it. Reusable by any outdoor map.
 */

/** One light this frame, in world px. */
export interface LightSource {
    readonly id: string;
    readonly x: number;
    readonly y: number;
    readonly radius: number;
    /** 0xrrggbb. */
    readonly colour: number;
    /** 0..~1.05: how lit it is now (its schedule's level, flicker included). */
    readonly level: number;
    /** How much of the light's colour replaces the ambient where its falloff is 1. */
    readonly strength: number;
    /**
     * Its radius at rest, when `radius` is breathing around it (a lamp's
     * reach): the stamp is baked once at this and drawn scaled. Absent, `radius`.
     */
    readonly baseRadius?: number;
    /**
     * Fades evenly from its middle out (a smoothstep) instead of holding a
     * wide, even pool: for open ground, where that pool's rim shows (the
     * Landing's pale sand).
     */
    readonly soft?: true;
    /** It lies on the water itself: laid after the map's `shade`, which keeps every other light off it. */
    readonly overWater?: true;
}

export interface Rgb {
    readonly r: number;
    readonly g: number;
    readonly b: number;
}

export function rgbOf(colour: number): Rgb {
    return { r: ((colour >> 16) & 255) / 255, g: ((colour >> 8) & 255) / 255, b: (colour & 255) / 255 };
}

export function colourOf(rgb: Rgb): number {
    const byte = (v: number) => Math.round(clamp01(v) * 255);
    return (byte(rgb.r) << 16) | (byte(rgb.g) << 8) | byte(rgb.b);
}

/**
 * The map's ambient for a lighting frame: the town's own tint for the hour
 * (white by day, the violet dusk, the blue night) times, by the dusk, the
 * evening grade `TownLighting` gave every actor (`grade.actorTint`) and the
 * violet multiply its dusk bake gave the painting (`grade.violetMultiply`):
 * the shipped square's night, as one multiply over everything. (The bake's
 * desaturation has no multiply; the violet, which pulls green down most, is
 * what keeps unlit grass reading as night rather than dusk.)
 */
export function lightMapAmbient(frame: Pick<LightingFrame, 'tint' | 'duskMix'>): number {
    const dusk = clamp01(Number.isFinite(frame.duskMix) ? frame.duskMix : 0);
    const { actorTint, violetMultiply } = BALANCE.lighting.grade;
    let out = 0;
    for (const [channel, shift] of [16, 8, 0].entries()) {
        const tint = ((frame.tint >> shift) & 255) / 255;
        const actor = ((actorTint >> shift) & 255) / 255;
        const grade = 1 + (actor * violetMultiply[channel] - 1) * dusk;
        out |= Math.round(clamp01(tint * grade) * 255) << shift;
    }
    return out;
}

/**
 * One light's falloff at `distance` px from it, 0..1: 1 at the centre, 0 at
 * `radius`, one smooth curve between. `falloffPower` under 1 keeps a wide,
 * even pool, and from `rimFade` of the radius out a smoothstep eases it to
 * nothing, so the pool has no edge either: it ends with zero slope rather
 * than a last step down.
 *
 * Smooth, not stepped: the pool used to be eight flat bands, and the owner did
 * not want the concentric rings they drew round every lamp (2026-10-24). The
 * two numbers are tuned to the banded pool's own light (its area integral:
 * 0.441 of a full disc against the bands' 0.443), so a lamp lights as much
 * ground as it did, at the same radius.
 */
export function lightFalloff(distance: number, radius: number, soft = false): number {
    if (!(radius > 0) || !(distance < radius)) return 0;
    const { falloffPower, rimFade } = BALANCE.lightMap;
    const t = Math.max(0, distance) / radius;
    if (soft) return (1 - t) * (1 - t) * (1 + 2 * t);
    const rim = clamp01((t - rimFade) / (1 - rimFade));
    return (1 - t) ** falloffPower * (1 - rim * rim * (3 - 2 * rim));
}

/**
 * One light's cover at a texel, 0..1: its falloff × strength (baked into the
 * stamp's alpha) × its level (the stamp's own alpha), as the GPU multiplies
 * them.
 */
export function lightCover(light: LightSource, distance: number): number {
    if (!(light.level > 0)) return 0;
    return clamp01(Math.min(1, lightFalloff(distance, light.radius, light.soft) * light.strength) * Math.min(1, light.level));
}

/**
 * What the light map holds at world `x, y`: the ambient, with each light in
 * turn laid over it by its cover (`map = map × (1 − a) + colour × a`, the
 * stamp's alpha blend), each channel held at 1 (a multiply can only take
 * light away: the brightest the night gets is the day art). The falloff is
 * taken at the texel's centre, as the texture is baked.
 */
export function lightMapAt(x: number, y: number, ambient: number, lights: readonly LightSource[]): Rgb {
    let { r, g, b } = rgbOf(ambient);
    const cx = Math.floor(x) + 0.5;
    const cy = Math.floor(y) + 0.5;
    for (const light of lights) {
        const a = lightCover(light, Math.hypot(cx - light.x, cy - light.y));
        if (a === 0) continue;
        const c = rgbOf(light.colour);
        r = r * (1 - a) + c.r * a;
        g = g * (1 - a) + c.g * a;
        b = b * (1 - a) + c.b * a;
    }
    return { r: clamp01(r), g: clamp01(g), b: clamp01(b) };
}

/** A light's level on the redraw grid (`BALANCE.lightMap.levelStep`). */
export function quantiseLevel(level: number, step = BALANCE.lightMap.levelStep): number {
    if (!(level > 0)) return 0;
    return Math.round(level / step) * step;
}

/**
 * Does the map need drawing at all? Not by day with nothing lit: a white
 * multiply is the art itself, so the layer hides instead of costing a pass.
 */
export function lightMapIdle(ambient: number, lights: readonly Pick<LightSource, 'level'>[]): boolean {
    return (ambient & 0xffffff) === 0xffffff && lights.every(light => !(light.level > 0));
}

/**
 * The map's state as one string: ambient and every light's quantised level
 * and radius (a lamp's pool breathes with its flame).
 * Equal keys draw equal textures, so a steady night (reduced motion, or the
 * windows' near-still breath) redraws nothing frame to frame.
 */
export function lightMapKey(
    ambient: number,
    lights: readonly (Pick<LightSource, 'level'> & Partial<Pick<LightSource, 'radius' | 'x' | 'y'>>)[],
): string {
    let key = (ambient & 0xffffff).toString(16);
    for (const light of lights) {
        key += `,${quantiseLevel(light.level)}@${quantiseRadius(light.radius ?? 0)}`;
        // Where it is, on the whole pixel it is stamped at: a light carried
        // by somebody (Ampharos's tail) redraws when they move.
        if (light.x !== undefined && light.y !== undefined) key += `:${Math.round(light.x)},${Math.round(light.y)}`;
    }
    return key;
}

/** A light's radius on the redraw grid: a quarter pixel (a lamp's pool breathes by a few px). */
export function quantiseRadius(radius: number): number {
    return Number.isFinite(radius) ? Math.round(radius * 4) / 4 : 0;
}

/**
 * Is a new map due? At once when the ambient or the set of lit lights
 * changed (`structure`: a lamp coming on is never late); a level that only
 * flickered waits out `minMs` since the last draw, so a flame does not buy a
 * map-sized redraw every frame.
 */
export function lightMapRedrawDue(
    last: { readonly key: string; readonly structure: string; readonly at: number } | null,
    next: { readonly key: string; readonly structure: string },
    now: number,
    minMs = BALANCE.lightMap.flickerRedrawMs,
): boolean {
    if (!last || last.structure !== next.structure) return true;
    if (last.key === next.key) return false;
    return now - last.at >= minMs;
}

/** The map's ambient and which lights are lit, without their levels: what never waits. */
export function lightMapStructure(ambient: number, lights: readonly Pick<LightSource, 'level'>[]): string {
    let key = (ambient & 0xffffff).toString(16) + ':';
    for (const light of lights) key += quantiseLevel(light.level) > 0 ? '1' : '0';
    return key;
}

/**
 * How bright a point ends up relative to the day art, as one number (the
 * luma of `lightMapAt`): 1 is fully lit, the ambient's luma is unlit. What a
 * probe reads to say "the leader is lit".
 */
export function lightLuma(rgb: Rgb): number {
    return 0.2126 * rgb.r + 0.7152 * rgb.g + 0.0722 * rgb.b;
}

/**
 * How much of its light a lit light lays on the map at this dusk mix, 0..1
 * (`BALANCE.lightMap.presence`): nothing until `fromDusk`, all of it from
 * `toDusk`, a smoothstep between. The evening lets the pools in as it
 * darkens and the dawn takes them back as it brightens, so a light never
 * lands whole on ground the sky still lights.
 */
export function nightLightPresence(duskMix: number): number {
    const { fromDusk, toDusk } = BALANCE.lightMap.presence;
    const dusk = Number.isFinite(duskMix) ? duskMix : 0;
    const p = clamp01((dusk - fromDusk) / (toDusk - fromDusk));
    return p * p * (3 - 2 * p);
}

/**
 * What a lit light shows of itself at this dusk mix (a lantern's glow, a lit
 * pane): `glowFloor` of it at least, all of it by night. A flame reads in
 * any twilight; only its pool waits for the dark.
 */
export function nightGlowPresence(duskMix: number): number {
    const floor = BALANCE.lightMap.presence.glowFloor;
    return floor + (1 - floor) * nightLightPresence(duskMix);
}

/** The lights as the map lays them this frame: each at its level times the evening's presence. */
export function presentLights(lights: readonly LightSource[], duskMix: number): LightSource[] {
    const presence = nightLightPresence(duskMix);
    return lights.map(light => ({ ...light, level: light.level * presence }));
}

/**
 * A region the map holds at full bright (white, so the multiply leaves the
 * art as painted): something that GIVES light and so is never in the dark,
 * a zone's lava. Painting px; an open ring, holes inside it.
 */
export interface LightMapRegion {
    readonly outline: readonly { readonly x: number; readonly y: number }[];
    readonly holes?: readonly (readonly { readonly x: number; readonly y: number }[])[];
}

/** Even-odd: is `x, y` inside the ring? */
function inRing(x: number, y: number, ring: readonly { readonly x: number; readonly y: number }[]): boolean {
    let inside = false;
    for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
        const a = ring[i], b = ring[j];
        if ((a.y > y) !== (b.y > y) && x < (b.x - a.x) * (y - a.y) / (b.y - a.y) + a.x) inside = !inside;
    }
    return inside;
}

/**
 * Does a full-bright region cover world `x, y`? Taken at the texel's centre,
 * as the map is drawn: inside an outline and outside all of its holes.
 */
export function lightMapRegionCovers(x: number, y: number, regions: readonly LightMapRegion[]): boolean {
    const cx = Math.floor(x) + 0.5;
    const cy = Math.floor(y) + 0.5;
    return regions.some(region => inRing(cx, cy, region.outline) && !(region.holes ?? []).some(hole => inRing(cx, cy, hole)));
}
