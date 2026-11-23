import * as THREE from 'three';
import { describe, expect, it } from 'vitest';

import {
    BUSH_PALETTES, bush, CONIFER_PALETTES, conifer, FERN, fern, flowerHead, flowerStem, grassTuft, leafClusterPixels, leafClusterTexture,
    OAK_PALETTES, oak, rock, shrub, solidBush,
} from './camp-3d-foliage-geometry';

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
        ['bush', bush(11, BUSH_PALETTES[0])], ['grass', grassTuft(9)], ['flower head', flowerHead()],
        ['fern', fern(4)], ['rock', rock(1)],
    ];

    it('give every geometry the attributes the wind and the vertex colour read', () => {
        for (const [name, geometry] of all) {
            for (const attribute of ATTRIBUTES) expect(geometry.getAttribute(attribute), `${name}.${attribute}`).toBeDefined();
            const count = geometry.getAttribute('position').count;
            for (const attribute of ATTRIBUTES) expect(geometry.getAttribute(attribute).count, `${name}.${attribute}`).toBe(count);
        }
        const stem = flowerStem();
        expect(stem.getAttribute('sway')).toBeDefined();
        expect(stem.getAttribute('color')).toBeDefined();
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
    it('is one opaque mound about a leaf bush\'s size, standing on the ground, shaded dark at the foot to light on top', () => {
        const pal = BUSH_PALETTES[0];
        const mound = solidBush(7, pal);
        mound.computeBoundingBox();
        const box = mound.boundingBox!;
        expect(box.min.y).toBeLessThan(0.3);
        expect(box.max.y).toBeGreaterThan(0.75);
        expect(box.max.y).toBeLessThan(1.1);
        expect(box.max.x - box.min.x).toBeGreaterThan(1);
        expect(box.max.x - box.min.x).toBeLessThan(1.5);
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

    it('cuts the bushes\' cards from round leaves: as all-or-nothing as the trees\' pointed ones, and fuller', () => {
        const size = 128;
        const pointed = leafClusterPixels(size);
        const round = leafClusterPixels(size, 5, 'round');
        let pointedCover = 0;
        let roundCover = 0;
        for (let i = 3; i < round.length; i += 4) {
            expect([0, 255]).toContain(round[i]);
            if (round[i]) roundCover++;
            if (pointed[i]) pointedCover++;
        }
        expect(roundCover).toBeGreaterThan(pointedCover);
        expect(leafClusterTexture(size, 'round').image.data).toEqual(round);
    });
});
