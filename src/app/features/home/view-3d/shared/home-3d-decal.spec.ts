import * as THREE from 'three';
import { describe, expect, it } from 'vitest';

import { HOME_3D } from '../../../../shared/config/home-3d.config';
import { getFurnitureDef } from '../../../../shared/config/furniture-registry';
import { GRAPHICS_PRESET_ORDER, graphicsPreset } from '../../../../shared/lib/graphics/graphics-settings';
import type { PlacedItem, RoomLayout } from '../../../../shared/lib/home-layout/placement';
import { disposeObject } from '../../../../shared/lib/three/dispose-object';
import { isCrispDecal } from '../../../../shared/lib/three/crisp-surface';
import { home3dFurnitureArt } from './home-3d-art';
import {
    home3dDecalGeometry,
    Home3dDecalSampling,
    home3dQualityOf,
    home3dSurfaceAnisotropy,
    type Home3dDecalRelief,
} from './home-3d-decal';
import { home3dPieces, type Home3dFloorDecal, type Home3dPiece } from './home-3d-layout';
import { home3dPieceMesh, type Home3dTextureSource } from './home-3d-piece-mesh';
import { useFurnitureShapes } from '../../../../../testing/furniture-shapes';

useFurnitureShapes();

/**
 * A floor or rug picture drawn as a piece of the ground it lies on (#4720
 * fault 1, owner 2026-11-23: "the flat rugs and other pieces didn't seem to
 * match the lighting/color of the surroundings"). The camp's
 * half (the heightfield, the sun's shadow, every preset) is
 * `camp-3d-decal.spec.ts`.
 */

const settle = () => new Promise(resolve => setTimeout(resolve, 0));

function item(furnitureId: string, x: number, y: number): PlacedItem {
    return { instanceId: `${furnitureId}-${x}-${y}`, furnitureId, x, y, rot: 0, layer: getFurnitureDef(furnitureId)!.layer };
}

const RUG = item('rug_round', 3, 4);
const ROOM: RoomLayout = { id: 'main', w: 12, h: 8, placed: [RUG] };

/** One Nearest picture per art, as `PmdAssetTextures` hands them out, cut out round its middle. */
function textures(): Home3dTextureSource & { made: THREE.Texture[] } {
    const cache = new Map<string, Promise<THREE.Texture>>();
    const made: THREE.Texture[] = [];
    return {
        made,
        load: art => {
            const key = JSON.stringify(art);
            let pending = cache.get(key);
            if (!pending) {
                const { w, h } = art.region ? art.region : { w: 32, h: 32 };
                const data = new Uint8Array(w * h * 4).fill(180);
                for (let k = 3; k < data.length; k += 16) data[k] = 0;
                const texture = new THREE.DataTexture(data, w, h);
                texture.magFilter = THREE.NearestFilter;
                texture.minFilter = THREE.NearestFilter;
                texture.generateMipmaps = false;
                made.push(texture);
                pending = Promise.resolve(texture);
                cache.set(key, pending);
            }
            return pending;
        },
    };
}

