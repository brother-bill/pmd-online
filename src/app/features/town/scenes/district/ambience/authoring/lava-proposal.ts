import type { PixelBuffer } from '../../../../../../core/scenes/district-kit/district-water-mask';
import { BALANCE } from '../../../../../../shared/config/balance.config';
import { parseZoneAmbienceSpec } from '../../../../../../shared/lib/zone-ambience/zone-ambience-contract';
import type { ZoneAmbiencePoint as Point, ZoneAmbienceSpec, ZoneLavaRegion } from '../../../../../../shared/lib/zone-ambience/zone-ambience-contract';
import { ringArea, traceMaskRings } from './water-proposal';

/** One exact painted color, `[r, g, b]`, opaque pixels only. */
export type LavaRgb = readonly [r: number, g: number, b: number];
/** A box in painting px. A trace only reads the palette pixels inside its clip. */
export interface LavaClip { readonly x: number; readonly y: number; readonly w: number; readonly h: number }
interface LavaTraceBase {
    /** The region id. A clip with several separate pieces names the rest `<id>-2`, `<id>-3`, largest first. */
    readonly id: string;
    readonly clip: LavaClip;
    /** This trace's own palette; the proposal's when absent. */
    readonly palette?: readonly LavaRgb[];
    /** Copied to the region as authored (doc 61): absent keeps the renderer's default. */
    readonly glow?: number;
    /** Most vertices any one ring of this trace may keep; the contract's per-polygon cap when absent. */
    readonly maxVertices?: number;
    /**
     * Colors that, with the palette, close a rim: whatever they enclose inside
     * the clip is lava too, though they are not. For lava ringed in a color of
     * its own whose heart shares colors with the ground around it (a molten
     * top over the stump it sits on: rim and bark enclose the heart).
     */
    readonly enclosedBy?: readonly LavaRgb[];
    /** The smallest simplification tolerance tried, painting px (default 0): a coarser start spends fewer of the sidecar's vertices. */
    readonly minTolerancePx?: number;
}
/** What one clip becomes: the kind and its fields, as the contract's `ZoneLavaRegion` has them. */
export type LavaTrace = LavaTraceBase & (
    | { readonly kind: 'pool'; readonly pulse?: number }
    | { readonly kind: 'flowing'; readonly direction: Point; readonly speed: number }
    /** `footY`: the painting row where the column meets its splash. The foot band is the outline below it. */
    | { readonly kind: 'falling'; readonly footY: number }
);
export interface LavaProposalOptions {
    readonly palette: readonly LavaRgb[];
    readonly traces: readonly LavaTrace[];
    /** Pieces smaller than this (sparks, an antialiased speck) are not lava regions. Default 1. */
    readonly minRegionPx?: number;
    /** Rock specks smaller than this inside the lava are filled as lava rather than cut as holes. Default 1. */
    readonly minHolePx?: number;
}
export interface LavaTraceReport {
    readonly id: string;
    /** Pixels the region was traced from: its palette pixels plus filled specks and pinches. */
    readonly selectedPx: number;
    /** Of those, the ones filled in (not in the palette). */
    readonly filledPx: number;
    /** The smallest Douglas-Peucker tolerance that met the vertex cap and the contract. */
    readonly tolerancePx: number;
    readonly vertices: number;
}
export interface LavaProposalResult {
    readonly proposal: ZoneAmbienceSpec | null;
    readonly selectedPixels: number;
    readonly componentCount: number;
    readonly reports: readonly LavaTraceReport[];
    readonly issues: readonly string[];
}

/** Tried smallest first, per region, until its rings fit the vertex cap and the contract accepts them. */
export const LAVA_TOLERANCES_PX: readonly number[] = [0, 0.5, 1, 1.5, 2, 2.5, 3, 4, 5, 6, 8, 10, 12];
const NEIGHBORS = [[1, 0], [-1, 0], [0, 1], [0, -1]] as const;

