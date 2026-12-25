import * as THREE from 'three';

import type { PlotExitFact, PlotFacts } from '../../services/camp-3d-walk.service';
import { campBiome, type CampBiome } from '../../config/camp-biome.config';
import { CAMP_3D } from '../../config/camp-3d.config';
import { CELL_PX } from '../../../../shared/lib/home-draw/furniture-draw';
import type { CampHeightfield } from './camp-heightfield';
import { fbm, fbmBound, lerp, smoothstep, valueNoise } from './camp-noise';

/**
 * The world round the camp (ticket #3338): one height and one ground colour
 * for every world point, the camp vertical slice's terrain fitted to the
 * game's camp.
 *
 * - **Inside the camp** the height IS the authored heightfield's
 *   (`CampHeightfield`, B3D-3), which the walker, the yard and the actors
 *   already stand on: the 3D view never moves the ground under the 2D game.
 *   Float coordinates throughout; nothing here is a tile or a collider.
 * - **Outside it** the ground eases out of the camp's edge over
 *   `world.edgeBand` into fbm hills that climb to a valley rim, with a
 *   winding path cut toward the camera and a pond bowl off the west edge,
 *   so the ground never ends at a visible edge.
 *
 * World units: x east, y up, z south (toward the camera), painting px
 * (0, 0) at world (0, 0) — the heightfield's `toWorld`. Noise is read about
 * the camp's centre, so a camp of any size gets the slice's hills.
 */

export interface WorldRect {
    readonly x0: number;
    readonly z0: number;
    readonly x1: number;
    readonly z1: number;
}

export interface CampPond {
    readonly x: number;
    readonly z: number;
    readonly rx: number;
    readonly rz: number;
}

/**
 * A body of water the camp draws (`camp-3d-water.ts`): the west pond, or a
 * pool inside the camp. `rect` is the box its surface covers, in world
 * units; the surface shows only where the ground lies below `waterY`.
 */
export interface CampWaterBody {
    readonly id: string;
    readonly rect: { readonly x: number; readonly z: number; readonly w: number; readonly h: number };
    readonly waterY: number;
    /** A pool on the camp's own (authored) ground, rather than the world's pond. */
    readonly inCamp: boolean;
    /** Where falls land in it, world units. */
    readonly feet?: readonly { readonly x: number; readonly z: number }[];
}

/**
 * Inside a pool's rectangle, the shore band in world units: `pondField` is 1
 * at the waterline, under 1 below it and past 1.25 this far above it (sand,
 * then grass, the pond's own bands).
 */
export const POOL_SHORE_BAND = 0.15;

/**
 * What the ground is at a point (`CampWorld.groundPaint`), for the ground
 * shader's detail: each surface takes its own grain, and the dirt's edge is
 * made crisp. Grass is whatever is left.
 */
export interface CampSurface {
    /** The bare-dirt weight (`dirtWeight`), 0..1, under every later layer: the edge the shader sharpens. */
    dirt: number;
    /** Rock's share of the final colour: steep ground, a drop's face, laid stone. */
    rock: number;
    /** The west pond's sandy ring's share. */
    sand: number;
    /** The mud's share, under the water. */
    mud: number;
}

/** The world rows of a camp's biome (`camp-biome.config.ts`): the Forest's are `CAMP_3D.world`. */
export type CampWorldConfig = CampBiome['world'];

/** `pondField` everywhere on a camp with no pond: far outside any shore. */
const NO_POND = 99;

/**
 * A trail's bare edge (`dirtWeight`): 1 to 0 from `inner` inside its half
 * width to `outer` past it, the distance wobbled by fbm at `noiseScale` a
 * world unit, times `noise`.
 */
const TRAIL_EDGE = { inner: 0.15, outer: 0.2, noiseScale: 0.8, noise: 0.3 } as const;

