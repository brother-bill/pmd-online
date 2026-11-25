import { createHash } from 'node:crypto';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { hashString, mulberry32 } from '@singularity/pmd-contracts';
import * as THREE from 'three';
import { beforeAll, describe, expect, it } from 'vitest';

import { readDistrictMap } from '../../../../core/scenes/district-kit/district-map';
import { campBiome } from '../../config/camp-biome.config';
import { CAMP_3D } from '../../config/camp-3d.config';
import { WARES_STALL_BOX, WARES_STALL_MODEL_DY } from '../../config/wares-stall';
import { CAMP_3D_TERRAINS } from '../../../../shared/config/camp-3d-pilot.config';
import { terrainFor, type TerrainId } from '../../../../shared/config/terrain-registry';
import { graphicsPreset, type GraphicsPreset } from '../../../../shared/lib/graphics/graphics-settings';
import { EXTERIOR_ID, exteriorSize } from '../../../../shared/lib/home-layout/placement';
import { readGrayPng } from '../../../../../testing/gray-png';
import { terrainMapJson } from '../../../../../testing/home-zone-maps';
import { yardOrigin } from '../../scenes/base-ground';
import { campGround } from '../../scenes/yard-camp-view';
import { CampBladeGrass } from './camp-3d-blade-grass';
import { CampFoliage, clearOfKeepOut } from './camp-3d-foliage';
import { campCoverKeepOut, CampLazyLawn, grassGround } from './camp-3d-grass';
import { foliageUniforms } from './camp-3d-materials';
import { decodeCampHeightfield } from './camp-heightfield';
import { campWorld } from './camp-world';
import { CAMP_CROWNS } from './camp-3d-crowns';

/**
 * Every 3D camp's grass and shrubs on its own ground, at full size: its
 * heightmap, its map's ways off and Sudowoodo's stall, a new player's yard
 * (owner 2026-11-21: denser grass and more shrubbery in the Forest, then
 * "need to assess other places too"). Per camp and preset the table pins
 * the blades and shrubs drawn, and the rules hold them:
 *
 * - Low and the software row draw no more than they did before
 *   (`BEFORE`: no grass anywhere, and only the Forest's shrubs).
 * - From Medium up, the grass's triangles and the shrubs' together stay
 *   within the camp's old lawn: its share of 18,000 tufts of 96 triangles,
 *   the setting's density of them (`CAMP_3D.grass.triangleBudget` is the
 *   Forest's at Ultra). A camp that grew no lawn (the Snow) has the
 *   Forest's lawn as its cap, the budget every camp shares.
 * - No blade or shrub stands in a keep-out (the yard's grid, a way off,
 *   the stall); every blade and under-blade stands on grass ground (the
 *   exact `grassGround`: out of the pond and every pool, off the tree bank,
 *   the dirt and any drop) within the lawn's reach; and the same camp grows
 *   the same cover every build.
 *
 * Every camp with grass grows single blades (owner 2026-11-23,
 * `CampBladeGrass`), built here as the scene builds it, so its row counts
 * the blades (7 triangles each) and the short under-layer under them (3
 * each), two draws. The Snow grows none and has no lawn draw at all (its
 * tufts' three empty draws went with the tufts, 2026-11-23).
 */

const APP_ROOT = ['.', 'apps/pmd-online']
    .map(path => join(process.cwd(), path))
    .find(root => existsSync(join(root, 'public/maps/heightmaps')))!;
const PRESETS = ['software', 'low', 'medium', 'high', 'ultra'] as const satisfies readonly GraphicsPreset[];
type Preset = (typeof PRESETS)[number];
/**
 * The Forest's first blade lawn (#1774) at High: 29,977 of its 195,500 blades on the camp's own
 * 94 square units of grass ground, 317 a unit (measured 2026-11-23 on this spec's build).
 */
const FIRST_BLADES_PER_UNIT_HIGH = 317;
/** The old lawn (until 2026-11-22): this many tufts of one 96-triangle shape, a camp's share of them, drawn from Medium up. */
const OLD_LAWN = { tufts: 18000, triangles: 96 };

