import * as THREE from 'three';
import { describe, expect, it } from 'vitest';

import {
    BUSH_PALETTES, BUSH_REACH, CONIFER_PALETTES, conifer, FERN, fern, grassTuft, leafClusterPixels,
    leafClusterTexture, OAK_PALETTES, oak, rock, SHRUB_PALETTES, SHRUB_REACH, type ShrubKind,
} from './camp-3d-foliage-geometry';
import { bush, bushForm, CAMP_CROWNS, CROWN_TRIANGLES, shrub, solidBush, SPRIG, sprigPixels } from './camp-3d-crowns';
import { HEDGE_BUSH_REACH } from './camp-3d-wild-flower-host';

/** The camp's procedural plants and rocks (ticket #3338). */

const ATTRIBUTES = ['position', 'normal', 'color', 'uv', 'sway'] as const;

function sways(geometry: THREE.BufferGeometry): { min: number; max: number } {
    const sway = geometry.getAttribute('sway');
    let min = Infinity;
    let max = -Infinity;
    for (let i = 0; i < sway.count; i++) {
        min = Math.min(min, sway.getX(i));
        max = Math.max(max, sway.getX(i));
    }
    return { min, max };
}

describe('foliage builders', () => {
    const tree = oak(101, OAK_PALETTES[0]);
    const spruce = conifer(301, CONIFER_PALETTES[0]);
    const all: [string, THREE.BufferGeometry][] = [
        ['oak bark', tree.bark], ['oak leaves', tree.leaves], ['conifer bark', spruce.bark], ['conifer leaves', spruce.leaves],
        ['bush', bush(11, BUSH_PALETTES[0])], ['grass', grassTuft(9)],
        ['fern', fern(4)], ['rock', rock(1)],
    ];

    it('give every geometry the attributes the wind and the vertex colour read', () => {
        for (const [name, geometry] of all) {
            for (const attribute of ATTRIBUTES) expect(geometry.getAttribute(attribute), `${name}.${attribute}`).toBeDefined();
            const count = geometry.getAttribute('position').count;
            for (const attribute of ATTRIBUTES) expect(geometry.getAttribute(attribute).count, `${name}.${attribute}`).toBe(count);
        }
    });

    it('weigh the wind from the roots up: a trunk\'s foot barely sways, a canopy does', () => {
        expect(sways(tree.bark).min).toBeLessThan(0.01);
        expect(sways(tree.leaves).min).toBeGreaterThanOrEqual(0.35 - 1e-9);
        expect(sways(tree.leaves).max).toBeLessThanOrEqual(0.9 + 1e-9);
        expect(sways(rock(2)).max).toBe(0);
        const grass = sways(grassTuft(9));
        expect(grass.min).toBe(0);
        expect(grass.max).toBeCloseTo(0.18, 6);
    });

    it('spherize an oak\'s canopy normals toward its centre, so it shades as one soft volume', () => {
        const position = tree.leaves.getAttribute('position');
        const normal = tree.leaves.getAttribute('normal');
        const centre = new THREE.Vector3();
        for (let i = 0; i < position.count; i++) centre.add(new THREE.Vector3().fromBufferAttribute(position, i));
        centre.divideScalar(position.count);
        let outward = 0;
        for (let i = 0; i < position.count; i++) {
            const out = new THREE.Vector3().fromBufferAttribute(position, i).sub(centre).normalize();
            if (new THREE.Vector3().fromBufferAttribute(normal, i).dot(out) > 0) outward++;
        }
        expect(outward / position.count).toBeGreaterThan(0.9);
    });

    it('grows the same plant from the same seed, and another from another', () => {
        const again = oak(101, OAK_PALETTES[0]);
        expect(Array.from(again.leaves.getAttribute('position').array)).toEqual(Array.from(tree.leaves.getAttribute('position').array));
        expect(oak(108, OAK_PALETTES[0]).leaves.getAttribute('position').count).not.toBe(0);
        expect(Array.from(oak(108, OAK_PALETTES[0]).bark.getAttribute('position').array.slice(0, 30)))
            .not.toEqual(Array.from(tree.bark.getAttribute('position').array.slice(0, 30)));
    });

    it('stand a conifer taller than an oak, in tiers', () => {
        spruce.leaves.computeBoundingBox();
        tree.leaves.computeBoundingBox();
        expect(spruce.leaves.boundingBox!.max.y).toBeGreaterThan(4);
        expect(tree.leaves.boundingBox!.max.y).toBeLessThan(spruce.leaves.boundingBox!.max.y);
    });
});

