import { existsSync } from 'node:fs';
import { join } from 'node:path';
import * as THREE from 'three';
import { describe, expect, it } from 'vitest';

import { readDistrictMap } from '../../../../core/scenes/district-kit/district-map';
import { CAMP_3D } from '../../config/camp-3d.config';
import { CAMP_3D_TERRAINS } from '../../../../shared/config/camp-3d-pilot.config';
import { CAMP_BIOMES, campBiome } from '../../config/camp-biome.config';
import { campSceneryFor } from '../../config/camp-scenery.config';
import { graphicsPreset } from '../../../../shared/lib/graphics/graphics-settings';
import { CELL_PX } from '../../../../shared/lib/home-draw/furniture-draw';
import { terrainFor, type TerrainId } from '../../../../shared/config/terrain-registry';
import { EXTERIOR_ID, exteriorSize } from '../../../../shared/lib/home-layout/placement';
import { readGrayPng } from '../../../../../testing/gray-png';
import { terrainMapJson, terrainObstacles } from '../../../../../testing/home-zone-maps';
import { campSolidBoxes, reachGrid } from '../../../../../testing/station-reach';
import { yardOrigin } from '../../scenes/base-ground';
import { campGround, campPlotFacts } from '../../scenes/yard-camp-view';
import { CampFoliage, FULL_FOLIAGE } from './camp-3d-foliage';
import { hedgePlants, hedgeSpecimens } from './camp-3d-hedge';
import { HEDGE_BUSH_REACH, HEDGE_DEPTH } from './camp-3d-foliage-geometry';
import { CampBladeGrass } from './camp-3d-blade-grass';
import { campCoverKeepOut } from './camp-3d-grass';
import { CampLook } from './camp-3d-look';
import { foliageUniforms } from './camp-3d-materials';
import { campSceneryPlacements, sceneryStandIns } from './camp-3d-scenery';
import { CampPond } from './camp-3d-water';
import { campYardSquare, decodeCampHeightfield } from './camp-heightfield';
import { campWorld } from './camp-world';
import { CAMP_CROWNS } from './camp-3d-crowns';

/**
 * Each camp's biome (doc 67 §14): the Forest's row is the pilot's values,
 * so the Forest draws what it drew before the table; every pilot camp has
 * a row; and on each pilot camp's real ground, nothing the biome grows
 * stands where the walker does.
 */

const APP_ROOT = ['.', 'apps/pmd-online']
    .map(path => join(process.cwd(), path))
    .find(root => existsSync(join(root, 'public/maps/heightmaps')))!;

/** Half a walker's sprite, px, as `camp-3d-scenery.spec.ts` keeps its pieces clear. */
const WALKER_CLEAR_PX = 16;

describe('CAMP_BIOMES — the grade (2026-11-18)', () => {
    /** Hue in degrees of a hex colour, read in sRGB. */
    const hue = (hex: number) => new THREE.Color(hex).getHSL({ h: 0, s: 0, l: 0 }, THREE.SRGBColorSpace).h * 360;
    const luma = (c: THREE.Color) => 0.2126 * c.r + 0.7152 * c.g + 0.0722 * c.b;

    it('makes golden hour warm in every camp: its haze (the fog) orange, its sun warmer than the day\'s', () => {
        for (const [id, biome] of Object.entries(CAMP_BIOMES)) {
            const { day, golden } = biome!.look.times;
            const haze = hue(golden.horizon);
            expect(haze, `${id} golden haze ${haze.toFixed(0)}°`).toBeGreaterThan(10);
            expect(haze, `${id} golden haze ${haze.toFixed(0)}°`).toBeLessThan(45);
            expect(new THREE.Color(golden.sun).b, id).toBeLessThan(new THREE.Color(day.sun).b);
        }
    });

    it('keeps each camp\'s identity at golden hour: the Spring\'s mist the palest and coolest, the Canyon the reddest', () => {
        const golden = (id: string) => campBiome(id).look.times.golden;
        const sat = (hex: number) => new THREE.Color(hex).getHSL({ h: 0, s: 0, l: 0 }, THREE.SRGBColorSpace).s;
        expect(hue(golden('canyon').horizon)).toBeLessThan(hue(golden('forest').horizon));
        expect(sat(golden('spring').horizon)).toBeLessThan(sat(golden('forest').horizon));
        expect(sat(golden('cavestop').horizon)).toBeLessThan(sat(golden('forest').horizon));
        expect(hue(golden('snow').horizon)).toBeLessThan(hue(golden('forest').horizon));
    });

    // Dusk's light was under half golden hour's until the night's floor (2026-11-20) lifted the
    // moonlight the dusk is mostly made of; its depth is its sky's now, and the light only has to fall.
    it('makes dusk deep in every camp: under three quarters of golden hour\'s light and its sky darker than half way', () => {
        for (const [id, biome] of Object.entries(CAMP_BIOMES)) {
            const look = new CampLook(new THREE.Scene(), foliageUniforms(), biome!.look);
            look.setTime('golden');
            const golden = luma(look.meanLight()) * look.exposure;
            const goldenSky = luma(look.horizon);
            look.setTime(CAMP_3D.timeCurve.dusk);
            const dusk = luma(look.meanLight()) * look.exposure;
            expect(dusk / golden, `${id} dusk light`).toBeLessThan(0.75);
            look.setTime('night');
            const nightSky = luma(look.horizon);
            look.setTime(CAMP_3D.timeCurve.dusk);
            expect(luma(look.horizon), `${id} dusk sky`).toBeLessThan(nightSky + (goldenSky - nightSky) * CAMP_3D.timeCurve.dusk.golden);
            look.dispose();
        }
    });
});

