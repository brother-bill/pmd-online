import { existsSync } from 'node:fs';
import { join } from 'node:path';
import * as THREE from 'three';
import { beforeAll, describe, expect, it, vi } from 'vitest';

import { readDistrictMap } from '../../../../core/scenes/district-kit/district-map';
import { campBiome } from '../../config/camp-biome.config';
import { CAMP_3D } from '../../config/camp-3d.config';
import {
    CAMP_GROUND_COVER, CAMP_GROUND_COVER_ROWS, campGroundCoverOn, FOREST_GROUND_COVER_LOOK, GROUND_COVER_MAX_LIFT, GROUND_COVER_MAX_SIZE, groundCoverLook,
} from '../../config/camp-ground-cover.config';
import { CAMP_3D_TERRAINS } from '../../../../shared/config/camp-3d-pilot.config';
import { terrainFor, type TerrainId } from '../../../../shared/config/terrain-registry';
import { GRAPHICS_PRESET_ORDER, graphicsPreset, type GraphicsPreset } from '../../../../shared/lib/graphics/graphics-settings';
import { EXTERIOR_ID, exteriorSize } from '../../../../shared/lib/home-layout/placement';
import { setGameplayRng } from '../../../../shared/lib/util/rng';
import { readGrayPng } from '../../../../../testing/gray-png';
import { terrainMapJson } from '../../../../../testing/home-zone-maps';
import { yardOrigin } from '../../scenes/base-ground';
import { campGround } from '../../scenes/yard-camp-view';
import { BLADE_SHADER_ANCHORS, CampBladeGrass, CampBladeGround, CampBladeScatter, campLawn, patchBladeShader } from './camp-3d-blade-grass';
import { clearOfKeepOut } from './camp-3d-foliage';
import { campCoverKeepOut, grassGround, grassOffDirt } from './camp-3d-grass';
import {
    CampCoveredLawn, CampGroundCover, CampWaterField, CampWoodField, nearWater, cardTriangles, coverCards, DRAW_KINDS, GROUND_COVER_KINDS, GROUND_COVER_TRIANGLES,
    campGroundCoverShown, patchGroundCoverShader, type CampGroundCoverScatter, type GroundCoverKind,
} from './camp-3d-ground-cover';
import { lawnLush, lawnPatch } from './camp-3d-lawn-height';
import { foliageUniforms } from './camp-3d-materials';
import { decodeCampHeightfield } from './camp-heightfield';
import { campWorld } from './camp-world';

/**
 * The ground cover with the blade lawn (#4818): clover, small ferns,
 * wildflower specks and leaf litter, two instanced draws on the blades'
 * patched Lambert, on the lawn's own ground reading. Built here on the
 * real Forest camp (its heightmap, its map's ways off and Sudowoodo's
 * stall, a new player's yard), as `camp-3d-cover.spec.ts` builds the lawn.
 */

const APP_ROOT = ['.', 'apps/pmd-online']
    .map(path => join(process.cwd(), path))
    .find(root => existsSync(join(root, 'public/maps/heightmaps')))!;

const PRESETS = ['software', 'low', 'medium', 'high', 'ultra'] as const satisfies readonly GraphicsPreset[];
type Preset = (typeof PRESETS)[number];

/** The Forest's ground cover per preset, measured on this spec's build (2026-11-24; re-measured 2026-12-13 after the 19×19 re-lay, #6142, and 2026-12-25 with the shop's hut): plants per draw (low, tall), and per kind. */
const FOREST: Readonly<Record<Preset, { readonly draws: readonly [number, number]; readonly kinds: Readonly<Record<GroundCoverKind, number>> }>> = {
    software: { draws: [0, 0], kinds: { clover: 0, litter: 0, fern: 0, speck: 0 } },
    low: { draws: [0, 0], kinds: { clover: 0, litter: 0, fern: 0, speck: 0 } },
    medium: { draws: [6000, 1560], kinds: { clover: 3916, litter: 2084, fern: 1243, speck: 317 } },
    high: { draws: [8500, 2210], kinds: { clover: 5480, litter: 3020, fern: 1756, speck: 454 } },
    ultra: { draws: [10000, 2600], kinds: { clover: 6410, litter: 3590, fern: 2082, speck: 518 } },
};

/** A real camp: its heightmap, its map's ways off and Sudowoodo's stall, a new player's yard. */
function realCamp(id: TerrainId) {
    const field = decodeCampHeightfield(readGrayPng(join(APP_ROOT, `public/maps/heightmaps/${id}.png`)));
    const ground = campGround(terrainFor(id), readDistrictMap(terrainMapJson(id)))!;
    const size = exteriorSize(0);
    const facts = { yard: { id: EXTERIOR_ID, ...size, placed: [] }, yardOrigin: yardOrigin(ground.door, 0, size), exits: ground.exits, wares: ground.wares };
    const world = campWorld(field, facts, campBiome(id).world);
    const keepOut = campCoverKeepOut(facts, world);
    return { world, keepOut, ground };
}

const camp = realCamp('forest');
const build = (seed = 'forest', reading = new CampBladeGround(camp.world, camp.keepOut)) => new CampGroundCover(reading, foliageUniforms(), { seed });
/** The Ultra cover's ground reading: the lawn's, which the blades' scatters below share. */
const coverReading = new CampBladeGround(camp.world, camp.keepOut);
const cover = build('forest', coverReading);
cover.applyGraphics(graphicsPreset('ultra'));

interface Plant { readonly kind: GroundCoverKind; readonly x: number; readonly y: number; readonly z: number }

