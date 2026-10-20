import { BALANCE } from '../../../shared/config/balance.config';
import { SQUARE_V2_SCALE, SQUARE_V2_SIZE } from '../../../shared/config/square-painting.config';
import { clamp01 } from '../../../shared/lib/util/clamp';
import { isRecord } from '../../../shared/lib/util/is-record';
import { DISTRICT_DEPTHS } from '../district/district-plumbing';
import { ambientPropDepth } from './hub-ambient-props';

/**
 * The native-density square's animated decor, as data (owner 2026-10-20:
 * "animated light posts, lamps, animated flowers, and details like cloud
 * shadows").
 *
 * The paintings stay static layers. What moves is a runtime pass over them,
 * from a manifest the operator publishes beside the pair
 * (`SQUARE_V2_DECOR_MANIFEST`):
 *
 *   { "cell": 24,
 *     "sprites": [ { "id": "lamp-post", "sheet": "feature/hub-world/decor/lamp-post.png",
 *                    "frame": [w, h], "frames": n, "fps": f,
 *                    "layer": "below" | "above", "anchor": [ax, ay] } ],
 *     "placements": [ { "id": "lamp-post", "x": px, "y": py } ] }
 *
 * Placements are in square-v2 NATIVE pixels (1416×1056), which on the
 * repaint are world pixels, since it is drawn 1:1. Presence never sees them:
 * it stays in the shipped square's 944×704 space, and nothing here touches
 * it. A sheet is a horizontal strip of `frames` cells of `frame` size (doc
 * 42 §2: PNG, binary alpha, 32 colours at most).
 *
 * Two optional fields the operator may add to a sprite, both for lamps:
 * `"light": true | false` overrides the `lamp`/`lantern` id rule that
 * decides which sprites glow, and `"glow": [dx, dy, radius]` places the
 * glow relative to the placement point (native px; by default at the head
 * of the frame, as wide as it).
 *
 * Phaser-free, so a spec reads every rule here whole; the mounting is
 * `square-decor-layer.ts`.
 */

export type SquareDecorLayer = 'below' | 'above';

export interface SquareDecorGlow {
    /** From the placement point to the light's centre, native px. */
    readonly dx: number;
    readonly dy: number;
    readonly radius: number;
}

export interface SquareDecorSprite {
    readonly id: string;
    /** CDN path (or, for the test API's fixture only, a `data:` URL). */
    readonly sheet: string;
    readonly frameWidth: number;
    readonly frameHeight: number;
    readonly frames: number;
    readonly fps: number;
    readonly layer: SquareDecorLayer;
    /** Origin within the frame, 0..1 each way. */
    readonly anchorX: number;
    readonly anchorY: number;
    /** A lamp: where its light sits. Absent for anything that does not glow. */
    readonly glow?: SquareDecorGlow;
}

export interface SquareDecorPlacement {
    readonly id: string;
    /** Native square-v2 pixels. */
    readonly x: number;
    readonly y: number;
}

export interface SquareDecorManifest {
    readonly cell: number;
    readonly sprites: readonly SquareDecorSprite[];
    /** Only placements whose sprite survived parsing. */
    readonly placements: readonly SquareDecorPlacement[];
}

export interface SquareDecorParse {
    /** Null when the file is not a manifest at all. */
    readonly manifest: SquareDecorManifest | null;
    /** Every row dropped, and why: a hand-written file deserves to be told. */
    readonly problems: readonly string[];
}

const LAYERS: readonly SquareDecorLayer[] = ['below', 'above'];
/** The id rule for "this one glows", when the sprite does not say. */
const LAMP_ID = /lamp|lantern/i;
/** Where a lamp's head is in its frame by default: near the top. */
const DEFAULT_GLOW_HEAD = 0.15;

function positiveInt(value: unknown): value is number {
    return typeof value === 'number' && Number.isInteger(value) && value > 0;
}

function finite(value: unknown): value is number {
    return typeof value === 'number' && Number.isFinite(value);
}

function pair(value: unknown, test: (n: unknown) => n is number): [number, number] | null {
    return Array.isArray(value) && value.length === 2 && test(value[0]) && test(value[1])
        ? [value[0], value[1]]
        : null;
}

function unit(value: unknown): value is number {
    return finite(value) && value >= 0 && value <= 1;
}

function parseGlow(row: Record<string, unknown>, frame: [number, number], anchor: [number, number]): SquareDecorGlow | undefined {
    const id = row['id'] as string;
    const lamp = typeof row['light'] === 'boolean' ? row['light'] : LAMP_ID.test(id);
    if (!lamp) return undefined;
    const glow = row['glow'];
    if (Array.isArray(glow) && glow.length === 3 && glow.every(finite) && (glow[2] as number) > 0) {
        return { dx: glow[0] as number, dy: glow[1] as number, radius: glow[2] as number };
    }
    const [w, h] = frame;
    const [ax, ay] = anchor;
    return { dx: w * (0.5 - ax), dy: h * (DEFAULT_GLOW_HEAD - ay), radius: w };
}