/** Before this table (2026-11-22, #1766): each camp's grass share, and the shrubs Low and software drew. */
const BEFORE: Readonly<Partial<Record<TerrainId, { readonly share: number; readonly shrubs: Readonly<Record<'software' | 'low', number>> }>>> = {
    forest: { share: 1, shrubs: { software: 14, low: 60 } },
    cavestop: { share: 0.7, shrubs: { software: 0, low: 0 } },
    spring: { share: 0.85, shrubs: { software: 0, low: 0 } },
    snow: { share: 0, shrubs: { software: 0, low: 0 } },
    garden: { share: 1, shrubs: { software: 0, low: 0 } },
    cliff: { share: 0.5, shrubs: { software: 0, low: 0 } },
    canyon: { share: 0.45, shrubs: { software: 0, low: 0 } },
};

/**
 * What each camp draws now, per preset: blades (blades/under-layer), none on a camp without grass, and shrubs
 * (in clumps since #4818, fewer of them: `camp-3d-clumps.spec.ts`; the Forest and the Garden first, then one camp at a time).
 */
const AFTER: Readonly<Partial<Record<TerrainId, Readonly<Record<Preset, { readonly grass: readonly number[]; readonly shrubs: number }>>>>> = {
    forest: {
        software: { grass: [0, 0], shrubs: 5 },
        low: { grass: [0, 0], shrubs: 27 },
        medium: { grass: [120000, 52800], shrubs: 32 },
        high: { grass: [170000, 74800], shrubs: 45 },
        ultra: { grass: [200000, 88000], shrubs: 55 },
    },
    cavestop: {
        software: { grass: [0, 0], shrubs: 0 },
        low: { grass: [0, 0], shrubs: 0 },
        medium: { grass: [84000, 36960], shrubs: 17 },
        high: { grass: [119000, 52360], shrubs: 24 },
        ultra: { grass: [140000, 61600], shrubs: 30 },
    },
    spring: {
        software: { grass: [0, 0], shrubs: 0 },
        low: { grass: [0, 0], shrubs: 0 },
        medium: { grass: [102000, 44880], shrubs: 31 },
        high: { grass: [144500, 63580], shrubs: 43 },
        ultra: { grass: [170000, 74800], shrubs: 53 },
    },
    snow: {
        software: { grass: [], shrubs: 0 },
        low: { grass: [], shrubs: 0 },
        medium: { grass: [], shrubs: 29 },
        high: { grass: [], shrubs: 41 },
        ultra: { grass: [], shrubs: 50 },
    },
    garden: {
        software: { grass: [0, 0], shrubs: 0 },
        low: { grass: [0, 0], shrubs: 0 },
        medium: { grass: [120000, 52800], shrubs: 20 },
        high: { grass: [170000, 74800], shrubs: 28 },
        ultra: { grass: [200000, 88000], shrubs: 35 },
    },
    cliff: {
        software: { grass: [0, 0], shrubs: 0 },
        low: { grass: [0, 0], shrubs: 0 },
        medium: { grass: [60000, 26400], shrubs: 7 },
        high: { grass: [85000, 37400], shrubs: 10 },
        ultra: { grass: [100000, 44000], shrubs: 13 },
    },
    canyon: {
        software: { grass: [0, 0], shrubs: 0 },
        low: { grass: [0, 0], shrubs: 0 },
        medium: { grass: [48000, 12672], shrubs: 11 },
        high: { grass: [68000, 17952], shrubs: 16 },
        ultra: { grass: [80000, 21120], shrubs: 20 },
    },
};

