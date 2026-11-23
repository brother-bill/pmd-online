import { mulberry32 } from '@singularity/pmd-contracts';
import * as THREE from 'three';
import { mergeGeometries, mergeVertices } from 'three/addons/utils/BufferGeometryUtils.js';

import { lerp, noise3, smoothstep, valueNoise } from './camp-noise';

/**
 * The camp's procedural plants and rocks (ticket #3338), the vertical
 * slice's builders, value for value. Every geometry carries `position`,
 * `normal`, `color` (linear), `uv` and `sway`: the wind's per-vertex
 * weight, 0 at the roots rising toward the tips (`camp-3d-materials.ts`).
 *
 * - **Oaks**: a tapered bark tube with a root flare and painted grooves,
 *   3–4 branches, and a canopy of 6–8 clumps, each an opaque lumpy core
 *   plus leaf cards cut out of `leafClusterTexture`. Canopy normals are
 *   SPHERIZED toward the canopy's centre, so it shades as one soft volume.
 * - **Conifers**: 7–8 tiers of drooping leaf petals in two staggered
 *   rings, normals blended halfway to up.
 * - **Bushes** (and the shrubs) are small canopies built as rounded
 *   masses (owner 2026-11-23: no hard jagged silhouettes, `BUSH_CANOPY`):
 *   fuller cores, fewer leaf cards hugging them, cut out of the ROUND leaf
 *   texture, normals bent out from the canopy's heart, dark inside to light
 *   outside, darkest at the foot. **Grass** 12-blade tufts with up normals
 *   (they light like the ground); **flowers** a 6-petal head on a stem (the
 *   camps that grow no flower models); **ferns** arching fronds of rounded
 *   leaflets; **rocks** noise-bumped icospheres with a moss cap and dark
 *   undersides.
 *
 * Deterministic: each builder takes a seed and draws from its own
 * `mulberry32` stream, so a camp grows the same forest every visit.
 */

export type Palette = readonly [THREE.Color, THREE.Color, THREE.Color];

type Rng = () => number;

/** The builders' attribute arrays, packed into one geometry. */
class Soup {
    readonly pos: number[] = [];
    readonly nor: number[] = [];
    readonly col: number[] = [];
    readonly uv: number[] = [];
    readonly sway: number[] = [];
    readonly index: number[] = [];

    vertex(p: THREE.Vector3Like, n: THREE.Vector3Like, c: THREE.Color, u: number, v: number, sway: number): void {
        this.pos.push(p.x, p.y, p.z);
        this.nor.push(n.x, n.y, n.z);
        this.col.push(c.r, c.g, c.b);
        this.uv.push(u, v);
        this.sway.push(sway);
    }

    get count(): number {
        return this.pos.length / 3;
    }

    geometry(): THREE.BufferGeometry {
        const g = new THREE.BufferGeometry();
        g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3));
        g.setAttribute('normal', new THREE.Float32BufferAttribute(this.nor, 3));
        g.setAttribute('color', new THREE.Float32BufferAttribute(this.col, 3));
        g.setAttribute('uv', new THREE.Float32BufferAttribute(this.uv, 2));
        g.setAttribute('sway', new THREE.Float32BufferAttribute(this.sway, 1));
        if (this.index.length) g.setIndex(this.index);
        g.computeBoundingSphere();
        return g;
    }
}

/** Give a geometry a flat `sway` (and a white `color`) where its builder did not. */
export function withSway(geometry: THREE.BufferGeometry, value = 0): THREE.BufferGeometry {
    const count = geometry.getAttribute('position').count;
    if (!geometry.getAttribute('sway')) geometry.setAttribute('sway', new THREE.Float32BufferAttribute(new Float32Array(count).fill(value), 1));
    if (!geometry.getAttribute('color')) geometry.setAttribute('color', new THREE.Float32BufferAttribute(new Float32Array(count * 3).fill(1), 3));
    return geometry;
}

export function palette(hexes: readonly [number, number, number]): Palette {
    return [new THREE.Color(hexes[0]), new THREE.Color(hexes[1]), new THREE.Color(hexes[2])];
}

export const OAK_PALETTES: readonly Palette[] = [
    palette([0x24584a, 0x4f9a3c, 0xb4d65a]), palette([0x2b5a52, 0x5a9c3e, 0xc7d75d]),
    palette([0x2f4f5c, 0x468a49, 0x98c656]), palette([0x335a3c, 0x6d9f3b, 0xd1cf5a]),
];
export const CONIFER_PALETTES: readonly Palette[] = [
    palette([0x1f4b44, 0x3f7e45, 0x86b24f]), palette([0x2a3f63, 0x3f6a7a, 0x6f9c8a]),
    palette([0x294b33, 0x5b8a3e, 0xb5c25a]), palette([0x233f4f, 0x3c6f5a, 0x7fae5c]),
];
export const BUSH_PALETTES: readonly Palette[] = [
    palette([0x2a5e3c, 0x4b8f3a, 0x86b84c]), palette([0x2c5a48, 0x559a40, 0x9cc455]), palette([0x36603a, 0x5f9a3c, 0xa6c252]),
];