export interface CampWorld {
    readonly field: CampHeightfield;
    /** The heightfield's extent in world units. */
    readonly camp: WorldRect;
    readonly centre: { readonly x: number; readonly z: number };
    /** The yard's square in world units, or null with no yard. */
    readonly yard: WorldRect | null;
    readonly pond: CampPond;
    /** Does this camp's world have its pond? With none, `pondField` is far outside it everywhere. */
    readonly hasPond: boolean;
    /** The pond's surface height. */
    readonly waterY: number;
    /** Every body of water drawn: the west pond when the biome has one, then the camp's pools. */
    readonly waters: readonly CampWaterBody[];
    /** The ground's height at a world point. Equal to the heightfield's inside the camp; continuous across its edge. */
    heightAt(x: number, z: number): number;
    /** How far a world point is outside the camp: 0 on or inside it. */
    campDistance(x: number, z: number): number;
    /** How far a world point is from the path's centre line. */
    pathDistance(x: number, z: number): number;
    /** The pond's normalised radius at a point: under 1 is in the pond, or in a pool (its depth, `POOL_SHORE_BAND`). */
    pondField(x: number, z: number): number;
    /** How much of the ground at a point is bare dirt (the yard and the path), 0..1. */
    dirtWeight(x: number, z: number): number;
    /**
     * How far a world point is, at the least, from any ground with bare
     * dirt on it: `dirtWeight` is exactly 0 at every point closer to this
     * one than a positive clearance. It is the yard's, the path's and each
     * trail's distance less its band and the most its edge noise can pull
     * the dirt out (`fbmBound`); a distance moves no faster than the point,
     * so dirt nearer than that would put the dirt's own clearance below 0.
     * More than a unit clear of the path it reads the coarse line, less the
     * most the fine one strays from it: a looser bound there, never more. A scatter
     * reads it on a grid to skip the dirt's test where the grid proves
     * there is none (`CampBladeGround`).
     */
    dirtClearance(x: number, z: number): number;
    /** A camp point on the tree bank under the 2D map's edge trees: the forest may grow there. */
    onBank(x: number, z: number): boolean;
    /** How far the ground has fallen at a point past the biome's drop lip (world units), 0 above it or with no drop. */
    fallAt(x: number, z: number): number;
    /** The camp's floor height with a drop (the cloud sea lies its `below` under it), or null with no drop. */
    readonly lipY: number | null;
    /** How deep the biome's river cuts the ground at a point (world units), 0 off it or with none. */
    riverCutAt(x: number, z: number): number;
    /**
     * The ground the walker's feet stand on: the heightfield in the camp
     * (`camp3dActors`), uncut by a river, so a bridge's deck lies on it;
     * `heightAt` past the camp.
     */
    walkHeightAt(x: number, z: number): number;
    /** The ground's colour at a point, given its slope (1 − normal.y). Linear, into `out`. */
    groundColour(x: number, z: number, slope: number, out: THREE.Color): THREE.Color;
    /**
     * The ground's colour at a point split for the ground's shader
     * (`camp-3d-ground.ts`): `bare` with none of the dirt, `dirt` with all
     * of it, and what lies there by share. `groundColour` is exactly
     * `bare.lerp(dirt, surface.dirt)`, every later layer being a mix or a
     * scale, so the shader can move the dirt's edge and nothing else.
     */
    groundPaint(x: number, z: number, slope: number, bare: THREE.Color, dirt: THREE.Color, surface: CampSurface): void;
    /** The grass's colour at a point (the tufts take it too). Linear, into `out`. */
    grassColour(x: number, z: number, out: THREE.Color): THREE.Color;
}

const tmp = new THREE.Color();

/** The ground colours as linear `THREE.Color`s, made once. */
function palette(config: CampWorldConfig) {
    const c = config.colours;
    const col = (hex: number) => new THREE.Color(hex);
    return {
        grassA: col(c.grassA), grassB: col(c.grassB), grassDry: col(c.grassDry),
        dirtA: col(c.dirtA), dirtB: col(c.dirtB), rock: col(c.rock), mud: col(c.mud), sand: col(c.sand),
    };
}

/** The distance from a point to a polyline. */
function polylineDistance(points: readonly (readonly [number, number])[], x: number, z: number): number {
    let best = Infinity;
    for (let i = 0; i < points.length - 1; i++) {
        const [ax, az] = points[i];
        const [bx, bz] = points[i + 1];
        const dx = bx - ax;
        const dz = bz - az;
        const t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz || 1)));
        const ex = ax + dx * t - x;
        const ez = az + dz * t - z;
        best = Math.min(best, ex * ex + ez * ez);
    }
    return Math.sqrt(best);
}

