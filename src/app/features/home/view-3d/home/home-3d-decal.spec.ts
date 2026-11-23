import * as THREE from 'three';
import { describe, expect, it, vi } from 'vitest';

import { HOME_3D } from '../../../../shared/config/home-3d.config';
import { getFurnitureDef } from '../../../../shared/config/furniture-registry';
import { GRAPHICS_PRESET_ORDER, graphicsPreset } from '../../../../shared/lib/graphics/graphics-settings';
import { EXTERIOR_ID, type PlacedItem, type RoomLayout } from '../../../../shared/lib/home-layout/placement';
import { disposeObject } from '../../../../shared/lib/three/dispose-object';
import { isCrispDecal, isCrispSurface } from '../../../../shared/lib/three/crisp-surface';
import type { Home3dArt } from './home-3d-art';
import { home3dFurnitureArt } from './home-3d-art';
import {
    home3dDecalGeometry,
    Home3dDecalSampling,
    home3dQualityOf,
    home3dSurfaceAnisotropy,
    type Home3dDecalRelief,
} from './home-3d-decal';
import { home3dPieces, home3dShell, type Home3dFloorDecal, type Home3dPiece } from './home-3d-layout';
import { home3dPieceMesh, Home3dRoom, type Home3dTextureSource } from './home-3d-room';
import { home3dQualityOf as sceneQualityOf } from './home-3d-scene';

/**
 * A floor or rug picture drawn as a piece of the ground it lies on (#4720
 * fault 1, owner 2026-11-23: "the flat rugs and other pieces didn't seem to
 * match the lighting/color of the surroundings"), in the room. The camp's
 * half (the heightfield, the sun's shadow, every preset) is
 * `camp-3d-decal.spec.ts`.
 */

const settle = () => new Promise(resolve => setTimeout(resolve, 0));

function item(furnitureId: string, x: number, y: number): PlacedItem {
    return { instanceId: `${furnitureId}-${x}-${y}`, furnitureId, x, y, rot: 0, layer: getFurnitureDef(furnitureId)!.layer };
}

const RUG = item('rug_round', 3, 4);
const PAINTING = item('painting_large', 6, 0);
const ROOM: RoomLayout = { id: 'main', w: 12, h: 8, placed: [RUG, PAINTING] };
const FLOOR: Home3dArt = { kind: 'image', image: 'objects/Floor_Home_House.png', region: { x: 0, y: 0, w: 24, h: 24 } };
const WALL: Home3dArt = { kind: 'image', image: 'objects/Wall_Home_House.png', region: { x: 0, y: 0, w: 24, h: 48 } };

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
                const { w, h } = art.kind === 'image' && art.region ? art.region : { w: 32, h: 32 };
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

function room(layout: RoomLayout = ROOM, source = textures()): Home3dRoom {
    return new Home3dRoom(home3dShell(layout), home3dPieces(layout), {
        floor: { art: FLOOR, repeatY: 1 }, wall: { art: WALL, repeatY: 1 }, trim: 0x6b5a48,
        furniture: piece => home3dFurnitureArt(piece.sheet, piece.animated, () => undefined),
    }, source);
}

function meshOf(r: Home3dRoom, instanceId: string): THREE.Mesh<THREE.BufferGeometry, THREE.MeshLambertMaterial> {
    let found: THREE.Mesh | undefined;
    r.group.traverse(object => {
        if (object instanceof THREE.Mesh && object.userData['instanceId'] === instanceId) found ??= object;
    });
    if (!found) throw new Error(`no mesh for ${instanceId}`);
    return found as THREE.Mesh<THREE.BufferGeometry, THREE.MeshLambertMaterial>;
}

function floorMesh(r: Home3dRoom): THREE.Mesh<THREE.BufferGeometry, THREE.MeshLambertMaterial> {
    return r.group.getObjectByName('home-3d-floor') as THREE.Mesh<THREE.BufferGeometry, THREE.MeshLambertMaterial>;
}

/** Each vertex's world point and its `uv1`. */
function uv1Points(mesh: THREE.Mesh): { at: THREE.Vector3; uv: THREE.Vector2 }[] {
    mesh.updateWorldMatrix(true, false);
    const position = mesh.geometry.getAttribute('position');
    const uv1 = mesh.geometry.getAttribute('uv1');
    return Array.from({ length: position.count }, (_, k) => ({
        at: new THREE.Vector3().fromBufferAttribute(position, k).applyMatrix4(mesh.matrixWorld),
        uv: new THREE.Vector2().fromBufferAttribute(uv1 as THREE.BufferAttribute, k),
    }));
}