describe('CAMP_BIOMES', () => {
    it('gives the Forest the pilot\'s own rows, so it draws exactly as before', () => {
        const forest = campBiome('forest');
        expect(forest.forest).toBe(CAMP_3D.forest);
        expect(forest.look.times).toBe(CAMP_3D.look.times);
        expect(forest.look.fog).toBe(CAMP_3D.look.fog);
        expect(forest.world).toEqual({ ...CAMP_3D.world, hasPond: true, rimCameraSide: 1, pools: [] });
        // The rocks as `rock()` drew them, scattered at the old scale, unchecked;
        // the Forest's own shrubs (2026-11-22), which no other camp grows; and
        // its wild flowers as models (2026-11-23, `CampWildFlowers`), a few singles of four kinds since;
        // and its bushes and shrubs as clumps (#4818, `camp-3d-clumps.spec.ts`).
        const { wildFlowers, clumps, ...rest } = forest.cover;
        expect(clumps?.count).toBeGreaterThan(0);
        expect(rest).toEqual({
            ...CAMP_3D.cover, shrubs: 120, rockScale: { min: 0.25, spread: 0.5 }, rockColour: 0xb0a8b8, moss: true, bankFootprint: 0, viewClear: 0,
        });
        expect(wildFlowers?.meadow.map(kind => kind.species)).toEqual(['daisy', 'poppy', 'bellflower']);
        expect(wildFlowers?.water.map(kind => kind.species)).toEqual(['lotus']);
        expect(forest.grass).toEqual({ share: 1, blades: {} });
    });

    it('grows the blade lawn on every camp with grass, and no lawn on a camp with none', () => {
        for (const terrain of CAMP_3D_TERRAINS) {
            const { grass } = campBiome(terrain);
            expect(grass.blades !== undefined, terrain).toBe(grass.share > 0);
        }
    });

    it('has a row for every camp in the 3D pilot, and draws the Forest\'s for any other', () => {
        for (const terrain of CAMP_3D_TERRAINS) expect(CAMP_BIOMES[terrain as keyof typeof CAMP_BIOMES], terrain).toBeDefined();
        expect(campBiome('sacred-field')).toBe(campBiome('forest'));
    });
});

/**
 * Camps whose bank inside the painting holds no scattered rock with the
 * largest yard they sell laid out (the checks below lay out that square), and
 * why. The scatter is one seeded draw stream over the whole wood
 * (`CampFoliage`), so a bigger yard's dirt moves every rock after it.
 */
const BARE_BANK_AT_LARGEST_YARD: Partial<Record<(typeof CAMP_3D_TERRAINS)[number], string>> = {
    cliff: 'the 19×19 yard (#6142) reaches the north bank\'s middle, and the scatter leaves 1 to 3 rocks on the rest at 15×15 and 17×17, none at 19×19',
};

