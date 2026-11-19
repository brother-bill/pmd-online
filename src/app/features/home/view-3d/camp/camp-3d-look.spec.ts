import * as THREE from 'three';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { CAMP_3D } from '../../config/camp-3d.config';
import { CampLook, fogRange, sunDirection } from './camp-3d-look';
import { CAMP_TIMES } from './camp-time-of-day';
import { foliageUniforms } from './camp-3d-materials';

/** The camp's light, sky and air (ticket #3338): the slice's values per time of day. */

// Specs share one three module (`isolate: false`), and the lakeside scene turns
// colour management off for the whole module. These tests assert colour-managed
// blends, so they pin the setting and put back what they found.
let colorManagementBefore = true;
beforeEach(() => {
    colorManagementBefore = THREE.ColorManagement.enabled;
    THREE.ColorManagement.enabled = true;
});
afterEach(() => {
    THREE.ColorManagement.enabled = colorManagementBefore;
});

describe('sunDirection', () => {
    it('puts the sun at the screen\'s upper left for the camp\'s camera, which looks from +z', () => {
        for (const time of CAMP_TIMES) {
            const t = CAMP_3D.look.times[time];
            const dir = sunDirection(t.elevationDeg, t.azimuthDeg);
            expect(dir.length()).toBeCloseTo(1, 9);
            expect(dir.y).toBeCloseTo(Math.sin(THREE.MathUtils.degToRad(t.elevationDeg)), 9);
            // Left (-x) and far (-z): shadows fall to the lower right, as in the concept.
            expect(dir.x, time).toBeLessThan(0);
            expect(dir.z, time).toBeLessThan(0);
        }
    });

    it('turns the slice\'s azimuths by the difference between the two cameras', () => {
        expect(CAMP_3D.look.sunAzimuthOffsetDeg).toBe(45);
        const dir = sunDirection(0, 45);
        expect(dir.x).toBeCloseTo(0, 9);
        expect(dir.z).toBeCloseTo(1, 9);
    });
});

describe('fogRange', () => {
    it('opens at min(26, draw × 0.42) and closes at draw × 1.1', () => {
        expect(fogRange(45)).toEqual({ near: 45 * 0.42, far: 45 * 1.1 });
        expect(fogRange(130)).toEqual({ near: 26, far: 130 * 1.1 });
    });
});

