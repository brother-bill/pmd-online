import { BALANCE } from '../../../../shared/config/balance.config';
import type { LightingFrame, LightingRegistration, LightingTarget } from '../../../../shared/lib/lighting/lighting.types';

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
export interface ZoneAmbienceSpec {
    readonly version: 1;
    readonly slug: string;
    readonly painting: ZonePaintingDimensions;
    readonly water: readonly ZoneWaterRegion[];
    /** Absent: infer from zone tags. False: disable biome ambience. */
    readonly biome?: ZoneAmbienceBiome | false;
}

/** Runtime dependencies are deliberately separate from JSON; no injected services. */
export interface ZoneAmbienceDependencies {
    readonly isVisitValid: () => boolean;
    readonly reducedMotion: () => boolean;
    readonly lightingFrame: () => LightingFrame;
    readonly registerLighting?: (target: LightingTarget) => LightingRegistration;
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

/** Strict v1 parser. Unknown fields or ANY bad region reject the entire sidecar.
 * Pass actual image dimensions before mounting; mismatch preserves the original art.
 * Returns newly allocated data so later mutation of fetch/editor input cannot affect it.
 */
export function parseZoneAmbienceSpec(
    input: unknown, expectedSlug: string, image?: ZonePaintingDimensions,
): ZoneAmbienceSpec | null {
    const limits = BALANCE.zoneAmbience.limits;
    if (!record(input) || !keys(input, ['version', 'slug', 'painting', 'water', 'biome']) ||
        input['version'] !== 1 || input['slug'] !== expectedSlug ||
        !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(expectedSlug) || !record(input['painting'])) return null;
    const dimensions = input['painting'];
    if (!keys(dimensions, ['width', 'height']) || !positive(dimensions['width']) || !positive(dimensions['height']) ||
        !Number.isInteger(dimensions['width']) || !Number.isInteger(dimensions['height']) ||
        dimensions['width'] > limits.maxPaintingDimension || dimensions['height'] > limits.maxPaintingDimension ||
        dimensions['width'] * dimensions['height'] > limits.maxPaintingPixels) return null;
    const painting = { width: dimensions['width'], height: dimensions['height'] };
    if (image && (image.width !== painting.width || image.height !== painting.height)) return null;
    if (!Array.isArray(input['water']) || input['water'].length > limits.maxRegions) return null;
    const biomes: readonly string[] = ['forest', 'ice', 'desert', 'swamp', 'volcano', 'cave', 'plains', 'beach', 'sky', 'relic'];
    if ('biome' in input && input['biome'] !== false && (typeof input['biome'] !== 'string' || !biomes.includes(input['biome']))) return null;
    let totalVertices = 0;
    function polygon(value: unknown): ZoneAmbiencePoint[] | null {
        if (!Array.isArray(value) || value.length < 3 || value.length > limits.maxVerticesPerPolygon) return null;
        totalVertices += value.length;
        if (totalVertices > limits.maxTotalVertices) return null;
        const points: ZoneAmbiencePoint[] = [];
        for (const item of value) {
            const p = point(item);
            if (!p || p.x < 0 || p.y < 0 || p.x > painting.width || p.y > painting.height) return null;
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
    const water: ZoneWaterRegion[] = [];
    const ids = new Set<string>();
    for (const value of input['water']) {
        if (!record(value) || typeof value['id'] !== 'string' || !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(value['id']) ||
            ids.has(value['id']) || ('shoreFoam' in value && typeof value['shoreFoam'] !== 'boolean')) return null;
        const common = ['id', 'outline', 'holes', 'shoreFoam', 'kind'];
        const extra = value['kind'] === 'still' ? ['opacity'] : value['kind'] === 'flowing' ? ['direction', 'speed'] :
            value['kind'] === 'falling' ? ['height', 'footBand', 'spray'] : null;
        if (!extra || !keys(value, [...common, ...extra])) return null;
        const outline = polygon(value['outline']);
        if (!outline || ('holes' in value && (!Array.isArray(value['holes']) || value['holes'].length > limits.maxHolesPerRegion))) return null;
        const holes: ZoneAmbiencePolygon[] = [];
        for (const holeInput of (value['holes'] ?? []) as unknown[]) {
            const hole = polygon(holeInput);
            if (!hole || !hole.every(p => inside(p, outline, false)) || ringsTouch(hole, outline) ||
                holes.some(other => ringsTouch(hole, other) || inside(hole[0], other) || inside(other[0], hole))) return null;
            holes.push(hole);
        }
        ids.add(value['id']);
        const base: WaterRegionBase = { id: value['id'], outline,
            ...('holes' in value ? { holes } : {}),
            ...('shoreFoam' in value ? { shoreFoam: value['shoreFoam'] as boolean } : {}) };
        if (value['kind'] === 'still') {
            if ('opacity' in value && (typeof value['opacity'] !== 'number' || !Number.isFinite(value['opacity']) ||
                value['opacity'] < 0 || value['opacity'] > 1)) return null;
            water.push({ ...base, kind: 'still', ...('opacity' in value ? { opacity: value['opacity'] as number } : {}) });
        }
        else if (value['kind'] === 'flowing') {
            const direction = point(value['direction']);
            if (!direction || (direction.x === 0 && direction.y === 0) ||
                !positive(value['speed'])) return null;
            water.push({ ...base, kind: 'flowing', direction, speed: value['speed'] });
        } else {
            const footBand = polygon(value['footBand']);
            if (!positive(value['height']) || !footBand || ('spray' in value && typeof value['spray'] !== 'boolean') ||
                !footBand.every((p, i) => inside(p, outline) && edgeInside(p, footBand[(i + 1) % footBand.length], outline)) ||
                holes.some(hole => ringsTouch(footBand, hole) || inside(footBand[0], hole) || inside(hole[0], footBand))) return null;
            water.push({ ...base, kind: 'falling', height: value['height'], footBand,
                ...('spray' in value ? { spray: value['spray'] as boolean } : {}) });
        }
    }
    return { version: 1, slug: expectedSlug, painting, water,
        ...('biome' in input ? { biome: input['biome'] as ZoneAmbienceBiome | false } : {}) };
}
