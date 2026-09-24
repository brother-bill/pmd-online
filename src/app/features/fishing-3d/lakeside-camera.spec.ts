import { LibGamepadButton } from '@singularity/ngx-ui';
import { afterEach, describe, expect, it } from 'vitest';

import { FISHING_3D } from '../../shared/config/fishing-3d.config';
import { activeGamepad } from '../../shared/lib/input/gamepad-poll';
import { setVirtualPadEnabled, setVirtualStick } from '../../shared/lib/input/virtual-pad';
import { LAKE_KEYS, LakesideCamera, type OrbitPose } from './lakeside-camera';

/**
 * F3D-3's definition of done: every input world, driven through the one
 * camera, lands on the SAME orbit angles. Each case moves the camera by the
 * same target amount in its own units (seconds held, pixels dragged, stick
 * travel), so a world that drifts from the others — a flipped sign, a rate
 * read from the wrong knob — shows up as a number that does not match.
 */

const O = FISHING_3D.orbit;
const START: OrbitPose = { az: O.startAzimuth, polar: O.startPolar, dist: O.startDistance };

/** The swing every world is asked for: 0.6 rad "right", 0.2 rad "down" (inside the polar clamp). */
const SWING_X = 0.6;
const SWING_Y = 0.2;

function camera(reducedMotion = true): LakesideCamera {
    return new LakesideCamera({ reducedMotion });
}

/** A standard-mapping pad: sticks, and any buttons pressed (value 1). */
function pad(axes: number[], pressed: number[] = [], values: Record<number, number> = {}): Gamepad {
    const buttons = Array.from({ length: 17 }, (_, i) => {
        const value = values[i] ?? (pressed.includes(i) ? 1 : 0);
        return { pressed: value > 0.5, touched: value > 0, value };
    });
    return { id: 'spec-pad', index: 0, connected: true, mapping: 'standard', timestamp: 0, axes, buttons } as unknown as Gamepad;
}

function expectPose(actual: OrbitPose, expected: OrbitPose): void {
    expect(actual.az).toBeCloseTo(expected.az, 6);
    expect(actual.polar).toBeCloseTo(expected.polar, 6);
    expect(actual.dist).toBeCloseTo(expected.dist, 6);
}

