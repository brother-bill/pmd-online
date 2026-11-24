import { hashString, mulberry32 } from '@singularity/pmd-contracts';
import * as THREE from 'three';

import { CAMP_3D } from '../../config/camp-3d.config';
import type { CampBiomeBlades } from '../../config/camp-biome.config';
import type { GraphicsSettings } from '../../../../shared/lib/graphics/graphics-settings';
import { clamp01 } from '../../../../shared/lib/util/clamp';
import { clearOfKeepOut } from './camp-3d-foliage';
import { campGrassShown, grassGround, grassGroundBesideDirt, grassOffDirt, type CampLawn } from './camp-3d-grass';
import { gridLines, type CampGroundOptions } from './camp-3d-ground';
import { CAMP_GROUND_NOISE_GLSL } from './camp-noise-glsl';
import type { FoliageUniforms } from './camp-3d-materials';
import { lawnLookHeight, lawnLush, lawnNoiseAt, lawnPatch } from './camp-3d-lawn-height';
import { fbm, smoothstep } from './camp-noise';
import type { CampWorld, WorldRect } from './camp-world';

/**
 * The blade lawn (owner 2026-11-23: "I simply don't like the way it looks
 * at all", pointing at spacejack/terra): single thin blades in place of the
 * tufts, `CAMP_3D.blades`. The idea is terra's (one blade instanced many
 * times, built in the vertex shader from per-blade numbers, shaded from a
 * dark root to a lit tip over the ground's own colour); the code is ours.
 *
 * - **Two draws, one material.** Each a `Mesh` on an
 *   `InstancedBufferGeometry`: the blades (a strip of `segs` rows,
 *   `bladeStrip`: x across the blade, -1..1, and y up it, 0..1, rows of
 *   two and a pointed tip) and under them the short under-layer
 *   (`blades.under`, two rows: owner, "less empty space between blades").
 *   Each blade is five attributes: `aRoot` (its root, world, and its turn),
 *   `aShape` (width, height, lean and curve, a byte each), `aColour` and
 *   `aGround` (the blade's colour and the ground's under it, square-root
 *   bytes, with the ground's normal's x and z in their fourth) and `aKind`
 *   (its dry tip, broad leaf, seed head and sway weight).
 * - **Where and which.** `CampBladeScatter`: seeded from the camp, never
 *   the gameplay RNG, on grass ground clear of every keep-out (the tufts'
 *   rules, `grassGround`, `campCoverKeepOut`), denser in meadows, full on
 *   the camp and round it, thinning out where the camera never looks.
 *   Every blade of both layers takes the exact grass-ground test
 *   (`grassGround`); the grid only proves where the dirt's costly part of
 *   it can be skipped (`CampWorld.dirtClearance`).
 *   The ground's colour, normal, edge and four noises (the meadows, the
 *   height patches, the colour patches and the dry ones) are read off a
 *   grid (`CampBladeGround`) rather than per blade, one grid for both
 *   layers: a blade near a path, the pond or a keep-out grows shorter, so
 *   the lawn thins into it.
 * - **When.** As the tufts (`campGrassShown`): a setting draws the first
 *   `foliageDensity` share of each layer from `grass.fromDensity` up, and
 *   none below it (Low and the software row).
 * - **Shader.** Three's Lambert with `onBeforeCompile` (`patchBladeShader`),
 *   so the sun and the sky's light by time of day, the fog and the sun's
 *   shadow map stay three's own. Blade normals lean to the ground's, so a
 *   blade is lit as the ground beside it is. The wind is value noise
 *   scrolling across the field, times `uWind` (Reduce Motion's 0 holds it).
 *
 * It casts no shadow and is kept from the AO pass, as the tufts were.
 */

/** Which of the two draws a scatter fills: the blades, or the short layer under them. */
export type CampBladeLayer = 'blades' | 'under';

/** The scatter as the draw's attribute arrays: four numbers a blade each. */
export interface CampBladeField {
    readonly count: number;
    /** x, y, z of the root (world) and the blade's turn about up, radians. */
    readonly root: Float32Array;
    /** Width, height, lean and curve, each a byte of its `CAMP_3D.blades` range. */
    readonly shape: Uint8Array;
    /** The blade's colour (bytes of each linear channel's square root) and the ground normal's x. */
    readonly colour: Uint8Array;
    /** The ground's colour under it (bytes as `colour`'s) and the ground normal's z. */
    readonly ground: Uint8Array;
    /** Its dry tip (0..1), broad leaf (0 or 1), seed head (0 or 1) and sway weight (a byte of 0..`SWAY_MAX`). */
    readonly kind: Uint8Array;
}

/** A seed head stands this much taller than its blade would; a broad leaf this much shorter and `BROAD_WIDTH` wider. */
const SEED_HEIGHT = 1.3;
const BROAD_HEIGHT = 0.7;
const BROAD_WIDTH = 1.8;
/** A broad leaf's green, darker than a blade's. */
const BROAD_SHADE = 0.88;

/** The heaviest sway weight a blade's byte holds. */
export const SWAY_MAX = 2;

/** The tallest blade: the shape byte's 255 is this high. */
export const BLADE_MAX_HEIGHT = (CAMP_3D.blades.height.min + CAMP_3D.blades.height.spread)
    * (1 + CAMP_3D.blades.meadowHeight) * CAMP_3D.blades.patches.tall * CAMP_3D.blades.maxLook * SEED_HEIGHT;

/** Triangles a blade of `segs` rows: a quad a row and the tip. */
export const bladeTriangles = (segs: number) => 2 * segs - 1;

/** Triangles a blade, and an under-blade. */
export const BLADE_TRIANGLES = bladeTriangles(CAMP_3D.blades.segs);
export const UNDER_TRIANGLES = bladeTriangles(CAMP_3D.blades.under.segs);

/** Each layer's seed salt, rows and how many it scatters at full density. */
const LAYERS: Readonly<Record<CampBladeLayer, { readonly salt: string; readonly segs: number; readonly count: number }>> = {
    blades: { salt: 'camp-3d-blades', segs: CAMP_3D.blades.segs, count: CAMP_3D.blades.count },
    under: { salt: 'camp-3d-blades-under', segs: CAMP_3D.blades.under.segs, count: CAMP_3D.blades.under.count },
};

