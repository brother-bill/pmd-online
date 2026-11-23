import { readFileSync } from 'node:fs';
import type Phaser from 'phaser';
import { describe, expect, it, vi } from 'vitest';
import OBJECTS from '../../../../../testing/fixtures/objects-manifest.json';
import FRAMES from '../../../../../testing/fixtures/sprite-frame-sizes.json';
import ZONE_MANIFEST from '../../../../../testing/fixtures/zone-manifest.json';
import { decodeRuns, loadPixelFixture, paintingFacts, standInPainting } from '../../../../../testing/zone-pixels/pixel-fixtures';
import { reachGrid, mapReach, type ObstacleFixture } from '../../../../../testing/station-reach';
import { rosterBodies, type SpriteFrameSizes } from '../../../../../testing/sprite-frames';
import { BALANCE } from '../../../../shared/config/balance.config';
import { ZONE_REGISTRY } from '../../../../shared/config/zones/zone-registry';
import type { MapRect } from '../../../../core/scenes/district-kit/district-map';
import type { PixelBuffer } from '../../../../core/scenes/district-kit/district-water-mask';
import type { ZoneAmbienceDependencies, ZoneAmbienceSpec, ZoneMood } from '../../../../shared/lib/zone-ambience/zone-ambience-contract';
import { parseZoneAmbienceSpec } from '../../../../shared/lib/zone-ambience/zone-ambience-contract';
import { zoneMoodFor } from '../../../../shared/lib/zone-ambience/zone-mood';
import { rasterWaterRegions, type RasterWaterRegion } from '../../../../core/scenes/district-kit/ambience/water/water-regions';
import { WaterRenderer, ZoneAmbienceBudget } from '../../../../core/scenes/district-kit/ambience/water/water-renderer';
import { objectSheetFor } from '../district/object-sheet';
import { colliderCovers, zoneLampFootprint } from './zone-lamp-footprint';

/**
 * The ten cave, ruin and glacier Friend Areas' ambience sidecars (parent
 * #4613): the night's mood, the glows painted into the art, the lamps the
 * night stands on the painting, and the water and ice the art paints. Every
 * claim reads what the zone pixel generator derived from the painting
 * (`src/testing/zone-pixels/zone-ambience-caves-ruins-glacier.derive.ts`:
 * its size, the color nearest each light, the pool and ice color classes),
 * held to the zone manifest whose byte pins the generator audits, or the
 * map's own emitted collision.
 */
const manifest = ZONE_MANIFEST;

interface DerivedLight { id: string; x: number; y: number; radius: number; color: string; nearest: number }
const DERIVED = loadPixelFixture<{
    /** Per sidecar, each light as the generator read it, and the RGB distance to the nearest painted color within half its radius. */
    lights: Record<string, DerivedLight[]>;
    /** 0 another color, 1 a speck of the pool teals, 2 a pool (a teal component of 100 px or more). */
    'echo-cave': { width: number; height: number; pools: number[] };
    /** Bits: 1 the inlaid snowflake's color, 2 the disc rim's colors, 4 pale (blue at least 150 and the largest channel). */
    'frigid-cavern': { width: number; height: number; classes: number[] };
}>('zone-ambience-caves-ruins-glacier');

interface Area { slug: string; group: string; mood: ZoneMood; water: string[] }
const AREAS: Area[] = [
    { slug: 'echo-cave', group: 'Caves', mood: 'underground',
        water: ['arm-pool-east', 'arm-pool-west', 'crevice-pool-east', 'crevice-pool-west'] },
    { slug: 'dragon-cave', group: 'Caves', mood: 'underground', water: [] },
    { slug: 'boulder-cave', group: 'Caves', mood: 'underground', water: [] },
    { slug: 'cryptic-cave', group: 'Caves', mood: 'underground', water: [] },
    { slug: 'decrepit-lab', group: 'Ruins', mood: 'eerie', water: [] },
    { slug: 'power-plant', group: 'Ruins', mood: 'underground', water: [] },
    { slug: 'ancient-ruins', group: 'Relics', mood: 'underground', water: [] },
    { slug: 'aged-chamber-an', group: 'Relics', mood: 'eerie', water: [] },
    { slug: 'aged-chamber-o', group: 'Relics', mood: 'eerie', water: [] },
    { slug: 'frigid-cavern', group: 'Glacier', mood: 'underground', water: ['ice-disc'] },
];

