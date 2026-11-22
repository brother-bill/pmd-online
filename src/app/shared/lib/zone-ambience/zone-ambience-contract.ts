import { BALANCE } from '../../config/balance.config';
import type { LightingFrame, LightingRegistration, LightingTarget } from '../lighting/lighting.types';

export interface ZoneAmbiencePoint { readonly x: number; readonly y: number }
/** Open ring: do not repeat the first vertex. Either winding is accepted. */
export type ZoneAmbiencePolygon = readonly ZoneAmbiencePoint[];
export interface ZonePaintingDimensions { readonly width: number; readonly height: number }
export type ZoneAmbienceBiome = 'forest' | 'ice' | 'desert' | 'swamp' | 'volcano' | 'cave' | 'plains' | 'beach' | 'sky' | 'relic';

interface WaterRegionBase {
    readonly id: string;
    readonly outline: ZoneAmbiencePolygon;
    readonly holes?: readonly ZoneAmbiencePolygon[];
    /** Opt-in foam, clipped INSIDE the effective water mask. */
    readonly shoreFoam?: boolean;
}
export type ZoneWaterRegion = WaterRegionBase & (
    | { readonly kind: 'still'; /** Multiplies the shared still-shimmer alpha in [0, 1]; absent keeps it byte-for-byte. */ readonly opacity?: number }
    | { readonly kind: 'flowing'; readonly direction: ZoneAmbiencePoint; readonly speed: number }
    | { readonly kind: 'falling'; readonly height: number; readonly footBand: ZoneAmbiencePolygon; readonly spray?: boolean }
);
interface LavaRegionBase {
    readonly id: string;
    readonly outline: ZoneAmbiencePolygon;
    readonly holes?: readonly ZoneAmbiencePolygon[];
    /** How brightly the lava lights itself and its surroundings at night, [0, 1]; absent is the renderer's default. */
    readonly glow?: number;
}
/** Molten rock, validated exactly like water (doc 61): same rings, holes, limits and foot-band rules. */
export type ZoneLavaRegion = LavaRegionBase & (
    | { readonly kind: 'pool'; /** Seconds per glow pulse, > 0; absent is the renderer's default. */ readonly pulse?: number }
    | { readonly kind: 'flowing'; readonly direction: ZoneAmbiencePoint; readonly speed: number }
    | { readonly kind: 'falling'; readonly height: number; readonly footBand: ZoneAmbiencePolygon }
);
/** `#rrggbb`, lowercase or uppercase; kept as authored so a sidecar round-trips unchanged. */
export type ZoneAmbienceColor = string;
export type ZoneLightFlicker = 'flame' | 'steady' | 'pulse';
export const ZONE_LIGHT_FLICKERS: readonly ZoneLightFlicker[] = ['flame', 'steady', 'pulse'];
/** A light painted into the art (a torch, a crystal, a lit window), in painting px. */
export interface ZoneAmbienceLight {
    readonly id: string;
    readonly x: number;
    readonly y: number;
    readonly radius: number;
    readonly color: ZoneAmbienceColor;
    /** (0, 1]. */
    readonly strength: number;
    readonly flicker: ZoneLightFlicker;
}
/** A lamp PROP the night stands on the painting: its objects-manifest sheet, its foot, and the light it gives. */
export interface ZoneAmbienceLamp {
    readonly id: string;
    /** An objects-manifest key, `Garden_Lantern_Post.None`. Format-checked only; the renderer resolves it. */
    readonly sheet: string;
    /** Where the lamp touches the ground, painting px. */
    readonly x: number;
    readonly y: number;
    /** From the foot to the light's center, painting px (up is negative y). */
    readonly lightOffset: ZoneAmbiencePoint;
    readonly radius: number;
    readonly color: ZoneAmbienceColor;
}
/**
 * The zone's night grade family. The grades themselves belong to the night
 * renderer; a sidecar without one gets `zoneMoodFor` (zone-mood.ts).
 */