describe('a floor piece in the room (#4720 fault 1)', () => {
    it('takes the floor\'s shadows and casts none; the floor\'s light model; sampled as the floor is', async () => {
        const r = room();
        try {
            await settle();
            const rug = meshOf(r, RUG.instanceId);
            const floor = floorMesh(r);
            expect(rug.userData['instanceId']).toBe(RUG.instanceId);
            expect(rug.receiveShadow).toBe(true);
            expect(floor.receiveShadow).toBe(true);
            expect(rug.castShadow).toBe(false);
            // The same light model as the boards under it: three's Lambert, lit by the same lights.
            expect(rug.material.constructor).toBe(floor.material.constructor);
            expect(rug.material).toBeInstanceOf(THREE.MeshLambertMaterial);
            // Sampled by the floor's rule: linear, mipmapped, at the floor's anisotropy, the crisp texel snap in the program.
            expect(isCrispSurface(floor.material)).toBe(true);
            expect(isCrispDecal(rug.material)).toBe(true);
            const map = rug.material.map!;
            const boards = floor.material.map!;
            for (const key of ['magFilter', 'minFilter', 'generateMipmaps', 'anisotropy'] as const) expect(map[key], key).toBe(boards[key]);
            // Premultiplied, so a mip level never averages a cut-out texel's black into the edge.
            expect(map.premultiplyAlpha).toBe(true);
            expect(r.surfaceSampling()).toMatchObject({ decals: 1, decalAnisotropy: r.surfaceSampling().anisotropy });
        } finally {
            r.dispose();
        }
    });

    it('reads the floor\'s own occlusion map where it lies, on the same uv channel', async () => {
        const r = room();
        try {
            await settle();
            const rug = meshOf(r, RUG.instanceId);
            const floor = floorMesh(r);
            expect(rug.material.aoMap).toBe(floor.material.aoMap);
            expect(rug.material.aoMapIntensity).toBe(floor.material.aoMapIntensity);
            expect(floor.material.aoMap!.channel).toBe(1);
            // The floor's uv1 is an affine map of its world (x, z); the rug's uv1 is that same map at its own points.
            const corners = uv1Points(floor);
            const xs = corners.map(c => c.at.x);
            const zs = corners.map(c => c.at.z);
            const [x0, x1, z0, z1] = [Math.min(...xs), Math.max(...xs), Math.min(...zs), Math.max(...zs)];
            const at = (p: THREE.Vector3) => {
                const left = corners.find(c => c.at.x === x0 && c.at.z === z1)!;
                const right = corners.find(c => c.at.x === x1 && c.at.z === z0)!;
                return [
                    left.uv.x + ((p.x - x0) / (x1 - x0)) * (right.uv.x - left.uv.x),
                    left.uv.y + ((z1 - p.z) / (z1 - z0)) * (right.uv.y - left.uv.y),
                ];
            };
            const points = uv1Points(rug);
            expect(points.length).toBeGreaterThanOrEqual(4);
            for (const { at: p, uv } of points) {
                const [u, v] = at(p);
                expect(uv.x).toBeCloseTo(u, 6);
                expect(uv.y).toBeCloseTo(v, 6);
            }
            // …and that is inside the floor, not a stretch of it.
            for (const { uv } of points) {
                expect(uv.x).toBeGreaterThan(0);
                expect(uv.x).toBeLessThan(1);
                expect(uv.y).toBeGreaterThan(0);
                expect(uv.y).toBeLessThan(1);
            }
        } finally {
            r.dispose();
        }
    });

    it('follows the floor to a new tier: every rug\'s picture moves with the boards\' anisotropy and uploads again', async () => {
        const r = room();
        try {
            await settle();
            const rug = meshOf(r, RUG.instanceId);
            r.setSurfaceAnisotropy(HOME_3D.surfaces.anisotropy.light);
            const version = rug.material.map!.version;
            r.setSurfaceAnisotropy(HOME_3D.surfaces.anisotropy.full);
            expect(rug.material.map!.anisotropy).toBe(HOME_3D.surfaces.anisotropy.full);
            expect(rug.material.map!.anisotropy).toBe(floorMesh(r).material.map!.anisotropy);
            expect(rug.material.map!.version).toBeGreaterThan(version);
        } finally {
            r.dispose();
        }
    });

    it('frees its own sampled copy with it, never the registry\'s picture nor the floor\'s occlusion map', async () => {
        const source = textures();
        const r = room(ROOM, source);
        try {
            await settle();
            const rug = meshOf(r, RUG.instanceId);
            const copy = rug.material.map!;
            const ao = floorMesh(r).material.aoMap!;
            const copyDisposed = vi.fn();
            const aoDisposed = vi.fn();
            const sourceDisposed = vi.fn();
            copy.addEventListener('dispose', copyDisposed);
            ao.addEventListener('dispose', aoDisposed);
            for (const made of source.made) made.addEventListener('dispose', sourceDisposed);
            expect(source.made.map(made => made.source)).toContain(copy.source);
            expect(source.made).not.toContain(copy);
            r.sync(home3dPieces({ ...ROOM, placed: [PAINTING] }));
            expect(copyDisposed).toHaveBeenCalledOnce();
            expect(aoDisposed).not.toHaveBeenCalled();
            expect(sourceDisposed).not.toHaveBeenCalled();
            expect(r.surfaceSampling().decals).toBe(0);
        } finally {
            r.dispose();
        }
    });

    it('in the yard takes no shadow map, as the yard\'s grass takes none', async () => {
        const yard: RoomLayout = { id: EXTERIOR_ID, w: 7, h: 7, placed: [item('picnic_blanket', 1, 4)] };
        const r = new Home3dRoom(home3dShell(yard), home3dPieces(yard), {
            floor: { art: null, repeatY: 1 }, wall: { art: null, repeatY: 1 }, trim: 0,
            furniture: piece => home3dFurnitureArt(piece.sheet, piece.animated, () => undefined),
        }, textures());
        try {
            await settle();
            const grass = r.group.getObjectByName('home-3d-yard-grass') as THREE.Mesh;
            const blanket = meshOf(r, yard.placed[0].instanceId);
            expect(grass.receiveShadow).toBe(false);
            expect(blanket.receiveShadow).toBe(grass.receiveShadow);
            expect(blanket.castShadow).toBe(false);
            expect(isCrispDecal(blanket.material)).toBe(true);
            // Flat grass carries no occlusion map, so neither does the blanket on it.
            expect(blanket.material.aoMap).toBeNull();
        } finally {
            r.dispose();
        }
    });

    it('leaves a wall picture as it was: the registry\'s own picture, flat, no shadow map (ticket 5\'s)', async () => {
        const r = room();
        try {
            await settle();
            const painting = meshOf(r, PAINTING.instanceId);
            expect(painting.name.startsWith('home-3d-wall')).toBe(true);
            expect(isCrispDecal(painting.material)).toBe(false);
            expect(painting.material.map!.magFilter).toBe(THREE.NearestFilter);
            expect(painting.material.map!.premultiplyAlpha).toBe(false);
            expect(painting.receiveShadow).toBe(false);
            expect(painting.castShadow).toBe(false);
            expect(painting.geometry).toBeInstanceOf(THREE.PlaneGeometry);
        } finally {
            r.dispose();
        }
    });
});