/**
 * The ground under the scatter, every `step` units over the rect the blades
 * may grow in: open (grass ground, clear of every keep-out) or not, that
 * box-blurred over `CAMP_3D.blades.edge` (1 well inside the lawn, falling
 * to 0 across its edge), its colour and normal, the four noises, and how
 * far each node is from any dirt.
 */
interface BladeGroundGrid {
    readonly x0: number;
    readonly z0: number;
    readonly nx: number;
    readonly nz: number;
    readonly step: number;
    /** 1 where a node is open, 0 where not. */
    readonly open: Float32Array;
    readonly edge: Float32Array;
    /** Linear rgb a node. */
    readonly colour: Float32Array;
    /** The ground normal's x and z a node. */
    readonly normal: Float32Array;
    /** The meadow, height-patch, colour-patch and dry-patch noises a node (`fbm`, about -0.75..0.75). */
    readonly noise: Float32Array;
    /** `CampWorld.dirtClearance` a node. */
    readonly clearance: Float32Array;
}

/**
 * The grid the blades read their ground from, world units a cell. A cell
 * with a closed corner is tested exactly before a blade's draws are taken,
 * as it always was. A cell whose four corners are open is NOT therefore
 * all grass ground: a pool's shore and a speck of tree bank follow the
 * heightmap's texels, finer than the grid, and until 2026-11-23 they let
 * 97 blades into the Spring's pool and 10 onto specks of bank on the Garden
 * and the Canyon. So a blade there is tested exactly too, after its draws
 * (`CampBladeScatter.fillTo`), and the grid only says where the dirt's
 * costly test can be skipped: where a node's `dirtClearance` reaches the
 * blade.
 */
const GROUND_STEP = 0.25;

/** The rect the blades may grow in: the camp and `pad` round it, within `grass.reach` of its centre. */
function bladeRect(world: CampWorld, pad: number = CAMP_3D.blades.falloff.to): WorldRect {
    const { reach } = CAMP_3D.grass;
    const { camp, centre } = world;
    return {
        x0: Math.max(camp.x0 - pad, centre.x - reach), z0: Math.max(camp.z0 - pad, centre.z - reach),
        x1: Math.min(camp.x1 + pad, centre.x + reach), z1: Math.min(camp.z1 + pad, centre.z + reach),
    };
}

function sampleBladeGround(world: CampWorld, keepOut: readonly WorldRect[], rect: WorldRect): BladeGroundGrid {
    const step = GROUND_STEP;
    const x0 = rect.x0 - step;
    const z0 = rect.z0 - step;
    const nx = Math.ceil((rect.x1 - rect.x0) / step) + 3;
    const nz = Math.ceil((rect.z1 - rect.z0) / step) + 3;
    const height = new Float32Array(nx * nz);
    const open = new Float32Array(nx * nz);
    const noise = new Float32Array(nx * nz * 4);
    const clearance = new Float32Array(nx * nz);
    const { tone, dry } = CAMP_3D.blades;
    const { centre } = world;
    for (let j = 0; j < nz; j++) {
        for (let i = 0; i < nx; i++) {
            const k = j * nx + i;
            const x = x0 + i * step;
            const z = z0 + j * step;
            height[k] = world.heightAt(x, z);
            open[k] = grassGround(world, x, z) && clearOfKeepOut(keepOut, x, z) ? 1 : 0;
            clearance[k] = world.dirtClearance(x, z);
            const u = x - centre.x;
            const v = z - centre.z;
            const [meadowNoise, patchNoise] = lawnNoiseAt(centre, x, z);
            noise[k * 4] = meadowNoise;
            noise[k * 4 + 1] = patchNoise;
            noise[k * 4 + 2] = fbm(u * tone.scale - 23, v * tone.scale + 5, 2);
            noise[k * 4 + 3] = fbm(u * dry.scale + 61, v * dry.scale + 29, 2);
        }
    }
    const normal = new Float32Array(nx * nz * 2);
    const colour = new Float32Array(nx * nz * 3);
    const c = new THREE.Color();
    const at = (i: number, j: number) => height[Math.min(nz - 1, Math.max(0, j)) * nx + Math.min(nx - 1, Math.max(0, i))];
    for (let j = 0; j < nz; j++) {
        for (let i = 0; i < nx; i++) {
            const k = j * nx + i;
            const gx = (at(i - 1, j) - at(i + 1, j)) / (2 * step);
            const gz = (at(i, j - 1) - at(i, j + 1)) / (2 * step);
            const len = Math.hypot(gx, 1, gz);
            normal[k * 2] = gx / len;
            normal[k * 2 + 1] = gz / len;
            world.groundColour(x0 + i * step, z0 + j * step, 1 - 1 / len, c);
            colour[k * 3] = c.r;
            colour[k * 3 + 1] = c.g;
            colour[k * 3 + 2] = c.b;
        }
    }
    const edge = boxBlur(open, nx, nz, Math.max(1, Math.round(CAMP_3D.blades.edge / step)));
    return { x0, z0, nx, nz, step, open, edge, colour, normal, noise, clearance };
}

/** A box blur of radius `r` cells, both ways (edges clamped). */
function boxBlur(field: Float32Array, nx: number, nz: number, r: number): Float32Array {
    const pass = (src: Float32Array, dx: number, dz: number): Float32Array => {
        const out = new Float32Array(nx * nz);
        for (let j = 0; j < nz; j++) {
            for (let i = 0; i < nx; i++) {
                let sum = 0;
                for (let d = -r; d <= r; d++) {
                    const ii = Math.min(nx - 1, Math.max(0, i + d * dx));
                    const jj = Math.min(nz - 1, Math.max(0, j + d * dz));
                    sum += src[jj * nx + ii];
                }
                out[j * nx + i] = sum / (2 * r + 1);
            }
        }
        return out;
    };
    return pass(pass(field, 1, 0), 0, 1);
}

/** Bilinear read of `width` numbers a node at (x, z), into `out`. */
function sampleAt(ground: BladeGroundGrid, field: Float32Array, width: number, x: number, z: number, out: number[]): void {
    const { nx, nz, step } = ground;
    const fx = Math.min(nx - 1.001, Math.max(0, (x - ground.x0) / step));
    const fz = Math.min(nz - 1.001, Math.max(0, (z - ground.z0) / step));
    const i = Math.floor(fx);
    const j = Math.floor(fz);
    const u = fx - i;
    const v = fz - j;
    const a = (j * nx + i) * width;
    const b = a + width;
    const c = a + nx * width;
    const d = c + width;
    for (let k = 0; k < width; k++) {
        out[k] = (field[a + k] * (1 - u) + field[b + k] * u) * (1 - v) + (field[c + k] * (1 - u) + field[d + k] * u) * v;
    }
}