describe('LakesideCamera — the same orbit from every input world (doc 44 §1.5)', () => {
    afterEach(() => setVirtualPadEnabled(false));

    const expected: OrbitPose = { az: START.az - SWING_X, polar: START.polar - SWING_Y, dist: START.dist };

    it('keyboard: arrows held for the time the swing takes', () => {
        const cam = camera();
        expect(cam.keyDown('ArrowRight')).toBe(true);
        cam.step(SWING_X / O.keyRadPerSec);
        cam.keyUp('ArrowRight');
        cam.keyDown('ArrowDown');
        cam.step(SWING_Y / O.keyRadPerSec);
        cam.keyUp('ArrowDown');
        expectPose(cam.goal, expected);
    });

    it('keyboard: WASD is the same stick as the arrows', () => {
        const cam = camera();
        cam.keyDown('d');
        cam.step(SWING_X / O.keyRadPerSec);
        cam.keyUp('d');
        cam.keyDown('S');
        cam.step(SWING_Y / O.keyRadPerSec);
        cam.keyUp('S');
        expectPose(cam.goal, expected);
    });

    it('mouse: a left-button drag of the swing in pixels', () => {
        const cam = camera();
        cam.pointerDown(1, 400, 300);
        cam.pointerMove(1, 400 + SWING_X / O.dragRadPerPx, 300 + SWING_Y / O.dragRadPerPx);
        cam.pointerUp(1);
        expectPose(cam.goal, expected);
    });

    it('touch: a one-finger drag is the mouse drag', () => {
        const cam = camera();
        cam.pointerDown(7, 100, 100);
        // In two moves, as a finger reports it.
        cam.pointerMove(7, 100 + SWING_X / O.dragRadPerPx / 2, 100 + SWING_Y / O.dragRadPerPx / 2);
        cam.pointerMove(7, 100 + SWING_X / O.dragRadPerPx, 100 + SWING_Y / O.dragRadPerPx);
        cam.pointerUp(7);
        expectPose(cam.goal, expected);
    });

    it('gamepad: the right stick at full travel', () => {
        const cam = camera();
        cam.step(SWING_X / O.stickRadPerSec, pad([0, 0, 1, 0]));
        cam.step(SWING_Y / O.stickRadPerSec, pad([0, 0, 0, 1]));
        expectPose(cam.goal, expected);
    });

    it('gamepad: the left stick outside the wrangle (D4 a)', () => {
        const cam = camera();
        cam.step(SWING_X / O.stickRadPerSec, pad([1, 0, 0, 0]));
        cam.step(SWING_Y / O.stickRadPerSec, pad([0, 1, 0, 0]));
        expectPose(cam.goal, expected);
    });

    it('touch deck: the virtual pad arrives through activeGamepad() as the left stick', () => {
        const cam = camera();
        setVirtualPadEnabled(true);
        setVirtualStick(1, 0);
        cam.step(SWING_X / O.stickRadPerSec, activeGamepad());
        setVirtualStick(0, 1);
        cam.step(SWING_Y / O.stickRadPerSec, activeGamepad());
        setVirtualStick(0, 0);
        expectPose(cam.goal, expected);
    });

    it('zoom: Q/E, LT/RT, the wheel and a pinch all reach the same distance', () => {
        const out = 2;
        const target = START.dist + out;

        const keys = camera();
        keys.keyDown('q');
        keys.step(out / O.zoomPerSec);
        keys.keyUp('q');

        const triggers = camera();
        triggers.step(out / O.zoomPerSec, pad([0, 0, 0, 0], [], { [LibGamepadButton.LT]: 1 }));

        const wheel = camera();
        wheel.wheel(out / START.dist / O.zoomPerWheelPx);

        // Fingers closing from 100px apart to 100 * d/(d + out) apart.
        const pinch = camera();
        pinch.pointerDown(1, 0, 0);
        pinch.pointerDown(2, 100, 0);
        pinch.pointerMove(2, (100 * START.dist) / target, 0);

        for (const cam of [keys, triggers, wheel, pinch]) {
            expectPose(cam.goal, { ...START, dist: target });
        }

        // And back in, the other way on each.
        keys.keyDown('e');
        keys.step(out / O.zoomPerSec);
        triggers.step(out / O.zoomPerSec, pad([0, 0, 0, 0], [], { [LibGamepadButton.RT]: 1 }));
        for (const cam of [keys, triggers]) expectPose(cam.goal, START);
    });

    it('a pinch zooms and does not orbit', () => {
        const cam = camera();
        cam.pointerDown(1, 0, 0);
        cam.pointerDown(2, 100, 0);
        cam.pointerMove(2, 200, 0);
        expect(cam.goal.az).toBe(START.az);
        expect(cam.goal.polar).toBe(START.polar);
        expect(cam.goal.dist).toBeLessThan(START.dist);
    });

    it('recentre: R, R3 and the button all return to the start pose', () => {
        const swung = () => {
            const cam = camera();
            cam.pointerDown(1, 0, 0);
            cam.pointerMove(1, 250, -40);
            cam.pointerUp(1);
            cam.wheel(900);
            cam.step(0.016);
            return cam;
        };
        const byKey = swung();
        expect(byKey.keyDown('r')).toBe(true);
        const byPad = swung();
        byPad.step(0.016, pad([0, 0, 0, 0], [LibGamepadButton.R3]));
        const byButton = swung();
        byButton.recentre();
        for (const cam of [byKey, byPad, byButton]) expectPose(cam.goal, START);
    });

    it('R3 recentres on the press, not every frame it is held', () => {
        const cam = camera();
        const held = pad([0, 0, 0, 0], [LibGamepadButton.R3]);
        cam.step(0.016, held);
        cam.pointerDown(1, 0, 0);
        cam.pointerMove(1, 100, 0);
        cam.step(0.016, held);
        expect(cam.goal.az).not.toBeCloseTo(START.az, 3);
    });

    it('recentre takes the short way round after whole turns of orbit', () => {
        const cam = camera();
        cam.pointerDown(1, 0, 0);
        cam.pointerMove(1, (-4.6 * Math.PI) / O.dragRadPerPx, 0);
        const from = cam.step(0.016).az;
        cam.recentre();
        // 2.3 turns out: the nearest start angle is within half a turn.
        expect(Math.abs(cam.goal.az - from)).toBeLessThanOrEqual(Math.PI);
        expect(Math.cos(cam.goal.az)).toBeCloseTo(Math.cos(START.az), 6);
        expect(Math.sin(cam.goal.az)).toBeCloseTo(Math.sin(START.az), 6);
    });

    it('clamps the polar angle and the distance (§1.4)', () => {
        const cam = camera();
        cam.pointerDown(1, 0, 0);
        cam.pointerMove(1, 0, 100_000);
        cam.wheel(100_000);
        expect(cam.goal.polar).toBe(O.minPolar);
        expect(cam.goal.dist).toBe(O.maxDistance);
        cam.pointerMove(1, 0, -100_000);
        cam.wheel(-100_000);
        cam.wheel(-100_000);
        expect(cam.goal.polar).toBe(O.maxPolar);
        expect(cam.goal.dist).toBe(O.minDistance);
    });

    it('ignores keys that are not the view’s, so Tab and Esc leave as always', () => {
        const cam = camera();
        for (const key of ['Tab', 'Escape', 'Enter', ' ', 'x']) expect(cam.keyDown(key)).toBe(false);
        expect(Object.keys(LAKE_KEYS)).toEqual(expect.arrayContaining(['q', 'e', 'r', 'arrowleft']));
    });

    it('a stick inside the deadzone is rest, not a slow drift', () => {
        const cam = camera();
        cam.step(10, pad([0.1, 0.05, -0.1, 0.1]));
        expectPose(cam.goal, START);
    });
});

