import { hashString, mulberry32 } from '@singularity/pmd-contracts';
import * as THREE from 'three';

import { CAMP_3D } from '../../config/camp-3d.config';
import {
    CAMP_GROUND_COVER, FOREST_GROUND_COVER_LOOK, GROUND_COVER_MAX_LIFT, GROUND_COVER_MAX_SIZE, groundCoverLook, type GroundCoverLook,
} from '../../config/camp-ground-cover.config';
import type { GraphicsSettings } from '../../../../shared/lib/graphics/graphics-settings';
import { clamp01 } from '../../../../shared/lib/util/clamp';
import { patchFieldShader, SWAY_MAX, type FieldShaderParts, type LambertShader } from './camp-3d-field-shader';
import { clearOfKeepOut } from './camp-3d-foliage';
import { grassGround, grassOffDirt, type CampLawn } from './camp-3d-grass';
import { lawnLush, type CampGroundSample } from './camp-3d-lawn-height';
import { LAWN_GROWN, type FoliageUniforms } from './camp-3d-materials';
import { smoothstep } from './camp-noise';
import { CAMP_GROUND_NOISE_GLSL } from './camp-noise-glsl';
import type { CampWorld, WorldRect } from './camp-world';

/**
 * The ground cover under and beside the blade lawn (#4818, owner: "we
 * should have more shader like foliage to go with the grass"): clover
 * rosettes, small fern fronds, wildflower specks and leaf litter, built
 * the way the blades are (`camp-3d-blade-grass.ts`). Its numbers are
 * `CAMP_GROUND_COVER` (`camp-ground-cover.config.ts`), and each camp's look
 * over them its row (`CAMP_GROUND_COVER_ROWS`, `groundCoverLook`).
 *
 * - **Two draws, one material.** Each a `Mesh` on an
 *   `InstancedBufferGeometry` of leaf cards (`coverCards`: x across, -1..1,
 *   y along, 0..1, z the card's index), the same five attributes a plant
 *   as a blade (`aRoot`, `aShape`, `aColour`, `aGround`, `aKind`). An
 *   instance's `aKind` picks what its cards make: the low draw's three
 *   cards are a clover's three heart leaves or one to three fallen leaves;
 *   the tall draw's five are a fern's fronds, or a speck's stem and four
 *   petals. The outline (a heart, a pointed leaf, a frond's pinnae, a
 *   round petal) is cut in the fragment shader.
 * - **Where.** Off the lawn's own ground reading (`CampBladeGround`: its
 *   colour, normal, edge and noises, and the drawn mesh's heights), seeded
 *   from the camp in streams of its own (`camp-3d-ground-cover:<draw>:<seed>`),
 *   so no blade moves; clear of every keep-out, within the lawn's reach.
 *   Clover on grass ground where the lawn's patches are short, specks in
 *   the meadows (sparse), ferns toward the wood's edge, and litter on the
 *   tree bank, the wood's floor and at its edge (`CampWoodField`).
 * - **When.** From `CAMP_GROUND_COVER.fromDensity` (the lawn's), the first
 *   `foliageDensity` share of each draw; none below it (Low and the
 *   software row), which never fetch this chunk.
 * - **Shader.** The blades' patched Lambert (`patchFieldShader`): three's
 *   lights, fog, shadow map and the time of day's light, the back-light,
 *   the field wind (`CAMP_3D.blades.wind`, times `uWind`: Reduce Motion's 0
 *   holds it) and the blades' distance fade (`CAMP_3D.blades.fade`).
 *
 * It casts no shadow and is kept from the AO pass, as the blades are.
 */

/**
 * What the cover reads of the lawn's ground: `CampBladeGround`, by its
 * shape. Written here rather than imported, because the blades' chunk asks
 * for this one (`campLawn`), and a type import back would close a cycle
 * (`scripts/check-import-cycles.mjs` counts type imports too).
 */
export interface CampCoverGround {
    readonly world: CampWorld;
    readonly keepOut: readonly WorldRect[];
    /** The rect the lawn may grow in. */
    readonly rect: WorldRect;
    /** Has anything read it yet? */
    readonly read: boolean;
    /** The drawn ground mesh's height at a point. */
    heightAt(x: number, z: number): number;
    sample(x: number, z: number, out: CampGroundSample): CampGroundSample;
}

/** The lawn the cover grows beside (`CampBladeGrass`), by its shape: a lawn with its ground reading. */
export interface CampCoveredGrass extends CampLawn {
    readonly reading: CampCoverGround;
}

/** The four plants, by `aKind.x` (a byte of index / 3). */
export const GROUND_COVER_KINDS = ['clover', 'litter', 'fern', 'speck'] as const;
export type GroundCoverKind = (typeof GROUND_COVER_KINDS)[number];

/** The two draws: the low one (clover, litter) and the tall one (ferns, specks). */
export type GroundCoverDraw = 'low' | 'tall';

/** Each draw's two kinds, in the order a point's pick tries them. */
export const DRAW_KINDS: Readonly<Record<GroundCoverDraw, readonly [GroundCoverKind, GroundCoverKind]>> = {
    low: ['clover', 'litter'],
    tall: ['fern', 'speck'],
};