describe('CampLook', () => {
    it('lights the scene for each time of day: sun, fill, fog = horizon, rim', () => {
        const scene = new THREE.Scene();
        const uniforms = foliageUniforms();
        const look = new CampLook(scene, uniforms);
        expect(look.time).toBe('golden');
        expect(scene.fog).toBe(look.fog);
        expect(scene.children).toEqual(expect.arrayContaining([look.hemi, look.sun, look.sky]));
        for (const time of CAMP_TIMES) {
            const t = CAMP_3D.look.times[time];
            look.setTime(time);
            expect(look.sun.color.getHex()).toBe(new THREE.Color(t.sun).getHex());
            expect(look.sun.intensity).toBe(t.sunIntensity);
            expect(look.hemi.color.getHex()).toBe(new THREE.Color(t.hemiSky).getHex());
            expect(look.hemi.groundColor.getHex()).toBe(new THREE.Color(t.hemiGround).getHex());
            expect(look.hemi.intensity).toBe(t.hemiIntensity);
            expect(look.fog.color.getHex()).toBe(new THREE.Color(t.horizon).getHex());
            expect(look.exposure).toBeCloseTo(t.exposure, 9);
            expect(look.nightShare).toBe(time === 'night' ? 1 : 0);
            expect(look.time).toBe(time);
            expect(look.actorTint.getHex()).toBe(new THREE.Color(t.actorTint).getHex());
            const dir = sunDirection(t.elevationDeg, t.azimuthDeg);
            expect(look.sunDir.distanceTo(dir)).toBeLessThan(1e-9);
        }
        look.setTime('golden');
        expect(uniforms.uRim.value.getHex()).toBe(new THREE.Color(CAMP_3D.look.times.golden.rim).getHex());
        look.dispose();
    });

    it('blends the rows: colours in sRGB, numbers linearly, the light\'s direction between the two', () => {
        const look = new CampLook(new THREE.Scene(), foliageUniforms());
        const { golden, night } = CAMP_3D.look.times;
        look.setTime({ day: 0, golden: 0.5, night: 0.5 });
        // The nearest of a tie is the earlier row: the billboards stay baked under golden hour.
        expect(look.time).toBe('golden');
        expect(look.sun.intensity).toBeCloseTo((golden.sunIntensity + night.sunIntensity) / 2, 9);
        expect(look.exposure).toBeCloseTo((golden.exposure + night.exposure) / 2, 9);
        // Half way in sRGB is darker than half way in linear light: dusk reads as deep as it looks.
        const [r, g, b] = [16, 8, 0].map(shift => (((golden.horizon >> shift) & 255) + ((night.horizon >> shift) & 255)) / 2 / 255);
        const half = new THREE.Color().setRGB(r, g, b, THREE.SRGBColorSpace);
        expect(look.fog.color.r).toBeCloseTo(half.r, 6);
        expect(look.fog.color.g).toBeCloseTo(half.g, 6);
        expect(look.fog.color.b).toBeCloseTo(half.b, 6);
        const linearHalf = new THREE.Color(golden.horizon).lerp(new THREE.Color(night.horizon), 0.5);
        expect(look.fog.color.r).toBeLessThan(linearHalf.r);
        expect(look.sunDir.length()).toBeCloseTo(1, 9);
        const toGolden = look.sunDir.angleTo(sunDirection(golden.elevationDeg, golden.azimuthDeg));
        const toNight = look.sunDir.angleTo(sunDirection(night.elevationDeg, night.azimuthDeg));
        expect(toGolden).toBeCloseTo(toNight, 6);
        expect(toGolden).toBeGreaterThan(0.01);
        look.dispose();
    });

    it('makes the night\'s light a moon: cool and high, its shadow softer and fainter, its rim on the foliage', () => {
        const uniforms = foliageUniforms();
        const look = new CampLook(new THREE.Scene(), uniforms);
        const { shadow, times } = CAMP_3D.look;
        look.setTime('night');
        expect(look.sun.color.b).toBeGreaterThan(look.sun.color.r);
        expect(times.night.elevationDeg).toBeGreaterThan(times.golden.elevationDeg);
        expect(look.sun.shadow.radius).toBe(shadow.moon.radius);
        expect(look.sun.shadow.intensity).toBe(shadow.moon.intensity);
        expect(shadow.moon.radius).toBeGreaterThan(shadow.radius);
        expect(shadow.moon.intensity).toBeLessThan(shadow.intensity);
        const rim = uniforms.uRim.value;
        expect(rim.b).toBeGreaterThan(rim.r);
        expect(rim.b).toBeCloseTo(new THREE.Color(times.night.rim).b * times.night.rimStrength / times.golden.rimStrength, 6);
        // Half way into the night, half the moon's softness.
        look.setTime({ day: 0, golden: 0.5, night: 0.5 });
        expect(look.sun.shadow.radius).toBeCloseTo((shadow.radius + shadow.moon.radius) / 2, 9);
        look.dispose();
    });

    it('measures the mean light a round tree takes: half the sky and ground, a quarter of the sun', () => {
        const look = new CampLook(new THREE.Scene(), foliageUniforms());
        look.setTime('day');
        const day = look.meanLight();
        const t = CAMP_3D.look.times.day;
        const expected = new THREE.Color(t.hemiSky).add(new THREE.Color(t.hemiGround)).multiplyScalar(0.5 * t.hemiIntensity)
            .add(new THREE.Color(t.sun).multiplyScalar(0.25 * t.sunIntensity));
        expect(day.r).toBeCloseTo(expected.r, 6);
        look.setTime('night');
        expect(look.meanLight().r).toBeLessThan(day.r * 0.2);
        look.dispose();
    });

    it('carries the slice\'s shadow settings, and a map only when asked', () => {
        const look = new CampLook(new THREE.Scene(), foliageUniforms());
        const { shadow } = look.sun;
        expect([shadow.bias, shadow.normalBias]).toEqual([-0.0004, 0.04]);
        // Golden hour's sun: the slice's PCF radius and darkness.
        expect([shadow.radius, shadow.intensity]).toEqual([4, 0.72]);
        const camera = shadow.camera as THREE.OrthographicCamera;
        expect([camera.left, camera.right, camera.top, camera.bottom]).toEqual([-22, 22, 22, -22]);
        expect(look.sun.castShadow).toBe(false);
        expect(look.setShadowMap(2048)).toBe(true);
        expect(look.sun.castShadow).toBe(true);
        expect(shadow.mapSize.x).toBe(2048);
        expect(look.setShadowMap(2048)).toBe(false);
        look.setShadowMap(0);
        expect(look.sun.castShadow).toBe(false);
        look.dispose();
    });

    it('keeps the sun on the pivot and the dome round the lens', () => {
        const look = new CampLook(new THREE.Scene(), foliageUniforms());
        const camera = new THREE.PerspectiveCamera();
        camera.position.set(3, 9, 20);
        look.follow({ x: 4, y: 0.5, z: 6 }, camera);
        expect(look.sun.target.position.toArray()).toEqual([4, 0.5, 6]);
        expect(look.sun.position.clone().sub(look.sun.target.position).normalize().dot(look.sunDir)).toBeCloseTo(1, 9);
        expect(look.sky.position.toArray()).toEqual([3, 9, 20]);
        expect(look.sky.material.depthWrite).toBe(false);
        look.dispose();
    });
});
