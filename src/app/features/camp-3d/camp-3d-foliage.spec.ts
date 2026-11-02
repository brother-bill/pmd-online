import * as THREE from 'three';
import { describe, expect, it, vi } from 'vitest';

import { CAMP_3D } from '../../shared/config/camp-3d.config';
import { graphicsPreset } from '../../shared/lib/graphics/graphics-settings';
import { EXTERIOR_ID } from '../../shared/lib/home/placement';
import { campTestField, FLAT_YARD_ORIGIN } from '../../../testing/camp-3d-field';
import { CampFoliage, type ImpostorRenderer } from './camp-3d-foliage';
import { foliageUniforms } from './camp-3d-materials';
import { campWorld } from './camp-world';

/**
 * The camp's forest and ground cover (ticket #3338): placed once, shown by
 * setting, never where the 2D camp is walked.
 */

const world = campWorld(campTestField(), { yard: { id: EXTERIOR_ID, w: 6, h: 6, placed: [] }, yardOrigin: FLAT_YARD_ORIGIN });
const DETAIL = { cover: 0.1, reach: 40 };

function instances(mesh: THREE.InstancedMesh): THREE.Vector3[] {
    const m = new THREE.Matrix4();
    return Array.from({ length: mesh.count }, (_, i) => {
        mesh.getMatrixAt(i, m);
        return new THREE.Vector3().setFromMatrixPosition(m);
    });
}

function meshes(foliage: CampFoliage): THREE.InstancedMesh[] {
    return foliage.group.children.filter((child): child is THREE.InstancedMesh => child instanceof THREE.InstancedMesh);
}

function fakeRenderer(): ImpostorRenderer & { render: ReturnType<typeof vi.fn>; setRenderTarget: ReturnType<typeof vi.fn> } {
    return {
        getRenderTarget: () => null,
        setRenderTarget: vi.fn(),
        getClearColor: (target: THREE.Color) => target.set(0x123456),
        getClearAlpha: () => 0.5,
        setClearColor: vi.fn(),
        clear: vi.fn(),
        render: vi.fn(),
    } as unknown as ImpostorRenderer & { render: ReturnType<typeof vi.fn>; setRenderTarget: ReturnType<typeof vi.fn> };
}

