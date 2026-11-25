import { hashString, mulberry32 } from '@singularity/pmd-contracts';

import type { CampBiomeClumps } from '../../config/camp-biome.config';
import { SHRUB_REACH, type ClumpAnchor, type ClumpLayout, type ClumpsLaid } from './camp-3d-foliage-geometry';
import { hedgeSpecimens } from './camp-3d-hedge';
import type { CampWorld } from './camp-world';

export type { ClumpAnchor } from './camp-3d-foliage-geometry';

/**
 * The 3D camps' bushes and shrubs as natural clumps (#4818), laid out for
 * the 3D view first: the 2D view is the last-resort fallback and need not
 * match it. A seed point at a tree's foot, a rock, the bank's inner edge or
 * the camp's rim, then two to six plants of mixed kind and size round it,
 * with open ground between clumps. No constant spacing, no rows, nothing of
 * the painting's tile grid.
 *
 * Part of the crowns' lazy chunk (`CAMP_CROWNS.clumps`, `layoutClumps`),
 * beside the builds it lays out. Nothing here builds a mesh: `CampFoliage` stands the plants
 * in its own draws. The Garden's hedges are `camp-3d-hedge.ts`.
 */

type Point = readonly [number, number];

/** A clump's plant: its foot, which of the clump's kinds (`ClumpKind`), scale, height scale and turn. */
export interface ClumpPlant {
    readonly x: number;
    readonly z: number;
    readonly kind: number;
    readonly s: number;
    readonly sy: number;
    readonly turn: number;
    /** Its clump, in the order the clumps are kept (nearest the camp first). */
    readonly clump: number;
}

/** A kind a clump may grow: its reach at scale 1, and whether it is one of the shrubs (else a palette bush). */
export interface ClumpKind {
    readonly reach: number;
    readonly shrub: boolean;
}

/** What `campClumps` reads: the camp, its kinds, its anchors and the rule for ground a plant may cover. */
export interface ClumpSite {
    readonly world: Pick<CampWorld, 'camp' | 'campDistance' | 'onBank'>;
    readonly kinds: readonly ClumpKind[];
    readonly trees: readonly ClumpAnchor[];
    readonly rocks: readonly ClumpAnchor[];
    /** May a plant of reach `r` stand with its foot at (x, z)? Its whole footprint on wild ground, out of every keep-out and the lens. */
    readonly fits: (x: number, z: number, r: number) => boolean;
    /** Is (x, z) in water (a pool, the pond or a river's bed)? The `shore` anchor seeks its edge; absent, no shore seeds. */
    readonly wet?: (x: number, z: number) => boolean;
}

/**
 * The camp's clumps as `CampFoliage` stands them: `campClumps` from the
 * camp's own stream, the palette bushes first among its kinds and then the
 * shrubs, each plant's whole footprint (its foot and four points at its
 * reach) on `open` ground and out of the row's view lane (`row.viewClear`).
 * Split for the draws: the palette bushes, and per shrub kind the meadows'
 * specimens (`hedgeSpecimens`) and then that kind's clump plants.
 */
export function layoutClumps(layout: ClumpLayout): ClumpsLaid {
    const { world, row, bushReaches, shrubKinds } = layout;
    const plants = campClumps(mulberry32(hashString(`camp-3d-clumps:${layout.seed}`)), {
        world,
        kinds: [...bushReaches.map(reach => ({ reach, shrub: false })), ...shrubKinds.map(kind => ({ reach: SHRUB_REACH[kind], shrub: true }))],
        trees: layout.trees.filter(tree => world.campDistance(tree.x, tree.z) <= row.within),
        rocks: layout.rocks,
        // Never in a river: its bed is cut below the bank before any water stands in it.
        fits: (x, z, r) => [[0, 0], [r, 0], [-r, 0], [0, r], [0, -r]].every(([dx, dz]) => {
            const px = x + dx;
            const pz = z + dz;
            return layout.open(px, pz) && world.riverCutAt(px, pz) === 0 && !layout.inLane(px, pz, row.viewClear);
        }),
        wet: (x, z) => world.pondField(x, z) < 1 || world.riverCutAt(x, z) > 0,
    }, row, layout.count);
    const specimens = hedgeSpecimens(layout.hedges, world.field.worldPerPx);
    return {
        bushes: plants.filter(p => p.kind < bushReaches.length).map(p => ({ x: p.x, z: p.z, v: p.kind, s: p.s, sy: p.sy, turn: p.turn })),
        shrubs: shrubKinds.map((kind, k) => [
            ...specimens.filter(p => p.kind === kind).map(p => ({ ...p, sy: p.s })),
            ...plants.filter(p => p.kind === bushReaches.length + k),
        ]),
    };
}