/** Triangles a card of `rows` rows: a quad between each two. */
export const cardTriangles = (rows: number) => 2 * (rows - 1);

/** Triangles an instance of each draw: its cards' every quad, whatever its kind shows. */
export const GROUND_COVER_TRIANGLES: Readonly<Record<GroundCoverDraw, number>> = {
    low: CAMP_GROUND_COVER.low.leaves * cardTriangles(CAMP_GROUND_COVER.low.rows),
    tall: CAMP_GROUND_COVER.tall.leaves * cardTriangles(CAMP_GROUND_COVER.tall.rows),
};

/** Does a setting draw the ground cover? From `CAMP_GROUND_COVER.fromDensity` of foliage density up. */
export function campGroundCoverShown(settings: Pick<GraphicsSettings, 'foliageDensity'>): boolean {
    return settings.foliageDensity >= CAMP_GROUND_COVER.fromDensity;
}

/** One draw's leaf cards: `leaves` cards of `rows` rows, two vertices a row (x -1 and 1), y up the card, z its index. */
export function coverCards(leaves: number, rows: number): { readonly position: Float32Array; readonly index: Uint16Array } {
    const position = new Float32Array(leaves * rows * 2 * 3);
    const index: number[] = [];
    for (let leaf = 0; leaf < leaves; leaf++) {
        for (let r = 0; r < rows; r++) {
            const v = (leaf * rows + r) * 2;
            position.set([-1, r / (rows - 1), leaf, 1, r / (rows - 1), leaf], v * 3);
            if (r < rows - 1) index.push(v, v + 1, v + 2, v + 1, v + 3, v + 2);
        }
    }
    return { position, index: Uint16Array.from(index) };
}

/**
 * A yes-or-no reading of the ground every `step` over the lawn's rect,
 * box-blurred over `reach`: 0 far from where it holds, about a half at its
 * edge, 1 well inside.
 */
class CampGroundField {
    private readonly x0: number;
    private readonly z0: number;
    private readonly nx: number;
    private readonly nz: number;
    private readonly field: Float32Array;

    constructor(rect: WorldRect, private readonly step: number, reach: number, holds: (x: number, z: number) => boolean) {
        this.x0 = rect.x0 - step;
        this.z0 = rect.z0 - step;
        this.nx = Math.ceil((rect.x1 - rect.x0) / step) + 3;
        this.nz = Math.ceil((rect.z1 - rect.z0) / step) + 3;
        const raw = new Float32Array(this.nx * this.nz);
        for (let j = 0; j < this.nz; j++) {
            for (let i = 0; i < this.nx; i++) raw[j * this.nx + i] = holds(this.x0 + i * step, this.z0 + j * step) ? 1 : 0;
        }
        this.field = boxBlur(raw, this.nx, this.nz, Math.max(1, Math.round(reach / step)));
    }

    /** The field at a point, bilinear, 0..1. */
    at(x: number, z: number): number {
        const { nx, nz, step, field } = this;
        const fx = Math.min(nx - 1.001, Math.max(0, (x - this.x0) / step));
        const fz = Math.min(nz - 1.001, Math.max(0, (z - this.z0) / step));
        const i = Math.floor(fx);
        const j = Math.floor(fz);
        const u = fx - i;
        const v = fz - j;
        const a = j * nx + i;
        return (field[a] * (1 - u) + field[a + 1] * u) * (1 - v) + (field[a + nx] * (1 - u) + field[a + nx + 1] * u) * v;
    }
}

/**
 * The wood as the ground cover reads it: 1 on the tree bank
 * (`CampWorld.onBank`) and past `wood.from` off the camp's edge, where the
 * trees stand, 0 elsewhere, every `wood.step` over the lawn's rect, then
 * box-blurred over `wood.reach`. So it is 0 deep in the lawn, about a half
 * at the wood's edge and 1 inside the wood.
 */
export class CampWoodField extends CampGroundField {
    constructor(world: Pick<CampWorld, 'onBank' | 'campDistance'>, rect: WorldRect) {
        const { from, step, reach } = CAMP_GROUND_COVER.wood;
        super(rect, step, reach, (x, z) => world.onBank(x, z) || world.campDistance(x, z) > from);
    }
}

/**
 * The camp's water as the specks read it (a look's `speck.water`): 1 where
 * the ground lies under any of its water's surface (`CampWorld.waters`), on
 * the wood's grid, blurred over `within`. About a half at the water's edge,
 * fading to 0 `within` off it.
 */
export class CampWaterField extends CampGroundField {
    constructor(world: Pick<CampWorld, 'waters' | 'heightAt'>, rect: WorldRect, within: number) {
        super(rect, CAMP_GROUND_COVER.wood.step, within, (x, z) => world.waters.some(({ rect: r, waterY }) =>
            x >= r.x && x <= r.x + r.w && z >= r.z && z <= r.z + r.h && world.heightAt(x, z) < waterY));
    }
}