const byte = (share: number) => Math.round(clamp01(share) * 255);

/** A linear colour channel as a byte of its square root, so the darks keep their steps; the shader squares it back. */
const gammaByte = (linear: number) => byte(Math.sqrt(Math.max(0, linear)));

/** Are all four grid nodes round (x, z) open? */
function cellOpen(ground: BladeGroundGrid, x: number, z: number): boolean {
    const { nx, nz, step, open } = ground;
    const i = Math.min(nx - 2, Math.max(0, Math.floor((x - ground.x0) / step)));
    const j = Math.min(nz - 2, Math.max(0, Math.floor((z - ground.z0) / step)));
    const a = j * nx + i;
    return open[a] + open[a + 1] + open[a + nx] + open[a + nx + 1] === 4;
}

/** What a node's clearance must beat its distance by: more than a `Float32Array`'s rounding of it. */
const CLEARANCE_SLACK = 1e-3;

/**
 * Is there no dirt at (x, z), by the grid? Its nearest node's
 * `dirtClearance` reaches past it (the clearance never moves faster than
 * the point, so the dirt is exactly 0 here). False says only "test it".
 */
function dirtFree(ground: BladeGroundGrid, x: number, z: number): boolean {
    const { nx, nz, step } = ground;
    const i = Math.min(nx - 1, Math.max(0, Math.round((x - ground.x0) / step)));
    const j = Math.min(nz - 1, Math.max(0, Math.round((z - ground.z0) / step)));
    return ground.clearance[j * nx + i] - CLEARANCE_SLACK > Math.hypot(x - (ground.x0 + i * step), z - (ground.z0 + j * step));
}

/** The exact grass-ground test (`grassGround`), skipping the dirt's costly part where the grid proves there is none. */
function onGrassGround(world: CampWorld, ground: BladeGroundGrid, x: number, z: number): boolean {
    return grassGroundBesideDirt(world, x, z) && (dirtFree(ground, x, z) || grassOffDirt(world, x, z));
}

/** How far a blade's root sits under the drawn ground, so its base never shows a gap. */
export const BLADE_SINK = 0.02;

/** The ground mesh's lines and spacing (`buildCampGround`'s `size` and `coarseStep`). */
export type CampBladeMesh = Pick<CampGroundOptions, 'size' | 'coarseStep'>;

/** The index of the last line at or before `v`, kept to a cell. */
function lineBefore(lines: readonly number[], v: number): number {
    let lo = 0;
    let hi = lines.length - 2;
    while (lo < hi) {
        const mid = (lo + hi + 1) >> 1;
        if (lines[mid] <= v) lo = mid;
        else hi = mid - 1;
    }
    return lo;
}

/**
 * The drawn ground's height at a point over `rect`: the same lines
 * (`gridLines`, texel-fine across the camp and `coarseStep` apart round
 * it) and the same two triangles a cell as `buildCampGround`, so a blade
 * roots on what is drawn rather than on the smoother field between the
 * coarse lines.
 */
export function campGroundMeshHeight(world: CampWorld, rect: WorldRect, mesh: CampBladeMesh = CAMP_3D.world): (x: number, z: number) => number {
    const { camp, centre, field } = world;
    const fine = field.texelPx * field.worldPerPx;
    const half = mesh.size / 2;
    const span = (lines: number[], lo: number, hi: number): number[] => {
        const a = lineBefore(lines, lo);
        const b = Math.min(lines.length - 1, lineBefore(lines, hi) + 1);
        return lines.slice(a, b + 1);
    };
    const xs = span(gridLines(centre.x - half, camp.x0, camp.x1, centre.x + half, fine, mesh.coarseStep), rect.x0, rect.x1);
    const zs = span(gridLines(centre.z - half, camp.z0, camp.z1, centre.z + half, fine, mesh.coarseStep), rect.z0, rect.z1);
    const cols = xs.length;
    const h = new Float32Array(cols * zs.length);
    for (let j = 0; j < zs.length; j++) {
        for (let i = 0; i < cols; i++) h[j * cols + i] = world.heightAt(xs[i], zs[j]);
    }
    return (x, z) => {
        const i = lineBefore(xs, x);
        const j = lineBefore(zs, z);
        const u = Math.min(1, Math.max(0, (x - xs[i]) / (xs[i + 1] - xs[i])));
        const v = Math.min(1, Math.max(0, (z - zs[j]) / (zs[j + 1] - zs[j])));
        const a = h[j * cols + i];
        const a1 = h[j * cols + i + 1];
        const b = h[(j + 1) * cols + i];
        const b1 = h[(j + 1) * cols + i + 1];
        // The mesh's two triangles a cell: a → b → a+1 (u + v ≤ 1), then b → b+1 → a+1.
        return u + v <= 1 ? a + (a1 - a) * u + (b - a) * v : b1 + (b - b1) * (1 - u) + (a1 - b1) * (1 - v);
    };
}

/** One point of the blades' ground reading (`CampBladeGround.sample`). */
export interface CampGroundSample {
    /** 1 well inside the lawn, falling to 0 across its edge (a path, the pond, the bank, a keep-out). */
    edge: number;
    /** The ground's colour, linear rgb. */
    readonly colour: number[];
    /** The ground normal's x and z. */
    readonly normal: number[];
    /** The meadow, height-patch, colour-patch and dry-patch noises (`fbm`, about -0.75..0.75). */
    readonly noise: number[];
}

/** A sample to fill. */
export const campGroundSample = (): CampGroundSample => ({ edge: 0, colour: [0, 0, 0], normal: [0, 0], noise: [0, 0, 0, 0] });

/**
 * The camp's ground as the blades read it, made once at the first blade
 * either layer scatters and shared by both: the blades' rect, its grid
 * (`sampleBladeGround`) and the drawn mesh's heights over it.
 */
export class CampBladeGround {
    private reading: { readonly rect: WorldRect; readonly grid: BladeGroundGrid; readonly heightAt: (x: number, z: number) => number } | null = null;