export type ZoneMood =
    | 'temperate' | 'forest' | 'volcanic' | 'arid' | 'coastal'
    | 'underwater' | 'alpine' | 'underground' | 'eerie';
export const ZONE_MOODS: readonly ZoneMood[] = [
    'temperate', 'forest', 'volcanic', 'arid', 'coastal', 'underwater', 'alpine', 'underground', 'eerie',
];
export interface ZoneAmbienceSpec {
    /** Still 1: every field after `biome` is optional, so every older sidecar parses unchanged (doc 61). */
    readonly version: 1;
    readonly slug: string;
    readonly painting: ZonePaintingDimensions;
    readonly water: readonly ZoneWaterRegion[];
    /** Absent: infer from zone tags. False: disable biome ambience. */
    readonly biome?: ZoneAmbienceBiome | false;
    /** Counts toward the region and vertex limits with `water`, and shares its id space. */
    readonly lava?: readonly ZoneLavaRegion[];
    /** Shares one id space with `lamps`. */
    readonly lights?: readonly ZoneAmbienceLight[];
    readonly lamps?: readonly ZoneAmbienceLamp[];
    /** Absent: `zoneMoodFor` infers one. */
    readonly mood?: ZoneMood;
}

/**
 * The video setting's two steps as the ambience reads them: the same strings
 * as `GraphicsQuality`, declared here because importing that module's type
 * closes an import cycle (graphics settings → model registry → terrain
 * registry → district descriptor → district ambience → this contract).
 */
export type ZoneAmbienceQuality = 'full' | 'light';

/** Runtime dependencies are deliberately separate from JSON; no injected services. */
export interface ZoneAmbienceDependencies {
    readonly isVisitValid: () => boolean;
    readonly reducedMotion: () => boolean;
    readonly lightingFrame: () => LightingFrame;
    readonly registerLighting?: (target: LightingTarget) => LightingRegistration;
    /**
     * The video setting's two steps: `light` on Low and the software row,
     * `full` otherwise (`ambienceQualityOfPreset`). Absent means `full`, so a
     * caller with no video setting (the boss arena) is unchanged. Read it
     * through `zoneAmbienceQuality`, live, never once at mount.
     */
    readonly quality?: () => ZoneAmbienceQuality;
}

/** The dependencies' quality, `full` when the caller supplies none. */
export function zoneAmbienceQuality(dependencies: Pick<ZoneAmbienceDependencies, 'quality'>): ZoneAmbienceQuality {
    return dependencies.quality?.() ?? 'full';
}
export interface ZoneAmbienceDiagnostics {
    readonly state: 'loading' | 'ready' | 'suspended' | 'destroyed' | 'failed';
    readonly regionCount: number;
    readonly particleCount: number;
    readonly textureCount: number;
    readonly retainedBytes: number;
    readonly issues: readonly string[];
}
export interface ZoneAmbienceRenderer {
    /** Resolves false on failure, stale visit or destruction; must never reject. */
    readonly ready: Promise<boolean>;
    update(deltaMs: number): void;
    suspend(): void;
    resume(): void;
    /** Idempotent; releases lighting registrations, textures, particles and listeners. */
    destroy(): void;
    /** Fresh snapshot, including a copied issues array; never expose internal mutable state. */
    diagnostics(): ZoneAmbienceDiagnostics;
}

const PRECEDENCE = { still: 0, flowing: 1, falling: 2 } as const;
/** Draw low precedence first. Equal kinds retain authored order (later wins). */
export function orderZoneWaterRegions(regions: readonly ZoneWaterRegion[]): ZoneWaterRegion[] {
    return [...regions].sort((a, b) => PRECEDENCE[a.kind] - PRECEDENCE[b.kind]);
}

