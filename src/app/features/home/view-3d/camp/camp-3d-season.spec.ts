import * as THREE from 'three';
import { describe, expect, it, vi } from 'vitest';

import { MODEL_REGISTRY } from '../../../../shared/config/model-registry';
import { CAMP_SEASONS } from '../../../../shared/config/pack-seasons.config';
import { PACK_HOUSES } from '../../config/pack-houses.config';
import { campBiome } from '../../config/camp-biome.config';
import { seasonBiome } from '../../config/camp-season.config';
import { FISHING_3D } from '../../../fishing/config/fishing-3d.config';
import { campRegistry, pondRegistry, seasonRegistry, SEASON_FOLIAGE_MODEL } from '../../config/season-models.config';
import { campSeasonSet, SeasonDress } from './camp-3d-season';
import type { CampFoliage } from './camp-3d-foliage';
import { foliageUniforms } from './camp-3d-materials';

/** A stand-in season file: a slot with a trunk and a crown of cards, one with a crown short, and a bush. */
function seasonModel(): THREE.Object3D {
    const root = new THREE.Group();
    const slot = (name: string, ...meshes: THREE.Mesh[]) => {
        const node = new THREE.Group();
        node.name = name;
        node.add(...meshes);
        root.add(node);
    };
    const wood = new THREE.MeshStandardMaterial();
    const cards = new THREE.MeshStandardMaterial({ alphaTest: 0.4 });
    const box = (w: number, h: number, y: number, material: THREE.Material) => {
        const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, w), material);
        mesh.position.y = y;
        return mesh;
    };
    slot('oak_0', box(1, 4, 2, wood), box(6, 4, 6, cards));
    slot('oak_1', box(1, 4, 2, wood));
    slot('bush_0', box(2, 1, 0.5, wood), box(2, 1, 1, cards));
    return root;
}
const bark = () => new THREE.CylinderGeometry(0.3, 0.3, 2).translate(0, 1, 0);
const leaves = () => new THREE.BoxGeometry(4, 2, 4).translate(0, 3, 0);