    constructor(
        readonly world: CampWorld,
        readonly keepOut: readonly WorldRect[] = [],
        private readonly mesh: CampBladeMesh = CAMP_3D.world,
    ) {}

    /** Has anything read it yet? Low and the software row never do. */
    get read(): boolean {
        return this.reading !== null;
    }

    get rect(): WorldRect {
        return this.ensure().rect;
    }

    get grid(): BladeGroundGrid {
        return this.ensure().grid;
    }

    heightAt(x: number, z: number): number {
        return this.ensure().heightAt(x, z);
    }

    /**
     * The grid's reading at a point, bilinear, into `out`: what the blades
     * take under each blade, for another plant of the lawn (the ground
     * cover, `camp-3d-ground-cover.ts`) to take the same.
     */
    sample(x: number, z: number, out: CampGroundSample): CampGroundSample {
        const grid = this.grid;
        const one = [0];
        sampleAt(grid, grid.edge, 1, x, z, one);
        out.edge = one[0];
        sampleAt(grid, grid.colour, 3, x, z, out.colour);
        sampleAt(grid, grid.normal, 2, x, z, out.normal);
        sampleAt(grid, grid.noise, 4, x, z, out.noise);
        return out;
    }

    private ensure() {
        if (!this.reading) {
            const rect = bladeRect(this.world);
            this.reading = { rect, grid: sampleBladeGround(this.world, this.keepOut, rect), heightAt: campGroundMeshHeight(this.world, rect, this.mesh) };
        }
        return this.reading;
    }
}

/** A biome's look (`CampBiomeBlades`) over the Forest's (`CAMP_3D.blades`), its colours linear. */
interface BladeLook {
    readonly height: number;
    readonly floor: number;
    readonly tone: { readonly sunlit: readonly [number, number, number]; readonly deep: readonly [number, number, number] };
    readonly dry: { readonly share: number; readonly patch: number };
    readonly kinds: { readonly seed: number; readonly broad: number };
}

function bladeLook(look: CampBiomeBlades = {}): BladeLook {
    const b = CAMP_3D.blades;
    const tone = look.tone ?? b.tone;
    return {
        height: lawnLookHeight(look),
        floor: look.floor ?? b.meadow.floor,
        tone: { sunlit: tone.sunlit, deep: tone.deep },
        dry: look.dry ?? b.dry,
        kinds: look.kinds ?? b.kinds,
    };
}

/** The straw a biome's dry tips and seed heads turn to, linear. */
export function bladeDryColour(look: CampBiomeBlades = {}): THREE.Color {
    return new THREE.Color((look.dry ?? CAMP_3D.blades.dry).colour);
}

export interface CampBladeScatterOptions {
    /** Which draw it fills; absent, the blades. */
    readonly layer?: CampBladeLayer;
    /** The camp's look (`CampBiomeGrass.blades`); absent, the Forest's. */
    readonly look?: CampBiomeBlades;
}

/**
 * One layer's scatter as a seeded STREAM
 * (`mulberry32(hashString('<layer salt>:<seed>'))`, never the gameplay
 * RNG): `fillTo(n)` carries it on to `n` blades, so a setting scatters
 * only what it draws (Low and the software row none, not even the
 * ground's grid), a denser one carries the same stream on, and whatever
 * order the settings come in, blade `i` is the same blade. Each blade lands
 * on the camp and round it (`bladeRect`); its ground (colour, normal, edge,
 * noises) is the grid's and its root the drawn mesh's
 * (`campGroundMeshHeight`). Every blade takes the exact grass-ground
 * test: before its draws in a grid cell with a closed corner, after them
 * in an open one, so a blade dropped there leaves the stream where it was
 * and every other blade is the one it was before the test was exact.
 *
 * - **The blades.** Dense in meadows (`meadow`, a thin patch keeping the
 *   look's `floor`), taller there; short broad lawn or tall thin curling
 *   wisps in `patches`; a share of seed heads (more among the wisps) and
 *   broad leaves (more in the short lawn); coloured toward the look's
 *   sunlit or deep green in `tone` patches, with straw tips at the `dry`
 *   share, more in a dry patch.
 * - **The under-layer.** Full on the camp and `under.falloff.from` round
 *   it, none by `under.falloff.to`; densest where the meadows are thin
 *   (`under.thin`); short, broad, darker (`under.shade`), in the same
 *   colour patches, swaying least.
 */
export class CampBladeScatter implements CampBladeField {
    readonly root: Float32Array;
    readonly shape: Uint8Array;
    readonly colour: Uint8Array;
    readonly ground: Uint8Array;
    readonly kind: Uint8Array;
    readonly layer: CampBladeLayer;
    private filled = 0;
    private tries = 0;
    private readonly rng: () => number;
    private readonly look: BladeLook;

    constructor(
        private readonly reading: CampBladeGround,
        seed: string,
        /** The most it will ever hold: what Ultra draws. */
        readonly max: number,
        options: CampBladeScatterOptions = {},
    ) {
        this.layer = options.layer ?? 'blades';
        this.rng = mulberry32(hashString(`${LAYERS[this.layer].salt}:${seed}`));
        this.look = bladeLook(options.look);
        this.root = new Float32Array(max * 4);
        this.shape = new Uint8Array(max * 4);
        this.colour = new Uint8Array(max * 4);
        this.ground = new Uint8Array(max * 4);
        this.kind = new Uint8Array(max * 4);
    }

    /** Blades scattered so far. */
    get count(): number {
        return this.filled;
    }

