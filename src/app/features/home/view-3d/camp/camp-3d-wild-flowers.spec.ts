import { existsSync } from 'node:fs';
import { join } from 'node:path';
import * as THREE from 'three';
import { describe, expect, it, vi } from 'vitest';

import { readDistrictMap } from '../../../../core/scenes/district-kit/district-map';
import { campBiome } from '../../config/camp-biome.config';
import { CAMP_3D } from '../../config/camp-3d.config';
import { CAMP_3D_TERRAINS } from '../../../../shared/config/camp-3d-pilot.config';
import { FLOWER_SPECIES_DEFS } from '../../../../shared/config/flower-genetics';
import { flowerModelId, MODEL_REGISTRY, type ModelRow } from '../../../../shared/config/model-registry';
import { terrainFor, type TerrainId } from '../../../../shared/config/terrain-registry';
import { graphicsPreset, type GraphicsPreset } from '../../../../shared/lib/graphics/graphics-settings';
import { EXTERIOR_ID, exteriorSize } from '../../../../shared/lib/home-layout/placement';
import { readGrayPng } from '../../../../../testing/gray-png';
import { terrainMapJson } from '../../../../../testing/home-zone-maps';
import { friendPlotSigns } from '../../config/friend-plots';
import { yardOrigin } from '../../scenes/base-ground';
import { campGround, campPlotFacts } from '../../scenes/yard-camp-view';
import { BLADE_MAX_HEIGHT, CampBladeGrass } from './camp-3d-blade-grass';
import { clearOfKeepOut, hedgeSpecimens } from './camp-3d-foliage';
import { hedgePlants } from './camp-3d-hedge';
import { HEDGE_BUSH_REACH, SHRUB_REACH } from './camp-3d-foliage-geometry';
import { campCoverKeepOut, grassGround } from './camp-3d-grass';
import { lawnNoiseAt, lawnPatch, lawnTopAt } from './camp-3d-lawn-height';
import { foliageUniforms } from './camp-3d-materials';
import { campFlowerKeepOut, CampLazyWildFlowers, campWildFlowersShown, type CampWildFlowerDraws } from './camp-3d-wild-flower-host';
import { CampWildFlowers, scatterWildFlowers, singleKinds, wildFlowerParts } from './camp-3d-wild-flowers';
import { decodeCampHeightfield } from './camp-heightfield';
import { campWorld } from './camp-world';

/**
 * The camp's wild flowers as models (owner 2026-11-23): the rows each camp
 * lists, the Forest's real scatter on its own heightmap, ways off and stall
 * (a new player's yard), and the draws built from a file of the shipped
 * flowers' shape.
 *
 * The triangles are the PHONE tiers' as measured off the CDN on 2026-11-23
 * (`models/flower_<species>_bloom.phone.glb`, every primitive's index count
 * over three): `PHONE_TRIANGLES`. The fake models below carry exactly that
 * many, so the table is what the shipped files cost; `CampWildFlowers` counts
 * the files that land, so a heavier re-export is still held to the cap
 * (the last Forest test).
 */

const APP_ROOT = ['.', 'apps/pmd-online']
    .map(path => join(process.cwd(), path))
    .find(root => existsSync(join(root, 'public/maps/heightmaps')))!;

/** Each bloom's phone tier, triangles (CDN, 2026-11-23). */
const PHONE_TRIANGLES: Readonly<Record<string, number>> = {
    bellflower: 1197, cosmos: 1935, daisy: 1345, gracidea: 1194, hibiscus: 1312, hyacinth: 1255, lavender: 3154, lily: 1197,
    lotus: 1263, mum: 2131, orchid: 1197, pansy: 1357, poppy: 1198, rose: 1325, sunflower: 1199, tulip: 1319, windflower: 1380,
};

const PRESETS = ['software', 'low', 'medium', 'high', 'ultra'] as const satisfies readonly GraphicsPreset[];

/**
 * The Forest's wild flowers per preset: plants and triangles drawn, at the
 * phone tiers' counts. Before (2026-11-23, the procedural heads): 174, 696,
 * 1,044, 1,479 and 1,741 heads of 28 triangles (4,872 / 19,488 / 29,232 /
 * 41,412 / 48,748), two draws at every preset. Before the singles
 * (2026-11-23, 64 drifts of five kinds): 129, 191 and 227 plants at Medium,
 * High and Ultra (162,987 / 241,239 / 287,948 triangles), ten draws.
 */
const FOREST: Readonly<Record<(typeof PRESETS)[number], { readonly plants: number; readonly triangles: number }>> = {
    software: { plants: 0, triangles: 0 },
    low: { plants: 0, triangles: 0 },
    medium: { plants: 6, triangles: 7_546 },
    high: { plants: 6, triangles: 7_546 },
    ultra: { plants: 6, triangles: 7_546 },
};