function parseSprite(row: unknown, index: number, problems: string[]): SquareDecorSprite | null {
    const where = `sprites[${index}]`;
    if (!isRecord(row)) {
        problems.push(`${where}: not an object`);
        return null;
    }
    const { id, sheet, frames, fps, layer } = row;
    if (typeof id !== 'string' || !id) {
        problems.push(`${where}: no id`);
        return null;
    }
    if (typeof sheet !== 'string' || !sheet) {
        problems.push(`${where} (${id}): no sheet`);
        return null;
    }
    const frame = pair(row['frame'], positiveInt);
    if (!frame) {
        problems.push(`${where} (${id}): frame must be [w, h] in whole pixels`);
        return null;
    }
    if (!positiveInt(frames)) {
        problems.push(`${where} (${id}): frames must be a whole number of at least 1`);
        return null;
    }
    if (!finite(fps) || fps < 0) {
        problems.push(`${where} (${id}): fps must be 0 or more`);
        return null;
    }
    if (!LAYERS.includes(layer as SquareDecorLayer)) {
        problems.push(`${where} (${id}): layer must be "below" or "above"`);
        return null;
    }
    const anchor = row['anchor'] === undefined ? [0.5, 1] as [number, number] : pair(row['anchor'], unit);
    if (!anchor) {
        problems.push(`${where} (${id}): anchor must be [ax, ay], each 0..1`);
        return null;
    }
    const glow = parseGlow(row, frame, anchor);
    return {
        id, sheet, frames, fps,
        frameWidth: frame[0],
        frameHeight: frame[1],
        layer: layer as SquareDecorLayer,
        anchorX: anchor[0],
        anchorY: anchor[1],
        ...(glow ? { glow } : {}),
    };
}

/**
 * Read the operator's manifest. Tolerant by row: a sprite or placement that
 * is malformed, a placement naming no sprite, or one off the painting is
 * dropped with a problem saying so, and the rest still mount. Only a file
 * that is not a manifest at all (not an object, no `sprites` or
 * `placements` arrays) gives no manifest.
 */
export function parseSquareDecorManifest(raw: unknown): SquareDecorParse {
    const problems: string[] = [];
    if (!isRecord(raw) || !Array.isArray(raw['sprites']) || !Array.isArray(raw['placements'])) {
        return { manifest: null, problems: ['not a decor manifest: needs "sprites" and "placements" arrays'] };
    }
    const cell = finite(raw['cell']) && raw['cell'] > 0 ? raw['cell'] : 24;
    const sprites = new Map<string, SquareDecorSprite>();
    for (const [index, row] of raw['sprites'].entries()) {
        const sprite = parseSprite(row, index, problems);
        if (!sprite) continue;
        if (sprites.has(sprite.id)) {
            problems.push(`sprites[${index}] (${sprite.id}): duplicate id, the first one is kept`);
            continue;
        }
        sprites.set(sprite.id, sprite);
    }
    const placements: SquareDecorPlacement[] = [];
    for (const [index, row] of raw['placements'].entries()) {
        const where = `placements[${index}]`;
        if (!isRecord(row) || typeof row['id'] !== 'string' || !finite(row['x']) || !finite(row['y'])) {
            problems.push(`${where}: needs an id and a numeric x and y`);
            continue;
        }
        const { id, x, y } = row as { id: string; x: number; y: number };
        if (!sprites.has(id)) {
            problems.push(`${where}: no sprite "${id}"`);
            continue;
        }
        if (x < 0 || y < 0 || x > SQUARE_V2_SIZE.width || y > SQUARE_V2_SIZE.height) {
            problems.push(`${where} (${id}): (${x}, ${y}) is off the ${SQUARE_V2_SIZE.width}×${SQUARE_V2_SIZE.height} painting`);
            continue;
        }
        placements.push({ id, x, y });
    }
    return { manifest: { cell, sprites: [...sprites.values()], placements }, problems };
}

// ─── where things draw ───

/**
 * The decor's bands, against the district's (`DISTRICT_DEPTHS`).
 *
 * - `below` decor stands on the ground with everything else that stands, so
 *   it is y-sorted by its FEET in the actor band, exactly like the square's
 *   flower beds (`ambientPropDepth`): a walker in front of a lamp post draws
 *   over it, one behind it under it.
 * - `above` decor draws over the walkers and over the above painting it
 *   belongs to (a hanging lantern on an eave), and under the signposts.
 * - The cloud shadow is over the ground, the standing decor and the
 *   Pokémon, and under the above painting (the brief: "above the ground and
 *   below the above-layer").
 * - A lamp's glow is over the cloud shadow, so a passing cloud never dims a
 *   lit lamp, and over its own sprite.
 */
export const SQUARE_DECOR_DEPTHS = {
    above: DISTRICT_DEPTHS.above + 0.5,
    cloudShadow: DISTRICT_DEPTHS.above - 0.5,
    belowGlow: DISTRICT_DEPTHS.above - 0.25,
    aboveGlow: DISTRICT_DEPTHS.above + 0.75,
} as const;

