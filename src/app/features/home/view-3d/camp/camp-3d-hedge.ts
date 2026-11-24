import { hashString, mulberry32 } from '@singularity/pmd-contracts';

import type { CampBiomeHedge } from '../../config/camp-biome.config';
import type { ShrubKind } from './camp-3d-foliage-geometry';

/**
 * The Garden's hedges in 3D (#4818), drawn for the 3D view first: the 2D
 * view is the last-resort fallback and need not match it (owner on the
 * Garden: "the bush placement is so odd ... the way they are straight lined
 * like this is so weird. its also cluttered").
 *
 * - `hedgePlants`: a hedge row (`cover.hedges`) as a natural hedge.
 *   Overlapping palette bushes of varied kind, width and height along the
 *   wall's line, unbroken from its first point to its last, their fronts
 *   never nearer the path than the row's front bush on the line, the bigger
 *   plants set back into the meadow. The rows ARE the path's 2D walls
 *   (`garden.json`'s obstacles), so a gap would be an invisible wall.
 * - `hedgeSpecimens`: the few shrubs standing alone in the meadow behind a row.
 *
 * Pure painting-px math from the authoring, no world: the wild flowers'
 * keep-out (`campFlowerKeepOut`) reads the same plants `CampFoliage` stands.
 * The rest of the cover's clumps are `camp-3d-clumps.ts`.
 */

/**
 * A palette bush's reach at scale 1, as the hedge and its keep-out measure it
 * (`bush()`'s widest leaf card off its axis is `BUSH_REACH`, 0.6, under it).
 */
export const HEDGE_BUSH_REACH = 0.61;

/** The palette bushes a hedge mixes: `bush:0`, `bush:1` and `bush:2`. */
const HEDGE_KINDS = 3;

/** A hedge plant's scale over its row's `scale`: from `min` to `min + spread`. */
const HEDGE_SIZE = { min: 0.85, spread: 0.75 } as const;
/** Its height over its width: from `min` to `min + spread`, so the top is never one line. */
const HEDGE_HEIGHT = { min: 0.75, spread: 0.6 } as const;
/** How far back past its fit a plant may stand, as a share of its reach: the front's own wander. */
const HEDGE_WANDER = 0.3;
/** The share of reach two neighbours overlap on the line at least: inside it the hedge is leaves, not air. */
const HEDGE_CORE = 0.8;
/** The step to the next plant, as a share of the two plants' cores on the line: from `min` to `min + spread`. */
const HEDGE_STEP = { min: 0.5, spread: 0.4 } as const;

/** One plant of a hedge: its foot (world), scale and height scale, palette bush and turn. */
export interface HedgePlant {
    readonly x: number;
    readonly z: number;
    readonly s: number;
    readonly sy: number;
    /** Which palette bush (`bush:<v>`), 0 to 2. */
    readonly v: number;
    readonly turn: number;
}

/** A specimen shrub in a meadow (`CampBiomeHedge.specimens`): its foot (world), kind, scale and turn. */
export interface HedgeSpecimen {
    readonly x: number;
    readonly z: number;
    readonly kind: ShrubKind;
    readonly s: number;
    readonly turn: number;
}

type Point = readonly [number, number];

/** Distance from `p` to the segment `a`–`b`. */
function segmentDistance(p: Point, a: Point, b: Point): number {
    const dx = b[0] - a[0];
    const dz = b[1] - a[1];
    const length2 = dx * dx + dz * dz;
    const t = length2 > 0 ? Math.min(1, Math.max(0, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dz) / length2)) : 0;
    return Math.hypot(p[0] - a[0] - dx * t, p[1] - a[1] - dz * t);
}

/** Distance from `p` to the nearest point of the polyline. */
function lineDistance(p: Point, pts: readonly Point[]): number {
    let best = Infinity;
    for (let i = 1; i < pts.length; i++) best = Math.min(best, segmentDistance(p, pts[i - 1], pts[i]));
    return best;
}

