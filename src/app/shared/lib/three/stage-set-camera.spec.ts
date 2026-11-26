import { describe, expect, it } from 'vitest';

import { STAGE_SET_CAMERA, STAGE_SET_MAX_AZIMUTH, type StageSetCameraConfig } from '../../config/stage-set-camera.config';
import { StageSetCamera, type StageSetCameraOptions } from './stage-set-camera';

const C = STAGE_SET_CAMERA;
const FRAME = 1 / 60;

function camera(options: Partial<StageSetCameraOptions> = {}): StageSetCamera {
    return new StageSetCamera({ reducedMotion: false, ...options });
}

/** Step `seconds` of frames, following `follow`; returns the last pose. */
function run(cam: StageSetCamera, seconds: number, follow: { x: number; z: number } | null = null) {
    let pose = cam.step(0, follow);
    for (let t = 0; t < seconds; t += FRAME) pose = cam.step(FRAME, follow);
    return pose;
}

function withStops(stops: readonly number[], startAzimuth = stops[0]): StageSetCameraConfig {
    return { ...C, stops, startAzimuth };
}

describe('StageSetCamera — the config', () => {
    it('starts on the config: fixed pitch, the start stop, the start distance, the origin', () => {
        const cam = camera();
        expect(cam.step(0, null)).toEqual({ az: 0, polar: C.pitch, dist: C.startDistance });
        expect(C.pitch).toBe(0.9);
        expect(C.stops).toEqual([-0.4, 0, 0.4]);
        expect(cam.pivot).toEqual({ x: 0, z: 0 });
        expect(cam.stop).toBe(1);
    });

    it('takes a start place and a fitted start distance, clamped', () => {
        const cam = camera({ at: { x: 3, z: -2 }, startDistance: 1000 });
        expect(cam.pivot).toEqual({ x: 3, z: -2 });
        expect(cam.step(0, null).dist).toBe(C.maxDistance);
    });

    it('refuses a stop wider than ±π/4', () => {
        expect(() => camera({ config: withStops([-0.4, 0, Math.PI / 4 + 1e-6], 0) })).toThrow(RangeError);
        expect(() => camera({ config: withStops([-Math.PI], -Math.PI) })).toThrow(RangeError);
        expect(() => camera({ config: withStops([0, Math.PI], 0) })).toThrow(RangeError);
        expect(() => camera({ config: withStops([-STAGE_SET_MAX_AZIMUTH, STAGE_SET_MAX_AZIMUTH]) })).not.toThrow();
    });

    it('refuses no stops, unsorted stops, a start off the stops and inverted distances', () => {
        expect(() => camera({ config: withStops([], 0) })).toThrow(RangeError);
        expect(() => camera({ config: withStops([0.4, 0, -0.4], 0) })).toThrow(RangeError);
        expect(() => camera({ config: withStops([0, 0], 0) })).toThrow(RangeError);
        expect(() => camera({ config: withStops([-0.4, 0.4], 0) })).toThrow(RangeError);
        expect(() => camera({ config: { ...C, minDistance: 10, maxDistance: 5 } })).toThrow(RangeError);
        expect(() => camera({ config: withStops([Number.NaN], Number.NaN) })).toThrow(RangeError);
    });
});

