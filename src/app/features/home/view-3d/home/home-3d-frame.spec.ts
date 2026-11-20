import * as THREE from 'three';
import { describe, expect, it } from 'vitest';

import { HOME_3D } from '../../../../shared/config/home-3d.config';
import { HOME_3D_STAGE } from '../../config/home-3d-stage.config';
import { EXTERIOR_ID, type RoomLayout } from '../../../../shared/lib/home-layout/placement';
import { placeOrbitCamera } from '../../../../shared/lib/three/orbit-placement';
import { home3dFrameDistance, home3dVisibleHalfWidth } from './home-3d-frame';
import { home3dDoorway, home3dShell, type Home3dShell } from './home-3d-layout';

/**
 * Framing the room for the stage camera (doc 56 §4): the distance that holds
 * the whole room in the framed area — the canvas less the docked palette —
 * checked through a real three.js camera placed exactly as the scene places
 * it, so the rule and the picture cannot disagree. The yard frames by the
 * same rule (it has no wall face).
 */

const ROOM: RoomLayout = { id: 'main', w: 12, h: 8, placed: [] };
const YARD: RoomLayout = { id: EXTERIOR_ID, w: 12, h: 8, placed: [] };

/** The room's corners on the floor, the top of its back wall's face, and a room's doorway step past the open front. */
function corners(shell: Home3dShell): THREE.Vector3[] {
    const { floor } = shell;
    const xs = [floor.x - floor.w / 2, floor.x + floor.w / 2];
    const points = xs.flatMap(x => [
        new THREE.Vector3(x, 0, floor.z + floor.d / 2),
        new THREE.Vector3(x, 0, floor.z - floor.d / 2),
        new THREE.Vector3(x, shell.faceHeight, shell.wallZ),
    ]);
    if (shell.outdoors) return points;
    const door = home3dDoorway(shell);
    return [...points, new THREE.Vector3(door.x, -HOME_3D.diorama.door.step.drop, door.stepFront)];
}

/** The furthest any corner reaches from the centre, in NDC, on each axis. */
function reach(shell: Home3dShell, polar: number, aspect: number, dist: number): { x: number; y: number } {
    const camera = new THREE.PerspectiveCamera(HOME_3D.cameraFovDeg, aspect, HOME_3D.cameraNear, HOME_3D.cameraFar);
    placeOrbitCamera(camera, new THREE.Vector3(shell.centre.x, shell.centre.y, shell.centre.z), { az: 0, polar, dist });
    camera.updateProjectionMatrix();
    let x = 0;
    let y = 0;
    for (const corner of corners(shell)) {
        const ndc = corner.clone().project(camera);
        x = Math.max(x, Math.abs(ndc.x));
        y = Math.max(y, Math.abs(ndc.y));
    }
    return { x, y };
}

const LIMIT = 1 - HOME_3D.frameMargin;

describe('home3dFrameDistance — the room fills the framed area, and no more', () => {
    for (const [label, room] of [['a room', ROOM], ['the yard', YARD]] as const) {
        it(`holds ${label} inside the margin at the camera's pitch, and is tight there`, () => {
            const shell = home3dShell(room);
            const aspect = 1.2;
            const pitches = [HOME_3D_STAGE.pitch];
            const dist = home3dFrameDistance(shell, { pitches, aspect, fitWidth: true });
            let tightest = 0;
            for (const polar of pitches) {
                const at = reach(shell, polar, aspect, dist);
                expect(at.x, `x at ${polar}`).toBeLessThanOrEqual(LIMIT + 1e-6);
                expect(at.y, `y at ${polar}`).toBeLessThanOrEqual(LIMIT + 1e-6);
                tightest = Math.max(tightest, at.x, at.y);
            }
            expect(tightest).toBeCloseTo(LIMIT, 4);
        });
    }

    it('pulls back for a narrower framed area — the docked palette\'s — and fits the depth alone when asked', () => {
        const shell = home3dShell(ROOM);
        const pitches = [HOME_3D_STAGE.pitch];
        const wide = home3dFrameDistance(shell, { pitches, aspect: 16 / 9, fitWidth: true });
        const narrow = home3dFrameDistance(shell, { pitches, aspect: (16 / 9) * 0.6, fitWidth: true });
        expect(narrow).toBeGreaterThan(wide);
        const depthOnly = home3dFrameDistance(shell, { pitches, aspect: 0.5, fitWidth: false });
        expect(depthOnly).toBeCloseTo(home3dFrameDistance(shell, { pitches, aspect: 3, fitWidth: false }), 9);
        const at = reach(shell, pitches[0], 0.5, depthOnly);
        expect(at.y).toBeCloseTo(LIMIT, 4);
        // A portrait walk: wider than the view, so the camera follows along x.
        expect(at.x).toBeGreaterThan(1);
    });
});

describe('home3dVisibleHalfWidth — how far either side of the pivot the view reaches', () => {
    it('is the framed edge at the pivot\'s depth', () => {
        const shell = home3dShell(ROOM);
        const aspect = 0.75;
        const dist = 7;
        const camera = new THREE.PerspectiveCamera(HOME_3D.cameraFovDeg, aspect, HOME_3D.cameraNear, HOME_3D.cameraFar);
        const pivot = new THREE.Vector3(shell.centre.x, shell.centre.y, shell.centre.z);
        placeOrbitCamera(camera, pivot, { az: 0, polar: HOME_3D_STAGE.pitch, dist });
        camera.updateProjectionMatrix();
        const edge = pivot.clone().add(new THREE.Vector3(home3dVisibleHalfWidth(dist, aspect), 0, 0)).project(camera);
        expect(edge.x).toBeCloseTo(1, 9);
    });
});
