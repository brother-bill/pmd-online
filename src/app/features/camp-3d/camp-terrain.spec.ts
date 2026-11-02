import { existsSync } from 'node:fs';
import { join } from 'node:path';
import * as THREE from 'three';
import { describe, expect, it, vi } from 'vitest';
import { readDistrictMap } from '../../core/scenes/district/district-map';
import { BALANCE } from '../../shared/config/balance.config';
import { readGrayPng } from '../../../testing/gray-png';
import { terrainMapJson } from '../../../testing/home-zone-maps';
import { decodeCampHeightfield } from './camp-heightfield';
import { buildCampTerrain, campTerrainVertexCount, loadCampTerrain } from './camp-terrain';

/**
 * The camp's ground mesh (ticket #3303, step 3): one vertex per texel
 * corner, each ON the heightfield, the painting's corners at the mesh's
 * corners, and one mesh with one material — one draw call.
 */

const APP_ROOT = ['.', 'apps/pmd-online']
    .map(path => join(process.cwd(), path))
    .find(root => existsSync(join(root, 'public/maps/heightmaps')))!;

const forestField = () => decodeCampHeightfield(readGrayPng(join(APP_ROOT, 'public/maps/heightmaps/forest.png')));

function vertex(geometry: THREE.BufferGeometry, index: number) {
    const position = geometry.getAttribute('position');
    const uv = geometry.getAttribute('uv');
    return {
        x: position.getX(index), y: position.getY(index), z: position.getZ(index),
        u: uv.getX(index), v: uv.getY(index),
    };
}