describe('StageSetCamera — the stops', () => {
    it('turns to the neighbouring stop and clamps at the ends, with no wrap', () => {
        const cam = camera({ reducedMotion: true });
        cam.turn(1);
        expect(cam.step(0, null).az).toBe(0.4);
        cam.turn(1);
        cam.turn(1);
        expect(cam.stop).toBe(2);
        expect(cam.step(0, null).az).toBe(0.4);
        cam.turn(-1);
        cam.turn(-1);
        cam.turn(-1);
        cam.turn(-1);
        expect(cam.stop).toBe(0);
        expect(cam.step(0, null).az).toBe(-0.4);
    });

    it('eases a turn over turnSec, smoothly and without overshoot', () => {
        const cam = camera();
        cam.turn(1);
        expect(cam.isTurning).toBe(true);
        const half = cam.step(C.turnSec / 2, null).az;
        expect(half).toBeCloseTo(0.2, 6);
        let last = half;
        for (let t = 0; t < C.turnSec; t += FRAME) {
            const az = cam.step(FRAME, null).az;
            expect(az).toBeGreaterThanOrEqual(last);
            expect(az).toBeLessThanOrEqual(0.4);
            last = az;
        }
        expect(cam.isTurning).toBe(false);
        expect(cam.step(FRAME, null).az).toBe(0.4);
    });

    it('azimuth is the pose the last step drew, mid-turn too, while goal is already the stop', () => {
        const cam = camera();
        expect(cam.azimuth).toBe(0);
        cam.turn(1);
        expect(cam.goal.az).toBe(0.4);
        expect(cam.azimuth).toBe(0);
        const pose = run(cam, C.turnSec / 2);
        expect(cam.azimuth).toBe(pose.az);
        expect(cam.azimuth).toBeGreaterThan(0);
        expect(cam.azimuth).toBeLessThan(0.4);
        run(cam, C.turnSec);
        expect(cam.azimuth).toBe(0.4);
    });

    it('a turn mid-turn eases on from where the camera is', () => {
        const cam = camera();
        cam.turn(1);
        const mid = cam.step(C.turnSec / 2, null).az;
        cam.turn(-1);
        expect(cam.step(0, null).az).toBe(mid);
        expect(run(cam, C.turnSec + FRAME).az).toBe(0);
    });

    it('never reaches the far side, whatever the input', () => {
        const cam = camera();
        let seed = 7;
        const next = () => {
            seed = (seed * 1103515245 + 12345) % 2 ** 31;
            return seed / 2 ** 31;
        };
        for (let i = 0; i < 2000; i++) {
            const roll = next();
            if (roll < 0.4) cam.turn(next() < 0.5 ? -1 : 1);
            else if (roll < 0.5) cam.cinematic({ x: 0, z: 0, stop: Math.round(next() * 20 - 10) });
            else if (roll < 0.55) cam.release();
            else if (roll < 0.6) cam.recentre();
            const pose = cam.step(next() * 0.2, null);
            expect(Math.abs(pose.az)).toBeLessThanOrEqual(0.4 + 1e-12);
            expect(pose.polar).toBe(C.pitch);
        }
    });

    it('recentre goes back to the start stop and the start distance', () => {
        const cam = camera({ reducedMotion: true });
        cam.turn(-1);
        cam.zoom(3);
        cam.recentre();
        expect(cam.step(0, null)).toEqual({ az: 0, polar: C.pitch, dist: C.startDistance });
    });
});

describe('StageSetCamera — zoom', () => {
    it('clamps zoom, the wheel, a button press and zoomTo to min/max', () => {
        const cam = camera({ reducedMotion: true });
        cam.wheel(100_000);
        expect(cam.goal.dist).toBe(C.maxDistance);
        cam.zoom(-1000);
        expect(cam.goal.dist).toBe(C.minDistance);
        cam.zoomTo(1000);
        expect(cam.goal.dist).toBe(C.maxDistance);
        cam.zoomTo(C.startDistance);
        cam.zoomStep(1);
        expect(cam.goal.dist).toBe(C.startDistance + C.zoomPerPress);
        cam.zoomStep(-1);
        cam.zoomStep(-1);
        expect(cam.goal.dist).toBe(C.startDistance - C.zoomPerPress);
        cam.zoom(Number.NaN);
        cam.zoomTo(Number.NaN);
        expect(cam.goal.dist).toBe(C.startDistance - C.zoomPerPress);
    });

    it('the wheel is multiplicative, down = away', () => {
        const cam = camera();
        cam.wheel(100);
        expect(cam.goal.dist).toBeCloseTo(C.startDistance * (1 + 100 * C.zoomPerWheelPx), 9);
    });

    it('fitTo moves the goal and becomes what recentre comes back to', () => {
        const cam = camera({ reducedMotion: true });
        cam.fitTo(9);
        expect(cam.goal.dist).toBe(9);
        cam.zoom(-4);
        cam.recentre();
        expect(cam.goal.dist).toBe(9);
        cam.fitTo(0.01);
        expect(cam.goal.dist).toBe(C.minDistance);
    });

    it('damps as 1 - exp(-damping * dt) and converges on the goal', () => {
        const cam = camera();
        cam.zoomTo(C.maxDistance);
        const gap = C.maxDistance - C.startDistance;
        const first = cam.step(0.05, null).dist;
        expect(first - C.startDistance).toBeCloseTo(gap * (1 - Math.exp(-C.damping * 0.05)), 9);
        expect(run(cam, 3).dist).toBeCloseTo(C.maxDistance, 6);
    });
});