/** A flower file's shape (`camp-3d-flower.ts`): a stem, and a head at its pivot of white petals and a centre in the stem's material. */
function flowerModel(triangles: number, petalsShare = 0.3): THREE.Group {
    const stemMaterial = new THREE.MeshStandardMaterial({ name: 'stem', map: new THREE.Texture() });
    const petalsMaterial = new THREE.MeshStandardMaterial({ name: 'petals', map: new THREE.Texture() });
    const soup = (n: number, y0: number, y1: number): THREE.BufferGeometry => {
        const position = new Float32Array(n * 9);
        for (let t = 0; t < n; t++) {
            for (let v = 0; v < 3; v++) {
                const a = ((t * 3 + v) / (n * 3)) * Math.PI * 2;
                position.set([Math.cos(a) * 0.1, y0 + ((y1 - y0) * (t * 3 + v)) / (n * 3), Math.sin(a) * 0.1], (t * 3 + v) * 3);
            }
        }
        const geometry = new THREE.BufferGeometry();
        geometry.setAttribute('position', new THREE.BufferAttribute(position, 3));
        geometry.computeVertexNormals();
        return geometry;
    };
    const petals = Math.round(triangles * petalsShare);
    const centre = Math.min(20, Math.floor((triangles - petals) / 2));
    const root = new THREE.Group();
    root.name = 'flower_test';
    root.add(new THREE.Mesh(soup(triangles - petals - centre, 0, 0.6), stemMaterial));
    const head = new THREE.Group();
    head.name = 'head';
    head.position.set(0.1, 0.6, 0);
    head.add(new THREE.Mesh(soup(petals, 0, 0.1), petalsMaterial), new THREE.Mesh(soup(centre, 0, 0.05), stemMaterial));
    root.add(head);
    // The library's root scales the file to the registry's size (0.5): the parts are measured off the tree as it stands.
    const placed = new THREE.Group();
    placed.add(root);
    placed.scale.setScalar(0.5);
    return placed;
}

/** A model source of the shipped files' triangles (times `heavier`); null for any id in `missing`. */
function phoneModels(heavier = 1, missing: readonly string[] = []) {
    return vi.fn(async (id: string) => {
        const species = id.replace(/^flower_/, '').replace(/_bloom$/, '');
        return missing.includes(species) ? null : flowerModel(PHONE_TRIANGLES[species] * heavier);
    });
}

/** A camp at full size, as the scene builds it: its facts, world and keep-outs, and its wild flowers scattered. */
function buildCamp(id: TerrainId) {
    const field = decodeCampHeightfield(readGrayPng(join(APP_ROOT, `public/maps/heightmaps/${id}.png`)));
    const ground = campGround(terrainFor(id), readDistrictMap(terrainMapJson(id)))!;
    const size = exteriorSize(0);
    const facts = campPlotFacts(ground, { origin: yardOrigin(ground.door, 0, size), size, room: { id: EXTERIOR_ID, ...size, placed: [] }, dressing: [] }, null);
    const biome = campBiome(id);
    const world = campWorld(field, facts, biome.world);
    const keepOut = campCoverKeepOut(facts, world);
    const clear = campFlowerKeepOut(facts, field.worldPerPx, biome.cover.hedges);
    const plants = biome.cover.wildFlowers
        ? scatterWildFlowers(world, biome.cover.wildFlowers, { seed: id, keepOut, clear, lawn: biome.grass.blades })
        : [];
    return { biome, facts, field, world, keepOut, clear, plants };
}

const triangleCount = (geometry: THREE.BufferGeometry) => geometry.index!.count / 3;

describe('the camps\' wild flower rows', () => {
    it('lists two to four kinds a camp, each a shipped bloom in MODEL_REGISTRY, in colours its species wears', () => {
        const registry: Readonly<Record<string, ModelRow>> = MODEL_REGISTRY;
        let camps = 0;
        for (const id of CAMP_3D_TERRAINS) {
            const wild = campBiome(id).cover.wildFlowers;
            if (!wild) continue;
            camps++;
            const kinds = [...wild.meadow, ...wild.water, ...(wild.shore ?? [])];
            // A few singles show few kinds (owner 2026-11-23): two to four, never past what `worldCalls` counts.
            expect(kinds.length, id).toBeGreaterThanOrEqual(2);
            expect(kinds.length, id).toBeLessThanOrEqual(4);
            expect(kinds.length, id).toBeLessThanOrEqual(CAMP_3D.wildFlowers.maxKinds);
            // As many singles of a group as it lists kinds at least, so every kind has a plant.
            const { singles, shoreSingles, waterSingles } = { ...CAMP_3D.wildFlowers, ...wild.scatter };
            expect(singles, id).toBeGreaterThanOrEqual(wild.meadow.length);
            if (wild.shore?.length) expect(shoreSingles, id).toBeGreaterThanOrEqual(wild.shore.length);
            if (wild.water.length) expect(waterSingles, id).toBeGreaterThanOrEqual(wild.water.length);
            expect(new Set(kinds.map(kind => kind.species)).size, id).toBe(kinds.length);
            for (const kind of kinds) {
                const model = flowerModelId(kind.species, 'bloom');
                expect(registry[model]?.status, `${id}: ${model}`).toBe('shipped');
                expect(registry[model]?.tiered, `${id}: ${model}`).toBe(true);
                expect(kind.weight, `${id}: ${kind.species}`).toBeGreaterThan(0);
                expect(kind.colours.length, `${id}: ${kind.species}`).toBeGreaterThan(0);
                for (const colour of kind.colours) expect(FLOWER_SPECIES_DEFS[kind.species].colours, `${id}: ${kind.species}`).toContain(colour);
                expect(PHONE_TRIANGLES[kind.species], `${kind.species}: its phone tier measured`).toBeGreaterThan(0);
            }
            // The lotus floats, and only it.
            expect([...wild.meadow, ...(wild.shore ?? [])].map(kind => kind.species), id).not.toContain('lotus');
            for (const kind of wild.water) expect(kind.species, id).toBe('lotus');
            // A camp lists water kinds only where it has water to float them on.
            if (wild.water.length || wild.shore?.length) expect(campBiome(id).world.hasPond || campBiome(id).world.pools.length > 0, id).toBe(true);
        }
        // Every pilot camp grows them but the Snow, which stays bare.
        expect(CAMP_3D_TERRAINS.filter(id => !campBiome(id).cover.wildFlowers)).toEqual(['snow']);
        expect(camps).toBe(CAMP_3D_TERRAINS.length - 1);
    });

    it('shows from the lawn\'s own density', () => {
        expect(CAMP_3D.wildFlowers.fromDensity).toBe(CAMP_3D.grass.fromDensity);
        expect(campWildFlowersShown(graphicsPreset('low'))).toBe(false);
        expect(campWildFlowersShown(graphicsPreset('software'))).toBe(false);
        for (const preset of ['medium', 'high', 'ultra'] as const) expect(campWildFlowersShown(graphicsPreset(preset)), preset).toBe(true);
    });
});