/** One row's natural hedge, world units. */
function hedgeRow(hedge: CampBiomeHedge, worldPerPx: number): HedgePlant[] {
    const pts = hedge.points.map(([x, y]) => [x * worldPerPx, y * worldPerPx] as const);
    if (pts.length < 2) return [];
    const rng = mulberry32(hashString(`camp-3d-hedge:${hedge.points.flat().join(',')}`));
    const lengths = pts.slice(1).map((p, i) => Math.hypot(p[0] - pts[i][0], p[1] - pts[i][1]));
    const total = lengths.reduce((sum, l) => sum + l, 0);
    // The meadow's side of each segment: its left (in painting px, y down) or its right.
    const side = hedge.meadow === 'left' ? 1 : -1;
    /** The point `at` along the line, and the meadow's normal there. */
    const along = (at: number): { p: Point; n: Point } => {
        let rest = Math.min(Math.max(at, 0), total);
        let i = 0;
        while (i < lengths.length - 1 && rest > lengths[i]) rest -= lengths[i++];
        const [ax, az] = pts[i];
        const [bx, bz] = pts[i + 1];
        const l = lengths[i] || 1;
        const dx = (bx - ax) / l;
        const dz = (bz - az) / l;
        return { p: [ax + dx * rest, az + dz * rest], n: [dz * side, -dx * side] };
    };
    const front = HEDGE_BUSH_REACH * hedge.scale;
    /** The next plant's own draws: kind, size, height, turn and how far its front wanders back. */
    const draw = () => {
        const v = Math.floor(rng() * HEDGE_KINDS);
        const s = hedge.scale * (HEDGE_SIZE.min + rng() * HEDGE_SIZE.spread);
        const sy = s * (HEDGE_HEIGHT.min + rng() * HEDGE_HEIGHT.spread);
        const turn = rng() * Math.PI * 2;
        const r = HEDGE_BUSH_REACH * s;
        // A plant wider than the front one stands back by the difference, and a little more.
        const back = Math.max(0, r - front) + rng() * HEDGE_WANDER * Math.min(r, front);
        // Its core's half-length on the line: the stretch it covers with leaves, not air.
        const core = Math.sqrt(Math.max((HEDGE_CORE * r) ** 2 - back * back, 0));
        return { v, s, sy, turn, back, core };
    };
    /** That plant stood at `at` along the line. */
    const stand = (plant: ReturnType<typeof draw>, at: number): HedgePlant => {
        const { p, n } = along(at);
        const x = p[0] + n[0] * plant.back;
        const z = p[1] + n[1] * plant.back;
        // Where the line turns toward the path, its other segments may lie nearer: shrink to fit them.
        const fit = (lineDistance([x, z], pts) + front) / HEDGE_BUSH_REACH;
        const s = Math.min(plant.s, fit);
        return { x, z, s, sy: plant.sy * (s / plant.s), v: plant.v, turn: plant.turn };
    };
    const out: HedgePlant[] = [];
    let at = 0;
    let current = draw();
    for (;;) {
        out.push(stand(current, at));
        if (at >= total) break;
        const next = draw();
        // Each step overlaps the two plants' cores, by a share of its own.
        const step = Math.max((current.core + next.core) * (HEDGE_STEP.min + rng() * HEDGE_STEP.spread), 0.02);
        at = Math.min(at + step, total);
        current = next;
    }
    return out;
}

/** Every hedge row's plants (`cover.hedges`), row by row, world units. */
export function hedgePlants(hedges: readonly CampBiomeHedge[], worldPerPx: number): HedgePlant[] {
    return hedges.flatMap(hedge => hedgeRow(hedge, worldPerPx));
}

/** Every row's specimen shrubs (`CampBiomeHedge.specimens`), world units, each turned by the golden angle. */
export function hedgeSpecimens(hedges: readonly CampBiomeHedge[], worldPerPx: number): HedgeSpecimen[] {
    return hedges.flatMap(hedge => hedge.specimens ?? []).map((specimen, i) => ({
        x: specimen.x * worldPerPx,
        z: specimen.y * worldPerPx,
        kind: specimen.kind,
        s: specimen.scale,
        turn: (i * 2.399963) % (Math.PI * 2),
    }));
}
