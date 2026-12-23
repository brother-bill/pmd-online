import * as THREE from 'three';
import { describe, expect, it } from 'vitest';

import { PackRoomGizmo, handleDrag, handleSpot, type GizmoHandle, type GizmoKind, type GizmoPoint } from './pack-room-gizmo';

const VIEW = { width: 800, height: 600 };
const AT = new THREE.Vector3(1, 0, 1);

function setUp(kind: GizmoKind, from: readonly [number, number, number]) {
    const lens = new THREE.PerspectiveCamera(40, VIEW.width / VIEW.height, 0.1, 100);
    lens.position.set(...from);
    lens.lookAt(AT);
    lens.updateMatrixWorld(true);
    const gizmo = new PackRoomGizmo();
    new THREE.Group().add(gizmo.group);
    gizmo.place(AT, new THREE.Vector3(), kind, lens, 90, VIEW.height, null);
    const onScreen = (at: THREE.Vector3): GizmoPoint => {
        const seen = at.clone().project(lens);
        return { x: ((seen.x + 1) / 2) * VIEW.width, y: ((1 - seen.y) / 2) * VIEW.height };
    };
    const hit = (point: GizmoPoint): GizmoHandle | null => gizmo.hit(point, 10, onScreen);
    /** Where an arrow's middle is drawn. */
    const arrow = (axis: 'x' | 'y' | 'z'): GizmoPoint => {
        const along = new THREE.Vector3(+(axis === 'x'), +(axis === 'y'), +(axis === 'z')).multiplyScalar(gizmo.signOf(axis) * gizmo.group.scale.x * 0.8);
        return onScreen(along.add(AT));
    };
    return { gizmo, hit, arrow };
}

describe('the furnished rooms: the handles on a chosen piece', () => {
    it.each([[[5, 5, 6]], [[-4, 5, 6]], [[-4, 5, -5]]] as const)('takes each arrow where it is drawn, seen from %j', from => {
        const { hit, arrow } = setUp('free', from);
        for (const axis of ['x', 'y', 'z'] as const) expect(hit(arrow(axis)), axis).toBe(axis);
        expect(hit({ x: 5, y: 5 })).toBeNull();
    });

    it('points its level arrows toward the lens, so none hides behind the piece', () => {
        const { gizmo } = setUp('free', [-4, 5, 6]);
        expect([gizmo.signOf('x'), gizmo.signOf('y'), gizmo.signOf('z')]).toEqual([-1, 1, 1]);
    });

    it('offers no arrow that points straight at the lens', () => {
        const { hit, arrow } = setUp('free', [1, 9, 1.001]);
        expect(hit(arrow('y'))).not.toBe('y');
    });

    it('has only the ring for a piece that only turns', () => {
        const { gizmo, hit, arrow } = setUp('turn', [5, 5, 6]);
        for (const axis of ['x', 'y', 'z'] as const) expect([null, 'turn']).toContain(hit(arrow(axis)));
        expect(gizmo.reach().up).toBe(0);
        expect(gizmo.reach().round).toBeGreaterThan(0);
    });

    it('moves along its axis or in its plane alone, and turns the short way round', () => {
        const ray = (x: number, y: number, z: number): THREE.Ray => {
            const from = new THREE.Vector3(5, 6, 7);
            return new THREE.Ray(from, new THREE.Vector3(x, y, z).sub(from).normalize());
        };
        const drag = (handle: GizmoHandle, a: THREE.Ray, b: THREE.Ray) => handleDrag(handle, handleSpot(handle, AT, a)!, handleSpot(handle, AT, b)!);
        const along = drag('x', ray(1, 0, 1), ray(2, 0, 1));
        expect(along.x).toBeCloseTo(1);
        expect([along.y, along.z, along.turn]).toEqual([0, 0, 0]);
        const level = drag('xz', ray(1, 0, 1), ray(2, 0, 3));
        expect([level.x, level.y, level.z].map(step => Math.round(step * 100) / 100)).toEqual([1, 0, 2]);
        const across = handleDrag('turn', new THREE.Vector3(Math.PI - 0.1, 0, 0), new THREE.Vector3(-Math.PI + 0.1, 0, 0));
        expect(across.turn).toBeCloseTo(THREE.MathUtils.radToDeg(0.2));
    });
});