const BARK_DARK = new THREE.Color(0x7e4628);
const BARK_LIGHT = new THREE.Color(0xb0673a);
const ROCK = new THREE.Color(0xb0a8b8);
const MOSS = new THREE.Color(0x6e9a3a);

interface BarkOptions {
    readonly flare?: number;
    readonly swayBase?: number;
    readonly swayTop?: number;
}

/** A tapered tube along `curve` with a root flare and painted grooves. */
function barkTube(curve: THREE.Curve<THREE.Vector3>, r0: number, r1: number, segs: number, radial: number, options: BarkOptions = {}): THREE.BufferGeometry {
    const { flare = 0, swayBase = 0, swayTop = 0.1 } = options;
    const frames = curve.computeFrenetFrames(segs, false);
    const soup = new Soup();
    const c = new THREE.Color();
    const n = new THREE.Vector3();
    const p = new THREE.Vector3();
    for (let i = 0; i <= segs; i++) {
        const t = i / segs;
        const centre = curve.getPointAt(t);
        const normal = frames.normals[i];
        const binormal = frames.binormals[i];
        for (let j = 0; j <= radial; j++) {
            const a = (j / radial) * Math.PI * 2;
            const r = lerp(r0, r1, t) * (1 + flare * Math.exp(-t * 10) * (0.55 + 0.45 * Math.sin(a * 5)));
            n.set(0, 0, 0).addScaledVector(normal, Math.cos(a)).addScaledVector(binormal, Math.sin(a)).normalize();
            p.copy(centre).addScaledVector(n, r);
            const groove = 0.5 + 0.5 * Math.sin(a * 7 + t * 4 + Math.sin(a * 3) * 1.5);
            c.copy(BARK_DARK).lerp(BARK_LIGHT, groove * 0.8 + t * 0.2);
            soup.vertex(p, n, c, 0.5, 0.5, lerp(swayBase, swayTop, t * t));
        }
    }
    for (let i = 0; i < segs; i++) {
        for (let j = 0; j < radial; j++) {
            const a = i * (radial + 1) + j;
            const b = a + radial + 1;
            soup.index.push(a, b, a + 1, b, b + 1, a + 1);
        }
    }
    return soup.geometry();
}

interface Clump {
    readonly c: THREE.Vector3;
    readonly r: number;
}

interface CanopyOptions {
    readonly cards?: number;
    readonly swayBase?: number;
    readonly swayTop?: number;
    /** How far each normal is pulled from its clump's toward the canopy centre's. */
    readonly spherize?: number;
    /** Each clump's opaque core, as a share of its radius, and how lumpy (noise) it is. */
    readonly core?: number;
    readonly lumps?: number;
    /** Where a card stands off its clump's centre, and its size, each `min + rng × spread` of the radius. */
    readonly cardOut?: readonly [number, number];
    readonly cardSize?: readonly [number, number];
    /** Inside to outside: the shade at the canopy's heart and at its rim (absent, none). */
    readonly radial?: readonly [number, number];
    /** The foot's contact: under `height` the shade falls to `dark` at the ground (absent, none). */
    readonly foot?: { readonly height: number; readonly dark: number };
}

/**
 * The bushes' and shrubs' canopy (owner 2026-11-23: "no hard jagged
 * silhouettes"): fuller cores, fewer cards and smaller, lying close on them,
 * so the outline is the soft lump of the cores with leaves breaking it, not
 * a burst of cards; normals pulled hard to the heart, so each bush shades as
 * one rounded mass; dark inside to light outside; darkest at its foot.
 */
export const BUSH_CANOPY = {
    swayBase: 0.05, swayTop: 0.25, spherize: 0.78, core: 0.9, lumps: 0.12,
    cardOut: [0.62, 0.26], cardSize: [0.5, 0.26], radial: [0.66, 1.08], foot: { height: 0.32, dark: 0.5 },
} as const satisfies CanopyOptions;

/**
 * A fluffy canopy: per clump an opaque lumpy core plus leaf cards, normals
 * spherized toward the canopy centre (mixed with the clump's) so the whole
 * canopy shades as one soft volume. Cards sample the leaf texture's whole
 * square; the cores sample its opaque centre.
 */