function rectDistance(rect: WorldRect, x: number, z: number): number {
    const dx = Math.max(rect.x0 - x, 0, x - rect.x1);
    const dz = Math.max(rect.z0 - z, 0, z - rect.z1);
    return Math.hypot(dx, dz);
}

/**
 * The signed distance from a point to `rect` with each corner rounded by
 * `radius` (capped at half the shorter side): negative inside, 0 on the
 * rounded outline, and along a straight side exactly the square's own
 * distance. A square corner lies (√2 − 1) × radius outside the outline.
 */
export function roundedRectDistance(rect: WorldRect, radius: number, x: number, z: number): number {
    const hx = (rect.x1 - rect.x0) / 2;
    const hz = (rect.z1 - rect.z0) / 2;
    const r = Math.max(0, Math.min(radius, hx, hz));
    const qx = Math.abs(x - (rect.x0 + hx)) - (hx - r);
    const qz = Math.abs(z - (rect.z0 + hz)) - (hz - r);
    return Math.hypot(Math.max(qx, 0), Math.max(qz, 0)) + Math.min(Math.max(qx, qz), 0) - r;
}

/** The yard's square in world units, from the plot's facts. */
function yardRect(facts: Pick<PlotFacts, 'yard' | 'yardOrigin'>, worldPerPx: number): WorldRect | null {
    if (!facts.yard) return null;
    const { x, y } = facts.yardOrigin;
    return {
        x0: x * worldPerPx,
        z0: y * worldPerPx,
        x1: (x + facts.yard.w * CELL_PX) * worldPerPx,
        z1: (y + facts.yard.h * CELL_PX) * worldPerPx,
    };
}

/**
 * The bare trail down a way off the camp (owner playtest 2026-11-13), as a
 * trail row in painting px: from the far end of the road patch, through the
 * trigger, `CAMP_3D.exit.trailBeyondPx` on into the bank, as wide as the
 * trigger across within `CAMP_3D.exit.trailHalfWidthPx`.
 */
export function exitTrail(exit: PlotExitFact): { points: (readonly [number, number])[]; halfWidth: number } {
    const { trigger, path, dir } = exit;
    const horizontal = dir === 'left' || dir === 'right';
    const { min, max } = CAMP_3D.exit.trailHalfWidthPx;
    const halfWidth = Math.min(max, Math.max(min, (horizontal ? trigger.h : trigger.w) / 2));
    const cx = trigger.x + trigger.w / 2;
    const cy = trigger.y + trigger.h / 2;
    const beyond = CAMP_3D.exit.trailBeyondPx;
    const step = { right: [1, 0], left: [-1, 0], down: [0, 1], up: [0, -1] }[dir];
    const start: readonly [number, number] = horizontal
        ? [dir === 'right' ? path.x : path.x + path.w, cy]
        : [cx, dir === 'down' ? path.y : path.y + path.h];
    return { points: [start, [cx, cy], [cx + step[0] * beyond, cy + step[1] * beyond]], halfWidth };
}

