import * as THREE from 'three';
import { afterEach, describe, expect, it } from 'vitest';

import { PmdActorSunShadows } from './pmd-actor-sun-shadows';
import { PmdBillboard } from './pmd-billboard';
import type { PmdAnimationSheet, PmdSpriteSheet } from './pmd-sprite-sheets';

/** One 32x40 frame a row, the feet 8 texels up. */
function sheet(): PmdSpriteSheet {
    const frames = new Map(Array.from({ length: 8 }, (_, row) => [`${row}_0`, { x: 0, y: row * 40, w: 32, h: 40 }] as const));
    const idle: PmdAnimationSheet = {
        name: 'Idle', texture: new THREE.Texture(), imageSize: { w: 32, h: 320 }, frameSize: { w: 32, h: 40 },
        durations: [30], frames, offsets: [], feetTexels: 8,
    };
    return { dexId: '0025', variantId: '0000', animations: new Map([['Idle', idle]]) };
}

/** An actor as the shadows read it, with the spot its feet are on. */
interface Stood { billboard: PmdBillboard; at: THREE.Vector3 }

const VIEWPORT = new THREE.Vector2(1920, 1080);
const TEXEL = 0.05;

function lens(x = 0, z = 10): THREE.PerspectiveCamera {
    const camera = new THREE.PerspectiveCamera(40, VIEWPORT.x / VIEWPORT.y, 0.1, 100);
    camera.position.set(x, 3, z);
    camera.lookAt(0, 0, 0);
    camera.updateMatrixWorld();
    return camera;
}

function sun(x: number, y: number, z: number, castShadow = true): THREE.DirectionalLight {
    const light = new THREE.DirectionalLight();
    light.position.set(x, y, z);
    light.castShadow = castShadow;
    return light;
}

/** The world size a sprite `texels` long is drawn at. */
function drawn(texels: number): number {
    return texels * TEXEL;
}

describe('PmdActorSunShadows', () => {
    const owned: { dispose(): void }[] = [];
    afterEach(() => owned.splice(0).forEach(each => each.dispose()));

    function stand(camera: THREE.PerspectiveCamera, at: THREE.Vector3): Stood {
        const billboard = new PmdBillboard(sheet(), { facing: { x: 0, z: 1 } });
        owned.push(billboard);
        billboard.setAnchor(at);
        billboard.update(0, { camera, viewportPx: VIEWPORT, tint: new THREE.Color(1, 1, 1), worldPerTexel: TEXEL });
        return { billboard, at };
    }

    function shadows(): PmdActorSunShadows {
        const made = new PmdActorSunShadows('spec');
        owned.push(made);
        return made;
    }

    const cards = (of: PmdActorSunShadows) => of.meshes() as readonly THREE.Mesh<THREE.PlaneGeometry, THREE.MeshBasicMaterial>[];
    const sunStep = (billboard: PmdBillboard) => (billboard.mesh.material as THREE.ShaderMaterial).uniforms['uSunStep'].value as THREE.Vector3;

    it('stands a card of the frame at the feet, the drawn size, turned to the light', () => {
        const camera = lens();
        const actor = stand(camera, new THREE.Vector3(1, 0.5, 2));
        const own = shadows();
        own.lay([actor], sun(3, 9, 4), camera);
        const [card] = cards(own);
        expect(cards(own)).toHaveLength(1);
        const height = drawn(40);
        expect(card.scale.x).toBeCloseTo(drawn(32), 10);
        expect(card.scale.y).toBeCloseTo(height, 10);
        // Its feet, 8 texels up the frame, on the ground the actor stands on.
        expect(card.position.x).toBe(1);
        expect(card.position.z).toBe(2);
        expect(card.position.y - height / 2 + drawn(8)).toBeCloseTo(0.5, 10);
        // Upright, its face to the light's side.
        const face = new THREE.Vector3(0, 0, 1).applyEuler(card.rotation);
        expect(face.x).toBeCloseTo(0.6, 10);
        expect(face.y).toBeCloseTo(0, 10);
        expect(face.z).toBeCloseTo(0.8, 10);
        expect(card.material.map).toBe((actor.billboard.mesh.material as THREE.ShaderMaterial).uniforms['uMap'].value);
    });

    it('is seen by the shadow map alone', () => {
        const camera = lens();
        const own = shadows();
        own.lay([stand(camera, new THREE.Vector3())], sun(0, 5, 5), camera);
        const [card] = cards(own);
        expect(card.castShadow).toBe(true);
        expect(card.material.colorWrite).toBe(false);
        expect(card.material.depthWrite).toBe(false);
        expect(card.material.alphaTest).toBeGreaterThan(0);
    });

    it('mirrors the picture when the light stands on the far side, so the shadow has the sprite\'s own left and right', () => {
        const camera = lens();
        const actor = stand(camera, new THREE.Vector3());
        const own = shadows();
        const across = () => {
            const uv = cards(own)[0].geometry.getAttribute('uv');
            return uv.getX(1) - uv.getX(0);
        };
        own.lay([actor], sun(0, 5, 5), camera);
        const front = across();
        expect(front).not.toBe(0);
        own.lay([actor], sun(0, 5, -5), camera);
        expect(across()).toBeCloseTo(-front, 10);
    });

    it('steps where a sprite reads its shadow half its width towards the light, level, clear of its own card', () => {
        const camera = lens();
        const actor = stand(camera, new THREE.Vector3());
        const own = shadows();
        own.lay([actor], sun(3, 9, 4), camera);
        const half = drawn(32) / 2;
        const step = sunStep(actor.billboard);
        expect(step.x).toBeCloseTo(0.6 * half, 10);
        expect(step.y).toBe(0);
        expect(step.z).toBeCloseTo(0.8 * half, 10);
    });

    it.each([
        ['no light', null],
        ['a light that casts nothing', sun(0, 5, 5, false)],
    ])('lays none under %s, and takes the step back', (_name, light) => {
        const camera = lens();
        const actor = stand(camera, new THREE.Vector3());
        const own = shadows();
        own.lay([actor], sun(0, 5, 5), camera);
        own.lay([actor], light, camera);
        expect(cards(own).every(card => !card.visible)).toBe(true);
        expect(sunStep(actor.billboard).length()).toBe(0);
    });

    it('lays one for each sprite shown, and keeps the cards for the next frame', () => {
        const camera = lens();
        const a = stand(camera, new THREE.Vector3(-1, 0, 0));
        const b = stand(camera, new THREE.Vector3(1, 0, 0));
        const own = shadows();
        const light = sun(0, 5, 5);
        own.lay([a, b], light, camera);
        const made = [...cards(own)];
        expect(made).toHaveLength(2);
        a.billboard.mesh.visible = false;
        own.lay([a, b], light, camera);
        expect(cards(own).filter(card => card.visible).map(card => card.position.x)).toEqual([1]);
        a.billboard.mesh.visible = true;
        own.lay([a, b], light, camera);
        expect(cards(own)).toEqual(made);
        expect(cards(own).every(card => card.visible)).toBe(true);
    });

    it('leaves the scene and frees its cards when disposed', () => {
        const camera = lens();
        const scene = new THREE.Scene();
        const own = shadows();
        scene.add(own.group);
        own.lay([stand(camera, new THREE.Vector3())], sun(0, 5, 5), camera);
        const [card] = cards(own);
        let freed = 0;
        card.geometry.addEventListener('dispose', () => freed++);
        card.material.addEventListener('dispose', () => freed++);
        own.dispose();
        expect(freed).toBe(2);
        expect(own.group.parent).toBeNull();
        expect(own.meshes()).toEqual([]);
    });
});