function canopy(clumps: readonly Clump[], rng: Rng, pal: Palette, options: CanopyOptions = {}): THREE.BufferGeometry {
    const { cards = 26, swayBase = 0.35, swayTop = 0.9, spherize = 0.55, core: coreShare = 0.8, lumps = 0.18 } = options;
    const [outMin, outSpread] = options.cardOut ?? [0.6, 0.4];
    const [sizeMin, sizeSpread] = options.cardSize ?? [0.62, 0.38];
    const centre = new THREE.Vector3();
    let minY = Infinity;
    let maxY = -Infinity;
    for (const k of clumps) {
        centre.add(k.c);
        minY = Math.min(minY, k.c.y - k.r);
        maxY = Math.max(maxY, k.c.y + k.r);
    }
    centre.divideScalar(clumps.length);
    centre.y -= 0.25;
    // The canopy's reach from its heart, for the inside-to-outside shade.
    let reach = 1e-6;
    for (const k of clumps) reach = Math.max(reach, k.c.distanceTo(centre) + k.r);
    const soup = new Soup();
    const c = new THREE.Color();
    const shade = (p: THREE.Vector3, up: number): number => {
        const t = Math.min(1, Math.max(0, (p.y - minY) / (maxY - minY)));
        c.copy(pal[0]).lerp(pal[1], smoothstep(0, 0.55, t)).lerp(pal[2], smoothstep(0.5, 1, t));
        c.multiplyScalar(0.78 + 0.32 * (up * 0.5 + 0.5));
        if (options.radial) c.multiplyScalar(lerp(options.radial[0], options.radial[1], smoothstep(0.25, 0.95, p.distanceTo(centre) / reach)));
        if (options.foot) c.multiplyScalar(lerp(options.foot.dark, 1, smoothstep(0, options.foot.height, p.y)));
        return t;
    };
    const normalAt = (p: THREE.Vector3, clump: THREE.Vector3): THREE.Vector3 => {
        const own = p.clone().sub(clump).normalize();
        return own.lerp(p.clone().sub(centre).normalize(), spherize).normalize();
    };
    for (const k of clumps) {
        const core = new THREE.IcosahedronGeometry(k.r * coreShare, 1);
        const cp = core.getAttribute('position');
        for (let i = 0; i < cp.count; i++) {
            const p = new THREE.Vector3().fromBufferAttribute(cp, i);
            p.multiplyScalar(1 + noise3(p.x * 2 + k.c.x, p.y * 2, p.z * 2 + k.c.z) * lumps).add(k.c);
            const t = shade(p, p.clone().sub(k.c).normalize().y);
            c.multiplyScalar(0.92);
            soup.vertex(p, normalAt(p, k.c), c, 0.5, 0.5, lerp(swayBase, swayTop, t));
        }
        core.dispose();
        const count = Math.round(cards * Math.max(0.5, k.r * k.r));
        for (let i = 0; i < count; i++) {
            const dir = new THREE.Vector3(rng() * 2 - 1, rng() * 2 - 1, rng() * 2 - 1);
            if (dir.lengthSq() < 1e-3) dir.set(0, 1, 0);
            dir.normalize();
            if (dir.y < -0.4) dir.y *= 0.5;
            dir.normalize();
            const p = k.c.clone().addScaledVector(dir, k.r * (outMin + outSpread * rng()));
            const s = k.r * (sizeMin + sizeSpread * rng());
            const a = new THREE.Vector3(rng() * 2 - 1, rng() * 2 - 1, rng() * 2 - 1).normalize();
            const ax = new THREE.Vector3().crossVectors(a, dir).normalize();
            const ay = new THREE.Vector3().crossVectors(dir, ax).normalize();
            const corners = ([[-1, -1], [1, -1], [1, 1], [-1, 1]] as const).map(([u, v]) =>
                p.clone().addScaledVector(ax, u * s * 0.5).addScaledVector(ay, v * s * 0.5));
            const uvs = [[0, 0], [1, 0], [1, 1], [0, 1]] as const;
            for (const q of [0, 1, 2, 0, 2, 3]) {
                const t = shade(corners[q], dir.y);
                soup.vertex(corners[q], normalAt(corners[q], k.c), c, uvs[q][0], uvs[q][1], lerp(swayBase, swayTop, t));
            }
        }
    }
    return soup.geometry();
}

export interface TreeGeometry {
    readonly kind: 'oak' | 'conifer';
    readonly bark: THREE.BufferGeometry;
    readonly leaves: THREE.BufferGeometry;
}