/** How near the water a point reads (`CampWaterField`'s about a half at the edge, 0 `within` off it): 0..1. */
export const nearWater = (field: number) => smoothstep(0.02, 0.3, field);

/** A box blur of radius `r` cells, both ways (edges clamped). */
function boxBlur(field: Float32Array, nx: number, nz: number, r: number): Float32Array {
    const pass = (src: Float32Array, dx: number, dz: number): Float32Array => {
        const out = new Float32Array(nx * nz);
        for (let j = 0; j < nz; j++) {
            for (let i = 0; i < nx; i++) {
                let sum = 0;
                for (let d = -r; d <= r; d++) {
                    sum += src[Math.min(nz - 1, Math.max(0, j + d * dz)) * nx + Math.min(nx - 1, Math.max(0, i + d * dx))];
                }
                out[j * nx + i] = sum / (2 * r + 1);
            }
        }
        return out;
    };
    return pass(pass(field, 1, 0), 0, 1);
}

const byte = (share: number) => Math.round(clamp01(share) * 255);

/** A linear colour channel as a byte of its square root, as the blades keep theirs; the shader squares it back. */
const gammaByte = (linear: number) => byte(Math.sqrt(Math.max(0, linear)));

const linear = (hexes: readonly number[]) => hexes.map(hex => new THREE.Color(hex));

/**
 * How likely a point takes each kind, by its ground: `wood` the wood
 * field, `edge` the lawn's edge, `patch` its height-patch noise, `lush` its meadow,
 * `offCamp` how far off the camp's edge it is, `water` how near the water (`nearWater`, 0 where the look reads none).
 * Each is the kind's `share` at most, by the camp's `look` (the Forest's by default).
 */
export function groundCoverWeight(
    kind: GroundCoverKind,
    at: { readonly wood: number; readonly edge: number; readonly patch: number; readonly lush: number; readonly offCamp: number; readonly water?: number },
    c: GroundCoverLook = FOREST_GROUND_COVER_LOOK,
): number {
    const offWood = 1 - smoothstep(0.2, 0.5, at.wood);
    const inLawn = smoothstep(0.2, 0.6, at.edge);
    switch (kind) {
        case 'clover':
            return c.clover.share * (c.clover.floor + (1 - c.clover.floor) * smoothstep(c.clover.patch.from, c.clover.patch.to, at.patch)) * offWood * inLawn;
        case 'litter':
            // In the wood and at its edge, or anywhere in the open lawn by `lawn`.
            return at.offCamp > c.litter.offCamp ? 0 : Math.max(c.litter.share * smoothstep(c.litter.edge.from, c.litter.edge.to, at.wood), c.litter.lawn * offWood * inLawn);
        case 'fern':
            return c.fern.share * smoothstep(c.fern.band.rise[0], c.fern.band.rise[1], at.wood) * (1 - smoothstep(c.fern.band.fall[0], c.fern.band.fall[1], at.wood));
        case 'speck':
            // In the meadows, and by the water where the look grows them there.
            return c.speck.share * at.lush * offWood * inLawn + (at.water ? c.speck.water.share * at.water : 0);
    }
}

/**
 * The ground a kind may stand on: grass ground (`grassGround`) for every
 * kind but the litter, which lies on the tree bank too, so needs only to be
 * off the dirt, out of the water and above any drop.
 */
function standsOn(kind: GroundCoverKind, world: CampWorld, x: number, z: number): boolean {
    if (kind !== 'litter') return grassGround(world, x, z);
    return grassOffDirt(world, x, z) && world.pondField(x, z) > 1.12 && world.fallAt(x, z) === 0;
}

/** The cards a kind shows: a clover's three, one to three fallen leaves, three to five fronds, a stem and four petals. */
function cardsOf(kind: GroundCoverKind, r: number): number {
    switch (kind) {
        case 'clover':
            return 3;
        case 'litter':
            return 1 + Math.min(2, Math.floor(r * 3));
        case 'fern':
            return 3 + Math.min(2, Math.floor(r * 3));
        case 'speck':
            return 5;
    }
}

/**
 * One draw's scatter as a seeded STREAM, the blades' way
 * (`CampBladeScatter`): `fillTo(n)` carries it on to `n` plants, so a
 * setting scatters only what it draws and a denser one carries the same
 * stream on. Each point lands on the camp and round it (the lawn's rect,
 * thinning out by `falloff`), within the lawn's reach and clear of every
 * keep-out; its kind is picked by its ground (`groundCoverWeight`, by the
 * camp's `look`), and then it must stand on that kind's ground (`standsOn`).
 */
export class CampGroundCoverScatter {
    readonly root: Float32Array;
    readonly shape: Uint8Array;
    readonly colour: Uint8Array;
    readonly ground: Uint8Array;
    readonly kind: Uint8Array;
    private filled = 0;
    private tries = 0;
    private readonly rng: () => number;
    /** The litter's colours and the specks' heads, linear. */
    private readonly litterColours: readonly THREE.Color[];
    private readonly speckHeads: readonly THREE.Color[];

