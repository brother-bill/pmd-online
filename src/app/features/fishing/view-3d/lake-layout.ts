import { mulberry32 } from '@singularity/pmd-contracts';

import { LAKE_MODEL_SIZES, MODEL_REGISTRY, type LakeModelId, type ModelId } from '../../../shared/config/model-registry';
import { FISHING_3D as F } from '../config/fishing-3d.config';
import { shoreZ } from './lakeside-shaders';

/**
 * Where the lake's near scenery stands (doc 44 §13): every piece's slot,
 * place, turn and size, and the checks that keep them out of the shot.
 * Pure and three-free, so a spec reads the whole layout without a renderer;
 * `LakesideDressing` stands what this returns.
 *
 * The scatters reproduce the lake's procedural shore exactly where a draw
 * passes the sight check (the same seeds, ranges and order as before the
 * models), so a slot still on its placeholder draws the piece it always did.
 */

/** One piece of the lake's dressing. */
export interface LakePlacement {
    readonly slot: ModelId;
    readonly x: number;
    /** The piece's base: the ground under it, or the deck, or the water. */
    readonly y: number;
    readonly z: number;
    /** Radians about +y; 0 leaves the model's +Z front facing the shore. */
    readonly yaw: number;
    /**
     * The model's scale over its registry row: `campToLake` for a camp
     * model, 1 (or the rock's width over the pebbles' size) for a lake one.
     * A placeholder stands at its own built size, never this.
     */
    readonly modelScale: number;
    /** Which of the procedural placeholders it stands while its slot has no model (`tree:1`, `rock:2`, `reeds`, `jetty`), or null for none. */
    readonly placeholder: string | null;
    /** Thinned by Settings → Video's density (`lakeSceneryCount`): the scatter and the bank. The set (the jetty, the fisher's things) always stands. */
    readonly thinned: boolean;
    /** Stands only while the shared pier's arms are up, or only while they are down; absent, always. */
    readonly arms?: 'up' | 'down';
}

/** Height of the land at (x, z): the beach slope, then rolling inland. */
export function landHeight(x: number, z: number): number {
    const s = z - shoreZ(x);
    const inland = smoothstep(s, 8, 40);
    return clampTo(s * 0.22, -1, 0.45) + inland * (0.8 * Math.sin(x * 0.05) + 0.6 * Math.sin(z * 0.09 + x * 0.02) + 0.9);
}

/** three's `MathUtils.smoothstep`, bit for bit. */
function smoothstep(x: number, min: number, max: number): number {
    if (x <= min) return 0;
    if (x >= max) return 1;
    const t = (x - min) / (max - min);
    return t * t * (3 - 2 * t);
}

function clampTo(value: number, min: number, max: number): number {
    return Math.max(min, Math.min(max, value));
}

/** A slot's longest side in lake units at a placement's scale. */
export function lakePieceSize(slot: ModelId, modelScale: number): number {
    return MODEL_REGISTRY[slot].scale * modelScale;
}

/** A camp model's scale in the lake, or a lake slot's (sized in lake units already). */
export function lakeModelScale(slot: ModelId): number {
    return isLakeSlot(slot) ? 1 : F.dressing.campToLake;
}

function isLakeSlot(slot: string): slot is LakeModelId {
    return Object.prototype.hasOwnProperty.call(LAKE_MODEL_SIZES, slot);
}

type Vec3 = readonly [number, number, number];

/** One straight line the player needs clear: a lens to the leader, or to the bobber. */
export interface LakeSightLine {
    readonly from: Vec3;
    readonly to: Vec3;
}

/** The leader's pivot, where the camera orbits (`LakesideScene.pivot`). */
function pivot(): Vec3 {
    const [x, y, z] = F.leaderAnchor;
    return [x, y + F.cameraAim.pivotRise, z];
}

