import * as THREE from 'three';
import { describe, expect, it, vi } from 'vitest';

import { campBiome, type CampBiome } from '../../config/camp-biome.config';
import { CAMP_3D } from '../../config/camp-3d.config';
import { graphicsPreset } from '../../../../shared/lib/graphics/graphics-settings';
import { EXTERIOR_ID } from '../../../../shared/lib/home-layout/placement';
import { campTestField, FLAT_YARD_ORIGIN } from '../../../../../testing/camp-3d-field';
import { CampFoliage, keptAtShare, type ImpostorRenderer } from './camp-3d-foliage';
import { foliageUniforms } from './camp-3d-materials';
import { campWorld } from './camp-world';

/**
 * The camp's forest and ground cover (ticket #3338): placed once, shown by
 * setting, never where the 2D camp is walked.
 */

const world = campWorld(campTestField(), { yard: { id: EXTERIOR_ID, w: 6, h: 6, placed: [] }, yardOrigin: FLAT_YARD_ORIGIN });
const DETAIL = { cover: 0.1, reach: 40 };
/**
 * The Forest's rows with the procedural flower heads, as every camp that
 * grows no flower models draws them: the Forest itself grows its flowers as
 * models now (`cover.wildFlowers`, `CampWildFlowers`), so no heads.
 */
const HEADS: CampBiome = { ...campBiome('forest'), cover: { ...campBiome('forest').cover, wildFlowers: undefined } };
/**
 * The forest's own instanced draws in `CAMP_3D.worldCalls`: less the sky, the pond, the grass's variants, the wild
 * flowers (two a kind) and the cover's contacts (one, in a group of its own: `ContactShadows`).
 */