function plantsOf(of: CampGroundCoverScatter, n = of.count): Plant[] {
    return Array.from({ length: n }, (_, i) => ({ kind: of.kindOf(i), x: of.root[i * 4], y: of.root[i * 4 + 1], z: of.root[i * 4 + 2] }));
}

const plants = [...plantsOf(cover.low), ...plantsOf(cover.tall)];

/**
 * Where two scatter arrays first differ, or null when they hold the same
 * values (`Object.is` per element, the rule `toEqual` applies to numbers).
 * `toEqual` walks a typed array through its generic deep equality, which
 * cost ~720 ms on one CPU for one cover's five arrays twice over, more than
 * the two builds it was comparing (measured 2026-12-07). This is the same check
 * in a few ms, and a failure still names the index and both values.
 */
function firstDifference(a: ArrayLike<number>, b: ArrayLike<number>): string | null {
    if (a.length !== b.length) return `length ${a.length} vs ${b.length}`;
    for (let i = 0; i < a.length; i++) if (!Object.is(a[i], b[i])) return `[${i}]: ${a[i]} vs ${b[i]}`;
    return null;
}
const mean =(xs: readonly number[]) => xs.reduce((s, v) => s + v, 0) / Math.max(1, xs.length);

describe('the ground cover\'s cards', () => {
    it('is two draws of leaf cards: three cards of three rows (12 triangles), five of four (30)', () => {
        for (const draw of ['low', 'tall'] as const) {
            const { leaves, rows } = CAMP_GROUND_COVER[draw];
            const cards = coverCards(leaves, rows);
            expect(cards.position.length / 3, draw).toBe(leaves * rows * 2);
            expect(cards.index.length / 3, draw).toBe(GROUND_COVER_TRIANGLES[draw]);
            expect(GROUND_COVER_TRIANGLES[draw]).toBe(leaves * cardTriangles(rows));
            // x across at ±1, y up the card 0..1, z the card's index.
            const zs = new Set(Array.from({ length: cards.position.length / 3 }, (_, v) => cards.position[v * 3 + 2]));
            expect([...zs].sort()).toEqual(Array.from({ length: leaves }, (_, i) => i));
            expect(Math.max(...cards.index)).toBe(leaves * rows * 2 - 1);
        }
        expect([GROUND_COVER_TRIANGLES.low, GROUND_COVER_TRIANGLES.tall]).toEqual([12, 30]);
    });

    it('fits every kind\'s range in its bytes, in every camp\'s look', () => {
        for (const id of CAMP_3D_TERRAINS) {
            const look = groundCoverLook(id);
            for (const kind of GROUND_COVER_KINDS) {
                const { size } = look[kind];
                expect(size.min + size.spread, `${id} ${kind}`).toBeLessThanOrEqual(GROUND_COVER_MAX_SIZE);
                const of = look[kind];
                if ('lift' in of) expect(of.lift.min + of.lift.spread, `${id} ${kind}`).toBeLessThanOrEqual(GROUND_COVER_MAX_LIFT);
            }
            // A camp grows each draw's share of its count, never more.
            expect([look.draws.low, look.draws.tall].every(share => share >= 0 && share <= 1), id).toBe(true);
        }
        expect(groundCoverLook('forest')).toBe(FOREST_GROUND_COVER_LOOK);
    });

    it('keeps its triangles within its own budget at Ultra, and the density\'s share of it at every preset', () => {
        const full = CAMP_GROUND_COVER.low.count * GROUND_COVER_TRIANGLES.low + CAMP_GROUND_COVER.tall.count * GROUND_COVER_TRIANGLES.tall;
        expect(full).toBeLessThanOrEqual(CAMP_GROUND_COVER.triangleBudget);
        for (const preset of GRAPHICS_PRESET_ORDER) {
            const { foliageDensity } = graphicsPreset(preset);
            const most = Math.floor(CAMP_GROUND_COVER.low.count * foliageDensity) * GROUND_COVER_TRIANGLES.low
                + Math.floor(CAMP_GROUND_COVER.tall.count * foliageDensity) * GROUND_COVER_TRIANGLES.tall;
            expect(most, preset).toBeLessThanOrEqual(CAMP_GROUND_COVER.triangleBudget * foliageDensity);
        }
    });
});

/**
 * The wild flowers' triangle cap before #4818 (300,000 × the density, for
 * the drifts), which #4824 cut to the singles' measured need
 * (`CAMP_3D.wildFlowers.triangleBudget`) so the ground cover could be paid
 * from the room it gave back. The two together stay under it, so no camp
 * draws more triangles than it did before.
 */
const FLOWERS_OLD_TRIANGLE_CAP = 300_000;

/** The most the wild flowers draw at a setting: their whole budget wherever they show (every single, at any density). */
const flowerTrianglesAt = (foliageDensity: number) => (foliageDensity >= CAMP_3D.wildFlowers.fromDensity ? CAMP_3D.wildFlowers.triangleBudget : 0);