export function oak(seed: number, pal: Palette): TreeGeometry {
    const r = mulberry32(seed);
    const height = 2.7 + r() * 0.9;
    const lean = (r() - 0.5) * 0.5;
    const trunk = new THREE.CatmullRomCurve3([
        new THREE.Vector3(0, -0.1, 0),
        new THREE.Vector3(lean * 0.3, height * 0.35, (r() - 0.5) * 0.2),
        new THREE.Vector3(-lean * 0.4, height * 0.7, (r() - 0.5) * 0.3),
        new THREE.Vector3(lean * 0.2, height, 0),
    ]);
    const parts = [barkTube(trunk, 0.24, 0.1, 14, 10, { flare: 0.9, swayTop: 0.08 })];
    const clumps: Clump[] = [{ c: trunk.getPointAt(1).add(new THREE.Vector3(0, 0.45, 0)), r: 1.05 + r() * 0.2 }];
    const branches = 3 + Math.floor(r() * 2);
    for (let b = 0; b < branches; b++) {
        const origin = trunk.getPointAt(0.45 + r() * 0.4);
        const a = (b / branches) * Math.PI * 2 + r() * 0.8;
        const length = 0.75 + r() * 0.55;
        const end = origin.clone().add(new THREE.Vector3(Math.cos(a) * length, 0.5 + r() * 0.6, Math.sin(a) * length));
        const mid = origin.clone().lerp(end, 0.5).add(new THREE.Vector3(0, 0.15, 0));
        parts.push(barkTube(new THREE.CatmullRomCurve3([origin, mid, end]), 0.07, 0.03, 6, 6, { swayBase: 0.06, swayTop: 0.25 }));
        clumps.push({ c: end.clone().add(new THREE.Vector3(0, 0.12, 0)), r: 0.82 + r() * 0.35 });
    }
    for (let i = 0; i < 2; i++) {
        const a = r() * Math.PI * 2;
        clumps.push({ c: new THREE.Vector3(Math.cos(a) * 0.5, height * (0.78 + r() * 0.2), Math.sin(a) * 0.5), r: 0.8 + r() * 0.3 });
    }
    const bark = mergeGeometries(parts);
    for (const part of parts) part.dispose();
    return { kind: 'oak', bark, leaves: canopy(clumps, r, pal) };
}

/**
 * Tiers of overlapping drooping leaf petals, like the concept's conifers.
 * `round` (the Cliff's painted pines) makes it shorter with a fuller top:
 * the same draws, so the default shape is unchanged.
 */
export function conifer(seed: number, pal: Palette, round = false): TreeGeometry {
    const r = mulberry32(seed);
    const height = round ? 3.1 + r() * 0.8 : 4.2 + r() * 1.8;
    const tiers = 7 + Math.floor(r() * 2);
    const bark = barkTube(new THREE.CatmullRomCurve3([
        new THREE.Vector3(0, -0.1, 0), new THREE.Vector3(0, 0.6, 0), new THREE.Vector3(0, 1.3, 0),
    ]), 0.2, 0.12, 4, 8, { flare: 0.5, swayTop: 0.04 });
    const soup = new Soup();
    const c = new THREE.Color();
    const up = new THREE.Vector3(0, 1, 0);
    const n = new THREE.Vector3();
    for (let k = 0; k < tiers; k++) {
        const f = k / (tiers - 1);
        const tierH = lerp(1.3, 0.75, f);
        const radius = lerp(round ? 1.55 : 1.65, round ? 0.85 : 0.42, f) * (0.92 + 0.16 * r());
        const yTop = 0.8 + f * (height - 1.6) + tierH;
        const petals = Math.round(lerp(13, 6, f));
        const rot = r() * Math.PI * 2;
        const axis = new THREE.Vector3(0, yTop - tierH * 0.9, 0);
        // Two staggered rings, so the scallops overlap.
        for (let q = 0; q < petals * 2; q++) {
            const inner = q >= petals;
            const a = (((q % petals) + (inner ? 0.5 : 0)) / petals) * Math.PI * 2 + rot + (r() - 0.5) * 0.15;
            const length = radius * (inner ? 0.86 : 1) * (0.92 + 0.16 * r());
            const width = ((Math.PI * 2 * length) / petals) * (inner ? 0.85 : 0.95);
            const droop = tierH * (inner ? 0.78 : 1);
            const ca = Math.cos(a);
            const sa = Math.sin(a);
            const segs = 6;
            const at = (t: number, side: number): THREE.Vector3 => {
                const w = Math.sin(Math.PI * Math.min(1, Math.pow(t, 0.6) * 0.92 + 0.04)) * width * 0.5 * side;
                const rr = length * t;
                const y = yTop - droop * Math.pow(t, 1.25) - (inner ? 0.06 : 0);
                return new THREE.Vector3(ca * rr - sa * w, y, sa * rr + ca * w);
            };
            for (let i = 0; i < segs; i++) {
                for (const side of [-1, 1]) {
                    const t0 = i / segs;
                    const t1 = (i + 1) / segs;
                    const tri = [at(t0, 0), at(t1, side), at(t1, 0), at(t0, 0), at(t0, side), at(t1, side)];
                    if (side < 0) tri.reverse();
                    for (const p of tri) {
                        n.copy(p).sub(axis).normalize().lerp(up, 0.5).normalize();
                        const tt = Math.hypot(p.x, p.z) / Math.max(length, 1e-3);
                        const hy = p.y / height;
                        c.copy(pal[0]).lerp(pal[1], smoothstep(0, 0.6, hy)).lerp(pal[2], smoothstep(0.55, 1, hy));
                        c.multiplyScalar((inner ? 0.86 : 1) * (0.84 + 0.22 * tt));
                        soup.vertex(p, n, c, 0.5, 0.5, Math.pow(Math.max(0, hy), 1.4) * 0.6 + tt * 0.12);
                    }
                }
            }
        }
    }
    return { kind: 'conifer', bark, leaves: soup.geometry() };
}

