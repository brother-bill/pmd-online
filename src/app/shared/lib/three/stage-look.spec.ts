import * as THREE from 'three';
import { describe, expect, it } from 'vitest';

import {
    blendDirection,
    blendRowColour,
    blendRowNumber,
    nearestRow,
    StageLightRig,
    stageFogRange,
    type StageLightRow,
} from './stage-look';

/**
 * The shared stage rig (doc 79 §6). The camp's values through it are held
 * bit for bit by `camp-3d-look.spec.ts`; this spec holds the contract on
 * rows of its own, including the room-shaped row the next tickets build: no
 * sun, a window's key from a direction, a flat fill and no fog.
 */

type Time = 'noon' | 'dusk';
const ORDER: readonly Time[] = ['noon', 'dusk'];
const ROWS: Readonly<Record<Time, StageLightRow>> = {
    noon: { key: 0xffffff, keyIntensity: 3, keyFrom: { x: 0, y: 2, z: 0 }, fillSky: 0x8080ff, fillGround: 0x806040, fillIntensity: 1.5, exposure: 1, fog: 0xc0d0e0 },
    dusk: { key: 0xff8000, keyIntensity: 1, keyFrom: { x: 1, y: 0, z: 0 }, fillSky: 0x202040, fillGround: 0x100800, fillIntensity: 0.5, exposure: 1.4, fog: 0x101020 },
};

const NOON = { noon: 1, dusk: 0 };
const DUSK = { noon: 0, dusk: 1 };

describe('the row blend', () => {
    it('mixes numbers linearly and colours in sRGB', () => {
        const blend = { noon: 0.25, dusk: 0.75 };
        expect(blendRowNumber(ORDER, ROWS, blend, 'exposure')).toBeCloseTo(0.25 + 0.75 * 1.4, 12);
        const mixed = blendRowColour(ORDER, ROWS, blend, 'key', new THREE.Color());
        // Red is 1 in both; green is 1 and 0.5 (0x80) in sRGB, mixed there, then decoded.
        const expected = new THREE.Color().setRGB(1, 0.25 + 0.75 * (0x80 / 255), 0.25, THREE.SRGBColorSpace);
        expect(mixed.r).toBeCloseTo(expected.r, 12);
        expect(mixed.g).toBeCloseTo(expected.g, 12);
        expect(mixed.b).toBeCloseTo(expected.b, 12);
        // A row wholly is that row's own hex.
        expect(blendRowColour(ORDER, ROWS, DUSK, 'fillSky', new THREE.Color()).getHex()).toBe(0x202040);
    });

    it('mixes directions as a normalized weighted sum, and falls back to the nearest row where they cancel', () => {
        const dirs = { noon: new THREE.Vector3(0, 1, 0), dusk: new THREE.Vector3(1, 0, 0) };
        const half = blendDirection(ORDER, dirs, { noon: 0.5, dusk: 0.5 });
        expect(half.toArray().map(v => +v.toFixed(9))).toEqual([+Math.SQRT1_2.toFixed(9), +Math.SQRT1_2.toFixed(9), 0]);
        const opposite = { noon: new THREE.Vector3(0, 1, 0), dusk: new THREE.Vector3(0, -1, 0) };
        expect(blendDirection(ORDER, opposite, { noon: 0.5, dusk: 0.5 }).toArray()).toEqual([0, 1, 0]);
    });

    it('names the nearest row, a tie going to the earlier', () => {
        expect(nearestRow(ORDER, { noon: 0.5, dusk: 0.5 })).toBe('noon');
        expect(nearestRow(ORDER, { noon: 0.4, dusk: 0.6 })).toBe('dusk');
    });
});

