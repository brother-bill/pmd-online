import * as THREE from 'three';
import { describe, expect, it, vi } from 'vitest';

import { HOME_3D } from '../../config/home-3d.config';
import { contactShadowFalloff, contactShadowTexture, ContactShadows } from './contact-shadows';

describe('contactShadowFalloff — a soft blob, never a cut-out disc', () => {
    it('is whole over the core, eases to nothing at the rim, and nothing past it', () => {
        const { core } = HOME_3D.contactShadow;
        expect(contactShadowFalloff(0)).toBe(1);
        expect(contactShadowFalloff(core)).toBe(1);
        expect(contactShadowFalloff(1)).toBe(0);
        expect(contactShadowFalloff(1.5)).toBe(0);
        let last = 1;
        for (let r = core; r <= 1; r += 0.05) {
            const value = contactShadowFalloff(r);
            expect(value).toBeLessThanOrEqual(last + 1e-12);
            last = value;
        }
        // Half way down the ease, half the darkness: a smoothstep.
        expect(contactShadowFalloff((1 + core) / 2)).toBeCloseTo(0.5, 12);
        expect(contactShadowFalloff(Number.NaN)).toBe(0);
    });

    it('bakes into a square alpha map, dark in the middle and clear at the corners, linearly filtered', () => {
        const texture = contactShadowTexture(16);
        const data = texture.image.data as Uint8Array;
        const green = (x: number, y: number) => data[(y * 16 + x) * 4 + 1];
        expect(green(8, 8)).toBe(255);
        expect(green(0, 0)).toBe(0);
        expect(green(15, 15)).toBe(0);
        expect(green(8, 0)).toBeLessThan(green(8, 4));
        expect([texture.magFilter, texture.minFilter, texture.generateMipmaps]).toEqual([THREE.LinearFilter, THREE.LinearFilter, false]);
        texture.dispose();
    });
});

describe('ContactShadows — every blob one instance of one mesh', () => {
    it('lays a list as instances, each centred, sized and turned, unlit, see-through and casting nothing', () => {
        const shadows = new ContactShadows('spec-shadows', 0.3, 2);
        shadows.set([
            { x: 1, y: 0.5, z: -2, w: 0.8, d: 0.4 },
            { x: -1, y: 0, z: 3, w: 1.2, d: 0.6, yaw: 0.5 },
        ]);
        expect(shadows.count).toBe(2);
        expect(shadows.group.children).toEqual([shadows.mesh]);
        const first = shadows.blobAt(0)!;
        expect([first.x, first.y, first.z, first.w, first.d, first.yaw]).toEqual([1, 0.5, -2, expect.closeTo(0.8, 6), expect.closeTo(0.4, 6), 0]);
        expect(shadows.blobAt(1)!.yaw).toBeCloseTo(0.5, 6);
        expect(shadows.blobAt(2)).toBeNull();
        const material = shadows.mesh.material as THREE.MeshBasicMaterial;
        expect(material.alphaMap).toBeInstanceOf(THREE.DataTexture);
        expect([material.transparent, material.depthWrite, material.opacity]).toEqual([true, false, 0.3]);
        expect([shadows.mesh.castShadow, shadows.mesh.receiveShadow]).toEqual([false, false]);
        shadows.setOpacity(0.1);
        expect(shadows.opacity).toBe(0.1);
        shadows.dispose();
    });

    it('grows past its room in place, keeping what it laid, and still one mesh in its group', () => {
        const shadows = new ContactShadows('spec-shadows', 0.3, 1);
        const parent = new THREE.Group();
        parent.add(shadows.group);
        const before = shadows.mesh;
        const freed = vi.fn();
        before.addEventListener('dispose', freed);
        shadows.begin();
        for (let i = 0; i < 5; i++) shadows.push(i, 0, 0, 1, 1);
        shadows.end();
        expect(shadows.count).toBe(5);
        expect(shadows.mesh).not.toBe(before);
        expect(freed).toHaveBeenCalled();
        expect(shadows.group.children).toEqual([shadows.mesh]);
        expect(Array.from({ length: 5 }, (_, i) => shadows.blobAt(i)!.x)).toEqual([0, 1, 2, 3, 4]);
        // The geometry and material are shared through a growth.
        expect(shadows.mesh.geometry).toBe(before.geometry);
        shadows.dispose();
        expect(shadows.group.parent).toBeNull();
    });

    it('hides itself with nothing laid, and skips a blob with no size', () => {
        const shadows = new ContactShadows('spec-shadows', 0.3);
        shadows.set([]);
        expect(shadows.mesh.visible).toBe(false);
        shadows.set([{ x: 0, y: 0, z: 0, w: 0, d: 1 }, { x: 0, y: 0, z: 0, w: Number.NaN, d: 1 }]);
        expect(shadows.count).toBe(0);
        shadows.set([{ x: 0, y: 0, z: 0, w: 1, d: 1 }]);
        expect(shadows.mesh.visible).toBe(true);
        shadows.dispose();
    });
});