describe('the Forest\'s wild flowers, full size', () => {
    const camp = buildCamp('forest');
    const { plants, world, keepOut } = camp;

    it('scatters six singles, five on the lawn and one lotus, every kind of its row among them', () => {
        expect(plants).toHaveLength(6);
        expect(plants.filter(plant => !plant.floating)).toHaveLength(CAMP_3D.wildFlowers.singles);
        expect(plants.filter(plant => plant.floating)).toHaveLength(CAMP_3D.wildFlowers.waterSingles);
        expect(plants.map(plant => plant.order)).toEqual(plants.map((_, i) => i));
        const wild = camp.biome.cover.wildFlowers!;
        expect(new Set(plants.map(plant => plant.species))).toEqual(new Set([...wild.meadow, ...wild.water].map(kind => kind.species)));
    });

    it('stands every plant alone, a few units from any other, most of the lawn\'s in the camp', () => {
        const { spacing, offEdge } = CAMP_3D.wildFlowers;
        expect(spacing).toBeGreaterThanOrEqual(3);
        for (const a of plants) {
            for (const b of plants) if (a !== b) expect(Math.hypot(a.x - b.x, a.z - b.z), `${a.species} and ${b.species}`).toBeGreaterThanOrEqual(spacing);
        }
        // More of them in the camp the camera opens on than its share of the ground they may grow on.
        const { camp } = world;
        const meadow = plants.filter(p => !p.floating);
        const campShare = ((camp.x1 - camp.x0) * (camp.z1 - camp.z0)) / ((camp.x1 - camp.x0 + 2 * offEdge) * (camp.z1 - camp.z0 + 2 * offEdge));
        const inCamp = meadow.filter(p => world.campDistance(p.x, p.z) === 0).length / meadow.length;
        expect(inCamp).toBeGreaterThan(campShare);
    });

    it('stands no flower on a sign, a slot sign, the stall, a walk-up point or the arrival spot, with room to spare', () => {
        const { stationClear } = CAMP_3D.wildFlowers;
        const k = camp.field.worldPerPx;
        // The facts carry the map's walk-up points and the walker's arrival spot.
        expect(camp.facts.stations).toContainEqual({ x: 350, y: 304 });
        // Its friend-plot slots' signs among them, whichever source read the facts.
        const lots = friendPlotSigns('forest');
        expect(lots.length).toBeGreaterThan(0);
        for (const lot of lots) expect(camp.facts.stations).toContainEqual({ x: lot.x, y: lot.y });
        const points = [...camp.facts.stations!, camp.facts.sign!, camp.facts.wares!];
        for (const plant of plants) {
            for (const point of points) {
                const d = Math.hypot(plant.x - point.x * k, plant.z - point.y * k);
                if (d < stationClear) expect.fail(`${plant.species} at ${plant.x.toFixed(2)},${plant.z.toFixed(2)} stands ${d.toFixed(2)} from (${point.x},${point.y})`);
            }
            for (const circle of camp.clear) expect(Math.hypot(plant.x - circle.x, plant.z - circle.z)).toBeGreaterThanOrEqual(circle.r);
        }
        // A sign's half-width (the crossroads model's is 0.88), a bloom's and a margin.
        expect(stationClear).toBeGreaterThan(0.88 + CAMP_3D.wildFlowers.height.min / 2);
        expect(camp.clear).toHaveLength(points.length + camp.facts.exits!.length);
    });

    it('stands every meadow bloom over the lawn where it grows: over its tallest blade there, out of the tall wisps', () => {
        const { clearance, wisps } = CAMP_3D.wildFlowers;
        const look = camp.biome.grass.blades;
        for (const plant of plants.filter(p => !p.floating)) {
            const at = `${plant.species} at ${plant.x.toFixed(2)},${plant.z.toFixed(2)}`;
            expect(plant.size, at).toBeGreaterThanOrEqual(lawnTopAt(world.centre, plant.x, plant.z, look) + clearance - 1e-9);
            expect(lawnPatch(lawnNoiseAt(world.centre, plant.x, plant.z)[1]).wisps, at).toBeLessThanOrEqual(wisps);
        }
        // No height the lawn could grow is under a bloom by rule alone: the byte's top is far over every bloom.
        expect(BLADE_MAX_HEIGHT).toBeGreaterThan(CAMP_3D.wildFlowers.height.min + CAMP_3D.wildFlowers.height.spread);
    });

    it('clears every real blade of the Forest\'s lawn round each bloom at Ultra, seed stalks aside', () => {
        const grass = new CampBladeGrass(world, foliageUniforms(), { seed: 'forest', share: camp.biome.grass.share, keepOut, look: camp.biome.grass.blades });
        grass.applyGraphics(graphicsPreset('ultra'));
        const { root, shape, kind, count } = grass.scatter;
        const near = 0.4;
        let checked = 0;
        for (const plant of plants.filter(p => !p.floating)) {
            for (let i = 0; i < count; i++) {
                const dx = root[i * 4] - plant.x;
                const dz = root[i * 4 + 2] - plant.z;
                if (Math.abs(dx) > near || Math.abs(dz) > near || Math.hypot(dx, dz) > near || kind[i * 4 + 2]) continue;
                checked++;
                const blade = (shape[i * 4 + 1] / 255) * BLADE_MAX_HEIGHT;
                if (blade >= plant.size) expect.fail(`a ${blade.toFixed(3)} blade overtops the ${plant.size.toFixed(3)} ${plant.species} at ${plant.x.toFixed(2)},${plant.z.toFixed(2)}`);
            }
        }
        expect(checked).toBeGreaterThan(500);
        grass.dispose();
    }, 60_000);

    it('grows every meadow bloom on the lawn, off every keep-out and path, near the camp, over the blades', () => {
        const { offEdge, height } = CAMP_3D.wildFlowers;
        for (const plant of plants.filter(p => !p.floating)) {
            const at = `${plant.species} at ${plant.x.toFixed(2)},${plant.z.toFixed(2)}`;
            expect(grassGround(world, plant.x, plant.z), at).toBe(true);
            expect(clearOfKeepOut(keepOut, plant.x, plant.z), at).toBe(true);
            expect(world.dirtWeight(plant.x, plant.z), at).toBeLessThan(0.25);
            expect(world.campDistance(plant.x, plant.z), at).toBeLessThanOrEqual(offEdge);
            expect(plant.size, at).toBeGreaterThanOrEqual(height.min);
            // Its rolled height, or raised to clear the lawn there.
            const lawnTop = lawnTopAt(world.centre, plant.x, plant.z, camp.biome.grass.blades) + CAMP_3D.wildFlowers.clearance;
            expect(plant.size, at).toBeLessThanOrEqual(Math.max(height.min + height.spread, lawnTop) + 1e-9);
            expect(plant.y, at).toBeCloseTo(world.heightAt(plant.x, plant.z), 1);
        }
    });

    it('floats the lotus, and only the lotus, in the pond\'s shallows', () => {
        const floating = plants.filter(plant => plant.floating);
        expect(floating).toHaveLength(1);
        const { depth } = CAMP_3D.wildFlowers;
        for (const plant of floating) {
            expect(plant.species).toBe('lotus');
            const body = world.waters.find(water => plant.x >= water.rect.x && plant.x <= water.rect.x + water.rect.w
                && plant.z >= water.rect.z && plant.z <= water.rect.z + water.rect.h)!;
            expect(body).toBeDefined();
            const under = body.waterY - world.heightAt(plant.x, plant.z);
            expect(under).toBeGreaterThanOrEqual(depth.min);
            expect(under).toBeLessThanOrEqual(depth.max);
            expect(plant.y).toBeGreaterThan(body.waterY);
            expect(plant.y).toBeLessThan(body.waterY + 0.02);
        }
        for (const plant of plants.filter(p => p.species === 'lotus')) expect(plant.floating).toBe(true);
    });

    it('draws the table\'s plants and triangles at every preset: none at Low or on the software row, never past the cap', async () => {
        const load = phoneModels();
        const flowers = new CampWildFlowers(plants, foliageUniforms(), load);
        await flowers.ready;
        const kinds = new Set(plants.map(plant => plant.species)).size;
        expect(load).toHaveBeenCalledTimes(kinds);
        for (const preset of PRESETS) {
            const settings = graphicsPreset(preset);
            flowers.applyGraphics(settings);
            expect({ plants: flowers.count, triangles: flowers.triangles }, preset).toEqual(FOREST[preset]);
            expect(flowers.triangles, preset).toBeLessThanOrEqual(CAMP_3D.wildFlowers.triangleBudget);
            // Two draws a kind (petals, stem), none past what it draws, every one off the shadow map.
            const drawn = flowers.meshes.filter(mesh => mesh.visible);
            expect(drawn.length, preset).toBe(flowers.count > 0 ? 2 * kinds : 0);
            for (const mesh of flowers.meshes) expect(mesh.castShadow).toBe(false);
            const counted = drawn.reduce((sum, mesh) => sum + (mesh as THREE.InstancedMesh).count * triangleCount(mesh.geometry), 0);
            expect(counted, preset).toBe(flowers.triangles);
        }
        flowers.dispose();
    });

    it('draws the same singles at every setting that shows them: a few plants are never thinned', async () => {
        const flowers = new CampWildFlowers(plants, foliageUniforms(), phoneModels());
        await flowers.ready;
        const drawn = (preset: GraphicsPreset) => {
            flowers.applyGraphics(graphicsPreset(preset));
            return flowers.meshes.filter(mesh => mesh.name.endsWith(':petals')).flatMap(mesh => {
                const m = new THREE.Matrix4();
                const at = new THREE.Vector3();
                return Array.from({ length: (mesh as THREE.InstancedMesh).count }, (_, i) => {
                    (mesh as THREE.InstancedMesh).getMatrixAt(i, m);
                    return at.setFromMatrixPosition(m).toArray().map(v => v.toFixed(4)).join(',');
                });
            });
        };
        const ultra = drawn('ultra');
        expect(ultra).toHaveLength(plants.length);
        expect(drawn('medium')).toEqual(ultra);
        expect(drawn('high')).toEqual(ultra);
        flowers.dispose();
    });

    it('hides a flower a standing scenery model takes, and gives it back when the model goes', async () => {
        const flowers = new CampWildFlowers(plants, foliageUniforms(), phoneModels());
        await flowers.ready;
        flowers.applyGraphics(graphicsPreset('ultra'));
        const all = flowers.count;
        const first = plants[0];
        const circle = { x: first.x, z: first.z, r: CAMP_3D.wildFlowers.spacing / 2 };
        flowers.setKeepOut([circle]);
        expect(flowers.count).toBe(all - 1);
        const m = new THREE.Matrix4();
        const at = new THREE.Vector3();
        for (const mesh of flowers.meshes as THREE.InstancedMesh[]) {
            for (let i = 0; i < mesh.count; i++) {
                mesh.getMatrixAt(i, m);
                at.setFromMatrixPosition(m);
                expect(Math.hypot(at.x - circle.x, at.z - circle.z)).toBeGreaterThanOrEqual(circle.r);
            }
        }
        flowers.setKeepOut([]);
        expect(flowers.count).toBe(all);
        flowers.dispose();
    });

    it('grows the same flowers from the same camp, every build', async () => {
        const again = buildCamp('forest');
        expect(again.plants).toEqual(plants);
        const a = new CampWildFlowers(plants, foliageUniforms(), phoneModels());
        const b = new CampWildFlowers(again.plants, foliageUniforms(), phoneModels());
        await Promise.all([a.ready, b.ready]);
        a.applyGraphics(graphicsPreset('high'));
        b.applyGraphics(graphicsPreset('high'));
        const matrices = (flowers: CampWildFlowers) => (flowers.meshes as THREE.InstancedMesh[])
            .map(mesh => [mesh.name, Array.from(mesh.instanceMatrix.array.slice(0, mesh.count * 16))]);
        expect(matrices(b)).toEqual(matrices(a));
        a.dispose();
        b.dispose();
    });

    it('drops singles to stay under the setting\'s triangles when a file weighs more than the phone tier did', async () => {
        const flowers = new CampWildFlowers(plants, foliageUniforms(), phoneModels(3));
        await flowers.ready;
        for (const preset of ['medium', 'high', 'ultra'] as const) {
            const settings = graphicsPreset(preset);
            flowers.applyGraphics(settings);
            expect(flowers.count, preset).toBeGreaterThan(0);
            expect(flowers.count, preset).toBeLessThan(FOREST[preset].plants);
            expect(flowers.triangles, preset).toBeLessThanOrEqual(CAMP_3D.wildFlowers.triangleBudget);
        }
        flowers.dispose();
    });

    it('draws nothing for a kind whose model never lands: no stand-in in its place', async () => {
        const flowers = new CampWildFlowers(plants, foliageUniforms(), phoneModels(1, ['poppy']));
        await flowers.ready;
        flowers.applyGraphics(graphicsPreset('ultra'));
        expect(flowers.meshes.map(mesh => mesh.name).some(name => name.includes('poppy'))).toBe(false);
        expect(flowers.count).toBe(FOREST.ultra.plants - plants.filter(plant => plant.species === 'poppy').length);
        expect(flowers.modelObjects()).toHaveLength(new Set(plants.map(plant => plant.species)).size - 1);
        flowers.dispose();
    });
});

