import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { mulberry32 } from '@singularity/pmd-contracts';
import * as THREE from 'three';
import { describe, expect, it } from 'vitest';

import { readDistrictMap } from '../../../../core/scenes/district-kit/district-map';
import { campBiome, type CampBiomeClumps } from '../../config/camp-biome.config';
import { terrainFor } from '../../../../shared/config/terrain-registry';
import { graphicsPreset } from '../../../../shared/lib/graphics/graphics-settings';
import { EXTERIOR_ID, exteriorSize } from '../../../../shared/lib/home-layout/placement';
import { readGrayPng } from '../../../../../testing/gray-png';
import { terrainMapJson } from '../../../../../testing/home-zone-maps';
import { yardOrigin } from '../../scenes/base-ground';
import { campGround, campPlotFacts } from '../../scenes/yard-camp-view';
import { campClumps, type ClumpPlant, type ClumpSite } from './camp-3d-clumps';
import { CAMP_CROWNS } from './camp-3d-crowns';
import { CampFoliage, FULL_FOLIAGE } from './camp-3d-foliage';
import { hedgeSpecimens } from './camp-3d-hedge';
import { campCoverKeepOut } from './camp-3d-grass';
import { foliageUniforms } from './camp-3d-materials';
import { decodeCampHeightfield } from './camp-heightfield';
import { campWorld } from './camp-world';

/**
 * The 3D-first shrub layout (#4818, owner on the Garden: "the bush
 * placement is so odd ... straight lined ... cluttered"): every camp's
 * bushes and shrubs grow as natural clumps (`campClumps`), and
 * their ferns and rocks are thinned where they crowd the lens. The rules
 * that hold for the walk and the camera (no plant on the reached ground,
 * the lens's lane clear) are `camp-3d-biome.spec.ts`'s, on every camp; the
 * grass-and-shrubs budget is `camp-3d-cover.spec.ts`'s.
 */

const APP_ROOT = ['.', 'apps/pmd-online']
    .map(path => join(process.cwd(), path))
    .find(root => existsSync(join(root, 'public/maps/heightmaps')))!;