export function bush(seed: number, pal: Palette): THREE.BufferGeometry {
    const r = mulberry32(seed);
    const clumps: Clump[] = [];
    const count = 3 + Math.floor(r() * 2);
    for (let i = 0; i < count; i++) {
        const a = r() * Math.PI * 2;
        const d = r() * 0.35;
        clumps.push({ c: new THREE.Vector3(Math.cos(a) * d, 0.32 + r() * 0.2, Math.sin(a) * d), r: 0.32 + r() * 0.16 });
    }
    return canopy(clumps, r, pal, { ...BUSH_CANOPY, cards: 22 });
}

/** The other shrubs (`cover.shrubs`): an upright privet, a low spreading mound, a shrub in flower. */
export type ShrubKind = 'upright' | 'spreading' | 'flowering';

/** Each shrub's palette in the Forest, dark foot to light top; the flowering one's top is its blossom. */
export const SHRUB_PALETTES: Readonly<Record<ShrubKind, Palette>> = {
    upright: palette([0x1d4632, 0x3a7638, 0x74a846]),
    spreading: palette([0x3a5c2a, 0x6c9a3a, 0xb6cc5a]),
    flowering: palette([0x2a5638, 0x4e8a3c, 0xf2b4cc]),
};

/**
 * A shrub of another build than `bush()`'s, from the same leaf-card canopy:
 * `upright` stacks narrowing clumps about 1.3 tall, `spreading` rings small
 * low clumps about 1.6 across, and `flowering` is a round bush whose top
 * clumps take its palette's blossom. `pal` is a camp's own colors for it
 * (`CampBiomeShrubPalettes`), absent the Forest's.
 */
export function shrub(kind: ShrubKind, seed: number, pal: Palette = SHRUB_PALETTES[kind]): THREE.BufferGeometry {
    const r = mulberry32(seed);
    const clumps: Clump[] = [];
    if (kind === 'upright') {
        for (let i = 0; i < 4; i++) {
            const a = r() * Math.PI * 2;
            clumps.push({ c: new THREE.Vector3(Math.cos(a) * 0.08, 0.3 + i * 0.3, Math.sin(a) * 0.08), r: 0.36 - i * 0.05 });
        }
    } else if (kind === 'spreading') {
        const ring = 5 + Math.floor(r() * 2);
        for (let i = 0; i < ring; i++) {
            const a = (i / ring) * Math.PI * 2 + r() * 0.5;
            clumps.push({ c: new THREE.Vector3(Math.cos(a) * 0.5, 0.16 + r() * 0.08, Math.sin(a) * 0.5), r: 0.26 + r() * 0.08 });
        }
        clumps.push({ c: new THREE.Vector3(0, 0.3, 0), r: 0.34 });
    } else {
        for (let i = 0; i < 5; i++) {
            const a = r() * Math.PI * 2;
            const d = r() * 0.3;
            clumps.push({ c: new THREE.Vector3(Math.cos(a) * d, 0.34 + r() * 0.26, Math.sin(a) * d), r: 0.3 + r() * 0.12 });
        }
    }
    return canopy(clumps, r, pal, { ...BUSH_CANOPY, cards: kind === 'spreading' ? 18 : 22 });
}

/**
 * A bush as one opaque lumpy mound in its palette, no leaf cards: the
 * software row's hedge (`CampFoliage`), where the cards' cut-out overdraw
 * was most of the Garden's frame. About the leaf bush's size (0.6 across,
 * 0.9 tall at scale 1), shaded dark at its foot to light on top.
 */
export function solidBush(seed: number, pal: Palette): THREE.BufferGeometry {
    const r = mulberry32(seed);
    let geometry: THREE.BufferGeometry = new THREE.IcosahedronGeometry(0.6, 1);
    geometry.deleteAttribute('uv');
    geometry.deleteAttribute('normal');
    const welded = mergeVertices(geometry);
    geometry.dispose();
    geometry = welded;
    const position = geometry.getAttribute('position');
    const o = r() * 100;
    const v = new THREE.Vector3();
    for (let i = 0; i < position.count; i++) {
        v.fromBufferAttribute(position, i);
        // Lumps like the clumps of leaves, a flattened foot sunk in the ground.
        v.multiplyScalar(1 + noise3(v.x * 3 + o, v.y * 3, v.z * 3) * 0.16);
        position.setXYZ(i, v.x, Math.max(v.y * 0.78, -0.2) + 0.42, v.z);
    }
    geometry.computeVertexNormals();
    const colour = new Float32Array(position.count * 3);
    const c = new THREE.Color();
    for (let i = 0; i < position.count; i++) {
        const t = smoothstep(0.1, 0.95, position.getY(i));
        c.copy(pal[0]).lerp(pal[1], smoothstep(0, 0.6, t)).lerp(pal[2], smoothstep(0.6, 1, t) * 0.7);
        c.multiplyScalar(0.9 + 0.2 * valueNoise(position.getX(i) * 5 + o, position.getZ(i) * 5));
        colour.set([c.r, c.g, c.b], i * 3);
    }
    geometry.setAttribute('color', new THREE.BufferAttribute(colour, 3));
    return geometry;
}

