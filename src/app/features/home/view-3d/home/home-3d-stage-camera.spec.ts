import * as THREE from 'three';
import { describe, expect, it } from 'vitest';

import { HOME_3D_STAGE, type Home3dStageConfig } from '../../config/home-3d-stage.config';
import { home3dWalkFollowX } from '../../config/home-3d-walk.config';
import { orbitPosition, placeOrbitCamera } from '../../../../shared/lib/three/orbit-placement';
import { Home3dStageCamera } from './home-3d-stage-camera';

const S = HOME_3D_STAGE;
const STAGE = S.pitch;

function camera(reducedMotion = true, config?: Home3dStageConfig): Home3dStageCamera {
    return new Home3dStageCamera({ reducedMotion, config });
}

/** Run `frames` frames of 1/60 s; returns the last pose. */
function run(cam: Home3dStageCamera, frames: number) {
    let pose = cam.step(0);
    for (let i = 0; i < frames; i++) pose = cam.step(1 / 60);
    return { ...pose };
}

describe('HOME_3D_STAGE — the one angle', () => {
    it('is the side-on stage pitch, between straight down and level', () => {
        expect(STAGE).toBe(1);
        expect(STAGE).toBeGreaterThan(0);
        expect(STAGE).toBeLessThan(Math.PI / 2);
    });
});

describe('Home3dStageCamera — zoom only, never a turn', () => {
    it('starts straight on, at the stage pitch', () => {
        expect(camera().step(0)).toEqual({ az: 0, polar: STAGE, dist: S.startDistance });
        expect(camera(false).step(1 / 60)).toEqual({ az: 0, polar: STAGE, dist: S.startDistance });
    });

    it('keeps yaw 0 and the stage pitch through every input it takes', () => {
        const cam = camera(false);
        const moves = [
            () => cam.zoom(1.5),
            () => cam.zoom(-2),
            () => cam.wheel(240),
            () => cam.wheel(-600),
            () => cam.zoomTo(9),
            () => cam.fitTo(4),
            () => cam.recentre(),
            () => cam.slide(0.6),
            () => cam.track(2, 3, 1.5, 1 / 60, false),
        ];
        for (let i = 0; i < 60; i++) {
            moves[(i * 7) % moves.length]();
            const pose = cam.step(1 / 60);
            expect(pose.az).toBe(0);
            expect(pose.polar).toBe(STAGE);
        }
    });

    it('recentre brings the distance back, and nothing else moves', () => {
        const cam = new Home3dStageCamera({ reducedMotion: true, startDistance: 7 });
        cam.zoom(3);
        expect(cam.step(0)).toEqual({ az: 0, polar: STAGE, dist: 10 });
        cam.recentre();
        expect(cam.step(0)).toEqual({ az: 0, polar: STAGE, dist: 7 });
    });

    it('eases the zoom without reduced motion, and lands on the goal', () => {
        const cam = camera(false);
        cam.zoom(2);
        const first = cam.step(1 / 60).dist;
        expect(first).toBeGreaterThan(S.startDistance);
        expect(first).toBeLessThan(S.startDistance + 2);
        expect(run(cam, 600).dist).toBeCloseTo(S.startDistance + 2, 6);
    });
});

describe('Home3dStageCamera — zoom', () => {
    it('zoom and the wheel are continuous but clamped', () => {
        const cam = camera();
        cam.zoom(0.5);
        expect(cam.step(0).dist).toBe(S.startDistance + 0.5);
        cam.wheel(100);
        expect(cam.step(0).dist).toBeCloseTo((S.startDistance + 0.5) * (1 + 100 * S.zoomPerWheelPx), 9);
        cam.wheel(1e6);
        expect(cam.step(0).dist).toBe(S.maxDistance);
        cam.zoom(-1e6);
        expect(cam.step(0).dist).toBe(S.minDistance);
        cam.zoomTo(1e6);
        expect(cam.goal.dist).toBe(S.maxDistance);
    });

    it('clamps a fitted start distance too', () => {
        const cam = new Home3dStageCamera({ reducedMotion: true, startDistance: 1e6 });
        expect(cam.step(0).dist).toBe(S.maxDistance);
    });
});