export function campWorld(
    field: CampHeightfield,
    facts: Pick<PlotFacts, 'yard' | 'yardOrigin' | 'exits'>,
    config: CampWorldConfig = campBiome('forest').world,
): CampWorld {
    const { worldPerPx } = field;
    const camp: WorldRect = { x0: 0, z0: 0, x1: field.widthPx * worldPerPx, z1: field.heightPx * worldPerPx };
    const centre = { x: (camp.x0 + camp.x1) / 2, z: (camp.z0 + camp.z1) / 2 };
    const yard = yardRect(facts, worldPerPx);
    const colours = palette(config);
    const floorY = field.heightAt(field.widthPx / 2, field.heightPx / 2);
    const waterY = floorY + config.pond.waterY;

    const pondCfg = config.pond;
    const pond: CampPond = { x: camp.x0 - pondCfg.fromWestEdge, z: centre.z + pondCfg.dz, rx: pondCfg.rx, rz: pondCfg.rz };

    // The path: a Catmull-Rom spline from the camp's south edge, sampled
    // evenly, plus a coarse copy to skip far-away segments quickly.
    const start = { x: centre.x, z: camp.z1 };
    const curve = new THREE.CatmullRomCurve3(
        config.path.points.map(([dx, dz]) => new THREE.Vector3(start.x + dx, 0, start.z + dz)),
    );
    const pathFine = curve.getSpacedPoints(config.path.samples).map(p => [p.x, p.z] as const);
    const pathCoarse = pathFine.filter((_, i) => i % 12 === 0 || i === pathFine.length - 1);

    const local = (x: number, z: number) => [x - centre.x, z - centre.z] as const;
    const fieldHeight = (x: number, z: number) => field.heightAt(x / worldPerPx, z / worldPerPx);

    const campDistance = (x: number, z: number) => rectDistance(camp, x, z);

    // The river (the Canyon's): its line in world units, and its cut at a point.
    const river = config.river
        ? { ...config.river, line: config.river.points.map(([px, py]) => [px * worldPerPx, py * worldPerPx] as const) }
        : null;
    const riverCutAt = (x: number, z: number): number => {
        if (!river) return 0;
        const d = polylineDistance(river.line, x, z) / worldPerPx;
        if (d >= river.halfWidth) return 0;
        return river.depth * (1 - smoothstep(river.halfWidth - river.bank, river.halfWidth, d));
    };
    /** What a camp's layout lifts or digs (`camp-layout.ts`). */
    const { shape } = config;
    /** The authored ground, cut by the river: what the pools fill and the ground mesh draws. */
    const cutField = (x: number, z: number) => fieldHeight(x, z) - riverCutAt(x, z);

    const pathDistance = (x: number, z: number): number => {
        const coarse = polylineDistance(pathCoarse, x, z);
        return coarse > 5 ? coarse : polylineDistance(pathFine, x, z);
    };

    // The pools inside the camp: their rectangles in world units and levels in world height.
    // A pool's level is a heightmap value, as the shipped heightmaps are read (`CAMP_3D.heightWorld` at 255).
    const perValue = CAMP_3D.heightWorld / 255;
    const pools: CampWaterBody[] = config.pools.map(p => ({
        id: p.id,
        rect: { x: p.x * worldPerPx, z: p.y * worldPerPx, w: p.w * worldPerPx, h: p.h * worldPerPx },
        waterY: p.level * perValue,
        inCamp: true,
        ...(p.feet ? { feet: p.feet.map(([x, y]) => ({ x: x * worldPerPx, z: y * worldPerPx })) } : {}),
    }));
    /** A pool's field at a point: by the ground's depth under its level, inside its rectangle only. */
    const poolField = (x: number, z: number): number => {
        let best = NO_POND;
        for (const pool of pools) {
            const { rect } = pool;
            if (x < rect.x || z < rect.z || x > rect.x + rect.w || z > rect.z + rect.h) continue;
            best = Math.min(best, 1 - (pool.waterY - (shape ? heightAt(x, z) : cutField(x, z))) / POOL_SHORE_BAND);
        }
        return best;
    };

    /** The west pond's own field, NO_POND on a camp without it. */
    const westPondField = (x: number, z: number): number => {
        if (!config.hasPond) return NO_POND;
        const [lx, lz] = local(x, z);
        return Math.hypot((x - pond.x) / pond.rx, (z - pond.z) / pond.rz) + fbm(lx * 0.45, lz * 0.45, 2) * pondCfg.wobble;
    };

    const pondField = (x: number, z: number): number => {
        let inPool = pools.length > 0 ? poolField(x, z) : NO_POND;
        // A laid-out brook has no pool of its own: its bed is its water.
        if (shape && river) inPool = Math.min(inPool, 1.4 - (riverCutAt(x, z) / river.depth) * 1.1);
        return config.hasPond ? Math.min(inPool, westPondField(x, z)) : inPool;
    };

    /** The hills alone, before the camp, the path and the pond. */
    const hills = (lx: number, lz: number, d: number): number => {
        const { hills: h, rim } = config;
        let y = floorY
            + fbm(lx * h.scale + 3.1, lz * h.scale - 1.7, 4) * h.amplitude
            + fbm(lx * h.detailScale, lz * h.detailScale, 2) * h.detailAmplitude;
        let wall = Math.pow(smoothstep(rim.from, rim.to, d + rim.campRadius), rim.power) * rim.height;
        // A walled camp keeps its rim low on the camera's side (+z); the Forest's share is 1, no change.
        if (config.rimCameraSide !== 1) {
            const toward = lz / Math.max(Math.hypot(lx, lz), 1e-6);
            wall *= lerp(1, config.rimCameraSide, smoothstep(0.15, 0.75, toward));
        }
        y += wall;
        return y;
    };

    // The drop (the Cliff's): the lip's y in painting px at a painting x, held flat past its ends.
    const drop = config.drop;
    const lipAt = (px: number): number => {
        const lip = drop!.lip;
        if (px <= lip[0][0]) return lip[0][1];
        for (let i = 0; i < lip.length - 1; i++) {
            const [ax, ay] = lip[i];
            const [bx, by] = lip[i + 1];
            if (px <= bx) return bx > ax ? ay + (by - ay) * (px - ax) / (bx - ax) : by;
        }
        return lip[lip.length - 1][1];
    };
    const fallAt = (x: number, z: number): number => {
        if (!drop) return 0;
        const below = z / worldPerPx - lipAt(x / worldPerPx);
        if (below <= 0) return 0;
        // A rough face: ledges by noise along it, the fall itself smooth.
        const rough = fbm(x * 0.6 + 11, z * 0.9, 2) * 0.12;
        return drop.depth * smoothstep(0, drop.face, below) * (1 + rough * (1 - smoothstep(0, drop.face, below)));
    };

    const baseHeight = (x: number, z: number): number => {
        const d = campDistance(x, z);
        if (d === 0) return fieldHeight(x, z);
        const [lx, lz] = local(x, z);
        // The camp's own edge height, held flat outward, is what the hills
        // ease out of: 0 at the edge, so the ground is continuous there.
        const edge = fieldHeight(Math.min(camp.x1, Math.max(camp.x0, x)), Math.min(camp.z1, Math.max(camp.z0, z)));
        const wobble = 1 + config.edgeWobble * fbm(lx * 0.3 + 4, lz * 0.3, 2);
        const blend = smoothstep(0, config.edgeBand, d * wobble);
        let ground = hills(lx, lz, d);
        ground -= (1 - smoothstep(config.path.innerHalfWidth, config.path.outerHalfWidth, pathDistance(x, z))) * config.path.depth;
        if (config.hasPond) ground = lerp(ground, waterY - pondCfg.bowlDepth, 1 - smoothstep(0.5, 1.35, pondField(x, z)));
        // A river runs on out of the camp along a valley floor held at the camp's edge height,
        // so its banks never dip under its water where the hills would.
        if (river) {
            const off = polylineDistance(river.line, x, z) / worldPerPx - river.halfWidth;
            ground = lerp(ground, Math.max(ground, edge), 1 - smoothstep(24, 120, off));
        }
        return lerp(edge, ground, blend);
    };
    /** The ground, fallen past the drop's lip where the biome has one. */
    const heightAt = (x: number, z: number): number => {
        const ground = baseHeight(x, z) - (drop ? fallAt(x, z) : 0);
        return (shape ? shape(x, z, ground) : ground) - riverCutAt(x, z);
    };
    const walkHeightAt = (x: number, z: number): number => (campDistance(x, z) === 0 ? fieldHeight(x, z) : heightAt(x, z));

    // The camp's own bare trails, in world units.
    const trails = [...(config.trails ?? []), ...(facts.exits ?? []).map(exitTrail)].map(t => ({
        points: t.points.map(([px, py]) => [px * worldPerPx, py * worldPerPx] as const),
        halfWidth: t.halfWidth * worldPerPx,
    }));

    /**
     * One bare-dirt edge for the path and the yard (`CAMP_3D.world.dirtEdge`):
     * 1 to 0 across the band, the distance wobbled by the path's edge noise,
     * so the yard's patch has the path's soft, wandering border and the
     * ground shader crisps both alike.
     */
    const edgeRule = config.dirtEdge;
    const dirtEdge = (distance: number, band: { readonly inner: number; readonly outer: number }, lx: number, lz: number): number =>
        1 - smoothstep(band.inner, band.outer, distance + fbm(lx * edgeRule.noiseScale, lz * edgeRule.noiseScale, 2) * edgeRule.noise);

    const dirtWeight = (x: number, z: number): number => {
        const [lx, lz] = local(x, z);
        const yardDirt = yard ? dirtEdge(roundedRectDistance(yard, edgeRule.yardCornerRadius, x, z), edgeRule.yard, lx, lz) : 0;
        const pathDirt = dirtEdge(pathDistance(x, z), edgeRule.path, lx, lz);
        let trailDirt = 0;
        for (const trail of trails) {
            trailDirt = Math.max(trailDirt, 1 - smoothstep(trail.halfWidth - TRAIL_EDGE.inner, trail.halfWidth + TRAIL_EDGE.outer, polylineDistance(trail.points, x, z) + fbm(lx * TRAIL_EDGE.noiseScale + 5, lz * TRAIL_EDGE.noiseScale, 2) * TRAIL_EDGE.noise));
        }
        return Math.max(yardDirt, pathDirt, trailDirt);
    };

    // Each dirt edge is 1 - smoothstep(inner, outer, distance + noise), exactly 0 once
    // distance + noise reaches outer, and the noise is never below -fbmBound(2) × its amount.
    // The path's dirt reads the fine line's distance wherever it can be other than 0
    // (`pathDistance` takes the coarse one only past 5, far outside any band).
    const pathClearOut = edgeRule.path.outer + fbmBound(2) * edgeRule.noise;
    const yardClearOut = edgeRule.yard.outer + fbmBound(2) * edgeRule.noise;
    const trailClearOut = TRAIL_EDGE.outer + fbmBound(2) * TRAIL_EDGE.noise;
    // The most a point of the fine line lies off the coarse one (half a fine segment past its
    // nearer end), so the fine distance is never below the coarse one less this.
    let pathStray = 0;
    for (let i = 0; i < pathFine.length - 1; i++) {
        const [ax, az] = pathFine[i];
        const [bx, bz] = pathFine[i + 1];
        const off = Math.max(polylineDistance(pathCoarse, ax, az), polylineDistance(pathCoarse, bx, bz));
        pathStray = Math.max(pathStray, off + Math.hypot(bx - ax, bz - az) / 2);
    }
    const dirtClearance = (x: number, z: number): number => {
        const coarse = polylineDistance(pathCoarse, x, z) - pathStray;
        let clear = (coarse > pathClearOut + 1 ? coarse : polylineDistance(pathFine, x, z)) - pathClearOut;
        if (yard) clear = Math.min(clear, roundedRectDistance(yard, edgeRule.yardCornerRadius, x, z) - yardClearOut);
        for (const trail of trails) clear = Math.min(clear, polylineDistance(trail.points, x, z) - trail.halfWidth - trailClearOut);
        return clear;
    };

    const onBank = (x: number, z: number): boolean => campDistance(x, z) === 0 && fieldHeight(x, z) > config.bankMinHeight && fallAt(x, z) === 0;

    const grassColour = (x: number, z: number, out: THREE.Color): THREE.Color => {
        const [lx, lz] = local(x, z);
        const t = smoothstep(-0.35, 0.45, fbm(lx * 0.11, lz * 0.11, 3));
        out.copy(colours.grassA).lerp(colours.grassB, t);
        out.lerp(colours.grassDry, smoothstep(0.2, 0.55, fbm(lx * 0.05 + 9, lz * 0.05, 2)) * 0.5);
        return out;
    };

    // Stone laid in the ground (the Snow's dais), in world units: a disc and its darker rim.
    const marks = (config.marks ?? []).map(m => ({
        x: m.x * worldPerPx, z: m.y * worldPerPx, r: m.r * worldPerPx, colour: new THREE.Color(m.colour), rim: new THREE.Color(m.rim),
    }));

    /**
     * The ground's colour into `out`; with `dirtOut`, `out` takes none of the
     * dirt and `dirtOut` all of it (the same layers over both), and with
     * `surface`, the shares are written there.
     */
    const paintGround = (
        x: number, z: number, slope: number, out: THREE.Color, dirtOut: THREE.Color | null, surface: CampSurface | null,
    ): void => {
        const [lx, lz] = local(x, z);
        const dirt = dirtWeight(x, z);
        grassColour(x, z, out);
        tmp.copy(colours.dirtA).lerp(colours.dirtB, smoothstep(-0.3, 0.5, fbm(lx * 0.5, lz * 0.5, 3)));
        if (dirtOut) dirtOut.copy(tmp);
        else out.lerp(tmp, dirt);
        if (surface) {
            surface.dirt = dirt;
            surface.rock = 0;
            surface.sand = 0;
            surface.mud = 0;
        }
        /** One more layer of `colour` over what is there, `w` of it, counted as `kind`. */
        const layer = (colour: THREE.Color, w: number, kind: 'rock' | 'sand' | 'mud'): void => {
            if (w <= 0) return;
            out.lerp(colour, w);
            dirtOut?.lerp(colour, w);
            if (!surface) return;
            surface.rock *= 1 - w;
            surface.sand *= 1 - w;
            surface.mud *= 1 - w;
            surface[kind] += w;
        };
        const scale = (k: number): void => {
            out.multiplyScalar(k);
            dirtOut?.multiplyScalar(k);
        };
        layer(colours.rock, smoothstep(config.rockSlope, config.rockSlope + 0.18, slope + fbm(lx * 0.3, lz * 0.3, 2) * 0.08) * 0.85, 'rock');
        // A drop's face (the Cliff's): the painting's pale and dark vertical
        // streaks, by x only, so they run down the face; darker toward its foot.
        const fall = drop ? fallAt(x, z) : 0;
        if (fall > 0) {
            const streak = smoothstep(-0.25, 0.25, fbm(x * 1.7 + 3, 0.5, 3));
            tmp.copy(colours.rock).multiplyScalar(0.62 + 0.5 * streak);
            layer(tmp, smoothstep(0, 0.3, fall), 'rock');
            scale(1 - 0.35 * smoothstep(0, drop!.depth, fall));
        }
        // The west pond's sandy ring; a pool's grass runs to its waterline (a
        // band of sand on the authored ground's texel-sized slopes read as a
        // jagged halo), and both are mud under the water.
        const wpf = westPondField(x, z);
        layer(colours.sand, (1 - smoothstep(1.0, 1.25, wpf)) * smoothstep(0.75, 0.95, wpf), 'sand');
        layer(colours.mud, 1 - smoothstep(0.6, 0.95, pools.length > 0 || shape ? pondField(x, z) : wpf), 'mud');
        for (const mark of marks) {
            const d = Math.hypot(x - mark.x, z - mark.z);
            layer(mark.rim, 1 - smoothstep(mark.r - 0.05, mark.r + 0.2, d), 'rock');
            layer(mark.colour, 1 - smoothstep(mark.r - 0.45, mark.r - 0.2, d), 'rock');
        }
        scale(1 - config.brightness + 2 * config.brightness * (valueNoise(lx * 0.7, lz * 0.7) * 0.5 + 0.5));
    };

    const groundColour = (x: number, z: number, slope: number, out: THREE.Color): THREE.Color => {
        paintGround(x, z, slope, out, null, null);
        return out;
    };

    const groundPaint = (x: number, z: number, slope: number, bare: THREE.Color, dirt: THREE.Color, surface: CampSurface): void => {
        paintGround(x, z, slope, bare, dirt, surface);
    };

    const westPond: CampWaterBody = {
        id: 'pond',
        rect: { x: pond.x - pond.rx * 1.6, z: pond.z - pond.rz * 1.6, w: pond.rx * 3.2, h: pond.rz * 3.2 },
        waterY,
        inCamp: false,
    };
    const waters: readonly CampWaterBody[] = [...(config.hasPond ? [westPond] : []), ...pools];

    return {
        field, camp, centre, yard, pond, hasPond: config.hasPond, waterY, waters,
        heightAt, campDistance, pathDistance, pondField, dirtWeight, dirtClearance, onBank, groundColour, groundPaint, grassColour, fallAt,
        lipY: drop ? floorY : null, riverCutAt, walkHeightAt,
    };
}
