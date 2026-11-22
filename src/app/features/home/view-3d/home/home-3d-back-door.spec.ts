import * as THREE from 'three';
import { describe, expect, it } from 'vitest';

import { HOME_3D } from '../../../../shared/config/home-3d.config';
import { backRoomDoorCells, type RoomLayout } from '../../../../shared/lib/home-layout/placement';
import { gridToWorld } from '../../../../shared/lib/three/grid-world';
import { buildHome3dDiorama, type Home3dDiorama } from './home-3d-diorama';
import { home3dShell, type Home3dShell } from './home-3d-layout';

/**
 * The back room's door in the 3D room (owner playtest 2026-11-21: "there
 * should be a door to the backroom (kind of like the front door)"): a closed
 * panelled door in the main room's back wall, over the wall cell
 * `backRoomDoor` reserves, in the doorway's wood. It stands on the wall and
 * never in the floor: everything of it is within its own cell's width and a
 * sill's depth of the wall.
 */

const MAIN: RoomLayout = { id: 'main', w: 12, h: 8, placed: [] };
const { diorama: config } = HOME_3D;
const { backDoor } = config;
const EPS = 1e-6;

function build(shell: Home3dShell, door?: { x: number } | null): Home3dDiorama {
    return buildHome3dDiorama(shell, shell.floor.x - shell.floor.w / 2, shell.faceHeight, door);
}

function vertices(built: Home3dDiorama): THREE.Vector3[] {
    const mesh = built.group.getObjectByName('home-3d-diorama-wood') as THREE.Mesh;
    const position = mesh.geometry.getAttribute('position');
    return Array.from({ length: position.count }, (_, i) => new THREE.Vector3().fromBufferAttribute(position, i));
}

describe('the 3D main room\'s door to the back room', () => {
    const shell = home3dShell(MAIN);
    const cell = backRoomDoorCells(MAIN).wall;
    const centre = gridToWorld(shell.grid, cell.x + 0.5, 0).x;
    const half = shell.grid.cellWorld / 2;
    const without = vertices(build(shell));
    const withDoor = vertices(build(shell, cell));
    // The door's own vertices: everything the wood gained.
    const added = withDoor.slice(without.length);

    it('adds the door to the wood batch, and nothing without one', () => {
        expect(vertices(build(shell, null))).toHaveLength(without.length);
        expect(added.length).toBeGreaterThan(0);
        // The batch is appended to, so what was there is where it was.
        withDoor.slice(0, without.length).forEach((v, i) => expect(v.distanceTo(without[i])).toBeLessThan(EPS));
    });

    it('stands within its own wall cell, against the back wall, never out over the floor', () => {
        const xs = added.map(v => v.x);
        const zs = added.map(v => v.z);
        expect(Math.min(...xs)).toBeGreaterThanOrEqual(centre - half - EPS);
        expect(Math.max(...xs)).toBeLessThanOrEqual(centre + half + EPS);
        expect(Math.min(...zs)).toBeGreaterThanOrEqual(shell.wallZ - EPS);
        expect(Math.max(...zs)).toBeLessThanOrEqual(shell.wallZ + Math.max(backDoor.depth, backDoor.sill.d) + EPS);
    });

    it('is a door a walker fits through: taller than wide, under the wall\'s top', () => {
        const ys = added.map(v => v.y);
        expect(Math.min(...ys)).toBeCloseTo(0, 6);
        expect(Math.max(...ys)).toBeCloseTo(backDoor.h + backDoor.lintel, 6);
        expect(backDoor.h + backDoor.lintel).toBeLessThan(shell.faceHeight);
        expect(backDoor.h).toBeGreaterThan(backDoor.w);
    });

    it('is closed: its leaf fills the frame\'s opening at the wall', () => {
        const leaf = added.filter(v => Math.abs(v.z - (shell.wallZ + backDoor.leafDepth)) < EPS && v.y > backDoor.sill.h);
        const xs = leaf.map(v => v.x);
        expect(Math.min(...xs)).toBeLessThanOrEqual(centre - backDoor.w / 2 + EPS);
        expect(Math.max(...xs)).toBeGreaterThanOrEqual(centre + backDoor.w / 2 - EPS);
    });
});