/** 4-connected components of `on` in a w × h grid, as lists of indices, in scan order of their first pixel. */
function components(on: Uint8Array, w: number, h: number): number[][] {
    const seen = new Uint8Array(on.length), result: number[][] = [];
    for (let start = 0; start < on.length; start++) {
        if (!on[start] || seen[start]) continue;
        seen[start] = 1;
        const list = [start];
        for (let n = 0; n < list.length; n++) {
            const x = list[n] % w, y = Math.floor(list[n] / w);
            for (const [dx, dy] of NEIGHBORS) {
                const nx = x + dx, ny = y + dy, next = ny * w + nx;
                if (nx < 0 || ny < 0 || nx >= w || ny >= h || seen[next] || !on[next]) continue;
                seen[next] = 1; list.push(next);
            }
        }
        result.push(list);
    }
    return result;
}

/**
 * Fill the piece until its boundary is clean rings: rock specks under
 * `minHolePx`, every hole past the contract's per-region cap (smallest first),
 * and every diagonal pinch (two lava pixels meeting only at a corner, which
 * would make a ring touch itself).
 */
function settle(mask: Uint8Array, w: number, h: number, minHolePx: number, issues: string[], id: string): void {
    let overflow = 0;
    for (let pass = 0; pass < 64; pass++) {
        let changed = false;
        const complement = new Uint8Array(mask.length);
        for (let i = 0; i < mask.length; i++) complement[i] = mask[i] ? 0 : 1;
        const holes = components(complement, w, h).filter(list => list.every(p => {
            const x = p % w, y = Math.floor(p / w);
            return x > 0 && y > 0 && x < w - 1 && y < h - 1;
        }));
        const kept = holes.filter(list => list.length >= minHolePx).sort((a, b) => b.length - a.length || a[0] - b[0]);
        const fill = [...holes.filter(list => list.length < minHolePx), ...kept.slice(BALANCE.zoneAmbience.limits.maxHolesPerRegion)];
        for (const list of fill) {
            if (list.length >= minHolePx) overflow += list.length;
            for (const p of list) mask[p] = 1;
            changed = true;
        }
        for (let y = 0; y + 1 < h; y++) for (let x = 0; x + 1 < w; x++) {
            const a = mask[y * w + x], b = mask[y * w + x + 1], c = mask[(y + 1) * w + x], d = mask[(y + 1) * w + x + 1];
            if (a && d && !b && !c) { mask[y * w + x + 1] = 1; changed = true; }
            else if (b && c && !a && !d) { mask[y * w + x] = 1; changed = true; }
        }
        if (!changed) break;
    }
    if (overflow) issues.push(`${id}: more holes than a region may carry; ${overflow} rock px filled as lava.`);
}

/** Everything outside `walls` that cannot reach the grid's border in 4-connected steps, set on. */
function fillEnclosed(on: Uint8Array, walls: Uint8Array, w: number, h: number): void {
    const complement = new Uint8Array(on.length);
    for (let i = 0; i < on.length; i++) complement[i] = on[i] || walls[i] ? 0 : 1;
    for (const list of components(complement, w, h)) {
        if (list.some(p => { const x = p % w, y = Math.floor(p / w); return x === 0 || y === 0 || x === w - 1 || y === h - 1; })) continue;
        for (const p of list) on[p] = 1;
    }
}

function segmentDistance(p: Point, a: Point, b: Point): number {
    const dx = b.x - a.x, dy = b.y - a.y, length = dx * dx + dy * dy;
    const t = length ? Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / length)) : 0;
    return Math.hypot(p.x - a.x - t * dx, p.y - a.y - t * dy);
}
/** Douglas-Peucker over a closed ring, anchored at its first point and the point farthest from it. */
function simplifyRing(ring: readonly Point[], tolerance: number): Point[] {
    if (ring.length <= 3) return [...ring];
    let far = 0, farthest = -1;
    ring.forEach((p, i) => {
        const d = Math.hypot(p.x - ring[0].x, p.y - ring[0].y);
        if (d > farthest) { farthest = d; far = i; }
    });
    const keep = new Uint8Array(ring.length);
    keep[0] = 1; keep[far] = 1;
    const walk = (from: number, to: number) => {
        // Indices from `from` to `to` going forward around the ring.
        const span = (to - from + ring.length) % ring.length;
        if (span < 2) return;
        let best = -1, worst = -1;
        for (let k = 1; k < span; k++) {
            const i = (from + k) % ring.length;
            const d = segmentDistance(ring[i], ring[from], ring[to]);
            if (d > worst) { worst = d; best = i; }
        }
        if (worst > tolerance) { keep[best] = 1; walk(from, best); walk(best, to); }
    };
    walk(0, far); walk(far, 0);
    return ring.filter((_, i) => keep[i]);
}

