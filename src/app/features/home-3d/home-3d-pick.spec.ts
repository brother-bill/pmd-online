import * as THREE from 'three';
import { describe, expect, it } from 'vitest';

import { HOME_3D } from '../../shared/config/home-3d.config';
import type { RoomLayout } from '../../shared/lib/home/placement';
import { gridToWorld } from '../../shared/lib/three/grid-world';
import { placeOrbitCamera } from '../../shared/lib/three/orbit-placement';
import { home3dCursorRect, home3dPickCell, home3dShell, type Home3dRay } from './home-3d-layout';
import { Home3dPicker } from './home-3d-pick';

/**
 * Pointer → cell in the 3D room (ticket #1583, step 3): the mapping the
 * codebase's first `THREE.Raycaster` feeds. The rule is the 2D scene's
 * `worldToCell` in another projection — a cell, never a verdict: outside
 * the room comes back OUTSIDE the room, for `placeAt` to refuse out loud.
 */

const ROOM: RoomLayout = { id: 'main', w: 8, h: 6, placed: [] };
const shell = home3dShell(ROOM);

/** A ray straight down onto a ground point. */
function down(x: number, z: number): Home3dRay {
    return { origin: { x, y: 10, z }, direction: { x: 0, y: -1, z: 0 } };
}

/** The ground point at a cell's centre. */
function centre(col: number, row: number) {
    return gridToWorld(shell.grid, col + 0.5, row + 0.5);
}

/** The camera at the view's own start pose (and two more), aimed at the room. */
function camera(az: number = HOME_3D.orbit.startAzimuth, polar: number = HOME_3D.orbit.startPolar): THREE.PerspectiveCamera {
    const cam = new THREE.PerspectiveCamera(HOME_3D.cameraFovDeg, 16 / 9, HOME_3D.cameraNear, HOME_3D.cameraFar);
    const pivot = new THREE.Vector3(shell.centre.x, shell.centre.y, shell.centre.z);
    const dist = Math.max(HOME_3D.orbit.startDistance, shell.span * HOME_3D.fitPerWorldUnit);
    placeOrbitCamera(cam, pivot, { az, polar, dist });
    cam.updateProjectionMatrix();
    return cam;
}

const RECT = { left: 100, top: 50, width: 1600, height: 900 };

describe('home3dPickCell — a ray to a cell', () => {
    it('maps a floor point to the cell it is in, as the 2D worldToCell does', () => {
        for (let row = 1; row < ROOM.h; row++) {
            for (let col = 0; col < ROOM.w; col++) {
                const at = centre(col, row);
                expect(home3dPickCell(ROOM, down(at.x, at.z))).toEqual({ x: col, y: row });
            }
        }
    });

    it('puts a point on a shared edge in the +x / +z cell, as Math.floor does in 2D', () => {
        const edge = gridToWorld(shell.grid, 3, 2);
        expect(home3dPickCell(ROOM, down(edge.x, edge.z))).toEqual({ x: 3, y: 2 });
    });

    it('maps a hit on the back wall\'s face to the wall row, at that column', () => {
        const column = centre(5, 0).x;
        // From the open front, level with the middle of the face.
        const ray: Home3dRay = { origin: { x: column, y: shell.faceHeight / 2, z: 5 }, direction: { x: 0, y: 0, z: -1 } };
        expect(home3dPickCell(ROOM, ray)).toEqual({ x: 5, y: 0 });
    });

    it('returns a cell outside the room for a point outside it — the store refuses that, not the picker', () => {
        const right = gridToWorld(shell.grid, ROOM.w + 1.5, 3.5);
        expect(home3dPickCell(ROOM, down(right.x, right.z))).toEqual({ x: ROOM.w + 1, y: 3 });
        const front = gridToWorld(shell.grid, 2.5, ROOM.h + 0.5);
        expect(home3dPickCell(ROOM, down(front.x, front.z))).toEqual({ x: 2, y: ROOM.h });
    });

    it('is null only for a ray that meets neither the floor nor the wall in front of it', () => {
        expect(home3dPickCell(ROOM, { origin: { x: 0, y: 1, z: 0 }, direction: { x: 0, y: 1, z: 0 } })).toBeNull();
        expect(home3dPickCell(ROOM, { origin: { x: 0, y: 1, z: 5 }, direction: { x: 0, y: 0.2, z: 1 } })).toBeNull();
    });
});

describe('Home3dPicker — the raycaster, through a real camera', () => {
    const picker = new Home3dPicker();

    for (const [label, az, polar] of [
        ['the start pose', HOME_3D.orbit.startAzimuth, HOME_3D.orbit.startPolar],
        ['the left edge of the arc, near top-down', HOME_3D.orbit.minAzimuth, HOME_3D.orbit.minPolar],
        ['the right edge of the arc, near eye level', HOME_3D.orbit.maxAzimuth, HOME_3D.orbit.maxPolar],
    ] as const) {
        it(`picks back every cell it projects, from ${label}`, () => {
            const cam = camera(az, polar);
            for (let row = 0; row < ROOM.h; row++) {
                for (let col = 0; col < ROOM.w; col++) {
                    const at = picker.project(cam, ROOM, RECT, { x: col, y: row });
                    expect(picker.pick(cam, ROOM, RECT, at.x, at.y), `cell ${col},${row}`).toEqual({ x: col, y: row });
                }
            }
        });
    }

    it('reads client px against the canvas box, so an offset canvas picks the same cell', () => {
        const cam = camera();
        const at = picker.project(cam, ROOM, RECT, { x: 2, y: 3 });
        const moved = { ...RECT, left: RECT.left + 40, top: RECT.top - 30 };
        expect(picker.pick(cam, ROOM, moved, at.x + 40, at.y - 30)).toEqual({ x: 2, y: 3 });
    });

    it('picks nothing on a canvas with no size', () => {
        expect(picker.pick(camera(), ROOM, { ...RECT, width: 0 }, 10, 10)).toBeNull();
    });
});

describe('home3dCursorRect — where the outline goes', () => {
    it('frames a floor footprint on the floor, its cells exactly', () => {
        const rect = home3dCursorRect(ROOM, { x: 2, y: 3 }, 2, 1);
        const from = gridToWorld(shell.grid, 2, 3);
        const to = gridToWorld(shell.grid, 4, 4);
        expect(rect).toEqual({ surface: 'floor', u0: from.x, u1: to.x, v0: from.z, v1: to.z });
    });

    it('frames the wall row on the wall face, floor to the top of the face', () => {
        const rect = home3dCursorRect(ROOM, { x: 1, y: 0 }, 1, 1);
        expect(rect.surface).toBe('wall');
        expect(rect.v0).toBe(0);
        expect(rect.v1).toBeCloseTo(shell.faceHeight, 12);
        expect(rect.u1 - rect.u0).toBeCloseTo(HOME_3D.cellWorld, 12);
    });
});
