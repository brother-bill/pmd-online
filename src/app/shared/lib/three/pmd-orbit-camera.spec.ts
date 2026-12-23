import { LibGamepadButton } from '@singularity/ngx-ui';
import { describe, expect, it, vi } from 'vitest';

import { PmdOrbitCamera, type OrbitConfig } from './pmd-orbit-camera';

/**
 * The orbit's numbers are the view's, handed in: a camera built with one
 * config never reads another's.
 */
const CUSTOM: OrbitConfig = {
    startAzimuth: -1,
    startPolar: 0.9,
    startDistance: 5,
    minDistance: 2,
    maxDistance: 6,
    minPolar: 0.5,
    maxPolar: 1.1,
    dragRadPerPx: 0.01,
    stickRadPerSec: 3,
    keyRadPerSec: 1,
    stickDeadzone: 0.4,
    zoomPerWheelPx: 0.002,
    zoomPerSec: 4,
    damping: 6,
};

/** The spike's orbit (doc 44), which the lake used until it took the camp's `StageSetCamera`. */
const SPIKE: OrbitConfig = {
    startAzimuth: 0.35,
    startPolar: 1.3,
    startDistance: 9,
    minDistance: 4,
    maxDistance: 18,
    minPolar: 0.35,
    maxPolar: 1.45,
    dragRadPerPx: 0.006,
    stickRadPerSec: 2.2,
    keyRadPerSec: 1.6,
    stickDeadzone: 0.15,
    zoomPerWheelPx: 0.001,
    zoomPerSec: 8,
    damping: 12,
};

function camera(orbit: OrbitConfig, reducedMotion = true): PmdOrbitCamera {
    return new PmdOrbitCamera({ reducedMotion, orbit });
}

function trigger(index: number, value: number): Gamepad {
    const buttons = Array.from({ length: 17 }, (_, i) => ({ pressed: i === index && value > 0.5, touched: false, value: i === index ? value : 0 }));
    return { id: 'spec-pad', index: 0, connected: true, mapping: 'standard', timestamp: 0, axes: [0, 0, 0, 0], buttons } as unknown as Gamepad;
}

