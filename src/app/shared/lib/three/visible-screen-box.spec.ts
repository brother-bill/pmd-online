import * as THREE from 'three';
import { describe, expect, it } from 'vitest';

import { SCREEN_BOX_VERTEX_LIMIT, canvasPointOf, visibleScreenBox } from './visible-bounds';

/** An orthographic stand-in lens: world x right and y up, 10 px a unit, (0, 0) at the canvas's middle. */
const flat = (p: THREE.Vector3) => ({ x: 100 + p.x * 10, y: 100 - p.y * 10 });

const mesh = (geometry: THREE.BufferGeometry, visible = true) =>
    new THREE.Mesh(geometry, new THREE.MeshBasicMaterial({ visible }));

describe('visibleScreenBox', () => {
    it('measures the drawn vertices, world matrix and all, and leaves out what is hidden', () => {
        const holder = new THREE.Group();
        holder.position.set(1, 2, 0);
        // A rotated diamond: its corners are where the vertices land, not a box round its bounds.
        const diamond = mesh(new THREE.PlaneGeometry(2, 2));
        diamond.rotation.z = Math.PI / 4;
        holder.add(diamond);
        // The picture behind a model: its material hidden, it draws nothing.
        holder.add(mesh(new THREE.PlaneGeometry(10, 10), false));
        const hidden = mesh(new THREE.PlaneGeometry(10, 10));
        hidden.visible = false;
        holder.add(hidden);
        const box = visibleScreenBox([holder], flat)!;
        const r = Math.SQRT2 * 10;
        expect(box.left).toBeCloseTo(110 - r);
        expect(box.right).toBeCloseTo(110 + r);
        expect(box.top).toBeCloseTo(80 - r);
        expect(box.bottom).toBeCloseTo(80 + r);
    });

    it('measures every copy of an instanced mesh', () => {
        const copies = new THREE.InstancedMesh(new THREE.PlaneGeometry(2, 2), new THREE.MeshBasicMaterial(), 2);
        copies.setMatrixAt(0, new THREE.Matrix4().makeTranslation(-5, 0, 0));
        copies.setMatrixAt(1, new THREE.Matrix4().makeTranslation(5, 3, 0));
        expect(visibleScreenBox([copies], flat)).toEqual({ left: 40, top: 60, right: 160, bottom: 110 });
    });

    it('measures a dense mesh by its bounds\' corners', () => {
        const dense = new THREE.BufferGeometry();
        const positions = new Float32Array((SCREEN_BOX_VERTEX_LIMIT + 1) * 3);
        positions.set([-1, -1, 0, 1, 1, 0]);
        dense.setAttribute('position', new THREE.BufferAttribute(positions, 3));
        let projected = 0;
        const box = visibleScreenBox([mesh(dense)], p => {
            projected++;
            return flat(p);
        });
        expect(projected).toBe(8);
        expect(box).toEqual({ left: 90, top: 90, right: 110, bottom: 110 });
    });

    it('is null when nothing lands on the lens', () => {
        expect(visibleScreenBox([mesh(new THREE.PlaneGeometry(1, 1))], () => null)).toBeNull();
        expect(visibleScreenBox([], flat)).toBeNull();
    });

    it('canvasPointOf: a camera\'s canvas px from the top left, null behind the lens', () => {
        const camera = new THREE.PerspectiveCamera(60, 2, 0.1, 100);
        camera.position.set(0, 0, 10);
        camera.lookAt(0, 0, 0);
        camera.updateMatrixWorld();
        expect(canvasPointOf({ x: 0, y: 0, z: 0 }, camera, 400, 200)).toEqual({ x: 200, y: 100 });
        expect(canvasPointOf({ x: 0, y: 0, z: 20 }, camera, 400, 200)).toBeNull();
    });
});