describe('StageLightRig', () => {
    it('adds one fill and one key, lights them by the blend and normalizes each row\'s key', () => {
        const scene = new THREE.Scene();
        const rig = new StageLightRig(scene, ROWS, { order: ORDER, initial: NOON, fog: { nearCap: 20, nearOfDraw: 0.5, farOfDraw: 1 } });
        expect(scene.children).toEqual([rig.fill, rig.key, rig.key.target]);
        expect(scene.fog).toBe(rig.fog);
        expect(rig.time).toBe('noon');
        expect(rig.keyDir.toArray()).toEqual([0, 1, 0]);
        expect(rig.key.color.getHex()).toBe(0xffffff);
        expect(rig.fill.groundColor.getHex()).toBe(0x806040);
        expect(rig.fog!.color.getHex()).toBe(0xc0d0e0);
        rig.setBlend(DUSK);
        expect(rig.time).toBe('dusk');
        expect(rig.key.intensity).toBe(1);
        expect(rig.fill.intensity).toBe(0.5);
        expect(rig.exposure).toBe(1.4);
        expect(rig.keyDir.toArray()).toEqual([1, 0, 0]);
        rig.setDrawDistance(100);
        expect([rig.fog!.near, rig.fog!.far]).toEqual([20, 100]);
        rig.dispose();
    });

    it('lights a room-shaped row: no sun, a window key, a flat fill, no fog, the graded ACES on the renderer', () => {
        const window: StageLightRow = {
            key: 0xffe4b0, keyIntensity: 2.2, keyFrom: { x: -3, y: 6, z: 5 },
            fillSky: 0xfff1d2, fillGround: 0xfff1d2, fillIntensity: 2.4, exposure: 0.9,
        };
        const scene = new THREE.Scene();
        const rig = new StageLightRig(scene, { indoor: window }, { order: ['indoor'], initial: { indoor: 1 } });
        expect(rig.fog).toBeNull();
        expect(scene.fog).toBeNull();
        expect(rig.keyDir.length()).toBeCloseTo(1, 12);
        expect(rig.keyDir.dot(new THREE.Vector3(-3, 6, 5).normalize())).toBeCloseTo(1, 12);
        rig.setDrawDistance(50);
        // Equal sky and ground: every normal takes the same fill, the ambient it replaces.
        expect(rig.fill.color.equals(rig.fill.groundColor)).toBe(true);
        const renderer = { toneMapping: THREE.NoToneMapping as THREE.ToneMapping, toneMappingExposure: 1 };
        rig.applyTo(renderer);
        expect(renderer).toEqual({ toneMapping: THREE.CustomToneMapping, toneMappingExposure: 0.9 });
        rig.follow({ x: 1, y: 0, z: 2 }, 10);
        expect(rig.key.target.position.toArray()).toEqual([1, 0, 2]);
        expect(rig.key.position.distanceTo(rig.key.target.position)).toBeCloseTo(10, 9);
        rig.dispose();
    });

    it('moves the shadow box in whole texels, and only once its target is most of a step away', () => {
        const rig = new StageLightRig(new THREE.Scene(), ROWS, { order: ORDER, initial: NOON, shadow: { radius: 2, intensity: 0.5, bias: 0, normalBias: 0, halfExtent: 22, near: 1, far: 120 } });
        const at = () => rig.key.target.position.clone();
        const step = 44 * 3 / 128;
        const right = new THREE.Vector3(0, 1, 0).cross(rig.keyDir).normalize();
        rig.followInSteps({ x: 5, y: 1, z: 7 }, 60);
        const first = at();
        expect(first.distanceTo(new THREE.Vector3(5, 1, 7))).toBeLessThan(step * 0.87);
        expect(rig.key.position.clone().sub(first).normalize().dot(rig.keyDir)).toBeCloseTo(1, 9);
        // A walk of six units in small steps: a handful of places, whole texels apart, never far from the walker.
        const places = new Set<string>();
        for (let i = 0; i <= 300; i++) {
            const walker = new THREE.Vector3(5 + i * 0.02, 1, 7);
            rig.followInSteps(walker, 60);
            expect(at().distanceTo(walker)).toBeLessThan(step * 0.87);
            const across = (at().sub(first).dot(right)) / (44 / 2048);
            expect(Math.abs(across - Math.round(across))).toBeLessThan(1e-6);
            places.add(at().toArray().map(n => n.toFixed(5)).join());
        }
        expect(places.size).toBeGreaterThan(3);
        expect(places.size).toBeLessThan(14);
        rig.dispose();
    });

    it('leaves a shadow camera with no box as three made it, for a room to fit its own', () => {
        const rig = new StageLightRig(new THREE.Scene(), ROWS, { order: ORDER, initial: NOON, shadow: { radius: 2, intensity: 0.5, bias: 0, normalBias: 0 } });
        const fresh = new THREE.DirectionalLight().shadow.camera;
        const camera = rig.key.shadow.camera;
        expect([camera.left, camera.right, camera.near, camera.far]).toEqual([fresh.left, fresh.right, fresh.near, fresh.far]);
        expect(rig.key.shadow.radius).toBe(2);
        rig.dispose();
    });

    it('measures the mean light: half the fill\'s sky and ground, a quarter of the key', () => {
        const rig = new StageLightRig(new THREE.Scene(), ROWS, { order: ORDER, initial: { noon: 0.5, dusk: 0.5 } });
        const { fill, key } = rig;
        const expected = fill.color.clone().add(fill.groundColor).multiplyScalar(0.5 * fill.intensity)
            .add(key.color.clone().multiplyScalar(0.25 * key.intensity));
        expect(rig.meanLight().equals(expected)).toBe(true);
        rig.dispose();
    });

    it('sets the key\'s shadow once, and a map only when asked', () => {
        const rig = new StageLightRig(new THREE.Scene(), ROWS, {
            order: ORDER,
            initial: NOON,
            shadow: { radius: 3, intensity: 0.6, bias: -0.0004, normalBias: 0.02, halfExtent: 10, near: 1, far: 50 },
        });
        const { shadow } = rig.key;
        expect([shadow.radius, shadow.intensity, shadow.bias, shadow.normalBias]).toEqual([3, 0.6, -0.0004, 0.02]);
        const camera = shadow.camera as THREE.OrthographicCamera;
        expect([camera.left, camera.right, camera.top, camera.bottom, camera.near, camera.far]).toEqual([-10, 10, 10, -10, 1, 50]);
        expect(rig.key.castShadow).toBe(false);
        expect(rig.setShadowMap(1024)).toBe(true);
        expect(rig.key.castShadow).toBe(true);
        expect(rig.setShadowMap(1024)).toBe(false);
        rig.setShadowMap(0);
        expect(rig.key.castShadow).toBe(false);
        rig.dispose();
    });

    it('opens the fog at min(nearCap, draw × nearOfDraw)', () => {
        expect(stageFogRange(40, { nearCap: 26, nearOfDraw: 0.5, farOfDraw: 1.1 })).toEqual({ near: 20, far: 40 * 1.1 });
        expect(stageFogRange(100, { nearCap: 26, nearOfDraw: 0.5, farOfDraw: 1.1 })).toEqual({ near: 26, far: 100 * 1.1 });
    });
});