describe('PmdOrbitCamera — an injected orbit config', () => {
    it('starts, and recentres, at the config it was given', () => {
        const cam = camera(CUSTOM);
        expect(cam.step(0)).toEqual({ az: -1, polar: 0.9, dist: 5 });
        cam.keyDown('ArrowLeft');
        cam.step(1);
        cam.keyUp('ArrowLeft');
        cam.recentre();
        expect(cam.step(0)).toEqual({ az: -1, polar: 0.9, dist: 5 });
    });

    it('clamps distance and polar to the given limits', () => {
        const cam = camera(CUSTOM);
        cam.wheel(100_000);
        expect(cam.step(0).dist).toBe(CUSTOM.maxDistance);
        cam.wheel(-100_000);
        expect(cam.step(0).dist).toBe(CUSTOM.minDistance);
        cam.pointerDown(1, 0, 0);
        cam.pointerMove(1, 0, -10_000);
        expect(cam.step(0).polar).toBe(CUSTOM.maxPolar);
        cam.pointerMove(1, 0, 10_000);
        expect(cam.step(0).polar).toBe(CUSTOM.minPolar);
    });

    it('turns at the given rates', () => {
        const drag = camera(CUSTOM);
        drag.pointerDown(1, 0, 0);
        drag.pointerMove(1, 20, 0);
        expect(drag.step(0).az).toBeCloseTo(CUSTOM.startAzimuth - 20 * CUSTOM.dragRadPerPx, 12);

        const keys = camera(CUSTOM);
        keys.keyDown('d');
        expect(keys.step(0.5).az).toBeCloseTo(CUSTOM.startAzimuth - 0.5 * CUSTOM.keyRadPerSec, 12);

        const zoom = camera(CUSTOM);
        zoom.keyDown('q');
        expect(zoom.step(0.25).dist).toBeCloseTo(CUSTOM.startDistance + 0.25 * CUSTOM.zoomPerSec, 12);
    });

    it('reads the trigger deadzone from the config', () => {
        // 0.3 of travel is past the spike's 0.15 deadzone but inside this one's 0.4.
        const pad = trigger(LibGamepadButton.LT, 0.3);
        expect(camera(CUSTOM).step(0.5, pad).dist).toBe(CUSTOM.startDistance);
        expect(camera(SPIKE).step(0.5, pad).dist).toBeGreaterThan(SPIKE.startDistance);
    });

    it('eases at the given damping when motion is not reduced', () => {
        const cam = camera(CUSTOM, false);
        cam.goal.dist = CUSTOM.startDistance + 1;
        const k = 1 - Math.exp(-CUSTOM.damping * 0.1);
        expect(cam.step(0.1).dist).toBeCloseTo(CUSTOM.startDistance + k, 12);
    });

    it('two cameras on two configs do not share a pose', () => {
        const spike = camera(SPIKE);
        const other = camera(CUSTOM);
        other.wheel(500);
        expect(spike.step(0)).toEqual({
            az: SPIKE.startAzimuth,
            polar: SPIKE.startPolar,
            dist: SPIKE.startDistance,
        });
    });

    it('keeps a bounded azimuth inside its arc, whatever drives it', () => {
        const arc: OrbitConfig = { ...CUSTOM, startAzimuth: 0, minAzimuth: -0.7, maxAzimuth: 0.7 };
        const drag = camera(arc);
        drag.pointerDown(1, 0, 0);
        drag.pointerMove(1, -10_000, 0);
        expect(drag.step(0).az).toBe(0.7);
        drag.pointerMove(1, 10_000, 0);
        expect(drag.step(0).az).toBe(-0.7);

        const keys = camera(arc);
        keys.keyDown('ArrowLeft');
        expect(keys.step(60).az).toBe(0.7);
        keys.keyUp('ArrowLeft');
        keys.recentre();
        expect(keys.step(0).az).toBe(0);
    });

    it('leaves an unbounded azimuth free to go round', () => {
        const cam = camera(CUSTOM);
        cam.keyDown('ArrowLeft');
        expect(cam.step(10).az).toBeCloseTo(CUSTOM.startAzimuth + 10 * CUSTOM.keyRadPerSec, 12);
    });

    it('turns and zooms on a view\'s own commands, inside the same clamps', () => {
        const arc: OrbitConfig = { ...CUSTOM, startAzimuth: 0, minAzimuth: -0.7, maxAzimuth: 0.7 };
        const cam = camera(arc);
        cam.turn(-0.3, 0);
        expect(cam.step(0).az).toBeCloseTo(0.3, 12);
        cam.turn(-5, 5);
        const pose = cam.step(0);
        expect(pose.az).toBe(0.7);
        expect(pose.polar).toBe(arc.minPolar);
        cam.zoom(-100);
        expect(cam.step(0).dist).toBe(arc.minDistance);
        cam.zoom(100);
        expect(cam.step(0).dist).toBe(arc.maxDistance);
    });

    it('leaves the left stick and the triggers alone when the config says they are not the camera\'s', () => {
        const axes = [1, 0, 0, 0];
        const buttons = Array.from({ length: 17 }, () => ({ pressed: false, touched: false, value: 0 }));
        buttons[LibGamepadButton.LT] = { pressed: true, touched: true, value: 1 };
        const pad = { axes, buttons } as unknown as Gamepad;
        const free = camera(CUSTOM);
        const moved = free.step(1, pad);
        expect(moved.az).not.toBe(CUSTOM.startAzimuth);
        expect(moved.dist).not.toBe(CUSTOM.startDistance);

        const held = camera({ ...CUSTOM, leftStickOrbits: false, triggersZoom: false });
        const still = held.step(1, pad);
        expect(still.az).toBe(CUSTOM.startAzimuth);
        expect(still.dist).toBe(CUSTOM.startDistance);
        // The right stick still orbits.
        const right = held.step(1, { axes: [0, 0, 1, 0], buttons } as unknown as Gamepad);
        expect(right.az).not.toBe(CUSTOM.startAzimuth);
    });
});