    constructor(
        private readonly reading: CampCoverGround,
        private readonly wood: () => CampWoodField,
        /** The water's field, where the look's specks grow by it (`speck.water.share`); otherwise never read. */
        private readonly water: () => CampWaterField | null,
        seed: string,
        readonly draw: GroundCoverDraw,
        /** The most it will ever hold: what Ultra draws. */
        readonly max: number,
        /** The camp's look (`groundCoverLook`). */
        readonly look: GroundCoverLook = FOREST_GROUND_COVER_LOOK,
    ) {
        this.litterColours = linear(look.litter.colours);
        this.speckHeads = linear(look.speck.heads);
        this.rng = mulberry32(hashString(`camp-3d-ground-cover:${draw}:${seed}`));
        this.root = new Float32Array(max * 4);
        this.shape = new Uint8Array(max * 4);
        this.colour = new Uint8Array(max * 4);
        this.ground = new Uint8Array(max * 4);
        this.kind = new Uint8Array(max * 4);
    }

    get count(): number {
        return this.filled;
    }

    /** Which kind plant `i` is. */
    kindOf(i: number): GroundCoverKind {
        return GROUND_COVER_KINDS[Math.round((this.kind[i * 4] / 255) * 3)];
    }

    /** Carry the stream on until it holds `n` plants (at most `max`), or its tries run out. Returns the count. */
    fillTo(n: number): number {
        const target = Math.min(n, this.max);
        if (target <= this.filled) return this.filled;
        const { reading, rng, root, shape, colour, ground, kind, look: l, litterColours, speckHeads } = this;
        const { world, keepOut } = reading;
        const wood = this.wood();
        const water = this.draw === 'tall' ? this.water() : null;
        const rect = reading.rect;
        const c = CAMP_GROUND_COVER;
        const [first, second] = DRAW_KINDS[this.draw];
        const { centre } = world;
        const reach2 = CAMP_3D.grass.reach ** 2;
        const sample: CampGroundSample = { edge: 0, colour: [0, 0, 0], normal: [0, 0], noise: [0, 0, 0, 0] };
        const at = { wood: 0, edge: 0, patch: 0, lush: 0, offCamp: 0, water: 0 };
        const tint = new THREE.Color();
        const w = rect.x1 - rect.x0;
        const d = rect.z1 - rect.z0;
        const most = this.max * 60;
        let count = this.filled;
        for (; this.tries < most && count < target; this.tries++) {
            const x = rect.x0 + rng() * w;
            const z = rect.z0 + rng() * d;
            const offCamp = world.campDistance(x, z);
            const keep = 1 - smoothstep(c.falloff.from, c.falloff.to, offCamp);
            const pick = rng();
            if (pick >= keep) continue;
            if ((x - centre.x) ** 2 + (z - centre.z) ** 2 > reach2 || !clearOfKeepOut(keepOut, x, z)) continue;
            reading.sample(x, z, sample);
            at.wood = wood.at(x, z);
            at.offCamp = offCamp;
            at.edge = sample.edge;
            at.patch = sample.noise[1];
            at.lush = lawnLush(sample.noise[0]);
            at.water = water ? nearWater(water.at(x, z)) : 0;
            const rKind = rng();
            const a = groundCoverWeight(first, at, l);
            const which = rKind < a ? first : rKind < a + groundCoverWeight(second, at, l) ? second : null;
            if (!which || !standsOn(which, world, x, z)) continue;
            const turn = rng() * Math.PI * 2;
            const rSize = rng();
            const rLift = rng();
            const rPitch = rng();
            const rCurl = rng();
            const rLight = rng();
            const rColour = rng();
            const rSeed = rng();
            const rCards = rng();
            const k = count * 4;
            root[k] = x;
            root[k + 1] = reading.heightAt(x, z) - c.sink;
            root[k + 2] = z;
            root[k + 3] = turn;
            const look = l[which];
            const size = look.size.min + look.size.spread * rSize;
            const lift = 'lift' in look ? look.lift.min + look.lift.spread * rLift : 0;
            shape[k] = byte(size / GROUND_COVER_MAX_SIZE);
            // A fallen leaf has no stalk: its byte is how narrow it lies instead (0 a leaf, toward 1 a straw).
            shape[k + 1] = which === 'litter' ? byte(l.litter.narrow) : byte(lift / GROUND_COVER_MAX_LIFT);
            shape[k + 2] = byte(rPitch);
            shape[k + 3] = byte(rCurl);
            const [gr, gg, gb] = sample.colour;
            const light = 1 + look.jitter * (rLight - 0.5);
            if (which === 'litter') {
                const brown = litterColours[Math.min(litterColours.length - 1, Math.floor(rColour * litterColours.length))];
                tint.setRGB(gr, gg, gb).lerp(brown, 1 - l.litter.ground).multiplyScalar(light);
            } else if (which === 'speck') {
                tint.copy(speckHeads[Math.min(speckHeads.length - 1, Math.floor(rColour * speckHeads.length))]).multiplyScalar(light);
            } else {
                const f = l[which].tint;
                tint.setRGB(gr * f[0] * light, gg * f[1] * light, gb * f[2] * light);
            }
            colour[k] = gammaByte(tint.r);
            colour[k + 1] = gammaByte(tint.g);
            colour[k + 2] = gammaByte(tint.b);
            colour[k + 3] = byte(sample.normal[0] * 0.5 + 0.5);
            ground[k] = gammaByte(gr);
            ground[k + 1] = gammaByte(gg);
            ground[k + 2] = gammaByte(gb);
            ground[k + 3] = byte(sample.normal[1] * 0.5 + 0.5);
            kind[k] = byte(GROUND_COVER_KINDS.indexOf(which) / 3);
            kind[k + 1] = byte(look.sway / SWAY_MAX);
            kind[k + 2] = byte(rSeed);
            kind[k + 3] = byte(cardsOf(which, rCards) / 5);
            count++;
        }
        this.filled = count;
        return count;
    }
}