describe('the ground cover and the wild flowers, one budget', () => {
    it('keeps the two together within the flowers\' old cap at every preset: 300,000 × density', () => {
        for (const preset of PRESETS) {
            const settings = graphicsPreset(preset);
            const cover = campGroundCoverShown(settings)
                ? Math.floor(CAMP_GROUND_COVER.low.count * settings.foliageDensity) * GROUND_COVER_TRIANGLES.low
                    + Math.floor(CAMP_GROUND_COVER.tall.count * settings.foliageDensity) * GROUND_COVER_TRIANGLES.tall
                : 0;
            expect(cover + flowerTrianglesAt(settings.foliageDensity), preset).toBeLessThanOrEqual(FLOWERS_OLD_TRIANGLE_CAP * settings.foliageDensity);
            // Every camp's look draws its share of those counts, never more.
            for (const id of CAMP_3D_TERRAINS) {
                const { draws } = groundCoverLook(id);
                const camps = campGroundCoverOn(id) && campGroundCoverShown(settings)
                    ? Math.floor(Math.round(CAMP_GROUND_COVER.low.count * draws.low) * settings.foliageDensity) * GROUND_COVER_TRIANGLES.low
                        + Math.floor(Math.round(CAMP_GROUND_COVER.tall.count * draws.tall) * settings.foliageDensity) * GROUND_COVER_TRIANGLES.tall
                    : 0;
                expect(camps + flowerTrianglesAt(settings.foliageDensity), `${id} ${preset}`).toBeLessThanOrEqual(FLOWERS_OLD_TRIANGLE_CAP * settings.foliageDensity);
            }
        }
        // Its own cap and the flowers' at Ultra fit under the old one too.
        expect(CAMP_GROUND_COVER.triangleBudget + CAMP_3D.wildFlowers.triangleBudget).toBeLessThanOrEqual(FLOWERS_OLD_TRIANGLE_CAP);
    });

    it('holds on the real Forest camp: what it draws at each preset, and the flowers\' whole budget', () => {
        const fresh = build();
        for (const preset of PRESETS) {
            const settings = graphicsPreset(preset);
            fresh.applyGraphics(settings);
            expect(fresh.triangles + flowerTrianglesAt(settings.foliageDensity), preset).toBeLessThanOrEqual(FLOWERS_OLD_TRIANGLE_CAP * settings.foliageDensity);
        }
        fresh.dispose();
    });
});

/** The camps whose row is on. */
const COVERED = ['forest', 'cliff', 'cavestop', 'canyon', 'spring', 'garden'] as const satisfies readonly TerrainId[];

describe('the ground cover\'s rows', () => {
    it('has a row for every 3D camp, and the covered camps\' are on', () => {
        expect(Object.keys(CAMP_GROUND_COVER_ROWS).sort()).toEqual([...CAMP_3D_TERRAINS].sort());
        expect(CAMP_3D_TERRAINS.filter(id => campGroundCoverOn(id)).sort()).toEqual([...COVERED].sort());
        expect(campGroundCoverOn('beach')).toBe(false);
        // Every camp with a lawn grows it; the Snow has none (decided at planning).
        expect(CAMP_3D_TERRAINS.filter(id => campBiome(id).grass.share > 0).sort()).toEqual([...COVERED].sort());
        expect(campGroundCoverOn('snow')).toBe(false);
    });
});

