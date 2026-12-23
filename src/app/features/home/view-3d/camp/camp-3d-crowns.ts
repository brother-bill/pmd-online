import { mulberry32 } from '@singularity/pmd-contracts';
import * as THREE from 'three';
import { mergeVertices } from 'three/addons/utils/BufferGeometryUtils.js';

import {
    BUSH_REACH, cutoutTexture, SHRUB_PALETTES, SHRUB_REACH, Soup,
    type CampCrowns, type Palette, type Rng, type ShrubKind,
} from './camp-3d-foliage-geometry';
import { layoutClumps } from './camp-3d-clumps';
import { hedgePlants } from './camp-3d-hedge';
import { campStepField } from './camp-3d-step-lift';
import { lerp, noise3, smoothstep, valueNoise } from './camp-noise';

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

/** The sprig's twigs, and the leaves along each (before the tip's own). */
export const SPRIG = { twigs: 5, leaves: 3 } as const;

/**
 * The bushes' and shrubs' cutout (#4818): a few twigs radiating from a small
 * opaque hub, oval leaves along each, with open gaps between the twigs, so a
 * card's edge is leaves and air, never a disc. Its leaves darken toward the
 * hub and lighten toward the tips and their own rims: the dark inside and lit
 * edges the crown's vertex colour then deepens. Alpha 255 on a leaf, a twig
 * or the hub, 0 between them; greys only.
 */
export function sprigPixels(size: number, seed: number): Uint8Array {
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

/** The sprig cutout as a texture (`cutoutTexture`). */
export function sprigTexture(size: number): THREE.DataTexture {
    return cutoutTexture(sprigPixels(size, 5), size);
}

/** What `CampFoliage` builds its bushes and shrubs from. */
export const CAMP_CROWNS: CampCrowns = { bush, shrub, solidBush, sprigTexture, clumps: layoutClumps, hedges: hedgePlants, stepField: campStepField };