describe('CampFoliage', () => {
    const foliage = new CampFoliage(world, foliageUniforms(), DETAIL);
    foliage.applyGraphics(graphicsPreset('ultra'));
    const all = meshes(foliage);
    const named = (prefix: string) => all.filter(mesh => mesh.name.startsWith(`camp-3d-${prefix}`));
    const variants = CAMP_3D.forest.variants.oaks + CAMP_3D.forest.variants.conifers;
    /** Every tree, as a mesh or a billboard, while all of them are meshes. */
    const treesAt = () => {
        foliage.applyGraphics({ ...graphicsPreset('ultra'), impostorFrom: 1000, drawDistance: 1000 });
        const at = named('tree-bark').flatMap(instances);
        foliage.applyGraphics(graphicsPreset('ultra'));
        return at;
    };

    it('draws everything as named instanced meshes, opaque, culled by setting rather than by frustum', () => {
        expect(all).toHaveLength(CAMP_3D.worldCalls - 2);
        expect([named('tree-bark').length, named('tree-leaves').length, named('tree-far').length]).toEqual([variants, variants, variants]);
        expect([named('bush').length, named('rock').length]).toEqual([3, 4]);
        for (const mesh of all) {
            expect(mesh.frustumCulled).toBe(false);
            expect(mesh.visible).toBe(mesh.count > 0);
        }
        for (const material of foliage.allMaterials()) expect(material.transparent).toBe(false);
    });

    it('lets canopies cast shadows but not take them, and keeps cut-out cards from the AO pass', () => {
        for (const mesh of named('tree-leaves')) expect([mesh.castShadow, mesh.receiveShadow]).toEqual([true, false]);
        for (const mesh of named('tree-bark')) expect([mesh.castShadow, mesh.receiveShadow]).toEqual([true, true]);
        for (const mesh of named('grass')) expect(mesh.castShadow).toBe(false);
        for (const mesh of [...named('tree-leaves'), ...named('tree-far'), ...named('grass'), ...named('bush')]) {
            expect(foliage.hiddenFromAo).toContain(mesh);
        }
        for (const mesh of [...named('tree-bark'), ...named('rock')]) expect(foliage.hiddenFromAo).not.toContain(mesh);
    });

    it('grows trees, rocks, ferns and bushes off the walkable camp: past its edge, or on the tree bank inside it', () => {
        const trees = treesAt();
        expect(trees.length).toBeGreaterThan(20);
        let onBank = 0;
        for (const at of [...trees, ...[...named('rock'), ...named('ferns'), ...named('bush')].flatMap(instances)]) {
            if (world.campDistance(at.x, at.z) > 0) continue;
            expect(world.onBank(at.x, at.z)).toBe(true);
            onBank++;
        }
        expect(onBank).toBeGreaterThan(0);
    });

    it('keeps the path and the pond clear of trees', () => {
        for (const at of treesAt()) {
            expect(world.pathDistance(at.x, at.z)).toBeGreaterThanOrEqual(CAMP_3D.forest.pathClear);
            expect(world.pondField(at.x, at.z)).toBeGreaterThanOrEqual(CAMP_3D.forest.pondClear);
        }
    });

    it('shows the cover\'s share and splits the trees at the impostor distance, dropping them past the draw distance', () => {
        foliage.applyGraphics(graphicsPreset('ultra'));
        const full = foliage.counts();
        expect(full.nearTrees).toBeGreaterThan(0);
        foliage.applyGraphics({ ...graphicsPreset('ultra'), foliageDensity: 0.5 });
        expect(foliage.counts().grass).toBe(Math.floor(full.grass * 0.5));
        foliage.applyGraphics({ ...graphicsPreset('ultra'), impostorFrom: 0 });
        expect(foliage.counts().nearTrees).toBe(0);
        expect(foliage.counts().farTrees).toBe(full.nearTrees + full.farTrees);
        foliage.applyGraphics({ ...graphicsPreset('ultra'), drawDistance: 0 });
        expect(foliage.counts().nearTrees + foliage.counts().farTrees).toBe(0);
        // Flowers and bushes never thin below their floors.
        foliage.applyGraphics({ ...graphicsPreset('ultra'), foliageDensity: 0 });
        expect(foliage.counts().flowers).toBe(Math.floor(full.flowers * CAMP_3D.cover.flowerFloor));
        expect(foliage.counts().grass).toBe(0);
        foliage.applyGraphics(graphicsPreset('ultra'));
    });

    it('stands every instance on the world\'s ground', () => {
        for (const mesh of all) {
            for (const at of instances(mesh).slice(0, 20)) {
                expect(Math.abs(at.y - world.heightAt(at.x, at.z))).toBeLessThan(0.3);
            }
        }
    });

    it('bakes each tree variant into its billboard, and puts the renderer back', () => {
        const renderer = fakeRenderer();
        const hemi = new THREE.HemisphereLight(0x112233, 0x445566, 1.7);
        const sun = new THREE.DirectionalLight(0xffbe7c, 3.3);
        foliage.bakeImpostors(renderer, hemi, sun, new THREE.Vector3(0, 1, 0));
        expect(renderer.render).toHaveBeenCalledTimes(variants);
        expect(renderer.setRenderTarget.mock.calls.filter(([target]) => target instanceof THREE.WebGLRenderTarget)).toHaveLength(variants);
        expect(renderer.setRenderTarget).toHaveBeenLastCalledWith(null);
        expect(renderer.setClearColor).toHaveBeenLastCalledWith(new THREE.Color(0x123456), 0.5);
        // Each billboard is sized to its tree, feet at its origin.
        for (const mesh of named('tree-far')) {
            mesh.geometry.computeBoundingBox();
            expect(mesh.geometry.boundingBox!.min.y).toBeCloseTo(0, 6);
            expect(mesh.geometry.boundingBox!.max.y).toBeGreaterThan(2);
            expect((mesh.material as THREE.MeshBasicMaterial).alphaTest).toBe(CAMP_3D.forest.impostor.alphaTest);
        }
    });

    it('grows the same camp every time', () => {
        const again = new CampFoliage(world, foliageUniforms(), DETAIL);
        again.applyGraphics(graphicsPreset('ultra'));
        expect(again.counts()).toEqual(foliage.counts());
        const a = meshes(again);
        for (let i = 0; i < all.length; i++) expect(instances(a[i])).toEqual(instances(all[i]));
        again.dispose();
    });

    it('frees its geometries, materials, leaf texture and render targets', () => {
        const target = vi.spyOn(THREE.WebGLRenderTarget.prototype, 'dispose');
        const spies = all.flatMap(mesh => [vi.spyOn(mesh.geometry, 'dispose'), vi.spyOn(mesh.material as THREE.Material, 'dispose')]);
        const leaf = vi.spyOn((named('tree-leaves')[0].material as THREE.MeshLambertMaterial).map!, 'dispose');
        foliage.dispose();
        for (const spy of spies) expect(spy).toHaveBeenCalled();
        expect(leaf).toHaveBeenCalled();
        expect(target).toHaveBeenCalledTimes(variants);
        expect(foliage.group.parent).toBeNull();
        target.mockRestore();
    });
});