    /** Carry the stream on until it holds `n` blades (at most `max`), or its tries run out. Returns the count. */
    fillTo(n: number): number {
        const target = Math.min(n, this.max);
        if (target <= this.filled) return this.filled;
        const { reading, rng, root, shape, colour, ground, kind, look } = this;
        const { world, keepOut } = reading;
        const field = reading.grid;
        const under = this.layer === 'under';
        const config = CAMP_3D.blades;
        const u = config.under;
        const rect = under ? clipRect(reading.rect, bladeRect(world, u.falloff.to)) : reading.rect;
        const falloff = under ? { ...u.falloff, floor: 0 } : config.falloff;
        const { centre } = world;
        const reach2 = CAMP_3D.grass.reach ** 2;
        const { height, jitter, sway } = config;
        const one = [0];
        const rgb = [0, 0, 0];
        const nxz = [0, 0];
        const noise = [0, 0, 0, 0];
        const { sunlit, deep } = look.tone;
        const w = rect.x1 - rect.x0;
        const d = rect.z1 - rect.z0;
        const most = this.max * 12;
        let count = this.filled;
        for (; this.tries < most && count < target; this.tries++) {
            const x = rect.x0 + rng() * w;
            const z = rect.z0 + rng() * d;
            const keep = 1 - (1 - falloff.floor) * smoothstep(falloff.from, falloff.to, world.campDistance(x, z));
            const pick = rng();
            if (pick >= keep) continue;
            sampleAt(field, field.noise, 4, x, z, noise);
            const lush = lawnLush(noise[0]);
            // The blades crowd the meadows; the under-layer fills in between them.
            if (pick >= keep * (under ? 1 - u.thin * lush : look.floor + (1 - look.floor) * lush)) continue;
            if ((x - centre.x) ** 2 + (z - centre.z) ** 2 > reach2) continue;
            sampleAt(field, field.edge, 1, x, z, one);
            const edge = one[0];
            const open = cellOpen(field, x, z);
            if (edge <= 0 || !clearOfKeepOut(keepOut, x, z) || (!open && !onGrassGround(world, field, x, z))) continue;
            const turn = rng() * Math.PI * 2;
            const rHeight = rng();
            const rWidth = rng();
            const rLean = rng();
            const rCurve = rng();
            const rKind = rng();
            const rWarm = rng();
            const rLight = rng();
            const rDry = rng();
            // An open cell's blade is tested after its draws (`GROUND_STEP`).
            if (open && !onGrassGround(world, field, x, z)) continue;
            const k = count * 4;
            root[k] = x;
            root[k + 1] = reading.heightAt(x, z) - BLADE_SINK;
            root[k + 2] = z;
            root[k + 3] = turn;
            const edgeHeight = 0.35 + 0.65 * smoothstep(0.2, 0.85, edge);
            // Short broad lawn in some patches, tall thin wisps in others, the rest between.
            const { short, wisps, height: patch } = lawnPatch(noise[1]);
            let tall: number;
            let widthByte: number;
            let leanByte: number;
            let curveByte: number;
            let seedHead = false;
            let broad = false;
            let swayWeight: number;
            if (under) {
                tall = (u.height.min + u.height.spread * rHeight) * look.height * edgeHeight;
                widthByte = (u.width.min - config.width.min + u.width.spread * rWidth) / config.width.spread;
                leanByte = (u.lean * rLean) / config.lean;
                curveByte = (u.curve * rCurve) / config.curve;
                swayWeight = sway.under;
            } else {
                seedHead = rKind < look.kinds.seed * (0.2 + 2 * wisps);
                broad = !seedHead && rKind > 1 - look.kinds.broad * (0.5 + 2 * short);
                tall = (height.min + height.spread * rHeight) * (1 + config.meadowHeight * lush) * patch * look.height * edgeHeight
                    * (seedHead ? SEED_HEIGHT : broad ? BROAD_HEIGHT : 1);
                // Wisps thinner, the short lawn broader; a seed head's stem thin, a broad leaf wide.
                widthByte = seedHead ? 0.1 + 0.35 * rWidth : broad ? 0.5 + 0.5 * rWidth : rWidth * (1 - 0.4 * wisps) + 0.25 * short;
                // Most stand near upright and a few lean far; the wisps lean and curl most, the short lawn least.
                leanByte = rLean * Math.sqrt(rLean) * (0.7 + 0.6 * wisps - 0.4 * short);
                curveByte = broad ? 0.6 + 0.4 * rCurve : rCurve * (0.65 + 0.35 * wisps - 0.3 * short);
                swayWeight = seedHead ? sway.seed : broad ? sway.broad : sway.blade + (sway.tall - sway.blade) * wisps;
            }
            shape[k] = byte(widthByte);
            shape[k + 1] = byte(tall / BLADE_MAX_HEIGHT);
            shape[k + 2] = byte(leanByte);
            shape[k + 3] = byte(curveByte);
            sampleAt(field, field.colour, 3, x, z, rgb);
            sampleAt(field, field.normal, 2, x, z, nxz);
            // The colour patch: the ground's grass times the look's sunlit or deep factors, by the patch's depth.
            const t = smoothstep(-0.3, 0.3, noise[2]) * 2 - 1;
            const to = t > 0 ? sunlit : deep;
            const by = Math.abs(t);
            // A warm or cool lean (red against blue) and a lightness, per blade.
            const warm = jitter.hue * (rWarm - 0.5) * 4;
            const light = (1 + jitter.light * (rLight - 0.5)) * (under ? u.shade : broad ? BROAD_SHADE : 1);
            colour[k] = gammaByte(rgb[0] * (1 + (to[0] - 1) * by) * (1 + warm) * light);
            colour[k + 1] = gammaByte(rgb[1] * (1 + (to[1] - 1) * by) * light);
            colour[k + 2] = gammaByte(rgb[2] * (1 + (to[2] - 1) * by) * (1 - warm) * light);
            colour[k + 3] = byte(nxz[0] * 0.5 + 0.5);
            ground[k] = gammaByte(rgb[0]);
            ground[k + 1] = gammaByte(rgb[1]);
            ground[k + 2] = gammaByte(rgb[2]);
            ground[k + 3] = byte(nxz[1] * 0.5 + 0.5);
            // A straw tip at the dry share, more in a dry patch (a seed head's spike is straw anyway).
            const dryShare = under ? 0 : look.dry.share + look.dry.patch * smoothstep(0.1, 0.45, noise[3]);
            kind[k] = rDry < dryShare ? byte(0.55 + 0.45 * (rDry / dryShare)) : 0;
            kind[k + 1] = broad ? 255 : 0;
            kind[k + 2] = seedHead ? 255 : 0;
            kind[k + 3] = byte(swayWeight / SWAY_MAX);
            count++;
        }
        this.filled = count;
        return count;
    }
}

function clipRect(a: WorldRect, b: WorldRect): WorldRect {
    return { x0: Math.max(a.x0, b.x0), z0: Math.max(a.z0, b.z0), x1: Math.min(a.x1, b.x1), z1: Math.min(a.z1, b.z1) };
}

