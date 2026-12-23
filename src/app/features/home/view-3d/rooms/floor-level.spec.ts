import * as THREE from 'three';
import { describe, expect, it } from 'vitest';

import { floorLevel } from './floor-level';

function slab(size: readonly [number, number, number], y: number): THREE.Mesh {
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(...size).translate(0, y - size[1] / 2, 0));
    mesh.updateMatrixWorld(true);
    return mesh;
}

describe('the height a floor is walked on at', () => {
    it('is its biggest level surface, not the skirting that stands on it', () => {
        expect(floorLevel([slab([5, 0.2, 5], 0), slab([5, 0.3, 0.1], 0.3)])).toBeCloseTo(0);
    });

    it('is the boards, not the bed under them', () => {
        expect(floorLevel([slab([5, 0.1, 5], 0), slab([4.6, 0.05, 4.6], 0.2)])).toBeCloseTo(0.2);
    });

    it('is the same for a mirrored floor', () => {
        const mesh = slab([5, 0.2, 5], 0.1);
        mesh.scale.x = -1;
        mesh.updateMatrixWorld(true);
        expect(floorLevel([mesh])).toBeCloseTo(0.1);
    });

    it('is nothing where there is no floor', () => {
        expect(floorLevel([])).toBeNull();
    });
});