describe('solidBush (the software row\'s hedge)', () => {
    it('is one opaque lobed mound about a leaf bush\'s size, its foot on the ground, shaded dark at the foot to light on top', () => {
        const pal = BUSH_PALETTES[0];
        const mound = solidBush(7, pal);
        mound.computeBoundingBox();
        const box = mound.boundingBox!;
        expect(box.min.y).toBeLessThan(0.05);
        expect(box.max.y).toBeGreaterThan(0.75);
        expect(box.max.y).toBeLessThan(1.1);
        expect(box.max.x - box.min.x).toBeGreaterThan(0.85);
        expect(reachOf(mound)).toBeLessThanOrEqual(HEDGE_BUSH_REACH);
        // At most the 80 triangles the one sphere drew before, and no cards: nothing to cut out.
        expect(trianglesOf(mound)).toBeLessThanOrEqual(BEFORE.solid);
        expect(mound.getAttribute('uv')).toBeUndefined();
        const colour = mound.getAttribute('color');
        const position = mound.getAttribute('position');
        let low = 0;
        let high = 0;
        for (let i = 0; i < position.count; i++) {
            if (position.getY(i) === box.min.y) low = Math.max(low, colour.getY(i));
            if (position.getY(i) === box.max.y) high = Math.max(high, colour.getY(i));
        }
        expect(high).toBeGreaterThan(low);
        expect(mound.getAttribute('normal')).toBeDefined();
        mound.dispose();
    });

    it('is lopsided like the leaf bushes, not a sphere: its outline\'s reach varies round its axis', () => {
        const mound = solidBush(7, BUSH_PALETTES[0]);
        const position = mound.getAttribute('position');
        const reach = Array.from({ length: 8 }, () => 0);
        for (let i = 0; i < position.count; i++) {
            const a = Math.atan2(position.getZ(i), position.getX(i));
            const at = Math.floor(((a + Math.PI) / (Math.PI * 2)) * 8) % 8;
            reach[at] = Math.max(reach[at], Math.hypot(position.getX(i), position.getZ(i)));
        }
        expect(Math.min(...reach)).toBeLessThan(Math.max(...reach) * 0.8);
        mound.dispose();
    });
});

describe('leaf cluster cutout', () => {
    const size = 64;
    const pixels = leafClusterPixels(size);

    it('is all or nothing: alpha 255 on a leaf, 0 between them, never between', () => {
        let opaque = 0;
        for (let i = 3; i < pixels.length; i += 4) {
            expect([0, 255]).toContain(pixels[i]);
            if (pixels[i] === 255) opaque++;
        }
        const share = opaque / (size * size);
        expect(share).toBeGreaterThan(0.25);
        expect(share).toBeLessThan(0.9);
    });

    it('has an opaque core, where the canopy cores sample it', () => {
        const at = ((size / 2) * size + size / 2) * 4;
        expect(pixels[at + 3]).toBe(255);
    });

    it('is a light grey the vertex colour tints, with no mipmaps to fade its cut', () => {
        for (let i = 0; i < pixels.length; i += 4) {
            if (pixels[i + 3] === 0) continue;
            expect(pixels[i]).toBe(pixels[i + 1]);
            expect(pixels[i]).toBeGreaterThan(150);
        }
        const texture = leafClusterTexture(size);
        expect(texture.generateMipmaps).toBe(false);
        expect(texture.minFilter).toBe(THREE.LinearFilter);
        expect(texture.colorSpace).toBe(THREE.SRGBColorSpace);
        texture.dispose();
    });
});

/** A vertex colour's luminance. */
function luminanceAt(geometry: THREE.BufferGeometry, i: number): number {
    const colour = geometry.getAttribute('color');
    return 0.2126 * colour.getX(i) + 0.7152 * colour.getY(i) + 0.0722 * colour.getZ(i);
}

/** The mean of `f` over the vertices `keep` picks. */
function meanOf(geometry: THREE.BufferGeometry, keep: (p: THREE.Vector3) => boolean, f: (i: number) => number): number {
    const position = geometry.getAttribute('position');
    const p = new THREE.Vector3();
    let sum = 0;
    let n = 0;
    for (let i = 0; i < position.count; i++) {
        p.fromBufferAttribute(position, i);
        if (!keep(p)) continue;
        sum += f(i);
        n++;
    }
    return n ? sum / n : NaN;
}

