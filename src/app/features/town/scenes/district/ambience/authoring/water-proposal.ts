import { extractWaterMask } from '../../../../../../core/scenes/district-kit/district-water-mask';
import type { PixelBuffer, WaterMaskSpec } from '../../../../../../core/scenes/district-kit/district-water-mask';
import { parseZoneAmbienceSpec } from '../../../../../../shared/lib/zone-ambience/zone-ambience-contract';
import type { ZoneAmbiencePoint as Point, ZoneAmbienceSpec, ZoneWaterRegion } from '../../../../../../shared/lib/zone-ambience/zone-ambience-contract';

export interface WaterProposalOptions {
    mask: WaterMaskSpec;
    /** Maximum inward displacement in native pixels. Zero only removes collinear points. */
    simplifyPx?: number;
    /**
     * Two-sided fit in native pixels (Douglas-Peucker on every ring). A curved
     * shore keeps most of its vertices under `simplifyPx`, which only removes
     * water; this one may cut either way, so it is kept only when every pixel
     * the fitted region covers is still selected water in the UN-eroded mask.
     * Pair it with `mask.erode` at least as large, which leaves the margin the
     * fit cuts into. Absent or zero: off. A fit that leaves the water or
     * changes topology falls back to `simplifyPx`'s result.
     */
    fitPx?: number;
}
export interface WaterProposalResult {
    proposal: ZoneAmbienceSpec | null;
    selectedPixels: number;
    componentCount: number;
    issues: string[];
}

const key = (p: Point) => `${p.x},${p.y}`;
const cross = (a: Point, b: Point, c: Point) => (b.x - a.x) * (c.y - b.y) - (b.y - a.y) * (c.x - b.x);
/** Twice the signed area: positive for a traced outline, negative for a hole. */
export function ringArea(ring: readonly Point[]): number {
    return ring.reduce((sum, p, i) => {
        const q = ring[(i + 1) % ring.length];
        return sum + p.x * q.y - q.x * p.y;
    }, 0);
}
function inside(p: Point, ring: readonly Point[]): boolean {
    let hit = false;
    ring.forEach((a, i) => {
        const b = ring[(i + 1) % ring.length];
        if ((a.y > p.y) !== (b.y > p.y) && p.x < (b.x - a.x) * (p.y - a.y) / (b.y - a.y) + a.x) hit = !hit;
    });
    return hit;
}
function distance(p: Point, a: Point, b: Point): number {
    const dx = b.x - a.x, dy = b.y - a.y;
    const t = Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / (dx * dx + dy * dy)));
    return Math.hypot(p.x - a.x - t * dx, p.y - a.y - t * dy);
}
/** Retain provenance so repeated removals cannot accumulate unbounded displacement.
 * Positive turns remove water (outer rings shrink, clockwise holes expand).
 * The contract parser below rejects any resulting topology change/touching rings.
 */
function simplify(ring: Point[], tolerance: number): Point[] {
    const nodes = ring.map(p => ({ p, removed: [] as Point[] }));
    let changed = true;
    while (changed && nodes.length > 3) {
        changed = false;
        for (let i = 0; i < nodes.length && nodes.length > 3; i++) {
            const a = nodes[(i + nodes.length - 1) % nodes.length], b = nodes[i], c = nodes[(i + 1) % nodes.length];
            if (cross(a.p, b.p, c.p) < 0) continue;
            const removed = [...a.removed, b.p, ...b.removed];
            if (!removed.every(p => distance(p, a.p, c.p) <= tolerance)) continue;
            a.removed = removed;
            nodes.splice(i, 1);
            changed = true;
            i--;
        }
    }
    return nodes.map(node => node.p);
}

/**
 * The boundary rings of a pixel mask, at pixel corners: outlines wind
 * positive and holes negative (`ringArea`). Directed pixel edges keep the mask
 * on their right; at a diagonal junction the rightmost turn is taken, so
 * separate boundary loops stay separate. Collinear points are removed.
 * Shared by the water and lava proposals.
 */
export function traceMaskRings(width: number, height: number, on: (x: number, y: number) => boolean): Point[][] {
    interface Edge { a: Point; b: Point; dir: number; used: boolean }
    const edges: Edge[] = [], outgoing = new Map<string, Edge[]>();
    const add = (a: Point, b: Point, dir: number) => {
        const edge = { a, b, dir, used: false };
        edges.push(edge);
        const list = outgoing.get(key(a)) ?? [];
        list.push(edge); outgoing.set(key(a), list);
    };
    const wet = (x: number, y: number) => x >= 0 && y >= 0 && x < width && y < height && on(x, y);
    for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
        if (!wet(x, y)) continue;
        if (!wet(x, y - 1)) add({ x, y }, { x: x + 1, y }, 0);
        if (!wet(x + 1, y)) add({ x: x + 1, y }, { x: x + 1, y: y + 1 }, 1);
        if (!wet(x, y + 1)) add({ x: x + 1, y: y + 1 }, { x, y: y + 1 }, 2);
        if (!wet(x - 1, y)) add({ x, y: y + 1 }, { x, y }, 3);
    }
    const rings: Point[][] = [];
    for (const start of edges) {
        if (start.used) continue;
        const ring: Point[] = [];
        let edge: Edge | undefined = start;
        while (edge && !edge.used) {
            edge.used = true; ring.push(edge.a);
            if (key(edge.b) === key(start.a)) break;
            const dir: number = edge.dir;
            const priority = [1, 0, 3, 2];
            edge = outgoing.get(key(edge.b))?.filter(e => !e.used).sort((a, b) =>
                priority.indexOf((a.dir - dir + 4) % 4) - priority.indexOf((b.dir - dir + 4) % 4))[0];
        }
        rings.push(simplify(ring, 0));
    }
    return rings;
}

