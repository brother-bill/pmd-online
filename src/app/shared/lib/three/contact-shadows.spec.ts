import * as THREE from 'three';
import { describe, expect, it, vi } from 'vitest';

import { HOME_3D } from '../../config/home-3d.config';
import {
    contactBlobOver,
    contactFootprintFlat,
    contactFootprintOf,
    contactShadowAtFoot,
    contactShadowFalloff,
    contactShadowRadius,
    contactShadowTexture,
    ContactShadows,
} from './contact-shadows';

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

describe('a standing piece\'s blob over its drawn footprint (#4819, doc 79 §4 rank 3)', () => {
    const { reach, core, exponent } = HOME_3D.contactShadow.footprint;

    it('reaches past the footprint on every side, same centre and turn', () => {
        const blob = contactBlobOver({ x: 1, y: 0.2, z: -3, w: 0.5, d: 1, yaw: 0.4 });
        expect(blob).toEqual({ x: 1, y: 0.2, z: -3, w: 0.5 * reach, d: 1 * reach, yaw: 0.4 });
        expect(reach).toBeGreaterThan(1);
    });

    it('keeps the darker core where the piece meets the floor: most of its peak on the foot line, nothing at the rim', () => {
        // The foot line is the footprint's edge, at 1 / reach of the blob's half-size.
        expect(contactShadowAtFoot()).toBeCloseTo(contactShadowFalloff(1 / reach, core), 12);
        expect(contactShadowAtFoot()).toBeGreaterThan(0.75);
        // Hidden under the piece, whole.
        expect(core).toBeLessThan(1 / reach);
        expect(contactShadowFalloff(core, core)).toBe(1);
        expect(contactShadowFalloff(1, core)).toBe(0);
    });

    it('follows a square base on the sides and rounds its corners off, where a round blob would leave the sides light', () => {
        const foot = 1 / reach;
        // The footprint's corner is past the round blob's rim, inside the footprint blob's falloff, and lighter than its sides.
        expect(contactShadowRadius(foot, foot, 'round')).toBeGreaterThan(1);
        const corner = contactShadowRadius(foot, foot, 'footprint');
        expect(corner).toBeLessThan(1);
        expect(corner).toBeCloseTo(2 ** (1 / exponent) * foot, 12);
        expect(contactShadowFalloff(corner, core)).toBeLessThan(contactShadowAtFoot());
        // On an axis the two shapes agree.
        expect(contactShadowRadius(0.5, 0, 'footprint')).toBeCloseTo(0.5, 12);
        expect(contactShadowRadius(0, -0.5, 'round')).toBeCloseTo(0.5, 12);
    });

    it('bakes the footprint falloff into its own alpha map: whole through the middle, darker along a side than across a corner', () => {
        const texture = contactShadowTexture(32, 'footprint');
        const data = texture.image.data as Uint8Array;
        const green = (x: number, y: number) => data[(y * 32 + x) * 4 + 1];
        expect(green(16, 16)).toBe(255);
        // At the foot line: the side's middle against the corner the same distance out on each axis.
        const at = Math.round(16 + 16 / reach - 0.5);
        expect(green(at, 16)).toBeGreaterThan(green(at, at));
        expect(green(0, 0)).toBe(0);
        texture.dispose();
    });

    it('measures a model by what of it is drawn, its lowest point the footprint\'s height', () => {
        const model = new THREE.Group();
        const body = new THREE.Mesh(new THREE.BoxGeometry(0.6, 1, 0.4), new THREE.MeshBasicMaterial());
        body.position.set(2, 0.7, -1);
        // A hidden part (a placeholder behind its model) is left out, as the renderer leaves it out.
        const hidden = new THREE.Mesh(new THREE.BoxGeometry(5, 5, 5), new THREE.MeshBasicMaterial());
        hidden.visible = false;
        model.add(body, hidden);
        const footprint = contactFootprintOf(model)!;
        expect(footprint.x).toBeCloseTo(2, 6);
        expect(footprint.z).toBeCloseTo(-1, 6);
        expect(footprint.w).toBeCloseTo(0.6, 6);
        expect(footprint.d).toBeCloseTo(0.4, 6);
        expect(footprint.y).toBeCloseTo(0.2, 6);
        body.visible = false;
        expect(contactFootprintOf(model)).toBeNull();
    });

    it('gives a flat thing standing upright a depth of its own: centred on its line, or reaching back from it for a facade', () => {
        const share = HOME_3D.contactShadow.flatDepthShare;
        expect(contactFootprintFlat(1, 0, 2, 0.5)).toEqual({ x: 1, y: 0, z: 2, w: 0.5, d: 0.5 * share });
        expect(contactFootprintFlat(1, 0, 2, 3, true)).toEqual({ x: 1, y: 0, z: 2 - (3 * share) / 2, w: 3, d: 3 * share });
        // A card measured by its bounds takes the same depth.
        const card = new THREE.Mesh(new THREE.PlaneGeometry(0.8, 1), new THREE.MeshBasicMaterial());
        const footprint = contactFootprintOf(card)!;
        expect(footprint.w).toBeCloseTo(0.8, 6);
        expect(footprint.d).toBeCloseTo(0.8 * share, 6);
    });

    it('takes the footprint falloff in its owner, one mesh, when asked', () => {
        const shadows = new ContactShadows('spec-footprints', 0.4, 2, 'footprint');
        expect(shadows.shape).toBe('footprint');
        const data = ((shadows.mesh.material as THREE.MeshBasicMaterial).alphaMap as THREE.DataTexture).image.data as Uint8Array;
        const size = HOME_3D.contactShadow.textureSize;
        const baked = contactShadowTexture(size, 'footprint');
        expect(Array.from(data)).toEqual(Array.from(baked.image.data as Uint8Array));
        baked.dispose();
        shadows.dispose();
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