describe('the soft cover (owner 2026-11-23: no hard jagged silhouettes)', () => {
    it('builds a fern of arching fronds, each pairs of rounded three-triangle leaflets and one at its tip', () => {
        const geometry = fern(4);
        const triangles = geometry.getAttribute('position').count / 3;
        expect(triangles).toBe(FERN.fronds * (FERN.pairs * 2 + 1) * 3);
        // Arched: every frond rises off the ground and comes back down toward its tip.
        const box = new THREE.Box3().setFromBufferAttribute(geometry.getAttribute('position') as THREE.BufferAttribute);
        expect(box.max.y).toBeGreaterThan(0.18);
        expect(box.max.y).toBeLessThan(0.5);
        // Normals lean out from the crown and up; dark at its heart, light at the tips, darkest at the foot.
        const position = geometry.getAttribute('position');
        const normal = geometry.getAttribute('normal');
        const p = new THREE.Vector3();
        const n = new THREE.Vector3();
        for (let i = 0; i < position.count; i++) {
            p.fromBufferAttribute(position, i);
            n.fromBufferAttribute(normal, i);
            expect(n.y).toBeGreaterThan(0);
            if (Math.hypot(p.x, p.z) > 0.1) expect(n.x * p.x + n.z * p.z).toBeGreaterThan(0);
        }
        const heart = meanOf(geometry, q => Math.hypot(q.x, q.z) < 0.15, i => luminanceAt(geometry, i));
        const tips = meanOf(geometry, q => Math.hypot(q.x, q.z) > 0.4, i => luminanceAt(geometry, i));
        expect(tips).toBeGreaterThan(heart * 1.3);
        const { min, max } = sways(geometry);
        expect(min).toBeLessThan(0.01);
        expect(max).toBeCloseTo(0.3, 2);
    });

    for (const [name, geometry] of [
        ['bush', bush(11, BUSH_PALETTES[0])], ['upright shrub', shrub('upright', 31)], ['spreading shrub', shrub('spreading', 32)],
    ] as const) {
        it(`shades the ${name} as a rounded mass: normals out from its heart, dark inside to light outside, darkest at its foot`, () => {
            const position = geometry.getAttribute('position');
            const normal = geometry.getAttribute('normal');
            const box = new THREE.Box3().setFromBufferAttribute(position as THREE.BufferAttribute);
            const heart = box.getCenter(new THREE.Vector3());
            heart.y = box.min.y + (box.max.y - box.min.y) * 0.35;
            const p = new THREE.Vector3();
            const n = new THREE.Vector3();
            let outward = 0;
            for (let i = 0; i < position.count; i++) {
                p.fromBufferAttribute(position, i);
                n.fromBufferAttribute(normal, i);
                if (n.dot(p.sub(heart)) > 0) outward++;
            }
            expect(outward / position.count).toBeGreaterThan(0.95);
            // The quarter of its vertices nearest its heart against the quarter farthest out.
            const byReach = Array.from({ length: position.count }, (_, i) => i)
                .sort((a, b) => p.fromBufferAttribute(position, a).distanceTo(heart) - n.fromBufferAttribute(position, b).distanceTo(heart));
            const quarter = Math.floor(position.count / 4);
            const mean = (list: number[]) => list.reduce((sum, i) => sum + luminanceAt(geometry, i), 0) / list.length;
            expect(mean(byReach.slice(-quarter))).toBeGreaterThan(mean(byReach.slice(0, quarter)));
            const foot = meanOf(geometry, q => q.y < box.min.y + 0.08, i => luminanceAt(geometry, i));
            const crown = meanOf(geometry, q => q.y > box.max.y - 0.15, i => luminanceAt(geometry, i));
            expect(crown).toBeGreaterThan(foot * 1.4);
        });
    }

    it('cuts the bushes\' cards from sprigs: all or nothing, an opaque hub where the cores sample, open air between the twigs', () => {
        const size = 128;
        const sprig = sprigPixels(size, 5);
        const mid = size / 2;
        let inner = 0;
        let innerAll = 0;
        let outer = 0;
        let outerAll = 0;
        const greys: number[] = [];
        for (let y = 0; y < size; y++) {
            for (let x = 0; x < size; x++) {
                const at = (y * size + x) * 4;
                expect([0, 255]).toContain(sprig[at + 3]);
                expect(sprig[at]).toBe(sprig[at + 1]);
                const d = Math.hypot(x + 0.5 - mid, y + 0.5 - mid) / size;
                if (d < 0.18) {
                    innerAll++;
                    if (sprig[at + 3]) inner++;
                } else if (d > 0.32 && d < 0.46) {
                    outerAll++;
                    if (sprig[at + 3]) outer++;
                }
                if (sprig[at + 3]) greys.push(sprig[at]);
            }
        }
        // The hub (uv 0.5) is solid, for the cores and the wood.
        for (const [dx, dy] of [[0, 0], [-1, 0], [0, -1], [-1, -1]]) expect(sprig[((mid + dy) * size + mid + dx) * 4 + 3]).toBe(255);
        // Dense at the heart, broken toward the edge: a card's outline is leaves and air, not a disc.
        expect(inner / innerAll).toBeGreaterThan(0.7);
        expect(outer / outerAll).toBeLessThan(0.6);
        expect(outer / outerAll).toBeGreaterThan(0.15);
        // Dark insides and lit rims: the greys span a real range.
        greys.sort((a, b) => a - b);
        expect(greys[Math.floor(greys.length * 0.05)]).toBeLessThan(greys[Math.floor(greys.length * 0.95)] * 0.8);
        expect(SPRIG.twigs).toBeGreaterThan(3);
        expect(CAMP_CROWNS.sprigTexture(size).image.data).toEqual(sprig);
    });
});