describe('the Forest\'s ground cover, full size', () => {
    it('draws the table\'s plants at every preset, within its triangle budget', () => {
        const fresh = build();
        for (const preset of PRESETS) {
            const settings = graphicsPreset(preset);
            fresh.applyGraphics(settings);
            expect({ draws: [...fresh.counts], kinds: fresh.kindCounts() }, preset).toEqual(FOREST[preset]);
            expect(fresh.triangles, preset).toBe(fresh.counts[0] * GROUND_COVER_TRIANGLES.low + fresh.counts[1] * GROUND_COVER_TRIANGLES.tall);
            expect(fresh.triangles, preset).toBeLessThanOrEqual(CAMP_GROUND_COVER.triangleBudget * settings.foliageDensity);
        }
        fresh.dispose();
    });

    it('draws none at Low or on the software row, and reads nothing there: not the lawn\'s ground, not the wood', () => {
        const reading = new CampBladeGround(camp.world, camp.keepOut);
        const fresh = new CampGroundCover(reading, foliageUniforms(), { seed: 'forest' });
        for (const preset of ['software', 'low'] as const) {
            fresh.applyGraphics(graphicsPreset(preset));
            expect([fresh.count, fresh.triangles, ...fresh.meshes.map(mesh => mesh.visible)], preset).toEqual([0, 0, false, false]);
        }
        expect([fresh.low.count, fresh.tall.count, fresh.read, reading.read]).toEqual([0, 0, false, false]);
        fresh.applyGraphics(graphicsPreset('medium'));
        expect([fresh.read, reading.read]).toEqual([true, true]);
        fresh.applyGraphics(graphicsPreset('low'));
        expect([fresh.count, ...fresh.meshes.map(mesh => mesh.visible)]).toEqual([0, false, false]);
        fresh.dispose();
    });

    it('grows clear of every keep-out, within the lawn\'s reach, rooted just under the drawn ground', () => {
        const { centre } = camp.world;
        const reach2 = CAMP_3D.grass.reach ** 2;
        const off: string[] = [];
        for (const { kind, x, y, z } of plants) {
            if (!clearOfKeepOut(camp.keepOut, x, z)) off.push(`${kind} at ${x},${z} in a keep-out`);
            if ((x - centre.x) ** 2 + (z - centre.z) ** 2 > reach2) off.push(`${kind} at ${x},${z} out of reach`);
            if (Math.abs(y + CAMP_GROUND_COVER.sink - cover.reading.heightAt(x, z)) > 1e-4) off.push(`${kind} at ${x},${z} off the ground`);
        }
        expect(off.slice(0, 5)).toEqual([]);
        expect(plants.length).toBe(cover.count);
    });

    it('grows clover, ferns and specks on grass ground only, and litter on the tree bank or grass ground, off dirt and water', () => {
        const { world } = camp;
        const off: string[] = [];
        let onBank = 0;
        for (const { kind, x, z } of plants) {
            if (kind !== 'litter') {
                if (!grassGround(world, x, z)) off.push(`${kind} at ${x},${z} off grass ground`);
                continue;
            }
            if (world.onBank(x, z)) onBank++;
            if (!grassOffDirt(world, x, z) || world.pondField(x, z) <= 1.12 || world.fallAt(x, z) !== 0) off.push(`litter at ${x},${z} on dirt or water`);
            if (world.campDistance(x, z) > CAMP_GROUND_COVER.litter.offCamp) off.push(`litter at ${x},${z} too far off the camp`);
        }
        expect(off.slice(0, 5)).toEqual([]);
        // The litter lies under the tree bank as well as at its edge.
        const litter = plants.filter(plant => plant.kind === 'litter').length;
        expect(onBank / litter).toBeGreaterThan(0.2);
        expect(onBank / litter).toBeLessThan(0.95);
    });

    it('puts each kind where it belongs: litter in the wood, ferns at its edge, clover in the short lawn, specks in the meadows', () => {
        const wood = new CampWoodField(camp.world, cover.reading.rect);
        const sample = { edge: 0, colour: [0, 0, 0], normal: [0, 0], noise: [0, 0, 0, 0] };
        const of = (kind: GroundCoverKind) => plants.filter(plant => plant.kind === kind);
        const woodOf = (kind: GroundCoverKind) => mean(of(kind).map(({ x, z }) => wood.at(x, z)));
        expect(woodOf('litter')).toBeGreaterThan(woodOf('fern'));
        expect(woodOf('fern')).toBeGreaterThan(woodOf('clover'));
        expect(woodOf('fern')).toBeGreaterThan(woodOf('speck'));
        expect(woodOf('clover')).toBeLessThan(0.3);
        // Against the lawn's own blades, which grow everywhere on it.
        const blades = new CampBladeScatter(coverReading, 'forest', 20000);
        blades.fillTo(20000);
        const lawn = Array.from({ length: blades.count }, (_, i) => ({ x: blades.root[i * 4], z: blades.root[i * 4 + 2] }));
        // Against the blades on the ground clover and specks may take: out of the wood, well inside the lawn.
        const open = lawn.filter(({ x, z }) => wood.at(x, z) < 0.2 && cover.reading.sample(x, z, sample).edge > 0.6);
        expect(open.length).toBeGreaterThan(1000);
        // The clover in the lawn's shorter patches: the blades there are shorter than on the rest of that ground.
        const tallOf = (points: readonly { x: number; z: number }[]) => mean(points.map(({ x, z }) => lawnPatch(cover.reading.sample(x, z, sample).noise[1]).height));
        const lushOf = (points: readonly { x: number; z: number }[]) => mean(points.map(({ x, z }) => lawnLush(cover.reading.sample(x, z, sample).noise[0])));
        expect(tallOf(of('clover'))).toBeLessThan(tallOf(open) - 0.03);
        expect(lushOf(of('speck'))).toBeGreaterThan(lushOf(open) + 0.1);
        // Sparse: the fewest of the four.
        const kinds = cover.kindCounts();
        expect(Math.min(kinds.clover, kinds.litter, kinds.fern)).toBeGreaterThan(kinds.speck);
    });

    it('gives each speck a head of white, yellow or blue, and each draw only its own two kinds', () => {
        for (const draw of ['low', 'tall'] as const) {
            const of = draw === 'low' ? cover.low : cover.tall;
            const kinds = new Set(plantsOf(of).map(plant => plant.kind));
            expect([...kinds].sort(), draw).toEqual([...DRAW_KINDS[draw]].sort());
        }
        const heads = new Set<string>();
        for (let i = 0; i < cover.tall.count; i++) {
            if (cover.tall.kindOf(i) !== 'speck') continue;
            const [r, g, b] = [0, 1, 2].map(c => (cover.tall.colour[i * 4 + c] / 255) ** 2);
            heads.add(b > r && b > g ? 'blue' : b < 0.5 * r ? 'yellow' : 'white');
        }
        expect([...heads].sort()).toEqual(['blue', 'white', 'yellow']);
    });

    it('is seeded by the camp: the same plants every build, another camp\'s elsewhere, no gameplay draw, and no blade moved', () => {
        const again = build();
        const gameplay = vi.fn(() => 0.5);
        setGameplayRng(gameplay);
        again.applyGraphics(graphicsPreset('ultra'));
        expect(gameplay).not.toHaveBeenCalled();
        for (const [draw, a, b] of [['low', again.low, cover.low], ['tall', again.tall, cover.tall]] as const) {
            for (const field of ['root', 'shape', 'colour', 'ground', 'kind'] as const) {
                expect(firstDifference(a[field], b[field]), `${draw} ${field}`).toBeNull();
            }
        }
        const other = build('cliff');
        other.applyGraphics(graphicsPreset('medium'));
        expect(other.low.root.slice(0, 8)).not.toEqual(cover.low.root.slice(0, 8));
        // The blades on a reading the cover has grown on are the blades on one it never touched.
        const shared = new CampBladeScatter(coverReading, 'forest', 5000);
        const alone = new CampBladeScatter(new CampBladeGround(camp.world, camp.keepOut), 'forest', 5000);
        shared.fillTo(5000);
        alone.fillTo(5000);
        expect(firstDifference(shared.root, alone.root), 'blade root').toBeNull();
        expect(firstDifference(shared.kind, alone.kind), 'blade kind').toBeNull();
        again.dispose();
        other.dispose();
    });

    it('scatters only what a setting draws, and a denser one carries the same stream on, uploading only what is new', () => {
        const fresh = build();
        fresh.applyGraphics(graphicsPreset('medium'));
        const medium = fresh.low.count;
        const aRoot = fresh.meshes[0].geometry.getAttribute('aRoot') as THREE.InstancedBufferAttribute;
        const version = aRoot.version;
        fresh.applyGraphics(graphicsPreset('ultra'));
        expect(aRoot.version).toBeGreaterThan(version);
        expect(aRoot.updateRanges).toEqual([{ start: medium * 4, count: (fresh.low.count - medium) * 4 }]);
        expect(firstDifference(fresh.low.root, cover.low.root), 'low root').toBeNull();
        expect(firstDifference(fresh.tall.kind, cover.tall.kind), 'tall kind').toBeNull();
        fresh.dispose();
    });
});

