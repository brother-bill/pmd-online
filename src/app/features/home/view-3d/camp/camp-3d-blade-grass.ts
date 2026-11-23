import { hashString, mulberry32 } from '@singularity/pmd-contracts';
import * as THREE from 'three';

import type { CampBiomeGrass } from '../../config/camp-biome.config';
import { CAMP_3D } from '../../config/camp-3d.config';
import type { GraphicsSettings } from '../../../../shared/lib/graphics/graphics-settings';
import { clearOfKeepOut } from './camp-3d-foliage';
import { campGrassShown, grassGround, grassGroundBesideDirt, grassOffDirt, type CampLawn } from './camp-3d-grass';
import { CAMP_GROUND_NOISE_GLSL, gridLines, type CampGroundOptions } from './camp-3d-ground';
import type { FoliageUniforms } from './camp-3d-materials';
import { fbm, smoothstep } from './camp-noise';
import type { CampWorld, WorldRect } from './camp-world';

/**
 * The blade lawn (owner 2026-11-23: "I simply don't like the way it looks
 * at all", pointing at spacejack/terra): single thin blades in place of the
 * tufts, `CAMP_3D.blades`. The idea is terra's (one blade instanced many
 * times, built in the vertex shader from per-blade numbers, shaded from a
 * dark root to a lit tip over the ground's own colour); the code is ours.
 *
 * - **One draw.** A `Mesh` on an `InstancedBufferGeometry`: the base is one
 *   strip (`bladeStrip`: x across the blade, -1..1, and y up it, 0..1,
 *   rows of two and a pointed tip), and each blade is four attributes:
 *   `aRoot` (its root, world, and its turn), `aShape` (width, height, lean
 *   and curve, a byte each), `aColour` and `aGround` (the blade's colour
 *   and the ground's under it, square-root bytes, with the ground's normal's x
 *   and z in their fourth).
 * - **Where and which.** `scatterCampBlades`: seeded from the camp, never
 *   the gameplay RNG, on grass ground clear of every keep-out (`grassGround`,
 *   `campCoverKeepOut`), denser in meadows, full on
 *   the camp and round it, thinning out where the camera never looks.
 *   The ground's colour, normal and edge are read off a grid
 *   (`sampleBladeGround`) rather than per blade: a blade near a path, the
 *   pond or a keep-out grows shorter, so the lawn thins into it.
 * - **When.** `campGrassShown`: a setting draws the first
 *   `foliageDensity` share of the scatter from `grass.fromDensity` up, and
 *   none below it (Low and the software row).
 * - **Shader.** Three's Lambert with `onBeforeCompile` (`patchBladeShader`),
 *   so the sun and the sky's light by time of day, the fog and the sun's
 *   shadow map stay three's own. Blade normals lean to the ground's, so a
 *   blade is lit as the ground beside it is. The wind is value noise
 *   scrolling across the field, times `uWind` (Reduce Motion's 0 holds it).
 *
 * It casts no shadow and is kept from the AO pass, as the tufts were.
 */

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
}

/** The tallest blade: the shape byte's 255 is this high. */
export const BLADE_MAX_HEIGHT = (CAMP_3D.blades.height.min + CAMP_3D.blades.height.spread) * (1 + CAMP_3D.blades.meadowHeight);

/** Triangles a blade: a quad a row and the tip. */
export const BLADE_TRIANGLES = 2 * CAMP_3D.blades.segs - 1;

/**
 * The ground under the scatter, every `step` units over the rect the blades
 * may grow in: open (grass ground, clear of every keep-out) or not, that
 * box-blurred over `CAMP_3D.blades.edge` (1 well inside the lawn, falling
 * to 0 across its edge), and its colour and normal.
 */
interface BladeGround {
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
}

