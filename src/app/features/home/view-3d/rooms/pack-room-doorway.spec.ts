import * as THREE from 'three';
import { describe, expect, it } from 'vitest';

import { cutAway, doorwayFrame, doorwayOf } from './pack-room-doorway';

const box = (min: [number, number, number], max: [number, number, number]): THREE.Box3 => new THREE.Box3(new THREE.Vector3(...min), new THREE.Vector3(...max));
/** A wall 4.4 long, 3.5 high and 0.4 thick, running along z. */
const WALL = box([-2.5, 0, 0], [-2.1, 3.5, 4.4]);
const wall = (): THREE.BufferGeometry => new THREE.BoxGeometry(0.4, 3.5, 4.4).translate(-2.3, 1.75, 2.2);

/** A ray through the wall, `y` up and `z` along. */
function hits(geometry: THREE.BufferGeometry, y: number, z: number): number {
    const mesh = new THREE.Mesh(geometry, new THREE.MeshBasicMaterial({ side: THREE.DoubleSide }));
    return new THREE.Raycaster(new THREE.Vector3(0, y, z), new THREE.Vector3(-1, 0, 0)).intersectObject(mesh).length;
}

function area(geometry: THREE.BufferGeometry): number {
    const at = geometry.getAttribute('position');
    const index = geometry.getIndex()!;
    let sum = 0;
    for (let i = 0; i < index.count; i += 3) {
        const [a, b, c] = [0, 1, 2].map(k => new THREE.Vector3().fromBufferAttribute(at, index.getX(i + k)));
        sum += b.sub(a).cross(c.sub(a)).length() / 2;
    }
    return sum;
}

describe('a doorway between two furnished rooms', () => {
    it('goes from the floor to the window\'s top, through the whole wall', () => {
        const hole = doorwayOf(box([-2.45, 0.6, 1], [-2.2, 3, 3]), WALL);
        expect(hole.min.toArray()).toEqual([-2.5, 0, 1]);
        expect(hole.max.toArray()).toEqual([-2.1, 3, 3]);
    });

    it('is widened to a body\'s width round a narrow window', () => {
        const hole = doorwayOf(box([-2.45, 0.6, 1], [-2.2, 3, 1.8]), WALL);
        expect(hole.max.z - hole.min.z).toBeCloseTo(1.4);
        expect((hole.max.z + hole.min.z) / 2).toBeCloseTo(1.4);
    });

    it('cuts just the opening out of the wall and leaves the rest of it whole', () => {
        const before = area(wall());
        const cut = cutAway(wall(), box([-2.6, -0.1, 1], [-2, 3, 3]));
        expect(hits(cut, 1.5, 2.03)).toBe(0);
        for (const [y, z] of [[1.5, 0.53], [1.5, 3.51], [3.2, 2.03]]) expect(hits(cut, y, z)).toBe(2);
        // Both faces lose 2 by 3, and the wall's foot 2 by its thickness.
        expect(before - area(cut)).toBeCloseTo(2 * 2 * 3 + 2 * 0.4, 3);
    });

    it('leaves a wall it does not touch as it was', () => {
        expect(area(cutAway(wall(), box([5, 0, 0], [6, 1, 1])))).toBeCloseTo(area(wall()), 5);
    });

    it('frames the opening in one paint and leaves the middle free', () => {
        const pieces = doorwayFrame(box([-2.5, 0, 1], [-2.1, 3, 3]), { u: 0.3, v: 0.7 });
        expect(pieces.reduce((sum, piece) => sum + hits(piece, 1.5, 2), 0)).toBe(0);
        expect(pieces.reduce((sum, piece) => sum + hits(piece, 1.5, 1.05), 0)).toBe(2);
        expect(new Set(pieces.flatMap(piece => [...piece.getAttribute('uv').array])).size).toBe(2);
    });
});
