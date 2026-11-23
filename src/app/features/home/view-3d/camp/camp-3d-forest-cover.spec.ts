import { existsSync } from 'node:fs';
import { join } from 'node:path';
import * as THREE from 'three';
import { describe, expect, it } from 'vitest';

import { readDistrictMap } from '../../../../core/scenes/district-kit/district-map';
import { campBiome } from '../../config/camp-biome.config';
import { CAMP_3D } from '../../config/camp-3d.config';
import { WARES_STALL_BOX, WARES_STALL_MODEL_DY } from '../../config/wares-stall';
import { terrainFor } from '../../../../shared/config/terrain-registry';
import { GRAPHICS_PRESET_ORDER, graphicsPreset } from '../../../../shared/lib/graphics/graphics-settings';
import { EXTERIOR_ID, exteriorSize } from '../../../../shared/lib/home-layout/placement';
import { readGrayPng } from '../../../../../testing/gray-png';
import { terrainMapJson } from '../../../../../testing/home-zone-maps';
import { yardOrigin } from '../../scenes/base-ground';
import { campGround } from '../../scenes/yard-camp-view';
import { CampFoliage, clearOfKeepOut } from './camp-3d-foliage';
import { CampGrass, campCoverKeepOut } from './camp-3d-grass';
import { foliageUniforms } from './camp-3d-materials';
import { decodeCampHeightfield } from './camp-heightfield';
import { campWorld } from './camp-world';

/**
 * The Forest camp's own ground (owner 2026-11-21: denser grass, more
 * variance in the shrubbery), at full size: its heightmap, its map's ways
 * off and Sudowoodo's stall, a new player's yard. The caps per preset are
 * the lawn before it (18,000 tufts of 96 triangles, none at Low), and no
 * tuft or shrub stands in a keep-out.
 */

const APP_ROOT = ['.', 'apps/pmd-online']
    .map(path => join(process.cwd(), path))
    .find(root => existsSync(join(root, 'public/maps/heightmaps')))!;
const FOREST = terrainFor('forest');
const field = decodeCampHeightfield(readGrayPng(join(APP_ROOT, 'public/maps/heightmaps/forest.png')));
const ground = campGround(FOREST, readDistrictMap(terrainMapJson('forest')))!;
const size = exteriorSize(0);
const facts = {
    yard: { id: EXTERIOR_ID, ...size, placed: [] },
    yardOrigin: yardOrigin(ground.door, 0, size),
    exits: ground.exits,
    wares: ground.wares,
};
const biome = campBiome('forest');
const world = campWorld(field, facts, biome.world);
const keepOut = campCoverKeepOut(facts, world);
/** The lawn before (2026-11-22): 18,000 tufts of one 96-triangle shape, drawn from Medium up. */
const BEFORE = { tufts: 18000, triangles: 96 };

describe('the Forest camp\'s grass and shrubs, full size', () => {
    const grass = new CampGrass(world, foliageUniforms(), { seed: 'forest', share: biome.grass.share, keepOut });
    const foliage = new CampFoliage(world, foliageUniforms(), { cover: 1, reach: 40 }, biome, [], { seed: 'forest', keepOut });

    it('keeps out a way off and Sudowoodo\'s stall on this map', () => {
        expect(ground.exits.length).toBeGreaterThan(0);
        expect(ground.wares).not.toBeNull();
        // The yard, every way off and the stall.
        expect(keepOut).toHaveLength(ground.exits.length + 2);
        const k = field.worldPerPx;
        const stall = ground.wares!;
        expect(clearOfKeepOut(keepOut, stall.x * k, (stall.y - WARES_STALL_MODEL_DY + WARES_STALL_BOX.dy + 1) * k)).toBe(false);
    });

    it('grows a denser lawn than before at Ultra, and never more grass triangles at any preset', () => {
        expect(grass.scattered).toBeGreaterThan(BEFORE.tufts);
        for (const preset of ['software', ...GRAPHICS_PRESET_ORDER] as const) {
            const settings = graphicsPreset(preset);
            grass.applyGraphics(settings);
            const before = settings.foliageDensity >= CAMP_3D.grass.fromDensity ? Math.floor(BEFORE.tufts * settings.foliageDensity) : 0;
            expect(grass.triangles, preset).toBeLessThanOrEqual(before * BEFORE.triangles);
            if (before === 0) expect(grass.count, preset).toBe(0);
            else expect(grass.count, preset).toBeGreaterThan(before);
        }
    });

    it('stands no tuft and no shrub in a keep-out: the yard\'s grid, a way off, the stall', () => {
        grass.applyGraphics(graphicsPreset('ultra'));
        foliage.applyGraphics(graphicsPreset('ultra'));
        const m = new THREE.Matrix4();
        const at = new THREE.Vector3();
        const meshes = [
            ...grass.meshes,
            ...foliage.group.children.filter((c): c is THREE.InstancedMesh => c instanceof THREE.InstancedMesh && c.name.startsWith('camp-3d-shrub:')),
        ];
        let checked = 0;
        for (const mesh of meshes) {
            for (let i = 0; i < mesh.count; i++) {
                mesh.getMatrixAt(i, m);
                at.setFromMatrixPosition(m);
                expect(clearOfKeepOut(keepOut, at.x, at.z), `${mesh.name} ${at.x},${at.z}`).toBe(true);
                checked++;
            }
        }
        expect(foliage.counts().shrubs).toBeGreaterThan(CAMP_3D.cover.bushes / 4);
        expect(checked).toBe(grass.count + foliage.counts().shrubs);
    });
});