/** A camp at full size, as the scene builds it: its world, its keep-outs, its grass and its foliage. */
function buildCamp(id: TerrainId) {
    const field = decodeCampHeightfield(readGrayPng(join(APP_ROOT, `public/maps/heightmaps/${id}.png`)));
    const ground = campGround(terrainFor(id), readDistrictMap(terrainMapJson(id)))!;
    const size = exteriorSize(0);
    const facts = {
        yard: { id: EXTERIOR_ID, ...size, placed: [] },
        yardOrigin: yardOrigin(ground.door, 0, size),
        exits: ground.exits,
        wares: ground.wares,
    };
    const biome = campBiome(id);
    const world = campWorld(field, facts, biome.world);
    const keepOut = campCoverKeepOut(facts, world);
    const grass = biome.grass.blades
        ? new CampBladeGrass(world, foliageUniforms(), { seed: id, share: biome.grass.share, keepOut, look: biome.grass.blades })
        : new CampLazyLawn(null);
    const foliage = new CampFoliage(world, foliageUniforms(), { cover: 1, reach: 40 }, biome, [], { seed: id, keepOut, crowns: CAMP_CROWNS });
    const shrubs = foliage.group.children.filter((c): c is THREE.InstancedMesh => c instanceof THREE.InstancedMesh && c.name.startsWith('camp-3d-shrub:'));
    const at = (preset: Preset) => {
        const settings = graphicsPreset(preset);
        grass.applyGraphics(settings);
        foliage.applyGraphics(settings);
    };
    const trianglesOf = (geometry: THREE.BufferGeometry) => (geometry.index ?? geometry.getAttribute('position')).count / 3;
    const shrubTriangles = () => shrubs.reduce((sum, mesh) => sum + mesh.count * trianglesOf(mesh.geometry), 0);
    const draws = () => [...grass.meshes, ...shrubs].filter(mesh => mesh.visible).length;
    /**
     * Every shrub draw's instance matrices and both blade layers' attributes, as a byte length and
     * a SHA-256 apiece, named so a mismatch says which array moved. Two Forest builds at Ultra are
     * 4.6 million numbers: copied into arrays and compared one by one with `toEqual` that took
     * ~1.9 s of the test's 2.3 s and timed out under load (2026-11-24); hashed it takes milliseconds.
     */
    const digests = (): Record<string, string> => {
        const views: [string, ArrayBufferView][] = shrubs.map((mesh, i) => [`${i} ${mesh.name}`, mesh.instanceMatrix.array.subarray(0, mesh.count * 16)]);
        if (grass instanceof CampBladeGrass) {
            for (const [name, of] of [['blade', grass.scatter], ['under-blade', grass.under]] as const) {
                for (const key of ['root', 'shape', 'colour', 'kind'] as const) views.push([`${name} ${key}`, of[key].subarray(0, of.count * 4)]);
            }
        }
        const hash = (view: ArrayBufferView) => createHash('sha256').update(new Uint8Array(view.buffer, view.byteOffset, view.byteLength)).digest('hex');
        return Object.fromEntries(views.map(([name, view]) => [name, `${view.byteLength}:${hash(view)}`]));
    };
    /** Every shrub's point, and every blade's root, both layers. */
    const points = (): { name: string; x: number; z: number }[] => {
        const m = new THREE.Matrix4();
        const at = new THREE.Vector3();
        const out: { name: string; x: number; z: number }[] = [];
        for (const mesh of shrubs) {
            for (let i = 0; i < mesh.count; i++) {
                mesh.getMatrixAt(i, m);
                at.setFromMatrixPosition(m);
                out.push({ name: mesh.name, x: at.x, z: at.z });
            }
        }
        if (grass instanceof CampBladeGrass) {
            for (const [name, of] of [['blade', grass.scatter], ['under-blade', grass.under]] as const) {
                const n = name === 'blade' ? grass.counts[0] : grass.counts[1];
                for (let i = 0; i < n; i++) out.push({ name, x: of.root[i * 4], z: of.root[i * 4 + 2] });
            }
        }
        return out;
    };
    const dispose = () => {
        grass.dispose();
        foliage.dispose();
    };
    return { field, ground, biome, world, keepOut, grass, foliage, shrubs, at, shrubTriangles, draws, digests, points, dispose };
}

