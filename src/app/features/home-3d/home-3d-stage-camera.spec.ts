import * as THREE from 'three';
import { describe, expect, it } from 'vitest';

import { HOME_3D_STAGE, type Home3dStageConfig } from '../../shared/config/home-3d-stage.config';
import { home3dWalkFollowX } from '../../shared/config/home-3d-walk.config';
import { orbitPosition, placeOrbitCamera } from '../../shared/lib/three/orbit-placement';
import { Home3dStageCamera, type Home3dStageMode } from './home-3d-stage-camera';

const S = HOME_3D_STAGE;
const EDITOR_YAWS = S.editor.yawStops;
const [PLAN, STAGE] = S.editor.pitchStops;
/** A turnaround piece's view boundary: eight views, one per 45° (doc 58 §2.5). */
const TURNAROUND_BOUNDARY = Math.PI / 8;
/**
 * Five yaw stops, so a second step from the middle is never hidden by the
 * end clamp: with the editor's three, any one step already lands on an end.
 */
const WIDE_YAWS = [-0.3, -0.15, 0, 0.15, 0.3];
const WIDE: Home3dStageConfig = { ...S, editor: { ...S.editor, yawStops: WIDE_YAWS } };

function camera(mode: Home3dStageMode, reducedMotion = true, config?: Home3dStageConfig): Home3dStageCamera {
    return new Home3dStageCamera({ reducedMotion, mode, config });
}

/** A pad with only the right stick pushed. */
function rightStick(x: number, y: number): Gamepad {
    return { id: 'spec-pad', index: 0, connected: true, mapping: 'standard', timestamp: 0, axes: [0, 0, x, y], buttons: [] } as unknown as Gamepad;
}

/** Hold `pad` for `frames` frames of 1/60 s; returns the last pose. */
function hold(cam: Home3dStageCamera, pad: Gamepad | null, frames: number) {
    let pose = cam.step(0, pad);
    for (let i = 0; i < frames; i++) pose = cam.step(1 / 60, pad);
    return { ...pose };
}

describe('HOME_3D_STAGE — the stops', () => {
    it('lists each mode\'s stops ascending, with its start among them', () => {
        for (const stops of [S.walk, S.editor]) {
            for (const list of [stops.yawStops, stops.pitchStops]) {
                expect([...list].sort((a, b) => a - b)).toEqual([...list]);
            }
            expect(stops.yawStops).toContain(stops.startYaw);
            expect(stops.pitchStops).toContain(stops.startPitch);
        }
    });

    it('walk has one yaw and one pitch; the editor peeks ±0.35 and has Stage and Plan', () => {
        expect(S.walk.yawStops).toEqual([0]);
        expect(S.walk.pitchStops).toHaveLength(1);
        expect(EDITOR_YAWS).toEqual([-0.35, 0, 0.35]);
        expect(PLAN).toBeLessThan(STAGE);
        // Walking and editing share the stage pitch, so switching never tilts.
        expect(S.walk.startPitch).toBe(S.editor.startPitch);
    });

    it('never peeks across a turnaround piece\'s view boundary', () => {
        for (const yaw of [...S.walk.yawStops, ...EDITOR_YAWS]) expect(Math.abs(yaw)).toBeLessThan(TURNAROUND_BOUNDARY);
    });

    it('re-arms a flick below where it fires (hysteresis)', () => {
        expect(S.flick.release).toBeLessThan(S.flick.enter);
        expect(S.flick.enter).toBeLessThanOrEqual(1);
    });
});