/** Drop repeated points and points on a straight run, so the contract never reads a ring doubling back. */
function tidy(ring: readonly Point[]): Point[] {
    let points = ring.filter((p, i) => { const q = ring[(i + 1) % ring.length]; return p.x !== q.x || p.y !== q.y; });
    let changed = true;
    while (changed && points.length > 3) {
        changed = false;
        for (let i = 0; i < points.length; i++) {
            const a = points[(i + points.length - 1) % points.length], b = points[i], c = points[(i + 1) % points.length];
            if ((b.x - a.x) * (c.y - b.y) - (b.y - a.y) * (c.x - b.x) === 0) { points = points.filter((_, j) => j !== i); changed = true; break; }
        }
    }
    return points;
}

/** The part of `ring` at or below painting row `y` (Sutherland-Hodgman against one half-plane). */
function below(ring: readonly Point[], y: number): Point[] {
    const out: Point[] = [];
    ring.forEach((current, i) => {
        const previous = ring[(i + ring.length - 1) % ring.length];
        const inCurrent = current.y >= y, inPrevious = previous.y >= y;
        const crossing = () => ({ x: previous.x + (y - previous.y) * (current.x - previous.x) / (current.y - previous.y), y });
        if (inCurrent) { if (!inPrevious) out.push(crossing()); out.push(current); }
        else if (inPrevious) out.push(crossing());
    });
    return tidy(out);
}

function region(trace: LavaTrace, id: string, outline: Point[], holes: Point[][]): ZoneLavaRegion | null {
    const base = { id, outline, ...(holes.length ? { holes } : {}), ...(trace.glow !== undefined ? { glow: trace.glow } : {}) };
    if (trace.kind === 'pool') return { ...base, kind: 'pool', ...(trace.pulse !== undefined ? { pulse: trace.pulse } : {}) };
    if (trace.kind === 'flowing') return { ...base, kind: 'flowing', direction: trace.direction, speed: trace.speed };
    const footBand = below(outline, trace.footY);
    const top = Math.min(...outline.map(p => p.y));
    if (footBand.length < 3 || trace.footY <= top) return null;
    return { ...base, kind: 'falling', height: trace.footY - top, footBand };
}

/**
 * Palette-based lava polygons for a zone sidecar (doc 61), as `proposeWater`
 * is for water: pure, deterministic, and never a bounding box in place of a
 * shape it cannot trace. Each trace reads the exact palette colors inside its
 * clip; every 4-connected piece of at least `minRegionPx` becomes one region,
 * its rock islands cut as holes. Rings are simplified at the smallest
 * tolerance in `LAVA_TOLERANCES_PX` that fits the vertex cap and the
 * contract. A trace or piece that cannot is reported in `issues` and omitted.
 */