describe('buildCampTerrain', () => {
    it('gives the forest one vertex per texel corner: 64×70', () => {
        const field = forestField();
        const { mesh, dispose } = buildCampTerrain(field);
        expect(campTerrainVertexCount(field)).toBe(64 * 70);
        expect(mesh.geometry.getAttribute('position').count).toBe(64 * 70);
        expect(mesh.geometry.getAttribute('uv').count).toBe(64 * 70);
        expect(mesh.geometry.getAttribute('normal').count).toBe(64 * 70);
        // Two triangles a texel.
        expect(mesh.geometry.index!.count).toBe(63 * 69 * 6);
        dispose();
    });

    it('puts the painting corners on the mesh corners, top-left at world (0, 0)', () => {
        const field = forestField();
        const { mesh, dispose } = buildCampTerrain(field);
        const g = mesh.geometry;
        const last = campTerrainVertexCount(field) - 1;
        const corners = {
            topLeft: vertex(g, 0),
            topRight: vertex(g, field.cols),
            bottomLeft: vertex(g, last - field.cols),
            bottomRight: vertex(g, last),
        };
        // UV (0, 1) is the image's top-left with three's flipY texture upload.
        expect([corners.topLeft.u, corners.topLeft.v]).toEqual([0, 1]);
        expect([corners.topRight.u, corners.topRight.v]).toEqual([1, 1]);
        expect([corners.bottomLeft.u, corners.bottomLeft.v]).toEqual([0, 0]);
        expect([corners.bottomRight.u, corners.bottomRight.v]).toEqual([1, 0]);
        const w = 504 * field.worldPerPx, d = 552 * field.worldPerPx;
        expect([corners.topLeft.x, corners.topLeft.z]).toEqual([0, 0]);
        expect(corners.topRight.x).toBeCloseTo(w);
        expect(corners.bottomLeft.z).toBeCloseTo(d);
        expect([corners.bottomRight.x, corners.bottomRight.z].map(n => +n.toFixed(6))).toEqual([w, d]);
        dispose();
    });

    it('lifts every vertex onto the heightfield at its painting px', () => {
        const field = forestField();
        const { mesh, dispose } = buildCampTerrain(field);
        const g = mesh.geometry;
        for (let index = 0; index < campTerrainVertexCount(field); index++) {
            const i = index % (field.cols + 1), j = Math.floor(index / (field.cols + 1));
            const at = field.toWorld(i * field.texelPx, j * field.texelPx);
            const v = vertex(g, index);
            expect(v.x).toBeCloseTo(at.x, 5);
            expect(v.y).toBeCloseTo(at.y, 5);
            expect(v.z).toBeCloseTo(at.z, 5);
            expect(v.u).toBeCloseTo((i * field.texelPx) / 504, 6);
            expect(v.v).toBeCloseTo(1 - (j * field.texelPx) / 552, 6);
        }
        dispose();
    });

    it('lights from above: the normals point up and match the field on a ramp', () => {
        // A ramp east on a 3×3 field: the middle vertex's normal leans west.
        const config = { texelPx: 8, worldPerPx: 0.5 / 16, heightWorld: 2.55 };
        const field = decodeCampHeightfield({ w: 3, h: 3, data: Uint8Array.of(0, 25, 50, 0, 25, 50, 0, 25, 50) }, config);
        const { mesh, dispose } = buildCampTerrain(field);
        const normal = mesh.geometry.getAttribute('normal');
        for (let index = 0; index < normal.count; index++) expect(normal.getY(index)).toBeGreaterThan(0);
        const middle = 1 * (field.cols + 1) + 1;
        expect(normal.getX(middle)).toBeLessThan(0);
        expect(normal.getZ(middle)).toBeCloseTo(0, 5);
        dispose();
    });

    it('is one mesh, one Lambert material: one draw call', () => {
        const { mesh, dispose } = buildCampTerrain(forestField());
        expect(mesh.children).toHaveLength(0);
        expect(Array.isArray(mesh.material)).toBe(false);
        expect(mesh.material).toBeInstanceOf(THREE.MeshLambertMaterial);
        expect(mesh.geometry.groups.length).toBeLessThanOrEqual(1);
        expect(mesh.name).toBe('camp-3d-terrain');
        dispose();
    });

    it('drapes the painting when it has one, and generic grass when it does not', () => {
        const field = forestField();
        const texture = new THREE.Texture();
        const painted = buildCampTerrain(field, { texture });
        expect(painted.mesh.material.map).toBe(texture);
        expect(painted.mesh.material.color.getHex()).toBe(0xffffff);
        const bare = buildCampTerrain(field);
        expect(bare.mesh.material.map).toBeNull();
        expect(bare.mesh.material.color.getHex()).toBe(new THREE.Color(BALANCE.homeYard.grass).getHex());
        painted.dispose();
        bare.dispose();
        texture.dispose();
    });

    it('takes a painting size that is not a texel multiple, so the picture is not stretched', () => {
        const field = decodeCampHeightfield({ w: 2, h: 2, data: new Uint8Array(4) });
        const { mesh, dispose } = buildCampTerrain(field, { painting: { w: 12, h: 10 } });
        const g = mesh.geometry;
        // The field covers 16×16 px; the painting's right and bottom edges are inside it.
        expect(vertex(g, 2).u).toBeCloseTo(16 / 12);
        expect(vertex(g, 8).v).toBeCloseTo(1 - 16 / 10);
        dispose();
    });

    it('frees its geometry and material on dispose, never the borrowed texture', () => {
        const texture = new THREE.Texture();
        const textureDispose = vi.spyOn(texture, 'dispose');
        const { mesh, dispose } = buildCampTerrain(forestField(), { texture });
        const scene = new THREE.Scene();
        scene.add(mesh);
        const geometryDispose = vi.spyOn(mesh.geometry, 'dispose');
        const materialDispose = vi.spyOn(mesh.material, 'dispose');
        dispose();
        expect(mesh.parent).toBeNull();
        expect(geometryDispose).toHaveBeenCalledOnce();
        expect(materialDispose).toHaveBeenCalledOnce();
        expect(textureDispose).not.toHaveBeenCalled();
    });
});

describe('loadCampTerrain', () => {
    it("loads the map's own painting through the view's texture registry", async () => {
        const map = readDistrictMap(terrainMapJson('forest'));
        expect(map.belowImage).toBe('feature/district/forest.png');
        const texture = new THREE.Texture();
        const image = vi.fn(async (_relative: string) => texture);
        const terrain = await loadCampTerrain(forestField(), { image }, map.belowImage!);
        expect(image).toHaveBeenCalledExactlyOnceWith('feature/district/forest.png');
        expect(terrain.mesh.material.map).toBe(texture);
        terrain.dispose();
    });
});