describe('campClumps', () => {
    /** A flat camp 10 × 10 with a bank one unit wide round its inside, open ground everywhere round it. */
    const camp = { x0: 0, z0: 0, x1: 10, z1: 10 };
    const campDistance = (x: number, z: number) => Math.hypot(Math.max(camp.x0 - x, 0, x - camp.x1), Math.max(camp.z0 - z, 0, z - camp.z1));
    const onBank = (x: number, z: number) => campDistance(x, z) === 0 && Math.min(x - camp.x0, camp.x1 - x, z - camp.z0, camp.z1 - z) < 1;
    const ground = (x: number, z: number) => campDistance(x, z) > 0 || onBank(x, z);
    const site: ClumpSite = {
        world: { camp, campDistance, onBank },
        kinds: [{ reach: 0.6, shrub: false }, { reach: 0.6, shrub: false }, { reach: 0.6, shrub: false }, { reach: 0.44, shrub: true }, { reach: 0.81, shrub: true }],
        trees: [{ x: -4, z: 3, r: 0.3 }, { x: 14, z: 6, r: 0.3 }, { x: 5, z: -5, r: 0.3 }],
        rocks: [{ x: 12, z: -2, r: 0.5 }],
        fits: (x, z, r) => [[0, 0], [r, 0], [-r, 0], [0, r], [0, -r]].every(([dx, dz]) => ground(x + dx, z + dz)),
    };
    const row: CampBiomeClumps = campBiome('forest').cover.clumps!;
    const plants = campClumps(mulberry32(5), site, row, 20);
    const clumps = new Map<number, ClumpPlant[]>();
    for (const p of plants) clumps.set(p.clump, [...(clumps.get(p.clump) ?? []), p]);
    const reach = (p: ClumpPlant) => site.kinds[p.kind].reach * p.s;

    it('grows each clump from its min to its max of plants, every one fitting its ground', () => {
        expect(clumps.size).toBeGreaterThan(10);
        for (const [i, members] of clumps) {
            expect(members.length, `clump ${i}`).toBeGreaterThanOrEqual(row.plants.min);
            expect(members.length, `clump ${i}`).toBeLessThanOrEqual(row.plants.max);
            for (const p of members) expect(site.fits(p.x, p.z, reach(p)), `clump ${i}`).toBe(true);
        }
        // Numbered in order, nearest the camp first.
        expect([...clumps.keys()]).toEqual([...clumps.keys()].sort((a, b) => a - b));
        const edges = [...clumps.values()].map(([lead]) => campDistance(lead.x, lead.z));
        expect(edges).toEqual([...edges].sort((a, b) => a - b));
    });

    it('stands a clump\'s plants round its lead within its radius, overlapping but never on top of each other, with open ground between clumps', () => {
        const leads = [...clumps.values()].map(([lead]) => lead);
        for (const members of clumps.values()) {
            const [lead, ...rest] = members;
            for (const p of rest) {
                expect(Math.hypot(p.x - lead.x, p.z - lead.z)).toBeLessThanOrEqual(row.radius + 1e-9);
                for (const q of members) if (q !== p) expect(Math.hypot(p.x - q.x, p.z - q.z)).toBeGreaterThan(0.5 * (reach(p) + reach(q)));
            }
        }
        for (const a of leads) for (const b of leads) if (a !== b) expect(Math.hypot(a.x - b.x, a.z - b.z)).toBeGreaterThanOrEqual(row.gap);
    });

    it('mixes kinds and sizes: bushes and shrubs in one clump, the lead the biggest, no two steps alike', () => {
        const mixed = [...clumps.values()].filter(members => members.some(p => site.kinds[p.kind].shrub) && members.some(p => !site.kinds[p.kind].shrub));
        expect(mixed.length).toBeGreaterThan(clumps.size / 4);
        const kinds = new Set(plants.map(p => p.kind));
        expect(kinds.size).toBe(site.kinds.length);
        // A lead's size is 0.7 to 1 of its kind's range, the rest's 0.15 to 0.7.
        for (const [lead, ...rest] of clumps.values()) {
            const size = (p: ClumpPlant) => (site.kinds[p.kind].shrub ? (p.s - 0.75) / 0.55 : (p.s - 0.8) / 0.9);
            for (const p of rest) expect(size(p)).toBeLessThanOrEqual(size(lead));
        }
        // No constant spacing: the distances from a lead to its plants spread.
        const offsets = [...clumps.values()].flatMap(([lead, ...rest]) => rest.map(p => Math.hypot(p.x - lead.x, p.z - lead.z)));
        const mean = offsets.reduce((sum, d) => sum + d, 0) / offsets.length;
        const spread = Math.sqrt(offsets.reduce((sum, d) => sum + (d - mean) ** 2, 0) / offsets.length);
        expect(spread / mean).toBeGreaterThan(0.15);
    });

    it('seeks the water\'s edge for a row that asks it (`anchors.shore`), and stands nothing in the water', () => {
        // A river across the site along z = 5, a unit each side; its banks in the camp are wild only on the bank strips.
        const wet = (x: number, z: number) => Math.abs(z - 5) < 1;
        const dry = (x: number, z: number, r: number) => [[0, 0], [r, 0], [-r, 0], [0, r], [0, -r]].every(([dx, dz]) => !wet(x + dx, z + dz));
        const wetSite: ClumpSite = { ...site, fits: (x, z, r) => site.fits(x, z, r) && dry(x, z, r), wet };
        const shoreRow: CampBiomeClumps = { ...row, anchors: { trees: 0, rocks: 0, bank: 0, rim: 0, shore: 1 }, gap: 1.5 };
        const shore = campClumps(mulberry32(9), wetSite, shoreRow, 12);
        const leads = shore.filter((p, i) => i === 0 || shore[i - 1].clump !== p.clump);
        expect(leads.length).toBeGreaterThan(3);
        // Each lead just onto the dry ground: past the edge by no more than the walk's step and its offset.
        for (const lead of leads) expect(Math.abs(lead.z - 5) - 1, `${lead.x},${lead.z}`).toBeLessThanOrEqual(0.2 + 1.7 + 1e-9);
        for (const p of shore) expect(dry(p.x, p.z, site.kinds[p.kind].reach * p.s)).toBe(true);
        // With no water to seek, a shore weight seeds nothing there.
        const dryOnly = campClumps(mulberry32(9), site, { ...shoreRow, anchors: { trees: 1, rocks: 0, bank: 0, rim: 0, shore: 1 } }, 12);
        for (const p of dryOnly) expect(site.fits(p.x, p.z, site.kinds[p.kind].reach * p.s)).toBe(true);
    });

    it('grows every plant at the row\'s `size` and `height` (the Cliff\'s low, windswept ones)', () => {
        const low = campClumps(mulberry32(5), site, { ...row, size: 0.8, height: 0.6 }, 20);
        expect(low.length).toBeGreaterThan(20);
        for (const p of low) {
            const range = site.kinds[p.kind].shrub ? { min: 0.75, spread: 0.55 } : { min: 0.8, spread: 0.9 };
            expect(p.s).toBeLessThanOrEqual((range.min + range.spread) * 0.8 + 1e-9);
            expect(p.sy / p.s).toBeGreaterThanOrEqual(0.8 * 0.6 - 1e-9);
            expect(p.sy / p.s).toBeLessThanOrEqual(1.2 * 0.6 + 1e-9);
        }
    });

    it('lays the same clumps from the same stream, and none where nothing fits', () => {
        expect(campClumps(mulberry32(5), site, row, 20)).toEqual(plants);
        expect(campClumps(mulberry32(5), { ...site, fits: () => false }, row, 20)).toEqual([]);
    });
});