/** A clump's lead plant's size, 0 to 1 (times its kind's scale range), and the others'. */
const LEAD_SIZE = { min: 0.7, spread: 0.3 } as const;
const REST_SIZE = { min: 0.15, spread: 0.55 } as const;
/** A bush's scale from size 0 to 1 (the old scatter's 0.9 to 1.8, a little smaller), and a shrub's (its 0.8 to 1.3). */
const BUSH_SCALE = { min: 0.8, spread: 0.9 } as const;
const SHRUB_SCALE = { min: 0.75, spread: 0.55 } as const;
/** Two plants of a clump overlap, but no nearer than this share of their reaches added. */
const CLUMP_OVERLAP = 0.55;
/** A seed's tries per clump wanted, and each plant's. */
const SEED_TRIES = 40;
const PLANT_TRIES = 4;
/** How far past a tree's or rock's reach a seed lies: from `min` to `min + spread`. */
const ANCHOR_OFF = { min: 0.25, spread: 0.9 } as const;
/** The bank's inner edge: a seed on the bank with walked ground within this. */
const BANK_EDGE = 1.4;
/** The camp's rim: a seed this far off the camp's edge, from `min` to `min + spread`. */
const RIM_OFF = { min: 0.3, spread: 2.6 } as const;
/** The water's edge: walked out from a wet point in steps of `step`, at most `max`, then this far onto the dry, `min` to `min + spread`. */
const SHORE_WALK = { step: 0.2, max: 8 } as const;
const SHORE_OFF = { min: 0.3, spread: 1.4 } as const;
/** Looks for a wet point per shore seed, and directions walked out of it. */
const SHORE_LOOKS = 24;
const SHORE_TURNS = 8;

/**
 * The camp's clumps, from `rng` (a stream of the camp's own): `count` seeds
 * at most, each a tree's foot, a rock, the bank's inner edge or the camp's
 * rim (or the water's edge, `anchors.shore`) by the row's `anchors`'
 * weights, within `within` of the camp's edge
 * and `gap` from every other seed; round each, `plants.min` to `plants.max`
 * plants, the first (the lead, the biggest) on the seed and the rest within
 * `radius`, each a palette bush or, `shrubShare` of the time, a shrub, at
 * the row's `size` and `height` (absent, 1). A
 * plant whose footprint will not fit is tried again a few times, then left
 * out; a clump left with fewer than `plants.min` is dropped whole. The
 * clumps come out nearest the camp first, so a setting that draws a share
 * of each kind keeps the clumps nearest the camp.
 */
