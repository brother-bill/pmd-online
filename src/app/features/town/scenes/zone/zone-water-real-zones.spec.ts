import { readFileSync } from 'node:fs';
import type Phaser from 'phaser';
import { describe, expect, it, vi } from 'vitest';
import LAKE_MAP from '../../../../../../public/maps/zone-waterfall-lake.json';
import RIVER_MAP from '../../../../../../public/maps/zone-rub-a-dub-river.json';
import LAKE from '../../../../../testing/fixtures/zone-waterfall-lake-obstacles.json';
import FRAMES from '../../../../../testing/fixtures/sprite-frame-sizes.json';
import { mapReach, reachGrid, type ObstacleFixture } from '../../../../../testing/station-reach';
import { rosterBodies, type SpriteFrameSizes } from '../../../../../testing/sprite-frames';
import { decodeRuns, loadPixelFixture, paintingFacts, standInPainting } from '../../../../../testing/zone-pixels/pixel-fixtures';
import { BALANCE } from '../../../../shared/config/balance.config';
import { ZONE_REGISTRY } from '../../../../shared/config/zones/zone-registry';
import type { ZoneAmbienceDependencies, ZoneAmbienceSpec, ZoneWaterRegion } from '../../../../shared/lib/zone-ambience/zone-ambience-contract';
import { parseZoneAmbienceSpec } from '../../../../shared/lib/zone-ambience/zone-ambience-contract';
import { readDistrictMap } from '../../../../core/scenes/district-kit/district-map';
import { pointInWaterPolygon, rasterWaterRegions, type RasterWaterRegion } from '../../../../core/scenes/district-kit/ambience/water/water-regions';
import { WaterRenderer, ZoneAmbienceBudget } from '../../../../core/scenes/district-kit/ambience/water/water-renderer';
import { zoneMapAvailable } from './zone-content';
import { zoneDescriptor } from '../../../../core/scenes/district-kit/zone-descriptor';

// The two shipped water sidecars, held against the unchanged native art they
// were traced on (doc 61-zone-ambience-proof). Every pixel claim below reads
// the classes the zone pixel generator gave each of the painting's pixels
// (`src/testing/zone-pixels/zone-water-real-zones.derive.ts`), never a copy of
// the authored numbers: `wet` is painted water in both palettes (saturated
// blue, or the near-white foam and sparkle family), `land` is grass, sand,
// rock, timber and the wheel (all carry more red or green than blue), `foam`
// is the falls' pure painted white (248, 248, 248) and `wheel` the river's
// red water-wheel timber. The renderer mounts over the painting's stand-in
// (its size and real alpha).
const manifest = JSON.parse(readFileSync('src/testing/fixtures/zone-manifest.json', 'utf8')) as {
    zones: { slug: string; image: string; width: number; height: number; source: string }[];
};
type PixelClass = 'wet' | 'land' | 'foam' | 'wheel';
const CLASSES = loadPixelFixture<Record<string, { width: number; height: number } & Partial<Record<PixelClass, number[]>>>>('zone-water-real-zones');

interface Painting {
    image: { width: number; height: number; data: Uint8ClampedArray };
    classes: Partial<Record<PixelClass, Uint8Array>>;
    spec: ZoneAmbienceSpec; rasters: RasterWaterRegion[]; owner: Int16Array;
}
function painting(slug: string): Painting {
    const record = manifest.zones.find(row => row.slug === slug)!;
    const facts = paintingFacts(slug);
    const image = standInPainting(slug);
    expect([facts.width, facts.height]).toEqual([record.width, record.height]);
    expect([image.width, image.height]).toEqual([record.width, record.height]);
    const derived = CLASSES[slug]!;
    expect([derived.width, derived.height], `${slug} classes were derived at the native size`).toEqual([image.width, image.height]);
    const classes: Painting['classes'] = {};
    for (const name of ['wet', 'land', 'foam', 'wheel'] as const) {
        const runs = derived[name];
        if (!runs) continue;
        classes[name] = decodeRuns(runs);
        expect(classes[name], `${slug} ${name}`).toHaveLength(image.width * image.height);
    }
    const input: unknown = JSON.parse(readFileSync(`public/zone-ambience/${slug}.json`, 'utf8'));
    const spec = parseZoneAmbienceSpec(input, slug, { width: image.width, height: image.height });
    expect(spec, `${slug} sidecar parses strictly against its native painting`).not.toBeNull();
    // Strict parsing returns a fresh copy; nothing authored may be dropped on the way.
    expect(spec).toEqual(input);
    const rasters = rasterWaterRegions(spec!);
    const owner = new Int16Array(image.width * image.height).fill(-1);
    rasters.forEach((raster, index) => raster.mask.data.forEach((on, p) => { if (on) owner[p] = index; }));
    return { image, classes, spec: spec!, rasters, owner };
}