const FOREST_CALLS = CAMP_3D.worldCalls - 2 - CAMP_3D.grass.variants.length - 2 * CAMP_3D.wildFlowers.maxKinds - 1;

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
    const foliage = new CampFoliage(world, foliageUniforms(), DETAIL, HEADS);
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
        // The world's draws less the sky, the pond, the grass's variants (`CampGrass`) and the wild flowers.
        expect(all).toHaveLength(FOREST_CALLS);
        expect([named('tree-bark').length, named('tree-leaves').length, named('tree-far').length]).toEqual([variants, variants, variants]);
        expect([named('bush').length, named('rock').length]).toEqual([3, 4]);
        for (const mesh of all) {
            expect(mesh.frustumCulled).toBe(false);
            expect(mesh.visible).toBe(mesh.count > 0);
        }
        for (const material of foliage.allMaterials()) expect(material.transparent).toBe(false);
    });

    it('grows no flower heads where the biome grows the flower models, and every other piece of cover where it stood', () => {
        const models = new CampFoliage(world, foliageUniforms(), DETAIL);
        models.applyGraphics(graphicsPreset('ultra'));
        const theirs = meshes(models);
        expect(theirs.map(mesh => mesh.name)).toEqual(all.map(mesh => mesh.name).filter(name => !/flower-(heads|stems)/.test(name)));
        expect(models.counts()).toEqual({ ...foliage.counts(), flowers: 0 });
        // The heads' patches still draw from the stream, so the ferns, bushes and rocks after them stand as they did.
        for (const mesh of theirs) {
            const mine = all.find(other => other.name === mesh.name)!;
            expect(Array.from(mesh.instanceMatrix.array.slice(0, mesh.count * 16)), mesh.name)
                .toEqual(Array.from(mine.instanceMatrix.array.slice(0, mine.count * 16)));
        }
        expect(theirs).toHaveLength(FOREST_CALLS - 2);
        models.dispose();
    });

    it('tints each bush, shrub and fern its own, warmer or cooler, lighter or darker', () => {
        foliage.applyGraphics(graphicsPreset('ultra'));
        const c = new THREE.Color();
        let warm = 0;
        let cool = 0;
        for (const mesh of [...named('bush'), ...named('shrub'), ...named('ferns')]) {
            const tints = Array.from({ length: mesh.count }, (_, i) => mesh.getColorAt(i, c).clone());
            if (tints.length > 3) expect(new Set(tints.map(t => t.getHexString())).size, mesh.name).toBeGreaterThan(tints.length / 2);
            for (const t of tints) {
                if (t.r > t.b) warm++;
                if (t.r < t.b) cool++;
            }
        }
        expect(warm).toBeGreaterThan(0);
        expect(cool).toBeGreaterThan(0);
        // The bushes' and shrubs' cards are the round leaves', in the lawn's wind; the trees keep their own.
        const bushMaterial = named('bush')[0].material as THREE.MeshLambertMaterial;
        expect(named('shrub').every(mesh => mesh.material === bushMaterial)).toBe(true);
        expect(bushMaterial).not.toBe(named('tree-leaves')[0].material);
        expect(bushMaterial.map).not.toBe((named('tree-leaves')[0].material as THREE.MeshLambertMaterial).map);
    });

    it('lays a soft dark contact under every bush, shrub and fern drawn, from the lawn\'s density up, fainter under the sun\'s shadow', () => {
        const contacts = foliage.contactsGroup.children[0] as THREE.InstancedMesh;
        // Beside the forest's opaque draws, never among them; casting nothing, kept from the AO pass.
        expect(foliage.group.children).not.toContain(foliage.contactsGroup);
        expect(contacts.castShadow).toBe(false);
        expect(foliage.hiddenFromAo).toContain(contacts);
        for (const preset of ['software', 'low', 'medium', 'high', 'ultra'] as const) {
            const settings = graphicsPreset(preset);
            foliage.applyGraphics(settings);
            const counts = foliage.counts();
            const shown = settings.foliageDensity >= CAMP_3D.grass.fromDensity;
            expect(counts.contacts, preset).toBe(shown ? counts.bushes + counts.shrubs + counts.ferns : 0);
            expect(contacts.visible, preset).toBe(shown && counts.contacts > 0);
        }
        const opacity = () => (contacts.material as THREE.MeshBasicMaterial).opacity;
        foliage.applyGraphics(graphicsPreset('high'));
        expect(opacity()).toBeCloseTo(CAMP_3D.cover.contact.alpha * CAMP_3D.cover.contact.underShadowMap, 6);
        foliage.applyGraphics({ ...graphicsPreset('high'), shadowMapSize: 0 });
        expect(opacity()).toBeCloseTo(CAMP_3D.cover.contact.alpha, 6);
        // Each contact on the ground at its plant's foot, as wide as the plant's reach.
        const m = new THREE.Matrix4();
        const at = new THREE.Vector3();
        const size = new THREE.Vector3();
        for (let i = 0; i < contacts.count; i++) {
            contacts.getMatrixAt(i, m);
            m.decompose(at, new THREE.Quaternion(), size);
            expect(at.y).toBeCloseTo(world.heightAt(at.x, at.z) + 0.012, 4);
            expect(size.x).toBeGreaterThan(0.4);
        }
        foliage.applyGraphics(graphicsPreset('ultra'));
    });

    it('lets canopies cast shadows but not take them, and keeps cut-out cards from the AO pass', () => {
        for (const mesh of named('tree-leaves')) expect([mesh.castShadow, mesh.receiveShadow]).toEqual([true, false]);
        for (const mesh of named('tree-bark')) expect([mesh.castShadow, mesh.receiveShadow]).toEqual([true, true]);
        for (const mesh of [...named('tree-leaves'), ...named('tree-far'), ...named('bush')]) {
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
        expect(foliage.counts().ferns).toBe(Math.floor(full.ferns * 0.5));
        foliage.applyGraphics({ ...graphicsPreset('ultra'), impostorFrom: 0 });
        expect(foliage.counts().nearTrees).toBe(0);
        expect(foliage.counts().farTrees).toBe(full.nearTrees + full.farTrees);
        foliage.applyGraphics({ ...graphicsPreset('ultra'), drawDistance: 0 });
        expect(foliage.counts().nearTrees + foliage.counts().farTrees).toBe(0);
        // Flowers and bushes never thin below their floors.
        foliage.applyGraphics({ ...graphicsPreset('ultra'), foliageDensity: 0 });
        expect(foliage.counts().flowers).toBe(Math.floor(full.flowers * CAMP_3D.cover.flowerFloor));
        expect(foliage.counts().ferns).toBe(0);
        foliage.applyGraphics(graphicsPreset('ultra'));
    });

    it('thins by the software row\'s levers: the cover and the far trees by their shares, never the pond\'s ring of rocks', () => {
        const low = graphicsPreset('low');
        foliage.applyGraphics(low);
        const atLow = foliage.counts();
        const rocksAtLow = named('rock').map(instances);
        // A share of 1 is Low exactly, instance for instance.
        foliage.applyGraphics({ ...low, coverShare: 1, thinTreesFrom: 0, farTreeShare: 1 });
        expect(foliage.counts()).toEqual(atLow);

        // Trees past `thinTreesFrom` thin to their share; every one nearer stays.
        foliage.applyGraphics({ ...low, impostorFrom: 0, coverShare: 0.25, thinTreesFrom: 1000, farTreeShare: 0.35 });
        const ring = foliage.counts().farTrees;
        expect(ring).toBe(atLow.nearTrees + atLow.farTrees);
        foliage.applyGraphics({ ...low, coverShare: 0.25, thinTreesFrom: low.impostorFrom, farTreeShare: 0.35 });
        const thin = foliage.counts();
        expect(thin.nearTrees).toBe(atLow.nearTrees);
        expect(thin.farTrees).toBeGreaterThan(0);
        expect(thin.farTrees).toBeLessThan(atLow.farTrees * 0.5);
        expect(foliage.solidBounds.length).toBeLessThan(ring * 2 + atLow.bushes);
        expect(thin.flowers).toBeLessThan(atLow.flowers * 0.3);
        expect(thin.ferns).toBeLessThanOrEqual(Math.ceil(atLow.ferns * 0.25));
        expect(thin.bushes).toBeLessThanOrEqual(Math.ceil(atLow.bushes * 0.25) + 3);
        expect(thin.rocks).toBeLessThan(atLow.rocks);

        // At share 0 only the pond's ring is left, the same rocks Low drew there.
        foliage.applyGraphics({ ...low, coverShare: 0, thinTreesFrom: 0, farTreeShare: 0 });
        expect(foliage.counts()).toMatchObject({ nearTrees: 0, farTrees: 0, flowers: 0, ferns: 0, bushes: 0, rocks: CAMP_3D.cover.pondRocks });
        const pondRocks = named('rock').flatMap(instances);
        for (const at of pondRocks) expect(rocksAtLow.flat()).toContainEqual(at);
        foliage.applyGraphics(graphicsPreset('ultra'));
    });

    it('gives the billboards the camera\'s fade only while every tree is one (the software row); otherwise they draw as before', () => {
        const card = named('tree-far')[0].material as THREE.MeshBasicMaterial;
        const shader = {
            uniforms: {} as Record<string, THREE.IUniform>,
            vertexShader: THREE.ShaderLib.basic.vertexShader,
            fragmentShader: THREE.ShaderLib.basic.fragmentShader,
        } as THREE.WebGLProgramParametersWithUniforms;
        card.onBeforeCompile(shader, {} as THREE.WebGLRenderer);
        expect(shader.vertexShader).toContain('vFadeWorld = impostorWorld;');
        expect(shader.fragmentShader).toMatch(/#include <clipping_planes_fragment>\s*if \(uFadeOn > 0\.5 && uCardFade > 0\.5\)/);
        expect(shader.fragmentShader).toContain('discard;');
        const gate = shader.uniforms['uCardFade'];
        foliage.applyGraphics(graphicsPreset('low'));
        expect(gate.value).toBe(0);
        foliage.applyGraphics(graphicsPreset('software'));
        expect(gate.value).toBe(graphicsPreset('software').impostorFrom <= 0 ? 1 : 0);
        foliage.applyGraphics({ ...graphicsPreset('ultra'), impostorFrom: 0 });
        expect(gate.value).toBe(1);
        foliage.applyGraphics(graphicsPreset('ultra'));
        expect(gate.value).toBe(0);
        expect(card.transparent).toBe(false);
    });

    it('picks billboards by share evenly, and a smaller share keeps a subset of a larger one\'s', () => {
        const kept = (share: number) => Array.from({ length: 1000 }, (_, i) => i).filter(i => keptAtShare(i, share));
        expect(kept(1)).toHaveLength(1000);
        expect(kept(0)).toHaveLength(0);
        expect(Math.abs(kept(0.35).length - 350)).toBeLessThan(5);
        // Even over a list sorted by distance: each tenth keeps about its share.
        for (let tenth = 0; tenth < 10; tenth++) {
            expect(kept(0.35).filter(i => Math.floor(i / 100) === tenth).length).toBeGreaterThan(30);
        }
        const wide = new Set(kept(0.5));
        for (const i of kept(0.25)) expect(wide.has(i)).toBe(true);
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

    it('yields the ground a standing scenery model takes (#3519), and takes it back when the model goes', () => {
        foliage.applyGraphics(graphicsPreset('ultra'));
        const before = foliage.counts();
        const draws = all.map(instances);
        // A circle round the first tree, the first bush and the first fern: each kind loses what stands in it.
        const at = (mesh: THREE.InstancedMesh) => instances(mesh)[0];
        const circles = [at(named('tree-bark')[0]), at(named('bush')[0]), at(named('ferns')[0]), at(named('flower-heads')[0])]
            .map(p => ({ x: p.x, z: p.z, r: 1.2 }));
        const inside = (p: THREE.Vector3) => circles.some(c => Math.hypot(p.x - c.x, p.z - c.z) < c.r);
        foliage.setKeepOut(circles);
        const after = foliage.counts();
        expect(after.nearTrees + after.farTrees).toBeLessThan(before.nearTrees + before.farTrees);
        expect(after.bushes).toBeLessThan(before.bushes);
        expect(after.ferns).toBeLessThan(before.ferns);
        expect(after.flowers).toBeLessThan(before.flowers);
        for (const mesh of all) for (const p of instances(mesh)) expect(inside(p), mesh.name).toBe(false);
        // The camera's bounds lose what was hidden too.
        for (const bound of foliage.solidBounds) expect(inside(new THREE.Vector3(bound.x, 0, bound.z))).toBe(false);
        // The same list again changes nothing; an empty one is the forest exactly as placed.
        foliage.setKeepOut(circles.map(c => ({ ...c })));
        expect(foliage.counts()).toEqual(after);
        foliage.setKeepOut([]);
        expect(foliage.counts()).toEqual(before);
        all.forEach((mesh, i) => expect(instances(mesh)).toEqual(draws[i]));
    });

    it('grows the same camp every time', () => {
        const again = new CampFoliage(world, foliageUniforms(), DETAIL, HEADS);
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