/** Where the lens stands at an azimuth and distance, as `orbitPosition` and `placeCamera` put it. */
export function lakeCameraAt(az: number, dist: number): Vec3 {
    const [px, py, pz] = pivot();
    const sp = Math.sin(F.camera.pitch);
    return [px + dist * sp * Math.sin(az), Math.max(py + dist * Math.cos(F.camera.pitch), F.cameraAim.minCameraY), pz + dist * sp * Math.cos(az)];
}

/**
 * How far out the lake opens, and where Recenter returns (doc 108 §7):
 * further when others are fishing as it opens, and further still in a view
 * taller than it is wide.
 */
export function lakeOpenDistance(othersThere: boolean, view: { readonly width: number; readonly height: number }): number {
    if (!othersThere) return F.camera.startDistance;
    return view.height > view.width ? F.pier.openDistance.upright : F.pier.openDistance.wide;
}

/**
 * Every line the dressing keeps off: from each camera stop, at the nearest,
 * the opening and the farthest zoom, to the leader's head, the leader's feet
 * and the bobber, and the leader's own line out to the bobber.
 */
export function lakeSightLines(): LakeSightLine[] {
    const c = F.camera;
    const head = pivot();
    const [ax, ay, az] = F.leaderAnchor;
    const feet: Vec3 = [ax, ay, az];
    const [bx, bz] = F.reel.bobberRest;
    const bobber: Vec3 = [bx, 0, bz];
    const lines: LakeSightLine[] = [{ from: head, to: bobber }];
    for (const stop of c.stops) {
        for (const dist of [c.minDistance, c.startDistance, c.maxDistance]) {
            const lens = lakeCameraAt(stop, dist);
            for (const to of [head, feet, bobber]) lines.push({ from: lens, to });
        }
    }
    return lines;
}

/** A piece's stand-in for the checks: an upright cylinder on its base. */
export interface LakeFootprint {
    readonly x: number;
    readonly z: number;
    readonly r: number;
    readonly y0: number;
    readonly y1: number;
}

export function lakeFootprint(slot: ModelId, x: number, y: number, z: number, modelScale: number): LakeFootprint {
    const size = lakePieceSize(slot, modelScale);
    return { x, z, r: size * F.dressing.footprint, y0: y, y1: y + size };
}

/** Samples a sight line is tested at: one every tenth of a unit is finer than any piece. */
const SAMPLES_PER_UNIT = 10;

/**
 * Is the piece clear of the leader's spot and of every sight line? A line
 * is blocked where a point on it passes inside the cylinder (its radius
 * plus `sightMargin`, between its base and its top).
 */
export function lakeSightClear(piece: LakeFootprint, lines: readonly LakeSightLine[] = lakeSightLines()): boolean {
    const d = F.dressing;
    const [lx, , lz] = F.leaderAnchor;
    if (Math.hypot(piece.x - lx, piece.z - lz) < piece.r + d.leaderClearance) return false;
    const reach = piece.r + d.sightMargin;
    for (const { from, to } of lines) {
        const length = Math.hypot(to[0] - from[0], to[1] - from[1], to[2] - from[2]);
        const steps = Math.max(2, Math.ceil(length * SAMPLES_PER_UNIT));
        for (let i = 0; i <= steps; i++) {
            const t = i / steps;
            const y = from[1] + (to[1] - from[1]) * t;
            if (y < piece.y0 || y > piece.y1) continue;
            const x = from[0] + (to[0] - from[0]) * t;
            const z = from[2] + (to[2] - from[2]) * t;
            if (Math.hypot(x - piece.x, z - piece.z) < reach) return false;
        }
    }
    return true;
}

/** Every piece of the lake's dressing, in the order it is drawn (each slot's thinned pieces in scatter order). */
export function lakeLayout(): LakePlacement[] {
    const lines = lakeSightLines();
    const props = lakeProps();
    const trees = lakeTrees(lines);
    const shore = lakeShore(lines);
    const bank = lakeBank(lines, [...props, ...trees]);
    return [...props, ...shore, ...trees, ...bank];
}