describe('StageSetCamera — follow', () => {
    it('holds still while the target stays inside the dead zone', () => {
        const cam = camera();
        const inside = { x: C.followDeadZone * 0.6, z: -C.followDeadZone * 0.6 };
        run(cam, 2, inside);
        expect(cam.pivot).toEqual({ x: 0, z: 0 });
    });

    it('follows past the dead zone, damped, and settles on its edge', () => {
        const cam = camera();
        const target = { x: 4, z: 3 };
        cam.step(FRAME, target);
        const first = { ...cam.pivot };
        const offBefore = 5 - C.followDeadZone;
        const moved = Math.hypot(first.x, first.z);
        expect(moved).toBeCloseTo(offBefore * (1 - Math.exp(-C.damping * FRAME)), 9);
        run(cam, 3, target);
        const off = Math.hypot(target.x - cam.pivot.x, target.z - cam.pivot.z);
        expect(off).toBeCloseTo(C.followDeadZone, 5);
        // On the line from the start to the target, not off to one side.
        expect(cam.pivot.x / cam.pivot.z).toBeCloseTo(4 / 3, 9);
    });

    it('a null follow holds the pivot', () => {
        const cam = camera({ at: { x: 2, z: 1 } });
        run(cam, 1, null);
        expect(cam.pivot).toEqual({ x: 2, z: 1 });
    });

    it('ignores a non-finite target and a non-finite dt', () => {
        const cam = camera();
        cam.step(FRAME, { x: Number.NaN, z: 5 });
        cam.step(Number.NaN, { x: 10, z: 0 });
        expect(cam.pivot).toEqual({ x: 0, z: 0 });
    });
});

