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
 * - **Bushes** (and the shrubs) are crowns (`crown`, #4818): a few lobes,
 *   each a small dark core under two layers of leaf cards cut out of the
 *   SPRIG texture (deep dark cards inside, lit ones on the skin, some
 *   edge-on past the rim), with gaps between the lobes, twigs poking out
 *   and, on some builds, the woody stems they stand on. Six builds: three
 *   palette bushes and three shrubs. **Grass** 12-blade tufts with up normals
 *   (they light like the ground); **ferns** arching fronds of rounded
 *   leaflets; **rocks** noise-bumped icospheres with a moss cap and dark
 *   undersides. The flowers are the bloom models (`camp-3d-wild-flowers.ts`).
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

/**
 * An oak's fluffy canopy: per clump an opaque lumpy core plus leaf cards, normals
 * spherized toward the canopy centre (mixed with the clump's) so the whole
 * canopy shades as one soft volume. Cards sample the leaf texture's whole
 * square; the cores sample its opaque centre.
 */
function canopy(clumps: readonly Clump[], rng: Rng, pal: Palette): THREE.BufferGeometry {
    const cards = 26;
    const swayBase = 0.35;
    const swayTop = 0.9;
    const spherize = 0.55;
    const coreShare = 0.8;
    const lumps = 0.18;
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
    const soup = new Soup();
    const c = new THREE.Color();
    const shade = (p: THREE.Vector3, up: number): number => {
        const t = Math.min(1, Math.max(0, (p.y - minY) / (maxY - minY)));
        c.copy(pal[0]).lerp(pal[1], smoothstep(0, 0.55, t)).lerp(pal[2], smoothstep(0.5, 1, t));
        c.multiplyScalar(0.78 + 0.32 * (up * 0.5 + 0.5));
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
            const p = k.c.clone().addScaledVector(dir, k.r * (0.6 + 0.4 * rng()));
            const s = k.r * (0.62 + 0.38 * rng());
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

/**
 * The bushes' and shrubs' builds (#4818, owner 2026-11-24: "the bushes are
 * just weird blobs"). Each is a CROWN: a few lobes of leaves, not one
 * spherized lump, with what makes a real shrub read as one: an asymmetric
 * outline with gaps between its lobes, twigs poking out past it with a few
 * leaves at their tips, and on some builds the woody stems it stands on.
 *
 * - Every lobe has a small, dark, low-poly core (`CROWN.core`), its shadowed
 *   inside, so the eye sees depth between the cards rather than through them.
 * - Its cards lie in two layers: an INNER layer, larger, deep in the lobe and
 *   dark (`CROWN.inner`), and an OUTER layer, smaller, on its skin and lit
 *   (`CROWN.outer`), a share of which stand edge-on past the rim
 *   (`CROWN.ragged`), so the outline is leaves, not a curve.
 * - Every vertex darkens toward the crown's heart and its foot, and lightens
 *   toward its outermost edge (`CROWN.radial`): the lit edges.
 * - Normals are pulled toward the crown's heart (`CROWN.spherize`), so the
 *   whole still takes the light as one soft mass.
 *
 * Detail comes from shape and from the sprig texture (`leafClusterPixels`'s
 * `sprig`), never from more cards: each build has a triangle budget
 * (`CrownBuild.triangles`) at or under what the canopy builds drew before,
 * and its reach from the axis is held to a limit (`fitReach`).
 */
export const CROWN = {
    swayBase: 0.05, swayTop: 0.25, spherize: 0.75,
    /** Each lobe's core: its radius as a share of the lobe's, how lumpy, and how dark. */
    core: 0.45, lumps: 0.22, coreShade: 0.6,
    /** The inner layer: its share of a lobe's cards, how far out (min, spread) and how large (of the lobe's radius), its shade. */
    inner: { share: 0.3, out: [0.2, 0.3], size: [0.95, 0.3], shade: 0.68 },
    outer: { out: [0.6, 0.3], size: [0.78, 0.32], shade: 1 },
    /** The share of the outer cards stood edge-on across the rim, half out past it. */
    ragged: 0.24,
    /** Inside to outside: the shade at the crown's heart and at its outermost reach. */
    radial: [0.7, 1.12],
    /** The foot: under `height` the shade falls to `dark` at the ground. */
    foot: { height: 0.3, dark: 0.5 },
    /** A twig's and a stem's tube: its sides and its segments (2 triangles a side a segment). */
    tube: { sides: 3, segs: 2 },
} as const;

/** A lobe of leaves: its centre, its radius and how squashed it is upright (absent, 1). Its cards are its share (r² × squash) of the build's. */
interface Lobe {
    readonly c: THREE.Vector3;
    readonly r: number;
    readonly sy?: number;
}

/**
 * A woody piece: a stem from the foot or a twig poking out, `from` → `to`,
 * `r` thick at its foot, carrying `cards` leaves `size` across along its last
 * third (0: bare), in blossom when `blossom`.
 */
interface Twig {
    readonly from: THREE.Vector3;
    readonly to: THREE.Vector3;
    readonly r: number;
    readonly cards: number;
    readonly size: number;
    readonly blossom?: boolean;
}

/**
 * A crown's build: its lobes and woody pieces, the triangles it may draw
 * (the lobes' cards take whatever the cores and wood leave), the reach from
 * its axis it is held to, and `blossom`, the share of its upper outer cards
 * that flower in the palette's light (absent, none: the light is its sunlit top).
 */
interface CrownBuild {
    readonly lobes: readonly Lobe[];
    readonly twigs: readonly Twig[];
    readonly triangles: number;
    readonly reach: number;
    readonly blossom?: number;
}

const WOOD_DARK = new THREE.Color(0x4b3020);
const WOOD_LIGHT = new THREE.Color(0x86603c);
const UP = new THREE.Vector3(0, 1, 0);
const ACROSS = new THREE.Vector3(1, 0, 0);

const v3 = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);
/** A point `d` out from the axis at angle `a`, `y` up. */
const polar = (a: number, d: number, y: number) => v3(Math.cos(a) * d, y, Math.sin(a) * d);

/** The triangles a build's cores and wood take, before its lobes' cards. */
function fixedTriangles(build: CrownBuild): number {
    const tube = CROWN.tube.sides * CROWN.tube.segs * 2;
    return build.lobes.length * 20 + build.twigs.reduce((sum, t) => sum + tube + t.cards * 2, 0);
}

/**
 * Hold a soup's reach from the axis to `limit`: past it, every x and z is
 * scaled in (and the normals by the inverse, so they still face the way the
 * surface does). Under it, nothing moves.
 */
function fitReach(soup: Soup, limit: number): void {
    let reach = 0;
    for (let i = 0; i < soup.pos.length; i += 3) reach = Math.max(reach, Math.hypot(soup.pos[i], soup.pos[i + 2]));
    if (reach <= limit) return;
    const f = limit / reach;
    const n = new THREE.Vector3();
    for (let i = 0; i < soup.pos.length; i += 3) {
        soup.pos[i] *= f;
        soup.pos[i + 2] *= f;
        n.set(soup.nor[i] / f, soup.nor[i + 1], soup.nor[i + 2] / f).normalize();
        soup.nor[i] = n.x;
        soup.nor[i + 1] = n.y;
        soup.nor[i + 2] = n.z;
    }
}

/** A crown from its build (see `CROWN`), in `pal`, dark foot to light top. */
function crown(build: CrownBuild, rng: Rng, pal: Palette): THREE.BufferGeometry {
    const { lobes, twigs } = build;
    const heart = new THREE.Vector3();
    let weight = 0;
    const minY = 0;
    let maxY = -Infinity;
    for (const k of lobes) {
        heart.addScaledVector(k.c, k.r);
        weight += k.r;
        maxY = Math.max(maxY, k.c.y + k.r * (k.sy ?? 1));
    }
    for (const t of twigs) maxY = Math.max(maxY, t.to.y);
    heart.divideScalar(weight);
    heart.y -= 0.2;
    let reach = 1e-6;
    for (const k of lobes) reach = Math.max(reach, k.c.distanceTo(heart) + k.r);
    for (const t of twigs) reach = Math.max(reach, t.to.distanceTo(heart));
    // The flowering build's top is its leaves' own light green, so the blossom is the cards' and not a cap.
    const top = build.blossom ? pal[1].clone().multiplyScalar(1.28) : pal[2];

    const soup = new Soup();
    const c = new THREE.Color();
    const shade = (p: THREE.Vector3, up: number, layer: number, blossom: boolean): number => {
        const t = Math.min(1, Math.max(0, (p.y - minY) / (maxY - minY)));
        if (blossom) c.copy(pal[2]);
        else c.copy(pal[0]).lerp(pal[1], smoothstep(0, 0.55, t)).lerp(top, smoothstep(0.5, 1, t));
        c.multiplyScalar((blossom ? 0.95 + 0.1 * (up * 0.5 + 0.5) : 0.8 + 0.3 * (up * 0.5 + 0.5)) * layer);
        const radial = lerp(CROWN.radial[0], CROWN.radial[1], smoothstep(0.2, 0.95, p.distanceTo(heart) / reach));
        // A blossom keeps most of its light in the shade: petals, not leaves gone maroon.
        c.multiplyScalar(blossom ? Math.max(0.9, radial) : radial);
        c.multiplyScalar(lerp(CROWN.foot.dark, 1, smoothstep(0, CROWN.foot.height, p.y)));
        return t;
    };
    const sway = (t: number) => lerp(CROWN.swayBase, CROWN.swayTop, t);
    const normalAt = (p: THREE.Vector3, from: THREE.Vector3): THREE.Vector3 => {
        const own = p.clone().sub(from).normalize();
        return own.lerp(p.clone().sub(heart).normalize(), CROWN.spherize).normalize();
    };
    /** One leaf card: centre `p`, facing `facing`, `s` across, turned `spin` about its face. */
    const card = (p: THREE.Vector3, facing: THREE.Vector3, s: number, spin: number, from: THREE.Vector3, layer: number, blossom: boolean) => {
        const base = Math.abs(facing.y) < 0.9 ? UP : ACROSS;
        const ax0 = new THREE.Vector3().crossVectors(base, facing).normalize();
        const ay0 = new THREE.Vector3().crossVectors(facing, ax0).normalize();
        const ax = ax0.clone().multiplyScalar(Math.cos(spin)).addScaledVector(ay0, Math.sin(spin));
        const ay = ay0.clone().multiplyScalar(Math.cos(spin)).addScaledVector(ax0, -Math.sin(spin));
        const corners = ([[-1, -1], [1, -1], [1, 1], [-1, 1]] as const).map(([u, v]) =>
            p.clone().addScaledVector(ax, u * s * 0.5).addScaledVector(ay, v * s * 0.5));
        const uvs = [[0, 0], [1, 0], [1, 1], [0, 1]] as const;
        for (const q of [0, 1, 2, 0, 2, 3]) {
            const t = shade(corners[q], facing.y, layer, blossom);
            soup.vertex(corners[q], normalAt(corners[q], from), c, uvs[q][0], uvs[q][1], sway(t));
        }
    };
    const randomDir = (): THREE.Vector3 => {
        const dir = v3(rng() * 2 - 1, rng() * 2 - 1, rng() * 2 - 1);
        if (dir.lengthSq() < 1e-3) dir.set(0, 1, 0);
        dir.normalize();
        // Few leaves face the ground: a crown is lit from above and sits on its foot.
        if (dir.y < -0.35) dir.y *= 0.45;
        return dir.normalize();
    };

    // The wood first, so the leaves lie over it: stems and twigs as thin tapered tubes, dark at the foot.
    const { sides, segs } = CROWN.tube;
    for (const twig of twigs) {
        const along = twig.to.clone().sub(twig.from);
        const dir = along.clone().normalize();
        const side = new THREE.Vector3().crossVectors(Math.abs(dir.y) < 0.9 ? UP : ACROSS, dir).normalize();
        const other = new THREE.Vector3().crossVectors(dir, side);
        const ring = (i: number, j: number): [THREE.Vector3, THREE.Vector3] => {
            const t = i / segs;
            const a = (j / sides) * Math.PI * 2;
            const n = side.clone().multiplyScalar(Math.cos(a)).addScaledVector(other, Math.sin(a));
            const p = twig.from.clone().addScaledVector(along, t).addScaledVector(n, twig.r * (1 - t * 0.7));
            return [p, n];
        };
        for (let i = 0; i < segs; i++) {
            for (let j = 0; j < sides; j++) {
                const quad = [ring(i, j), ring(i + 1, j), ring(i + 1, j + 1), ring(i, j + 1)];
                for (const q of [0, 1, 2, 0, 2, 3]) {
                    const [p, n] = quad[q];
                    const h = Math.min(1, Math.max(0, p.y / maxY));
                    c.copy(WOOD_DARK).lerp(WOOD_LIGHT, h * 0.8 + 0.2 * (n.dot(UP) * 0.5 + 0.5));
                    c.multiplyScalar(lerp(CROWN.foot.dark, 1, smoothstep(0, CROWN.foot.height, p.y)));
                    const normal = n.clone().lerp(p.clone().sub(heart).normalize(), 0.8).normalize();
                    soup.vertex(p, normal, c, 0.5, 0.5, sway(h) * h);
                }
            }
        }
        for (let i = 0; i < twig.cards; i++) {
            const t = 1 - (i / Math.max(1, twig.cards)) * 0.34;
            const p = twig.from.clone().addScaledVector(along, t);
            const facing = dir.clone().addScaledVector(randomDir(), 0.9).normalize();
            card(p, facing, twig.size * (0.85 + 0.3 * rng()), rng() * Math.PI * 2, twig.from, 1, twig.blossom ?? false);
        }
    }

    // The lobes: a dark core each, then its cards, inner layer first.
    const share = lobes.map(k => k.r * k.r * (k.sy ?? 1));
    const total = share.reduce((sum, w) => sum + w, 0);
    const budget = Math.floor((build.triangles - fixedTriangles(build)) / 2);
    let given = 0;
    lobes.forEach((k, li) => {
        const sy = k.sy ?? 1;
        const at = (dir: THREE.Vector3, out: number) => k.c.clone().add(v3(dir.x * k.r * out, dir.y * k.r * out * sy, dir.z * k.r * out));
        const core = new THREE.IcosahedronGeometry(k.r * CROWN.core, 0);
        const cp = core.getAttribute('position');
        for (let i = 0; i < cp.count; i++) {
            const p = new THREE.Vector3().fromBufferAttribute(cp, i);
            p.multiplyScalar(1 + noise3(p.x * 3 + k.c.x, p.y * 3, p.z * 3 + k.c.z) * CROWN.lumps);
            p.y *= sy;
            p.add(k.c);
            const t = shade(p, p.clone().sub(k.c).normalize().y, CROWN.coreShade, false);
            soup.vertex(p, normalAt(p, k.c), c, 0.5, 0.5, sway(t));
        }
        core.dispose();
        // The last lobe takes what rounding left, so the build spends its budget exactly.
        const count = li === lobes.length - 1 ? budget - given : Math.round((budget * share[li]) / total);
        given += count;
        const inner = Math.round(count * CROWN.inner.share);
        for (let i = 0; i < count; i++) {
            const dir = randomDir();
            if (i < inner) {
                const { out, size, shade: layer } = CROWN.inner;
                card(at(dir, out[0] + out[1] * rng()), dir, k.r * (size[0] + size[1] * rng()), rng() * Math.PI * 2, k.c, layer, false);
                continue;
            }
            const { out, size } = CROWN.outer;
            const s = k.r * (size[0] + size[1] * rng());
            const blossom = build.blossom !== undefined && dir.y > -0.1 && k.c.y + dir.y * k.r * sy > maxY * 0.45 && rng() < build.blossom;
            if (rng() < CROWN.ragged) {
                // Edge-on across the rim: its face holds the way out, so half the card stands past the lobe.
                const facing = new THREE.Vector3().crossVectors(dir, randomDir()).normalize();
                if (facing.lengthSq() < 0.5) facing.copy(ACROSS);
                card(at(dir, 0.92 + 0.12 * rng()), facing, s, rng() * Math.PI * 2, k.c, 1, blossom);
            } else {
                const facing = dir.clone().addScaledVector(randomDir(), 0.45).normalize();
                card(at(dir, out[0] + out[1] * rng()), facing, s, rng() * Math.PI * 2, k.c, 1, blossom);
            }
        }
    });
    // A hair inside the limit, so the float32 positions never round past it.
    fitReach(soup, build.reach * (1 - 1e-6));
    return soup.geometry();
}

/**
 * The palette bushes' reach from their axis at scale 1: under the flowers'
 * keep-out (`HEDGE_BUSH_REACH`, 0.61, in `camp-3d-wild-flower-host.ts`).
 */
export const BUSH_REACH = 0.6;

/** The palette bushes' three builds; a seed picks one (`seed % 3`), so the camps' seeds 11, 12 and 13 grow each once. */
export type BushForm = 'mound' | 'tuft' | 'sprawl';
const BUSH_FORMS: readonly BushForm[] = ['mound', 'tuft', 'sprawl'];

/**
 * Each build's triangles: at most what the leaf-card canopy drew for it
 * (2026-11-24: seed 12, three clumps, 306; seeds 11 and 13, four, 408; the
 * shrubs 408, 588 and 510), so the cover's triangle caps hold.
 */
export const CROWN_TRIANGLES = {
    mound: 270, tuft: 340, sprawl: 360, upright: 330, spreading: 500, flowering: 420,
} as const;

/**
 * The palette bushes:
 * - `mound`: a lopsided mound, one big lobe leaning off the axis and a small
 *   low one across a notch from it, a third on top, two twigs poking out;
 * - `tuft`: four small lobes held up on their own woody stems, with gaps
 *   between them, two shoots past the top;
 * - `sprawl`: a low dome of lobes in a horseshoe round a gap where its stems
 *   show, three twigs arching out of the gap.
 */
function bushBuild(form: BushForm, r: Rng): CrownBuild {
    const lean = r() * Math.PI * 2;
    const triangles = CROWN_TRIANGLES[form];
    if (form === 'mound') {
        const across = lean + Math.PI + (r() - 0.5) * 0.8;
        const lobes: Lobe[] = [
            { c: polar(lean, 0.12, 0.4), r: 0.36, sy: 0.86 },
            { c: polar(across, 0.3, 0.24), r: 0.22 + r() * 0.04 },
            { c: polar(lean + Math.PI / 2 + (r() - 0.5), 0.1, 0.64), r: 0.22 },
        ];
        const twigs: Twig[] = [0, 1].map(i => {
            const a = lean + (i ? 1.9 : -1.4) + (r() - 0.5) * 0.5;
            return { from: v3(0, 0.34, 0), to: polar(a, 0.4, 0.7 + r() * 0.08), r: 0.012, cards: 3, size: 0.2 };
        });
        return { lobes, twigs, triangles, reach: BUSH_REACH };
    }
    if (form === 'tuft') {
        const lobes: Lobe[] = [];
        const twigs: Twig[] = [];
        for (let i = 0; i < 4; i++) {
            const a = lean + i * 1.75 + (r() - 0.5) * 0.5;
            const d = 0.16 + r() * 0.14;
            const c = i === 0 ? polar(a, 0.06, 0.7) : polar(a, d, 0.34 + r() * 0.2);
            const lobe = { c, r: i === 0 ? 0.24 : 0.19 + r() * 0.06 };
            lobes.push(lobe);
            twigs.push({ from: polar(a, 0.03, -0.02), to: c.clone().add(v3(0, -lobe.r * 0.2, 0)), r: 0.024, cards: 0, size: 0 });
        }
        for (const a of [lean + 0.6, lean - 2.2]) twigs.push({ from: v3(0, 0.55, 0), to: polar(a + (r() - 0.5) * 0.4, 0.3, 0.84 + r() * 0.06), r: 0.011, cards: 3, size: 0.18 });
        return { lobes, twigs, triangles, reach: BUSH_REACH };
    }
    // sprawl: the horseshoe opens toward `lean`.
    const lobes: Lobe[] = [-1.35, -0.5, 0.45, 1.3].map(o => ({
        c: polar(lean + Math.PI + o + (r() - 0.5) * 0.3, 0.26 + r() * 0.06, 0.24 + r() * 0.12), r: 0.22 + r() * 0.07, sy: 0.85,
    }));
    lobes.push({ c: polar(lean + Math.PI, 0.08, 0.5), r: 0.24 });
    const twigs: Twig[] = [
        { from: polar(lean, 0.02, -0.02), to: polar(lean + 0.5, 0.16, 0.3), r: 0.024, cards: 0, size: 0 },
        { from: polar(lean, 0.02, -0.02), to: polar(lean - 0.5, 0.18, 0.26), r: 0.022, cards: 0, size: 0 },
    ];
    for (let i = 0; i < 3; i++) {
        const a = lean + (i - 1) * 0.7 + (r() - 0.5) * 0.3;
        twigs.push({ from: polar(a, 0.1, 0.24), to: polar(a, 0.44 + r() * 0.06, 0.52 + r() * 0.2), r: 0.011, cards: 3, size: 0.19 });
    }
    return { lobes, twigs, triangles, reach: BUSH_REACH };
}

/** A palette bush: one of three builds (`BushForm`, by `seed % 3`), in `pal`. */
export function bush(seed: number, pal: Palette): THREE.BufferGeometry {
    const r = mulberry32(seed);
    return crown(bushBuild(bushForm(seed), r), r, pal);
}

/** Which of the bush builds a seed grows. */
export function bushForm(seed: number): BushForm {
    return BUSH_FORMS[((seed % 3) + 3) % 3];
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
 * Each shrub's footprint at scale 1: its reach from its axis as the
 * leaf-card canopy built it (2026-11-24, `shrub(kind, 31 + k)`, to the
 * float). The scatter keeps this much ground clear round each shrub
 * (`CampFoliage.placeShrubs`), so the shrubs stand exactly where they did,
 * and each build is held inside it.
 */
export const SHRUB_REACH: Readonly<Record<ShrubKind, number>> = {
    upright: 0.4352704777580393,
    spreading: 0.8118689544034342,
    flowering: 0.6798422636402133,
};

/**
 * The shrubs' builds:
 * - `upright`: a privet about 1.35 tall, its lobes stacked in a zigzag up a
 *   bare woody stem, one pushed out of line, shoots past its top;
 * - `spreading`: a low mound about 1.6 across, flat lobes in a broken ring
 *   (one slot left open) round a central one, stems arching out under them
 *   and twigs trailing past them on the ground;
 * - `flowering`: a loose rounded bush whose outer cards and sprigs flower in
 *   its palette's light, dotted over the green rather than capping it.
 */
function shrubBuild(kind: ShrubKind, r: Rng): CrownBuild {
    const lean = r() * Math.PI * 2;
    const triangles = CROWN_TRIANGLES[kind];
    const reach = SHRUB_REACH[kind];
    if (kind === 'upright') {
        const out = 1 + Math.floor(r() * 4);
        const lobes: Lobe[] = Array.from({ length: 5 }, (_, i) => ({
            c: polar(lean + i * 2.4, i === out ? 0.13 : 0.06, 0.36 + i * 0.22), r: 0.25 - i * 0.03, sy: 0.9,
        }));
        const twigs: Twig[] = [
            { from: v3(0, -0.02, 0), to: polar(lean, 0.04, 1.02), r: 0.034, cards: 0, size: 0 },
            { from: v3(0, 1.0, 0), to: polar(lean + 1, 0.12, 1.3), r: 0.011, cards: 3, size: 0.17 },
            { from: v3(0, 0.95, 0), to: polar(lean - 2, 0.1, 1.26), r: 0.011, cards: 3, size: 0.17 },
            { from: v3(0, 0.62, 0), to: polar(lean + 3.1, 0.34, 0.84), r: 0.011, cards: 3, size: 0.17 },
        ];
        return { lobes, twigs, triangles, reach };
    }
    if (kind === 'spreading') {
        const gap = Math.floor(r() * 7);
        const lobes: Lobe[] = [];
        for (let i = 0; i < 7; i++) {
            if (i === gap) continue;
            const a = lean + (i / 7) * Math.PI * 2 + (r() - 0.5) * 0.4;
            lobes.push({ c: polar(a, 0.34 + r() * 0.14, 0.15 + r() * 0.08), r: 0.21 + r() * 0.06, sy: 0.72 });
        }
        lobes.push({ c: v3(0, 0.3, 0), r: 0.3, sy: 0.8 });
        const twigs: Twig[] = [0, 2, 4].map(i => {
            const a = lean + ((gap + 0.5 + i) / 7) * Math.PI * 2;
            return { from: v3(0, -0.02, 0), to: polar(a, 0.36, 0.14), r: 0.022, cards: 0, size: 0 };
        });
        for (let i = 0; i < 3; i++) {
            const a = lean + ((gap + (i - 1) * 1.6) / 7) * Math.PI * 2 + (r() - 0.5) * 0.3;
            twigs.push({ from: polar(a, 0.3, 0.14), to: polar(a, 0.62 + r() * 0.08, 0.12 + r() * 0.08), r: 0.011, cards: 3, size: 0.2 });
        }
        return { lobes, twigs, triangles, reach };
    }
    const lobes: Lobe[] = Array.from({ length: 4 }, (_, i) => ({
        c: polar(lean + i * 1.9 + (r() - 0.5) * 0.6, i === 0 ? 0.04 : 0.18 + r() * 0.1, i === 0 ? 0.52 : 0.3 + r() * 0.16),
        r: i === 0 ? 0.32 : 0.24 + r() * 0.06,
    }));
    const twigs: Twig[] = [{ from: v3(0, -0.02, 0), to: polar(lean + 0.4, 0.06, 0.3), r: 0.026, cards: 0, size: 0 }];
    for (let i = 0; i < 5; i++) {
        const a = lean + i * 1.26 + (r() - 0.5) * 0.4;
        twigs.push({ from: polar(a, 0.12, 0.46), to: polar(a, 0.38 + r() * 0.1, 0.72 + r() * 0.14), r: 0.011, cards: 3, size: 0.2, blossom: true });
    }
    return { lobes, twigs, triangles, reach, blossom: 0.3 };
}

/**
 * A shrub of another build than the palette bushes' (`shrubBuild`). `pal` is
 * a camp's own colors for it (`CampBiomeShrubPalettes`), absent the
 * Forest's; the shape is the seed's alone.
 */
export function shrub(kind: ShrubKind, seed: number, pal: Palette = SHRUB_PALETTES[kind]): THREE.BufferGeometry {
    const r = mulberry32(seed);
    return crown(shrubBuild(kind, r), r, pal);
}

/**
 * The palette bushes' hedge for the software row (`CampFoliage`), where the
 * cards' cut-out overdraw was most of the Garden's frame: one opaque mound,
 * no cards, in the `mound` bush's outline (its lobes a little fuller, to the
 * cards' edge), so the hedge keeps the leaf bushes' lopsided silhouette and
 * the notch between its lobes. One welded 80-triangle sphere whose every
 * vertex is pushed out along its ray to the lobes' outermost surface, its
 * foot flat on the ground, leafy lumps on it, dark at the foot and in the
 * creases between lobes, light on top. Held to `BUSH_REACH`.
 */
export function solidBush(seed: number, pal: Palette): THREE.BufferGeometry {
    const r = mulberry32(seed);
    const lobes = bushBuild('mound', r).lobes.map(k => ({ c: k.c, r: k.r * 1.12, sy: k.sy ?? 1 }));
    const centre = new THREE.Vector3();
    for (const k of lobes) centre.add(k.c);
    centre.divideScalar(lobes.length);
    let geometry: THREE.BufferGeometry = new THREE.IcosahedronGeometry(1, 1);
    geometry.deleteAttribute('uv');
    geometry.deleteAttribute('normal');
    const welded = mergeVertices(geometry);
    geometry.dispose();
    geometry = welded;
    const position = geometry.getAttribute('position');
    const o = r() * 100;
    const dir = new THREE.Vector3();
    const v = new THREE.Vector3();
    const crease = new Float32Array(position.count);
    for (let i = 0; i < position.count; i++) {
        dir.fromBufferAttribute(position, i).normalize();
        // The farthest lobe surface along the ray (a lobe squashed upright is a sphere in its own y).
        let far = 0.12;
        let lobe: (typeof lobes)[number] | null = null;
        for (const k of lobes) {
            const d = v3(dir.x, dir.y / k.sy, dir.z);
            const oc = v3(centre.x - k.c.x, (centre.y - k.c.y) / k.sy, centre.z - k.c.z);
            const a = d.lengthSq();
            const b = oc.dot(d);
            const disc = b * b - a * (oc.lengthSq() - k.r * k.r);
            if (disc < 0) continue;
            const t = (-b + Math.sqrt(disc)) / a;
            if (t > far) {
                far = t;
                lobe = k;
            }
        }
        // How square the ray meets its lobe's surface: 1 on a lobe's crown, falling into the creases between lobes.
        crease[i] = lobe ? v.copy(centre).addScaledVector(dir, far).sub(lobe.c).normalize().dot(dir) : 0;
        v.copy(centre).addScaledVector(dir, far * (1 + noise3(dir.x * 3 + o, dir.y * 3, dir.z * 3) * 0.08));
        position.setXYZ(i, v.x, Math.max(v.y, 0.02), v.z);
    }
    // Held to the bushes' reach, as they are.
    let reach = 0;
    for (let i = 0; i < position.count; i++) reach = Math.max(reach, Math.hypot(position.getX(i), position.getZ(i)));
    if (reach > BUSH_REACH) for (let i = 0; i < position.count; i++) position.setXYZ(i, position.getX(i) * (BUSH_REACH / reach), position.getY(i), position.getZ(i) * (BUSH_REACH / reach));
    geometry.computeVertexNormals();
    position.needsUpdate = true;
    const colour = new Float32Array(position.count * 3);
    const c = new THREE.Color();
    let top = 0;
    for (let i = 0; i < position.count; i++) top = Math.max(top, position.getY(i));
    for (let i = 0; i < position.count; i++) {
        const t = smoothstep(0.05, top, position.getY(i));
        c.copy(pal[0]).lerp(pal[1], smoothstep(0, 0.6, t)).lerp(pal[2], smoothstep(0.6, 1, t) * 0.7);
        c.multiplyScalar(0.9 + 0.2 * valueNoise(position.getX(i) * 5 + o, position.getZ(i) * 5));
        c.multiplyScalar(lerp(0.72, 1, smoothstep(0.2, 0.75, crease[i])));
        c.multiplyScalar(lerp(CROWN.foot.dark, 1, smoothstep(0, CROWN.foot.height, position.getY(i))));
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
 * A card's cutout: `pointed`, the slice's lens leaves round an opaque core
 * (the trees'), or `sprig` (the bushes' and shrubs', #4818): a few twigs
 * radiating from a small hub, oval leaves along each, with open gaps between
 * the twigs, so a card's edge is leaves and air, never a disc. Its leaves
 * darken toward the hub and lighten toward the tips and their own rims: the
 * dark inside and lit edges the crown's vertex colour then deepens.
 */
export type LeafShape = 'pointed' | 'sprig';

export function leafClusterPixels(size: number, seed = 5, shape: LeafShape = 'pointed'): Uint8Array {
    if (shape === 'sprig') return sprigPixels(size, seed);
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
                const half = 0.4 * s * (1 - along * along);
                if (half <= 0 || Math.abs(u) > half) continue;
                const rib = Math.abs(u) < 0.75 * k && Math.abs(v) < 0.8 * s;
                paint(x, y, rib ? Math.round(grey * 0.82) : grey);
            }
        }
    }
    return data;
}

/** The sprig's twigs, and the leaves along each (before the tip's own). */
export const SPRIG = { twigs: 5, leaves: 3 } as const;

/** The `sprig` cutout (see `LeafShape`): alpha 255 on a leaf, a twig or the hub, 0 between them; greys only. */
function sprigPixels(size: number, seed: number): Uint8Array {
    const data = new Uint8Array(size * size * 4);
    const r = mulberry32(seed);
    const k = size / 256;
    const mid = 128 * k;
    const paint = (x: number, y: number, grey: number) => {
        const at = (y * size + x) * 4;
        data[at] = data[at + 1] = data[at + 2] = Math.max(0, Math.min(255, Math.round(grey)));
        data[at + 3] = 255;
    };
    const disc = (cx: number, cy: number, radius: number, grey: number) => {
        for (let y = Math.max(0, Math.floor(cy - radius)); y <= Math.min(size - 1, Math.ceil(cy + radius)); y++) {
            for (let x = Math.max(0, Math.floor(cx - radius)); x <= Math.min(size - 1, Math.ceil(cx + radius)); x++) {
                if ((x + 0.5 - cx) ** 2 + (y + 0.5 - cy) ** 2 <= radius * radius) paint(x, y, grey);
            }
        }
    };
    interface Leaf { readonly cx: number; readonly cy: number; readonly s: number; readonly turn: number; readonly grey: number; readonly f: number }
    const leaves: Leaf[] = [];
    // A few leaves round the hub, the sprig's shaded inside.
    for (let i = 0; i < 7; i++) {
        const a = (i / 7) * Math.PI * 2 + r() * 0.5;
        const d = (14 + r() * 14) * k;
        leaves.push({ cx: mid + Math.cos(a) * d, cy: mid + Math.sin(a) * d, s: (30 + r() * 6) * k, turn: a, grey: 196 + r() * 16, f: 0 });
    }
    for (let t = 0; t < SPRIG.twigs; t++) {
        const a = ((t + (r() - 0.5) * 0.6) / SPRIG.twigs) * Math.PI * 2;
        const length = (70 + r() * 24) * k;
        const ca = Math.cos(a);
        const sa = Math.sin(a);
        // The twig: a thin dark stroke from the hub out.
        for (let d = 0; d <= length; d += 0.8 * k) disc(mid + ca * d, mid + sa * d, Math.max(1, 2.6 * k * (1 - (d / length) * 0.5)), 170);
        for (let j = 0; j <= SPRIG.leaves; j++) {
            const tip = j === SPRIG.leaves;
            const f = tip ? 1 : (j + 0.7) / (SPRIG.leaves + 0.4);
            const side = tip ? 0 : j % 2 ? 1 : -1;
            const turn = a + side * (0.55 + r() * 0.35);
            const s = (tip ? 26 : 38 - 10 * f + r() * 6) * k;
            const bx = mid + ca * length * f;
            const by = mid + sa * length * f;
            // Each leaf grows off the twig, its base on it and its blade out along `turn`.
            const out = s * (tip ? 0.7 : 0.85);
            leaves.push({ cx: bx + Math.cos(turn) * out, cy: by + Math.sin(turn) * out, s, turn, grey: 206 + 40 * f + r() * 12, f });
        }
    }
    disc(mid, mid, 20 * k, 200);
    // Inside out: the outer, lighter leaves lie over the inner ones.
    leaves.sort((p, q) => p.f - q.f);
    for (const leaf of leaves) {
        const { cx, cy, s } = leaf;
        const cos = Math.cos(leaf.turn);
        const sin = Math.sin(leaf.turn);
        for (let y = Math.max(0, Math.floor(cy - s)); y <= Math.min(size - 1, Math.ceil(cy + s)); y++) {
            for (let x = Math.max(0, Math.floor(cx - s)); x <= Math.min(size - 1, Math.ceil(cx + s)); x++) {
                const dx = x + 0.5 - cx;
                const dy = y + 0.5 - cy;
                // Along the blade (-1 at its base to 1 at its tip) and across it.
                const along = (dx * cos + dy * sin) / s;
                const across = -dx * sin + dy * cos;
                if (along < -1 || along > 1) continue;
                const half = 0.46 * s * Math.sqrt(1 - along * along) * (1 - 0.22 * Math.max(0, along));
                if (half <= 0 || Math.abs(across) > half) continue;
                const edge = Math.abs(across) / half;
                const rib = Math.abs(across) < 1.1 * k && along < 0.8;
                // Dark at its base, light toward its tip and rim.
                const lit = 0.86 + 0.08 * (along * 0.5 + 0.5) + 0.1 * edge * edge;
                paint(x, y, leaf.grey * (rib ? 0.82 : lit));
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