/** The hand-placed pieces (`FISHING_3D.dressing.props`), each on its own base or the ground, where it stands with no arms up. */
export function lakeProps(): LakePlacement[] {
    return F.dressing.props.map(prop => propAt(prop, prop, prop.withArms ? 'down' : undefined));
}

function propAt(prop: (typeof F.dressing.props)[number], at: { readonly x: number; readonly z: number }, arms: LakePlacement['arms']): LakePlacement {
    const slot = prop.slot as ModelId;
    return {
        slot,
        x: at.x,
        y: prop.y ?? landHeight(at.x, at.z),
        z: at.z,
        yaw: prop.yaw,
        modelScale: lakeModelScale(slot),
        placeholder: slot === 'lake_jetty' ? 'jetty' : null,
        thinned: false,
        ...(arms ? { arms } : {}),
    };
}

/**
 * What stands only while the shared pier's arms are up (doc 108 §3): the
 * two arms, and the pieces that were in their way, moved clear (`withArms`).
 */
export function lakeArmsLayout(): LakePlacement[] {
    return [...lakeArms(), ...F.dressing.props.flatMap(prop => (prop.withArms ? [propAt(prop, prop.withArms, 'up')] : []))];
}

/**
 * The arms: the jetty's own piece turned sideways, its lake end outwards,
 * one on each side of the deck's end and flush with it, right (+x) first.
 */
export function lakeArms(): LakePlacement[] {
    const { x, z, w, d } = F.contact.deckShade.deck;
    const jetty = lakeProps().find(piece => piece.slot === 'lake_jetty')!;
    return [1, -1].map(side => ({ ...jetty, x: x + (side * (w + d)) / 2, z: z - (d - w) / 2, yaw: (-side * Math.PI) / 2, arms: 'up' }));
}

/**
 * The arms' posts that stand over their decks: the jetty model's three
 * pairs, measured off its file (3.4 either side of the middle and at it,
 * 0.75 across, 1.2 over the water).
 */
export function lakeArmPosts(): LakeFootprint[] {
    return lakeArms().flatMap(arm =>
        [-3.4, -0.1, 3.4].flatMap(along => [-0.75, 0.75].map(across => ({ x: arm.x + along, z: arm.z + across, r: 0.15, y0: arm.y, y1: 1.2 }))),
    );
}

/** Room kept round a body on screen, world units: what is about to cross it counts as crossing already. */
const SIGHT_ROOM = 0.1;

/**
 * Does `thing` stand between the lens and a body at `feet`, seen from
 * above: nearer the lens, and across some of the body's `halfWidth`?
 */
export function standsBefore(
    lens: { readonly x: number; readonly z: number },
    feet: { readonly x: number; readonly z: number },
    halfWidth: number,
    thing: { readonly x: number; readonly z: number; readonly r: number },
): boolean {
    const dx = feet.x - lens.x;
    const dz = feet.z - lens.z;
    const distance = Math.hypot(dx, dz);
    if (!distance) return false;
    const tx = thing.x - lens.x;
    const tz = thing.z - lens.z;
    const along = (tx * dx + tz * dz) / distance;
    if (along <= 0.1 || along >= distance) return false;
    // Where it falls at the body's own distance, as the lens spreads it.
    const spread = distance / along;
    const across = Math.abs(tx * dz - tz * dx) / distance;
    return across * spread < halfWidth + thing.r * spread + SIGHT_ROOM;
}

/** The two arms' decks and the jetty's end between them, as one rectangle: min x, min z, max x, max z. */
export function lakeArmsRect(): readonly [number, number, number, number] {
    const { x, z, w, d } = F.contact.deckShade.deck;
    return [x - w / 2 - d, z - d / 2, x + w / 2 + d, z - d / 2 + w];
}

/**
 * The near bank's trees: the procedural scatter's seed, sizes and keep-off
 * (the jetty's end of the beach), each size the placeholder of one conifer
 * slot. A draw that would stand in a sight line is drawn again.
 */