function record(value: unknown): value is Record<string, unknown> {
    return typeof value === 'object' && value !== null && !Array.isArray(value);
}
function keys(value: Record<string, unknown>, allowed: readonly string[]): boolean {
    return Object.keys(value).every(key => allowed.includes(key));
}
function positive(value: unknown): value is number {
    return typeof value === 'number' && Number.isFinite(value) && value > 0;
}
function point(value: unknown): ZoneAmbiencePoint | null {
    if (!record(value) || !keys(value, ['x', 'y']) || typeof value['x'] !== 'number' ||
        typeof value['y'] !== 'number' || !Number.isFinite(value['x']) || !Number.isFinite(value['y'])) return null;
    return { x: value['x'], y: value['y'] };
}
function cross(a: ZoneAmbiencePoint, b: ZoneAmbiencePoint, c: ZoneAmbiencePoint): number {
    return (b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x);
}
function onSegment(p: ZoneAmbiencePoint, a: ZoneAmbiencePoint, b: ZoneAmbiencePoint): boolean {
    return cross(a, b, p) === 0 && p.x >= Math.min(a.x, b.x) && p.x <= Math.max(a.x, b.x) &&
        p.y >= Math.min(a.y, b.y) && p.y <= Math.max(a.y, b.y);
}
function intersects(a: ZoneAmbiencePoint, b: ZoneAmbiencePoint, c: ZoneAmbiencePoint, d: ZoneAmbiencePoint): boolean {
    return (cross(a, b, c) * cross(a, b, d) < 0 && cross(c, d, a) * cross(c, d, b) < 0) ||
        onSegment(c, a, b) || onSegment(d, a, b) || onSegment(a, c, d) || onSegment(b, c, d);
}
function inside(p: ZoneAmbiencePoint, ring: ZoneAmbiencePolygon, boundary = true): boolean {
    let result = false;
    for (let i = 0; i < ring.length; i++) {
        const a = ring[i], b = ring[(i + 1) % ring.length];
        if (onSegment(p, a, b)) return boundary;
        if ((a.y > p.y) !== (b.y > p.y) && p.x < (b.x - a.x) * (p.y - a.y) / (b.y - a.y) + a.x) result = !result;
    }
    return result;
}
function ringsTouch(a: ZoneAmbiencePolygon, b: ZoneAmbiencePolygon): boolean {
    return a.some((p, i) => b.some((q, j) => intersects(p, a[(i + 1) % a.length], q, b[(j + 1) % b.length])));
}

/** Splits an edge at boundary crossings, including vertices and collinear edges. */
function edgeInside(a: ZoneAmbiencePoint, b: ZoneAmbiencePoint, ring: ZoneAmbiencePolygon): boolean {
    const dx = b.x - a.x, dy = b.y - a.y;
    const times = [0, 1];
    for (let i = 0; i < ring.length; i++) {
        const c = ring[i], d = ring[(i + 1) % ring.length];
        if (onSegment(c, a, b)) times.push(dx !== 0 ? (c.x - a.x) / dx : (c.y - a.y) / dy);
        const ex = d.x - c.x, ey = d.y - c.y, denominator = dx * ey - dy * ex;
        if (denominator === 0) continue;
        const t = ((c.x - a.x) * ey - (c.y - a.y) * ex) / denominator;
        const u = ((c.x - a.x) * dy - (c.y - a.y) * dx) / denominator;
        if (t > 0 && t < 1 && u >= 0 && u <= 1) times.push(t);
    }
    times.sort((x, y) => x - y);
    return times.slice(1).every((t, i) => {
        const middle = (t + times[i]) / 2;
        return inside({ x: a.x + dx * middle, y: a.y + dy * middle }, ring);
    });
}

const SLUG = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const COLOR = /^#[0-9a-fA-F]{6}$/;
/** An objects-manifest key: `Name_Parts` and an optional `.Suffix`, never a path. */
const SHEET_KEY = /^[A-Za-z0-9]+(?:_[A-Za-z0-9]+)*(?:\.[A-Za-z0-9]+(?:_[A-Za-z0-9]+)*)?$/;
const ROOT_FIELDS = ['version', 'slug', 'painting', 'water', 'biome', 'lava', 'lights', 'lamps', 'mood'];