/**
 * Every camp's wild flowers per preset, at the phone tiers' counts. Before
 * (2026-11-23, the procedural heads of 28 triangles, two draws at every
 * preset), heads per preset software / low / medium / high / ultra: Garden
 * 170 / 681 / 1,022 / 1,448 / 1,704 (4,760 / 19,068 / 28,616 / 40,544 /
 * 47,712 triangles); Spring 29 / 116 / 174 / 246 / 290 (812 / 3,248 /
 * 4,872 / 6,888 / 8,120); Cliff 52 / 210 / 315 / 446 / 525 (1,456 /
 * 5,880 / 8,820 / 12,488 / 14,700); Cave Stop 13 / 54 / 82 / 116 / 137
 * (364 / 1,512 / 2,296 / 3,248 / 3,836); Canyon 51 / 205 / 308 / 436 / 514
 * (1,428 / 5,740 / 8,624 / 12,208 / 14,392). Then the drifts (2026-11-23,
 * the bloom models), plants at Medium / High / Ultra: Garden 130 / 180 /
 * 214 (178,074 / 244,678 / 292,256 triangles); Spring 104 / 145 / 172
 * (127,426 / 178,151 / 211,588); Cliff 60 / 84 / 98 (126,605 / 175,592 /
 * 209,996); Cave Stop 17 / 25 / 29 (20,349 / 29,925 / 34,713); Canyon 28 /
 * 41 / 45 (40,088 / 60,327 / 65,120). Now the singles (2026-11-24). The
 * Snow grew none and grows none.
 */