/**
 * Each other camp's own look (#4818), on its real ground and at its lawn's
 * share (`CampBiome.grass.share`, which the scene passes). Measured on this
 * spec's build (2026-11-24): plants per draw (low, tall) and per kind at
 * Ultra, and the speck heads it may wear.
 */
const CAMP_LOOKS: Readonly<Record<Exclude<(typeof COVERED)[number], 'forest'>, {
    readonly ultra: { readonly draws: readonly [number, number]; readonly kinds: Readonly<Record<GroundCoverKind, number>> };
}>> = {
    cliff: { ultra: { draws: [2500, 1300], kinds: { clover: 0, litter: 2500, fern: 0, speck: 1300 } } },
    cavestop: { ultra: { draws: [7000, 1092], kinds: { clover: 7000, litter: 0, fern: 1092, speck: 0 } } },
    canyon: { ultra: { draws: [3200, 208], kinds: { clover: 0, litter: 3200, fern: 0, speck: 208 } } },
    // The pool's edge is a narrow band: its specks run out of tries at High, so Ultra draws High's.
    // 271 with the shop's hut (2026-12-25). 272, not 274, since the 17×17 re-lay (#6142): the band under the pool's wall is the yard's flat
    // ground now and the arrival point moved, and the edge's specks land on other tries (each shifts it).
    spring: { ultra: { draws: [8500, 271], kinds: { clover: 8500, litter: 0, fern: 0, speck: 271 } } },
    garden: { ultra: { draws: [10000, 1040], kinds: { clover: 10000, litter: 0, fern: 0, speck: 1040 } } },
};

const builtCamps = new Map<TerrainId, {
    readonly camp: ReturnType<typeof realCamp>;
    readonly cover: CampGroundCover;
    readonly plants: readonly Plant[];
    /** What the cover drew at each of `PRESETS`, in order, on its way up. */
    readonly triangles: readonly number[];
}>();
/**
 * A camp's cover at Ultra, built once. It is stepped up through every
 * preset to Ultra, each preset's triangles noted on the way, rather than
 * built at Ultra and then again from scratch for the presets: a denser
 * setting carries the same stream on (the Forest's own test above), so
 * the climb ends on the Ultra build plant for plant (every root, color
 * and kind equal in all five camps, measured 2026-12-06), and one build
 * of ~200 ms serves both.
 */
function coveredCamp(id: TerrainId) {
    let built = builtCamps.get(id);
    if (!built) {
        const real = realCamp(id);
        const cover = new CampGroundCover(new CampBladeGround(real.world, real.keepOut), foliageUniforms(), { seed: id, share: campBiome(id).grass.share });
        const triangles = PRESETS.map(preset => {
            cover.applyGraphics(graphicsPreset(preset));
            return cover.triangles;
        });
        built = { camp: real, cover, plants: [...plantsOf(cover.low), ...plantsOf(cover.tall)], triangles };
        builtCamps.set(id, built);
    }
    return built;
}

/** A plant's colour as linear r, g, b (the bytes hold its square root). */
const colourOf = (of: CampGroundCoverScatter, i: number) => [0, 1, 2].map(c => (of.colour[i * 4 + c] / 255) ** 2);

describe.each(Object.keys(CAMP_LOOKS) as (keyof typeof CAMP_LOOKS)[])('the %s\'s ground cover', id => {
    // The camp's cover is the fixture this block's three tests read. Built
    // on first use, it was charged to the Ultra test, which then built a
    // second cover through every preset: ~400 ms of allocation in one 5 s
    // test, which a loaded CI worker ran past its timeout (2026-12-06).
    beforeAll(() => { coveredCamp(id); });

    it('draws the table\'s plants at Ultra, only the kinds its look grows, within the budget at every preset with the wild flowers', () => {
        const { cover, triangles } = coveredCamp(id);
        expect({ draws: [...cover.counts], kinds: cover.kindCounts() }).toEqual(CAMP_LOOKS[id].ultra);
        const look = groundCoverLook(id);
        for (const kind of GROUND_COVER_KINDS) expect(cover.kindCounts()[kind] > 0, kind).toBe(look[kind].share > 0 || (kind === 'litter' && look.litter.lawn > 0) || (kind === 'speck' && look.speck.water.share > 0));
        PRESETS.forEach((preset, at) => {
            const settings = graphicsPreset(preset);
            expect(triangles[at], preset).toBeLessThanOrEqual(CAMP_GROUND_COVER.triangleBudget * settings.foliageDensity);
            expect(triangles[at] + flowerTrianglesAt(settings.foliageDensity), preset).toBeLessThanOrEqual(FLOWERS_OLD_TRIANGLE_CAP * settings.foliageDensity);
        });
    });

    it('grows clear of every keep-out, within the lawn\'s reach, each kind on its own ground', () => {
        const { camp: real, cover, plants: grown } = coveredCamp(id);
        const { world, keepOut } = real;
        const reach2 = CAMP_3D.grass.reach ** 2;
        const off: string[] = [];
        for (const { kind, x, y, z } of grown) {
            if (!clearOfKeepOut(keepOut, x, z)) off.push(`${kind} at ${x},${z} in a keep-out`);
            if ((x - world.centre.x) ** 2 + (z - world.centre.z) ** 2 > reach2) off.push(`${kind} at ${x},${z} out of reach`);
            if (Math.abs(y + CAMP_GROUND_COVER.sink - cover.reading.heightAt(x, z)) > 1e-4) off.push(`${kind} at ${x},${z} off the ground`);
            if (kind !== 'litter' ? !grassGround(world, x, z) : !grassOffDirt(world, x, z) || world.pondField(x, z) <= 1.12 || world.fallAt(x, z) !== 0) off.push(`${kind} at ${x},${z} off its ground`);
        }
        expect(off.slice(0, 5)).toEqual([]);
    });

    it('wears its own colours: every speck a head of its look\'s', () => {
        const { cover } = coveredCamp(id);
        const heads = groundCoverLook(id).speck.heads.map(hex => new THREE.Color(hex));
        for (let i = 0; i < cover.tall.count; i++) {
            if (cover.tall.kindOf(i) !== 'speck') continue;
            const [r, g, b] = colourOf(cover.tall, i);
            // The nearest head by hue, lightness jitter aside: the colour over its own sum.
            const near = heads.map((head, h) => ({ h, d: Math.hypot(r / (r + g + b) - head.r / (head.r + head.g + head.b), g / (r + g + b) - head.g / (head.r + head.g + head.b)) }))
                .sort((a, b2) => a.d - b2.d)[0];
            expect(near.d, `speck ${i}`).toBeLessThan(0.02);
        }
    });
});

