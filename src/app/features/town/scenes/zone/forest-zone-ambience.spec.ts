import { EventEmitter } from 'node:events';
import { readFileSync } from 'node:fs';
import type Phaser from 'phaser';
import { describe, expect, it, vi } from 'vitest';
import OBJECTS from '../../../../../testing/fixtures/objects-manifest.json';
import FRAMES from '../../../../../testing/fixtures/sprite-frame-sizes.json';
import ZONE_MANIFEST from '../../../../../testing/fixtures/zone-manifest.json';
import { decodeRuns, loadPixelFixture, paintingFacts, standInPainting } from '../../../../../testing/zone-pixels/pixel-fixtures';
import { mapReach, reachGrid, type ObstacleFixture } from '../../../../../testing/station-reach';
import { rosterBodies, type SpriteFrameSizes } from '../../../../../testing/sprite-frames';
import { BALANCE } from '../../../../shared/config/balance.config';
import { ZONE_REGISTRY } from '../../../../shared/config/zones/zone-registry';
import type { SheetEntry } from '../../../../shared/lib/rendering/sheet-manifest';
import {
    parseZoneAmbienceSpec, type ZoneAmbienceDependencies, type ZoneAmbienceSpec,
} from '../../../../shared/lib/zone-ambience/zone-ambience-contract';
import { zoneMoodFor } from '../../../../shared/lib/zone-ambience/zone-mood';
import { readDistrictMap, type MapPoint, type MapRect, type TiledMapJson } from '../../../../core/scenes/district-kit/district-map';
import type { PixelBuffer } from '../../../../core/scenes/district-kit/district-water-mask';
import { rasterWaterRegions, type RasterWaterRegion } from '../../../../core/scenes/district-kit/ambience/water/water-regions';
import { WaterRenderer, ZoneAmbienceBudget } from '../../../../core/scenes/district-kit/ambience/water/water-renderer';
import { objectSheetFor } from '../district/object-sheet';
import { ZoneLamps, type ZoneLampsHost } from './zone-lamps';
import { colliderCovers } from './zone-lamp-footprint';

// The plain mock, as `zone-lamps.spec.ts` uses it: `ZoneLamps` is driven on a
// fake scene, and no `LightMapLayer` is loaded here (see that spec's note).
vi.mock('phaser', async () => (await import('../../../../../testing/phaser.mock')).phaserModuleMock());

/**
 * The forest Friend Areas' night (parent #4613): one sidecar per forest in
 * `public/zone-ambience/`, each with `mood: forest`, the water its painting
 * holds, and lamps (plus the glows already painted into the art) so every
 * forest has light after dusk.
 *
 * Everything here is read off the shipped files and what the zone pixel
 * generator derived from the native paintings
 * (`src/testing/zone-pixels/forest-zone-ambience.derive.ts`: each painting's
 * size, and the painted-water mask under each pool's color window), held to
 * the zone manifest whose byte pins the generator audits, and the lamps are
 * stood up by the real `ZoneLamps` over the objects-manifest fixture, so the
 * footprints the reach checks flood are the ones a visit really adds.
 */

const manifest = ZONE_MANIFEST;
/** Per forest with painted water: which pixels fall in the color window its pools were traced in, as runs. */
const PAINTED_WATER = loadPixelFixture<Record<string, { width: number; height: number; water: number[] }>>('forest-zone-ambience');
const SHEETS = new Map((OBJECTS.sheets as SheetEntry[]).map(sheet => [sheet.key, sheet]));
const BODIES = rosterBodies(FRAMES as SpriteFrameSizes);

interface Forest {
    slug: string;
    /** Whether the painting holds water (its color window is the generator's), or none is painted. */
    water: boolean;
    regions: readonly string[];
    /** Painted glows the sidecar lights (`lights`), by id. */
    lights: readonly string[];
}