describe('PmdOrbitCamera — onPinch', () => {
    it('is told each time two fingers zoom, and never for a one-finger orbit or the wheel', () => {
        const onPinch = vi.fn();
        const cam = new PmdOrbitCamera({ reducedMotion: true, orbit: CUSTOM, onPinch });
        cam.wheel(100);
        cam.pointerDown(1, 100, 100);
        cam.pointerMove(1, 150, 100);
        expect(onPinch).not.toHaveBeenCalled();
        cam.pointerDown(2, 300, 100);
        const before = cam.step(0).dist;
        cam.pointerMove(2, 400, 100);
        expect(onPinch).toHaveBeenCalledOnce();
        // Spreading the fingers brings the camera in.
        expect(cam.step(0).dist).toBeLessThan(before);
    });
});

describe('PmdOrbitCamera — a view that slides', () => {
    function sliding() {
        const onPan = vi.fn();
        const cam = new PmdOrbitCamera({ reducedMotion: true, orbit: CUSTOM, onPan });
        const pushed = () => onPan.mock.calls.reduce<[number, number]>(([x, y], [dx, dy]) => [x + dx, y + dy], [0, 0]);
        return { cam, onPan, pushed };
    }

    it('says it pans only when told whom to tell, and tells them of real travel alone', () => {
        expect(camera(CUSTOM).pans).toBe(false);
        expect(() => camera(CUSTOM).pan(3, 4)).not.toThrow();
        const { cam, onPan } = sliding();
        expect(cam.pans).toBe(true);
        cam.pan(0, 0);
        expect(onPan).not.toHaveBeenCalled();
        cam.pan(3, -4);
        expect(onPan).toHaveBeenCalledExactlyOnceWith(3, -4);
    });

    it('two fingers moving together slide it as far as they went, and neither turn nor zoom it', () => {
        const { cam, pushed } = sliding();
        const start = { ...cam.step(0) };
        cam.pointerDown(1, 0, 0);
        cam.pointerDown(2, 100, 0);
        cam.pointerMove(1, 4, 0);
        cam.pointerMove(2, 104, 0);
        expect(pushed()).toEqual([4, 0]);
        const end = cam.step(0);
        expect(end.az).toBeCloseTo(start.az, 10);
        expect(end.dist).toBeCloseTo(start.dist, 10);
        expect(end.polar).toBe(start.polar);
    });

    it('two fingers twisting take the scene round with them, the short way across the half turn', () => {
        const { cam } = sliding();
        const start = cam.step(0).az;
        cam.pointerDown(1, 0, 0);
        // Just short of pointing straight back, then just past it.
        const at = (angle: number): [number, number] => [100 * Math.cos(angle), 100 * Math.sin(angle)];
        cam.pointerDown(2, ...at(Math.PI - 0.1));
        cam.pointerMove(2, ...at(Math.PI + 0.1));
        expect(cam.step(0).az).toBeCloseTo(start + 0.2, 6);
    });

    it('one finger still orbits it, and slides nothing', () => {
        const { cam, onPan } = sliding();
        const start = cam.step(0).az;
        cam.pointerDown(1, 0, 0);
        cam.pointerMove(1, 20, 0);
        expect(cam.step(0).az).not.toBeCloseTo(start, 3);
        expect(onPan).not.toHaveBeenCalled();
    });

    it('without a slide, two fingers only zoom: a twist turns nothing', () => {
        const cam = camera(CUSTOM);
        const start = cam.step(0).az;
        cam.pointerDown(1, 0, 0);
        cam.pointerDown(2, 100, 0);
        cam.pointerMove(2, 0, 100);
        expect(cam.step(0).az).toBe(start);
    });
});