const CAMPS: Readonly<Partial<Record<TerrainId, Readonly<Record<(typeof PRESETS)[number], { readonly plants: number; readonly triangles: number }>>>>> = {
    forest: FOREST,
    garden: {
        software: { plants: 0, triangles: 0 },
        low: { plants: 0, triangles: 0 },
        medium: { plants: 6, triangles: 7_932 },
        high: { plants: 6, triangles: 7_932 },
        ultra: { plants: 6, triangles: 7_932 },
    },
    spring: {
        software: { plants: 0, triangles: 0 },
        low: { plants: 0, triangles: 0 },
        medium: { plants: 5, triangles: 6_167 },
        high: { plants: 5, triangles: 6_167 },
        ultra: { plants: 5, triangles: 6_167 },
    },
    cliff: {
        software: { plants: 0, triangles: 0 },
        low: { plants: 0, triangles: 0 },
        medium: { plants: 4, triangles: 9_068 },
        high: { plants: 4, triangles: 9_068 },
        ultra: { plants: 4, triangles: 9_068 },
    },
    cavestop: {
        software: { plants: 0, triangles: 0 },
        low: { plants: 0, triangles: 0 },
        medium: { plants: 3, triangles: 3_591 },
        high: { plants: 3, triangles: 3_591 },
        ultra: { plants: 3, triangles: 3_591 },
    },
    canyon: {
        software: { plants: 0, triangles: 0 },
        low: { plants: 0, triangles: 0 },
        medium: { plants: 4, triangles: 4_794 },
        high: { plants: 4, triangles: 4_794 },
        ultra: { plants: 4, triangles: 4_794 },
    },
};