describe.each(CAMP_3D_TERRAINS)('the %s biome on its real ground', terrain => {
    const biome = campBiome(terrain);
    const field = decodeCampHeightfield(readGrayPng(join(APP_ROOT, `public/maps/heightmaps/${terrain}.png`)));
    const map = readDistrictMap(terrainMapJson(terrain));
    const door = map.anchors.get('house')!;
    const yardSquare = campYardSquare(door, terrain);
    const tiles = yardSquare.w / CELL_PX;
    const world = campWorld(field, {
        yard: { id: EXTERIOR_ID, w: tiles, h: tiles, placed: [] },
        yardOrigin: { x: yardSquare.x, y: yardSquare.y },
    }, biome.world);
    const foliage = new CampFoliage(world, foliageUniforms(), { cover: 1, reach: 40 }, biome, undefined, { crowns: CAMP_CROWNS });
    foliage.applyGraphics({ ...graphicsPreset('ultra'), impostorFrom: 1000, drawDistance: 1000 });
    const meshes = foliage.group.children.filter((child): child is THREE.InstancedMesh => child instanceof THREE.InstancedMesh);
    const named = (prefix: string) => meshes.filter(mesh => mesh.name.startsWith(`camp-3d-${prefix}`));

    /** Each drawn instance's foot (world) and horizontal radius (world): its geometry's, scaled. */
    const footprints = (prefix: string) => named(prefix).flatMap(mesh => {
        mesh.geometry.computeBoundingBox();
        const box = mesh.geometry.boundingBox!;
        const r0 = Math.max(-box.min.x, box.max.x, -box.min.z, box.max.z);
        const m = new THREE.Matrix4();
        const at = new THREE.Vector3();
        const q = new THREE.Quaternion();
        const s = new THREE.Vector3();
        return Array.from({ length: mesh.count }, (_, i) => {
            mesh.getMatrixAt(i, m);
            m.decompose(at, q, s);
            return { x: at.x, z: at.z, r: r0 * s.x };
        });
    });

    it('draws a pond only where the biome has one', () => {
        const pond = new CampPond(world);
        expect(pond.mesh.visible).toBe(biome.world.hasPond);
        pond.dispose();
    });

    it('grows the tree kinds its row names, and none of the others', () => {
        const { oaks, conifers } = biome.forest.variants;
        expect(named('tree-bark')).toHaveLength(oaks + conifers);
    });

    it('grows no tree inside the camp off its bank, nor in a rectangle its row keeps clear (the painting\'s own trees excepted)', () => {
        const px = (value: number) => value / field.worldPerPx;
        const anchored = (tree: { x: number; z: number }) => (biome.forest.anchors ?? []).some(a => Math.hypot(px(tree.x) - a.x, px(tree.z) - a.y) < 0.5);
        const trees = footprints('tree-bark').filter(tree => world.campDistance(tree.x, tree.z) === 0 && !anchored(tree));
        const offBank = trees.filter(tree => !world.onBank(tree.x, tree.z));
        const inClear = trees.filter(tree => (biome.forest.clear ?? []).some(r =>
            px(tree.x) >= r.x && px(tree.x) <= r.x + r.w && px(tree.z) >= r.y && px(tree.z) <= r.y + r.h));
        expect(offBank).toEqual([]);
        expect(inClear).toEqual([]);
    });

    it('stands each of the painting\'s own trees on its trunk\'s map box, where the walker never goes', () => {
        const boxes = terrainObstacles(terrain).colliders.flatMap(c => (c.kind === 'rect' ? [c] : []));
        const px = (value: number) => value / field.worldPerPx;
        const anchors = biome.forest.anchors ?? [];
        const trunks = footprints('tree-bark').filter(tree => anchors.some(a => Math.hypot(px(tree.x) - a.x, px(tree.z) - a.y) < 0.5));
        expect(trunks).toHaveLength(anchors.length);
        for (const a of anchors) {
            expect(boxes.some(b => a.x >= b.x && a.x <= b.x + b.w && a.y >= b.y && a.y <= b.y + b.h), `(${a.x},${a.y})`).toBe(true);
        }
    });

    it('keeps a walled camp\'s boulders and shrubs out of the lens: none just off the camp on the camera\'s side', () => {
        // A camp grown in clumps keeps its bushes and shrubs out of a lane of its own as well (`clumps.viewClear`, #4818).
        const plantGap = Math.max(biome.cover.viewClear, biome.cover.clumps?.viewClear ?? 0);
        const inGap = (gap: number) => (rock: { x: number; z: number }) => {
            const edge = world.campDistance(rock.x, rock.z);
            const toward = (rock.z - world.centre.z) / Math.max(Math.hypot(rock.x - world.centre.x, rock.z - world.centre.z), 1e-6);
            return edge > 0 && edge < gap && toward > biome.forest.view.toward;
        };
        expect(footprints('rock').filter(inGap(biome.cover.viewClear))).toEqual([]);
        expect([...footprints('bush'), ...footprints('shrub')].filter(inGap(plantGap))).toEqual([]);
    });

    it.each(['rock', 'bush', 'shrub'])('keeps every %s\'s whole footprint clear of the ground a walker reaches, the house boxes in', kind => {
        const grid = reachGrid(terrainObstacles(terrain), map.anchors.get('spawn')!, undefined, campSolidBoxes(terrain, door));
        const clear = Math.ceil(WALKER_CLEAR_PX / grid.step);
        const px = (value: number) => value / field.worldPerPx;
        const rocks = footprints(kind).filter(rock => world.campDistance(rock.x, rock.z) === 0);
        let inside = 0;
        const bad: string[] = [];
        for (const rock of rocks) {
            inside++;
            const cx = Math.floor(px(rock.x) / grid.step);
            const cy = Math.floor(px(rock.z) / grid.step);
            const reach = Math.ceil(px(rock.r) / grid.step) + clear;
            for (let gy = cy - reach; gy <= cy + reach; gy++) {
                for (let gx = cx - reach; gx <= cx + reach; gx++) {
                    if (gx < 0 || gy < 0 || gx >= grid.cols || gy >= grid.rows || !grid.open[gy * grid.cols + gx]) continue;
                    const dx = (gx + 0.5) * grid.step - px(rock.x);
                    const dy = (gy + 0.5) * grid.step - px(rock.z);
                    if (Math.hypot(dx, dy) < px(rock.r) + WALKER_CLEAR_PX) bad.push(`(${px(rock.x).toFixed(0)},${px(rock.z).toFixed(0)}) r${px(rock.r).toFixed(0)}`);
                }
            }
        }
        // Every pilot camp has rocks on its bank, save one named in `BARE_BANK_AT_LARGEST_YARD`;
        // a bush or a shrub there is the biome's choice.
        if (kind === 'rock' && !BARE_BANK_AT_LARGEST_YARD[terrain]) expect(inside).toBeGreaterThan(0);
        if (kind === 'rock') expect(footprints('rock').length).toBeGreaterThan(0);
        expect([...new Set(bad)]).toEqual([]);
    });
});