/** Every drawn instance's foot of the draws named `prefix…`. */
function feetOf(meshes: readonly THREE.InstancedMesh[], prefix: string): { x: number; z: number }[] {
    const m = new THREE.Matrix4();
    const at = new THREE.Vector3();
    return meshes.filter(mesh => mesh.name.startsWith(prefix)).flatMap(mesh => Array.from({ length: mesh.count }, (_, i) => {
        mesh.getMatrixAt(i, m);
        at.setFromMatrixPosition(m);
        return { x: at.x, z: at.z };
    }));
}

/** Before #4818 on this build (the probe's camp, a new player's yard), per setting: draws, bushes (hedges in), shrubs, ferns, rocks. */
const BEFORE = {
    forest: {
        software: { draws: 19, bushes: 28, shrubs: 14, ferns: 36, rocks: 39 },
        low: { draws: 35, bushes: 119, shrubs: 60, ferns: 147, rocks: 124 },
        ultra: { draws: 35, bushes: 240, shrubs: 120, ferns: 420, rocks: 124 },
    },
    garden: {
        software: { draws: 12, bushes: 134, shrubs: 0, ferns: 3, rocks: 17 },
        low: { draws: 17, bushes: 156, shrubs: 0, ferns: 14, rocks: 70 },
        ultra: { draws: 20, bushes: 186, shrubs: 100, ferns: 40, rocks: 70 },
    },
    // The five other camps on 2026-11-25, before their clumps (#4818's second ticket): the old scatter.
    cliff: {
        software: { draws: 7, bushes: 0, shrubs: 0, ferns: 0, rocks: 6 },
        low: { draws: 17, bushes: 7, shrubs: 0, ferns: 3, rocks: 29 },
        ultra: { draws: 20, bushes: 17, shrubs: 30, ferns: 10, rocks: 29 },
    },
    cavestop: {
        software: { draws: 10, bushes: 16, shrubs: 0, ferns: 45, rocks: 102 },
        low: { draws: 14, bushes: 68, shrubs: 0, ferns: 182, rocks: 413 },
        ultra: { draws: 17, bushes: 137, shrubs: 70, ferns: 520, rocks: 413 },
    },
    canyon: {
        software: { draws: 10, bushes: 6, shrubs: 0, ferns: 0, rocks: 16 },
        low: { draws: 17, bushes: 29, shrubs: 0, ferns: 3, rocks: 69 },
        ultra: { draws: 20, bushes: 59, shrubs: 50, ferns: 10, rocks: 69 },
    },
    spring: {
        software: { draws: 12, bushes: 17, shrubs: 0, ferns: 36, rocks: 21 },
        low: { draws: 20, bushes: 73, shrubs: 0, ferns: 147, rocks: 89 },
        ultra: { draws: 23, bushes: 146, shrubs: 90, ferns: 420, rocks: 89 },
    },
    snow: {
        software: { draws: 11, bushes: 6, shrubs: 0, ferns: 0, rocks: 38 },
        low: { draws: 19, bushes: 27, shrubs: 0, ferns: 0, rocks: 159 },
        ultra: { draws: 22, bushes: 56, shrubs: 50, ferns: 0, rocks: 159 },
    },
} as const;