/**
 * A tuft's build (`CAMP_3D.grass.variants`): its blade count and segments
 * (2 triangles a segment), its footprint's radius, each blade's height
 * (`height` plus up to `heightSpread`), outward lean and base width, and
 * `sway`, its blades' wind weight over the slice's (absent, 1).
 */
export interface GrassTuftShape {
    readonly sway?: number;
    readonly blades: number;
    readonly segs: number;
    readonly spread: number;
    readonly height: number;
    readonly heightSpread: number;
    readonly lean: number;
    readonly width: number;
}

/** The slice's one tuft: 12 blades of 4 segments, 96 triangles. */
export const SLICE_TUFT: GrassTuftShape = { blades: 12, segs: 4, spread: 0.13, height: 0.18, heightSpread: 0.2, lean: 0.1, width: 0.045 };

export function grassTuft(seed: number, shape: GrassTuftShape = SLICE_TUFT): THREE.BufferGeometry {
    const r = mulberry32(seed);
    const soup = new Soup();
    const { blades, segs } = shape;
    const sway = shape.sway ?? 1;
    const up = { x: 0, y: 1, z: 0 };
    const c = new THREE.Color();
    const p = new THREE.Vector3();
    for (let b = 0; b < blades; b++) {
        const a = r() * Math.PI * 2;
        const d = r() * shape.spread;
        const bx = Math.cos(a) * d;
        const bz = Math.sin(a) * d;
        const h = shape.height + r() * shape.heightSpread;
        const leanBy = shape.lean + r() * shape.lean * 1.6;
        const leanAt = Math.atan2(bz, bx) + (r() - 0.5) * 0.8;
        const w = shape.width + r() * 0.02;
        const face = r() * Math.PI * 2;
        const base = soup.count;
        for (let s = 0; s <= segs; s++) {
            const t = s / segs;
            const off = leanBy * t * t;
            const px = bx + Math.cos(leanAt) * off;
            const pz = bz + Math.sin(leanAt) * off;
            const ww = w * (1 - t * 0.9);
            for (const side of [-1, 1]) {
                p.set(px + Math.cos(face) * ww * side, h * t, pz + Math.sin(face) * ww * side);
                const v = lerp(0.72, 1.1, t);
                c.setRGB(v * 0.97, v, v * (0.82 + 0.1 * t));
                soup.vertex(p, up, c, 0.5, 0.5, Math.pow(t, 1.6) * 0.18 * sway);
            }
        }
        for (let s = 0; s < segs; s++) {
            const a0 = base + s * 2;
            soup.index.push(a0, a0 + 1, a0 + 2, a0 + 1, a0 + 3, a0 + 2);
        }
    }
    return soup.geometry();
}

/** A 6-petal head: white petals (the instance colour tints them) round a yellow eye. */
export function flowerHead(): THREE.BufferGeometry {
    const soup = new Soup();
    const petals = 6;
    const y = 0.24;
    const up = { x: 0, y: 1, z: 0 };
    const eye = new THREE.Color().setRGB(1, 0.85, 0.2);
    const white = new THREE.Color(1, 1, 1);
    for (let i = 0; i < petals; i++) {
        const a = (i / petals) * Math.PI * 2;
        const b = ((i + 0.5) / petals) * Math.PI * 2;
        const c2 = ((i + 1) / petals) * Math.PI * 2;
        const pts = [
            { x: 0, y: y + 0.01, z: 0 },
            { x: Math.cos(a) * 0.05, y: y + 0.005, z: Math.sin(a) * 0.05 },
            { x: Math.cos(b) * 0.085, y: y - 0.01, z: Math.sin(b) * 0.085 },
            { x: Math.cos(c2) * 0.05, y: y + 0.005, z: Math.sin(c2) * 0.05 },
        ];
        for (const q of [0, 1, 2, 0, 2, 3]) soup.vertex(pts[q], up, q === 0 ? eye : white, 0.5, 0.5, 0.12);
    }
    return soup.geometry();
}

export function flowerStem(): THREE.BufferGeometry {
    const geometry = new THREE.CylinderGeometry(0.008, 0.012, 0.25, 4, 2, true);
    geometry.translate(0, 0.125, 0);
    const position = geometry.getAttribute('position');
    const colour = new Float32Array(position.count * 3);
    const sway = new Float32Array(position.count);
    const green = new THREE.Color().setRGB(0.25, 0.5, 0.18);
    for (let i = 0; i < position.count; i++) {
        colour.set([green.r, green.g, green.b], i * 3);
        sway[i] = (position.getY(i) / 0.25) * 0.12;
    }
    geometry.setAttribute('color', new THREE.BufferAttribute(colour, 3));
    geometry.setAttribute('sway', new THREE.BufferAttribute(sway, 1));
    return geometry;
}