/** Douglas-Peucker on an open chain: `chain[0]` and its last point are kept. */
function fitChain(chain: Point[], tolerance: number): Point[] {
    if (chain.length < 3) return chain;
    let worst = 0, at = 0;
    for (let i = 1; i < chain.length - 1; i++) {
        const d = distance(chain[i], chain[0], chain[chain.length - 1]);
        if (d > worst) { worst = d; at = i; }
    }
    if (worst <= tolerance) return [chain[0], chain[chain.length - 1]];
    return [...fitChain(chain.slice(0, at + 1), tolerance).slice(0, -1), ...fitChain(chain.slice(at), tolerance)];
}
/** Douglas-Peucker on a closed ring, split at its first vertex and the vertex farthest from it. */
function fitRing(ring: Point[], tolerance: number): Point[] {
    let far = 0;
    ring.forEach((p, i) => { if (Math.hypot(p.x - ring[0].x, p.y - ring[0].y) > Math.hypot(ring[far].x - ring[0].x, ring[far].y - ring[0].y)) far = i; });
    if (far === 0) return ring;
    const first = fitChain(ring.slice(0, far + 1), tolerance), second = fitChain([...ring.slice(far), ring[0]], tolerance);
    const out = [...first.slice(0, -1), ...second.slice(0, -1)];
    return out.length >= 3 ? out : ring;
}
/** Every pixel center the region covers (outline minus holes) is selected water. */
function coversOnly(region: ZoneWaterRegion, selected: Uint8Array, width: number): boolean {
    const xs = region.outline.map(p => p.x), ys = region.outline.map(p => p.y);
    for (let y = Math.floor(Math.min(...ys)); y < Math.ceil(Math.max(...ys)); y++) {
        for (let x = Math.floor(Math.min(...xs)); x < Math.ceil(Math.max(...xs)); x++) {
            const c = { x: x + 0.5, y: y + 0.5 };
            if (!inside(c, region.outline) || region.holes?.some(h => inside(c, h))) continue;
            if (!selected[y * width + x]) return false;
        }
    }
    return true;
}

/** Pure proposal tool: uses the existing threshold/erosion/4-connectivity rules.
 * Invalid or oversized geometry is reported, never replaced with bounding boxes.
 */
export function proposeWater(slug: string, image: PixelBuffer, options: WaterProposalOptions): WaterProposalResult {
    const painting = { width: image.width, height: image.height };
    const empty = { version: 1 as const, slug, painting, water: [] };
    const invalid = (issue: string): WaterProposalResult => ({ proposal: null, selectedPixels: 0, componentCount: 0, issues: [issue] });
    if (!parseZoneAmbienceSpec(empty, slug, painting) || image.data.length !== image.width * image.height * 4) return invalid('Unreadable or invalid native pixels/dimensions.');
    const s = options.mask, tolerance = options.simplifyPx ?? 0, fit = options.fitPx ?? 0;
    if (!Number.isFinite(tolerance) || tolerance < 0 || !Number.isFinite(fit) || fit < 0 || !s.hue.every(Number.isFinite) || s.hue[0] < 0 || s.hue[1] > 360 || s.hue[0] > s.hue[1] ||
        ![s.minSaturation, s.minLightness, s.maxLightness].every(n => Number.isFinite(n) && n >= 0 && n <= 1) || s.minLightness > s.maxLightness ||
        !Number.isInteger(s.erode) || s.erode < 0 || s.erode > Math.max(image.width, image.height) || !Number.isInteger(s.minRegionPx) || s.minRegionPx < 1) return invalid('Invalid colour window, erosion, component size, simplification or fit.');
    const mask = extractWaterMask(image, s);
    // What a fit may cover: the colour window before erosion (and before the component floor).
    const selected = fit > 0 ? extractWaterMask(image, { ...s, erode: 0, minRegionPx: 1 }).data : null;
    const rings = traceMaskRings(image.width, image.height, (x, y) => mask.data[y * image.width + x] !== 0);
    const outlines = rings.filter(r => ringArea(r) > 0), holes = rings.filter(r => ringArea(r) < 0);
    const water: ZoneWaterRegion[] = [], issues: string[] = [];
    outlines.forEach((outline, i) => {
        const owned = holes.filter(h => inside(h[0], outline) && !outlines.some(other => other !== outline && inside(h[0], other) && Math.abs(ringArea(other)) < Math.abs(ringArea(outline))));
        const original: ZoneWaterRegion = { id: `water-${i + 1}`, kind: 'still', outline, ...(owned.length ? { holes: owned } : {}) };
        const simplified: ZoneWaterRegion = { ...original, outline: simplify(outline, tolerance), ...(owned.length ? { holes: owned.map(h => simplify(h, tolerance)) } : {}) };
        // Fall back to the exact boundary if simplification changes valid topology.
        const accept = (region: ZoneWaterRegion) => parseZoneAmbienceSpec({ ...empty, water: [...water, region] }, slug, painting);
        const fitted: ZoneWaterRegion | null = selected
            ? { ...original, outline: fitRing(outline, fit), ...(owned.length ? { holes: owned.map(h => fitRing(h, fit)) } : {}) }
            : null;
        if (fitted && selected && accept(fitted) && coversOnly(fitted, selected, image.width)) water.push(fitted);
        else if (accept(simplified)) water.push(simplified);
        else if (accept(original)) water.push(original);
        else issues.push(`${original.id}: topology or contract limits require manual tracing/trimming; omitted.`);
    });
    return { proposal: parseZoneAmbienceSpec({ ...empty, water }, slug, painting), selectedPixels: mask.px, componentCount: mask.regions.length, issues };
}