/**
 * Each build's triangles as the leaf-card canopy drew it (2026-11-24, before #4818's
 * crowns): seed 12's bush had three clumps, seeds 11 and 13 four, each 80 triangles
 * of core and its cards.
 */
const BEFORE = { bush: { 11: 408, 12: 306, 13: 408 }, upright: 408, spreading: 588, flowering: 510, solid: 80 } as const;

function trianglesOf(geometry: THREE.BufferGeometry): number {
    return (geometry.index ?? geometry.getAttribute('position')).count / 3;
}

function reachOf(geometry: THREE.BufferGeometry): number {
    const position = geometry.getAttribute('position');
    let reach = 0;
    for (let i = 0; i < position.count; i++) reach = Math.max(reach, Math.hypot(position.getX(i), position.getZ(i)));
    return reach;
}

/** The share of a build's vertices that are wood (`WOOD_*`: red over green), none of the palettes' greens. */
function woodShare(geometry: THREE.BufferGeometry): number {
    const colour = geometry.getAttribute('color');
    let wood = 0;
    for (let i = 0; i < colour.count; i++) if (colour.getX(i) > colour.getY(i) * 1.05 && colour.getX(i) > colour.getZ(i) * 1.3) wood++;
    return wood / colour.count;
}

/** A build's outline as its reach in each of 12 sectors round its axis, over its tallest. */
function profile(geometry: THREE.BufferGeometry): number[] {
    const position = geometry.getAttribute('position');
    const reach = Array.from({ length: 12 }, () => 0);
    for (let i = 0; i < position.count; i++) {
        const a = Math.atan2(position.getZ(i), position.getX(i));
        const at = Math.floor(((a + Math.PI) / (Math.PI * 2)) * 12) % 12;
        reach[at] = Math.max(reach[at], Math.hypot(position.getX(i), position.getZ(i)));
    }
    return reach;
}

