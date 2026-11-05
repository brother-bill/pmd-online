import * as THREE from 'three';
import { describe, expect, it } from 'vitest';

import {
    BUSH_PALETTES, bush, CONIFER_PALETTES, conifer, fern, flowerHead, flowerStem, grassTuft, leafClusterPixels, leafClusterTexture,
    OAK_PALETTES, oak, rock, solidBush,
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