/**
 * The grid the blades read their ground from, world units a cell. Its
 * diagonal (0.35) is narrower than any strip of dirt (a trail's is 0.6 or
 * more across), so a strip that crosses a cell covers one of its corners:
 * a cell whose four corners are open has no dirt in it, and only a blade
 * in a cell with a closed corner needs the dirt's costly test. The pond's,
 * the pools', the bank's and the drop's edges follow the heightmap's own
 * texels, finer than the grid, so every blade takes their cheap test
 * (`grassGroundBesideDirt`; `camp-3d-cover.spec.ts` holds every blade of
 * every real camp to the whole rule, and caught a pool's shore and specks
 * of bank slipping between the nodes when they were the grid's too).
 */
const GROUND_STEP = 0.25;

/** The rect the blades may grow in: the camp and `falloff.to` round it, within `grass.reach` of its centre. */
function bladeRect(world: CampWorld): WorldRect {
    const { reach } = CAMP_3D.grass;
    const pad = CAMP_3D.blades.falloff.to;
    const { camp, centre } = world;
    return {
        x0: Math.max(camp.x0 - pad, centre.x - reach), z0: Math.max(camp.z0 - pad, centre.z - reach),
        x1: Math.min(camp.x1 + pad, centre.x + reach), z1: Math.min(camp.z1 + pad, centre.z + reach),
    };
}