describe('a camp in its season', () => {
    it('moves nothing: every count and place a scatter reads is the camp’s own', () => {
        const own = campBiome('forest');
        for (const season of CAMP_SEASONS) {
            const { forest, cover, world } = seasonBiome('forest', season);
            expect({ ...forest, grown: null }).toEqual({ ...own.forest, grown: null });
            expect({ ...cover, wildFlowers: null }).toEqual({ ...own.cover, wildFlowers: null });
            expect({ ...world, colours: null, brightness: null }).toEqual({ ...own.world, colours: null, brightness: null });
        }
    });

    it('grows no grass under the snow, and snows', () => {
        const winter = seasonBiome('forest', 'winter');
        expect(winter.grass).toEqual({ share: 0 });
        expect(winter.cover.wildFlowers).toBeUndefined();
        expect(winter.snowfall).toBeDefined();
        expect(seasonBiome('forest', 'summer').snowfall).toBeUndefined();
    });

    it('hands the seasonal slots to the season’s files, sized as the slot’s own, and leaves the rest', () => {
        const rows = seasonRegistry('autumn');
        const own = MODEL_REGISTRY.scenery_boulder;
        expect(rows['scenery_boulder']).toMatchObject({ scale: own.scale, yOffset: own.yOffset, tiered: true, status: 'shipped' });
        expect(rows['scenery_boulder'].path).toContain('autumn/scenery_boulder.glb');
        expect(rows['house_house'].path).toContain('all/house_house.glb');
        expect(rows[SEASON_FOLIAGE_MODEL].path).toContain('autumn/');
        expect(rows['sudowoodo_stand'].path).toContain('camp/sudowoodo_stand.glb');
        expect(rows['campfire']).toBe(MODEL_REGISTRY.campfire);
        for (const id of Object.keys(rows)) if (id !== SEASON_FOLIAGE_MODEL && !(id in PACK_HOUSES) && !id.startsWith('decor_')) expect(id in MODEL_REGISTRY, id).toBe(true);
    });

    it('leaves the Canyon its own ground and plants, with the pack’s landmarks', async () => {
        const { campSeasonSet } = await import('./camp-3d-season');
        const set = campSeasonSet('canyon', null);
        expect(set.biome).toBe(campBiome('canyon'));
        expect(set.registry).toEqual(campRegistry());
        expect(set.registry['scenery_dead_tree'].path).toContain('camp/scenery_dead_tree.glb');
        expect(set.registry['scenery_boulder']).toBe(MODEL_REGISTRY.scenery_boulder);
        // The bank before its yard stands open: a tree there is left out, one beside it stays.
        const tree = (x: number, y: number) => ({ matrix: new THREE.Matrix4().setPosition(x / 32, 0, y / 32) });
        const placed = [[tree(860, 560), tree(334, 537)], [tree(1010, 555)]];
        const foliage = { dress: vi.fn(), world: { field: { worldPerPx: 1 / 32 } }, placed };
        const worn = vi.fn();
        await set.dress(foliage as unknown as CampFoliage, { load: async (_id, placeholder) => placeholder }, foliageUniforms(), worn);
        expect(placed.map(trees => trees.length)).toEqual([1, 0]);
        expect(foliage.dress).toHaveBeenCalledOnce();
        expect(worn).toHaveBeenCalledOnce();
    });

    it('gives Whiscash Pond its own props, and nowhere else', () => {
        const rows = pondRegistry('winter');
        expect(rows['scenery_boulder'].path).toContain('winter/scenery_boulder.glb');
        for (const { slot } of FISHING_3D.dressing.props) expect(rows[slot].path, slot).toContain(`pond/${slot}.glb`);
        expect(rows['crate']).toMatchObject({ scale: MODEL_REGISTRY.crate.scale, yOffset: MODEL_REGISTRY.crate.yOffset });
        expect(seasonRegistry('winter')['crate']).toBe(MODEL_REGISTRY.crate);
    });

    it('fits a tree into the one it takes over, its cards apart from its wood, each weighed for the wind', () => {
        const parts = new SeasonDress(seasonModel(), foliageUniforms()).tree('oak_0', bark(), leaves())!;
        const box = new THREE.Box3();
        for (const part of [parts.bark, parts.leaves]) {
            part.geometry.computeBoundingBox();
            box.union(part.geometry.boundingBox!);
            expect(part.geometry.getAttribute('sway').count).toBe(part.geometry.getAttribute('position').count);
        }
        expect(box.min.y).toBeCloseTo(0, 5);
        expect(box.max.y).toBeLessThanOrEqual(4.001);
        expect(box.max.x).toBeLessThanOrEqual(2.4001);
        expect((parts.leaves.material as THREE.Material).alphaTest).toBeGreaterThan(0);
        expect((parts.bark.material as THREE.Material).alphaTest).toBe(0);
    });

    it('stands a bare tree with an empty crown, and two materials of one plant as one draw’s groups', () => {
        const dress = new SeasonDress(seasonModel(), foliageUniforms());
        expect(dress.tree('oak_1', bark(), leaves())!.leaves.geometry.getAttribute('position').count).toBe(0);
        const bush = dress.cover('bush_0', new THREE.BoxGeometry(1, 1, 1), 'bush')!;
        expect(bush.geometry.groups).toHaveLength(2);
        expect(bush.material).toHaveLength(2);
        expect(dress.cover('bush_2', new THREE.BoxGeometry(), 'bush')).toBeNull();
    });

    it('keeps the camp’s own look when the file is missing', async () => {
        const foliage = { dress: vi.fn(), group: { parent: {}, visible: true } };
        const worn = vi.fn();
        const set = campSeasonSet('forest', 'spring');
        await set.dress(foliage as unknown as CampFoliage, { load: async (_id, placeholder) => placeholder }, foliageUniforms(), worn);
        expect(foliage.group.visible).toBe(true);
        expect(worn).toHaveBeenCalledOnce();
        expect(foliage.dress).not.toHaveBeenCalled();
        await set.dress(foliage as unknown as CampFoliage, { load: async () => seasonModel() }, foliageUniforms());
        expect(foliage.dress).toHaveBeenCalledOnce();
    });
});
