import * as THREE from 'three';
import { describe, expect, it } from 'vitest';

import { HOME_3D } from '../../../../shared/config/home-3d.config';
import { acesFilmic, luminance } from '../../../../shared/lib/three/card-lighting';
import { ObjectOutline } from '../../../../shared/lib/three/object-outline-rings';
import type { StageLightRow } from '../../../../shared/lib/three/stage-look';
import { Home3dCursor } from './home-3d-cursor';
import { Home3dDigOutline } from './home-3d-effects';
import { home3dLightRig } from './home-3d-scene';

/**
 * The room and the yard on the shared rig (parent #4819, doc 79 §4 ranks 1
 * and 4): ACES at an exposure of the row's own, a sky over ground fill in
 * place of the flat ambient, and the editor's marks out of the curve.
 *
 * The rows were a flat `AmbientLight` and the key, with no tone curve, until
 * 2026-11-25. Those values are written out here, as `BEFORE`, because they
 * are what the new rows are held to. Both keys came from `keyPosition`'s way
 * then; the room's comes from its window now (`indoor.keyFrom`, lower), and
 * is held to the same light on the floor.
 */
const OLD_KEY_FROM = { x: -3, y: 6, z: 5 } as const;
const BEFORE = {
    indoor: { ambient: 0xfff1d2, ambientIntensity: 2.4, key: 0xffe4b0, keyIntensity: 2.2, keyFrom: OLD_KEY_FROM },
    outdoor: { ambient: 0xffffff, ambientIntensity: 2.6, key: 0xffffff, keyIntensity: 2, keyFrom: OLD_KEY_FROM },
} as const;

const ROWS = (['indoor', 'outdoor'] as const).map(name => [name, HOME_3D.lighting[name] as StageLightRow] as const);

/** Toward the key, unit length. */
function keyDir(row: StageLightRow): THREE.Vector3 {
    return new THREE.Vector3(row.keyFrom.x, row.keyFrom.y, row.keyFrom.z).normalize();
}

/** What the canvas holds for a linear colour: sRGB-encoded luminance. */
function shownOf(linear: THREE.Color): number {
    const l = luminance(linear);
    return THREE.ColorManagement.fromWorkingColorSpace(new THREE.Color(l, l, l), THREE.SRGBColorSpace).r;
}

describe('the room\'s light rows (doc 79 §6, the rig)', () => {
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
        expect(renderer.toneMapping).toBe(THREE.ACESFilmicToneMapping);
        expect(renderer.toneMappingExposure).toBe(HOME_3D.lighting.indoor.exposure);
        const lights = scene.children.filter(node => (node as THREE.Light).isLight);
        expect(lights).toEqual([rig.fill, rig.key]);
        expect(scene.fog).toBeNull();
        rig.setBlend({ indoor: 0, outdoor: 1 });
        expect(rig.exposure).toBe(HOME_3D.lighting.outdoor.exposure);
        expect(rig.key.intensity).toBe(HOME_3D.lighting.outdoor.keyIntensity);
        rig.dispose();
    });
});

describe('the editor\'s marks stay out of the tone curve', () => {
    it('draws the cursor\'s outline and fill, and the dig target, untone-mapped', () => {
        const cursor = new Home3dCursor({ id: 'main', w: 6, h: 5 }, { load: () => Promise.resolve(new THREE.Texture()) });
        const marks = new Set<THREE.MeshBasicMaterial>();
        cursor.group.traverse(node => {
            const mesh = node as THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial>;
            if (mesh.isMesh && /cursor|drop/.test(mesh.name)) marks.add(mesh.material);
        });
        // The outline's white and black, and the fill's verdict material.
        expect(marks.size).toBeGreaterThanOrEqual(3);
        for (const material of marks) expect(material.toneMapped).toBe(false);
        const dig = new Home3dDigOutline();
        expect(dig.mesh.material.toneMapped).toBe(false);
        cursor.dispose();
        dig.dispose();
    });

    it('rings the highlight with shaders that never include three\'s tone mapping', () => {
        const outline = new ObjectOutline({ colour: '#ffd76a', widthPx: 3, name: 'test-outline' });
        const box = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshLambertMaterial());
        const card = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.MeshLambertMaterial());
        outline.set([box, card]);
        const meshes = outline.meshes();
        expect(meshes.length).toBeGreaterThan(0);
        for (const mesh of meshes) {
            const material = mesh.material as THREE.ShaderMaterial;
            expect(material.fragmentShader).not.toContain('tonemapping_fragment');
        }
        outline.dispose();
    });
});