/** The nine forest Friend Areas (registry tag `forest`, kind `friend-area`). */
const FORESTS: readonly Forest[] = [
    {
        slug: 'healing-forest', water: true,
        regions: ['north-west-pool', 'north-east-pool', 'south-west-pool', 'south-east-pool'], lights: [],
    },
    { slug: 'mushroom-forest', water: false, regions: [], lights: ['glow-cap-west', 'glow-cap-east'] },
    {
        slug: 'transform-forest', water: false, regions: [],
        lights: ['sprout-north-west', 'sprout-north-east', 'sprout-south-west', 'sprout-south-east'],
    },
    {
        slug: 'secretive-forest', water: false, regions: [],
        lights: ['stump-glow-west', 'stump-glow-east', 'clearing-glow', 'great-web'],
    },
    {
        slug: 'jungle', water: true,
        regions: ['root-pool-west', 'root-pool-south', 'root-pool-east'], lights: [],
    },
    {
        slug: 'mist-rise-forest', water: true,
        regions: ['west-pond', 'east-pond'], lights: ['mound-glow-west', 'mound-glow-east', 'stump-embers'],
    },
    { slug: 'flyaway-forest', water: false, regions: [], lights: [] },
    { slug: 'overgrown-forest', water: false, regions: [], lights: [] },
    { slug: 'energetic-forest', water: false, regions: [], lights: [] },
];

/** How far a lamp's foot may stand from ground the arrival walks on: it is seen from the path. */
const BESIDE_PATH_PX = 16;
/** A lamp keeps this clear of every station and exit, so it never crowds a walk-up or the road home. */
const STATION_CLEARANCE_PX = 32;

interface Loaded {
    input: unknown;
    spec: ZoneAmbienceSpec;
    /** The painting's stand-in: its size and real alpha, all the parse and the visit budget read of its pixels. */
    image: PixelBuffer;
    fixture: ObstacleFixture;
    map: ReturnType<typeof readDistrictMap>;
    rasters: RasterWaterRegion[];
    /** Per painting pixel: the index of the water region that owns it, or -1. */
    owner: Int16Array;
}

function load(slug: string): Loaded {
    const record = manifest.zones.find(row => row.slug === slug)!;
    const facts = paintingFacts(record.image);
    expect([facts.width, facts.height], `${slug} painting is the native art`).toEqual([record.width, record.height]);
    const image = standInPainting(record.image);
    const input: unknown = JSON.parse(readFileSync(`public/zone-ambience/${slug}.json`, 'utf8'));
    const spec = parseZoneAmbienceSpec(input, slug, { width: image.width, height: image.height });
    expect(spec, `${slug} sidecar parses strictly against its native painting`).not.toBeNull();
    const fixture = JSON.parse(readFileSync(`src/testing/fixtures/zone-${slug}-obstacles.json`, 'utf8')) as ObstacleFixture;
    const map = readDistrictMap(JSON.parse(readFileSync(`public/maps/zone-${slug}.json`, 'utf8')) as TiledMapJson);
    const rasters = rasterWaterRegions(spec!);
    const owner = new Int16Array(image.width * image.height).fill(-1);
    rasters.forEach((raster, index) => raster.mask.data.forEach((on, p) => { if (on) owner[p] = index; }));
    return { input, spec: spec!, image, fixture, map, rasters, owner };
}

/** A fake scene and the objects-manifest fixture: what `ZoneLamps` draws through. */
function lampScene() {
    const events = new EventEmitter();
    const textures = new Set<string>();
    const sprite = (x: number, y: number) => {
        const item = { x, y, depth: 0, setOrigin: () => item, setDepth: (depth: number) => Object.assign(item, { depth }),
            setName: () => item, destroy: vi.fn() };
        return item;
    };
    const scene = { events, time: { now: 0 }, textures: { exists: (key: string) => textures.has(key), createCanvas: () => null },
        add: { sprite } } as unknown as Phaser.Scene;
    const textureKey = (category: string, key: string) => `${category}:${key}`;
    const loader = {
        exists: (_category: string, key: string) => SHEETS.has(key),
        get: (_category: string, key: string) => SHEETS.get(key),
        ensureLoaded: (_scene: unknown, category: string, key: string) => {
            textures.add(textureKey(category, key));
            return Promise.resolve(true);
        },
        textureKey,
    } as unknown as ZoneLampsHost['loader'];
    return { scene, loader };
}

/** Stand the sidecar's lamps up as a visit does; the footprints they add, and the lamps. */
async function mountLamps(forest: Loaded) {
    const { scene, loader } = lampScene();
    const footprints: MapRect[] = [];
    const lamps = new ZoneLamps(scene, forest.spec.lamps ?? [], {
        loader, colliders: () => forest.map.colliders, alive: () => true,
        addSolid: rect => { footprints.push(rect); return { destroy: vi.fn() }; },
    });
    await lamps.ready;
    return { lamps, footprints };
}