/** Each camp's singles: on the lawn (meadow and shore) and afloat (owner 2026-11-23: "a few singles"). */
const SINGLES: Readonly<Partial<Record<TerrainId, { readonly lawn: number; readonly water: number }>>> = {
    forest: { lawn: 5, water: 1 },
    garden: { lawn: 6, water: 0 },
    spring: { lawn: 4, water: 1 },
    cliff: { lawn: 4, water: 0 },
    cavestop: { lawn: 3, water: 0 },
    canyon: { lawn: 4, water: 0 },
};

describe.each(CAMP_3D_TERRAINS.filter(id => campBiome(id).cover.wildFlowers))('the %s camp\'s wild flowers, full size', id => {
    const camp = buildCamp(id);
    const { plants, world, keepOut } = camp;
    const wild = camp.biome.cover.wildFlowers!;
    const kinds = [...wild.meadow, ...wild.water, ...(wild.shore ?? [])];

    it('grows a few singles, a water kind one or two at most, each alone, a few units from any other', () => {
        expect({
            lawn: plants.filter(plant => !plant.floating).length, water: plants.filter(plant => plant.floating).length,
        }).toEqual(SINGLES[id]);
        expect(plants.filter(plant => plant.floating).length).toBeLessThanOrEqual(2);
        expect(plants.map(plant => plant.order)).toEqual(plants.map((_, i) => i));
        const { spacing } = CAMP_3D.wildFlowers;
        for (const a of plants) {
            for (const b of plants) if (a !== b) expect(Math.hypot(a.x - b.x, a.z - b.z), `${a.species} and ${b.species}`).toBeGreaterThanOrEqual(spacing);
        }
    });

    it('grows every kind of its row, each plant on the lawn off every keep-out, sign and hedge', () => {
        expect(new Set(plants.map(plant => plant.species))).toEqual(new Set(kinds.map(kind => kind.species)));
        const k = camp.field.worldPerPx;
        const points = [...camp.facts.stations!, camp.facts.sign!, camp.facts.wares!];
        for (const plant of plants) {
            const at = `${plant.species} at ${plant.x.toFixed(2)},${plant.z.toFixed(2)}`;
            expect(clearOfKeepOut(keepOut, plant.x, plant.z), at).toBe(true);
            for (const circle of camp.clear) expect(Math.hypot(plant.x - circle.x, plant.z - circle.z), at).toBeGreaterThanOrEqual(circle.r);
            for (const point of points) expect(Math.hypot(plant.x - point.x * k, plant.z - point.y * k), at).toBeGreaterThanOrEqual(CAMP_3D.wildFlowers.stationClear);
            if (plant.floating) continue;
            expect(grassGround(world, plant.x, plant.z), at).toBe(true);
            expect(world.riverCutAt(plant.x, plant.z), at).toBe(0);
            expect(plant.size, at).toBeGreaterThanOrEqual(lawnTopAt(world.centre, plant.x, plant.z, camp.biome.grass.blades) + CAMP_3D.wildFlowers.clearance - 1e-9);
        }
        // No bloom in a hedge row's plant or a meadow's specimen shrub: past its reach and a margin.
        for (const { x, z, s } of hedgePlants(camp.biome.cover.hedges ?? [], k)) {
            for (const plant of plants) expect(Math.hypot(plant.x - x, plant.z - z)).toBeGreaterThan(HEDGE_BUSH_REACH * s);
        }
        for (const { x, z, s, kind } of hedgeSpecimens(camp.biome.cover.hedges ?? [], k)) {
            for (const plant of plants) expect(Math.hypot(plant.x - x, plant.z - z)).toBeGreaterThan(SHRUB_REACH[kind] * s);
        }
    });

    it('stands no bloom in the water but the floating kinds, and those only in the shallows', () => {
        const waterKinds = new Set(wild.water.map(kind => kind.species));
        for (const plant of plants) {
            const body = world.waters.find(water => plant.x >= water.rect.x && plant.x <= water.rect.x + water.rect.w
                && plant.z >= water.rect.z && plant.z <= water.rect.z + water.rect.h);
            const under = body ? body.waterY - world.heightAt(plant.x, plant.z) : -Infinity;
            expect(plant.floating, plant.species).toBe(waterKinds.has(plant.species));
            if (plant.floating) {
                expect(under).toBeGreaterThanOrEqual(CAMP_3D.wildFlowers.depth.min);
                expect(under).toBeLessThanOrEqual(CAMP_3D.wildFlowers.depth.max);
            } else {
                expect(under, `${plant.species} at ${plant.x.toFixed(2)},${plant.z.toFixed(2)}`).toBeLessThan(0);
            }
        }
    });

    it('stands its shore kinds on the dry lawn at the water\'s edge, where it has them', () => {
        const shore = new Set((wild.shore ?? []).map(kind => kind.species));
        const mine = plants.filter(plant => shore.has(plant.species));
        expect(mine.length > 0, id).toBe(shore.size > 0);
        const wet = (x: number, z: number) => world.waters.some(body => x >= body.rect.x && x <= body.rect.x + body.rect.w
            && z >= body.rect.z && z <= body.rect.z + body.rect.h && world.heightAt(x, z) < body.waterY);
        const { shoreWithin } = CAMP_3D.wildFlowers;
        for (const plant of mine) {
            expect(wet(plant.x, plant.z)).toBe(false);
            const near = Array.from({ length: 32 * 4 }, (_, i) => [((i % 32) / 32) * Math.PI * 2, (shoreWithin * (1 + Math.floor(i / 32))) / 4])
                .some(([a, d]) => wet(plant.x + Math.cos(a) * d, plant.z + Math.sin(a) * d));
            expect(near, `${plant.species} at ${plant.x.toFixed(2)},${plant.z.toFixed(2)}`).toBe(true);
        }
    });

    it('keeps its meadow to its painted beds, where it has them', () => {
        if (!wild.areas) return;
        const k = camp.field.worldPerPx;
        for (const plant of plants.filter(p => !p.floating && !wild.shore?.some(kind => kind.species === p.species))) {
            const [x, y] = [plant.x / k, plant.z / k];
            expect(wild.areas.some(r => x >= r.x && x <= r.x + r.w && y >= r.y && y <= r.y + r.h), `(${x.toFixed(0)},${y.toFixed(0)})`).toBe(true);
        }
    });

    it('draws its table\'s plants and triangles at every preset, two draws a kind, none at Low or on the software row, never past the cap', async () => {
        const table = CAMPS[id];
        expect(table, `${id}: a row in CAMPS`).toBeDefined();
        const flowers = new CampWildFlowers(plants, foliageUniforms(), phoneModels());
        await flowers.ready;
        for (const preset of PRESETS) {
            const settings = graphicsPreset(preset);
            flowers.applyGraphics(settings);
            expect({ plants: flowers.count, triangles: flowers.triangles }, preset).toEqual(table![preset]);
            expect(flowers.triangles, preset).toBeLessThanOrEqual(CAMP_3D.wildFlowers.triangleBudget);
            expect(flowers.meshes.filter(mesh => mesh.visible).length, preset).toBe(flowers.count > 0 ? 2 * kinds.length : 0);
        }
        flowers.dispose();
    });
});