describe('Home3dStageCamera — no free orbit', () => {
    it('starts on the mode\'s start stops', () => {
        expect(camera('walk').step(0)).toEqual({ az: 0, polar: S.walk.startPitch, dist: S.startDistance });
        expect(camera('editor').step(0)).toEqual({ az: 0, polar: STAGE, dist: S.startDistance });
    });

    it('a stick held at full for seconds moves the camera one stop, not an orbit', () => {
        const cam = camera('editor', true, WIDE);
        hold(cam, null, 1); // arm
        const poses = new Set<string>();
        for (let i = 0; i < 300; i++) poses.add(JSON.stringify(cam.step(1 / 60, rightStick(1, 0))));
        expect([...poses]).toEqual([JSON.stringify({ az: WIDE_YAWS[1], polar: STAGE, dist: S.startDistance })]);
    });

    it('in walk mode no stick, held or flicked, moves the camera at all', () => {
        const cam = camera('walk', false);
        const start = { ...cam.step(0) };
        for (const pad of [rightStick(1, 0), rightStick(-1, 0), rightStick(0, 1), rightStick(0, -1)]) {
            hold(cam, null, 5);
            expect(hold(cam, pad, 120)).toEqual(start);
        }
        cam.peek(1);
        cam.view(-1);
        expect(hold(cam, null, 120)).toEqual(start);
    });

    it('every pose the editor can reach sits on a stop', () => {
        const cam = camera('editor');
        const moves = [() => cam.peek(1), () => cam.peek(-1), () => cam.view(1), () => cam.view(-1), () => cam.recentre()];
        for (let i = 0; i < 40; i++) {
            moves[(i * 7) % moves.length]();
            const pose = cam.step(1 / 60);
            expect(EDITOR_YAWS).toContain(pose.az);
            expect(S.editor.pitchStops).toContain(pose.polar);
        }
    });
});

describe('Home3dStageCamera — stops step and clamp', () => {
    it('peek steps one stop the thumb\'s way (az -= x) and clamps at the ends', () => {
        const cam = camera('editor');
        cam.peek(1);
        expect(cam.step(0).az).toBe(EDITOR_YAWS[0]);
        cam.peek(1);
        cam.peek(1);
        expect(cam.step(0).az).toBe(EDITOR_YAWS[0]);
        cam.peek(-1);
        expect(cam.step(0).az).toBe(0);
        cam.peek(-1);
        cam.peek(-1);
        cam.peek(-1);
        expect(cam.step(0).az).toBe(EDITOR_YAWS[2]);
    });

    it('view steps between Stage and Plan (thumb down raises to Plan) and clamps', () => {
        const cam = camera('editor');
        cam.view(1);
        expect(cam.step(0).polar).toBe(PLAN);
        cam.view(1);
        expect(cam.step(0).polar).toBe(PLAN);
        cam.view(-1);
        cam.view(-1);
        expect(cam.step(0).polar).toBe(STAGE);
    });

    it('recentre brings yaw, pitch and distance back from anywhere', () => {
        const cam = new Home3dStageCamera({ reducedMotion: true, mode: 'editor', startDistance: 7 });
        cam.peek(-1);
        cam.view(1);
        cam.zoom(3);
        expect(cam.step(0)).toEqual({ az: EDITOR_YAWS[2], polar: PLAN, dist: 10 });
        cam.recentre();
        expect(cam.step(0)).toEqual({ az: 0, polar: STAGE, dist: 7 });
    });

    it('setMode moves to the new mode\'s start stops and keeps the distance', () => {
        const cam = camera('editor');
        cam.peek(1);
        cam.view(1);
        cam.zoom(2);
        cam.setMode('walk');
        expect(cam.step(0)).toEqual({ az: 0, polar: S.walk.startPitch, dist: S.startDistance + 2 });
        cam.peek(1);
        expect(cam.step(0).az).toBe(0);
    });

    it('eases between stops without reduced motion, and lands on the stop', () => {
        const cam = camera('editor', false);
        cam.peek(-1);
        const first = cam.step(1 / 60).az;
        expect(first).toBeGreaterThan(0);
        expect(first).toBeLessThan(EDITOR_YAWS[2]);
        expect(hold(cam, null, 600).az).toBeCloseTo(EDITOR_YAWS[2], 6);
    });
});

