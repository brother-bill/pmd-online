import * as THREE from 'three';
import { describe, expect, it } from 'vitest';

import { HOME_3D } from '../../../shared/config/home-3d.config';
import { placeOrbitCamera } from '../../../shared/lib/three/orbit-placement';
import { CAMP_3D } from '../config/camp-3d.config';
import { camp3dOpeningShot, campHoldDistance, campOpeningPoints, campOpeningSights, campShotLens, type CampShotPoint } from './camp-opening-shot';

const ASPECT = 16 / 9;
const lens = campShotLens(ASPECT);
const flat = () => 0;

/** Each point as the camp's own camera draws it round `pivot` at `dist` (the start stop), in NDC. */
function onScreen(points: readonly CampShotPoint[], pivot: { x: number; z: number; y?: number }, dist: number) {
    const camera = new THREE.PerspectiveCamera(CAMP_3D.view.cameraFovDeg, ASPECT, CAMP_3D.view.cameraNear, CAMP_3D.view.cameraFar);
    camera.updateProjectionMatrix();
    const centre = new THREE.Vector3(pivot.x, (pivot.y ?? 0) + CAMP_3D.view.pivotRise, pivot.z);
    placeOrbitCamera(camera, centre, { az: CAMP_3D.camera.startAzimuth, polar: CAMP_3D.camera.pitch, dist });
    return points.map(p => new THREE.Vector3(p.x, p.y, p.z).project(camera));
}

/** The plain house on its door line at (0, 0), 3.5 units wide and tall, 2.6 deep. */
const house = { x: 0, y: 0, z: 0, w: 3.5, h: 3.5 };
const DEPTH = 2.6;
const edge = 1 - HOME_3D.frameMargin;

describe('campHoldDistance — the nearest distance that holds the points (closed form)', () => {
    it('puts the farthest point on the frame\'s margin, as the real camera draws it', () => {
        const points = campOpeningPoints({ x: 6, y: 0, z: -7 }, house, DEPTH);
        const pivot = { x: 3, y: 0, z: -3 };
        const dist = campHoldDistance(points, pivot, lens);
        const ndc = onScreen(points, pivot, dist);
        const widest = Math.max(...ndc.map(p => Math.max(Math.abs(p.x), Math.abs(p.y))));
        expect(widest).toBeCloseTo(edge, 6);
        for (const p of ndc) expect(p.z).toBeLessThan(1);
    });

    it('reads the ground\'s height at the pivot: the same points need less from a raised pivot over a raised house', () => {
        const points = campOpeningPoints({ x: 0, y: 2, z: 4 }, { ...house, y: 2 }, DEPTH);
        expect(campHoldDistance(points, { x: 0, y: 2, z: 0 }, lens)).toBeCloseTo(
            campHoldDistance(campOpeningPoints({ x: 0, y: 0, z: 4 }, house, DEPTH), { x: 0, y: 0, z: 0 }, lens), 9);
    });
});