/**
 * A fern (owner 2026-11-23: "curved fronds with leaflets", no jagged
 * spikes): `FERN.fronds` fronds arching out of a crown and drooping at the
 * tip, each a pair of rounded leaflets every step of the way, shortening
 * toward the tip, and one at the tip. A leaflet is five points, a blunt
 * rounded lobe (three triangles), angled forward and a little down. Normals
 * lean out from the crown's heart and up, so the spray shades as one soft
 * mass; dark at the heart to light at the tips, darkest at the foot. The
 * wind weighs the tips (`sway`, t² × 0.3, as before).
 */
export const FERN = { fronds: 7, pairs: 6, leaflet: 0.13, width: 0.36 } as const;

export function fern(seed: number): THREE.BufferGeometry {
    const r = mulberry32(seed);
    const soup = new Soup();
    const c = new THREE.Color();
    const n = new THREE.Vector3();
    const heart = new THREE.Vector3(0, -0.14, 0);
    const up = new THREE.Vector3(0, 1, 0);
    const put = (p: THREE.Vector3, t: number, out: number) => {
        const k = smoothstep(0, 1, t * 0.75 + out * 0.25);
        c.setRGB(lerp(0.09, 0.3, k), lerp(0.22, 0.52, k), lerp(0.08, 0.15, k));
        c.multiplyScalar(lerp(0.55, 1, smoothstep(0, 0.14, p.y)));
        n.copy(p).sub(heart).normalize().lerp(up, 0.45).normalize();
        soup.vertex(p, n, c, 0.5, 0.5, t * t * 0.3);
    };
    const leaflet = (base: THREE.Vector3, dir: THREE.Vector3, across: THREE.Vector3, length: number, t: number) => {
        const w = length * FERN.width;
        const at = (along: number, side: number) => base.clone().addScaledVector(dir, along * length).addScaledVector(across, side * w);
        const pts = [base, at(0.35, 1), at(0.78, 0.55), at(0.78, -0.55), at(0.35, -1)];
        const outs = [0, 0.7, 1, 1, 0.7];
        for (const [a, b] of [[1, 2], [2, 3], [3, 4]]) {
            put(pts[0], t, outs[0]);
            put(pts[a], t, outs[a]);
            put(pts[b], t, outs[b]);
        }
    };
    for (let f = 0; f < FERN.fronds; f++) {
        const a = (f / FERN.fronds) * Math.PI * 2 + r() * 0.4;
        const length = 0.45 + r() * 0.25;
        const rise = (0.3 + r() * 0.1) * (length / 0.6);
        const ca = Math.cos(a);
        const sa = Math.sin(a);
        const along = (t: number) => new THREE.Vector3(ca * length * t, 0.04 + Math.sin(t * Math.PI * 0.85) * rise - t * t * 0.12, sa * length * t);
        const side = new THREE.Vector3(-sa, 0, ca);
        for (let k = 0; k < FERN.pairs; k++) {
            const t = (k + 0.6) / (FERN.pairs + 0.6);
            const base = along(t);
            const tangent = along(Math.min(1, t + 0.04)).sub(base).normalize();
            const size = (FERN.leaflet * Math.pow(1 - t, 0.6) + 0.025) * (length / 0.6);
            for (const sign of [-1, 1]) {
                const dir = side.clone().multiplyScalar(sign * 0.78).addScaledVector(tangent, 0.62);
                dir.y -= 0.22;
                dir.normalize();
                const across = new THREE.Vector3().crossVectors(dir, up).normalize().lerp(tangent, 0.3).normalize();
                leaflet(base, dir, across, size, t);
            }
        }
        // The tip's own leaflet, straight on.
        const tip = along(1);
        const tangent = tip.clone().sub(along(0.96)).normalize();
        leaflet(tip.clone().addScaledVector(tangent, -0.01), tangent, side, (FERN.leaflet * 0.35 + 0.02) * (length / 0.6), 1);
    }
    return soup.geometry();
}

/**
 * A noise-bumped boulder: lilac grey (or the biome's `tint`), a crisp moss
 * cap where it faces up, darker underneath.
 */