/** The whole of one layer's scatter at once, up to `max` blades: the stream's first `max`. */
export function scatterCampBlades(
    world: CampWorld, seed: string, max: number, keepOut: readonly WorldRect[] = [], mesh: CampBladeMesh = CAMP_3D.world,
    options: CampBladeScatterOptions = {},
): CampBladeScatter {
    const scatter = new CampBladeScatter(new CampBladeGround(world, keepOut, mesh), seed, max, options);
    scatter.fillTo(max);
    return scatter;
}

/** One blade's strip: x across (-1..1, 0 at the tip), y up it (0..1); a quad a row and a pointed tip. */
export function bladeStrip(segs: number = CAMP_3D.blades.segs): { readonly position: Float32Array; readonly index: Uint16Array } {
    const position = new Float32Array((segs * 2 + 1) * 3);
    for (let r = 0; r < segs; r++) {
        position.set([-1, r / segs, 0, 1, r / segs, 0], r * 6);
    }
    position.set([0, 1, 0], segs * 6);
    const index: number[] = [];
    for (let r = 0; r < segs - 1; r++) {
        const a = r * 2;
        index.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
    }
    index.push((segs - 1) * 2, (segs - 1) * 2 + 1, segs * 2);
    return { position, index: Uint16Array.from(index) };
}

const f = (n: number) => n.toFixed(4);

// (GLSL notes, kept out of the shipped string:)
// The blade grows from its root along up, bends forward (its face normal)
// by lean·t + curve·t², and the wind pushes its tip down wind by t², times
// its sway weight; the height loses a little of what the bend takes, so a
// bent blade is not longer. Its width tapers to the tip, flared at the
// root; a broad leaf swells to its middle (a sine) and a seed head is a
// thin stem under a spike from half way up. Its normal is the ground's at
// the root, leaning to the face turned to the camera up the blade, and
// rounded across it.
// Past its leader by fade.from..fade.to (along the camera's distance) it
// shrinks to nothing and takes the ground's colour.
function bladeVertex(): { pars: string; body: string } {
    const b = CAMP_3D.blades;
    const w = b.wind;
    const windDir = `vec2(${f(w.dir[0])}, ${f(w.dir[1])})`;
    const windDir3 = `vec3(${f(w.dir[0])}, 0.0, ${f(w.dir[1])})`;
    return {
        pars: /* glsl */ `
attribute vec4 aRoot;
attribute vec4 aShape;
attribute vec4 aColour;
attribute vec4 aGround;
attribute vec4 aKind;
uniform float uTime;
uniform float uWind;
uniform vec3 uFocus;
varying vec3 vBladeColour;
varying vec3 vBladeGround;
varying vec2 vBlade;
varying vec2 vBladeKind;
varying float vBladeFade;
${CAMP_GROUND_NOISE_GLSL}`,
        body: /* glsl */ `
vec3 bgRoot = aRoot.xyz;
vec3 bgSide = vec3(cos(aRoot.w), 0.0, sin(aRoot.w));
vec3 bgFwd = vec3(-bgSide.z, 0.0, bgSide.x);
vec3 bgEye = cameraPosition - bgRoot;
vBladeFade = smoothstep(${f(b.fade.from)}, ${f(b.fade.to)}, length(bgEye) - distance(uFocus, cameraPosition));
float bgT = position.y;
float bgH = aShape.y * ${f(BLADE_MAX_HEIGHT)} * (1.0 - vBladeFade);
float bgBend = (aShape.z * ${f(b.lean)} + aShape.w * ${f(b.curve)} * bgT) * bgT;
float bgGust = campGroundNoise(bgRoot.xz * ${f(w.scale)} - ${windDir} * (uTime * ${f(w.speed)}));
float bgPush = uWind * (bgGust * bgGust * ${f(w.bend)} + sin(uTime * 2.3 + dot(bgRoot.xz, vec2(4.7, 6.1))) * ${f(w.flutter)}) * bgT * bgT * aKind.w * ${f(SWAY_MAX)};
float bgRest = max(1.0 - bgT, 0.0);
float bgTaper = pow(bgRest, 0.6) * (1.0 + ${f(b.flare)} * bgRest * bgRest * bgRest);
float bgLeaf = sin(3.14159 * (0.15 + 0.85 * bgT)) * ${f(BROAD_WIDTH)};
float bgSeed = 0.35 + 0.85 * smoothstep(0.5, 0.75, bgT);
float bgWidth = (${f(b.width.min)} + aShape.x * ${f(b.width.spread)}) * mix(mix(bgTaper, bgLeaf, aKind.y), bgSeed, aKind.z);
vec3 bgAt = bgRoot + bgSide * (position.x * bgWidth) + (bgFwd * bgBend + ${windDir3} * bgPush) * bgH;
bgAt.y += bgH * bgT * (1.0 - 0.4 * (bgBend * bgBend + bgPush * bgPush));
vec3 bgUp = vec3(aColour.w * 2.0 - 1.0, 0.0, aGround.w * 2.0 - 1.0);
bgUp.y = sqrt(max(1.0 - dot(bgUp.xz, bgUp.xz), 0.0));
vec3 objectNormal = normalize(bgUp + (bgFwd * sign(dot(bgFwd, bgEye) + 1e-4) * 0.25 + bgSide * position.x * 0.25) * bgT);
vBlade = position.xy;
vBladeKind = aKind.xz;
vBladeColour = aColour.rgb * aColour.rgb;
vBladeGround = aGround.rgb * aGround.rgb;
`,
    };
}

const FRAGMENT_PARS = /* glsl */ `
uniform vec3 uBladeDry;
varying vec3 vBladeColour;
varying vec3 vBladeGround;
varying vec2 vBlade;
varying vec2 vBladeKind;
varying float vBladeFade;
`;

// (GLSL notes, kept out of the shipped string:)
// Root to tip: the ground's colour at the root, the blade's own darkened
// and desaturated low on it, lit and warmed at the tip, a dry tip turning
// to straw over its top half and a seed head's spike straw, a little
// darker; its edges a little darker than its midrib; far away, the
// ground's colour again.
function bladeColour(): string {
    const b = CAMP_3D.blades;
    return /* glsl */ `
float bgL = dot(vBladeColour, vec3(0.2126, 0.7152, 0.0722));
vec3 bgTip = mix(vBladeColour * vec3(${b.tipWarm.map(f).join(', ')}) * ${f(b.tipLight)}, uBladeDry, vBladeKind.x * smoothstep(0.45, 1.0, vBlade.y));
bgTip = mix(bgTip, uBladeDry * 0.8, vBladeKind.y * smoothstep(0.45, 0.7, vBlade.y));
vec3 bgC = mix(mix(vec3(bgL), vBladeColour, ${f(b.rootSat)}) * ${f(b.rootDark)}, bgTip, smoothstep(0.1, 1.0, vBlade.y));
bgC = mix(vBladeGround, bgC, smoothstep(0.0, 0.3, vBlade.y)) * (1.0 - ${f(b.rib)} * vBlade.x * vBlade.x);
diffuseColor.rgb *= mix(bgC, vBladeGround, vBladeFade);
`;
}

