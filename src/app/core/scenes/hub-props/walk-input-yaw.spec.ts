import * as THREE from 'three';
import { describe, expect, it } from 'vitest';

import { orbitPosition } from '../../../shared/lib/three/orbit-placement';
import { turnWalkInput } from './walk-input-yaw';

/**
 * Camera-relative walking (doc 77 §6, W1): the walker's key and stick
 * vector, turned by the camp camera's azimuth. Map axes throughout: x east,
 * y down the map, which the camp's 3D world lays out as x east, z south.
 */

const UP = { x: 0, y: -1 };
const DIAGONAL = { x: Math.SQRT1_2, y: -Math.SQRT1_2 };

/** The angle from `a` to `b`, radians, in (-π, π]. */
function angleBetween(a: { x: number; y: number }, b: { x: number; y: number }): number {
    return Math.atan2(a.x * b.y - a.y * b.x, a.x * b.x + a.y * b.y);
}

describe('turnWalkInput (doc 77 §6, W1)', () => {
    it('a yaw of 0 leaves every vector bit-identical, signed zeros included', () => {
        const inputs = [UP, { x: 1, y: 0 }, { x: -0, y: 0 }, { x: 0.3, y: -0.7 }, DIAGONAL, { x: -1, y: 1 }];
        for (const input of inputs) {
            const out = turnWalkInput(input, 0);
            expect(out).toBe(input);
            expect(Object.is(out.x, input.x) && Object.is(out.y, input.y)).toBe(true);
        }
        // A broken yaw is no turn at all, rather than a NaN walk.
        expect(turnWalkInput(UP, Number.NaN)).toBe(UP);
        expect(turnWalkInput(UP, Number.POSITIVE_INFINITY)).toBe(UP);
    });

    it('a yaw of 0.4 turns a held up press by 0.4 rad', () => {
        const out = turnWalkInput(UP, 0.4);
        expect(Math.abs(angleBetween(UP, out))).toBeCloseTo(0.4, 12);
        expect(out.x).toBeCloseTo(-Math.sin(0.4), 12);
        expect(out.y).toBeCloseTo(-Math.cos(0.4), 12);
        // The other stop turns it the same amount the other way.
        expect(angleBetween(UP, turnWalkInput(UP, -0.4))).toBeCloseTo(-angleBetween(UP, out), 12);
    });

    it('turns every direction the same way: the whole compass rotates as one', () => {
        for (let i = 0; i < 8; i++) {
            const a = (i * Math.PI) / 4;
            const input = { x: Math.cos(a), y: Math.sin(a) };
            expect(angleBetween(input, turnWalkInput(input, 0.4))).toBeCloseTo(angleBetween(UP, turnWalkInput(UP, 0.4)), 12);
        }
    });

    it('diagonals and half-tilts keep their length', () => {
        for (const yaw of [-0.4, 0.4, 0.17, -Math.PI / 4]) {
            const diagonal = turnWalkInput(DIAGONAL, yaw);
            expect(Math.hypot(diagonal.x, diagonal.y)).toBeCloseTo(1, 12);
            const raw = turnWalkInput({ x: 1, y: -1 }, yaw);
            expect(Math.hypot(raw.x, raw.y)).toBeCloseTo(Math.SQRT2, 12);
            const half = turnWalkInput({ x: 0, y: -0.5 }, yaw);
            expect(Math.hypot(half.x, half.y)).toBeCloseTo(0.5, 12);
            const tilt = turnWalkInput({ x: 0.3, y: 0.4 }, yaw);
            expect(Math.hypot(tilt.x, tilt.y)).toBeCloseTo(0.5, 12);
        }
    });

    it('up walks away from the camera as orbitPosition places it, and right walks to the screen\'s right', () => {
        const pivot = new THREE.Vector3(0, 0, 0);
        for (const az of [-0.4, 0, 0.4]) {
            const lens = orbitPosition({ az, polar: 1, dist: 10 }, pivot, new THREE.Vector3());
            // Away from the lens on the ground: from the camera toward the pivot.
            const away = new THREE.Vector2(pivot.x - lens.x, pivot.z - lens.z).normalize();
            const up = turnWalkInput(UP, az);
            expect(up.x).toBeCloseTo(away.x, 12);
            expect(up.y).toBeCloseTo(away.y, 12);
            // The camera's right on the ground: forward × world up.
            const forward = new THREE.Vector3(away.x, 0, away.y);
            const right = forward.clone().cross(new THREE.Vector3(0, 1, 0));
            const walkRight = turnWalkInput({ x: 1, y: 0 }, az);
            expect(walkRight.x).toBeCloseTo(right.x, 12);
            expect(walkRight.y).toBeCloseTo(right.z, 12);
        }
    });
});