/** Has a cover read its camp's water? Only a look that grows specks by it does. */
const heldWaterField = (of: CampGroundCover) => (of as unknown as { waterField: CampWaterField | null }).waterField !== null;

/** The share of a camp's plants of a kind that grow out of its wood (the field under 0.2). */
function openShare(id: TerrainId, kind: GroundCoverKind): number {
    const { cover, plants: grown } = coveredCamp(id);
    const wood = new CampWoodField(cover.reading.world, cover.reading.rect);
    const of = grown.filter(plant => plant.kind === kind);
    return of.filter(({ x, z }) => wood.at(x, z) < 0.2).length / Math.max(1, of.length);
}

describe('each camp\'s look, where it grows', () => {
    it('lays the Cliff\'s dry lichen over the open ledge (its `lawn`), not only at the wood\'s edge as the Forest\'s leaves', () => {
        expect(openShare('cliff', 'litter')).toBeGreaterThan(0.5);
        expect(openShare('forest', 'litter')).toBeLessThan(0.2);
    });

    it('grows the Garden\'s clover all through its lawn (its `floor`), where the Forest\'s keeps to the short patches', () => {
        const sample = { edge: 0, colour: [0, 0, 0], normal: [0, 0], noise: [0, 0, 0, 0] };
        // How much of a camp's clover stands in the lawn's long patches (past the clover's `patch.from`), over how much of
        // the open lawn's blades do (out of the wood, well inside the lawn): about 1 grows all through it, toward 0 shuns them.
        const inLong = (id: TerrainId) => {
            const { cover, plants: grown } = coveredCamp(id);
            const wood = new CampWoodField(cover.reading.world, cover.reading.rect);
            const long = (points: readonly { x: number; z: number }[]) =>
                points.filter(({ x, z }) => cover.reading.sample(x, z, sample).noise[1] > CAMP_GROUND_COVER.clover.patch.from).length / Math.max(1, points.length);
            const blades = new CampBladeScatter(cover.reading as CampBladeGround, id, 8000);
            blades.fillTo(8000);
            const open = Array.from({ length: blades.count }, (_, i) => ({ x: blades.root[i * 4], z: blades.root[i * 4 + 2] }))
                .filter(({ x, z }) => wood.at(x, z) < 0.2 && cover.reading.sample(x, z, sample).edge > 0.6);
            return long(grown.filter(plant => plant.kind === 'clover')) / long(open);
        };
        // Measured 2026-11-24: the Forest's 0.62, the Garden's 1.03.
        expect(inLong('forest')).toBeLessThan(0.75);
        expect(inLong('garden')).toBeGreaterThan(0.9);
    });

    it('grows the Spring\'s white specks along its pool (`speck.water`), and none out in the lawn', () => {
        const { camp: real, cover, plants: grown } = coveredCamp('spring');
        const { within } = groundCoverLook('spring').speck.water;
        const water = new CampWaterField(real.world, cover.reading.rect, within);
        const specks = grown.filter(plant => plant.kind === 'speck');
        expect(specks.length).toBeGreaterThan(100);
        expect(specks.filter(({ x, z }) => nearWater(water.at(x, z)) === 0).map(({ x, z }) => `${x},${z}`).slice(0, 5)).toEqual([]);
        // Within the band's reach of a wet point, eight ways.
        const wet = (x: number, z: number) => real.world.waters.some(({ rect, waterY }) =>
            x >= rect.x && x <= rect.x + rect.w && z >= rect.z && z <= rect.z + rect.h && real.world.heightAt(x, z) < waterY);
        const byWater = ({ x, z }: Plant) => Array.from({ length: 8 }, (_, k) => (k / 8) * Math.PI * 2)
            .some(a => [0.5, 1, 1.5, 2, within + 0.5].some(d => wet(x + Math.cos(a) * d, z + Math.sin(a) * d)));
        expect(specks.filter(plant => !byWater(plant)).map(({ x, z }) => `${x},${z}`).slice(0, 5)).toEqual([]);
        expect(heldWaterField(coveredCamp('forest').cover)).toBe(false);
        expect(heldWaterField(cover)).toBe(true);
    });

    it('lays the Canyon\'s straw over the open ground, narrow (its lift byte, which a leaf has none of), and only a few specks', () => {
        expect(openShare('canyon', 'litter')).toBeGreaterThan(0.5);
        const narrowOf = (id: TerrainId) => {
            const { cover } = coveredCamp(id);
            return new Set(Array.from({ length: cover.low.count }, (_, i) => i).filter(i => cover.low.kindOf(i) === 'litter').map(i => cover.low.shape[i * 4 + 1]));
        };
        expect([...narrowOf('canyon')]).toEqual([Math.round(groundCoverLook('canyon').litter.narrow * 255)]);
        // The Forest's leaves keep the leaf's width.
        expect([...narrowOf('forest')]).toEqual([0]);
        const kinds = coveredCamp('canyon').cover.kindCounts();
        expect(kinds.speck).toBeLessThan(kinds.litter / 10);
    });

    it('darkens the Cave Stop\'s clover to moss against its own lawn, more than the Forest\'s, and keeps its ferns small', () => {
        // A plant's lightness over the ground's under it, on average: its tint, jitter aside.
        const overGround = (id: TerrainId, kind: GroundCoverKind) => {
            const { cover } = coveredCamp(id);
            const of = kind === 'clover' ? cover.low : cover.tall;
            const ratios: number[] = [];
            for (let i = 0; i < of.count; i++) {
                if (of.kindOf(i) !== kind) continue;
                const plant = colourOf(of, i).reduce((a, b) => a + b, 0);
                const ground = [0, 1, 2].map(c => (of.ground[i * 4 + c] / 255) ** 2).reduce((a, b) => a + b, 0);
                ratios.push(plant / Math.max(1e-6, ground));
            }
            return mean(ratios);
        };
        expect(overGround('cavestop', 'clover')).toBeLessThan(overGround('forest', 'clover') - 0.15);
        const fernSize = (id: TerrainId) => {
            const { cover } = coveredCamp(id);
            return mean(Array.from({ length: cover.tall.count }, (_, i) => i).filter(i => cover.tall.kindOf(i) === 'fern').map(i => cover.tall.shape[i * 4]));
        };
        expect(fernSize('cavestop')).toBeLessThan(fernSize('forest') * 0.6);
    });
});

