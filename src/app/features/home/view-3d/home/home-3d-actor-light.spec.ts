import * as THREE from 'three';
import { describe, expect, it } from 'vitest';

import { BALANCE } from '../../../../shared/config/balance.config';
import { HOME_3D } from '../../../../shared/config/home-3d.config';
import { cardLight, cardLightOf, cardNormal, collectLights, luminance } from '../../../../shared/lib/three/card-lighting';
import { actorLight } from '../../../../shared/lib/three/pmd-actor-light';
import { CAMP_3D } from '../../config/camp-3d.config';
import { HOME_3D_STAGE } from '../../config/home-3d-stage.config';
import { home3dLightRig } from './home-3d-scene';

/**
 * The light the room's and the camp's own rigs put on an actor's sprite
 * (owner capture 2026-11-27: in the day room the walker was "a glowing pale
 * yellow-white with a soft halo", fine at the far left and at night). The
 * numbers a card takes from each rig, before the sprite's shoulder
 * (`HOME_3D.actorLight`) and after it.
 */
const CAP = HOME_3D.actorLight;

/** The light on a card half a unit up at the pivot, seen from the view's start pose: all of it, and without the key (its shadow). */
function onCard(lights: readonly THREE.Light[], pitch: number, distance: number): { readonly lit: THREE.Color; readonly shade: THREE.Color } {
    const camera = new THREE.PerspectiveCamera(40, 16 / 9, 0.1, 100);
    camera.position.set(0, distance * Math.cos(pitch), distance * Math.sin(pitch));
    camera.lookAt(0, 0, 0);
    camera.updateMatrixWorld(true);
    const at = new THREE.Vector3(0, 0.6, 0);
    const light = cardLight(lights, at, cardNormal(camera), camera.position.clone().sub(at).normalize(), cardLightOf());
    return { lit: light.unshadowed.clone().add(light.shadowed), shade: light.unshadowed.clone() };
}

const shown = (light: THREE.Color) => luminance(actorLight(light, CAP, new THREE.Color()));

function roomLights(): THREE.Light[] {
    const scene = new THREE.Scene();
    const rig = home3dLightRig(scene);
    // The key is the window's: it reaches a card only where the window lets it (the shadow map's share).
    rig.key.castShadow = true;
    scene.updateMatrixWorld(true);
    return collectLights(scene, []);
}

function lampAt(distance: number): THREE.PointLight {
    const tuning = BALANCE.furnitureLight3d;
    const lamp = new THREE.PointLight(0xffc27a, tuning.intensity * HOME_3D.lamps.lightScale, 3, tuning.decay);
    lamp.position.set(-distance * 0.7, 0.9, distance * 0.7);
    lamp.updateMatrixWorld(true);
    return lamp;
}

describe('the light on an actor\'s sprite, from the views\' own rigs', () => {
    it('the day room put more light on a sprite than the bloom threshold: the cause', () => {
        const threshold = HOME_3D.post.bloom.threshold;
        const { lit, shade } = onCard(roomLights(), HOME_3D_STAGE.pitch, HOME_3D_STAGE.startDistance);
        // By the left wall, in its shadow: the fill alone, under the threshold. Where the window's sun reaches: over it.
        expect(luminance(shade)).toBeCloseTo(0.848, 2);
        expect(luminance(shade)).toBeLessThan(threshold);
        expect(luminance(lit)).toBeCloseTo(1.091, 2);
        expect(luminance(lit)).toBeGreaterThan(threshold);
        // A lamp half a unit off takes it further.
        const lamp = onCard([...roomLights(), lampAt(0.5)], HOME_3D_STAGE.pitch, HOME_3D_STAGE.startDistance);
        expect(luminance(lamp.lit)).toBeGreaterThan(1.25);
        // A red channel over 1 on a sprite's yellow: what the curve's shoulder then paled.
        expect(lit.r * 0.94).toBeGreaterThan(1);
    });

    it('holds a white texel in the room under the threshold at every spot, with room for the window\'s shaft over it', () => {
        const threshold = HOME_3D.post.bloom.threshold;
        const { window } = HOME_3D.diorama;
        // The shaft, added over a sprite standing in it: through both of its sides at half their strength (alpha squared).
        const shaft = 2 * 0.5 * 0.5 * window.shaftStrength * luminance(new THREE.Color(window.shaftColour));
        expect(shaft).toBeGreaterThan(0.05);
        for (const lamps of [[], [lampAt(1.5)], [lampAt(1)], [lampAt(0.5)], [lampAt(0.5), lampAt(0.3), lampAt(0.2)]]) {
            const { lit, shade } = onCard([...roomLights(), ...lamps], HOME_3D_STAGE.pitch, HOME_3D_STAGE.startDistance);
            for (const light of [lit, shade]) {
                expect(shown(light)).toBeLessThanOrEqual(CAP.cap + 1e-12);
                expect(shown(light) + shaft).toBeLessThan(threshold);
            }
        }
        // A modest response: the window's sun is a few percent over the shade, a lamp a little more.
        const { lit, shade } = onCard(roomLights(), HOME_3D_STAGE.pitch, HOME_3D_STAGE.startDistance);
        expect(shown(shade)).toBeCloseTo(0.724, 2);
        expect(shown(lit)).toBeCloseTo(0.771, 2);
        expect(shown(lit) / shown(shade)).toBeGreaterThan(1.03);
        expect(shown(lit) / shown(shade)).toBeLessThan(1.15);
    });

    it('leaves the camp\'s sprites as they were: every row\'s light is under the knee, and under its bloom threshold', () => {
        expect(CAP.cap).toBeLessThan(CAMP_3D.post.bloom.threshold);
        const seen: Record<string, number> = {};
        for (const [name, row] of Object.entries(CAMP_3D.look.times)) {
            const hemi = new THREE.HemisphereLight(row.hemiSky, row.hemiGround, row.hemiIntensity);
            const sun = new THREE.DirectionalLight(row.sun, row.sunIntensity);
            const elevation = THREE.MathUtils.degToRad(row.elevationDeg);
            const azimuth = THREE.MathUtils.degToRad(row.azimuthDeg + CAMP_3D.look.sunAzimuthOffsetDeg);
            sun.position.set(Math.cos(elevation) * Math.cos(azimuth), Math.sin(elevation), Math.cos(elevation) * Math.sin(azimuth)).multiplyScalar(10);
            sun.castShadow = true;
            sun.updateMatrixWorld(true);
            sun.target.updateMatrixWorld(true);
            const { lit } = onCard([hemi, sun], CAMP_3D.camera.pitch, CAMP_3D.camera.startDistance);
            seen[name] = luminance(lit);
            expect(luminance(lit), name).toBeLessThan(CAP.knee);
            expect(shown(lit), name).toBeCloseTo(luminance(lit), 9);
        }
        expect(seen['day']).toBeCloseTo(0.475, 2);
        expect(seen['golden']).toBeCloseTo(0.331, 2);
        expect(seen['night']).toBeCloseTo(0.21, 2);
    });
});