/** The painting's stand-in (its size and real alpha, all the parse and the visit budget read), and the sidecar rastered over it. */
interface Painting { image: PixelBuffer; input: unknown; spec: ZoneAmbienceSpec; rasters: RasterWaterRegion[]; owner: Int16Array }
const paintings = new Map<string, Painting>();
function painting(slug: string): Painting {
    const cached = paintings.get(slug);
    if (cached) return cached;
    const record = manifest.zones.find(row => row.slug === slug)!;
    const facts = paintingFacts(record.image);
    expect([facts.width, facts.height], `${slug} is the painting the sidecar was authored on`).toEqual([record.width, record.height]);
    const image = standInPainting(record.image);
    const input: unknown = JSON.parse(readFileSync(`public/zone-ambience/${slug}.json`, 'utf8'));
    const spec = parseZoneAmbienceSpec(input, slug, { width: image.width, height: image.height });
    expect(spec, `${slug} sidecar parses strictly against its native painting`).not.toBeNull();
    const rasters = rasterWaterRegions(spec!);
    const owner = new Int16Array(image.width * image.height).fill(-1);
    rasters.forEach((raster, index) => raster.mask.data.forEach((on, p) => { if (on) owner[p] = index; }));
    const art = { image, input, spec: spec!, rasters, owner };
    paintings.set(slug, art);
    return art;
}

const fixture = (slug: string) => JSON.parse(readFileSync(`src/testing/fixtures/zone-${slug}-obstacles.json`, 'utf8')) as ObstacleFixture;
const sheetOf = (key: string) => OBJECTS.sheets.find(sheet => sheet.key === key);
const loader = { exists: (_category: string, key: string) => !!sheetOf(key) };

/** The footprints the lamps stand up at run time: only a foot on walkable ground gets one (`ZoneLamps`). */
function lampFootprints(spec: ZoneAmbienceSpec, map: ObstacleFixture): MapRect[] {
    return (spec.lamps ?? []).filter(lamp => !colliderCovers(lamp, map.colliders))
        .map(lamp => zoneLampFootprint(lamp, sheetOf(objectSheetFor(loader, lamp.sheet)!)!.frame_width));
}

/** Mount the shipped water renderer on the painting's stand-in: the visit budget, not arithmetic, decides what mounts. */
async function mountedWater(art: Painting) {
    const sprite = () => {
        const object = {
            once: vi.fn(), destroy: vi.fn(), texture: { key: '' },
            setOrigin: () => object, setDepth: () => object, setName: () => object, setFrame: () => object,
            setTint: () => object, setPosition: () => object, setScale: () => object, setCrop: () => object,
            setVisible: () => object, setAlpha: () => object,
        };
        return object;
    };
    const textures = new Map<string, object>([['painting', {}]]);
    const scene = {
        events: { on: vi.fn(), once: vi.fn(), off: vi.fn() },
        add: { sprite: vi.fn(sprite) },
        textures: {
            exists: (key: string) => textures.has(key), get: (key: string) => textures.get(key),
            remove: (key: string) => textures.delete(key),
            createCanvas: (key: string) => {
                const texture = { getContext: () => ({ createImageData: (w: number, h: number) => ({ data: new Uint8ClampedArray(w * h * 4) }), putImageData: vi.fn() }),
                    add: vi.fn(), refresh: vi.fn() };
                textures.set(key, texture);
                return texture;
            },
        },
    } as unknown as Phaser.Scene;
    const dependencies: ZoneAmbienceDependencies = {
        isVisitValid: () => true, reducedMotion: () => false,
        lightingFrame: () => ({ tint: 0xffffff, duskMix: 0, nightStrength: 0, emissiveStrength: 0, shadow: { x: 0, y: 0 }, lightModulation: 1 }),
    };
    const renderer = new WaterRenderer(scene, art.spec, dependencies, {
        paintingKey: 'painting', budget: new ZoneAmbienceBudget(),
        pixels: { width: art.image.width, height: art.image.height, data: new Uint8ClampedArray(art.image.data) },
    });
    const ready = await renderer.ready;
    const diagnostics = renderer.diagnostics();
    renderer.destroy();
    return { ready, diagnostics };
}