const cellCenter = (grid: ReturnType<typeof reachGrid>, cell: number): MapPoint => ({
    x: (cell % grid.cols) * grid.step + grid.step / 2, y: Math.floor(cell / grid.cols) * grid.step + grid.step / 2,
});
const sameOctants = (a: readonly string[], b: readonly string[]) => expect([...b].sort()).toEqual([...a].sort());
const rectCenter = (rect: MapRect): MapPoint => ({ x: rect.x + rect.w / 2, y: rect.y + rect.h / 2 });

describe('forest Friend Area sidecars', () => {
    it('covers every forest Friend Area in the registry, and nothing else', () => {
        const registry = ZONE_REGISTRY.filter(row => row.kind === 'friend-area' && row.tags.includes('forest')).map(row => row.slug);
        expect([...registry].sort()).toEqual(FORESTS.map(forest => forest.slug).sort());
        // The forests painted with water are the ones the generator masked.
        expect(Object.keys(PAINTED_WATER).sort()).toEqual(FORESTS.filter(forest => forest.water).map(forest => forest.slug).sort());
    });
});

describe.each(FORESTS)('$slug night sidecar', forest => {
    const loaded = load(forest.slug);
    const { spec, image, fixture, map } = loaded;
    const row = ZONE_REGISTRY.find(entry => entry.slug === forest.slug)!;
    const spawn = fixture.stations!.find(station => station.name === 'spawn')!;

    it('belongs to the registry painting it was authored on, at its native size', () => {
        const record = manifest.zones.find(entry => entry.slug === forest.slug)!;
        expect(row).toMatchObject({ image: record.image, sourceId: record.source, kind: 'friend-area' });
        expect(row.tags).toContain('forest');
        expect(spec.painting).toEqual({ width: image.width, height: image.height });
        expect([map.widthPx, map.heightPx]).toEqual([image.width, image.height]);
    });

    it('parses strictly to exactly what the file says, and nowhere else', () => {
        expect(spec).toStrictEqual(loaded.input);
        expect(parseZoneAmbienceSpec(loaded.input, 'not-this-zone', image)).toBeNull();
        expect(parseZoneAmbienceSpec(loaded.input, forest.slug, { width: image.width + 1, height: image.height })).toBeNull();
        // Strict: a field the contract does not name rejects the whole file.
        expect(parseZoneAmbienceSpec({ ...(loaded.input as object), fog: true }, forest.slug, image)).toBeNull();
    });

    it('grades its night as a forest, and leaves the forest particles to the tag', () => {
        expect(spec.mood).toBe('forest');
        expect(zoneMoodFor(row, spec)).toBe('forest');
        expect(spec.biome).toBeUndefined();
    });

    it('has at least one light source at night: lamps, and the glows painted into the art', () => {
        expect((spec.lamps ?? []).length).toBeGreaterThanOrEqual(2);
        expect((spec.lights ?? []).map(light => light.id)).toEqual(forest.lights);
        expect((spec.lamps ?? []).length).toBeLessThanOrEqual(BALANCE.zoneAmbience.limits.maxLamps);
        expect((spec.lights ?? []).length).toBeLessThanOrEqual(BALANCE.zoneAmbience.limits.maxLights);
    });

    it('draws every lamp from a sheet the objects manifest carries, lit inside its own art', () => {
        for (const lamp of spec.lamps ?? []) {
            const loader = { exists: (_category: string, key: string) => SHEETS.has(key) };
            expect(objectSheetFor(loader, lamp.sheet), `${lamp.id}: ${lamp.sheet}`).toBe(lamp.sheet);
            const sheet = SHEETS.get(lamp.sheet)!;
            expect(sheet.frames_per_row * sheet.rows, `${lamp.sheet} is one still frame`).toBe(1);
            // The flame is inside the sprite drawn up from the foot (origin 0.5, 1).
            expect(Math.abs(lamp.lightOffset.x), lamp.id).toBeLessThanOrEqual(sheet.frame_width / 2);
            expect(lamp.lightOffset.y, lamp.id).toBeLessThan(0);
            expect(-lamp.lightOffset.y, lamp.id).toBeLessThanOrEqual(sheet.frame_height);
        }
    });

    it('mounts every lamp, with no issue, and lights each at dusk', async () => {
        const { lamps } = await mountLamps(loaded);
        try {
            expect(lamps.issues()).toEqual([]);
            expect(lamps.report().map(lamp => lamp.state)).toEqual((spec.lamps ?? []).map(() => 'mounted'));
            lamps.update(1, 600_000, true);
            expect(lamps.lights()).toHaveLength(2 * (spec.lamps ?? []).length);
            expect(lamps.lights().every(light => light.level > 0)).toBe(true);
            lamps.update(0, 1_200_000, true);
            expect(lamps.lights().every(light => light.level === 0)).toBe(true);
        } finally { lamps.destroy(); }
    });

    it('stands every lamp beside the path, off the water, and clear of stations, exits and each other', async () => {
        const grid = reachGrid(fixture, spawn, BODIES[1].box);
        const open = [...grid.open.keys()].filter(cell => grid.open[cell]).map(cell => cellCenter(grid, cell));
        const { footprints } = await mountLamps(loaded);
        const lampList = spec.lamps ?? [];
        for (const lamp of lampList) {
            const nearest = Math.min(...open.map(point => Math.hypot(point.x - lamp.x, point.y - lamp.y)));
            expect(nearest, `${lamp.id} is seen from the path`).toBeLessThanOrEqual(BESIDE_PATH_PX);
            expect(loaded.owner[Math.floor(lamp.y) * image.width + Math.floor(lamp.x)], `${lamp.id} foot is dry`).toBe(-1);
            const targets = [...fixture.stations!, ...fixture.exits!.map(rectCenter)];
            for (const target of targets) {
                expect(Math.hypot(target.x - lamp.x, target.y - lamp.y), `${lamp.id} near ${JSON.stringify(target)}`)
                    .toBeGreaterThanOrEqual(STATION_CLEARANCE_PX);
            }
            for (const other of lampList) {
                if (other !== lamp) expect(Math.hypot(other.x - lamp.x, other.y - lamp.y)).toBeGreaterThanOrEqual(STATION_CLEARANCE_PX);
            }
        }
        // A foot on open ground stands a footprint, and that footprint is dry and off the painting's edge.
        expect(footprints).toHaveLength(lampList.filter(lamp => !colliderCovers(lamp, map.colliders)).length);
        expect(footprints.length).toBeGreaterThan(0);
        for (const rect of footprints) {
            expect(rect.x).toBeGreaterThanOrEqual(0);
            expect(rect.y).toBeGreaterThanOrEqual(0);
            expect(rect.x + rect.w).toBeLessThanOrEqual(image.width);
            expect(rect.y + rect.h).toBeLessThanOrEqual(image.height);
            for (let y = Math.floor(rect.y); y < rect.y + rect.h; y++) for (let x = Math.floor(rect.x); x < rect.x + rect.w; x++) {
                expect(loaded.owner[y * image.width + x], `footprint over water at ${x},${y}`).toBe(-1);
            }
        }
    });

    it('walks on the map the visit stands its lamps on', () => {
        expect(map.groundSurfaces).toEqual([]);
        expect(fixture.colliders).toEqual(map.rawColliders);
        expect(map.colliders).toEqual(fixture.colliders);
    });

    describe.each(BODIES)('$label walker', body => {
        it('seals no ground, and every station and exit is approached exactly as before', async () => {
            const { footprints } = await mountLamps(loaded);
            const before = reachGrid(fixture, spawn, body.box);
            const after = reachGrid(fixture, spawn, body.box, footprints);
            const sealed: string[] = [];
            for (let cell = 0; cell < before.open.length; cell++) {
                if (before.open[cell] && !after.open[cell] && after.walkable[cell]) sealed.push(JSON.stringify(cellCenter(after, cell)));
            }
            expect(sealed, 'ground the lamps cut off from the arrival').toEqual([]);
            const plain = mapReach(fixture, spawn, body.box);
            const lit = mapReach(fixture, spawn, body.box, footprints);
            expect(lit.standable(spawn)).toBe(true);
            for (const target of [...fixture.stations!, ...fixture.exits!.map(rectCenter)]) {
                sameOctants(plain.approach(target).octants, lit.approach(target).octants);
            }
        });
    });

    if (forest.water) {
        const derived = PAINTED_WATER[forest.slug]!;
        const mask = decodeRuns(derived.water);
        const painted = (p: number) => mask[p] === 1;

        it('traces the painted water as still regions, one per pool', () => {
            expect(spec.water.map(region => region.id)).toEqual(forest.regions);
            expect(spec.water.every(region => region.kind === 'still')).toBe(true);
            expect(spec.lava).toBeUndefined();
        });

        it('owns painted water, nearly only, and most of each pool', () => {
            expect([derived.width, derived.height]).toEqual([image.width, image.height]);
            expect(mask.length).toBe(image.width * image.height);
            for (const raster of loaded.rasters) {
                let owned = 0, wet = 0;
                raster.mask.data.forEach((on, p) => { if (on) { owned++; if (painted(p)) wet++; } });
                expect(owned, raster.region.id).toBeGreaterThan(1000);
                expect(wet / owned, `${raster.region.id} owns painted water`).toBeGreaterThan(0.97);
                const { x, y, w, h } = raster.mask.bounds!;
                let pool = 0, covered = 0;
                for (let py = y; py < y + h; py++) for (let px = x; px < x + w; px++) {
                    const p = py * image.width + px;
                    if (!painted(p)) continue;
                    pool++;
                    if (loaded.owner[p] >= 0) covered++;
                }
                expect(covered / pool, `${raster.region.id} covers its pool`).toBeGreaterThan(0.75);
            }
        });

        it('never puts a walker on the water it animates', () => {
            const wet: string[] = [];
            for (const { label, box } of BODIES) {
                const grid = reachGrid(fixture, spawn, box);
                for (let cell = 0; cell < grid.open.length; cell++) {
                    if (!grid.open[cell]) continue;
                    // Cell centers are body centers (`reachGrid`).
                    const { x: cx, y: cy } = cellCenter(grid, cell);
                    const left = cx - box.halfWidth, top = cy - box.halfHeight;
                    let over = 0;
                    for (let y = Math.max(0, Math.floor(top)); y < Math.min(image.height, top + 2 * box.halfHeight); y++) {
                        for (let x = Math.max(0, Math.floor(left)); x < Math.min(image.width, left + 2 * box.halfWidth); x++) {
                            if (loaded.owner[y * image.width + x] >= 0) over++;
                        }
                    }
                    if (over > 0) wet.push(`${label} body at ${cx},${cy}: ${over} px`);
                }
            }
            expect(wet).toEqual([]);
        });

        it('mounts every region inside the shared visit budget', async () => {
            const sprite = () => {
                const object = { once: vi.fn(), destroy: vi.fn(), texture: { key: '' }, setOrigin: () => object, setDepth: () => object,
                    setName: () => object, setFrame: () => object, setTint: () => object, setPosition: () => object,
                    setScale: () => object, setCrop: () => object, setVisible: () => object, setAlpha: () => object };
                return object;
            };
            const textures = new Map<string, object>([['painting', {}]]);
            const scene = {
                events: { on: vi.fn(), once: vi.fn(), off: vi.fn() }, add: { sprite: vi.fn(sprite) },
                textures: {
                    exists: (key: string) => textures.has(key), get: (key: string) => textures.get(key),
                    remove: (key: string) => textures.delete(key),
                    createCanvas: (key: string) => {
                        const texture = { getContext: () => ({ createImageData: (w: number, h: number) => ({ data: new Uint8ClampedArray(w * h * 4) }),
                            putImageData: vi.fn() }), add: vi.fn(), refresh: vi.fn() };
                        textures.set(key, texture);
                        return texture;
                    },
                },
            } as unknown as Phaser.Scene;
            const dependencies: ZoneAmbienceDependencies = {
                isVisitValid: () => true, reducedMotion: () => false,
                lightingFrame: () => ({ tint: 0xffffff, duskMix: 0, nightStrength: 0, emissiveStrength: 0, shadow: { x: 0, y: 0 }, lightModulation: 1 }),
            };
            const renderer = new WaterRenderer(scene, spec, dependencies, {
                paintingKey: 'painting', budget: new ZoneAmbienceBudget(),
                pixels: { width: image.width, height: image.height, data: new Uint8ClampedArray(image.data) },
            });
            try {
                expect(await renderer.ready).toBe(true);
                const diagnostics = renderer.diagnostics();
                expect(diagnostics).toMatchObject({ state: 'ready', regionCount: spec.water.length, textureCount: spec.water.length, issues: [] });
                // Room left for the forest's leaf particles beside the water.
                expect(spec.water.length + 1).toBeLessThanOrEqual(BALANCE.zoneAmbience.limits.maxTextures);
                expect(diagnostics.retainedBytes).toBeLessThanOrEqual(BALANCE.zoneAmbience.limits.resourceBudgetBytes);
            } finally { renderer.destroy(); }
        });
    } else {
        it('animates no water: none is painted', () => {
            expect(spec.water).toEqual([]);
        });
    }
});