describe.each(CAMP_3D_TERRAINS.map(id => [id]))('the %s camp\'s grass and shrubs, full size', id => {
    const camp = buildCamp(id);
    const before = BEFORE[id]!;
    const after = AFTER[id]!;

    it('draws the table\'s blades and shrubs at every preset', () => {
        for (const preset of PRESETS) {
            camp.at(preset);
            const grass = camp.grass instanceof CampBladeGrass ? [...camp.grass.counts] : camp.grass.meshes;
            expect({ grass, shrubs: camp.foliage.counts().shrubs }, preset).toEqual(after[preset]);
        }
    });

    it('draws no more at Low and on the software row than before: no grass, and only the shrubs it had', () => {
        for (const preset of ['software', 'low'] as const) {
            camp.at(preset);
            expect(camp.grass.count, preset).toBe(0);
            expect(camp.foliage.counts().shrubs, preset).toBeLessThanOrEqual(before.shrubs[preset]);
            expect(camp.draws(), preset).toBeLessThanOrEqual(before.shrubs[preset] > 0 ? camp.shrubs.length : 0);
        }
    });

    it('keeps the grass and the shrubs within the camp\'s old lawn from Medium up', () => {
        for (const preset of ['medium', 'high', 'ultra'] as const) {
            const settings = graphicsPreset(preset);
            camp.at(preset);
            const cap = Math.floor(Math.round(OLD_LAWN.tufts * (before.share || 1)) * settings.foliageDensity) * OLD_LAWN.triangles;
            expect(camp.grass.triangles + camp.shrubTriangles(), preset).toBeLessThanOrEqual(cap);
            expect(camp.grass.triangles + camp.shrubTriangles(), preset).toBeLessThanOrEqual(CAMP_3D.grass.triangleBudget);
        }
    });

    it('stands no blade and no shrub in a keep-out: the yard\'s grid, a way off, the stall', () => {
        expect(camp.keepOut).toHaveLength(camp.ground.exits.length + 1 + (camp.ground.wares ? 1 : 0));
        camp.at('ultra');
        const points = camp.points();
        for (const { name, x, z } of points) {
            // `expect` a point only when it fails: a quarter of a million blades are too many to assert one by one.
            if (!clearOfKeepOut(camp.keepOut, x, z)) expect.fail(`${name} at ${x},${z} stands in a keep-out`);
        }
        expect(points.length).toBe(camp.grass.count + camp.foliage.counts().shrubs);
    });

    it('grows every blade and under-blade on the walkable lawn: grass ground, out of every keep-out, within reach', () => {
        camp.at('ultra');
        const { centre } = camp.world;
        const reach2 = CAMP_3D.grass.reach ** 2;
        const off: Record<string, number> = {};
        const first: string[] = [];
        let blades = 0;
        for (const { name, x, z } of camp.points()) {
            if (name !== 'blade' && name !== 'under-blade') continue;
            blades++;
            const why = !grassGround(camp.world, x, z) ? 'off grass ground'
                : !clearOfKeepOut(camp.keepOut, x, z) ? 'in a keep-out'
                    : (x - centre.x) ** 2 + (z - centre.z) ** 2 > reach2 ? 'out of reach' : null;
            if (!why) continue;
            off[`${name} ${why}`] = (off[`${name} ${why}`] ?? 0) + 1;
            if (first.length < 3) first.push(`${name} at ${x.toFixed(3)},${z.toFixed(3)} ${why}`);
        }
        expect(blades).toBe(camp.grass.count);
        expect({ off, first }).toEqual({ off: {}, first: [] });
    });

    it('bares no dirt within a point\'s dirt clearance, the bound the blades skip the dirt\'s test by', () => {
        const rng = mulberry32(hashString(`dirt-clearance:${id}`));
        const { camp: rect } = camp.world;
        const pad = CAMP_3D.blades.falloff.to;
        let clear = 0;
        let tried = 0;
        for (let n = 0; n < 4000; n++) {
            const x = rect.x0 - pad + rng() * (rect.x1 - rect.x0 + 2 * pad);
            const z = rect.z0 - pad + rng() * (rect.z1 - rect.z0 + 2 * pad);
            const reach = camp.world.dirtClearance(x, z);
            if (camp.world.dirtWeight(x, z) > 0) expect(reach, `${x},${z} on dirt`).toBeLessThanOrEqual(0);
            if (reach <= 0) continue;
            tried++;
            // A step in quarter-unit cells needs half a cell's diagonal; most of the lawn has it.
            if (reach > 0.18) clear++;
            for (let k = 0; k < 6; k++) {
                // Out to the bound's very edge, in any direction: toward the dirt is the hard one.
                const a = rng() * Math.PI * 2;
                const r = reach * (k === 0 ? 0.999 : Math.sqrt(rng()));
                const qx = x + Math.cos(a) * r;
                const qz = z + Math.sin(a) * r;
                if (camp.world.dirtWeight(qx, qz) !== 0) expect.fail(`dirt at ${qx},${qz}, ${r} from ${x},${z} whose clearance is ${reach}`);
            }
        }
        expect(clear / 4000).toBeGreaterThan(0.5);
        expect(tried).toBeGreaterThan(0);
    });

    describe('built twice', () => {
        // The second full-size build and its Ultra scatter (~0.7 s for the Forest alone) are the
        // fixture, made once here; the test compares the two builds' digests.
        let first: Record<string, string>;
        let second: Record<string, string>;
        beforeAll(() => {
            camp.at('ultra');
            first = camp.digests();
            const again = buildCamp(id);
            again.at('ultra');
            second = again.digests();
            again.dispose();
        });

        it('grows the same cover from the same camp, every build', () => {
            expect(Object.keys(first)).toHaveLength(camp.shrubs.length + (camp.grass instanceof CampBladeGrass ? 8 : 0));
            expect(second).toEqual(first);
        });
    });
});