describe('LakesideCamera — the wrangle (D4 a)', () => {
    it('the left stick pulls the rod and leaves the camera where it is', () => {
        const cam = camera();
        cam.setWrangling(true);
        cam.step(1, pad([-0.8, 0.3, 0, 0]));
        expectPose(cam.goal, START);
        expect(cam.pull()).toEqual({ x: -0.8, y: 0.3 });
    });

    it('the right stick and a drag still orbit during it', () => {
        const cam = camera();
        cam.setWrangling(true);
        cam.step(SWING_X / O.stickRadPerSec, pad([-1, 0, 1, 0]));
        expect(cam.goal.az).toBeCloseTo(START.az - SWING_X, 6);
        cam.pointerDown(1, 0, 0);
        cam.pointerMove(1, SWING_X / O.dragRadPerPx, 0);
        expect(cam.goal.az).toBeCloseTo(START.az - 2 * SWING_X, 6);
    });

    it('the arrows are the keyboard’s left stick: they pull, and do not orbit', () => {
        const cam = camera();
        cam.setWrangling(true);
        cam.keyDown('ArrowLeft');
        cam.keyDown('s');
        cam.step(1);
        expectPose(cam.goal, START);
        expect(cam.pull()).toEqual({ x: -1, y: 1 });
    });

    it('the reel pad pulls by where the finger sits, and wins while it is down', () => {
        const cam = camera();
        cam.setWrangling(true);
        cam.step(0.016, pad([0.5, 0, 0, 0]));
        cam.setReelPad(1.4);
        expect(cam.pull()).toEqual({ x: 1, y: 0 });
        cam.setReelPad(null);
        expect(cam.pull()).toEqual({ x: 0.5, y: 0 });
    });

    it('outside the wrangle there is no pull, and leaving it drops a held one', () => {
        const cam = camera();
        cam.setReelPad(-1);
        expect(cam.pull()).toEqual({ x: 0, y: 0 });
        cam.setWrangling(true);
        cam.keyDown('ArrowRight');
        cam.setWrangling(false);
        cam.step(1);
        // The held arrow was the rod; it does not become an orbit on landing.
        expectPose(cam.goal, START);
    });
});

describe('LakesideCamera — motion (§3.1)', () => {
    it('reduced motion: the pose IS the goal, every frame', () => {
        const cam = camera(true);
        cam.pointerDown(1, 0, 0);
        cam.pointerMove(1, 120, 30);
        expectPose(cam.step(0.016), cam.goal);
    });

    it('full motion: the pose eases towards the goal at the damping rate', () => {
        const cam = camera(false);
        cam.pointerDown(1, 0, 0);
        cam.pointerMove(1, 100, 0);
        const goalAz = cam.goal.az;
        const pose = cam.step(0.016);
        const k = 1 - Math.exp(-O.damping * 0.016);
        expect(pose.az).toBeCloseTo(START.az + (goalAz - START.az) * k, 9);
        expect(pose.az).not.toBeCloseTo(goalAz, 3);
    });

    it('the setting can change while the lake is open, and the next frame snaps', () => {
        const cam = camera(false);
        cam.pointerDown(1, 0, 0);
        cam.pointerMove(1, 100, 0);
        cam.step(0.016);
        cam.setReducedMotion(true);
        expectPose(cam.step(0.016), cam.goal);
    });

    it('never moves by itself: with no input, no frame changes the pose', () => {
        for (const reduced of [true, false]) {
            const cam = camera(reduced);
            for (let i = 0; i < 120; i++) cam.step(1 / 60, pad([0, 0, 0, 0]));
            expectPose(cam.step(1 / 60), START);
        }
    });

    it('full motion: once the thumb stops, the ease settles on the goal and stays', () => {
        const cam = camera(false);
        cam.pointerDown(1, 0, 0);
        cam.pointerMove(1, 100, 0);
        cam.pointerUp(1);
        let pose = cam.step(1 / 60);
        for (let i = 0; i < 600; i++) pose = cam.step(1 / 60);
        expectPose(pose, cam.goal);
    });
});