function lakeTrees(lines: readonly LakeSightLine[]): LakePlacement[] {
    const rand = mulberry32(F.sceneryScatterSeed);
    const d = F.dressing;
    const perSize = Math.ceil(F.treeCount / d.treeSizes.length);
    const out: LakePlacement[] = [];
    d.treeSizes.forEach((s, k) => {
        const slot = d.treeSlots[k] as ModelId;
        const modelScale = lakeModelScale(slot);
        for (let i = 0; i < perSize; i++) {
            let x = 0;
            let z = 0;
            let yaw = 0;
            let placed = false;
            for (let tries = 0; tries < d.scatterTries && !placed; tries++) {
                x = (rand() - 0.5) * 140;
                z = shoreZ(x) + 7 + rand() * 45;
                // Keep the jetty's end of the beach clear.
                if (Math.abs(x) < 5 && z < 16) continue;
                yaw = rand() * Math.PI * 2;
                placed = lakeSightClear(lakeFootprint(slot, x, landHeight(x, z), z, modelScale), lines);
            }
            if (placed) out.push({ slot, x, y: landHeight(x, z), z, yaw, modelScale, placeholder: `tree:${k}`, thinned: true });
        }
    });
    return out;
}

/** The reeds stand in the shallows, their roots under the water. */
const REED_BASE = -0.25;

/**
 * The water's edge, on one stream as the procedural shore drew it: reed
 * clumps in the shallows just off the waterline (alternating the two reed
 * slots), then rocks on the beach and in the shallows in three sizes, the
 * pebble slot's placements, each standing the width of the rock it is.
 */
function lakeShore(lines: readonly LakeSightLine[]): LakePlacement[] {
    const rand = mulberry32(F.sceneryScatterSeed + 1);
    const d = F.dressing;
    const out: LakePlacement[] = [];
    for (let i = 0; i < F.art.reedClumps; i++) {
        const slot = d.reedSlots[i % d.reedSlots.length] as ModelId;
        for (let tries = 0; tries < d.scatterTries; tries++) {
            let x = 0;
            do x = (rand() - 0.5) * 90;
            while (Math.abs(x) < 2.2);
            const z = shoreZ(x) - 0.2 - rand() * 0.9;
            const yaw = rand() * Math.PI;
            if (!lakeSightClear(lakeFootprint(slot, x, REED_BASE, z, 1), lines)) continue;
            out.push({ slot, x, y: REED_BASE, z, yaw, modelScale: 1, placeholder: 'reeds', thinned: true });
            break;
        }
    }
    const pebbles: ModelId = 'lake_pebbles';
    d.rockSizes.forEach((size, k) => {
        const n = Math.ceil(F.art.rockCount / d.rockSizes.length);
        const modelScale = (2 * size) / LAKE_MODEL_SIZES.lake_pebbles;
        for (let i = 0; i < n; i++) {
            for (let tries = 0; tries < d.scatterTries; tries++) {
                let x = 0;
                do x = (rand() - 0.5) * 70;
                while (Math.abs(x) < 1.8);
                const z = shoreZ(x) - 0.6 + rand() * 3.2;
                const yaw = rand() * Math.PI * 2;
                const y = Math.max(landHeight(x, z), -0.15) - size * 0.1;
                if (!lakeSightClear(lakeFootprint(pebbles, x, y, z, modelScale), lines)) continue;
                out.push({ slot: pebbles, x, y, z, yaw, modelScale, placeholder: `rock:${k}`, thinned: true });
                break;
            }
        }
    });
    return out;
}

/**
 * The near bank's camp models: each slot's count, seeded, `inland` back from
 * the waterline, clear of the sight lines, the jetty's foot and every piece
 * already standing (trees and props included).
 */
