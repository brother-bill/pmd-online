import * as THREE from 'three';
import { describe, expect, it } from 'vitest';

import { InstanceTiles, RANKS, thinShare, type InstanceTileMesh, type TiledAttribute } from './camp-3d-instance-tiles';

/** A layer cut into tiles of ground (2026-12-20): the same instances, in the same order, each tile culled on its own. */
const strip = { position: new Float32Array(9), index: Uint16Array.from([0, 1, 2, 1, 2, 0]), far: Uint16Array.from([0, 1, 2]) };
const thin = { near: 5, power: 1, floor: 0.2, simpleFrom: 8 };
const margin = { side: 0.5, up: 1 };
const roots = [[1, 0, 1], [11, 0, 1], [2, 0.5, 2], [1, 0, 11], [3, 0, 3], [12, 0, 2]];
const root = Float32Array.from(roots.flatMap(at => [...at, 0]));
const kind = Uint8Array.from(roots.flatMap((_, i) => [i, 0, 0, 0]));
const attributes: TiledAttribute[] = [
    { name: 'aRoot', array: root, normalized: false },
    { name: 'aKind', array: kind, normalized: true },
];
const build = () => new InstanceTiles({ name: 'layer', strip, material: new THREE.MeshLambertMaterial(), size: 10, margin, thin, share: { value: 1 } }, attributes);
const meshesOf = (tiles: InstanceTiles) => [tiles.mesh, ...tiles.mesh.children] as InstanceTileMesh[];
/** Which instances a tile draws now, by the number each was given. */
const drawnBy = (mesh: InstanceTileMesh) => {
    const ids = mesh.geometry.getAttribute('aKind').array;
    return mesh.visible ? Array.from({ length: mesh.geometry.instanceCount }, (_, n) => ids[n * 4]) : [];
};

describe('InstanceTiles', () => {
    it('stands hidden with every attribute before anything is laid, so it can be compiled', () => {
        const tiles = build();
        expect([tiles.mesh.visible, tiles.count, tiles.mesh.children.length]).toEqual([false, 0, 0]);
        for (const name of ['position', 'normal', 'aRoot', 'aKind']) expect(tiles.mesh.geometry.getAttribute(name), name).toBeDefined();
    });

    it('lays every instance once, in its stream order, the fullest tile carrying the rest', () => {
        const tiles = build();
        tiles.lay(attributes, 6);
        tiles.show(6);
        expect(meshesOf(tiles).map(drawnBy)).toEqual([[0, 2, 4], [1, 5], [3]]);
        expect(tiles.count).toBe(6);
        expect(new Set(meshesOf(tiles).map(mesh => mesh.material)).size).toBe(1);
    });

    it('shows exactly the stream\'s first few, whichever tiles they stand on, and none at 0', () => {
        const tiles = build();
        tiles.lay(attributes, 6);
        for (let n = 0; n <= 6; n++) {
            tiles.show(n);
            expect(meshesOf(tiles).flatMap(drawnBy).sort()).toEqual([0, 1, 2, 3, 4, 5].slice(0, n));
            expect([tiles.mesh.visible, tiles.count]).toEqual([n > 0, n]);
        }
    });

    it('draws fewer of a tile far from the lens, each of the simpler strip, and all of it again up close', () => {
        const tiles = build();
        tiles.lay(attributes, 6);
        tiles.show(6);
        const { mesh } = tiles;
        const drawnFrom = (height: number) => {
            const camera = new THREE.PerspectiveCamera();
            camera.position.set(2, 1.5 + height, 2);
            camera.updateMatrixWorld();
            mesh.onBeforeRender(null!, null!, camera, null!, null!, null!);
            return [mesh.geometry.instanceCount, mesh.geometry.drawRange.start, mesh.geometry.drawRange.count];
        };
        expect(drawnFrom(3)).toEqual([3, 0, 6]);
        expect(drawnFrom(7.5)).toEqual([2, 0, 6]);
        expect(drawnFrom(50)).toEqual([1, 6, 3]);
        expect(drawnFrom(3)).toEqual([3, 0, 6]);
        expect([thinShare(thin, 2), thinShare(thin, 10), thinShare(thin, 100)]).toEqual([1, 0.5, 0.2]);
    });

    it('keeps each one\'s place in its tile in whole turns, which turn nothing', () => {
        const tiles = build();
        tiles.lay(attributes, 6);
        const { array } = tiles.mesh.geometry.getAttribute('aRoot');
        expect([3, 7, 11].map(i => Math.round(array[i] / (Math.PI * 2)))).toEqual([0, 1, 2].map(n => Math.floor((n / 3) * RANKS)));
    });

    it('bounds each tile round its own instances and their reach, so the camera culls it alone', () => {
        const tiles = build();
        tiles.lay(attributes, 6);
        const [first, second] = meshesOf(tiles);
        expect(first.geometry.boundingBox).toEqual(new THREE.Box3(new THREE.Vector3(0.5, 0, 0.5), new THREE.Vector3(3.5, 1.5, 3.5)));
        const camera = new THREE.OrthographicCamera(-3, 3, 3, -3, 0.1, 50);
        camera.position.set(2, 20, 2);
        camera.lookAt(2, 0, 2);
        camera.updateMatrixWorld();
        const frustum = new THREE.Frustum().setFromProjectionMatrix(new THREE.Matrix4().multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse));
        expect([first, second].map(mesh => mesh.frustumCulled && frustum.intersectsObject(mesh))).toEqual([true, false]);
    });

    it('lays a denser setting in place of the last, on the same carrier', () => {
        const tiles = build();
        tiles.lay(attributes, 2);
        tiles.show(2);
        const { mesh } = tiles;
        tiles.lay(attributes, 6);
        tiles.show(6);
        expect(tiles.mesh).toBe(mesh);
        expect(meshesOf(tiles).map(drawnBy)).toEqual([[0, 2, 4], [1, 5], [3]]);
    });

    it('lets the page\'s copy of a tile go once the GPU has it, its count kept', () => {
        const tiles = build();
        tiles.lay(attributes, 6);
        const attribute = tiles.mesh.geometry.getAttribute('aRoot') as THREE.InstancedBufferAttribute;
        (attribute as unknown as { onUploadCallback(): void }).onUploadCallback();
        expect([attribute.array.length, attribute.count]).toEqual([0, 3]);
    });
});