describe('the Snow\'s own world (doc 67 §14.5)', () => {
    const biome = campBiome('snow');
    const field = decodeCampHeightfield(readGrayPng(join(APP_ROOT, 'public/maps/heightmaps/snow.png')));
    const door = readDistrictMap(terrainMapJson('snow')).anchors.get('house')!;
    const yardSquare = campYardSquare(door, 'snow');
    const tiles = yardSquare.w / CELL_PX;
    const world = campWorld(field, {
        yard: { id: EXTERIOR_ID, w: tiles, h: tiles, placed: [] },
        yardOrigin: { x: yardSquare.x, y: yardSquare.y },
    }, biome.world);
    const placements = campSceneryPlacements(campSceneryFor('snow'), world);
    const standIns = sceneryStandIns(placements, field.worldPerPx);
    const detail = { cover: 1, reach: 40 };

    it('grows no grass, flowers or ferns on the snow, and falls snow, as no other pilot camp does', () => {
        const foliage = new CampFoliage(world, foliageUniforms(), detail, biome, undefined, { crowns: CAMP_CROWNS });
        foliage.applyGraphics(graphicsPreset('ultra'));
        expect(foliage.counts().ferns).toBe(0);
        foliage.dispose();
        // No lawn: no blades to grow, so the scene asks for no lawn chunk.
        expect(biome.grass).toEqual({ share: 0 });
        expect(CAMP_3D_TERRAINS.filter(terrain => campBiome(terrain).snowfall !== undefined)).toEqual(['snow']);
    });

    it('stands a rock on each painted snow lump on every setting, and gives the ground to a standing model', () => {
        expect(standIns).toHaveLength(7);
        const plain = new CampFoliage(world, foliageUniforms(), detail, biome, undefined, { crowns: CAMP_CROWNS });
        const lumps = new CampFoliage(world, foliageUniforms(), detail, biome, standIns, { crowns: CAMP_CROWNS });
        for (const row of ['software', 'low', 'high'] as const) {
            plain.applyGraphics(graphicsPreset(row));
            lumps.applyGraphics(graphicsPreset(row));
            expect(lumps.counts().rocks - plain.counts().rocks, row).toBe(7);
        }
        // Each lump's model standing takes its rock away (its keep-out circle, as `CampScenery.keepOut` gives it).
        lumps.setKeepOut(standIns.map(s => ({ x: s.x, z: s.z, r: s.r + 0.05 })));
        plain.setKeepOut(standIns.map(s => ({ x: s.x, z: s.z, r: s.r + 0.05 })));
        expect(lumps.counts().rocks).toBe(plain.counts().rocks);
        plain.dispose();
        lumps.dispose();
    });

    it('lays the dais\'s stone into the snow under its model\'s spot', () => {
        const [mark] = biome.world.marks ?? [];
        const dais = placements.find(p => p.kind === 'snowflake_dais')!;
        expect(dais.x / field.worldPerPx).toBeCloseTo(mark.x, 6);
        expect(dais.z / field.worldPerPx).toBeCloseTo(mark.y, 6);
        const at = (px: number, py: number) => world.groundColour(px * field.worldPerPx, py * field.worldPerPx, 0, new THREE.Color());
        const stone = at(mark.x, mark.y);
        const snow = at(mark.x, mark.y + mark.r + 40);
        expect(stone.equals(snow)).toBe(false);
        expect(stone.b).toBeGreaterThan(stone.r);
    });
});