describe('the shared builder', () => {
    const rugPiece = () => home3dPieces({ ...ROOM, placed: [RUG] })[0] as Home3dPiece & Home3dFloorDecal;

    it('lays a rug flat, lit by the scene, taking its ground\'s shadows and casting none, its own sampled copy freed with it', async () => {
        const sampling = new Home3dDecalSampling();
        const piece = rugPiece();
        const art = home3dFurnitureArt(piece.sheet, piece.animated, () => undefined);
        const rug = home3dPieceMesh(piece, art, textures(), () => true, { sampling });
        await settle();
        const material = rug.material as THREE.MeshLambertMaterial;
        expect(material).toBeInstanceOf(THREE.MeshLambertMaterial);
        expect([rug.receiveShadow, rug.castShadow]).toEqual([true, false]);
        expect(isCrispDecal(material)).toBe(true);
        expect(material.map!.minFilter).toBe(THREE.LinearMipmapLinearFilter);
        expect(material.map!.premultiplyAlpha).toBe(true);
        expect(rug.geometry.getAttribute('position').count).toBe(4);
        expect(sampling.size).toBe(1);
        disposeObject(rug);
        expect(sampling.size).toBe(0);
    });

    it('patches three\'s map read in place: the crisp snap, the true derivatives, the alpha divided back out before the cut', () => {
        const piece = rugPiece();
        const material = home3dPieceMesh(piece, null, textures(), () => true).material as THREE.MeshLambertMaterial;
        const shader = {
            vertexShader: THREE.ShaderLib.lambert.vertexShader,
            fragmentShader: THREE.ShaderLib.lambert.fragmentShader,
            uniforms: {},
        } as unknown as THREE.WebGLProgramParametersWithUniforms;
        material.onBeforeCompile(shader, {} as THREE.WebGLRenderer);
        expect(shader.fragmentShader).not.toContain('#include <map_fragment>');
        expect(shader.fragmentShader).toContain('textureGrad(map');
        expect(shader.fragmentShader).toContain('sampledDiffuseColor.rgb /= max(sampledDiffuseColor.a');
        // The cut is three's own, after the map: the picture's outline is unchanged.
        expect(shader.fragmentShader.indexOf('sampledDiffuseColor.rgb /=')).toBeLessThan(shader.fragmentShader.indexOf('#include <alphatest_fragment>'));
        // The lighting chunks are three's Lambert, untouched: the same light model as the floor.
        for (const chunk of ['#include <lights_fragment_begin>', '#include <aomap_fragment>', '#include <shadowmap_pars_fragment>']) {
            expect(shader.fragmentShader).toContain(chunk);
        }
    });

    it('lays a flat plane where its ground has no relief, and the ground\'s own lines, heights and normals where it has one', () => {
        const piece = { ...rugPiece(), x: 1, y: 0.01, z: 2, w: 2, h: 1.5, flipX: false };
        const flat = home3dDecalGeometry(piece);
        expect(flat.getAttribute('position').count).toBe(4);
        const up = new THREE.Vector3().fromBufferAttribute(flat.getAttribute('normal') as THREE.BufferAttribute, 0);
        expect(up.distanceTo(new THREE.Vector3(0, 1, 0))).toBeLessThan(1e-9);
        // A ground creased along x = 1.5 and z = 2.25, rising east.
        const relief: Home3dDecalRelief = {
            linesX: (lo, hi) => [1.5].filter(x => x > lo && x < hi),
            linesZ: (lo, hi) => [2.25].filter(z => z > lo && z < hi),
            heightAt: x => Math.max(0, x - 1.5) * 0.5,
            normalAt: (x, _z, out) => (x > 1.5 ? out.set(-0.5, 1, 0).normalize() : out.set(0, 1, 0)),
        };
        const draped = home3dDecalGeometry(piece, { relief });
        const position = draped.getAttribute('position');
        const normal = draped.getAttribute('normal');
        expect(position.count).toBe(3 * 3);
        for (let k = 0; k < position.count; k++) {
            const x = piece.x + position.getX(k);
            const z = piece.z + position.getZ(k);
            // At its lift over the ground everywhere, relative to its centre (on the flat side here: 0).
            expect(position.getY(k)).toBeCloseTo(relief.heightAt(x, z) - relief.heightAt(piece.x, piece.z), 9);
            const expected = relief.normalAt(x, z, new THREE.Vector3());
            expect(normal.getX(k)).toBeCloseTo(expected.x, 6);
            expect(normal.getY(k)).toBeCloseTo(expected.y, 6);
        }
        // The picture's uv as the flat plane's: u from the left, v = 1 at the back.
        const uv = draped.getAttribute('uv');
        const xs = new Set<number>();
        for (let k = 0; k < uv.count; k++) xs.add(Math.round(uv.getX(k) * 1000) / 1000);
        expect([...xs].sort()).toEqual([0, 0.75, 1]);
        // Mirrored, the creases land where the ground's are, and the normals are mirrored back to the ground's.
        const mirrored = home3dDecalGeometry({ ...piece, flipX: true }, { relief });
        const m = mirrored.getAttribute('position');
        const mn = mirrored.getAttribute('normal');
        for (let k = 0; k < m.count; k++) {
            const x = piece.x - m.getX(k);
            expect(m.getY(k)).toBeCloseTo(relief.heightAt(x, 0), 9);
            expect(-mn.getX(k)).toBeCloseTo(relief.normalAt(x, 0, new THREE.Vector3()).x, 6);
        }
    });
});

describe('the rug\'s sampling at each preset', () => {
    it('is its tier\'s anisotropy at every preset, the software row included', () => {
        for (const preset of [...GRAPHICS_PRESET_ORDER, 'software'] as const) {
            const settings = graphicsPreset(preset);
            const quality = home3dQualityOf(settings);
            expect(home3dSurfaceAnisotropy(quality, 16), preset).toBe(HOME_3D.surfaces.anisotropy[quality]);
            // Never past the GPU's cap, and never below 1.
            expect(home3dSurfaceAnisotropy(quality, 1), preset).toBe(1);
            expect(home3dSurfaceAnisotropy(quality, Number.NaN), preset).toBe(1);
        }
    });
});