describe('CampGroundCover', () => {
    it('is two opaque draws on one material in its own group, casting nothing, receiving the sun\'s shadow', () => {
        expect(cover.group.name).toBe('camp-3d-ground-cover');
        expect(cover.group.children).toEqual(cover.meshes);
        expect(cover.meshes.map(mesh => mesh.name)).toEqual(['camp-3d-ground-cover:low', 'camp-3d-ground-cover:tall']);
        expect(cover.meshes[1].material).toBe(cover.meshes[0].material);
        for (const mesh of cover.meshes) {
            expect(mesh.geometry).toBeInstanceOf(THREE.InstancedBufferGeometry);
            // Without a normal attribute three flat-shades a Lambert mesh, the plant's normal has no varying, and the shader fails.
            expect(mesh.geometry.getAttribute('normal')).toBeDefined();
            expect(mesh.geometry.getAttribute('normal').count).toBe(mesh.geometry.getAttribute('position').count);
            expect(['aRoot', 'aShape', 'aColour', 'aGround', 'aKind'].every(name => mesh.geometry.getAttribute(name) !== undefined)).toBe(true);
            expect([mesh.castShadow, mesh.receiveShadow, mesh.frustumCulled]).toEqual([false, true, false]);
        }
        const material = cover.meshes[0].material;
        expect(material).toBeInstanceOf(THREE.MeshLambertMaterial);
        expect([material.transparent, material.depthWrite, material.side, material.fog]).toEqual([false, true, THREE.DoubleSide, true]);
        expect(material.customProgramCacheKey()).toBe('camp-ground-cover');
    });

    it('grows none for a share of 0', () => {
        const none = new CampGroundCover(new CampBladeGround(camp.world, camp.keepOut), foliageUniforms(), { seed: 'forest', share: 0 });
        none.applyGraphics(graphicsPreset('ultra'));
        expect([none.low.max, none.tall.max, none.count, ...none.meshes.map(mesh => mesh.visible)]).toEqual([0, 0, 0, false, false]);
        none.dispose();
    });
});

describe('the lawn with its cover (`campLawn`, the blades\' chunk)', () => {
    it('grows the cover beside the Forest\'s blades on their ground reading, counted apart from them', async () => {
        const lawn = await campLawn(camp.world, foliageUniforms(), { seed: 'forest', keepOut: camp.keepOut });
        expect(lawn).toBeInstanceOf(CampCoveredLawn);
        const { grass, groundCover } = lawn as CampCoveredLawn;
        expect(groundCover.reading).toBe(grass.reading);
        expect(lawn.group).toBe(grass.group);
        expect(lawn.meshes).toEqual([...grass.meshes, ...groundCover.meshes]);
        lawn.applyGraphics(graphicsPreset('high'));
        // The blades' own meshes, count and triangles hold none of the cover's.
        expect(grass.meshes.map(mesh => mesh.name)).toEqual(['camp-3d-grass:blades', 'camp-3d-grass:under']);
        expect([lawn.count, lawn.triangles]).toEqual([grass.count, grass.triangles]);
        expect(lawn.cover).toEqual({ groundCover: groundCover.count });
        expect(groundCover.counts).toEqual(FOREST.high.draws);
        lawn.applyGraphics(graphicsPreset('low'));
        expect([lawn.count, lawn.cover]).toEqual([0, { groundCover: 0 }]);
        lawn.dispose();
    });

    it('is the bare lawn on a camp whose row is off (the Snow\'s, the one off: it has no lawn of its own, so the Forest\'s ground stands in)', async () => {
        const lawn = await campLawn(camp.world, foliageUniforms(), { seed: 'snow', keepOut: camp.keepOut, share: 0.01 });
        expect(lawn).toBeInstanceOf(CampBladeGrass);
        expect(lawn.cover).toBeUndefined();
        lawn.dispose();
    });
});