describe('Home3dStageCamera — enter()', () => {
    it('turns from overhead down to the stage over enter.sec, and only then', () => {
        const cam = camera(false);
        cam.enter();
        expect(cam.isEntering).toBe(true);
        const start = cam.step(0);
        expect(start).toEqual({ az: 0, polar: S.enter.fromPolar, dist: S.startDistance });
        const polars: number[] = [];
        const frames = Math.ceil(S.enter.sec * 60) - 1;
        for (let i = 0; i < frames; i++) polars.push(cam.step(1 / 60).polar);
        // Monotonic down from overhead, still short of the stage at the last frame before sec.
        for (let i = 1; i < polars.length; i++) expect(polars[i]).toBeGreaterThan(polars[i - 1]);
        expect(polars.at(-1)).toBeLessThan(STAGE);
        expect(cam.isEntering).toBe(true);
        expect(cam.step(1 / 30)).toEqual({ az: 0, polar: STAGE, dist: S.startDistance });
        expect(cam.isEntering).toBe(false);
    });

    it('is halfway (eased) at half time', () => {
        const cam = camera(false);
        cam.enter();
        const mid = cam.step(S.enter.sec / 2).polar;
        expect(mid).toBeCloseTo((S.enter.fromPolar + STAGE) / 2, 9);
    });

    it('lands on a zoom moved during it', () => {
        const cam = camera(false);
        cam.enter();
        cam.step(S.enter.sec / 3);
        cam.zoom(1);
        cam.step(S.enter.sec);
        expect(cam.step(0)).toEqual({ az: 0, polar: STAGE, dist: S.startDistance + 1 });
    });

    it('snaps under reduced motion', () => {
        const cam = camera(true);
        cam.enter();
        expect(cam.isEntering).toBe(false);
        expect(cam.step(0)).toEqual({ az: 0, polar: STAGE, dist: S.startDistance });
    });

    it('snaps if reduced motion comes on mid-entry', () => {
        const cam = camera(false);
        cam.enter();
        cam.step(1 / 60);
        cam.setReducedMotion(true);
        expect(cam.step(1 / 60)).toEqual({ az: 0, polar: STAGE, dist: S.startDistance });
    });
});