export function proposeLava(slug: string, image: PixelBuffer, options: LavaProposalOptions): LavaProposalResult {
    const painting = { width: image.width, height: image.height };
    const empty = { version: 1 as const, slug, painting, water: [], lava: [] as ZoneLavaRegion[] };
    const invalid = (issue: string): LavaProposalResult => ({ proposal: null, selectedPixels: 0, componentCount: 0, reports: [], issues: [issue] });
    if (!parseZoneAmbienceSpec(empty, slug, painting) || image.data.length !== image.width * image.height * 4) return invalid('Unreadable or invalid native pixels/dimensions.');
    const minRegionPx = options.minRegionPx ?? 1, minHolePx = options.minHolePx ?? 1;
    const color = (c: LavaRgb) => c.length === 3 && c.every(n => Number.isInteger(n) && n >= 0 && n <= 255);
    if (!options.palette.every(color) || !Number.isInteger(minRegionPx) || minRegionPx < 1 || !Number.isInteger(minHolePx) || minHolePx < 1) {
        return invalid('Invalid palette, region size or hole size.');
    }
    const lava: ZoneLavaRegion[] = [], reports: LavaTraceReport[] = [], issues: string[] = [];
    let selectedPixels = 0, componentCount = 0;
    for (const trace of options.traces) {
        const { x: cx, y: cy, w, h } = trace.clip;
        const palette = trace.palette ?? options.palette;
        if (![cx, cy, w, h].every(Number.isInteger) || w < 1 || h < 1 || cx < 0 || cy < 0 || cx + w > image.width || cy + h > image.height ||
            !palette.every(color) || !(trace.enclosedBy ?? []).every(color) || (trace.maxVertices !== undefined && (!Number.isInteger(trace.maxVertices) || trace.maxVertices < 3))) {
            issues.push(`${trace.id}: invalid clip, palette or vertex cap; omitted.`); continue;
        }
        const read = (set: readonly LavaRgb[]) => {
            const colors = new Set(set.map(([r, g, b]) => (r << 16) | (g << 8) | b)), grid = new Uint8Array(w * h);
            for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
                const p = ((cy + y) * image.width + cx + x) * 4;
                if (image.data[p + 3] === 255 && colors.has((image.data[p] << 16) | (image.data[p + 1] << 8) | image.data[p + 2])) grid[y * w + x] = 1;
            }
            return grid;
        };
        const on = read(palette), painted = on.slice();
        if (trace.enclosedBy?.length) fillEnclosed(on, read(trace.enclosedBy), w, h);
        const pieces = components(on, w, h).filter(list => list.length >= minRegionPx)
            .sort((a, b) => b.length - a.length || a[0] - b[0]);
        componentCount += pieces.length;
        if (!pieces.length) { issues.push(`${trace.id}: no palette pixels in its clip; omitted.`); continue; }
        const cap = Math.min(trace.maxVertices ?? Infinity, BALANCE.zoneAmbience.limits.maxVerticesPerPolygon);
        pieces.forEach((piece, index) => {
            const id = index === 0 ? trace.id : `${trace.id}-${index + 1}`;
            const mask = new Uint8Array(w * h);
            for (const p of piece) mask[p] = 1;
            settle(mask, w, h, minHolePx, issues, id);
            let selectedPx = 0, filled = 0;
            for (let p = 0; p < mask.length; p++) if (mask[p]) { selectedPx++; if (!painted[p]) filled++; }
            selectedPixels += selectedPx;
            const rings = traceMaskRings(w, h, (x, y) => mask[y * w + x] !== 0)
                .map(ring => ring.map(p => ({ x: p.x + cx, y: p.y + cy })));
            const outlines = rings.filter(ring => ringArea(ring) > 0), holes = rings.filter(ring => ringArea(ring) < 0);
            if (outlines.length !== 1) { issues.push(`${id}: traced ${outlines.length} outlines; omitted.`); return; }
            for (const tolerance of LAVA_TOLERANCES_PX.filter(t => t >= (trace.minTolerancePx ?? 0))) {
                const outline = tidy(simplifyRing(outlines[0], tolerance));
                const cut = holes.map(hole => tidy(simplifyRing(hole, tolerance)));
                if ([outline, ...cut].some(ring => ring.length < 3 || ring.length > cap)) continue;
                const candidate = region(trace, id, outline, cut);
                if (!candidate || !parseZoneAmbienceSpec({ ...empty, lava: [...lava, candidate] }, slug, painting)) continue;
                lava.push(candidate);
                reports.push({ id, selectedPx, filledPx: filled, tolerancePx: tolerance,
                    vertices: outline.length + cut.reduce((sum, ring) => sum + ring.length, 0) });
                return;
            }
            issues.push(`${id}: no tolerance fits the vertex cap and the contract; omitted.`);
        });
    }
    return { proposal: parseZoneAmbienceSpec({ ...empty, lava }, slug, painting), selectedPixels, componentCount, reports, issues };
}