describe('the shared builder (the cursor\'s ghost draws a rug by it too)', () => {
    const rugPiece = () => home3dPieces({ ...ROOM, placed: [RUG] })[0] as Home3dPiece & Home3dFloorDecal;

    it('samples a ghost\'s rug by the same rule, a flat plane, with its own copy freed with it', async () => {
        const sampling = new Home3dDecalSampling();
        const piece = rugPiece();
        const art = home3dFurnitureArt(piece.sheet, piece.animated, () => undefined);
        const ghost = home3dPieceMesh(piece, art, textures(), () => true, { opacity: 0.5, sampling });
        await settle();
        const material = ghost.material as THREE.MeshBasicMaterial;
        expect(isCrispDecal(material)).toBe(true);
        expect(material.map!.minFilter).toBe(THREE.LinearMipmapLinearFilter);
        expect(material.map!.premultiplyAlpha).toBe(true);
        expect(ghost.geometry.getAttribute('position').count).toBe(4);
        expect(sampling.size).toBe(1);
        disposeObject(ghost);
        expect(sampling.size).toBe(0);
    });

    it('patches three\'s map read in place: the crisp snap, the true derivatives, the alpha divided back out before the cut', () => {
        const piece = rugPiece();
        const material = home3dPieceMesh(piece, null, textures(), () => true, { lit: true }).material as THREE.MeshLambertMaterial;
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
    it('is the floor\'s anisotropy at every preset, the software row included: the one rule both views read', () => {
        for (const preset of [...GRAPHICS_PRESET_ORDER, 'software'] as const) {
            const settings = graphicsPreset(preset);
            expect(home3dQualityOf(settings), preset).toBe(sceneQualityOf(settings));
            const quality = home3dQualityOf(settings);
            expect(home3dSurfaceAnisotropy(quality, 16), preset).toBe(HOME_3D.surfaces.anisotropy[quality]);
            // Never past the GPU's cap, and never below 1.
            expect(home3dSurfaceAnisotropy(quality, 1), preset).toBe(1);
            expect(home3dSurfaceAnisotropy(quality, Number.NaN), preset).toBe(1);
        }
    });
});