/** Is pixel `p` of the class, as the generator classed it? */
const is = (art: Painting, name: PixelClass, p: number): boolean => {
    const mask = art.classes[name];
    if (!mask) throw new Error(`no ${name} class derived for ${art.spec.slug}`);
    return mask[p] === 1;
};
const regionAt = (art: Painting, x: number, y: number) => {
    const index = art.owner[y * art.image.width + x];
    return index < 0 ? null : art.rasters[index].region;
};
const holeAround = (region: ZoneWaterRegion, x: number, y: number) =>
    region.holes?.find(hole => pointInWaterPolygon(x + 0.5, y + 0.5, hole));

function containment(art: Painting) {
    let owned = 0, ownedLand = 0, ownedUnpainted = 0, water = 0, waterOwned = 0;
    for (let p = 0; p < art.owner.length; p++) {
        const wet = is(art, 'wet', p);
        if (wet) { water++; if (art.owner[p] >= 0) waterOwned++; }
        if (art.owner[p] < 0) continue;
        owned++;
        if (is(art, 'land', p)) ownedLand++;
        if (!wet) ownedUnpainted++;
    }
    return { owned, ownedLand, ownedUnpainted, coverage: waterOwned / water };
}

/** Mount the shipped renderer on the painting's stand-in: the visit budget, not arithmetic, decides what mounts. */
async function mountedDiagnostics(art: Painting) {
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

describe('Waterfall Lake water sidecar', () => {
    const art = painting('waterfall-lake');
    const regions = art.spec.water;

    it('keeps the registry painting and native dimensions it was traced on', () => {
        const row = ZONE_REGISTRY.find(entry => entry.slug === 'waterfall-lake')!;
        const record = manifest.zones.find(entry => entry.slug === 'waterfall-lake')!;
        expect(row).toMatchObject({ image: record.image, sourceId: record.source, tags: ['lake'] });
        expect(art.spec.painting).toEqual({ width: 456, height: 312 });
        expect(art.spec.biome).toBeUndefined();
    });

    it('authors one falling face over still lake regions, with the central island cut out', () => {
        expect(regions.filter(region => region.kind === 'falling').map(region => region.id)).toEqual(['main-fall']);
        expect(regions.filter(region => region.kind !== 'falling').every(region => region.kind === 'still')).toBe(true);
        expect(regions.filter(region => region.kind === 'still').length).toBeGreaterThanOrEqual(4);
        // The fall face, its white foot and the open lake are each owned by the right kind.
        expect(regionAt(art, 228, 20)?.id).toBe('main-fall');
        expect(regionAt(art, 228, 140)?.kind).toBe('still');
        expect(regionAt(art, 20, 150)?.kind).toBe('still');
        expect(regionAt(art, 436, 150)?.kind).toBe('still');
        // Central island, the two boulders at the fall's foot and the corner woods stay dry.
        for (const [x, y] of [[226, 186], [168, 80], [288, 80], [48, 112], [408, 112], [40, 280]]) {
            expect(regionAt(art, x, y), `${x},${y}`).toBeNull();
        }
        const centre = regions.find(region => region.id === 'lake-centre')!;
        const island = holeAround(centre, 226, 186)!;
        expect(island).toBeDefined();
        let dry = 0, inside = 0;
        for (let y = 150; y < 220; y++) for (let x = 190; x < 270; x++) {
            if (!pointInWaterPolygon(x + 0.5, y + 0.5, island)) continue;
            inside++;
            if (!is(art, 'wet', y * art.image.width + x)) dry++;
        }
        expect(inside).toBeGreaterThan(600);
        expect(dry / inside).toBeGreaterThan(0.9);
    });

    it('traces the falling face over its native column and the white foam inside the foot band', () => {
        const fall = art.rasters.find(raster => raster.region.id === 'main-fall')!;
        expect(fall.mask.bounds).toEqual({ x: 192, y: 0, w: 72, h: 79 });
        let foam = 0, footFoam = 0;
        for (let p = 0; p < art.owner.length; p++) {
            if (!is(art, 'foam', p) || !fall.mask.data[p]) continue;
            foam++;
            if (fall.foot[p]) footFoam++;
        }
        expect(foam).toBeGreaterThan(600);
        expect(footFoam / foam).toBeGreaterThan(0.95);
    });

    it('owns painted water only, and nearly all of it', () => {
        const result = containment(art);
        expect(result.ownedLand).toBe(0);
        expect(result.ownedUnpainted / result.owned).toBeLessThan(0.005);
        expect(result.coverage).toBeGreaterThan(0.97);
    });

    it('mounts every region inside the shared visit budget', async () => {
        const { ready, diagnostics } = await mountedDiagnostics(art);
        expect(ready).toBe(true);
        expect(diagnostics).toMatchObject({ state: 'ready', regionCount: regions.length, textureCount: regions.length, issues: [] });
        expect(regions.length).toBeLessThanOrEqual(BALANCE.zoneAmbience.limits.maxTextures);
        expect(diagnostics.retainedBytes).toBeLessThanOrEqual(BALANCE.zoneAmbience.limits.resourceBudgetBytes);
        expect(diagnostics.particleCount).toBeGreaterThan(0);
    });
});

describe('Rub-a-Dub River water sidecar', () => {
    const art = painting('rub-a-dub-river');
    const regions = art.spec.water;

    it('keeps the registry painting and native dimensions it was traced on', () => {
        const row = ZONE_REGISTRY.find(entry => entry.slug === 'rub-a-dub-river')!;
        const record = manifest.zones.find(entry => entry.slug === 'rub-a-dub-river')!;
        expect(row).toMatchObject({ image: record.image, sourceId: record.source, tags: ['river'] });
        expect(art.spec.painting).toEqual({ width: 480, height: 336 });
    });

    it('falls from the cliff top into foam, one region per visible cascade', () => {
        const falls = art.rasters.filter(raster => raster.region.kind === 'falling');
        expect(falls.map(raster => raster.region.id)).toEqual(['fall-west', 'fall-centre', 'chute', 'fall-east']);
        for (const fall of falls) {
            expect(fall.mask.bounds?.y, fall.region.id).toBe(0);
            let white = 0;
            for (let p = 0; p < art.owner.length; p++) {
                if (fall.foot[p] && is(art, 'foam', p)) white++;
            }
            expect(white, `${fall.region.id} foot band holds its painted foam`).toBeGreaterThan(10);
        }
    });

    it('splits the flowing river into reaches whose directions follow the bends', () => {
        const flowing = art.rasters.filter(raster => raster.region.kind === 'flowing');
        expect(flowing.length).toBeGreaterThanOrEqual(4);
        const total = flowing.reduce((sum, raster) => sum + raster.mask.px, 0);
        for (const raster of flowing) expect(raster.mask.px / total, raster.region.id).toBeLessThan(0.5);
        const headings = new Set(flowing.map(({ region }) => {
            if (region.kind !== 'flowing') throw new Error('flowing');
            return Math.round(Math.atan2(region.direction.y, region.direction.x) * 180 / Math.PI / 5) * 5;
        }));
        expect(headings.size).toBeGreaterThanOrEqual(3);
        // Each reach carries water toward an outlet on the painting's edge, never upstream into a fall.
        for (const { region } of flowing) {
            if (region.kind !== 'flowing') continue;
            expect(region.direction.x, region.id).toBeLessThan(0);
            expect(region.speed, region.id).toBeGreaterThan(0);
        }
    });

    it('excludes the island, the pine, the water wheel and every bank', () => {
        for (const [x, y] of [[310, 175], [312, 150], [340, 120], [40, 230], [400, 310], [180, 100], [30, 40]]) {
            expect(regionAt(art, x, y), `${x},${y}`).toBeNull();
        }
        const reach = regions.find(region => region.id === 'island-reach')!;
        expect(holeAround(reach, 310, 175)).toBeDefined();
        let wheel = 0;
        for (let p = 0; p < art.owner.length; p++) {
            if (is(art, 'wheel', p)) {
                wheel++;
                expect(art.owner[p], `wheel pixel ${p % art.image.width},${Math.floor(p / art.image.width)}`).toBe(-1);
            }
        }
        expect(wheel).toBeGreaterThan(300);
    });

    it('owns painted water only, and nearly all of it', () => {
        const result = containment(art);
        expect(result.ownedLand).toBe(0);
        expect(result.ownedUnpainted / result.owned).toBeLessThan(0.005);
        expect(result.coverage).toBeGreaterThan(0.97);
    });

    it('mounts every region inside the shared visit budget', async () => {
        const { ready, diagnostics } = await mountedDiagnostics(art);
        expect(ready).toBe(true);
        expect(diagnostics).toMatchObject({ state: 'ready', regionCount: regions.length, textureCount: regions.length, issues: [] });
        expect(diagnostics.retainedBytes).toBeLessThanOrEqual(BALANCE.zoneAmbience.limits.resourceBudgetBytes);
    });
});

describe('Waterfall Lake zone map', () => {
    const fixture = LAKE as ObstacleFixture;
    const map = readDistrictMap(LAKE_MAP);
    const art = painting('waterfall-lake');
    const spawn = fixture.stations!.find(station => station.name === 'spawn')!;
    const square = fixture.exits!.find(exit => exit.name === 'square')!;

    it('is the native painting at native bounds, with its emitted fixture in step', () => {
        expect([map.widthPx, map.heightPx]).toEqual([art.image.width, art.image.height]);
        expect(map.belowImage).toBe('feature/zone/waterfall-lake.png');
        expect(fixture.source).toBe('public/maps/zone-waterfall-lake.json');
        expect(fixture.colliders).toEqual(map.rawColliders);
        expect(map.groundSurfaces).toEqual([]);
        expect(fixture.stations).toEqual(map.stations.map(({ name, x, y }) => ({ name, x, y })));
        expect(fixture.exits).toEqual([...map.exits].map(([name, rect]) => ({ name, ...rect })));
        expect(map.stations.map(station => station.name)).toEqual(['spawn']);
        expect([...map.exits.keys()]).toEqual(['square']);
    });

    it('opens through the same availability gate the zone hook uses', async () => {
        const request = vi.fn<typeof fetch>(async () => new Response(JSON.stringify(LAKE_MAP)));
        expect(await zoneMapAvailable('waterfall-lake', request)).toBe(true);
        const row = ZONE_REGISTRY.find(entry => entry.slug === 'waterfall-lake')!;
        expect(Object.keys(zoneDescriptor(row).exits).every(name => map.exits.has(name))).toBe(true);
    });

    describe.each(rosterBodies(FRAMES as SpriteFrameSizes))('$label walker', body => {
        it('stands on the meadow and walks west into the square exit', () => {
            const reach = mapReach(fixture, spawn, body.box);
            expect(reach.standable(spawn)).toBe(true);
            expect(reach.walkInto(spawn, square, 'W').arrived).toBe(true);
        });

        it('never stands on painted water, the fall or the island', () => {
            const reach = mapReach(fixture, spawn, body.box);
            for (const point of [{ x: 228, y: 30 }, { x: 228, y: 140 }, { x: 226, y: 186 }, { x: 60, y: 160 }, { x: 400, y: 40 }]) {
                expect(reach.standable(point), JSON.stringify(point)).toBe(false);
            }
            const grid = reachGrid(fixture, spawn, body.box);
            const { halfWidth, halfHeight } = body.box;
            for (let cell = 0; cell < grid.open.length; cell++) {
                if (!grid.open[cell]) continue;
                const cx = (cell % grid.cols) * grid.step + grid.step / 2, cy = Math.floor(cell / grid.cols) * grid.step + grid.step / 2;
                for (let y = Math.floor(cy - halfHeight); y < cy + halfHeight; y++) for (let x = Math.floor(cx - halfWidth); x < cx + halfWidth; x++) {
                    expect(art.owner[y * art.image.width + x], `body at ${cx},${cy} over water ${x},${y}`).toBe(-1);
                }
            }
        });
    });
});

describe('Rub-a-Dub River zone route', () => {
    const map = readDistrictMap(RIVER_MAP);

    it('gives ZoneScene its square on the reviewed hub rect without touching the Plot route', async () => {
        const row = ZONE_REGISTRY.find(entry => entry.slug === 'rub-a-dub-river')!;
        // The mount resolves every descriptor exit by name; a missing square is an exit with no rect.
        expect(Object.keys(zoneDescriptor(row).exits)).toEqual(['square']);
        expect(map.exits.get('square')).toEqual(map.exits.get('hub'));
        expect(map.exits.get('hub')).toEqual({ x: 400, y: 280, w: 8, h: 32 });
        expect([...map.exits.keys()]).toEqual(['hub', 'square']);
        expect(map.groundSurfaces).toHaveLength(4);
        const request = vi.fn<typeof fetch>(async () => new Response(JSON.stringify(RIVER_MAP)));
        expect(await zoneMapAvailable('rub-a-dub-river', request)).toBe(true);
    });
});