const f = (n: number) => n.toFixed(4);

/** How high up a plant its wind reads full: the tallest fern's top, about. */
const WIND_HEIGHT = 0.3;

// (GLSL notes, kept out of the shipped string:)
// Each card is laid out from its plant's root by kind. A clover's three
// heart leaves fan out flat atop a short stalk, tipped up a little and
// drooping at their tips; fallen leaves lie apart round the root, each a
// little higher than the last, curling up at the tip and the edges, and
// narrower by its narrow byte (the lift byte, which a leaf has no use for); a
// fern's fronds rise from the root and arch over (a rise and an arch,
// integrated along the frond); a speck is a thin stem turned to the camera
// and four petals at its top. Cards past the plant's count shrink to
// nothing, and every card shrinks past its leader by the blades' fade.
// The field wind pushes each vertex down wind as the blades' tips, by how
// high up the plant it is, squared, times the plant's sway weight.
// The normal leans from the ground's to the card's face.
function coverVertex(): { pars: string; body: string } {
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
uniform vec4 uGrow;
varying vec3 vCoverColour;
varying vec3 vCoverGround;
varying vec2 vCover;
varying float vCoverKind;
varying float vCoverLeaf;
varying float vCoverUp;
varying float vCoverFade;
${CAMP_GROUND_NOISE_GLSL}
float gcHash(vec2 p) {
    p = fract(p * vec2(123.34, 456.21));
    p += dot(p, p + 45.32);
    return fract(p.x * p.y);
}
`,
        body: /* glsl */ `
vec3 gcRoot = aRoot.xyz;
vec3 gcEye = cameraPosition - gcRoot;
vCoverFade = smoothstep(${f(b.fade.from)}, ${f(b.fade.to)}, length(gcEye) - distance(uFocus, cameraPosition));
float gcKind = floor(aKind.x * 3.0 + 0.5);
float gcLeaf = floor(position.z + 0.5);
float gcT = position.y;
float gcX = position.x;
float gcClover = 1.0 - step(0.5, gcKind);
float gcLitter = step(0.5, gcKind) * (1.0 - step(1.5, gcKind));
float gcFern = step(1.5, gcKind) * (1.0 - step(2.5, gcKind));
float gcSpeck = step(2.5, gcKind);
float gcCount = floor(aKind.w * 5.0 + 0.5);
float gcShown = step(gcLeaf + 0.5, gcCount) * (1.0 - vCoverFade) * clamp((uGrow.z - distance(gcRoot.xz, uGrow.xy)) / uGrow.w, 0.0, 1.0);
float gcRand = gcHash(vec2(aKind.z * 255.0 + gcLeaf * 17.0, gcLeaf * 3.1 + 0.7));
float gcSize = aShape.x * ${f(GROUND_COVER_MAX_SIZE)} * gcShown;
float gcLift = aShape.y * ${f(GROUND_COVER_MAX_LIFT)} * (1.0 - vCoverFade);
float gcSlots = max(gcCount - gcSpeck, 1.0);
float gcA = aRoot.w + (gcLeaf - gcSpeck) * 6.28318 / gcSlots + (gcRand - 0.5) * mix(0.5, 6.28318, gcLitter);
vec3 gcDir = vec3(cos(gcA), 0.0, sin(gcA));
vec3 gcSide = vec3(-gcDir.z, 0.0, gcDir.x);
float gcB = aRoot.w + gcLeaf * 2.4;
vec3 gcBase = gcRoot + gcLitter * (vec3(cos(gcB), 0.0, sin(gcB)) * (gcSize * 0.7 * gcRand) + vec3(0.0, 0.004 * (gcLeaf + 1.0), 0.0));
gcBase.y += (gcClover + gcSpeck) * gcLift;
float gcLen = gcSize * mix(1.0, 0.75 + 0.5 * gcRand, gcFern + gcLitter);
float gcRise = mix(mix(0.15 + 0.35 * aShape.z, 0.02 + 0.08 * aShape.z, gcLitter), 0.75 + 0.45 * aShape.z, gcFern);
float gcArch = gcFern * (1.1 + aShape.w);
float gcH = gcLen * (gcT * cos(gcRise) + 0.5 * gcArch * gcT * gcT * sin(gcRise));
float gcV = gcLen * (gcT * sin(gcRise) - 0.5 * gcArch * gcT * gcT * cos(gcRise));
gcV += gcLen * aShape.w * (gcLitter * (0.35 * gcT * gcT * gcT + 0.2 * gcX * gcX) - gcClover * 0.25 * gcT * gcT);
float gcW = gcLen * mix(mix(0.5, 0.32 * (1.0 - aShape.y), gcLitter), 0.2, gcFern);
vec3 gcAt = gcBase + gcDir * gcH + vec3(0.0, gcV, 0.0) + gcSide * (gcX * gcW);
float gcStem = gcSpeck * (1.0 - step(0.5, gcLeaf));
vec3 gcEyeSide = normalize(vec3(-gcEye.z, 0.0, gcEye.x) + vec3(1e-4, 0.0, 0.0));
gcAt = mix(gcAt, gcRoot + vec3(0.0, gcT * gcLift, 0.0) + gcEyeSide * (gcX * 0.0035 * gcShown), gcStem);
float gcUp = clamp((gcAt.y - gcRoot.y) / ${f(WIND_HEIGHT)}, 0.0, 1.0);
float gcGust = campGroundNoise(gcRoot.xz * ${f(w.scale)} - ${windDir} * (uTime * ${f(w.speed)}));
float gcPush = uWind * (gcGust * gcGust * ${f(w.bend)} + sin(uTime * 2.3 + dot(gcRoot.xz, vec2(4.7, 6.1))) * ${f(w.flutter)}) * gcUp * gcUp * aKind.y * ${f(SWAY_MAX)};
gcAt += ${windDir3} * (gcPush * ${f(WIND_HEIGHT)});
vec3 gcUpN = vec3(aColour.w * 2.0 - 1.0, 0.0, aGround.w * 2.0 - 1.0);
gcUpN.y = sqrt(max(1.0 - dot(gcUpN.xz, gcUpN.xz), 0.0));
vec3 gcFace = vec3(-gcDir.x * sin(gcRise), cos(gcRise), -gcDir.z * sin(gcRise));
vec3 objectNormal = normalize(mix(mix(gcUpN, gcFace, 0.5) + gcSide * (gcX * 0.2), gcUpN, gcStem));
vCover = vec2(gcX, gcT);
vCoverKind = gcKind + gcStem;
vCoverLeaf = gcRand;
vCoverUp = gcUp;
vCoverColour = mix(aColour.rgb * aColour.rgb, aGround.rgb * aGround.rgb * 0.75, gcStem);
vCoverGround = aGround.rgb * aGround.rgb;
`,
    };
}

const FRAGMENT_PARS = /* glsl */ `
varying vec3 vCoverColour;
varying vec3 vCoverGround;
varying vec2 vCover;
varying float vCoverKind;
varying float vCoverLeaf;
varying float vCoverUp;
varying float vCoverFade;
`;

// (GLSL notes, kept out of the shipped string:)
// Each card's outline, cut by kind (0 clover, 1 litter, 2 fern, 3 a
// speck's petal, 4 its stem): a heart (two round lobes and a wedge to the
// stalk), a pointed leaf, a frond's rachis and slanted pinnae tapering to
// its tip, a round petal, the stem whole. Then its colour: darker toward
// the stalk, a fallen leaf's midrib and edges darker, each card a little
// lighter or darker than the next; far away, the ground's colour.
// The color reads the card's own x and y inside their range (`gcAxIn`,
// `gcTIn`, `shared/lib/three/varying-domain.ts`): a stem keeps every
// fragment, and under the post chain's MSAA a sample on a card a fraction
// of a pixel wide is shaded at the pixel's center, past the card. The cut
// keeps reading them as they are, so an outline is where it was.
const COVER_COLOUR = /* glsl */ `
float gcK = floor(vCoverKind + 0.5);
float gcAx = abs(vCover.x);
float gcT = vCover.y;
float gcHeart = max(step(length(vec2(gcAx - 0.48, gcT - 0.56)), 0.44), step(gcAx, 0.9 * gcT) * step(gcT, 0.56));
float gcLeafShape = step(gcAx, sin(3.14159 * clamp(gcT, 0.0, 1.0)) * (1.0 - 0.25 * gcT));
float gcFrond = step(gcAx, clamp(1.1 - gcT, 0.0, 1.0) * clamp(gcT * 6.0, 0.0, 1.0)) * max(step(gcAx, 0.12), step(fract(gcT * 7.0 + gcAx * 0.9), 0.62));
float gcPetal = step(length(vec2(vCover.x, gcT * 2.0 - 1.0)), 1.0);
float gcKeep = gcK < 0.5 ? gcHeart : gcK < 1.5 ? gcLeafShape : gcK < 2.5 ? gcFrond : gcK < 3.5 ? gcPetal : 1.0;
if (gcKeep < 0.5) discard;
float gcAxIn = min(gcAx, 1.0);
float gcTIn = clamp(gcT, 0.0, 1.0);
vec3 gcC = vCoverColour * (0.85 + 0.3 * vCoverLeaf);
gcC *= gcK < 0.5 || (gcK > 1.5 && gcK < 2.5) ? mix(0.72, 1.08, gcTIn) : 1.0;
gcC *= gcK > 0.5 && gcK < 1.5 ? (1.0 - 0.25 * step(gcAx, 0.08)) * (1.0 - 0.2 * gcAxIn * gcAxIn) : 1.0;
gcC *= gcK > 3.5 ? mix(0.7, 1.0, gcTIn) : 1.0;
diffuseColor.rgb *= mix(gcC, vCoverGround, vCoverFade);
`;

/** The ground cover's program: the blades' patched Lambert (`patchFieldShader`, `camp-3d-field-shader.ts`) with its own plants (`onBeforeCompile`'s body, exported for its spec). */
export function patchGroundCoverShader(shader: LambertShader, uniforms: Pick<FoliageUniforms, 'uTime' | 'uWind' | 'uFocus'> & Partial<Pick<FoliageUniforms, 'uGrow'>>): void {
    const vertex = coverVertex();
    const parts: FieldShaderParts = {
        vertexPars: vertex.pars, vertexBody: vertex.body, transformed: 'gcAt',
        fragmentPars: FRAGMENT_PARS, colour: COVER_COLOUR, backAlong: 'clamp(vCoverUp, 0.0, 1.0)',
    };
    const uGrow = uniforms.uGrow ?? { value: new THREE.Vector4(0, 0, LAWN_GROWN, 1) };
    patchFieldShader(shader, { uTime: uniforms.uTime, uWind: uniforms.uWind, uFocus: uniforms.uFocus, uGrow }, parts);
}

/** The ground cover's material: Lambert, both faces, patched; both draws on it, one program. */
export function groundCoverMaterial(uniforms: FoliageUniforms): THREE.MeshLambertMaterial {
    const material = new THREE.MeshLambertMaterial({ side: THREE.DoubleSide });
    material.onBeforeCompile = shader => patchGroundCoverShader(shader, uniforms);
    material.customProgramCacheKey = () => 'camp-ground-cover';
    return material;
}

export interface CampGroundCoverOptions {
    /** What the scatter is seeded from: the camp (its terrain id), whose look it grows (`groundCoverLook`). */
    readonly seed: string;
    /** The look instead of the camp's own: a season's, or a spec's. */
    readonly look?: GroundCoverLook;
    /** Multiplies both draws' counts: the camp's share, or a spec's sliver. */
    readonly share?: number;
}

/** One draw: its scatter, its mesh and the attributes it uploads. */
class CoverDraw {
    readonly mesh: THREE.Mesh<THREE.InstancedBufferGeometry, THREE.MeshLambertMaterial>;
    private readonly attributes: readonly THREE.InstancedBufferAttribute[];

    constructor(readonly scatter: CampGroundCoverScatter, material: THREE.MeshLambertMaterial) {
        const { leaves, rows } = CAMP_GROUND_COVER[scatter.draw];
        const cards = coverCards(leaves, rows);
        const geometry = new THREE.InstancedBufferGeometry();
        geometry.setAttribute('position', new THREE.BufferAttribute(cards.position, 3));
        // Never read (the shader makes each card's normal), but three flat-shades a Lambert
        // geometry with no normal, and that drops the varying the card's lives in (the blades' bug).
        geometry.setAttribute('normal', new THREE.BufferAttribute(new Float32Array(cards.position.length), 3));
        geometry.setIndex(new THREE.BufferAttribute(cards.index, 1));
        const { root, shape, colour, ground, kind } = scatter;
        // At least one plant's room, so the buffers exist for a camp with none.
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
        this.mesh.name = `camp-3d-ground-cover:${scatter.draw}`;
        this.mesh.castShadow = false;
        this.mesh.receiveShadow = true;
        // The plants span the lawn, and the cards' own box is not theirs.
        this.mesh.frustumCulled = false;
        this.mesh.visible = false;
    }

    /** Draw `want` plants, scattering on to them first and uploading only what is new. */
    show(want: number): void {
        const from = this.scatter.count;
        const to = this.scatter.fillTo(want);
        if (to > from) {
            for (const attribute of this.attributes) {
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

    get triangles(): number {
        return this.count * GROUND_COVER_TRIANGLES[this.scatter.draw];
    }
}

/**
 * The camp's ground cover: two draws on one material, on the lawn's own
 * ground reading (`CampBladeGrass.reading`), its own meshes and triangles
 * (never in the lawn's). A `CampLawn`, so the scene holds it as it holds
 * the lawn (`CampLazyLawn`, its own chunk).
 */
export class CampGroundCover implements CampLawn {
    /** `camp-3d-ground-cover`, holding `camp-3d-ground-cover:low` and `camp-3d-ground-cover:tall`. */
    readonly group = new THREE.Group();
    readonly meshes: readonly THREE.Mesh<THREE.InstancedBufferGeometry, THREE.MeshLambertMaterial>[];
    readonly low: CampGroundCoverScatter;
    readonly tall: CampGroundCoverScatter;
    /** The look it grows: the camp's (`groundCoverLook`), or the options'. */
    readonly look: GroundCoverLook;
    private readonly draws: readonly CoverDraw[];
    private readonly material: THREE.MeshLambertMaterial;
    private woodField: CampWoodField | null = null;
    private waterField: CampWaterField | null = null;

    constructor(readonly reading: CampCoverGround, uniforms: FoliageUniforms, options: CampGroundCoverOptions) {
        const share = options.share ?? 1;
        const look = options.look ?? groundCoverLook(options.seed);
        this.look = look;
        // A draw the camp grows none of holds none; any other at least one plant's room.
        const max = (count: number, of: number) => (share > 0 && of > 0 ? Math.max(1, Math.round(count * share * Math.min(1, of))) : 0);
        // The wood is read at the first plant either draw scatters: Low and the software row never do.
        const wood = () => (this.woodField ??= new CampWoodField(reading.world, reading.rect));
        // The water only where the look grows specks by it, and the camp has some.
        const water = () => (look.speck.water.share > 0 && reading.world.waters.length > 0
            ? (this.waterField ??= new CampWaterField(reading.world, reading.rect, look.speck.water.within))
            : null);
        this.low = new CampGroundCoverScatter(reading, wood, water, options.seed, 'low', max(CAMP_GROUND_COVER.low.count, look.draws.low), look);
        this.tall = new CampGroundCoverScatter(reading, wood, water, options.seed, 'tall', max(CAMP_GROUND_COVER.tall.count, look.draws.tall), look);
        this.material = groundCoverMaterial(uniforms);
        this.draws = [new CoverDraw(this.low, this.material), new CoverDraw(this.tall, this.material)];
        this.meshes = this.draws.map(draw => draw.mesh);
        this.group.name = 'camp-3d-ground-cover';
        this.group.add(...this.meshes);
    }

    /** Has anything read the wood yet? Low and the software row never do. */
    get read(): boolean {
        return this.woodField !== null;
    }

    /** Draw at a setting: each draw's share of its `max`, scattering on to it first, or none below `fromDensity`. */
    applyGraphics(settings: Pick<GraphicsSettings, 'foliageDensity'>): void {
        const shown = campGroundCoverShown(settings);
        for (const draw of this.draws) draw.show(shown ? Math.floor(draw.scatter.max * settings.foliageDensity) : 0);
    }

    /** Plants drawn now, both draws. */
    get count(): number {
        return this.draws.reduce((sum, draw) => sum + draw.count, 0);
    }

    /** Plants drawn now per draw: the low one, the tall one. */
    get counts(): readonly [number, number] {
        return [this.draws[0].count, this.draws[1].count];
    }

    /** Plants drawn now per kind. */
    kindCounts(): Record<GroundCoverKind, number> {
        const out: Record<GroundCoverKind, number> = { clover: 0, litter: 0, fern: 0, speck: 0 };
        for (const draw of this.draws) {
            for (let i = 0; i < draw.count; i++) out[draw.scatter.kindOf(i)]++;
        }
        return out;
    }

    /** Triangles drawn now. */
    get triangles(): number {
        return this.draws.reduce((sum, draw) => sum + draw.triangles, 0);
    }

    dispose(): void {
        this.group.removeFromParent();
        for (const mesh of this.meshes) mesh.geometry.dispose();
        this.material.dispose();
    }
}

/**
 * The lawn with its ground cover beside it: what the blades' chunk hands
 * the scene's lawn loader where the camp's row is on
 * (`CAMP_GROUND_COVER_ROWS`, `camp-3d-blade-grass.ts`'s `campLawn`). The blades
 * are `CampBladeGrass` as ever, with their own meshes, count and triangles
 * (`camp-3d-cover.spec.ts` holds those); the cover is drawn beside them in
 * the lawn's group, on their ground reading, and counted apart (`cover`).
 */
export class CampCoveredLawn implements CampLawn {
    readonly group: THREE.Group;
    readonly meshes: readonly THREE.Mesh[];

    constructor(readonly grass: CampCoveredGrass, readonly groundCover: CampGroundCover) {
        this.group = grass.group;
        this.meshes = [...grass.meshes, ...groundCover.meshes];
    }

    applyGraphics(settings: Pick<GraphicsSettings, 'foliageDensity'>): void {
        this.grass.applyGraphics(settings);
        this.groundCover.applyGraphics(settings);
    }

    /** Blades drawn now: the lawn's alone. */
    get count(): number {
        return this.grass.count;
    }

    /** The blades' triangles alone; the cover's are its own (`groundCover.triangles`). */
    get triangles(): number {
        return this.grass.triangles;
    }

    /** The ground cover's plants drawn now, as the scene counts them (`Camp3dCounts.groundCover`). */
    get cover(): { readonly groundCover: number } {
        return { groundCover: this.groundCover.count };
    }

    dispose(): void {
        this.grass.dispose();
        this.groundCover.dispose();
    }
}