describe('camp3dOpeningShot — the camp opens on the leader and the home\'s front (owner 2026-11-24)', () => {
    it('cuts nothing where the start framing round the leader already holds the home', () => {
        const leader = { x: 1, y: 0, z: 2.5 };
        expect(camp3dOpeningShot(leader, campOpeningPoints(leader, { ...house, w: 1, h: 1 }, 0.5), flat, lens)).toBeNull();
    });

    it('frames a home out of the start shot, every point inside the margin, the door line and the doorstep too', () => {
        // The Cliff's case: the home well off to one side of where the leader stands.
        const leader = { x: 9, y: 0, z: 4 };
        const points = campOpeningPoints(leader, house, DEPTH);
        expect(campHoldDistance(points, leader, lens)).toBeGreaterThan(lens.startDistance);
        const shot = camp3dOpeningShot(leader, points, flat, lens)!;
        expect(shot.holds).toBe(true);
        expect(shot.dist).toBeGreaterThanOrEqual(lens.startDistance);
        expect(shot.dist).toBeLessThanOrEqual(lens.maxDistance);
        for (const p of onScreen(points, shot, shot.dist)) {
            expect(Math.abs(p.x)).toBeLessThanOrEqual(edge + 1e-6);
            expect(Math.abs(p.y)).toBeLessThanOrEqual(edge + 1e-6);
        }
    });

    it('frames a home between the leader and the camera with its front in shot (the Spring and the Garden)', () => {
        // The house south of the leader, toward the camera: at the start framing its front fell off the bottom.
        const leader = { x: 0.5, y: 0, z: -5 };
        const points = campOpeningPoints(leader, house, DEPTH);
        const shot = camp3dOpeningShot(leader, points, flat, lens)!;
        expect(shot).not.toBeNull();
        const [, , frontLeft, frontRight, doorstep] = onScreen(points, shot, shot.dist);
        for (const p of [frontLeft, frontRight, doorstep]) expect(p.y).toBeGreaterThanOrEqual(-edge - 1e-6);
    });

    it('never comes nearer than the start distance, and stops at the camera\'s limit, saying it could not hold them', () => {
        const near = { x: 3.5, y: 0, z: 3 };
        const shot = camp3dOpeningShot(near, campOpeningPoints(near, house, DEPTH), flat, lens);
        if (shot) expect(shot.dist).toBeGreaterThanOrEqual(lens.startDistance);
        const far = { x: 60, y: 0, z: 0 };
        const wide = camp3dOpeningShot(far, campOpeningPoints(far, house, DEPTH), flat, lens)!;
        expect(wide.dist).toBe(lens.maxDistance);
        expect(wide.holds).toBe(false);
        // Centred across them all the same.
        expect(wide.x).toBeCloseTo((far.x + (house.x - house.w / 2)) / 2, 9);
    });

    it('passes over a pivot whose lens has a tree between it and the door, for one that sees it (the Canyon)', () => {
        const leader = { x: 9, y: 0, z: 4 };
        const points = campOpeningPoints(leader, house, DEPTH);
        const sights = campOpeningSights(leader, house);
        const open = camp3dOpeningShot(leader, points, flat, lens)!;
        // A line of trees just in front of where the open shot's lens stands: a lens behind it sees nothing past it.
        const lensZ = (shot: { z: number; dist: number }) => shot.z + shot.dist * Math.sin(lens.pitch);
        const treeLine = lensZ(open) - 0.5;
        const blocked = (from: CampShotPoint) => from.z > treeLine;
        const clear = camp3dOpeningShot(leader, points, flat, lens, sights, blocked)!;
        expect(lensZ(clear)).toBeLessThanOrEqual(treeLine + 1e-9);
        expect(clear.holds).toBe(true);
        // Every tree in the way: the least distance that holds them stands (searched across too, so no farther than the middle's).
        const walled = camp3dOpeningShot(leader, points, flat, lens, sights, () => true)!;
        expect(walled.holds).toBe(true);
        expect(walled.dist).toBeLessThanOrEqual(open.dist + 1e-9);
    });

    it('never trades holding the leader and the home for a clear lens (the Canyon\'s first take)', () => {
        const leader = { x: 9, y: 0, z: 4 };
        const points = campOpeningPoints(leader, house, DEPTH);
        // Every lens that could hold them is behind a tree; only lenses far too close or far are clear.
        const shot = camp3dOpeningShot(leader, points, flat, lens, campOpeningSights(leader, house), () => true)!;
        expect(shot.holds).toBe(true);
        for (const p of onScreen(points, shot, shot.dist)) {
            expect(Math.abs(p.x)).toBeLessThanOrEqual(edge + 1e-6);
            expect(Math.abs(p.y)).toBeLessThanOrEqual(edge + 1e-6);
        }
    });

    it('looks aside, across the view, for a lens the tree is not in front of', () => {
        const leader = { x: 9, y: 0, z: 4 };
        const points = campOpeningPoints(leader, house, DEPTH);
        const open = camp3dOpeningShot(leader, points, flat, lens)!;
        // A narrow trunk on the open shot's own line of sight, from its lens to the door.
        const blocked = (from: CampShotPoint) => Math.abs(from.x - open.x) < 0.5;
        const aside = camp3dOpeningShot(leader, points, flat, lens, campOpeningSights(leader, house), blocked)!;
        expect(Math.abs(aside.x - open.x)).toBeGreaterThanOrEqual(0.5);
        expect(aside.holds).toBe(true);
    });

    it('holds the whole home: its front, its top and its back\'s top, and the leader\'s head', () => {
        const points = campOpeningPoints({ x: 4, y: 1, z: 6 }, house, DEPTH);
        expect(points).toHaveLength(8);
        expect(points[1]).toEqual({ x: 4, y: 1 + CAMP_3D.opening.leaderHeight, z: 6 });
        expect(points).toContainEqual({ x: 0, y: 0, z: CAMP_3D.opening.doorstep });
        expect(points).toContainEqual({ x: 0, y: 3.5, z: -DEPTH });
    });
});