describe('the Garden\'s own world (doc 67 §14.6)', () => {
    const biome = campBiome('garden');
    const field = decodeCampHeightfield(readGrayPng(join(APP_ROOT, 'public/maps/heightmaps/garden.png')));
    const door = readDistrictMap(terrainMapJson('garden')).anchors.get('house')!;
    const yardSquare = campYardSquare(door, 'garden');
    const tiles = yardSquare.w / CELL_PX;
    const world = campWorld(field, {
        yard: { id: EXTERIOR_ID, w: tiles, h: tiles, placed: [] },
        yardOrigin: { x: yardSquare.x, y: yardSquare.y },
    }, biome.world);
    const detail = { cover: 1, reach: 40 };
    const hedges = hedgePlants(biome.cover.hedges ?? [], field.worldPerPx);

    it('stands the hedges on every setting, whatever the keep-out: the hedges are the path\'s walls (solid mounds on the software row)', () => {
        expect(hedges.length).toBeGreaterThan(60);
        const foliage = new CampFoliage(world, foliageUniforms(), detail, biome, undefined, { crowns: CAMP_CROWNS });
        const bare = new CampFoliage(world, foliageUniforms(), detail, { ...biome, cover: { ...biome.cover, hedges: [] } }, undefined, { crowns: CAMP_CROWNS });
        for (const row of ['software', 'low', 'high', 'ultra'] as const) {
            foliage.applyGraphics(graphicsPreset(row));
            bare.applyGraphics(graphicsPreset(row));
            // On the software row each is an opaque mound (`solidBush`), not leaf cards: the same walls, one draw.
            expect(foliage.counts().bushes - bare.counts().bushes, row).toBe(hedges.length);
            const solid = foliage.group.getObjectByName('camp-3d-hedge-solid') as THREE.InstancedMesh;
            expect(solid.visible ? solid.count : 0, row).toBe(row === 'software' ? hedges.length : 0);
        }
        // A keep-out over the whole camp clears the scatter, never a wall.
        foliage.applyGraphics(graphicsPreset('software'));
        foliage.setKeepOut([{ x: world.centre.x, z: world.centre.z, r: 1_000 }]);
        expect(foliage.counts().bushes).toBeGreaterThanOrEqual(hedges.length);
        foliage.dispose();
        bare.dispose();
    });

    it('covers every hedge wall line from its first point to its last: no gap, so no invisible wall (#4818)', () => {
        const wpp = field.worldPerPx;
        for (const [row, hedge] of (biome.cover.hedges ?? []).entries()) {
            const pts = hedge.points.map(([x, y]) => [x * wpp, y * wpp] as const);
            const gaps: string[] = [];
            for (let i = 1; i < pts.length; i++) {
                const [ax, az] = pts[i - 1];
                const [bx, bz] = pts[i];
                const steps = Math.ceil(Math.hypot(bx - ax, bz - az) / 0.02);
                for (let k = 0; k <= steps; k++) {
                    const x = ax + ((bx - ax) * k) / steps;
                    const z = az + ((bz - az) * k) / steps;
                    // Inside a plant's leafy core, not at its ragged rim.
                    if (!hedges.some(p => Math.hypot(p.x - x, p.z - z) < 0.75 * HEDGE_BUSH_REACH * p.s)) gaps.push(`row ${row} (${(x / wpp).toFixed(0)},${(z / wpp).toFixed(0)})`);
                }
            }
            expect(gaps).toEqual([]);
        }
    });

    it('grows each hedge natural: three kinds, varied width and height, no constant spacing, the front on the line and the rest back in the meadow', () => {
        const wpp = field.worldPerPx;
        expect(new Set(hedges.map(p => p.v))).toEqual(new Set([0, 1, 2]));
        const widths = hedges.map(p => p.s);
        const heights = hedges.map(p => p.sy / p.s);
        expect(Math.max(...widths) / Math.min(...widths)).toBeGreaterThan(1.5);
        expect(Math.max(...heights) / Math.min(...heights)).toBeGreaterThan(1.4);
        const steps = hedges.slice(1).map((p, i) => Math.hypot(p.x - hedges[i].x, p.z - hedges[i].z)).filter(step => step < 1);
        const mean = steps.reduce((sum, step) => sum + step, 0) / steps.length;
        const spread = Math.sqrt(steps.reduce((sum, step) => sum + (step - mean) ** 2, 0) / steps.length);
        expect(spread / mean).toBeGreaterThan(0.2);
        // Every plant within its row's depth of the line, none reaching nearer the path than a front bush on it.
        for (const hedge of biome.cover.hedges ?? []) {
            const pts = hedge.points.map(([x, y]) => [x * wpp, y * wpp] as const);
            const own = hedgePlants([hedge], wpp);
            for (const p of own) {
                let d = Infinity;
                for (let i = 1; i < pts.length; i++) {
                    const [ax, az] = pts[i - 1];
                    const [bx, bz] = pts[i];
                    const l2 = (bx - ax) ** 2 + (bz - az) ** 2;
                    const t = Math.min(1, Math.max(0, ((p.x - ax) * (bx - ax) + (p.z - az) * (bz - az)) / l2));
                    d = Math.min(d, Math.hypot(p.x - ax - (bx - ax) * t, p.z - az - (bz - az) * t));
                }
                expect(d + HEDGE_BUSH_REACH * p.s).toBeLessThanOrEqual(HEDGE_DEPTH * hedge.scale + 1e-9);
                expect(HEDGE_BUSH_REACH * p.s - d).toBeLessThanOrEqual(HEDGE_BUSH_REACH * hedge.scale + 1e-9);
            }
        }
    });

    it('stands a few specimen shrubs in the meadows behind the hedges, from the shrubs\' density up, and no more rows', () => {
        const specimens = hedgeSpecimens(biome.cover.hedges ?? [], field.worldPerPx);
        expect(specimens.length).toBeGreaterThanOrEqual(3);
        expect(specimens.length).toBeLessThanOrEqual(8);
        const foliage = new CampFoliage(world, foliageUniforms(), detail, biome, undefined, { crowns: CAMP_CROWNS });
        const at = new THREE.Vector3();
        const m = new THREE.Matrix4();
        const shrubFeet = () => foliage.group.children
            .filter((c): c is THREE.InstancedMesh => c instanceof THREE.InstancedMesh && c.name.startsWith('camp-3d-shrub:'))
            .flatMap(mesh => Array.from({ length: mesh.count }, (_, i) => (mesh.getMatrixAt(i, m), at.setFromMatrixPosition(m).clone())));
        foliage.applyGraphics(graphicsPreset('medium'));
        const shown = shrubFeet();
        for (const s of specimens) expect(shown.some(p => Math.hypot(p.x - s.x, p.z - s.z) < 1e-6), `${s.kind} at ${s.x},${s.z}`).toBe(true);
        foliage.applyGraphics(graphicsPreset('low'));
        expect(shrubFeet()).toEqual([]);
        foliage.dispose();
    });

    it('grows its flowers as the bloom models in its beds, the meadows and the raised lawn, and no procedural head', () => {
        // The beds themselves, and that every single keeps to them, are `camp-3d-wild-flowers.spec.ts`'s;
        // the wild flowers' beds are the retired patches' (`flowerAreas`, whose draws are still spent).
        expect(biome.cover.wildFlowers?.areas).toEqual(biome.cover.flowerAreas);
        const foliage = new CampFoliage(world, foliageUniforms(), detail, biome, undefined, { crowns: CAMP_CROWNS });
        foliage.applyGraphics(graphicsPreset('ultra'));
        expect(foliage.group.getObjectByName('camp-3d-flower-heads')).toBeUndefined();
        foliage.dispose();
    });
});

