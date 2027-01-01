import * as THREE from 'three';
import { describe, expect, it } from 'vitest';

import { HOME_3D } from '../../../../shared/config/home-3d.config';
import { acesFilmic, luminance } from '../../../../shared/lib/three/card-lighting';
import type { StageLightRow } from '../../../../shared/lib/three/stage-look';
import { home3dLightRig } from './home-3d-scene';

/**
 * The rooms' row on the shared rig (parent #4819, doc 79 §4 ranks 1 and 4):
 * ACES at an exposure of the row's own, and a sky over ground fill in place
 * of the flat ambient.
 *
 * The row was a flat `AmbientLight` and the key, with no tone curve, until
 * 2026-11-25. Those values are written out here, as `BEFORE`, because they
 * are what the new row is held to. The key comes in lower than it did
 * (`indoor.keyFrom`), and is held to the same light on the floor.
 */
const OLD_KEY_FROM = { x: -3, y: 6, z: 5 } as const;
const BEFORE = {
    indoor: { ambient: 0xfff1d2, ambientIntensity: 2.4, key: 0xffe4b0, keyIntensity: 2.2, keyFrom: OLD_KEY_FROM },
} as const;

const ROWS = (['indoor'] as const).map(name => [name, HOME_3D.lighting[name] as StageLightRow] as const);

/** Toward the key, unit length. */
function keyDir(row: StageLightRow): THREE.Vector3 {
    return new THREE.Vector3(row.keyFrom.x, row.keyFrom.y, row.keyFrom.z).normalize();
}

/** What the canvas holds for a linear colour: sRGB-encoded luminance. */
function shownOf(linear: THREE.Color): number {
    const l = luminance(linear);
    return THREE.ColorManagement.fromWorkingColorSpace(new THREE.Color(l, l, l), THREE.SRGBColorSpace).r;
}

describe('the room\'s light row (doc 79 §6, the rig)', () => {
    it('keeps the old flat ambient\'s mean in the hemisphere fill: half the sky plus half the ground', () => {
        for (const [name, row] of ROWS) {
            const before = new THREE.Color(BEFORE[name].ambient).multiplyScalar(BEFORE[name].ambientIntensity);
            const mean = new THREE.Color(row.fillSky).add(new THREE.Color(row.fillGround)).multiplyScalar(row.fillIntensity / 2);
            for (const c of ['r', 'g', 'b'] as const) expect(mean[c] / before[c], `${name} ${c}`).toBeGreaterThan(0.99);
            for (const c of ['r', 'g', 'b'] as const) expect(mean[c] / before[c], `${name} ${c}`).toBeLessThan(1.01);
            // Sky over ground: a model shades from its top to its underside.
            expect(luminance(new THREE.Color(row.fillGround))).toBeLessThan(luminance(new THREE.Color(row.fillSky)));
        }
    });

    it('lands a mid floor where it stood with no curve, at the row\'s exposure', () => {
        // The house's floor ring at noon in doc 79 §3 (L 142 of 255) is albedo ~0.214 linear under the old light.
        const albedo = 0.214;
        for (const [name, row] of ROWS) {
            const up = keyDir(row).y;
            const old = BEFORE[name];
            const oldUp = new THREE.Vector3(old.keyFrom.x, old.keyFrom.y, old.keyFrom.z).normalize().y;
            const oldLinear = new THREE.Color(old.ambient).multiplyScalar(old.ambientIntensity)
                .add(new THREE.Color(old.key).multiplyScalar(old.keyIntensity * oldUp))
                .multiplyScalar(albedo / Math.PI);
            // A floor faces straight up: the whole sky, none of the ground.
            const newLinear = new THREE.Color(row.fillSky).multiplyScalar(row.fillIntensity)
                .add(new THREE.Color(row.key).multiplyScalar(row.keyIntensity * up))
                .multiplyScalar(albedo / Math.PI);
            const was = shownOf(oldLinear);
            const now = shownOf(acesFilmic(newLinear, row.exposure));
            expect(Math.abs(now / was - 1), name).toBeLessThan(0.015);
        }
    });

    it('builds one hemisphere fill and one key on the scene, tone-mapped by ACES at the indoor row\'s exposure', () => {
        const scene = new THREE.Scene();
        const rig = home3dLightRig(scene);
        const renderer = { toneMapping: THREE.NoToneMapping as THREE.ToneMapping, toneMappingExposure: 1 };
        rig.applyTo(renderer);
        expect(renderer.toneMapping).toBe(THREE.CustomToneMapping);
        expect(renderer.toneMappingExposure).toBe(HOME_3D.lighting.indoor.exposure);
        const lights = scene.children.filter(node => (node as THREE.Light).isLight);
        expect(lights).toEqual([rig.fill, rig.key]);
        expect(scene.fog).toBeNull();
        rig.dispose();
    });
});