describe('singleKinds', () => {
    const kinds = [
        { species: 'tulip', colours: ['red'], weight: 3 },
        { species: 'rose', colours: ['red'], weight: 1 },
        { species: 'pansy', colours: ['blue'], weight: 2 },
    ] as const;

    it('gives every kind one first, in the row\'s order, then the rest by weight', () => {
        expect(singleKinds(kinds, 2).map(kind => kind.species)).toEqual(['tulip', 'rose']);
        const nine = singleKinds(kinds, 9).map(kind => kind.species);
        expect(nine.slice(0, 3)).toEqual(['tulip', 'rose', 'pansy']);
        // The six after the first three by weight, 3 : 1 : 2.
        const rest = nine.slice(3);
        expect([rest.filter(s => s === 'tulip').length, rest.filter(s => s === 'rose').length, rest.filter(s => s === 'pansy').length]).toEqual([3, 1, 2]);
        expect(singleKinds(kinds, 0)).toEqual([]);
        expect(singleKinds([], 3)).toEqual([]);
    });
});

describe('wildFlowerParts', () => {
    it('bakes a model into one part a material, its foot at the origin and one unit tall, swaying from the foot up', () => {
        const model = flowerModel(400);
        const built = wildFlowerParts(model, false)!;
        expect(built.parts.map(part => [part.source.name, part.petals])).toEqual([['stem', false], ['petals', true]]);
        expect(built.triangles).toBe(400);
        const box = new THREE.Box3();
        for (const part of built.parts) {
            part.geometry.computeBoundingBox();
            box.union(part.geometry.boundingBox!);
            expect(Object.keys(part.geometry.attributes).sort()).toEqual(['normal', 'position', 'sway', 'uv']);
        }
        expect(box.min.y).toBeCloseTo(0, 6);
        expect(box.max.y).toBeCloseTo(1, 6);
        // The head's petals stand where the head's node put them: over the stem, off its axis.
        const petals = built.parts.find(part => part.petals)!.geometry;
        petals.computeBoundingBox();
        expect(petals.boundingBox!.min.y).toBeGreaterThan(0.8);
        // The head's node stands 0.1 off the stem of a plant 0.7 tall: a seventh of its height, fitted.
        expect((petals.boundingBox!.min.x + petals.boundingBox!.max.x) / 2).toBeCloseTo(0.1 / 0.7, 3);
        // The wind's weight: none at the foot, all at the top.
        const sway = built.parts.flatMap(part => Array.from(part.geometry.getAttribute('sway').array as Float32Array));
        expect(Math.min(...sway)).toBeCloseTo(0, 6);
        expect(Math.max(...sway)).toBeCloseTo(1, 6);
    });

    it('fits a floating bloom by its width, riding still', () => {
        const built = wildFlowerParts(flowerModel(200), true)!;
        const box = new THREE.Box3();
        for (const part of built.parts) box.union(new THREE.Box3().setFromBufferAttribute(part.geometry.getAttribute('position') as THREE.BufferAttribute));
        expect(Math.max(box.max.x - box.min.x, box.max.z - box.min.z)).toBeCloseTo(1, 6);
        for (const part of built.parts) expect(Math.max(...(part.geometry.getAttribute('sway').array as Float32Array))).toBe(0);
    });

    it('is null for a model with no mesh', () => {
        expect(wildFlowerParts(new THREE.Group(), false)).toBeNull();
    });
});