export function campClumps(rng: () => number, site: ClumpSite, row: CampBiomeClumps, count: number): ClumpPlant[] {
    const { world, kinds } = site;
    const bushes = kinds.filter(kind => !kind.shrub).length;
    const shrubs = kinds.length - bushes;
    const { camp } = world;
    const w = camp.x1 - camp.x0;
    const h = camp.z1 - camp.z0;
    const weights = row.anchors;
    const shoreWeight = site.wet ? weights.shore ?? 0 : 0;
    const total = weights.trees + weights.rocks + weights.bank + shoreWeight + weights.rim;
    const size = row.size ?? 1;
    const height = row.height ?? 1;
    const offAnchor = (anchors: readonly ClumpAnchor[]): Point | null => {
        if (anchors.length === 0) return null;
        const anchor = anchors[Math.floor(rng() * anchors.length)];
        const a = rng() * Math.PI * 2;
        const d = anchor.r + ANCHOR_OFF.min + rng() * ANCHOR_OFF.spread;
        return [anchor.x + Math.cos(a) * d, anchor.z + Math.sin(a) * d];
    };
    const bankEdge = (): Point | null => {
        const x = camp.x0 + rng() * w;
        const z = camp.z0 + rng() * h;
        if (!world.onBank(x, z)) return null;
        const walked = (dx: number, dz: number) => world.campDistance(x + dx, z + dz) === 0 && !world.onBank(x + dx, z + dz);
        return [[BANK_EDGE, 0], [-BANK_EDGE, 0], [0, BANK_EDGE], [0, -BANK_EDGE]].some(([dx, dz]) => walked(dx, dz)) ? [x, z] : null;
    };
    const shore = (): Point | null => {
        // A wet point round the camp (a few looks for one: a river is a thin strip), then out in a
        // few random directions to the first dry ground and a little past it, the first that fits.
        const wet = site.wet!;
        for (let look = 0; look < SHORE_LOOKS; look++) {
            const x = camp.x0 - row.within + rng() * (w + 2 * row.within);
            const z = camp.z0 - row.within + rng() * (h + 2 * row.within);
            if (!wet(x, z)) continue;
            for (let turn = 0; turn < SHORE_TURNS; turn++) {
                const a = rng() * Math.PI * 2;
                const off = SHORE_OFF.min + rng() * SHORE_OFF.spread;
                for (let d = SHORE_WALK.step; d <= SHORE_WALK.max; d += SHORE_WALK.step) {
                    const sx = x + Math.cos(a) * d;
                    const sz = z + Math.sin(a) * d;
                    if (wet(sx, sz)) continue;
                    const at: Point = [sx + Math.cos(a) * off, sz + Math.sin(a) * off];
                    if (site.fits(at[0], at[1], 0)) return at;
                    break;
                }
            }
            return null;
        }
        return null;
    };
    const rim = (): Point => {
        // A point round the camp's rectangle, then out off its nearest side.
        let t = rng() * 2 * (w + h);
        const off = RIM_OFF.min + rng() * RIM_OFF.spread;
        if (t < w) return [camp.x0 + t, camp.z0 - off];
        t -= w;
        if (t < h) return [camp.x1 + off, camp.z0 + t];
        t -= h;
        if (t < w) return [camp.x1 - t, camp.z1 + off];
        t -= w;
        return [camp.x0 - off, camp.z1 - t];
    };

    const seeds: { x: number; z: number; edge: number }[] = [];
    for (let i = 0; i < count * SEED_TRIES && seeds.length < count; i++) {
        let pick = rng() * total;
        const at = (pick -= weights.trees) < 0 ? offAnchor(site.trees)
            : (pick -= weights.rocks) < 0 ? offAnchor(site.rocks)
                : (pick -= weights.bank) < 0 ? bankEdge()
                    : (pick -= shoreWeight) < 0 ? shore()
                        : rim();
        if (!at) continue;
        const [x, z] = at;
        const edge = world.campDistance(x, z);
        if (edge > row.within || !site.fits(x, z, 0)) continue;
        if (seeds.some(seed => Math.hypot(seed.x - x, seed.z - z) < row.gap)) continue;
        seeds.push({ x, z, edge });
    }
    // Nearest the camp first; a seed's own order breaks a tie, so the sort never depends on the engine.
    const order = seeds.map((seed, i) => ({ seed, i })).sort((a, b) => a.seed.edge - b.seed.edge || a.i - b.i);

    const out: ClumpPlant[] = [];
    let kept = 0;
    for (const { seed } of order) {
        const wanted = row.plants.min + Math.floor(rng() * (row.plants.max - row.plants.min + 1));
        const clump: { x: number; z: number; kind: number; s: number; sy: number; turn: number; r: number }[] = [];
        for (let j = 0; j < wanted; j++) {
            for (let attempt = 0; attempt < PLANT_TRIES; attempt++) {
                const shrub = shrubs > 0 && rng() < row.shrubShare;
                const kind = shrub ? bushes + Math.floor(rng() * shrubs) : Math.floor(rng() * bushes);
                const lead = clump.length === 0;
                const grown = lead ? LEAD_SIZE.min + rng() * LEAD_SIZE.spread : REST_SIZE.min + rng() * REST_SIZE.spread;
                const range = shrub ? SHRUB_SCALE : BUSH_SCALE;
                const s = (range.min + grown * range.spread) * size;
                const sy = s * (0.8 + rng() * 0.4) * height;
                const turn = rng() * Math.PI * 2;
                const a = rng() * Math.PI * 2;
                const d = lead ? 0 : row.radius * (0.35 + 0.65 * Math.sqrt(rng()));
                const x = seed.x + Math.cos(a) * d;
                const z = seed.z + Math.sin(a) * d;
                const r = kinds[kind].reach * s;
                if (!site.fits(x, z, r)) continue;
                if (clump.some(p => Math.hypot(p.x - x, p.z - z) < (p.r + r) * CLUMP_OVERLAP)) continue;
                clump.push({ x, z, kind, s, sy, turn, r });
                break;
            }
        }
        if (clump.length < row.plants.min) continue;
        out.push(...clump.map(({ x, z, kind, s, sy, turn }) => ({ x, z, kind, s, sy, turn, clump: kept })));
        kept++;
    }
    return out;
}