describe('StageSetCamera — cinematic', () => {
    it('overrides the follow, eases to its framing and holds it', () => {
        const cam = camera();
        cam.cinematic({ x: 6, z: -2, dist: 10, stop: 0 });
        expect(cam.inCinematic).toBe(true);
        const follow = { x: -5, z: 5 };
        const pose = run(cam, 3, follow);
        expect(cam.pivot.x).toBeCloseTo(6, 6);
        expect(cam.pivot.z).toBeCloseTo(-2, 6);
        expect(pose.dist).toBeCloseTo(10, 6);
        expect(pose.az).toBe(-0.4);
        // The player's own framing is untouched.
        expect(cam.goal).toEqual({ az: 0, polar: C.pitch, dist: C.startDistance });
    });

    it('leaves what it does not name to the player, and clamps what it does', () => {
        const cam = camera();
        cam.turn(1);
        cam.cinematic({ x: 1, z: 1, stop: 99, dist: 1000 });
        let pose = run(cam, 3);
        expect(pose.az).toBe(0.4);
        expect(pose.dist).toBeCloseTo(C.maxDistance, 6);
        cam.cinematic({ x: 1, z: 1 });
        cam.zoom(1);
        pose = run(cam, 3);
        expect(pose.az).toBe(0.4);
        expect(pose.dist).toBeCloseTo(C.startDistance + 1, 6);
    });

    it('release eases back to the follow target and the player framing', () => {
        const cam = camera();
        const follow = { x: 1, z: 1 };
        cam.cinematic({ x: 8, z: 8, dist: 12, stop: 2 });
        run(cam, 3, follow);
        cam.turn(-1);
        cam.release();
        expect(cam.inCinematic).toBe(false);
        expect(cam.isReleasing).toBe(true);
        // Eases, not a cut.
        const first = cam.step(FRAME, follow);
        expect(cam.pivot.x).toBeGreaterThan(follow.x + 1);
        expect(first.dist).toBeGreaterThan(C.startDistance + 1);
        const pose = run(cam, 4, follow);
        expect(cam.isReleasing).toBe(false);
        expect(cam.pivot).toEqual(follow);
        expect(pose.az).toBe(-0.4);
        expect(pose.dist).toBeCloseTo(C.startDistance, 6);
    });

    it('a release with no follow goes back to where the cinematic began', () => {
        const cam = camera({ at: { x: -3, z: 2 } });
        cam.cinematic({ x: 5, z: 5 });
        run(cam, 2);
        cam.cinematic({ x: 9, z: 0 });
        run(cam, 2);
        cam.release();
        run(cam, 4);
        expect(cam.pivot).toEqual({ x: -3, z: 2 });
    });

    it('the follow resumes, with its dead zone, once the release has landed', () => {
        const cam = camera();
        cam.cinematic({ x: 5, z: 0 });
        run(cam, 2, { x: 0, z: 0 });
        cam.release();
        run(cam, 4, { x: 0, z: 0 });
        expect(cam.pivot).toEqual({ x: 0, z: 0 });
        run(cam, 1, { x: C.followDeadZone / 2, z: 0 });
        expect(cam.pivot).toEqual({ x: 0, z: 0 });
    });

    it('release without a cinematic does nothing', () => {
        const cam = camera();
        cam.release();
        expect(cam.isReleasing).toBe(false);
    });
});