describe('CampLazyWildFlowers', () => {
    function draws() {
        return {
            group: new THREE.Group(), meshes: [], ready: Promise.resolve(), count: 3, triangles: 30,
            applyGraphics: vi.fn<CampWildFlowerDraws['applyGraphics']>(),
            setKeepOut: vi.fn<CampWildFlowerDraws['setKeepOut']>(),
            modelObjects: () => [],
            dispose: vi.fn<CampWildFlowerDraws['dispose']>(),
        } satisfies CampWildFlowerDraws;
    }

    it('asks for its chunk the first time a setting shows the flowers, and hands it every setting and keep-out since', async () => {
        const chunk = draws();
        const load = vi.fn(async () => chunk);
        const lazy = new CampLazyWildFlowers(load);
        lazy.setKeepOut([{ x: 1, z: 2, r: 3 }]);
        lazy.applyGraphics(graphicsPreset('low'));
        await lazy.ready;
        expect(load).not.toHaveBeenCalled();
        expect(lazy.count).toBe(0);
        lazy.applyGraphics(graphicsPreset('medium'));
        lazy.applyGraphics(graphicsPreset('high'));
        await lazy.ready;
        expect(load).toHaveBeenCalledTimes(1);
        expect(chunk.setKeepOut).toHaveBeenCalledWith([{ x: 1, z: 2, r: 3 }]);
        expect(chunk.applyGraphics).toHaveBeenLastCalledWith(graphicsPreset('high'));
        expect(lazy.group.children).toContain(chunk.group);
        expect([lazy.count, lazy.triangles]).toEqual([3, 30]);
        lazy.dispose();
        expect(chunk.dispose).toHaveBeenCalledTimes(1);
    });

    it('frees a chunk that lands after it was disposed, and asks again after a chunk that failed', async () => {
        const chunk = draws();
        let land!: (value: CampWildFlowerDraws) => void;
        const late = new CampLazyWildFlowers(() => new Promise(resolve => {
            land = resolve;
        }));
        late.applyGraphics(graphicsPreset('high'));
        const ready = late.ready;
        late.dispose();
        land(chunk);
        await ready;
        expect(chunk.dispose).toHaveBeenCalledTimes(1);
        expect(late.group.children).toEqual([]);

        const load = vi.fn().mockRejectedValueOnce(new Error('offline')).mockResolvedValue(draws());
        const flaky = new CampLazyWildFlowers(load);
        flaky.applyGraphics(graphicsPreset('high'));
        await flaky.ready;
        expect(flaky.count).toBe(0);
        flaky.applyGraphics(graphicsPreset('high'));
        await flaky.ready;
        expect(load).toHaveBeenCalledTimes(2);
        expect(flaky.count).toBe(3);
        flaky.dispose();
    });
});