describe('cave, ruin and glacier Friend Area sidecars', () => {
    it('are the ten Friend Areas of the Caves, Ruins, Relics and Glacier groups', () => {
        const groups = new Set(['Caves', 'Ruins', 'Relics', 'Glacier']);
        const rows = ZONE_REGISTRY.filter(row => row.kind === 'friend-area' && !!row.group && groups.has(row.group)).map(row => row.slug);
        expect(rows.sort()).toEqual(AREAS.map(area => area.slug).sort());
    });

    describe.each(AREAS)('$slug', area => {
        it('is authored on the registry painting at its native size, and parses to exactly what it says', () => {
            const art = painting(area.slug);
            const row = ZONE_REGISTRY.find(entry => entry.slug === area.slug)!;
            const record = manifest.zones.find(entry => entry.slug === area.slug)!;
            expect(row).toMatchObject({ image: record.image, sourceId: record.source, group: area.group, kind: 'friend-area' });
            expect(art.spec.painting).toEqual({ width: record.width, height: record.height });
            expect(art.spec).toStrictEqual(art.input);
            // No biome override: particles stay what the registry tags infer.
            expect(art.spec.biome).toBeUndefined();
        });

        it(`grades its night as ${area.mood}`, () => {
            const { spec } = painting(area.slug);
            const row = ZONE_REGISTRY.find(entry => entry.slug === area.slug)!;
            expect(spec.mood).toBe(area.mood);
            expect(zoneMoodFor(row, spec)).toBe(area.mood);
        });

        it('has at least one light source, and each painted light sits on the glow it names', () => {
            const { spec } = painting(area.slug);
            const lights = spec.lights ?? [];
            expect(lights.length, 'a painted light').toBeGreaterThan(0);
            expect(lights.length + (spec.lamps ?? []).length).toBeLessThanOrEqual(BALANCE.zoneAmbience.limits.maxLights + BALANCE.zoneAmbience.limits.maxLamps);
            // The generator measured these lights: a moved, resized or recolored one is measured again first.
            const derived = DERIVED.lights[area.slug] ?? [];
            expect(derived.map(({ id, x, y, radius, color }) => ({ id, x, y, radius, color })), 'the lights the generator measured')
                .toEqual(lights.map(({ id, x, y, radius, color }) => ({ id, x, y, radius, color })));
            for (const light of derived) {
                // Within half its radius the painting carries the color the light casts.
                expect(light.nearest, `${light.id} ${light.color} at ${light.x},${light.y}`).toBeLessThanOrEqual(64);
            }
        });

        it('stands every lamp on single-frame objects art the manifest carries, whole on the painting', () => {
            const { spec } = painting(area.slug);
            for (const lamp of spec.lamps ?? []) {
                const key = objectSheetFor(loader, lamp.sheet);
                expect(key, `${lamp.id}: ${lamp.sheet} is in objects-manifest.json`).toBe(lamp.sheet);
                const sheet = sheetOf(key!)!;
                expect([sheet.rows, sheet.frames_per_row], lamp.id).toEqual([1, 1]);
                const art = { x: lamp.x - sheet.frame_width / 2, y: lamp.y - sheet.frame_height, w: sheet.frame_width, h: sheet.frame_height };
                expect(art.x, lamp.id).toBeGreaterThanOrEqual(0);
                expect(art.y, lamp.id).toBeGreaterThanOrEqual(0);
                expect(art.x + art.w, lamp.id).toBeLessThanOrEqual(spec.painting.width);
                // The lit point is the lamp's own head, inside its art.
                const head = { x: lamp.x + lamp.lightOffset.x, y: lamp.y + lamp.lightOffset.y };
                expect(head.x, lamp.id).toBeGreaterThan(art.x);
                expect(head.x, lamp.id).toBeLessThan(art.x + art.w);
                expect(head.y, lamp.id).toBeGreaterThan(art.y);
                expect(head.y, lamp.id).toBeLessThan(lamp.y);
            }
        });

        it('keeps every lamp and its footprint off painted water and ice', () => {
            const art = painting(area.slug);
            const map = fixture(area.slug);
            for (const lamp of art.spec.lamps ?? []) {
                const rect = zoneLampFootprint(lamp, sheetOf(lamp.sheet)!.frame_width);
                for (let y = Math.floor(rect.y); y < rect.y + rect.h; y++) for (let x = Math.floor(rect.x); x < rect.x + rect.w; x++) {
                    expect(art.owner[y * art.image.width + x], `${lamp.id} over water at ${x},${y}`).toBe(-1);
                }
            }
            expect(lampFootprints(art.spec, map).length).toBeLessThanOrEqual((art.spec.lamps ?? []).length);
        });

        describe.each(rosterBodies(FRAMES as SpriteFrameSizes))('$label walker', body => {
            it('walks every road the map had before the lamps stood up, and loses no ground but theirs', () => {
                const { spec } = painting(area.slug);
                const map = fixture(area.slug);
                const spawn = map.stations!.find(station => station.name === 'spawn')!;
                const extra = lampFootprints(spec, map);
                const before = reachGrid(map, spawn, body.box);
                const after = reachGrid(map, spawn, body.box, extra);
                const reach = mapReach(map, spawn, body.box, extra);
                expect(reach.standable(spawn)).toBe(true);
                for (const exit of map.exits ?? []) {
                    expect(mapReach(map, spawn, body.box).walkInto(spawn, exit, 'E').arrived, `${exit.name} without lamps`).toBe(true);
                    expect(reach.walkInto(spawn, exit, 'E').arrived, `${exit.name} with lamps`).toBe(true);
                }
                const sealed: string[] = [];
                for (let cell = 0; cell < before.open.length; cell++) {
                    if (before.open[cell] && after.walkable[cell] && !after.open[cell]) {
                        sealed.push(`${(cell % before.cols) * before.step},${Math.floor(cell / before.cols) * before.step}`);
                    }
                }
                expect(sealed, 'ground the lamps cut off from the spawn').toEqual([]);
            });
        });
    });

    describe('Echo Cave pools', () => {
        const art = painting('echo-cave');
        /** Each pixel's class under the two teal colors Echo Cave paints its pools in (the generator's). */
        const classes = decodeRuns(DERIVED['echo-cave'].pools);

        it('are still water, one region per pool', () => {
            expect(art.spec.water.map(region => region.id).sort()).toEqual(AREAS[0].water);
            expect(art.spec.water.every(region => region.kind === 'still' && !region.holes && region.opacity === undefined)).toBe(true);
        });

        it('own painted pool and nearly all of it', () => {
            // The pools are the teal components of 100 px or more; a speck of the same teal in the rock is not one.
            expect([DERIVED['echo-cave'].width, DERIVED['echo-cave'].height]).toEqual([art.image.width, art.image.height]);
            expect(classes.length).toBe(art.owner.length);
            const wet = (p: number) => classes[p]! >= 1;
            const pools = (p: number) => classes[p] === 2;
            let owned = 0, ownedPool = 0, poolPx = 0, poolOwned = 0;
            for (let p = 0; p < art.owner.length; p++) {
                if (art.owner[p] >= 0) { owned++; if (wet(p)) ownedPool++; }
                if (pools(p)) { poolPx++; if (art.owner[p] >= 0) poolOwned++; }
            }
            expect(poolPx).toBeGreaterThan(2000);
            expect(ownedPool / owned).toBeGreaterThan(0.98);
            // The traced rings were simplified inward (`proposeWater` only ever trims water), so a pool's outermost
            // pixel stays painting: 89% measured.
            expect(poolOwned / poolPx).toBeGreaterThan(0.85);
        });

        it('mount inside the shared visit budget', async () => {
            const { ready, diagnostics } = await mountedWater(art);
            expect(ready).toBe(true);
            expect(diagnostics).toMatchObject({ state: 'ready', regionCount: 4, issues: [] });
            expect(diagnostics.retainedBytes).toBeLessThanOrEqual(BALANCE.zoneAmbience.limits.resourceBudgetBytes);
        });
    });

    describe('Frigid Cavern ice', () => {
        const art = painting('frigid-cavern');
        /** Each pixel's color class (the generator's): the snowflake inlaid in the ice, the disc's own rim, which the ice stops short of, and pale. */
        const classes = decodeRuns(DERIVED['frigid-cavern'].classes);
        const flake = (p: number) => (classes[p]! & 1) !== 0;
        const rim = (p: number) => (classes[p]! & 2) !== 0;
        const pale = (p: number) => (classes[p]! & 4) !== 0;

        it('is one faint still sheen over the frozen disc', () => {
            expect(art.spec.water).toHaveLength(1);
            const [ice] = art.spec.water;
            expect(ice).toMatchObject({ id: 'ice-disc', kind: 'still' });
            if (ice.kind !== 'still') throw new Error('still');
            expect(ice.opacity).toBeGreaterThan(0);
            expect(ice.opacity).toBeLessThanOrEqual(0.25);
        });

        it('covers the inlaid snowflake and stops inside the rim', () => {
            expect([DERIVED['frigid-cavern'].width, DERIVED['frigid-cavern'].height]).toEqual([art.image.width, art.image.height]);
            expect(classes.length).toBe(art.owner.length);
            let flakePx = 0, flakeOwned = 0, rimPx = 0, rimOwned = 0, owned = 0, paleOwned = 0;
            for (let p = 0; p < art.owner.length; p++) {
                if (flake(p)) { flakePx++; if (art.owner[p] >= 0) flakeOwned++; }
                if (rim(p)) { rimPx++; if (art.owner[p] >= 0) rimOwned++; }
                if (art.owner[p] < 0) continue;
                owned++;
                if (pale(p)) paleOwned++;
            }
            expect(flakeOwned / flakePx).toBeGreaterThan(0.95);
            // Four of the rim's color are the snowflake's own arm tips, inside the ice; none of the rim is.
            expect(rimPx).toBeGreaterThan(2000);
            expect(rimOwned).toBeLessThanOrEqual(4);
            // Ice and its blue inlay only, nothing darker: no rock, shadow or rim shading.
            expect(paleOwned / owned).toBeGreaterThan(0.99);
        });

        it('mounts inside the shared visit budget', async () => {
            const { ready, diagnostics } = await mountedWater(art);
            expect(ready).toBe(true);
            expect(diagnostics).toMatchObject({ state: 'ready', regionCount: 1, issues: [] });
        });
    });
});