function lakeBank(lines: readonly LakeSightLine[], standing: readonly LakePlacement[]): LakePlacement[] {
    const rand = mulberry32(F.sceneryScatterSeed + 3);
    const d = F.dressing;
    const taken: LakeFootprint[] = standing
        .filter(p => p.slot !== 'lake_jetty')
        .map(p => lakeFootprint(p.slot, p.x, p.y, p.z, p.modelScale));
    const footX = 0;
    const footZ = shoreZ(0);
    const out: LakePlacement[] = [];
    for (const group of d.bank) {
        const slot = group.slot as ModelId;
        const modelScale = lakeModelScale(slot);
        const [near, far] = group.inland;
        for (let i = 0; i < group.count; i++) {
            for (let tries = 0; tries < d.scatterTries; tries++) {
                const x = (rand() * 2 - 1) * d.bankSpanX;
                const z = shoreZ(x) + near + rand() * (far - near);
                const yaw = rand() * Math.PI * 2;
                const y = landHeight(x, z);
                const piece = lakeFootprint(slot, x, y, z, modelScale);
                if (Math.hypot(x - footX, z - footZ) < piece.r + d.jettyFootClearance) continue;
                if (taken.some(other => Math.hypot(other.x - x, other.z - z) < other.r + piece.r)) continue;
                if (!lakeSightClear(piece, lines)) continue;
                taken.push(piece);
                out.push({ slot, x, y, z, yaw, modelScale, placeholder: null, thinned: true });
                break;
            }
        }
    }
    return out;
}

/** One grass tuft on the near bank (`lakeGrass`), in the camp's tuft variants. */
export interface LakeTuft {
    readonly x: number;
    readonly y: number;
    readonly z: number;
    /** Its `CAMP_3D.grass.variants` index: 0 lawn, 1 clump, 2 tall. */
    readonly variant: number;
    readonly turn: number;
    readonly scale: number;
    /** Height over width. */
    readonly stretch: number;
    /** Its color's lightness factor. */
    readonly light: number;
}

/**
 * The near bank's grass (`FISHING_3D.grass`): its own seeded stream (so
 * nothing else on the shore moves), every try drawing the same numbers
 * whether it is kept or not, kept only on the land's grass, off the
 * jetty's foot, clear of every standing piece and of every sight line.
 */
export function lakeGrass(lines: readonly LakeSightLine[] = lakeSightLines(), standing: readonly LakePlacement[] = lakeLayout()): LakeTuft[] {
    const rand = mulberry32(F.sceneryScatterSeed + 5);
    const g = F.grass;
    const d = F.dressing;
    const taken = standing
        .filter(p => p.slot !== 'lake_jetty')
        .map(p => lakeFootprint(p.slot, p.x, p.y, p.z, p.modelScale));
    const footZ = shoreZ(0);
    const [near, far] = g.inland;
    const out: LakeTuft[] = [];
    for (let i = 0; i < g.tufts * 6 && out.length < g.tufts; i++) {
        const x = (rand() * 2 - 1) * g.spanX;
        const z = shoreZ(x) + near + rand() * (far - near);
        const pick = rand();
        const variant = pick < g.mix[0] ? 0 : pick < g.mix[0] + g.mix[1] ? 1 : 2;
        const turn = rand() * Math.PI * 2;
        const scale = d.campToLake * (0.8 + rand() * 0.6);
        const stretch = (0.8 + rand() * 0.4) * (1 + 0.3 * (rand() - 0.5));
        const light = 1 + 0.16 * (rand() - 0.5);
        const y = landHeight(x, z);
        if (y < g.minHeight) continue;
        if (Math.hypot(x, z - footZ) < d.jettyFootClearance) continue;
        if (taken.some(other => Math.hypot(other.x - x, other.z - z) < other.r + g.footprint)) continue;
        if (!lakeSightClear({ x, z, r: g.footprint, y0: y, y1: y + g.height }, lines)) continue;
        out.push({ x, y, z, variant, turn, scale, stretch, light });
    }
    return out;
}