describe('Home3dStageCamera — a view switch starts where the last view stood (owner 2026-12-19)', () => {
    const ROOM = 3;
    const VISIBLE = 1.5;
    const DT = 1 / 60;

    /** A walk-mode camera some way into a visit: zoomed, following a leader by the right wall. */
    function walked(): Home3dStageCamera {
        const cam = camera(false);
        cam.fitTo(6);
        cam.enter();
        for (let i = 0; i < 120; i++) {
            cam.step(DT);
            cam.track(2.4, ROOM, VISIBLE, DT, false);
        }
        cam.zoom(1.5);
        for (let i = 0; i < 10; i++) cam.step(DT);
        return cam;
    }

    it('the first frame after a switch equals the pose before it, and the follow with it', () => {
        const before = walked();
        const last = before.state;
        expect(last.followX).toBeGreaterThan(1);
        expect(last.pose.dist).not.toBeCloseTo(7.5, 3);

        // The incoming view: its own camera and fit (the docked editor's is farther).
        const after = camera(false);
        after.fitTo(8);
        after.resume(last);
        // A first frame's dt is however long the swap took (ThreeStage caps it at 0.1 s).
        const first = { ...after.step(0.1) };
        const x = after.track(-2, ROOM, VISIBLE, 0.1, false, VISIBLE - S.cursorMargin);
        expect(first).toEqual(last.pose);
        expect(x).toBe(last.followX);
        expect(after.isEntering).toBe(false);
    });

    it('then eases from that pose to its own goal, never by way of overhead or the room center', () => {
        const last = walked().state;
        const after = camera(false);
        after.fitTo(8);
        after.resume(last);
        after.step(DT);
        let prevDist = last.pose.dist;
        for (let i = 0; i < 600; i++) {
            const pose = after.step(DT);
            expect(pose.polar).toBe(STAGE);
            expect(pose.az).toBe(0);
            // Monotonic towards the fit: no jump elsewhere first.
            expect(pose.dist).toBeGreaterThanOrEqual(prevDist - 1e-12);
            expect(pose.dist).toBeLessThanOrEqual(8);
            prevDist = pose.dist;
        }
        expect(after.step(DT).dist).toBeCloseTo(8, 6);
    });

    it('a pose carried mid-entry stands as it was, then eases on down to the stage pitch', () => {
        const before = camera(false);
        before.enter();
        before.step(S.enter.sec / 3);
        const last = before.state;
        expect(last.pose.polar).toBeLessThan(STAGE);
        const after = camera(false);
        after.resume(last);
        expect(after.step(DT)).toEqual(last.pose);
        const polars = Array.from({ length: 600 }, () => after.step(DT).polar);
        for (let i = 1; i < polars.length; i++) expect(polars[i]).toBeGreaterThanOrEqual(polars[i - 1]);
        expect(polars.at(-1)).toBeCloseTo(STAGE, 9);
    });

    it('refuses a state that is not finite', () => {
        const cam = camera(false);
        cam.resume({ pose: { az: 0, polar: STAGE, dist: Number.NaN }, followX: 1 });
        expect(cam.step(DT)).toEqual({ az: 0, polar: STAGE, dist: S.startDistance });
        expect(cam.followX).toBe(0);
    });

    it('opened from 2D, settle stands on the fit and the first track on the leader', () => {
        const cam = camera(false);
        cam.fitTo(9);
        cam.settle();
        expect(cam.step(DT)).toEqual({ az: 0, polar: STAGE, dist: 9 });
        expect(cam.track(1.2, ROOM, VISIBLE, DT, false)).toBeCloseTo(1.2 - S.trackDeadZone, 12);
        // Only the first lands; the follow eases after it.
        const eased = home3dWalkFollowX(1.2 - S.trackDeadZone, -1 + S.trackDeadZone, ROOM, VISIBLE, DT, false);
        expect(cam.track(-1, ROOM, VISIBLE, DT, false)).toBeCloseTo(eased, 12);
    });

    it('walking in from 2D after settle still swings down from overhead, at the fit', () => {
        const cam = camera(false);
        cam.fitTo(9);
        cam.settle();
        cam.enter();
        expect(cam.step(0)).toEqual({ az: 0, polar: S.enter.fromPolar, dist: 9 });
    });
});

describe('Home3dStageCamera — track', () => {
    const ROOM = 3; // a 12-cell room's half width
    const VISIBLE = 1.5;
    const LIMIT = ROOM - VISIBLE;

    it('clamps at the side walls', () => {
        const cam = camera();
        expect(cam.track(100, ROOM, VISIBLE, 1 / 60, true)).toBe(LIMIT);
        expect(cam.track(-100, ROOM, VISIBLE, 1 / 60, true)).toBe(-LIMIT);
        const eased = camera(false);
        for (let i = 0; i < 600; i++) eased.track(100, ROOM, VISIBLE, 1 / 60, false);
        expect(eased.followX).toBeLessThanOrEqual(LIMIT);
        expect(eased.followX).toBeCloseTo(LIMIT, 6);
    });

    it('keeps a room that fits centred, wherever the leader walks', () => {
        const cam = camera();
        for (const x of [-3, -1, 0, 0.7, 3]) expect(cam.track(x, ROOM, ROOM + 0.5, 1 / 60, true)).toBe(0);
    });

    it('holds still inside the dead zone, then follows to its edge', () => {
        const cam = camera();
        const zone = S.trackDeadZone;
        expect(cam.track(zone * 0.9, ROOM, VISIBLE, 1 / 60, true)).toBe(0);
        expect(cam.track(-zone, ROOM, VISIBLE, 1 / 60, true)).toBe(0);
        expect(cam.track(1, ROOM, VISIBLE, 1 / 60, true)).toBeCloseTo(1 - zone, 9);
        expect(cam.track(0, ROOM, VISIBLE, 1 / 60, true)).toBeCloseTo(zone, 9);
    });

    it('eases with home3dWalkFollowX\'s damping past the dead zone', () => {
        const cam = camera(false);
        const dt = 1 / 60;
        const expected = home3dWalkFollowX(0, 1 - S.trackDeadZone, ROOM, VISIBLE, dt, false);
        expect(cam.track(1, ROOM, VISIBLE, dt, false)).toBeCloseTo(expected, 12);
        expect(expected).toBeGreaterThan(0);
        expect(expected).toBeLessThan(1 - S.trackDeadZone);
    });
});