describe('the bushes\' and shrubs\' crowns (#4818: "the bushes are just weird blobs")', () => {
    const bushes = ([11, 12, 13] as const).map(seed => [seed, bush(seed, BUSH_PALETTES[seed - 11])] as const);
    const kinds = Object.keys(SHRUB_PALETTES) as ShrubKind[];
    const shrubs = kinds.map((kind, k) => [kind, shrub(kind, 31 + k)] as const);

    it('grows each palette bush in its own build, one of three, and each within the flowers\' keep-out', () => {
        expect(bushes.map(([seed]) => bushForm(seed))).toEqual(['sprawl', 'mound', 'tuft']);
        for (const [seed, geometry] of bushes) {
            expect(reachOf(geometry), `bush ${seed}`).toBeLessThanOrEqual(BUSH_REACH);
            expect(BUSH_REACH).toBeLessThanOrEqual(HEDGE_BUSH_REACH);
        }
        // Any seed, not only the camps': the reach is held, not lucky.
        for (let seed = 0; seed < 60; seed++) expect(reachOf(bush(seed, BUSH_PALETTES[0])), `seed ${seed}`).toBeLessThanOrEqual(HEDGE_BUSH_REACH);
    });

    it('holds every build at or under the triangles the canopy drew for it, its budget spent', () => {
        for (const [seed, geometry] of bushes) {
            expect(trianglesOf(geometry), `bush ${seed}`).toBeLessThanOrEqual(BEFORE.bush[seed]);
            expect(trianglesOf(geometry), `bush ${seed}`).toBe(CROWN_TRIANGLES[bushForm(seed)]);
        }
        for (const [kind, geometry] of shrubs) {
            expect(trianglesOf(geometry), kind).toBeLessThanOrEqual(BEFORE[kind]);
            expect(trianglesOf(geometry), kind).toBe(CROWN_TRIANGLES[kind]);
        }
    });

    it('keeps each shrub inside the footprint the scatter clears for it', () => {
        for (const [kind, geometry] of shrubs) expect(reachOf(geometry), kind).toBeLessThanOrEqual(SHRUB_REACH[kind]);
        for (const [kind, geometry] of shrubs) expect(reachOf(geometry), kind).toBeGreaterThan(SHRUB_REACH[kind] * 0.8);
    });

    it('gives each build an irregular outline: its reach round its axis is lopsided, not a circle', () => {
        for (const [name, geometry] of [...bushes, ...shrubs]) {
            const reach = profile(geometry);
            expect(Math.min(...reach), String(name)).toBeLessThan(Math.max(...reach) * 0.85);
        }
    });

    it('stands some builds on woody stems, and leaves others a leafy mound to the ground', () => {
        const stemmed = [...bushes, ...shrubs].filter(([, geometry]) => woodShare(geometry) > 0.03).map(([name]) => name);
        expect(stemmed).toEqual(expect.arrayContaining([13, 11, 'upright', 'spreading']));
        // Every build has its twigs poking out; the mound has no stems at its foot.
        for (const [name, geometry] of [...bushes, ...shrubs]) expect(woodShare(geometry), String(name)).toBeGreaterThan(0);
    });

    it('makes the six builds six shapes: no two share a footprint and height', () => {
        const sizes = [...bushes, ...shrubs].map(([, geometry]) => {
            const box = new THREE.Box3().setFromBufferAttribute(geometry.getAttribute('position') as THREE.BufferAttribute);
            const size = box.getSize(new THREE.Vector3());
            return [size.x, size.y, size.z];
        });
        for (let a = 0; a < sizes.length; a++) {
            for (let b = a + 1; b < sizes.length; b++) {
                const apart = Math.max(...sizes[a].map((v, i) => Math.abs(v - sizes[b][i])));
                expect(apart, `${a} against ${b}`).toBeGreaterThan(0.05);
            }
        }
    });

    it('darkens its inside and lights its edges: the tenth of it nearest its heart against the tenth farthest out', () => {
        for (const [name, geometry] of [...bushes, ...shrubs]) {
            const position = geometry.getAttribute('position');
            const box = new THREE.Box3().setFromBufferAttribute(position as THREE.BufferAttribute);
            const heart = box.getCenter(new THREE.Vector3());
            heart.y = box.min.y + (box.max.y - box.min.y) * 0.35;
            const p = new THREE.Vector3();
            const lums = Array.from({ length: position.count }, (_, i) => ({ d: p.fromBufferAttribute(position, i).distanceTo(heart), l: luminanceAt(geometry, i) }))
                .sort((a, b) => a.d - b.d);
            const tenth = Math.floor(lums.length / 10);
            const mean = (list: { l: number }[]) => list.reduce((sum, x) => sum + x.l, 0) / list.length;
            expect(mean(lums.slice(-tenth)), String(name)).toBeGreaterThan(mean(lums.slice(0, tenth)) * 1.3);
        }
    });

    it('flowers the flowering shrub in clusters over its green, not as a cap', () => {
        const geometry = shrubs[2][1];
        const colour = geometry.getAttribute('color');
        const position = geometry.getAttribute('position');
        const box = new THREE.Box3().setFromBufferAttribute(position as THREE.BufferAttribute);
        let blossom = 0;
        let greenTop = 0;
        for (let i = 0; i < colour.count; i++) {
            const pink = colour.getX(i) > colour.getY(i);
            if (pink) blossom++;
            else if (position.getY(i) > box.max.y - (box.max.y - box.min.y) * 0.3) greenTop++;
        }
        // A shrub in flower, mostly leaves: the blossom a minority, and green showing through it at the top.
        expect(blossom).toBeGreaterThan(colour.count * 0.05);
        expect(blossom).toBeLessThan(colour.count * 0.35);
        expect(greenTop).toBeGreaterThan(0);
    });
});