describe('the ground cover\'s shader', () => {
    const lambert = () => ({
        uniforms: {} as Record<string, THREE.IUniform>,
        vertexShader: THREE.ShaderLib.lambert.vertexShader,
        fragmentShader: THREE.ShaderLib.lambert.fragmentShader,
    });
    const patched = (uniforms = foliageUniforms()) => {
        const shader = lambert();
        patchGroundCoverShader(shader, uniforms);
        return shader;
    };

    it('is the blades\' patched Lambert: the same anchors replaced, the same normal and back-light, its own plants', () => {
        const shader = patched();
        for (const anchor of BLADE_SHADER_ANCHORS.vertex.slice(1)) expect(shader.vertexShader, anchor).not.toContain(anchor);
        expect(shader.vertexShader).toContain('vec3 transformed = gcAt;');
        expect(shader.vertexShader).toContain('vec3 objectNormal = ');
        for (const anchor of ['#include <color_fragment>', '#include <normal_fragment_begin>']) expect(shader.fragmentShader).not.toContain(anchor);
        const blades = lambert();
        patchBladeShader(blades, foliageUniforms());
        const between = (source: string, from: string, to: string) => source.slice(source.indexOf(from), source.indexOf(to, source.indexOf(from)));
        // Both faces lit by the plant's own normal, and the sun through it, as a blade.
        expect(between(shader.fragmentShader, 'float faceDirection', 'vec3 nonPerturbedNormal')).toBe(between(blades.fragmentShader, 'float faceDirection', 'vec3 nonPerturbedNormal'));
        expect(shader.fragmentShader.split('clamp(vCoverUp, 0.0, 1.0)').join('bgUv.y').includes(between(blades.fragmentShader, '#include <lights_fragment_end>', '#endif'))).toBe(true);
        // The blades' distance fade, by the same numbers.
        expect(shader.vertexShader).toContain(`vCoverFade = smoothstep(${CAMP_3D.blades.fade.from.toFixed(4)}, ${CAMP_3D.blades.fade.to.toFixed(4)}, length(gcEye) - distance(uFocus, cameraPosition));`);
        expect(shader.fragmentShader).toContain('diffuseColor.rgb *= mix(gcC, vCoverGround, vCoverFade);');
        // Each kind's outline cut in the fragment.
        expect(shader.fragmentShader).toContain('if (gcKeep < 0.5) discard;');
        // A fallen leaf narrows by its lift byte (the Canyon's straw); a byte of 0 is the leaf's own width.
        expect(shader.vertexShader).toContain('float gcW = gcLen * mix(mix(0.5, 0.32 * (1.0 - aShape.y), gcLitter), 0.2, gcFern);');
    });

    it('bends in the blades\' field wind and holds still under Reduce Motion: every push is times the scene\'s `uWind`', () => {
        const uniforms = foliageUniforms();
        const shader = patched(uniforms);
        expect(shader.uniforms['uWind']).toBe(uniforms.uWind);
        expect(shader.uniforms['uTime']).toBe(uniforms.uTime);
        expect(shader.uniforms['uFocus']).toBe(uniforms.uFocus);
        const { wind } = CAMP_3D.blades;
        expect(shader.vertexShader).toContain(`campGroundNoise(gcRoot.xz * ${wind.scale.toFixed(4)} - vec2(${wind.dir[0].toFixed(4)}, ${wind.dir[1].toFixed(4)}) * (uTime * ${wind.speed.toFixed(4)}))`);
        expect(shader.vertexShader).toMatch(/float gcPush = uWind \* \(.*\) \* gcUp \* gcUp \* aKind\.y \* /);
        // The clock moves nothing but the push and the gust it is made of, and the push moves the plant once.
        const uses = shader.vertexShader.split('\n').filter(line => line.includes('uTime') && !line.startsWith('uniform'));
        expect(uses).toHaveLength(2);
        expect(uses.every(line => line.startsWith('float gcGust') || line.startsWith('float gcPush = uWind * ('))).toBe(true);
        expect(shader.vertexShader.match(/gcPush/g)).toHaveLength(2);
        expect(shader.vertexShader.match(/gcGust/g)).toHaveLength(3);
        // Reduce Motion is the scene setting `uWind` 0 on the one uniform both programs share.
        uniforms.uWind.value = 0;
        expect(shader.uniforms['uWind'].value).toBe(0);
    });

    it('weighs each kind\'s sway on the blades\' scale: the litter least, the specks most', () => {
        const sway = (i: number, of: CampGroundCoverScatter) => of.kind[i * 4 + 1];
        const byKind = (kind: GroundCoverKind, of: CampGroundCoverScatter) => {
            for (let i = 0; i < of.count; i++) if (of.kindOf(i) === kind) return sway(i, of);
            return -1;
        };
        const weights = [byKind('litter', cover.low), byKind('clover', cover.low), byKind('fern', cover.tall), byKind('speck', cover.tall)];
        expect([...weights].sort((a, b) => a - b)).toEqual(weights);
        expect(weights[0]).toBeGreaterThan(0);
    });
});