describe('the Cliff\'s own world (doc 67 §14.7)', () => {
    const biome = campBiome('cliff');
    const field = decodeCampHeightfield(readGrayPng(join(APP_ROOT, 'public/maps/heightmaps/cliff.png')));
    const door = readDistrictMap(terrainMapJson('cliff')).anchors.get('house')!;
    const yardSquare = campYardSquare(door, 'cliff');
    const tiles = yardSquare.w / CELL_PX;
    const world = campWorld(field, {
        yard: { id: EXTERIOR_ID, w: tiles, h: tiles, placed: [] },
        yardOrigin: { x: yardSquare.x, y: yardSquare.y },
    }, biome.world);
    const placements = campSceneryPlacements(campSceneryFor('cliff'), world);
    const standIns = sceneryStandIns(placements, field.worldPerPx);
    const detail = { cover: 1, reach: 40 };

    it('lines each fence box with stand-in rocks on every setting, each inside its box', () => {
        // A run's panels share their piece's box (`sceneryPanels`): five fence boxes, however many panels.
        const solids = [...new Map(placements.filter(p => p.solid).map(p => [p.solid, p])).values()];
        expect(solids).toHaveLength(5);
        const inBox = (s: { x: number; z: number }) => solids.some(p => {
            const b = p.solid!;
            const [x, y] = [s.x / field.worldPerPx, s.z / field.worldPerPx];
            return x >= b.x && x <= b.x + b.w && y >= b.y && y <= b.y + b.h;
        });
        expect(standIns.every(inBox)).toBe(true);
        // A 104 px rail is six or seven rocks, not one in its middle.
        expect(standIns.length).toBeGreaterThanOrEqual(5 + 2 * 3);
        const plain = new CampFoliage(world, foliageUniforms(), detail, biome, undefined, { crowns: CAMP_CROWNS });
        const lined = new CampFoliage(world, foliageUniforms(), detail, biome, standIns, { crowns: CAMP_CROWNS });
        for (const row of ['software', 'low', 'high'] as const) {
            plain.applyGraphics(graphicsPreset(row));
            lined.applyGraphics(graphicsPreset(row));
            expect(lined.counts().rocks - plain.counts().rocks, row).toBe(standIns.length);
        }
        plain.dispose();
        lined.dispose();
    });

    it('grows nothing down the drop\'s face or under its clouds', () => {
        const foliage = new CampFoliage(world, foliageUniforms(), detail, biome, undefined, { crowns: CAMP_CROWNS });
        foliage.applyGraphics({ ...graphicsPreset('ultra'), impostorFrom: 1000, drawDistance: 1000 });
        const m = new THREE.Matrix4();
        const at = new THREE.Vector3();
        const fallen: string[] = [];
        for (const child of foliage.group.children) {
            if (!(child instanceof THREE.InstancedMesh)) continue;
            for (let i = 0; i < child.count; i++) {
                child.getMatrixAt(i, m);
                at.setFromMatrixPosition(m);
                if (world.fallAt(at.x, at.z) > 0) fallen.push(`${child.name} (${at.x.toFixed(1)},${at.z.toFixed(1)})`);
            }
        }
        expect(fallen).toEqual([]);
        foliage.dispose();
        // Its lawn is blades (2026-11-23), both layers rooted above the drop.
        const grass = new CampBladeGrass(world, foliageUniforms(), { seed: 'cliff', share: biome.grass.share, look: biome.grass.blades });
        grass.applyGraphics(graphicsPreset('ultra'));
        expect(grass.count).toBeGreaterThan(0);
        for (const of of [grass.scatter, grass.under]) {
            for (let i = 0; i < of.count; i++) {
                if (world.fallAt(of.root[i * 4], of.root[i * 4 + 2]) > 0) expect.fail(`a blade at ${of.root[i * 4]},${of.root[i * 4 + 2]} on the drop`);
            }
        }
        grass.dispose();
    });

    it('drops the ground past the painting\'s lip below the cloud sea, and keeps the ledge where the walker stands', () => {
        const { drop } = biome.world;
        expect(drop).toBeDefined();
        const wpp = field.worldPerPx;
        // Past the face, the foot of the fall lies under the clouds.
        expect(world.heightAt(396 * wpp, 500 * wpp)).toBeLessThan(world.lipY! - drop!.clouds.below);
        // The ledge under the door, the spawn and the signs stands on the heightfield.
        for (const name of ['house', 'spawn', 'sign']) {
            const p = readDistrictMap(terrainMapJson('cliff')).anchors.get(name)!;
            expect(world.fallAt(p.x * wpp, p.y * wpp), name).toBe(0);
        }
    });
});

