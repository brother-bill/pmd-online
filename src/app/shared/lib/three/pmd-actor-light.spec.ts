import * as THREE from 'three';
import { describe, expect, it } from 'vitest';

import { HOME_3D } from '../../config/home-3d.config';
import { ACTOR_LIGHT_GLSL, actorLight, actorLightResponse } from './pmd-actor-light';
import { PmdBillboard } from './pmd-billboard';
import { BILLBOARD_FRAGMENT } from './pmd-billboard-shaders';
import type { PmdAnimationSheet, PmdSpriteSheet } from './pmd-sprite-sheets';

const CONFIG = HOME_3D.actorLight;
const lum = (c: { r: number; g: number; b: number }) => 0.2126 * c.r + 0.7152 * c.g + 0.0722 * c.b;

describe('the light an actor\'s sprite takes (owner capture 2026-11-27: the day room blew the walker out)', () => {
    it('passes light under the knee unchanged: night, dusk and shade still dim and tint a sprite', () => {
        for (const l of [0, 0.05, 0.21, 0.33, 0.48, CONFIG.knee]) expect(actorLightResponse(l, CONFIG)).toBe(l);
        const moon = actorLight({ r: 0.14, g: 0.21, b: 0.47 }, CONFIG, { r: 0, g: 0, b: 0 });
        expect(moon).toEqual({ r: 0.14, g: 0.21, b: 0.47 });
    });

    it('eases toward the cap above the knee: always rising, smooth at the knee, never at the cap', () => {
        let before: number = CONFIG.knee;
        for (let l = CONFIG.knee + 0.01; l < 40; l *= 1.07) {
            const now = actorLightResponse(l, CONFIG);
            expect(now).toBeGreaterThanOrEqual(before);
            expect(now).toBeLessThanOrEqual(CONFIG.cap);
            expect(now).toBeLessThanOrEqual(l);
            before = now;
        }
        // Slope 1 at the knee: no kink where the shoulder starts.
        const step = 1e-4;
        expect((actorLightResponse(CONFIG.knee + step, CONFIG) - CONFIG.knee) / step).toBeCloseTo(1, 3);
        // The numbers the room gave a card before: its day fill, the window's sun on it, a lamp beside it.
        expect(actorLightResponse(0.848, CONFIG)).toBeCloseTo(0.724, 3);
        expect(actorLightResponse(1.091, CONFIG)).toBeCloseTo(0.771, 3);
        expect(actorLightResponse(1.278, CONFIG)).toBeCloseTo(0.786, 3);
        // Junk in, no light out.
        expect(actorLightResponse(Number.NaN, CONFIG)).toBe(0);
        expect(actorLightResponse(-1, CONFIG)).toBe(0);
        expect(actorLightResponse(5, { knee: 0.8, cap: 0.8 })).toBe(0.8);
    });

    it('keeps the light\'s hue: one scale for all three channels, to the response\'s luminance', () => {
        const warm = { r: 1.56, g: 1.24, b: 0.81 };
        const out = actorLight(warm, CONFIG, { r: 0, g: 0, b: 0 });
        expect(lum(out)).toBeCloseTo(actorLightResponse(lum(warm), CONFIG), 9);
        expect(out.r / out.g).toBeCloseTo(warm.r / warm.g, 9);
        expect(out.b / out.g).toBeCloseTo(warm.b / warm.g, 9);
        expect(actorLight({ r: 0, g: 0, b: 0 }, CONFIG, { r: 1, g: 1, b: 1 })).toEqual({ r: 0, g: 0, b: 0 });
    });

    it('pins the cap: under the room\'s bloom threshold with room for the window\'s shaft, and a response of a few percent', () => {
        const threshold = HOME_3D.post.bloom.threshold;
        expect(CONFIG.knee).toBeLessThan(CONFIG.cap);
        // A white texel (albedo 1) under any light is at most the cap; the shaft over it adds about 0.1.
        expect(CONFIG.cap + 0.1).toBeLessThanOrEqual(threshold);
        // Modest: the brightest light never shows more than cap / knee over the knee's.
        expect(CONFIG.cap / CONFIG.knee).toBeLessThan(1.5);
        // And not so low that a sprite goes muddy in a day room.
        expect(CONFIG.cap).toBeGreaterThanOrEqual(0.7);
    });

    it('is what the billboard\'s lit program does: the shoulder on the light, the finished color held to the cap', () => {
        expect(BILLBOARD_FRAGMENT).toContain(ACTOR_LIGHT_GLSL);
        expect(BILLBOARD_FRAGMENT).toContain('pmdActorHold(albedo * pmdActorLight(uLight + uSunLight * sunShade) + uRim * open)');
        // Nothing else writes the lit color.
        expect(BILLBOARD_FRAGMENT.match(/vec3 col = /g)).toHaveLength(2);
    });

    it('holds a billboard under any pile of lights to the cap, in the sun and in its shadow', () => {
        const idle: PmdAnimationSheet = {
            name: 'Idle',
            texture: new THREE.Texture(),
            imageSize: { w: 32, h: 320 },
            frameSize: { w: 32, h: 40 },
            durations: [30],
            frames: new Map(Array.from({ length: 8 }, (_, row) => [`${row}_0`, { x: 0, y: row * 40, w: 32, h: 40 }])),
            offsets: [],
            feetTexels: 8,
        };
        const sheet: PmdSpriteSheet = { dexId: '0025', variantId: '0000', animations: new Map([['Idle', idle]]) };
        const billboard = new PmdBillboard(sheet, { facing: { x: 0, z: -1 } });
        const camera = new THREE.PerspectiveCamera(40, 16 / 9, 0.1, 100);
        camera.position.set(0, 3, 4);
        camera.lookAt(0, 0, 0);
        camera.updateMatrixWorld(true);
        const sun = new THREE.DirectionalLight(0xffe4b0, 40);
        sun.position.set(2, 4, 3);
        sun.castShadow = true;
        const lamp = new THREE.PointLight(0xffc27a, 60, 6, 1);
        lamp.position.set(0.3, 0.6, 0.4);
        const lights = [new THREE.HemisphereLight(0xfff1d2, 0xc2b79f, 12), sun, lamp];
        for (const light of lights) light.updateMatrixWorld(true);
        billboard.setAnchor(new THREE.Vector3());
        billboard.update(0, { camera, viewportPx: new THREE.Vector2(1280, 720), tint: new THREE.Color(1, 1, 1), worldPerTexel: HOME_3D.worldPerTexel, lights });
        expect(billboard.isLit).toBe(true);
        const raw = billboard.lightNow.unshadowed.clone().add(billboard.lightNow.shadowed);
        expect(lum(raw)).toBeGreaterThan(5);
        for (const shade of [0, 0.5, 1]) {
            const shown = billboard.shownLight(shade);
            // (To the last bit of a float: the three channels are scaled, then summed again.)
            expect(lum(shown)).toBeLessThanOrEqual(CONFIG.cap + 1e-12);
            expect(lum(shown)).toBeGreaterThan(CONFIG.knee);
        }
        const material = billboard.mesh.material as THREE.ShaderMaterial;
        expect(material.uniforms['uLightCap'].value.toArray()).toEqual([CONFIG.knee, CONFIG.cap]);
        billboard.dispose();
    });
});