/** How big a native pixel is on this square: 1 on the repaint. */
export function decorScale(layoutScale: number): number {
    return layoutScale / SQUARE_V2_SCALE;
}

/** A placement's world point on a square drawn at `layoutScale`. */
export function decorWorldPoint(placement: SquareDecorPlacement, layoutScale: number): { x: number; y: number } {
    const scale = decorScale(layoutScale);
    return { x: placement.x * scale, y: placement.y * scale };
}

/** The depth a placement draws at (see `SQUARE_DECOR_DEPTHS`). */
export function decorDepth(sprite: SquareDecorSprite, placement: SquareDecorPlacement, layoutScale: number): number {
    if (sprite.layer === 'above') return SQUARE_DECOR_DEPTHS.above;
    const scale = decorScale(layoutScale);
    const feetY = (placement.y + (1 - sprite.anchorY) * sprite.frameHeight) * scale;
    return ambientPropDepth(feetY);
}

/** The depth a lamp's glow draws at. */
export function decorGlowDepth(sprite: SquareDecorSprite): number {
    return sprite.layer === 'above' ? SQUARE_DECOR_DEPTHS.aboveGlow : SQUARE_DECOR_DEPTHS.belowGlow;
}

/**
 * The frame a placement's loop starts on, so two beds of the same flower do
 * not sway in lockstep. The golden-ratio walk spreads neighbours in the
 * table as far apart as a strip of `frames` allows, and is the same for
 * every player, like the ambient props' phase.
 */
export function decorPhaseFrame(index: number, frames: number): number {
    if (frames <= 1) return 0;
    const turn = (index * 0.6180339887498949) % 1;
    return Math.min(frames - 1, Math.floor(turn * frames));
}

// ─── lamps ───

/**
 * A lamp's flame: 1 ± `lampFlickerAmount`, as two sines at incommensurate
 * rates inside `lampFlickerHz`, phased by the lamp's own index so the lamps
 * down a road do not waver together. Bounded by construction (the weights
 * sum to one), so it can never push a glow past ±5%.
 */
export function lampFlicker(timeMs: number, seed: number): number {
    const { lampFlickerAmount: amount, lampFlickerHz: hz } = BALANCE.squareDecor;
    const t = timeMs / 1000;
    const slow = hz.low + (hz.high - hz.low) * 0.3;
    const fast = hz.high - (hz.high - hz.low) * 0.1;
    const phase = seed * 2.399963229728653;
    const wave = 0.6 * Math.sin(2 * Math.PI * slow * t + phase) + 0.4 * Math.sin(2 * Math.PI * fast * t + phase * 1.7);
    return 1 + amount * wave;
}

/**
 * A lamp's glow alpha: dark all day, up with the town's emissive light
 * (the windows' own curve, `LightingFrame.emissiveStrength`), and wavering
 * once it is lit. Under the reduced-motion opt-out the flame holds still.
 */
export function lampGlowAlpha(emissiveStrength: number, timeMs: number, seed: number, reducedMotion: boolean): number {
    const lit = clamp01(emissiveStrength) * BALANCE.squareDecor.lampGlowAlpha;
    if (lit === 0) return 0;
    return reducedMotion ? lit : lit * lampFlicker(timeMs, seed);
}

/** Where a lamp's light sits in the world, and how wide. */
export function decorGlowWorld(
    glow: SquareDecorGlow,
    placement: SquareDecorPlacement,
    layoutScale: number,
): { x: number; y: number; radius: number } {
    const scale = decorScale(layoutScale);
    return { x: (placement.x + glow.dx) * scale, y: (placement.y + glow.dy) * scale, radius: glow.radius * scale };
}

// ─── cloud shadows ───

/** The cloud shadow's drift, native px a second. */
export interface CloudDrift {
    readonly vx: number;
    readonly vy: number;
}

/**
 * A wind from two uniform draws in [0, 1): `angle` picks the direction,
 * `speed` a pace inside `cloudShadowSpeedPx`.
 */
export function cloudDriftFrom(angle: number, speed: number): CloudDrift {
    const { min, max } = BALANCE.squareDecor.cloudShadowSpeedPx;
    const pace = min + (max - min) * clamp01(speed);
    const theta = angle * 2 * Math.PI;
    return { vx: Math.cos(theta) * pace, vy: Math.sin(theta) * pace };
}

let sessionDrift: CloudDrift | undefined;

/**
 * This session's wind, drawn once and kept: every visit to the square in a
 * session sees the clouds go the same way. `Math.random`, deliberately not
 * the seeded gameplay stream (`rng.ts`), which a cosmetic draw must never
 * advance. Not shared with the party: a cloud is nobody else's business.
 */
export function sessionCloudDrift(): CloudDrift {
    sessionDrift ??= cloudDriftFrom(Math.random(), Math.random());
    return sessionDrift;
}

/**
 * The cloud shadow's alpha: `cloudShadowAlpha` in sunlight, fading with
 * the night as the sun shadows do.
 */
export function cloudShadowAlpha(nightStrength: number): number {
    return BALANCE.squareDecor.cloudShadowAlpha * (1 - clamp01(nightStrength));
}