export function rock(seed: number, moss = true, tint?: number, cap?: number): THREE.BufferGeometry {
    const base = tint === undefined ? ROCK : new THREE.Color(tint);
    // What lies on its top: moss, or the biome's own (the Snow's snow).
    const top = cap === undefined ? MOSS : new THREE.Color(cap);
    const r = mulberry32(seed);
    let geometry: THREE.BufferGeometry = new THREE.IcosahedronGeometry(1, 3);
    geometry.deleteAttribute('uv');
    geometry.deleteAttribute('normal');
    const welded = mergeVertices(geometry);
    geometry.dispose();
    geometry = welded;
    const position = geometry.getAttribute('position');
    const sx = 0.9 + r() * 0.5;
    const sy = 0.62 + r() * 0.3;
    const sz = 0.8 + r() * 0.4;
    const o = r() * 100;
    const v = new THREE.Vector3();
    for (let i = 0; i < position.count; i++) {
        v.fromBufferAttribute(position, i);
        v.multiplyScalar(1 + noise3(v.x * 1.6 + o, v.y * 1.6, v.z * 1.6) * 0.32 + noise3(v.x * 4 + o, v.y * 4, v.z * 4) * 0.06);
        position.setXYZ(i, v.x * sx, Math.max(v.y * sy, -0.12), v.z * sz);
    }
    geometry.computeVertexNormals();
    const normal = geometry.getAttribute('normal');
    const colour = new Float32Array(position.count * 3);
    const c = new THREE.Color();
    for (let i = 0; i < position.count; i++) {
        const x = position.getX(i);
        const y = position.getY(i);
        const z = position.getZ(i);
        c.copy(base).multiplyScalar(0.85 + 0.25 * valueNoise(x * 3 + o, z * 3));
        if (moss) c.lerp(top, smoothstep(0.84, 0.88, normal.getY(i) + noise3(x * 2, y * 2, z * 2) * 0.18) * 0.92);
        c.multiplyScalar(lerp(0.55, 1, smoothstep(-0.12, 0.25, y)));
        colour.set([c.r, c.g, c.b], i * 3);
    }
    geometry.setAttribute('color', new THREE.BufferAttribute(colour, 3));
    geometry.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array(position.count * 2).fill(0.5), 2));
    return withSway(geometry, 0);
}

/**
 * The leaf-cluster cutout every leaf card samples, drawn in JS (no canvas,
 * so a spec can read it): overlapping pointed leaves in light greys round
 * an opaque core, each leaf with a darker midrib; alpha 255 inside a leaf,
 * 0 between them. The vertex colour does the green.
 */
/**
 * A leaf's outline in the cutout: `pointed`, the slice's lens (the trees'),
 * or `round`, a broad blunt oval (the bushes' and shrubs', owner
 * 2026-11-23: no hard jagged silhouettes).
 */
export type LeafShape = 'pointed' | 'round';

export function leafClusterPixels(size: number, seed = 5, shape: LeafShape = 'pointed'): Uint8Array {
    const data = new Uint8Array(size * size * 4);
    const r = mulberry32(seed);
    const k = size / 256;
    const paint = (x: number, y: number, grey: number) => {
        const at = (y * size + x) * 4;
        data[at] = data[at + 1] = data[at + 2] = grey;
        data[at + 3] = 255;
    };
    const mid = 128 * k;
    const coreR = 46 * k;
    for (let y = 0; y < size; y++) {
        for (let x = 0; x < size; x++) {
            if ((x + 0.5 - mid) ** 2 + (y + 0.5 - mid) ** 2 <= coreR * coreR) paint(x, y, 230);
        }
    }
    for (let i = 0; i < 30; i++) {
        const a = r() * Math.PI * 2;
        const d = Math.sqrt(r()) * 86 * k;
        const cx = mid + Math.cos(a) * d;
        const cy = mid + Math.sin(a) * d;
        const s = (20 + r() * 15) * k;
        const turn = a + Math.PI / 2 + (r() - 0.5) * 0.9;
        const grey = 200 + Math.floor(r() * 55);
        const cos = Math.cos(turn);
        const sin = Math.sin(turn);
        // A pointed leaf: along its axis v in [-s, s], half as wide as the
        // quadratic lens the slice strokes (widest, 0.4s, just above middle).
        for (let y = Math.max(0, Math.floor(cy - s)); y <= Math.min(size - 1, Math.ceil(cy + s)); y++) {
            for (let x = Math.max(0, Math.floor(cx - s)); x <= Math.min(size - 1, Math.ceil(cx + s)); x++) {
                const dx = x + 0.5 - cx;
                const dy = y + 0.5 - cy;
                const u = dx * cos + dy * sin;
                const v = -dx * sin + dy * cos;
                const along = (v + 0.075 * s) / (1.075 * s);
                const half = shape === 'round' ? 0.5 * s * Math.sqrt(Math.max(0, 1 - along * along)) : 0.4 * s * (1 - along * along);
                if (half <= 0 || Math.abs(u) > half) continue;
                const rib = Math.abs(u) < 0.75 * k && Math.abs(v) < 0.8 * s;
                paint(x, y, rib ? Math.round(grey * 0.82) : grey);
            }
        }
    }
    return data;
}

/**
 * The leaf texture. No mipmaps: averaged alpha would fall under the
 * cutout's alphaTest and distant canopies would vanish.
 */
export function leafClusterTexture(size: number, shape: LeafShape = 'pointed'): THREE.DataTexture {
    const texture = new THREE.DataTexture(leafClusterPixels(size, 5, shape), size, size, THREE.RGBAFormat);
    texture.colorSpace = THREE.SRGBColorSpace;
    texture.generateMipmaps = false;
    texture.minFilter = THREE.LinearFilter;
    texture.magFilter = THREE.LinearFilter;
    texture.needsUpdate = true;
    return texture;
}