describe('the Forest camp, full size', () => {
    const camp = buildCamp('forest');

    it('keeps out a way off and Sudowoodo\'s stall on this map', () => {
        expect(camp.ground.exits.length).toBeGreaterThan(0);
        expect(camp.ground.wares).not.toBeNull();
        const k = camp.field.worldPerPx;
        const stall = camp.ground.wares!;
        expect(clearOfKeepOut(camp.keepOut, stall.x * k, (stall.y - WARES_STALL_MODEL_DY + WARES_STALL_BOX.dy + 1) * k)).toBe(false);
    });

    it('grows a denser lawn than the old one at every preset that draws grass', () => {
        for (const preset of ['medium', 'high', 'ultra'] as const) {
            camp.at(preset);
            expect(camp.grass.count, preset).toBeGreaterThan(Math.floor(OLD_LAWN.tufts * graphicsPreset(preset).foliageDensity));
        }
        // Its shrubs grow in clumps since #4818: fewer than the scatter's 120, every kind still there.
        expect(camp.foliage.counts().shrubs).toBeGreaterThan(CAMP_3D.cover.bushes / 8);
        expect(camp.shrubs.every(mesh => mesh.count > 0)).toBe(true);
    });

    it('grows half as many blades again or more on the camp\'s own grass at High as the first blade lawn did', () => {
        camp.at('high');
        // The camp's grass ground, on a quarter-unit grid.
        const { camp: rect } = camp.world;
        const step = 0.25;
        let area = 0;
        for (let x = rect.x0 + step / 2; x < rect.x1; x += step) {
            for (let z = rect.z0 + step / 2; z < rect.z1; z += step) {
                if (grassGround(camp.world, x, z) && clearOfKeepOut(camp.keepOut, x, z)) area += step * step;
            }
        }
        const onCamp = camp.points().filter(p => (p.name === 'blade' || p.name === 'under-blade') && camp.world.campDistance(p.x, p.z) === 0).length;
        expect(onCamp / area).toBeGreaterThan(1.5 * FIRST_BLADES_PER_UNIT_HIGH);
    });
});