describe.each(Object.keys(BEFORE) as (keyof typeof BEFORE)[])('the %s camp\'s clumps, full size', id => {
    const field = decodeCampHeightfield(readGrayPng(join(APP_ROOT, `public/maps/heightmaps/${id}.png`)));
    const ground = campGround(terrainFor(id), readDistrictMap(terrainMapJson(id)))!;
    const size = exteriorSize(0);
    const facts = campPlotFacts(ground, { origin: yardOrigin(ground.door, 0, size), size, room: { id: EXTERIOR_ID, ...size, placed: [] }, dressing: [] }, null);
    const biome = campBiome(id);
    const world = campWorld(field, facts, biome.world);
    const foliage = new CampFoliage(world, foliageUniforms(), FULL_FOLIAGE, biome, [], { seed: id, keepOut: campCoverKeepOut(facts, world), crowns: CAMP_CROWNS });
    const row = biome.cover.clumps!;
    const meshes = foliage.group.children.filter((c): c is THREE.InstancedMesh => c instanceof THREE.InstancedMesh);
    const feet = (prefix: string) => feetOf(meshes, prefix);
    const key = (p: { x: number; z: number }) => `${p.x.toFixed(5)},${p.z.toFixed(5)}`;
    /** On the camera's side within the row's `thin.within` off the edge. */
    const inLane = (p: { x: number; z: number }) => {
        const toward = (p.z - world.centre.z) / Math.max(Math.hypot(p.x - world.centre.x, p.z - world.centre.z), 1e-6);
        return toward > biome.forest.view.toward && world.campDistance(p.x, p.z) < row.thin.within;
    };
    const counts = () => {
        const c = foliage.counts();
        return { draws: meshes.filter(mesh => mesh.visible).length, bushes: c.bushes, shrubs: c.shrubs, ferns: c.ferns, rocks: c.rocks };
    };

    foliage.applyGraphics(graphicsPreset('ultra'));
    // The Garden's hedge plants and meadow specimens stand apart from the clumps, by design.
    const hedgeFeet = new Set(CAMP_CROWNS.hedges(biome.cover.hedges ?? [], field.worldPerPx).map(key));
    const specimens = new Set(hedgeSpecimens(biome.cover.hedges ?? [], field.worldPerPx).map(key));

    it('grows fewer bushes and shrubs than the scatter did, and fewer ferns and rocks', () => {
        const now = counts();
        const before = BEFORE[id].ultra;
        expect(now.bushes + now.shrubs).toBeLessThan(0.7 * (before.bushes + before.shrubs));
        expect(now.ferns).toBeLessThanOrEqual(before.ferns);
        expect(now.rocks).toBeLessThanOrEqual(before.rocks);
        // Fewer since 2026-12-21: no tree stands far enough off to be a billboard (`forest.grown`).
        expect(now.draws).toBeLessThanOrEqual(before.draws);
    });

    it('leaves no clump plant standing alone: each has another of its clump within the clump\'s reach', () => {
        const plants = [...feet('camp-3d-bush:'), ...feet('camp-3d-shrub:')].filter(p => !hedgeFeet.has(key(p)) && !specimens.has(key(p)));
        expect(plants.length).toBeGreaterThan(row.count);
        const alone = plants.filter(p => !plants.some(q => q !== p && Math.hypot(p.x - q.x, p.z - q.z) <= 2 * row.radius));
        expect(alone.map(key)).toEqual([]);
    });

    it('stands no bush or shrub in water or a river\'s bed (the Canyon\'s river, the Spring\'s pool, the Forest\'s pond)', () => {
        const m = new THREE.Matrix4();
        const at = new THREE.Vector3();
        const scale = new THREE.Vector3();
        const wet = (x: number, z: number) => world.pondField(x, z) < 1 || world.riverCutAt(x, z) > 0;
        const bad = meshes.filter(mesh => /^camp-3d-(bush|shrub):/.test(mesh.name)).flatMap(mesh => Array.from({ length: mesh.count }, (_, i) => {
            mesh.getMatrixAt(i, m);
            m.decompose(at, new THREE.Quaternion(), scale);
            // Its foot and four points round it at the smallest kind's reach (a shrub's, 0.4 at scale 1).
            const r = 0.4 * scale.x;
            return [[0, 0], [r, 0], [-r, 0], [0, r], [0, -r]].some(([dx, dz]) => wet(at.x + dx, at.z + dz)) ? [`${mesh.name} ${key(at)}`] : [];
        }).flat());
        expect(bad).toEqual([]);
    });

    it('thins the ferns and rocks in the lens\'s lane to the row\'s share, and keeps the pond\'s ring', () => {
        const unthinned = new CampFoliage(world, foliageUniforms(), FULL_FOLIAGE, { ...biome, cover: { ...biome.cover, clumps: undefined } }, [], { seed: id, keepOut: campCoverKeepOut(facts, world), crowns: CAMP_CROWNS });
        unthinned.applyGraphics(graphicsPreset('ultra'));
        const ofOld = (prefix: string) => feetOf(unthinned.group.children.filter((c): c is THREE.InstancedMesh => c instanceof THREE.InstancedMesh), prefix);
        for (const [prefix, share] of [['camp-3d-ferns', row.thin.lane.ferns], ['camp-3d-rock:', row.thin.lane.rocks]] as const) {
            const was = ofOld(prefix);
            const now = feet(prefix);
            // Thinned, never moved: every one left stands where one stood.
            const old = new Set(was.map(key));
            expect(now.every(p => old.has(key(p))), prefix).toBe(true);
            if (was.some(inLane)) expect(now.filter(inLane).length, prefix).toBeLessThanOrEqual(Math.ceil(was.filter(inLane).length * share) + 1);
        }
        // Fewer in all, wherever the row thins ground that has any (the Cliff's lane, its drop, holds none).
        const thinsAny = [...ofOld('camp-3d-ferns'), ...ofOld('camp-3d-rock:')].some(inLane) || row.thin.rest.ferns < 1 || row.thin.rest.rocks < 1;
        if (thinsAny) expect(foliage.counts().ferns + foliage.counts().rocks).toBeLessThan(unthinned.counts().ferns + unthinned.counts().rocks);
        else expect(foliage.counts().ferns + foliage.counts().rocks).toBe(unthinned.counts().ferns + unthinned.counts().rocks);
        unthinned.dispose();
    });

    it('draws no more on Low and the software row than before: no more draws, bushes, shrubs, ferns or rocks', () => {
        for (const preset of ['software', 'low'] as const) {
            foliage.applyGraphics(graphicsPreset(preset));
            const now = counts();
            const before = BEFORE[id][preset];
            for (const name of Object.keys(before) as (keyof typeof before)[]) expect(now[name], `${preset} ${name}`).toBeLessThanOrEqual(before[name]);
        }
        foliage.applyGraphics(graphicsPreset('ultra'));
    });
});