describe('StageSetCamera — the opening shot (owner 2026-11-24: the camp opens on the home)', () => {
    const shot = { x: 4, z: -3, dist: 12 };

    it('cuts to its pivot and distance on the next step, with no ease, and holds them against the follow', () => {
        const cam = camera({ at: { x: 0, z: 0 } });
        cam.openOn(shot);
        expect(cam.inOpening).toBe(true);
        expect(cam.step(FRAME, { x: 0, z: 0 }).dist).toBe(12);
        expect(cam.pivot).toEqual({ x: 4, z: -3 });
        run(cam, 2, { x: 0, z: 0 });
        expect(cam.pivot).toEqual({ x: 4, z: -3 });
        // The player's own framing is untouched underneath.
        expect(cam.goal.dist).toBe(C.startDistance);
    });

    it('clamps its distance, and refuses a shot that is not finite or comes under a cinematic', () => {
        const far = camera();
        far.openOn({ x: 0, z: 0, dist: 1000 });
        expect(far.step(0, null).dist).toBe(C.maxDistance);
        const bad = camera();
        bad.openOn({ x: Number.NaN, z: 0, dist: 10 });
        expect(bad.inOpening).toBe(false);
        const scripted = camera();
        scripted.cinematic({ x: 1, z: 1 });
        scripted.openOn(shot);
        expect(scripted.inOpening).toBe(false);
    });

    it('endOpening eases back to the follow target and the player distance', () => {
        const cam = camera({ at: { x: 0, z: 0 } });
        cam.openOn(shot);
        cam.step(FRAME, { x: 0, z: 0 });
        cam.endOpening();
        expect(cam.inOpening).toBe(false);
        const mid = cam.step(FRAME, { x: 0, z: 0 });
        expect(mid.dist).toBeLessThan(12);
        expect(mid.dist).toBeGreaterThan(C.startDistance);
        const pose = run(cam, 3, { x: 0, z: 0 });
        expect(pose.dist).toBeCloseTo(C.startDistance, 3);
        expect(cam.pivot.x).toBeCloseTo(0, 2);
        expect(cam.pivot.z).toBeCloseTo(0, 2);
        expect(cam.isReleasing).toBe(false);
    });

    it('a zoom or a turn ends it from the picture on screen: the shot\'s distance becomes the player\'s', () => {
        const zoomed = camera();
        zoomed.openOn(shot);
        zoomed.zoomStep(1);
        expect(zoomed.inOpening).toBe(false);
        expect(zoomed.goal.dist).toBe(Math.min(C.maxDistance, 12 + C.zoomPerPress));
        const turned = camera();
        turned.openOn(shot);
        turned.turn(1);
        expect(turned.inOpening).toBe(false);
        expect(turned.goal.dist).toBe(12);
        expect(turned.stop).toBe(2);
    });

    it('recentre, fitTo and zoomTo end it on their own distance', () => {
        for (const end of [(c: StageSetCamera) => c.recentre(), (c: StageSetCamera) => c.fitTo(5), (c: StageSetCamera) => c.zoomTo(5)]) {
            const cam = camera();
            cam.openOn(shot);
            end(cam);
            expect(cam.inOpening).toBe(false);
            expect(cam.goal.dist).not.toBe(12);
        }
    });

    it('a cinematic takes over from it, and the director\'s release with none running leaves it standing', () => {
        const kept = camera();
        kept.openOn(shot);
        kept.release();
        expect(kept.inOpening).toBe(true);
        const cam = camera({ at: { x: 0, z: 0 } });
        cam.openOn(shot);
        cam.cinematic({ x: 9, z: 9 });
        expect(cam.inOpening).toBe(false);
        expect(cam.inCinematic).toBe(true);
        cam.release();
        run(cam, 3, { x: 0, z: 0 });
        expect(cam.pivot.x).toBeCloseTo(0, 2);
    });

    it('reduced motion snaps its end', () => {
        const cam = camera({ reducedMotion: true, at: { x: 0, z: 0 } });
        cam.openOn(shot);
        cam.step(FRAME, { x: 0, z: 0 });
        cam.endOpening();
        expect(cam.step(FRAME, { x: 0, z: 0 }).dist).toBe(C.startDistance);
        expect(cam.pivot).toEqual({ x: 0, z: 0 });
    });
});

describe('StageSetCamera — reduced motion snaps every ease', () => {
    it('snaps a turn, the zoom and the follow on the next step', () => {
        const cam = camera({ reducedMotion: true });
        cam.turn(-1);
        expect(cam.isTurning).toBe(false);
        cam.zoomTo(C.maxDistance);
        const pose = cam.step(FRAME, { x: 10, z: 0 });
        expect(pose.az).toBe(-0.4);
        expect(pose.dist).toBe(C.maxDistance);
        expect(cam.pivot).toEqual({ x: 10 - C.followDeadZone, z: 0 });
    });

    it('snaps a cinematic and its release', () => {
        const cam = camera({ reducedMotion: true });
        cam.cinematic({ x: 4, z: -4, dist: 9, stop: 2 });
        let pose = cam.step(FRAME, { x: 0, z: 0 });
        expect(cam.pivot).toEqual({ x: 4, z: -4 });
        expect(pose).toEqual({ az: 0.4, polar: C.pitch, dist: 9 });
        cam.release();
        pose = cam.step(FRAME, { x: 0, z: 0 });
        expect(cam.pivot).toEqual({ x: 0, z: 0 });
        expect(cam.isReleasing).toBe(false);
        expect(pose).toEqual({ az: 0, polar: C.pitch, dist: C.startDistance });
    });

    it('switching it on mid-ease lands the ease on the next step', () => {
        const cam = camera();
        cam.turn(1);
        cam.zoomTo(C.minDistance);
        cam.step(FRAME, null);
        cam.setReducedMotion(true);
        expect(cam.step(FRAME, null)).toEqual({ az: 0.4, polar: C.pitch, dist: C.minDistance });
        expect(cam.isTurning).toBe(false);
    });
});
