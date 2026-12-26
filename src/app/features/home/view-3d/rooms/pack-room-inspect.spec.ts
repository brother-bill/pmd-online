import * as THREE from 'three';
import { describe, expect, it } from 'vitest';

import { PieceInspect, inspectShare, middled } from './pack-room-inspect';

const box = (w: number, h: number, d: number, at: [number, number, number] = [0, 0, 0]): THREE.Group => {
    const out = new THREE.Group();
    out.add(new THREE.Mesh(new THREE.BoxGeometry(w, h, d).translate(...at)));
    return out;
};

/** The most of the view's smaller side a shown piece takes, over a whole turn. */
function widest(inspect: PieceInspect, lens: THREE.PerspectiveCamera): number {
    let most = 0;
    const at = new THREE.Vector3();
    for (let i = 0; i < 24; i++) {
        inspect.step(0.5, lens, new THREE.Vector3(), false);
        const seen = new THREE.Box2();
        inspect.group.traverse(object => {
            const { isMesh, geometry, matrixWorld } = object as THREE.Mesh;
            const spots = isMesh ? geometry.getAttribute('position') : null;
            for (let n = 0; spots && n < spots.count; n++) {
                at.fromBufferAttribute(spots, n).applyMatrix4(matrixWorld).project(lens);
                seen.expandByPoint(new THREE.Vector2(at.x * lens.aspect, at.y));
            }
        });
        const size = seen.getSize(new THREE.Vector2());
        most = Math.max(most, Math.max(size.x, size.y) / (2 * Math.min(1, lens.aspect)));
    }
    return most;
}

describe('a piece taken up to be looked at', () => {
    it.each([[1600 / 900], [390 / 700]])('fits its box whatever its size, one after another, at %f', aspect => {
        const inspect = new PieceInspect();
        const lens = new THREE.PerspectiveCamera(32, aspect);
        lens.position.set(3, 8, 5);
        lens.lookAt(0, 0, 0);
        lens.updateMatrixWorld();
        // The second is measured while the first one's scale is still there: once it was shown many times too large.
        for (const size of [[0.1, 0.1, 0.1], [3, 2, 1], [0.2, 0.3, 0.1], [0.05, 4, 0.05]] satisfies [number, number, number][]) {
            inspect.show(size.join(), box(...size, [2, 1, -3]));
            const share = widest(inspect, lens);
            expect(share).toBeLessThan(0.46);
            expect(share).toBeGreaterThan(0.08);
        }
        inspect.dispose();
    });

    it('shows a cup as something small and a couch as something large', () => {
        expect(inspectShare(0.06)).toBe(0.2);
        expect(inspectShare(0.25)).toBeGreaterThan(0.2);
        expect(inspectShare(0.25)).toBeLessThan(inspectShare(1.2));
        expect(inspectShare(5)).toBe(inspectShare(1.2));
    });

    it('turns round its own middle, wherever the pack has it', () => {
        const piece = box(2, 1, 1, [5, 0, 0]);
        expect(middled(piece)).toBeCloseTo(Math.hypot(2, 1, 1) / 2);
        expect(new THREE.Box3().setFromObject(piece, true).getCenter(new THREE.Vector3()).length()).toBeCloseTo(0);
    });
});