function sampleBladeGround(world: CampWorld, keepOut: readonly WorldRect[], rect: WorldRect): BladeGround {
    const step = GROUND_STEP;
    const x0 = rect.x0 - step;
    const z0 = rect.z0 - step;
    const nx = Math.ceil((rect.x1 - rect.x0) / step) + 3;
    const nz = Math.ceil((rect.z1 - rect.z0) / step) + 3;
    const height = new Float32Array(nx * nz);
    const open = new Float32Array(nx * nz);
    for (let j = 0; j < nz; j++) {
        for (let i = 0; i < nx; i++) {
            const x = x0 + i * step;
            const z = z0 + j * step;
            height[j * nx + i] = world.heightAt(x, z);
            open[j * nx + i] = grassGround(world, x, z) && clearOfKeepOut(keepOut, x, z) ? 1 : 0;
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
    return { x0, z0, nx, nz, step, open, edge, colour, normal };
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
function sampleAt(ground: BladeGround, field: Float32Array, width: number, x: number, z: number, out: number[]): void {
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

const byte = (share: number) => Math.round(Math.min(1, Math.max(0, share)) * 255);

/** A linear colour channel as a byte of its square root, so the darks keep their steps; the shader squares it back. */
const gammaByte = (linear: number) => byte(Math.sqrt(Math.max(0, linear)));

/** Are all four grid nodes round (x, z) open? */
function cellOpen(ground: BladeGround, x: number, z: number): boolean {
    const { nx, nz, step, open } = ground;
    const i = Math.min(nx - 2, Math.max(0, Math.floor((x - ground.x0) / step)));
    const j = Math.min(nz - 2, Math.max(0, Math.floor((z - ground.z0) / step)));
    const a = j * nx + i;
    return open[a] + open[a + 1] + open[a + nx] + open[a + nx + 1] === 4;
}

/** How far a blade's root sits under the drawn ground, so its base never shows a gap. */
export const BLADE_SINK = 0.02;

/**
 * A camp's own blades (`CampBiomeGrass`): `height` multiplies every blade's
 * (a uniform, so the scatter is the same blade for blade), and `tint` leans
 * each blade's own color from the ground's grass toward a hex by an amount;
 * the root keeps the ground's color either way. Absent, the Forest's: none.
 */
export type CampBladeLook = Pick<CampBiomeGrass, 'height' | 'tint'>;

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

/** The blade scatter's reading of the ground, made at its first blade. */
interface BladeScatterGround {
    readonly rect: WorldRect;
    readonly field: BladeGround;
    readonly groundAt: (x: number, z: number) => number;
}

/**
 * The scatter as a seeded STREAM (`mulberry32(hashString('camp-3d-blades:<seed>'))`,
 * never the gameplay RNG): `fillTo(n)` carries it on to `n` blades, so a
 * setting scatters only what it draws (Low and the software row none, not
 * even the ground's grid), a denser one carries the same stream on, and
 * whatever order the settings come in, blade `i` is the same blade. Each
 * blade lands on the camp and round it (`bladeRect`); its ground (colour,
 * normal, edge) is the grid's (`sampleBladeGround`) and its root the drawn
 * mesh's (`campGroundMeshHeight`); the dirt's test runs only in a grid
 * cell with a closed corner, the rest of grass ground's for every blade.
 */
export class CampBladeScatter implements CampBladeField {
    readonly root: Float32Array;
    readonly shape: Uint8Array;
    readonly colour: Uint8Array;
    readonly ground: Uint8Array;
    private filled = 0;
    private tries = 0;
    private readonly rng: () => number;
    private reading: BladeScatterGround | null = null;
    /** The camp's tint, linear, and how far a blade leans to it. */
    private readonly tint: { readonly colour: THREE.Color; readonly amount: number } | null;

    constructor(
        private readonly world: CampWorld,
        seed: string,
        /** The most it will ever hold: what Ultra draws. */
        readonly max: number,
        private readonly keepOut: readonly WorldRect[] = [],
        private readonly mesh: CampBladeMesh = CAMP_3D.world,
        look: CampBladeLook = {},
    ) {
        this.rng = mulberry32(hashString(`camp-3d-blades:${seed}`));
        this.tint = look.tint ? { colour: new THREE.Color(look.tint.colour), amount: look.tint.amount } : null;
        this.root = new Float32Array(max * 4);
        this.shape = new Uint8Array(max * 4);
        this.colour = new Uint8Array(max * 4);
        this.ground = new Uint8Array(max * 4);
    }

    /** Blades scattered so far. */
    get count(): number {
        return this.filled;
    }

    /** Carry the stream on until it holds `n` blades (at most `max`), or its tries run out. Returns the count. */
    fillTo(n: number): number {
        const target = Math.min(n, this.max);
        if (target <= this.filled) return this.filled;
        const { world, keepOut, rng, root, shape, colour, ground } = this;
        const reading = this.reading ??= this.readGround();
        const { rect, field, groundAt } = reading;
        const config = CAMP_3D.blades;
        const { centre } = world;
        const reach2 = CAMP_3D.grass.reach ** 2;
        const { meadow, falloff, jitter, height } = config;
        const one = [0];
        const rgb = [0, 0, 0];
        const nxz = [0, 0];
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
            const lush = smoothstep(-0.3, 0.3, fbm((x - centre.x) * meadow.scale + 7, (z - centre.z) * meadow.scale, 2));
            if (pick >= keep * (meadow.floor + (1 - meadow.floor) * lush)) continue;
            if ((x - centre.x) ** 2 + (z - centre.z) ** 2 > reach2) continue;
            sampleAt(field, field.edge, 1, x, z, one);
            const edge = one[0];
            if (edge <= 0 || !clearOfKeepOut(keepOut, x, z) || !grassGroundBesideDirt(world, x, z)) continue;
            if (!cellOpen(field, x, z) && !grassOffDirt(world, x, z)) continue;
            const k = count * 4;
            root[k] = x;
            root[k + 1] = groundAt(x, z) - BLADE_SINK;
            root[k + 2] = z;
            root[k + 3] = rng() * Math.PI * 2;
            const tall = (height.min + height.spread * rng()) * (1 + config.meadowHeight * lush) * (0.35 + 0.65 * smoothstep(0.2, 0.85, edge));
            shape[k] = byte(rng());
            shape[k + 1] = byte(tall / BLADE_MAX_HEIGHT);
            shape[k + 2] = byte(rng());
            shape[k + 3] = byte(rng());
            sampleAt(field, field.colour, 3, x, z, rgb);
            sampleAt(field, field.normal, 2, x, z, nxz);
            // The camp's tint, then a warm or cool lean (red against blue) and a lightness.
            const t = this.tint?.amount ?? 0;
            const r = t > 0 ? rgb[0] + (this.tint!.colour.r - rgb[0]) * t : rgb[0];
            const g = t > 0 ? rgb[1] + (this.tint!.colour.g - rgb[1]) * t : rgb[1];
            const bl = t > 0 ? rgb[2] + (this.tint!.colour.b - rgb[2]) * t : rgb[2];
            const warm = jitter.hue * (rng() - 0.5) * 4;
            const light = 1 + jitter.light * (rng() - 0.5);
            colour[k] = gammaByte(r * (1 + warm) * light);
            colour[k + 1] = gammaByte(g * light);
            colour[k + 2] = gammaByte(bl * (1 - warm) * light);
            colour[k + 3] = byte(nxz[0] * 0.5 + 0.5);
            ground[k] = gammaByte(rgb[0]);
            ground[k + 1] = gammaByte(rgb[1]);
            ground[k + 2] = gammaByte(rgb[2]);
            ground[k + 3] = byte(nxz[1] * 0.5 + 0.5);
            count++;
        }
        this.filled = count;
        return count;
    }

    private readGround(): BladeScatterGround {
        const rect = bladeRect(this.world);
        return { rect, field: sampleBladeGround(this.world, this.keepOut, rect), groundAt: campGroundMeshHeight(this.world, rect, this.mesh) };
    }
}

/** The whole scatter at once, up to `max` blades: the stream's first `max`. */
export function scatterCampBlades(
    world: CampWorld, seed: string, max: number, keepOut: readonly WorldRect[] = [], mesh: CampBladeMesh = CAMP_3D.world,
    look: CampBladeLook = {},
): CampBladeField {
    const scatter = new CampBladeScatter(world, seed, max, keepOut, mesh, look);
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
// by lean·t + curve·t², and the wind pushes its tip down wind by t²; the
// height loses a little of what the bend takes, so a bent blade is not
// longer. Its normal is the ground's at the root, leaning to the face
// turned to the camera up the blade, and rounded across it.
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
uniform float uTime;
uniform float uWind;
uniform vec3 uFocus;
uniform float uBladeHeight;
varying vec3 vBladeColour;
varying vec3 vBladeGround;
varying vec2 vBlade;
varying float vBladeFade;
${CAMP_GROUND_NOISE_GLSL}`,
        body: /* glsl */ `
vec3 bgRoot = aRoot.xyz;
vec3 bgSide = vec3(cos(aRoot.w), 0.0, sin(aRoot.w));
vec3 bgFwd = vec3(-bgSide.z, 0.0, bgSide.x);
vec3 bgEye = cameraPosition - bgRoot;
vBladeFade = smoothstep(${f(b.fade.from)}, ${f(b.fade.to)}, length(bgEye) - distance(uFocus, cameraPosition));
float bgT = position.y;
float bgH = aShape.y * ${f(BLADE_MAX_HEIGHT)} * uBladeHeight * (1.0 - vBladeFade);
float bgBend = (aShape.z * ${f(b.lean)} + aShape.w * ${f(b.curve)} * bgT) * bgT;
float bgGust = campGroundNoise(bgRoot.xz * ${f(w.scale)} - ${windDir} * (uTime * ${f(w.speed)}));
float bgPush = uWind * (bgGust * bgGust * ${f(w.bend)} + sin(uTime * 2.3 + dot(bgRoot.xz, vec2(4.7, 6.1))) * ${f(w.flutter)}) * bgT * bgT;
vec3 bgAt = bgRoot + bgSide * (position.x * (${f(b.width.min)} + aShape.x * ${f(b.width.spread)}) * pow(max(1.0 - bgT, 0.0), 0.6))
    + (bgFwd * bgBend + ${windDir3} * bgPush) * bgH;
bgAt.y += bgH * bgT * (1.0 - 0.4 * (bgBend * bgBend + bgPush * bgPush));
vec3 bgUp = vec3(aColour.w * 2.0 - 1.0, 0.0, aGround.w * 2.0 - 1.0);
bgUp.y = sqrt(max(1.0 - dot(bgUp.xz, bgUp.xz), 0.0));
vec3 objectNormal = normalize(bgUp + (bgFwd * sign(dot(bgFwd, bgEye) + 1e-4) * 0.25 + bgSide * position.x * 0.25) * bgT);
vBlade = position.xy;
vBladeColour = aColour.rgb * aColour.rgb;
vBladeGround = aGround.rgb * aGround.rgb;
`,
    };
}

const FRAGMENT_PARS = /* glsl */ `
varying vec3 vBladeColour;
varying vec3 vBladeGround;
varying vec2 vBlade;
varying float vBladeFade;
`;

// (GLSL notes, kept out of the shipped string:)
// Root to tip: the ground's colour at the root, the blade's own darkened
// and desaturated low on it, lit and warmed at the tip; its edges a little
// darker than its midrib; far away, the ground's colour again.
function bladeColour(): string {
    const b = CAMP_3D.blades;
    return /* glsl */ `
float bgL = dot(vBladeColour, vec3(0.2126, 0.7152, 0.0722));
vec3 bgC = mix(mix(vec3(bgL), vBladeColour, ${f(b.rootSat)}) * ${f(b.rootDark)},
    vBladeColour * vec3(${b.tipWarm.map(f).join(', ')}) * ${f(b.tipLight)}, smoothstep(0.1, 1.0, vBlade.y));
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
function bladeBackLight(): string {
    return /* glsl */ `
#include <lights_fragment_end>
#if NUM_DIR_LIGHTS > 0
reflectedLight.directDiffuse += directLight.color * diffuseColor.rgb
    * (${f(CAMP_3D.blades.back)} * vBlade.y * pow(max(dot(normalize(vViewPosition), -directLight.direction), 0.0), 2.0));
#endif
`;
}

/** The anchors in three's Lambert shaders the patch hangs off, for a spec to hold against a three bump. */
export const BLADE_SHADER_ANCHORS = {
    vertex: ['#include <common>', '#include <beginnormal_vertex>', '#include <begin_vertex>'],
    fragment: ['#include <common>', '#include <color_fragment>', '#include <normal_fragment_begin>', '#include <lights_fragment_end>'],
} as const;

/** Three's Lambert program as the blades' (`onBeforeCompile`'s body, exported for its spec). */
export function patchBladeShader(
    shader: { vertexShader: string; fragmentShader: string; uniforms: Record<string, THREE.IUniform> },
    uniforms: Pick<FoliageUniforms, 'uTime' | 'uWind' | 'uFocus'>,
    height = 1,
): void {
    Object.assign(shader.uniforms, { uTime: uniforms.uTime, uWind: uniforms.uWind, uFocus: uniforms.uFocus, uBladeHeight: { value: height } });
    const vertex = bladeVertex();
    shader.vertexShader = shader.vertexShader
        .replace('#include <common>', `#include <common>\n${vertex.pars}`)
        .replace('#include <beginnormal_vertex>', vertex.body)
        .replace('#include <begin_vertex>', 'vec3 transformed = bgAt;');
    shader.fragmentShader = shader.fragmentShader
        .replace('#include <common>', `#include <common>\n${FRAGMENT_PARS}`)
        .replace('#include <color_fragment>', bladeColour())
        .replace('#include <normal_fragment_begin>', NORMAL_BEGIN)
        .replace('#include <lights_fragment_end>', bladeBackLight());
}

/** The blades' material: Lambert, both faces, patched; `height` a camp's own (`CampBladeLook`), one program for every camp. */
export function bladeGrassMaterial(uniforms: FoliageUniforms, height = 1): THREE.MeshLambertMaterial {
    const material = new THREE.MeshLambertMaterial({ side: THREE.DoubleSide });
    material.onBeforeCompile = shader => patchBladeShader(shader, uniforms, height);
    material.customProgramCacheKey = () => 'camp-blades';
    return material;
}

export interface CampBladeGrassOptions {
    /** What the scatter is seeded from: the camp (its terrain id). */
    readonly seed: string;
    /** Multiplies `CAMP_3D.blades.count`: a spec builds a sliver. */
    readonly share?: number;
    /** Ground nothing grows on (`campCoverKeepOut`). */
    readonly keepOut?: readonly WorldRect[];
    /** The ground mesh the blades root on; absent, `CAMP_3D.world`'s. */
    readonly mesh?: CampBladeMesh;
    /** The camp's own height and tint (`CampBiomeGrass`); absent, the Forest's. */
    readonly look?: CampBladeLook;
}

export class CampBladeGrass implements CampLawn {
    /** `camp-3d-grass`, holding the one draw `camp-3d-grass:blades`. */
    readonly group = new THREE.Group();
    readonly mesh: THREE.Mesh<THREE.InstancedBufferGeometry, THREE.MeshLambertMaterial>;
    readonly meshes: readonly THREE.Mesh[];
    readonly scatter: CampBladeScatter;
    private readonly attributes: readonly THREE.InstancedBufferAttribute[];

    constructor(world: CampWorld, uniforms: FoliageUniforms, options: CampBladeGrassOptions) {
        const share = options.share ?? 1;
        const max = share > 0 ? Math.max(1, Math.round(CAMP_3D.blades.count * share)) : 0;
        this.scatter = new CampBladeScatter(world, options.seed, max, options.keepOut, options.mesh, options.look);
        const strip = bladeStrip();
        const geometry = new THREE.InstancedBufferGeometry();
        geometry.setAttribute('position', new THREE.BufferAttribute(strip.position, 3));
        // Never read (the shader makes each blade's normal), but three flat-shades
        // a Lambert geometry with no normal, and that drops the varying the blade's lives in.
        geometry.setAttribute('normal', new THREE.BufferAttribute(new Float32Array(strip.position.length), 3));
        geometry.setIndex(new THREE.BufferAttribute(strip.index, 1));
        const { root, shape, colour, ground } = this.scatter;
        // At least one blade's room, so the buffers exist for a camp with none.
        const room = (array: Float32Array | Uint8Array) => (array.length > 0 ? array : new (array.constructor as Uint8ArrayConstructor)(4));
        this.attributes = [
            new THREE.InstancedBufferAttribute(room(root), 4),
            new THREE.InstancedBufferAttribute(room(shape), 4, true),
            new THREE.InstancedBufferAttribute(room(colour), 4, true),
            new THREE.InstancedBufferAttribute(room(ground), 4, true),
        ];
        ['aRoot', 'aShape', 'aColour', 'aGround'].forEach((name, i) => geometry.setAttribute(name, this.attributes[i]));
        geometry.instanceCount = 0;
        this.mesh = new THREE.Mesh(geometry, bladeGrassMaterial(uniforms, options.look?.height ?? 1));
        this.mesh.name = 'camp-3d-grass:blades';
        this.mesh.castShadow = false;
        this.mesh.receiveShadow = true;
        // The blades span the whole valley, and the strip's own box is not theirs.
        this.mesh.frustumCulled = false;
        this.mesh.visible = false;
        this.meshes = [this.mesh];
        this.group.name = 'camp-3d-grass';
        this.group.add(this.mesh);
    }

    /** Draw at a setting: its share of `max`, scattering on to it first, or none on Light. */
    applyGraphics(settings: Pick<GraphicsSettings, 'foliageDensity'>): void {
        const want = campGrassShown(settings) ? Math.floor(this.scatter.max * settings.foliageDensity) : 0;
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

    /** Blades drawn now. */
    get count(): number {
        return this.mesh.visible ? this.mesh.geometry.instanceCount : 0;
    }

    /** Blades scattered so far: the densest setting asked for yet. */
    get scattered(): number {
        return this.scatter.count;
    }

    /** Triangles drawn now. */
    get triangles(): number {
        return this.count * BLADE_TRIANGLES;
    }

    dispose(): void {
        this.group.removeFromParent();
        this.mesh.geometry.dispose();
        this.mesh.material.dispose();
    }
}
