import * as THREE from 'three';
import { describe, expect, it } from 'vitest';

import { CAMP_3D } from '../../shared/config/camp-3d.config';
import { CAMP_TIMES, CampLook, fogRange, sunDirection } from './camp-3d-look';
import { foliageUniforms } from './camp-3d-materials';

/** The camp's light, sky and air (ticket #3338): the slice's values per time of day. */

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
            expect(look.exposure).toBe(t.exposure);
            expect(look.night).toBe(time === 'night');
        }
        look.setTime('golden');
        expect(uniforms.uRim.value.getHex()).toBe(new THREE.Color(CAMP_3D.look.times.golden.rim).getHex());
        look.dispose();
    });

    it('carries the slice\'s shadow settings, and a map only when asked', () => {
        const look = new CampLook(new THREE.Scene(), foliageUniforms());
        const { shadow } = look.sun;
        expect([shadow.radius, shadow.intensity, shadow.bias, shadow.normalBias]).toEqual([4, 0.72, -0.0004, 0.04]);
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
