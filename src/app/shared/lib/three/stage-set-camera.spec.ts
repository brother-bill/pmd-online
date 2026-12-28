import { relative } from 'node:path';
import { describe, expect, it } from 'vitest';

import { APP_ROOT, appSourceFiles, appSourceText } from '../../../../testing/app-sources';
import { MODEL_VIEWER } from '../../../features/dev-tools/config/model-viewer.config';
import { FISHING_3D } from '../../../features/fishing/config/fishing-3d.config';
import { CAMP_3D } from '../../../features/home/config/camp-3d.config';
import { STAGE_SET_CAMERA, STAGE_SET_MAX_AZIMUTH, type StageSetCameraConfig } from '../../config/stage-set-camera.config';
import { STAGE_SET_MIN_CINEMATIC_PITCH, StageSetCamera, validateStageSetCameraConfig, type StageSetCameraOptions } from './stage-set-camera';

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

    const validate = (config: StageSetCameraConfig) => () => validateStageSetCameraConfig(config);

    it('refuses a stop wider than ±π/4', () => {
        expect(validate(withStops([-0.4, 0, Math.PI / 4 + 1e-6], 0))).toThrow(RangeError);
        expect(validate(withStops([-Math.PI], -Math.PI))).toThrow(RangeError);
        expect(validate(withStops([0, Math.PI], 0))).toThrow(RangeError);
        expect(validate(withStops([-STAGE_SET_MAX_AZIMUTH, STAGE_SET_MAX_AZIMUTH]))).not.toThrow();
    });

    it('refuses no stops, unsorted stops, a start off the stops and inverted distances', () => {
        expect(validate(withStops([], 0))).toThrow(RangeError);
        expect(validate(withStops([0.4, 0, -0.4], 0))).toThrow(RangeError);
        expect(validate(withStops([0, 0], 0))).toThrow(RangeError);
        expect(validate(withStops([-0.4, 0.4], 0))).toThrow(RangeError);
        expect(validate({ ...C, minDistance: 10, maxDistance: 5 })).toThrow(RangeError);
        expect(validate(withStops([Number.NaN], Number.NaN))).toThrow(RangeError);
    });

    /**
     * The check the constructor no longer runs (the camp's chunk had no room
     * for it, `camp-3d-chunk.spec.ts`, 2026-12-21): every config a view
     * passes is a constant, so it is checked here, once. A new caller fails
     * the second test until its config is listed in the first.
     */
    const SHIPPED: Readonly<Record<string, StageSetCameraConfig>> = {
        'CAMP_3D.camera': CAMP_3D.camera,
        'FISHING_3D.camera': FISHING_3D.camera,
        'MODEL_VIEWER.camera': MODEL_VIEWER.camera,
        STAGE_SET_CAMERA,
    };

    it('passes every shipped config', () => {
        for (const [name, config] of Object.entries(SHIPPED)) {
            expect(validate(config), name).not.toThrow();
        }
    });

    it('lists the config of every StageSetCamera the app builds', () => {
        const unlisted: string[] = [];
        for (const file of appSourceFiles('src/app', { extensions: ['.ts'] })) {
            const source = appSourceText(file);
            for (const call of source.matchAll(/new StageSetCamera\(\{([^}]*)\}/g)) {
                const config = /\bconfig:\s*([\w.]+)/.exec(call[1])?.[1] ?? 'STAGE_SET_CAMERA';
                if (!(config in SHIPPED)) unlisted.push(`${relative(APP_ROOT, file)}: ${config}`);
            }
            const calls = source.match(/new StageSetCamera\(/g)?.length ?? 0;
            const read = [...source.matchAll(/new StageSetCamera\(\{[^}]*\}/g)].length;
            if (calls !== read) unlisted.push(`${relative(APP_ROOT, file)}: a StageSetCamera built from something other than an options literal`);
        }
        expect(unlisted).toEqual([]);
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

    it('lets a fit stand past maxDistance up to fitMaxDistance, the zoom reaching out to it, and the walk\'s clamp back once refitted (#6142)', () => {
        const far = C.maxDistance + 4;
        const cam = camera({ reducedMotion: true, config: { ...C, fitMaxDistance: far } });
        cam.fitTo(far + 10);
        expect(cam.goal.dist).toBe(far);
        // The zoom keeps the fit within reach, and nothing past it.
        cam.zoom(-2);
        expect(cam.goal.dist).toBe(far - 2);
        cam.zoom(10);
        expect(cam.goal.dist).toBe(far);
        // Back to a fit inside the walk's clamps: the zoom stops at maxDistance again.
        cam.fitTo(C.startDistance);
        cam.zoom(100);
        expect(cam.goal.dist).toBe(C.maxDistance);
        // Without one, a fit is held to maxDistance as before.
        const plain = camera({ reducedMotion: true });
        plain.fitTo(far);
        expect(plain.goal.dist).toBe(C.maxDistance);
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

    describe('its pitch: a cutscene frames its cast from above (player report 2026-12-07)', () => {
        it('eases up to the pitch it names, and the release eases back down to the player\'s', () => {
            const cam = camera();
            const high = C.pitch - 0.3;
            cam.cinematic({ x: 2, z: 2, pitch: high });
            const first = cam.step(FRAME, null);
            // Eases, not a cut.
            expect(first.polar).toBeLessThan(C.pitch);
            expect(first.polar).toBeGreaterThan(high);
            expect(run(cam, 4).polar).toBeCloseTo(high, 6);
            // The player's own framing keeps its pitch.
            expect(cam.goal.polar).toBe(C.pitch);
            cam.release();
            expect(cam.step(FRAME, null).polar).toBeLessThan(C.pitch);
            expect(run(cam, 6).polar).toBeCloseTo(C.pitch, 9);
        });

        it('never frames lower than the player, nor past the steepest pitch a cinematic may take', () => {
            const cam = camera();
            cam.cinematic({ x: 0, z: 0, pitch: C.pitch + 0.5 });
            expect(run(cam, 4).polar).toBe(C.pitch);
            cam.cinematic({ x: 0, z: 0, pitch: 0 });
            expect(run(cam, 4).polar).toBeCloseTo(STAGE_SET_MIN_CINEMATIC_PITCH, 6);
            cam.cinematic({ x: 0, z: 0, pitch: Number.NaN });
            expect(run(cam, 6).polar).toBeCloseTo(C.pitch, 9);
        });

        it('a cinematic that names no pitch keeps the player\'s', () => {
            const cam = camera();
            cam.cinematic({ x: 3, z: 3, dist: 10, stop: 2 });
            expect(run(cam, 4).polar).toBe(C.pitch);
        });

        it('a settle mid-release leaves the pitch easing back to the player\'s', () => {
            const cam = camera();
            cam.cinematic({ x: 3, z: 3, pitch: 0.5 });
            run(cam, 2);
            cam.release();
            cam.settleOn({ x: 0, z: 0 });
            expect(cam.isReleasing).toBe(false);
            expect(run(cam, 6, { x: 0, z: 0 }).polar).toBeCloseTo(C.pitch, 9);
        });
    });
});

describe('StageSetCamera — settleOn, the first frame on the leader (owner 2026-11-30)', () => {
    it('stands the pivot on the point and the pose on the player\'s framing at once, with no ease', () => {
        const cam = camera({ at: { x: 0, z: 0 } });
        cam.zoom(2);
        cam.settleOn({ x: 7, z: -4 });
        const pose = cam.step(FRAME, { x: 7, z: -4 });
        expect(cam.pivot).toEqual({ x: 7, z: -4 });
        expect(pose.dist).toBe(C.startDistance + 2);
        expect(pose.az).toBe(C.startAzimuth);
    });

    it('cuts a turn and a release short, and lands the stop the player chose', () => {
        const cam = camera({ at: { x: 0, z: 0 } });
        cam.turn(1);
        cam.cinematic({ x: 3, z: 3 });
        cam.release();
        cam.settleOn({ x: 1, z: 1 });
        expect(cam.isTurning).toBe(false);
        expect(cam.isReleasing).toBe(false);
        expect(cam.step(FRAME, { x: 1, z: 1 }).az).toBe(C.stops[2]);
        expect(cam.pivot).toEqual({ x: 1, z: 1 });
    });

    it('refuses a point that is not finite, and one under a cinematic', () => {
        const bad = camera({ at: { x: 2, z: 2 } });
        bad.settleOn({ x: Number.NaN, z: 0 });
        expect(bad.pivot).toEqual({ x: 2, z: 2 });
        const scripted = camera({ at: { x: 0, z: 0 } });
        scripted.cinematic({ x: 5, z: 5 });
        scripted.settleOn({ x: -5, z: -5 });
        expect(scripted.inCinematic).toBe(true);
        expect(scripted.pivot).toEqual({ x: 0, z: 0 });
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
        cam.cinematic({ x: 4, z: -4, dist: 9, stop: 2, pitch: 0.6 });
        let pose = cam.step(FRAME, { x: 0, z: 0 });
        expect(cam.pivot).toEqual({ x: 4, z: -4 });
        expect(pose).toEqual({ az: 0.4, polar: 0.6, dist: 9 });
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

describe('StageSetCamera — turned all the way round (owner 2026-12-25)', () => {
    const TURN = Math.PI * 2;
    const free = (reducedMotion = true) => new StageSetCamera({ reducedMotion, config: CAMP_3D.camera });
    const { step } = CAMP_3D.camera.free;

    it('a press goes on to the next eighth, past every stop and right round', () => {
        const cam = free();
        for (let i = 1; i <= 9; i++) {
            cam.turn(1);
            expect(cam.step(FRAME, null).az).toBeCloseTo(i * step, 9);
        }
        cam.turn(-1);
        expect(cam.goal.az).toBeCloseTo(8 * step, 9);
    });

    it('a press off an eighth goes to the next one that way', () => {
        const cam = free();
        cam.swing(0.3);
        cam.turn(-1);
        expect(cam.goal.az).toBeCloseTo(0, 9);
        cam.swing(-0.3);
        cam.turn(-1);
        expect(cam.goal.az).toBeCloseTo(-step, 9);
    });

    it('a swing eases there, and a long one keeps the way it was swung', () => {
        const cam = free(false);
        cam.swing(5);
        const first = cam.step(FRAME, null).az;
        expect(first).toBeGreaterThan(0);
        expect(cam.isTurning).toBe(true);
        let last = first;
        for (let i = 0; i < 200; i++) {
            const { az } = cam.step(FRAME, null);
            expect(az).toBeGreaterThanOrEqual(last);
            last = az;
        }
        expect(last).toBeCloseTo(5, 3);
        expect(cam.isTurning).toBe(false);
    });

    it('a recenter, a heading and a cinematic all go the short way round', () => {
        const cam = free();
        cam.swing(TURN - 0.2);
        cam.step(FRAME, null);
        cam.recentre();
        expect(cam.goal.az).toBeCloseTo(TURN, 9);
        cam.step(FRAME, null);
        cam.turnTo(-0.5);
        expect(cam.goal.az).toBeCloseTo(TURN - 0.5, 9);
        cam.step(FRAME, null);
        cam.cinematic({ x: 1, z: 1, stop: 1 });
        expect(cam.step(FRAME, null).az).toBeCloseTo(TURN, 9);
        cam.release();
        expect(cam.step(FRAME, null).az).toBeCloseTo(TURN - 0.5, 9);
    });

    it('a camera of stops neither swings nor takes a heading, and no number that is not finite moves this one', () => {
        const stopped = camera({ reducedMotion: true });
        stopped.swing(1);
        stopped.turnTo(1);
        expect(stopped.turnsFreely).toBe(false);
        expect(stopped.step(FRAME, null).az).toBe(0);
        const cam = free();
        cam.swing(Number.NaN);
        cam.turnTo(Number.POSITIVE_INFINITY);
        expect(cam.goal.az).toBe(0);
    });
});