describe('Home3dStageCamera — the editor: slide, a cursor kept in view, and the fit', () => {
    const ROOM = 3;
    const VISIBLE = 1.5;
    const LIMIT = ROOM - VISIBLE;
    const EDGE = VISIBLE - S.cursorMargin;

    it('a slide moves the camera along x at once and turns nothing; the next track keeps it inside the walls', () => {
        const cam = camera();
        const before = { ...cam.step(0) };
        cam.slide(0.4);
        expect(cam.followX).toBe(0.4);
        expect(cam.step(1 / 60)).toEqual(before);
        // The cursor where the camera now is: nothing to follow, the slide stands.
        expect(cam.track(0.4, ROOM, VISIBLE, 1 / 60, true, EDGE)).toBe(0.4);
        cam.slide(10);
        expect(cam.track(cam.followX, ROOM, VISIBLE, 1 / 60, true, EDGE)).toBe(LIMIT);
        cam.slide(Number.NaN);
        expect(cam.followX).toBe(LIMIT);
    });

    it('follows the cursor to the edge of the view, never to its centre', () => {
        const cam = camera();
        // Anywhere inside the view less the margin: the camera stays put.
        for (const x of [-EDGE, -0.2, 0, EDGE]) expect(cam.track(x, ROOM, VISIBLE, 1 / 60, true, EDGE)).toBe(0);
        // Past it: the camera moves just enough to bring it back to the margin.
        expect(cam.track(EDGE + 0.5, ROOM, VISIBLE, 1 / 60, true, EDGE)).toBeCloseTo(0.5, 9);
        expect(cam.track(EDGE + 0.5, ROOM, VISIBLE, 1 / 60, true, EDGE)).toBeCloseTo(0.5, 9);
    });

    it('a negative dead zone (a view narrower than its margin) centres the cursor rather than flinging it', () => {
        const cam = camera();
        expect(cam.track(1, ROOM, VISIBLE, 1 / 60, true, -2)).toBe(1);
    });

    it('fitTo moves the goal there, and makes it where recentre comes back to, within the clamps', () => {
        const cam = camera();
        cam.fitTo(9);
        expect(cam.goal.dist).toBe(9);
        cam.zoom(-3);
        cam.recentre();
        expect(cam.goal.dist).toBe(9);
        cam.fitTo(1000);
        expect(cam.goal.dist).toBe(S.maxDistance);
        cam.fitTo(0);
        expect(cam.goal.dist).toBe(S.minDistance);
    });
});

describe('Home3dStageCamera — the pose placeOrbitCamera draws', () => {
    it('is exactly { az, polar, dist }, finite', () => {
        const pose = camera().step(1 / 60);
        expect(Object.keys(pose).sort()).toEqual(['az', 'dist', 'polar']);
        for (const value of Object.values(pose)) expect(Number.isFinite(value)).toBe(true);
    });

    it('places the lens in front of the room and above it, aimed at the pivot', () => {
        const pivot = new THREE.Vector3(0.5, 0, 0);
        const lens = new THREE.PerspectiveCamera();
        const pose = camera().step(0);
        placeOrbitCamera(lens, pivot, pose);
        const at = orbitPosition(pose, pivot, new THREE.Vector3());
        expect(lens.position.distanceTo(at)).toBeLessThan(1e-9);
        expect(lens.position.x).toBeCloseTo(pivot.x, 9); // yaw 0: straight on
        expect(lens.position.y).toBeCloseTo(S.startDistance * Math.cos(STAGE), 9);
        expect(lens.position.z).toBeCloseTo(S.startDistance * Math.sin(STAGE), 9);
        const forward = lens.getWorldDirection(new THREE.Vector3());
        const toPivot = pivot.clone().sub(lens.position).normalize();
        expect(forward.distanceTo(toPivot)).toBeLessThan(1e-6);
    });
});