describe('Home3dStageCamera — the flick', () => {
    it('steps once per flick, and not again while the stick stays out', () => {
        const cam = camera('editor', true, WIDE);
        hold(cam, null, 1);
        expect(hold(cam, rightStick(-1, 0), 60).az).toBe(WIDE_YAWS[3]);
        hold(cam, null, 1);
        expect(hold(cam, rightStick(-1, 0), 60).az).toBe(WIDE_YAWS[4]);
        hold(cam, null, 1);
        expect(hold(cam, rightStick(1, 0), 60).az).toBe(WIDE_YAWS[3]);
    });

    it('re-arms only below release: a thumb hovering between the thresholds does not repeat', () => {
        const cam = camera('editor', true, WIDE);
        const between = (S.flick.enter + S.flick.release) / 2;
        hold(cam, null, 1);
        hold(cam, rightStick(-1, 0), 1);
        // Back to between the thresholds, out again: still one step.
        hold(cam, rightStick(-between, 0), 10);
        expect(hold(cam, rightStick(-1, 0), 10).az).toBe(WIDE_YAWS[3]);
        // Under release re-arms: the next flick steps.
        hold(cam, rightStick(-S.flick.release * 0.9, 0), 1);
        expect(hold(cam, rightStick(-1, 0), 1).az).toBe(WIDE_YAWS[4]);
    });

    it('a push short of enter never steps', () => {
        const cam = camera('editor');
        hold(cam, null, 1);
        expect(hold(cam, rightStick(S.flick.enter * 0.9, 0), 120)).toEqual({ az: 0, polar: STAGE, dist: S.startDistance });
    });

    it('a vertical flick steps the pitch; the larger axis decides', () => {
        const cam = camera('editor');
        hold(cam, null, 1);
        expect(hold(cam, rightStick(0.3, 0.9), 10)).toEqual({ az: 0, polar: PLAN, dist: S.startDistance });
        hold(cam, null, 1);
        expect(hold(cam, rightStick(-0.2, -0.9), 10)).toEqual({ az: 0, polar: STAGE, dist: S.startDistance });
    });

    it('a stick already held when the view opens does not flick until it comes back', () => {
        const cam = camera('editor');
        expect(hold(cam, rightStick(1, 0), 60).az).toBe(0);
        hold(cam, null, 1);
        expect(hold(cam, rightStick(1, 0), 1).az).toBe(EDITOR_YAWS[0]);
    });
});

describe('Home3dStageCamera — zoom', () => {
    it('zoom and the wheel are continuous but clamped', () => {
        const cam = camera('editor');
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
        const cam = new Home3dStageCamera({ reducedMotion: true, mode: 'walk', startDistance: 1e6 });
        expect(cam.step(0).dist).toBe(S.maxDistance);
    });
});

describe('Home3dStageCamera — enter()', () => {
    it('turns from overhead down to the stage over enter.sec, and only then', () => {
        const cam = camera('walk', false);
        cam.enter();
        expect(cam.isEntering).toBe(true);
        const start = cam.step(0);
        expect(start).toEqual({ az: 0, polar: S.enter.fromPolar, dist: S.startDistance });
        const polars: number[] = [];
        const frames = Math.ceil(S.enter.sec * 60) - 1;
        for (let i = 0; i < frames; i++) polars.push(cam.step(1 / 60).polar);
        // Monotonic down from overhead, still short of the stage at the last frame before sec.
        for (let i = 1; i < polars.length; i++) expect(polars[i]).toBeGreaterThan(polars[i - 1]);
        expect(polars.at(-1)).toBeLessThan(S.walk.startPitch);
        expect(cam.isEntering).toBe(true);
        expect(cam.step(1 / 30)).toEqual({ az: 0, polar: S.walk.startPitch, dist: S.startDistance });
        expect(cam.isEntering).toBe(false);
    });

    it('is halfway (eased) at half time', () => {
        const cam = camera('walk', false);
        cam.enter();
        const mid = cam.step(S.enter.sec / 2).polar;
        expect(mid).toBeCloseTo((S.enter.fromPolar + S.walk.startPitch) / 2, 9);
    });

    it('lands on a goal input moved during it', () => {
        const cam = camera('editor', false);
        cam.enter();
        cam.step(S.enter.sec / 3);
        cam.peek(1);
        cam.step(S.enter.sec);
        expect(cam.step(0)).toEqual({ az: EDITOR_YAWS[0], polar: STAGE, dist: S.startDistance });
    });

    it('snaps under reduced motion', () => {
        const cam = camera('walk', true);
        cam.enter();
        expect(cam.isEntering).toBe(false);
        expect(cam.step(0)).toEqual({ az: 0, polar: S.walk.startPitch, dist: S.startDistance });
    });

    it('snaps if reduced motion comes on mid-entry', () => {
        const cam = camera('walk', false);
        cam.enter();
        cam.step(1 / 60);
        cam.setReducedMotion(true);
        expect(cam.step(1 / 60)).toEqual({ az: 0, polar: S.walk.startPitch, dist: S.startDistance });
    });
});