/** Both faces lit by the blade's own normal: no back-face flip, which would turn a ground-leaning normal down. */
const NORMAL_BEGIN = /* glsl */ `
float faceDirection = 1.0;
vec3 normal = normalize(vNormal);
vec3 nonPerturbedNormal = normal;
`;

// (GLSL notes, kept out of the shipped string:)
// The sun (or moon) behind a blade lights it through: after three's light
// loop `directLight` is its last directional light, the camp's one, with
// the shadow map already applied, so a blade in a tree's shadow does not glow.
// `along` is how far up the plant the fragment is, 0..1.
function fieldBackLight(along: string): string {
    return /* glsl */ `
#include <lights_fragment_end>
#if NUM_DIR_LIGHTS > 0
reflectedLight.directDiffuse += directLight.color * diffuseColor.rgb
    * (${f(CAMP_3D.blades.back)} * ${along} * pow(max(dot(normalize(vViewPosition), -directLight.direction), 0.0), 2.0));
#endif
`;
}

/** The anchors in three's Lambert shaders the patch hangs off, for a spec to hold against a three bump. */
export const BLADE_SHADER_ANCHORS = {
    vertex: ['#include <common>', '#include <beginnormal_vertex>', '#include <begin_vertex>'],
    fragment: ['#include <common>', '#include <color_fragment>', '#include <normal_fragment_begin>', '#include <lights_fragment_end>'],
} as const;

/** The blades' own uniform: the straw of a dry tip and a seed head, linear. */
export interface BladeUniforms {
    readonly uBladeDry: THREE.IUniform<THREE.Color>;
}

/** The shader program `onBeforeCompile` hands over: what a patch rewrites. */
export interface LambertShader {
    vertexShader: string;
    fragmentShader: string;
    uniforms: Record<string, THREE.IUniform>;
}

/**
 * A plant drawn on the blades' program (`patchFieldShader`): its own GLSL
 * at the same anchors of three's Lambert (`BLADE_SHADER_ANCHORS`).
 */
export interface FieldShaderParts {
    /** Vertex declarations (its attributes, uniforms and varyings), after three's `common`. */
    readonly vertexPars: string;
    /** In place of `beginnormal_vertex`: builds the plant's vertex, declaring `objectNormal`. */
    readonly vertexBody: string;
    /** The vertex's point the body made: `begin_vertex` becomes `vec3 transformed = <it>;`. */
    readonly transformed: string;
    /** Fragment declarations, after three's `common`. */
    readonly fragmentPars: string;
    /** In place of `color_fragment`: scales `diffuseColor.rgb` by the plant's colour. */
    readonly colour: string;
    /** How far up the plant a fragment is, 0..1: the back-light's share there. */
    readonly backAlong: string;
}

/**
 * Three's Lambert program as a field plant's: the blades', and the ground
 * cover's (`camp-3d-ground-cover.ts`), so the sun, the sky's light by time
 * of day, the fog, the shadow map, both faces lit by the plant's own
 * normal and the back-light through it are one program's, the same for both.
 */
export function patchFieldShader(shader: LambertShader, uniforms: Record<string, THREE.IUniform>, parts: FieldShaderParts): void {
    Object.assign(shader.uniforms, uniforms);
    shader.vertexShader = shader.vertexShader
        .replace('#include <common>', `#include <common>\n${parts.vertexPars}`)
        .replace('#include <beginnormal_vertex>', parts.vertexBody)
        .replace('#include <begin_vertex>', `vec3 transformed = ${parts.transformed};`);
    shader.fragmentShader = shader.fragmentShader
        .replace('#include <common>', `#include <common>\n${parts.fragmentPars}`)
        .replace('#include <color_fragment>', parts.colour)
        .replace('#include <normal_fragment_begin>', NORMAL_BEGIN)
        .replace('#include <lights_fragment_end>', fieldBackLight(parts.backAlong));
}

/** Three's Lambert program as the blades' (`onBeforeCompile`'s body, exported for its spec). */
export function patchBladeShader(
    shader: LambertShader,
    uniforms: Pick<FoliageUniforms, 'uTime' | 'uWind' | 'uFocus'>,
    blade: BladeUniforms = { uBladeDry: { value: bladeDryColour() } },
): void {
    const vertex = bladeVertex();
    patchFieldShader(shader, { uTime: uniforms.uTime, uWind: uniforms.uWind, uFocus: uniforms.uFocus, uBladeDry: blade.uBladeDry }, {
        vertexPars: vertex.pars, vertexBody: vertex.body, transformed: 'bgAt',
        fragmentPars: FRAGMENT_PARS, colour: bladeColour(), backAlong: 'vBlade.y',
    });
}

/** The blades' material: Lambert, both faces, patched; both layers draw on it, one program. */
export function bladeGrassMaterial(uniforms: FoliageUniforms, blade?: BladeUniforms): THREE.MeshLambertMaterial {
    const material = new THREE.MeshLambertMaterial({ side: THREE.DoubleSide });
    material.onBeforeCompile = shader => patchBladeShader(shader, uniforms, blade);
    material.customProgramCacheKey = () => 'camp-blades';
    return material;
}

export interface CampBladeGrassOptions {
    /** What the scatter is seeded from: the camp (its terrain id). */
    readonly seed: string;
    /** Multiplies both layers' counts (`CAMP_3D.blades.count`, `under.count`): the camp's share, or a spec's sliver. */
    readonly share?: number;
    /** Ground nothing grows on (`campCoverKeepOut`). */
    readonly keepOut?: readonly WorldRect[];
    /** The ground mesh the blades root on; absent, `CAMP_3D.world`'s. */
    readonly mesh?: CampBladeMesh;
    /** The camp's look (`CampBiomeGrass.blades`); absent, the Forest's. */
    readonly look?: CampBiomeBlades;
}