/** Strict v1 parser. Unknown fields or ANY bad region, light or lamp reject the entire sidecar.
 * Pass actual image dimensions before mounting; mismatch preserves the original art.
 * Returns newly allocated data so later mutation of fetch/editor input cannot affect it.
 * Optional fields absent from the input stay absent, so a shipped sidecar round-trips equal.
 */
export function parseZoneAmbienceSpec(
    input: unknown, expectedSlug: string, image?: ZonePaintingDimensions,
): ZoneAmbienceSpec | null {
    const limits = BALANCE.zoneAmbience.limits;
    if (!record(input) || !keys(input, ROOT_FIELDS) ||
        input['version'] !== 1 || input['slug'] !== expectedSlug ||
        !SLUG.test(expectedSlug) || !record(input['painting'])) return null;
    const dimensions = input['painting'];
    if (!keys(dimensions, ['width', 'height']) || !positive(dimensions['width']) || !positive(dimensions['height']) ||
        !Number.isInteger(dimensions['width']) || !Number.isInteger(dimensions['height']) ||
        dimensions['width'] > limits.maxPaintingDimension || dimensions['height'] > limits.maxPaintingDimension ||
        dimensions['width'] * dimensions['height'] > limits.maxPaintingPixels) return null;
    const painting = { width: dimensions['width'], height: dimensions['height'] };
    if (image && (image.width !== painting.width || image.height !== painting.height)) return null;
    if (!Array.isArray(input['water'])) return null;
    if ('lava' in input && !Array.isArray(input['lava'])) return null;
    const lavaInput = (input['lava'] ?? []) as unknown[];
    if (input['water'].length + lavaInput.length > limits.maxRegions) return null;
    const biomes: readonly string[] = ['forest', 'ice', 'desert', 'swamp', 'volcano', 'cave', 'plains', 'beach', 'sky', 'relic'];
    if ('biome' in input && input['biome'] !== false && (typeof input['biome'] !== 'string' || !biomes.includes(input['biome']))) return null;
    if ('mood' in input && (typeof input['mood'] !== 'string' || !(ZONE_MOODS as readonly string[]).includes(input['mood']))) return null;
    let totalVertices = 0;
    function inPainting(p: ZoneAmbiencePoint): boolean {
        return p.x >= 0 && p.y >= 0 && p.x <= painting.width && p.y <= painting.height;
    }
    function polygon(value: unknown): ZoneAmbiencePoint[] | null {
        if (!Array.isArray(value) || value.length < 3 || value.length > limits.maxVerticesPerPolygon) return null;
        totalVertices += value.length;
        if (totalVertices > limits.maxTotalVertices) return null;
        const points: ZoneAmbiencePoint[] = [];
        for (const item of value) {
            const p = point(item);
            if (!p || !inPainting(p)) return null;
            points.push(p);
        }
        let area = 0;
        for (let i = 0; i < points.length; i++) {
            const a = points[i], b = points[(i + 1) % points.length];
            if (a.x === b.x && a.y === b.y) return null;
            // Adjacent edges may share their endpoint, but must not double back.
            const c = points[(i + 2) % points.length];
            if (onSegment(c, a, b) || onSegment(a, b, c)) return null;
            area += a.x * b.y - b.x * a.y;
            for (let j = i + 2; j < points.length; j++) {
                if (i === 0 && j === points.length - 1) continue;
                if (intersects(a, b, points[j], points[(j + 1) % points.length])) return null;
            }
        }
        return area !== 0 && Number.isFinite(area) ? points : null;
    }
    function unit(value: unknown): value is number {
        return typeof value === 'number' && Number.isFinite(value) && value >= 0 && value <= 1;
    }
    function footBandFor(value: unknown, outline: ZoneAmbiencePolygon, holes: readonly ZoneAmbiencePolygon[]): ZoneAmbiencePoint[] | null {
        const footBand = polygon(value);
        if (!footBand || !footBand.every((p, i) => inside(p, outline) && edgeInside(p, footBand[(i + 1) % footBand.length], outline)) ||
            holes.some(hole => ringsTouch(footBand, hole) || inside(footBand[0], hole) || inside(hole[0], footBand))) return null;
        return footBand;
    }
    /** Water and lava share ids, the region count and the vertex budget. */
    const regionIds = new Set<string>();
    /**
     * The fields every region shares: id, kind, outline and holes. `extras`
     * names the fields its kind adds; anything else rejects.
     */
    function regionShape(value: unknown, extras: (kind: unknown) => readonly string[] | null, own: readonly string[]):
        { value: Record<string, unknown>; outline: ZoneAmbiencePolygon; holes: ZoneAmbiencePolygon[] } | null {
        if (!record(value) || typeof value['id'] !== 'string' || !SLUG.test(value['id']) || regionIds.has(value['id'])) return null;
        const extra = extras(value['kind']);
        if (!extra || !keys(value, ['id', 'outline', 'holes', 'kind', ...own, ...extra])) return null;
        const outline = polygon(value['outline']);
        if (!outline || ('holes' in value && (!Array.isArray(value['holes']) || value['holes'].length > limits.maxHolesPerRegion))) return null;
        const holes: ZoneAmbiencePolygon[] = [];
        for (const holeInput of (value['holes'] ?? []) as unknown[]) {
            const hole = polygon(holeInput);
            if (!hole || !hole.every(p => inside(p, outline, false)) || ringsTouch(hole, outline) ||
                holes.some(other => ringsTouch(hole, other) || inside(hole[0], other) || inside(other[0], hole))) return null;
            holes.push(hole);
        }
        regionIds.add(value['id']);
        return { value, outline, holes };
    }
    function flow(value: Record<string, unknown>): { direction: ZoneAmbiencePoint; speed: number } | null {
        const direction = point(value['direction']);
        if (!direction || (direction.x === 0 && direction.y === 0) || !positive(value['speed'])) return null;
        return { direction, speed: value['speed'] };
    }

    const water: ZoneWaterRegion[] = [];
    for (const item of input['water']) {
        if (record(item) && 'shoreFoam' in item && typeof item['shoreFoam'] !== 'boolean') return null;
        const shape = regionShape(item, kind => kind === 'still' ? ['opacity'] : kind === 'flowing' ? ['direction', 'speed'] :
            kind === 'falling' ? ['height', 'footBand', 'spray'] : null, ['shoreFoam']);
        if (!shape) return null;
        const { value, outline, holes } = shape;
        const base: WaterRegionBase = { id: value['id'] as string, outline,
            ...('holes' in value ? { holes } : {}),
            ...('shoreFoam' in value ? { shoreFoam: value['shoreFoam'] as boolean } : {}) };
        if (value['kind'] === 'still') {
            if ('opacity' in value && !unit(value['opacity'])) return null;
            water.push({ ...base, kind: 'still', ...('opacity' in value ? { opacity: value['opacity'] as number } : {}) });
        } else if (value['kind'] === 'flowing') {
            const motion = flow(value);
            if (!motion) return null;
            water.push({ ...base, kind: 'flowing', ...motion });
        } else {
            const footBand = footBandFor(value['footBand'], outline, holes);
            if (!positive(value['height']) || !footBand || ('spray' in value && typeof value['spray'] !== 'boolean')) return null;
            water.push({ ...base, kind: 'falling', height: value['height'], footBand,
                ...('spray' in value ? { spray: value['spray'] as boolean } : {}) });
        }
    }

    const lava: ZoneLavaRegion[] = [];
    for (const item of lavaInput) {
        const shape = regionShape(item, kind => kind === 'pool' ? ['pulse'] : kind === 'flowing' ? ['direction', 'speed'] :
            kind === 'falling' ? ['height', 'footBand'] : null, ['glow']);
        if (!shape) return null;
        const { value, outline, holes } = shape;
        if ('glow' in value && !unit(value['glow'])) return null;
        const base: LavaRegionBase = { id: value['id'] as string, outline,
            ...('holes' in value ? { holes } : {}),
            ...('glow' in value ? { glow: value['glow'] as number } : {}) };
        if (value['kind'] === 'pool') {
            if ('pulse' in value && !positive(value['pulse'])) return null;
            lava.push({ ...base, kind: 'pool', ...('pulse' in value ? { pulse: value['pulse'] as number } : {}) });
        } else if (value['kind'] === 'flowing') {
            const motion = flow(value);
            if (!motion) return null;
            lava.push({ ...base, kind: 'flowing', ...motion });
        } else {
            const footBand = footBandFor(value['footBand'], outline, holes);
            if (!positive(value['height']) || !footBand) return null;
            lava.push({ ...base, kind: 'falling', height: value['height'], footBand });
        }
    }

    /** Lights and lamps share one id space: each is a source on the night's light map. */
    const lightIds = new Set<string>();
    function lightCommon(value: unknown, fields: readonly string[]): Record<string, unknown> | null {
        if (!record(value) || !keys(value, fields) || typeof value['id'] !== 'string' || !SLUG.test(value['id']) ||
            lightIds.has(value['id'])) return null;
        const foot = point({ x: value['x'], y: value['y'] });
        if (!foot || !inPainting(foot) || !positive(value['radius']) || value['radius'] > limits.maxPaintingDimension ||
            typeof value['color'] !== 'string' || !COLOR.test(value['color'])) return null;
        lightIds.add(value['id']);
        return value;
    }
    if ('lights' in input && (!Array.isArray(input['lights']) || input['lights'].length > limits.maxLights)) return null;
    const lights: ZoneAmbienceLight[] = [];
    for (const item of (input['lights'] ?? []) as unknown[]) {
        const value = lightCommon(item, ['id', 'x', 'y', 'radius', 'color', 'strength', 'flicker']);
        if (!value || !positive(value['strength']) || value['strength'] > 1 ||
            !(ZONE_LIGHT_FLICKERS as readonly unknown[]).includes(value['flicker'])) return null;
        lights.push({ id: value['id'] as string, x: value['x'] as number, y: value['y'] as number,
            radius: value['radius'] as number, color: value['color'] as string, strength: value['strength'],
            flicker: value['flicker'] as ZoneLightFlicker });
    }
    if ('lamps' in input && (!Array.isArray(input['lamps']) || input['lamps'].length > limits.maxLamps)) return null;
    const lamps: ZoneAmbienceLamp[] = [];
    for (const item of (input['lamps'] ?? []) as unknown[]) {
        const value = lightCommon(item, ['id', 'sheet', 'x', 'y', 'lightOffset', 'radius', 'color']);
        const offset = value && point(value['lightOffset']);
        if (!value || !offset || typeof value['sheet'] !== 'string' || !SHEET_KEY.test(value['sheet']) ||
            !inPainting({ x: (value['x'] as number) + offset.x, y: (value['y'] as number) + offset.y })) return null;
        lamps.push({ id: value['id'] as string, sheet: value['sheet'], x: value['x'] as number, y: value['y'] as number,
            lightOffset: offset, radius: value['radius'] as number, color: value['color'] as string });
    }

    return { version: 1, slug: expectedSlug, painting, water,
        ...('biome' in input ? { biome: input['biome'] as ZoneAmbienceBiome | false } : {}),
        ...('lava' in input ? { lava } : {}),
        ...('lights' in input ? { lights } : {}),
        ...('lamps' in input ? { lamps } : {}),
        ...('mood' in input ? { mood: input['mood'] as ZoneMood } : {}) };
}