describe('the cover after the procedural flower heads went (2026-11-23)', () => {
    /**
     * Every camp's trees, ferns, bushes, shrubs and rocks at Ultra, each draw's
     * instance matrices and tints, hashed (FNV-1a over their float bits),
     * with how many instances stand: recorded on the code that still drew
     * the heads. The heads' draws are still spent from the cover's stream
     * (`spendRetiredFlowerDraws`), so nothing else moved; a change here
     * moves every camp's cover. Re-recorded for the Forest and the Garden on
     * purpose for #4818: their bushes and shrubs are clumps, from a stream of
     * the camp's own, their ferns and rocks thinned off the lens, and the
     * Garden's hedges natural hedges with specimen shrubs behind them. Then
     * for each of the five other camps, one at a time, as its own row's
     * clumps landed (the Cliff, the Cave Stop, the Canyon, the Spring, the
     * Snow). Re-taken 2026-12-21 for every camp when its trees were cut to
     * `forest.grown`; the cover's own tables (`camp-3d-cover.spec.ts`,
     * `camp-3d-clumps.spec.ts`) held, so nothing but trees went.
     */
    const FINGERPRINTS: Readonly<Record<string, readonly [string, number]>> = {
        forest: ['a6247843', 930], cavestop: ['cbf73b', 1104], spring: ['57e0e7ec', 943], snow: ['ea76f140', 649],
        garden: ['ba7a9ba0', 671], cliff: ['2e7f2053', 249], canyon: ['9a15dfd5', 349],
    };

    it.each(CAMP_3D_TERRAINS)('stands the %s camp\'s cover exactly where it stood', (id: TerrainId) => {
        const field = decodeCampHeightfield(readGrayPng(join(APP_ROOT, `public/maps/heightmaps/${id}.png`)));
        const ground = campGround(terrainFor(id), readDistrictMap(terrainMapJson(id)))!;
        const size = exteriorSize(0);
        const facts = campPlotFacts(ground, { origin: yardOrigin(ground.door, 0, size), size, room: { id: EXTERIOR_ID, ...size, placed: [] }, dressing: [] }, null);
        const biome = campBiome(id);
        const world = campWorld(field, facts, biome.world);
        const foliage = new CampFoliage(world, foliageUniforms(), FULL_FOLIAGE, biome, [], { seed: id, keepOut: campCoverKeepOut(facts, world), crowns: CAMP_CROWNS });
        foliage.applyGraphics(graphicsPreset('ultra'));
        let hash = 0x811c9dc5;
        let instances = 0;
        const fold = (array: ArrayLike<number>, floats: number) => {
            const bits = new Uint32Array(new Float32Array(Array.from({ length: floats }, (_, i) => array[i])).buffer);
            for (const v of bits) hash = Math.imul(hash ^ v, 0x01000193) >>> 0;
        };
        for (const mesh of foliage.group.children.filter((c): c is THREE.InstancedMesh => c instanceof THREE.InstancedMesh)) {
            fold(mesh.instanceMatrix.array, mesh.count * 16);
            if (mesh.instanceColor) fold(mesh.instanceColor.array, mesh.count * 3);
            instances += mesh.count;
        }
        expect([hash.toString(16), instances]).toEqual(FINGERPRINTS[id]);
        foliage.dispose();
    });
});