describe('Home3dStageCamera — track', () => {
    const ROOM = 3; // a 12-cell room's half width
    const VISIBLE = 1.5;
    const LIMIT = ROOM - VISIBLE;

    it('clamps at the side walls', () => {
        const cam = camera('walk');
        expect(cam.track(100, ROOM, VISIBLE, 1 / 60, true)).toBe(LIMIT);
        expect(cam.track(-100, ROOM, VISIBLE, 1 / 60, true)).toBe(-LIMIT);
        const eased = camera('walk', false);
        for (let i = 0; i < 600; i++) eased.track(100, ROOM, VISIBLE, 1 / 60, false);
        expect(eased.followX).toBeLessThanOrEqual(LIMIT);
        expect(eased.followX).toBeCloseTo(LIMIT, 6);
    });

    it('keeps a room that fits centred, wherever the leader walks', () => {
        const cam = camera('walk');
        for (const x of [-3, -1, 0, 0.7, 3]) expect(cam.track(x, ROOM, ROOM + 0.5, 1 / 60, true)).toBe(0);
    });

    it('holds still inside the dead zone, then follows to its edge', () => {
        const cam = camera('walk');
        const zone = S.trackDeadZone;
        expect(cam.track(zone * 0.9, ROOM, VISIBLE, 1 / 60, true)).toBe(0);
        expect(cam.track(-zone, ROOM, VISIBLE, 1 / 60, true)).toBe(0);
        expect(cam.track(1, ROOM, VISIBLE, 1 / 60, true)).toBeCloseTo(1 - zone, 9);
        expect(cam.track(0, ROOM, VISIBLE, 1 / 60, true)).toBeCloseTo(zone, 9);
    });

    it('eases with home3dWalkFollowX\'s damping past the dead zone', () => {
        const cam = camera('walk', false);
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
        const cam = camera('editor');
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
        const cam = camera('editor');
        // Anywhere inside the view less the margin: the camera stays put.
        for (const x of [-EDGE, -0.2, 0, EDGE]) expect(cam.track(x, ROOM, VISIBLE, 1 / 60, true, EDGE)).toBe(0);
        // Past it: the camera moves just enough to bring it back to the margin.
        expect(cam.track(EDGE + 0.5, ROOM, VISIBLE, 1 / 60, true, EDGE)).toBeCloseTo(0.5, 9);
        expect(cam.track(EDGE + 0.5, ROOM, VISIBLE, 1 / 60, true, EDGE)).toBeCloseTo(0.5, 9);
    });

    it('a negative dead zone (a view narrower than its margin) centres the cursor rather than flinging it', () => {
        const cam = camera('editor');
        expect(cam.track(1, ROOM, VISIBLE, 1 / 60, true, -2)).toBe(1);
    });

    it('fitTo moves the goal there, and makes it where recentre comes back to, within the clamps', () => {
        const cam = camera('editor');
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
        const pose = camera('editor').step(1 / 60);
        expect(Object.keys(pose).sort()).toEqual(['az', 'dist', 'polar']);
        for (const value of Object.values(pose)) expect(Number.isFinite(value)).toBe(true);
    });

    it('places the lens in front of the room and above it, aimed at the pivot', () => {
        const pivot = new THREE.Vector3(0.5, 0, 0);
        const lens = new THREE.PerspectiveCamera();
        const pose = camera('walk').step(0);
        placeOrbitCamera(lens, pivot, pose);
        const at = orbitPosition(pose, pivot, new THREE.Vector3());
        expect(lens.position.distanceTo(at)).toBeLessThan(1e-9);
        expect(lens.position.x).toBeCloseTo(pivot.x, 9); // yaw 0: straight on
        expect(lens.position.y).toBeCloseTo(S.startDistance * Math.cos(S.walk.startPitch), 9);
        expect(lens.position.z).toBeCloseTo(S.startDistance * Math.sin(S.walk.startPitch), 9);
        const forward = lens.getWorldDirection(new THREE.Vector3());
        const toPivot = pivot.clone().sub(lens.position).normalize();
        expect(forward.distanceTo(toPivot)).toBeLessThan(1e-6);
    });
});