/** One layer's draw: its scatter, its mesh and the attributes it uploads. */
class BladeDraw {
    readonly mesh: THREE.Mesh<THREE.InstancedBufferGeometry, THREE.MeshLambertMaterial>;
    private readonly attributes: readonly THREE.InstancedBufferAttribute[];

    constructor(readonly scatter: CampBladeScatter, material: THREE.MeshLambertMaterial, readonly triangles: number) {
        const strip = bladeStrip(LAYERS[scatter.layer].segs);
        const geometry = new THREE.InstancedBufferGeometry();
        geometry.setAttribute('position', new THREE.BufferAttribute(strip.position, 3));
        // Never read (the shader makes each blade's normal), but three flat-shades
        // a Lambert geometry with no normal, and that drops the varying the blade's lives in.
        geometry.setAttribute('normal', new THREE.BufferAttribute(new Float32Array(strip.position.length), 3));
        geometry.setIndex(new THREE.BufferAttribute(strip.index, 1));
        const { root, shape, colour, ground, kind } = scatter;
        // At least one blade's room, so the buffers exist for a camp with none.
        const room = (array: Float32Array | Uint8Array) => (array.length > 0 ? array : new (array.constructor as Uint8ArrayConstructor)(4));
        this.attributes = [
            new THREE.InstancedBufferAttribute(room(root), 4),
            new THREE.InstancedBufferAttribute(room(shape), 4, true),
            new THREE.InstancedBufferAttribute(room(colour), 4, true),
            new THREE.InstancedBufferAttribute(room(ground), 4, true),
            new THREE.InstancedBufferAttribute(room(kind), 4, true),
        ];
        ['aRoot', 'aShape', 'aColour', 'aGround', 'aKind'].forEach((name, i) => geometry.setAttribute(name, this.attributes[i]));
        geometry.instanceCount = 0;
        this.mesh = new THREE.Mesh(geometry, material);
        this.mesh.name = scatter.layer === 'blades' ? 'camp-3d-grass:blades' : 'camp-3d-grass:under';
        this.mesh.castShadow = false;
        this.mesh.receiveShadow = true;
        // The blades span the whole valley, and the strip's own box is not theirs.
        this.mesh.frustumCulled = false;
        this.mesh.visible = false;
    }

    /** Draw `want` blades, scattering on to them first and uploading only what is new. */
    show(want: number): void {
        const from = this.scatter.count;
        const to = this.scatter.fillTo(want);
        if (to > from) {
            for (const attribute of this.attributes) {
                // The first upload sends the whole buffer; after it, only what was scattered since.
                attribute.clearUpdateRanges();
                attribute.addUpdateRange(from * 4, (to - from) * 4);
                attribute.needsUpdate = true;
            }
        }
        const drawn = Math.min(want, to);
        this.mesh.geometry.instanceCount = drawn;
        this.mesh.visible = drawn > 0;
    }

    get count(): number {
        return this.mesh.visible ? this.mesh.geometry.instanceCount : 0;
    }
}

export class CampBladeGrass implements CampLawn {
    /** `camp-3d-grass`, holding the two draws `camp-3d-grass:blades` and `camp-3d-grass:under`. */
    readonly group = new THREE.Group();
    /** The blades' draw, and the under-layer's. */
    readonly mesh: THREE.Mesh<THREE.InstancedBufferGeometry, THREE.MeshLambertMaterial>;
    readonly underMesh: THREE.Mesh<THREE.InstancedBufferGeometry, THREE.MeshLambertMaterial>;
    readonly meshes: readonly THREE.Mesh[];
    readonly scatter: CampBladeScatter;
    readonly under: CampBladeScatter;
    /** Their one ground reading, made at the first blade either scatters. */
    readonly reading: CampBladeGround;
    private readonly draws: readonly BladeDraw[];
    private readonly material: THREE.MeshLambertMaterial;

    constructor(world: CampWorld, uniforms: FoliageUniforms, options: CampBladeGrassOptions) {
        // A camp with no grass (the Snow's share 0) scatters none, not one.
        const max = (count: number, part: number) => {
            const share = (options.share ?? 1) * part;
            return share > 0 ? Math.max(1, Math.round(count * share)) : 0;
        };
        this.reading = new CampBladeGround(world, options.keepOut, options.mesh);
        this.scatter = new CampBladeScatter(this.reading, options.seed, max(CAMP_3D.blades.count, 1), { layer: 'blades', look: options.look });
        this.under = new CampBladeScatter(this.reading, options.seed, max(CAMP_3D.blades.under.count, options.look?.under ?? 1), { layer: 'under', look: options.look });
        this.material = bladeGrassMaterial(uniforms, { uBladeDry: { value: bladeDryColour(options.look) } });
        this.draws = [new BladeDraw(this.scatter, this.material, BLADE_TRIANGLES), new BladeDraw(this.under, this.material, UNDER_TRIANGLES)];
        [this.mesh, this.underMesh] = this.draws.map(draw => draw.mesh);
        this.meshes = [this.mesh, this.underMesh];
        this.group.name = 'camp-3d-grass';
        this.group.add(...this.meshes);
    }

    /** Draw at a setting: each layer's share of its `max`, scattering on to it first, or none on Light. */
    applyGraphics(settings: Pick<GraphicsSettings, 'foliageDensity'>): void {
        const shown = campGrassShown(settings);
        for (const draw of this.draws) draw.show(shown ? Math.floor(draw.scatter.max * settings.foliageDensity) : 0);
    }

    /** Blades drawn now, both layers. */
    get count(): number {
        return this.draws.reduce((sum, draw) => sum + draw.count, 0);
    }

    /** Blades drawn now per layer: the blades, the under-layer. */
    get counts(): readonly [number, number] {
        return [this.draws[0].count, this.draws[1].count];
    }

    /** Blades scattered so far, both layers: the densest setting asked for yet. */
    get scattered(): number {
        return this.scatter.count + this.under.count;
    }

    /** Triangles drawn now. */
    get triangles(): number {
        return this.draws.reduce((sum, draw) => sum + draw.count * draw.triangles, 0);
    }

    dispose(): void {
        this.group.removeFromParent();
        for (const mesh of this.meshes) mesh.geometry.dispose();
        this.material.dispose();
    }
}
