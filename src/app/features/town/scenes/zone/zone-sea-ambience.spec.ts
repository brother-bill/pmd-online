import { readFileSync } from 'node:fs';
import type Phaser from 'phaser';
import { describe, expect, it, vi } from 'vitest';
import OBJECTS from '../../../../../testing/fixtures/objects-manifest.json';
import FRAMES from '../../../../../testing/fixtures/sprite-frame-sizes.json';
import { zoneObstacles } from '../../../../../testing/home-zone-maps';
import { mapReach, reachGrid } from '../../../../../testing/station-reach';
import type { ObstacleFixture } from '../../../../../testing/station-reach';
import { rosterBodies } from '../../../../../testing/sprite-frames';
import type { SpriteFrameSizes } from '../../../../../testing/sprite-frames';
import { decodeRuns, loadPixelFixture, paintingFacts, standInPainting } from '../../../../../testing/zone-pixels/pixel-fixtures';
import { BiomeRenderer } from '../../../../core/scenes/district-kit/ambience/biome';
import type { BiomeRendererOptions } from '../../../../core/scenes/district-kit/ambience/biome/biome-renderer';
import { selectBiome } from '../../../../core/scenes/district-kit/ambience/biome/biome-selection';
import { WaterRenderer, ZoneAmbienceBudget } from '../../../../core/scenes/district-kit/ambience/water/water-renderer';
import { rasterWaterRegions } from '../../../../core/scenes/district-kit/ambience/water/water-regions';
import type { MapRect } from '../../../../core/scenes/district-kit/district-map';
import { BALANCE } from '../../../../shared/config/balance.config';
import { ZONE_REGISTRY } from '../../../../shared/config/zones/zone-registry';
import type { SheetEntry } from '../../../../shared/lib/rendering/sheet-manifest';
import type { ZoneAmbienceDependencies, ZoneAmbienceSpec, ZoneMood } from '../../../../shared/lib/zone-ambience/zone-ambience-contract';
import { parseZoneAmbienceSpec } from '../../../../shared/lib/zone-ambience/zone-ambience-contract';
import { zoneMoodFor } from '../../../../shared/lib/zone-ambience/zone-mood';
import { colliderCovers, zoneLampFootprint } from './zone-lamp-footprint';

/**
 * The six sea Friend Areas' sidecars (parent #4613): their mood, the water a
 * painting shows a surface of, and the glows and lamps their night lights.
 * Every claim is read off what the zone pixel generator derived from the
 * painting the sidecar was authored on (its glow and open-water masks,
 * `src/testing/zone-pixels/zone-sea-ambience.derive.ts`, and its size and
 * alpha in the paintings fixture), never off a copy of the authored numbers.
 * The `sea` biome (bubbles everywhere, caustics over
 * the water regions) is the biome code's, unchanged: these sidecars carry no
 * `biome`, so the registry group still picks it.
 *
 * - **Surface seas** (Treasure Sea, Bountiful Sea, Serene Sea) are `coastal`.
 *   Only Treasure Sea paints a surface: the open water around the wreck,
 *   which the reviewed collision already holds solid
 *   (`records/handoffs/home-zones-sea.md`). Bountiful Sea's lagoons and Serene
 *   Sea's hollows are seabed in shade, walked on, so they have no water.
 *   Their night is lit by shell lamps on the seabed, and Serene Sea's pale
 *   coral beds and anemones glow too.
 * - **The deep floors** (Deep-Sea Floor, Seafloor Cave, Deep-Sea Current) are
 *   `underwater`, with no water regions (the whole painting is under the
 *   sea), and lit by their painted bioluminescence: the flower and its
 *   star-flowers and curls, the crystals, the pedestal, lamps and current
 *   bands.
 */

const manifest = JSON.parse(readFileSync('src/testing/fixtures/zone-manifest.json', 'utf8')) as {
    zones: { slug: string; image: string; width: number; height: number; source: string }[];
};
/**
 * Per painting: `glow`, every pixel at or above its 97th-percentile luma over
 * the opaque pixels (`glowFloor`; the brightest 3% is where it paints glow),
 * and Treasure Sea's `openWater` palette, as runs.
 */
const DERIVED = loadPixelFixture<Record<string, { width: number; height: number; glowFloor: number; glow: number[]; openWater?: number[] }>>('zone-sea-ambience');

/** A painting's size and real alpha, standing in for its colors, and its derived masks. */
interface Painting { width: number; height: number; data: Uint8ClampedArray; glow: Uint8Array; openWater: Uint8Array | null }

type SeaSlug = 'treasure-sea' | 'bountiful-sea' | 'serene-sea' | 'deep-sea-floor' | 'deep-sea-current' | 'seafloor-cave';
const SEAS: Readonly<Record<SeaSlug, { mood: ZoneMood; water: boolean; group: string }>> = {
    'treasure-sea': { mood: 'coastal', water: true, group: 'Southern Sea' },
    'bountiful-sea': { mood: 'coastal', water: false, group: 'Northern Sea' },
    'serene-sea': { mood: 'coastal', water: false, group: 'Northern Sea' },
    'deep-sea-floor': { mood: 'underwater', water: false, group: 'Southern Sea' },
    'deep-sea-current': { mood: 'underwater', water: false, group: 'Northern Sea' },
    'seafloor-cave': { mood: 'underwater', water: false, group: 'Southern Sea' },
};
const SLUGS = Object.keys(SEAS) as SeaSlug[];
const SHEETS = new Map((OBJECTS.sheets as SheetEntry[]).map(sheet => [sheet.key, sheet]));
const BODIES = rosterBodies(FRAMES as SpriteFrameSizes);

interface Sea { image: Painting; input: unknown; spec: ZoneAmbienceSpec; fixture: ObstacleFixture }
const loaded = new Map<SeaSlug, Sea>();
function sea(slug: SeaSlug): Sea {
    const cached = loaded.get(slug);
    if (cached) return cached;
    const record = manifest.zones.find(row => row.slug === slug)!;
    const facts = paintingFacts(slug);
    expect([facts.width, facts.height]).toEqual([record.width, record.height]);
    const derived = DERIVED[slug]!;
    expect([derived.width, derived.height], `${slug} masks were derived at the native size`).toEqual([facts.width, facts.height]);
    const glow = decodeRuns(derived.glow);
    const openWater = derived.openWater ? decodeRuns(derived.openWater) : null;
    expect(glow).toHaveLength(facts.width * facts.height);
    if (openWater) expect(openWater).toHaveLength(facts.width * facts.height);
    const image: Painting = { ...standInPainting(slug), glow, openWater };
    const input: unknown = JSON.parse(readFileSync(`public/zone-ambience/${slug}.json`, 'utf8'));
    const spec = parseZoneAmbienceSpec(input, slug, { width: image.width, height: image.height });
    expect(spec, `${slug} sidecar parses strictly against its native painting`).not.toBeNull();
    const result = { image, input, spec: spec!, fixture: zoneObstacles(slug) };
    loaded.set(slug, result);
    return result;
}

/**
 * Does the painting paint glow within `radius` of a point: is the brightest
 * pixel there at or above the painting's 97th-percentile luma, as the
 * generator classed each pixel?
 */
function glowNear(image: Painting, x: number, y: number, radius: number): boolean {
    for (let dy = -radius; dy <= radius; dy++) for (let dx = -radius; dx <= radius; dx++) {
        const px = Math.round(x) + dx, py = Math.round(y) + dy;
        if (dx * dx + dy * dy > radius * radius || px < 0 || py < 0 || px >= image.width || py >= image.height) continue;
        if (image.glow[py * image.width + px]) return true;
    }
    return false;
}

/** A lamp's art rect: one frame, its bottom edge centered on the foot (origin 0.5, 1). */
function lampArt(lamp: { sheet: string; x: number; y: number }): MapRect {
    const sheet = SHEETS.get(lamp.sheet)!;
    return { x: lamp.x - sheet.frame_width / 2, y: lamp.y - sheet.frame_height, w: sheet.frame_width, h: sheet.frame_height };
}

/** The footprints `ZoneLamps` stands up: one per lamp whose foot is on walkable ground. */
function footprints(slug: SeaSlug): MapRect[] {
    const { spec, fixture } = sea(slug);
    return (spec.lamps ?? []).filter(lamp => !colliderCovers(lamp, fixture.colliders))
        .map(lamp => zoneLampFootprint(lamp, SHEETS.get(lamp.sheet)!.frame_width));
}

describe.each(SLUGS)('%s sea sidecar', slug => {
    const expected = SEAS[slug];

    it('is authored on the registry painting, at its native size, and says exactly what it means', () => {
        const { input, spec, image } = sea(slug);
        const row = ZONE_REGISTRY.find(entry => entry.slug === slug)!;
        const record = manifest.zones.find(entry => entry.slug === slug)!;
        expect(row).toMatchObject({ image: record.image, sourceId: record.source, tags: ['sea'], group: expected.group, kind: 'friend-area' });
        expect(spec.painting).toEqual({ width: image.width, height: image.height });
        expect(spec).toStrictEqual(input);
    });

    it(`sets the ${expected.mood} mood and leaves the sea biome's bubbles and caustics to the registry group`, () => {
        const { spec } = sea(slug);
        const row = ZONE_REGISTRY.find(entry => entry.slug === slug)!;
        expect(spec.mood).toBe(expected.mood);
        expect(zoneMoodFor(row, spec)).toBe(expected.mood);
        expect('biome' in spec).toBe(false);
        expect(selectBiome(row, spec.biome)).toEqual({ effect: 'sea', sheets: [], motes: 'bubbles', surface: 'caustics' });
        expect(spec.lava).toBeUndefined();
    });

    it(expected.water ? 'animates the open water its painting shows' : 'has no water: the whole painting is seabed', () => {
        expect(sea(slug).spec.water.length > 0).toBe(expected.water);
    });

    it('has a night light source, and every glow sits on painted light', () => {
        const { spec, image } = sea(slug);
        const lights = spec.lights ?? [];
        expect(lights.length + (spec.lamps ?? []).length, `${slug} has something lit at night`).toBeGreaterThan(0);
        if (expected.mood === 'underwater') expect(lights.length, `${slug} glows with its own bioluminescence`).toBeGreaterThanOrEqual(4);
        for (const light of lights) {
            expect(glowNear(image, light.x, light.y, 8), `${light.id} is on painted glow`).toBe(true);
            expect(light.radius, light.id).toBeLessThanOrEqual(Math.max(image.width, image.height) / 4);
        }
        expect(lights.length).toBeLessThanOrEqual(BALANCE.zoneAmbience.limits.maxLights);
    });

    it('names only objects-manifest art for its lamps, whole on the painting and clear of the road home', () => {
        const { spec, fixture } = sea(slug);
        const spawn = fixture.stations!.find(station => station.name === 'spawn')!;
        const square = fixture.exits!.find(exit => exit.name === 'square')!;
        for (const lamp of spec.lamps ?? []) {
            expect(SHEETS.get(lamp.sheet), `${lamp.id}: ${lamp.sheet}`).toBeDefined();
            const art = lampArt(lamp);
            expect(art.x, `${lamp.id} left`).toBeGreaterThanOrEqual(0);
            expect(art.y, `${lamp.id} top`).toBeGreaterThanOrEqual(0);
            expect(art.x + art.w, `${lamp.id} right`).toBeLessThanOrEqual(spec.painting.width);
            expect(art.y + art.h, `${lamp.id} bottom`).toBeLessThanOrEqual(spec.painting.height);
            // The lit point is on the art, and the art is on the seabed it stands on.
            expect(lamp.y + lamp.lightOffset.y).toBeGreaterThanOrEqual(art.y);
            for (const station of fixture.stations!) {
                expect(Math.hypot(lamp.x - station.x, lamp.y - station.y), `${lamp.id} by the ${station.name}`)
                    .toBeGreaterThanOrEqual(BALANCE.walkUpPromptRadiusPx);
            }
            const nearExit = lamp.x > square.x - 32 && lamp.x < square.x + square.w + 32 && lamp.y > square.y - 32 && lamp.y < square.y + square.h + 32;
            expect(nearExit, `${lamp.id} on the road home`).toBe(false);
            expect(Math.hypot(lamp.x - spawn.x, lamp.y - spawn.y)).toBeGreaterThan(32);
        }
    });

    describe.each(BODIES)('a walker with the $label', body => {
        it('still walks from the spawn into the road home with the lamps standing, and loses no ground but theirs', () => {
            const { fixture } = sea(slug);
            const spawn = fixture.stations!.find(station => station.name === 'spawn')!;
            const square = fixture.exits!.find(exit => exit.name === 'square')!;
            const solid = footprints(slug);
            const reach = mapReach(fixture, spawn, body.box, solid);
            expect(reach.standable(spawn)).toBe(true);
            expect(reach.walkInto(spawn, square, 'E').arrived).toBe(true);
            // Every cell the walker could stand on before is still reachable,
            // unless a lamp's own footprint (padded by the body) covers it: no
            // lamp seals off a pocket of seabed.
            const before = reachGrid(fixture, spawn, body.box);
            const after = reachGrid(fixture, spawn, body.box, solid);
            const { halfWidth, halfHeight } = body.box;
            const pad = before.step;
            for (let cell = 0; cell < before.open.length; cell++) {
                if (!before.open[cell] || after.open[cell]) continue;
                const cx = (cell % before.cols) * before.step + before.step / 2, cy = Math.floor(cell / before.cols) * before.step + before.step / 2;
                const local = solid.some(rect => cx > rect.x - halfWidth - pad && cx < rect.x + rect.w + halfWidth + pad &&
                    cy > rect.y - halfHeight - pad - Math.abs(body.box.dy) && cy < rect.y + rect.h + halfHeight + pad + Math.abs(body.box.dy));
                expect(local, `cell ${cx},${cy} lost away from every lamp`).toBe(true);
            }
        });
    });
});

describe('Treasure Sea open water', () => {
    // The open-water palette (pure bright blue round the wreck), as the generator classed each pixel.
    const art = () => sea('treasure-sea');
    let owned: { owner: Int16Array } | undefined;
    /** Which region owns each painting pixel (-1: none), after precedence. */
    function owners() {
        if (owned) return owned;
        const { spec, image } = art();
        const owner = new Int16Array(image.width * image.height).fill(-1);
        rasterWaterRegions(spec).forEach((raster, index) => raster.mask.data.forEach((on, p) => { if (on) owner[p] = index; }));
        return owned = { owner };
    }

    it('is three still regions around the wreck, with no foam on its edges', () => {
        const { spec } = art();
        expect(spec.water.map(region => [region.id, region.kind])).toEqual([
            ['open-water-west', 'still'], ['open-water-north', 'still'], ['open-water-east', 'still'],
        ]);
        expect(spec.water.every(region => region.shoreFoam === undefined && region.holes === undefined)).toBe(true);
    });

    it('owns painted open water only, and most of it', () => {
        const { image } = art();
        const { owner } = owners();
        let owned = 0, ownedWater = 0, water = 0;
        for (let p = 0; p < owner.length; p++) {
            const open = image.openWater![p] === 1;
            if (open) water++;
            if (owner[p] < 0) continue;
            owned++;
            if (open) ownedWater++;
        }
        expect(owned).toBeGreaterThan(15_000);
        expect(ownedWater / owned, 'every owned pixel is the open-water palette').toBe(1);
        expect(ownedWater / water, 'coverage of the painted open water').toBeGreaterThan(0.7);
    });

    it('keeps the wreck, its masts, the sand, the barrels and the coral dry', () => {
        const { owner } = owners();
        const { image } = art();
        for (const [x, y] of [[120, 120], [160, 140], [228, 184], [340, 200], [120, 228], [76, 280], [408, 104], [456, 256], [136, 292], [150, 60], [240, 20], [400, 40], [420, 10]]) {
            expect(owner[y * image.width + x], `${x},${y}`).toBe(-1);
        }
    });

    describe.each(BODIES)('a walker with the $label', body => {
        it('never stands over the animated water', () => {
            const { fixture, image } = art();
            const { owner } = owners();
            const spawn = fixture.stations!.find(station => station.name === 'spawn')!;
            const grid = reachGrid(fixture, spawn, body.box, footprints('treasure-sea'));
            const { halfWidth, halfHeight } = body.box;
            const wet: string[] = [];
            let open = 0;
            for (let cell = 0; cell < grid.open.length; cell++) {
                if (!grid.open[cell]) continue;
                open++;
                const cx = (cell % grid.cols) * grid.step + grid.step / 2, cy = Math.floor(cell / grid.cols) * grid.step + grid.step / 2;
                for (let y = Math.max(0, Math.floor(cy - halfHeight)); y < Math.min(image.height, cy + halfHeight); y++) {
                    for (let x = Math.max(0, Math.floor(cx - halfWidth)); x < Math.min(image.width, cx + halfWidth); x++) {
                        if (owner[y * image.width + x] >= 0) wet.push(`body at ${cx},${cy} over water ${x},${y}`);
                    }
                }
            }
            expect(open).toBeGreaterThan(100);
            expect(wet.slice(0, 5)).toEqual([]);
        });
    });

    it('mounts its water and the sea biome inside one visit budget, caustics over the water', async () => {
        const { spec, image } = art();
        const sprites: { name: string }[] = [];
        const sprite = () => {
            const item = {
                name: '', once: vi.fn(), destroy: vi.fn(), texture: { key: '' },
                setOrigin: () => item, setDepth: () => item, setName: (name: string) => { item.name = name; return item; },
                setFrame: () => item, setTint: () => item, setPosition: () => item, setScale: () => item, setCrop: () => item,
                setVisible: () => item, setAlpha: () => item,
            };
            sprites.push(item);
            return item;
        };
        const context = {
            fillStyle: '', fillRect: vi.fn(), clearRect: vi.fn(), save: vi.fn(), restore: vi.fn(), translate: vi.fn(),
            beginPath: vi.fn(), moveTo: vi.fn(), lineTo: vi.fn(), closePath: vi.fn(), clip: vi.fn(),
            createImageData: (w: number, h: number) => ({ data: new Uint8ClampedArray(w * h * 4) }), putImageData: vi.fn(),
        };
        const textures = new Map<string, object>([['painting', {}]]);
        const scene = {
            cameras: { main: { zoom: 1 } },
            events: { on: vi.fn(), once: vi.fn(), off: vi.fn() },
            add: { sprite: vi.fn(sprite) },
            textures: {
                exists: (key: string) => textures.has(key), get: (key: string) => textures.get(key),
                remove: (key: string) => textures.delete(key),
                createCanvas: (key: string) => {
                    const texture = { getContext: () => context, add: vi.fn(), refresh: vi.fn() };
                    textures.set(key, texture);
                    return texture;
                },
            },
        } as unknown as Phaser.Scene;
        const dependencies: ZoneAmbienceDependencies = {
            isVisitValid: () => true, reducedMotion: () => false,
            lightingFrame: () => ({ tint: 0xffffff, duskMix: 0, nightStrength: 0, emissiveStrength: 0, shadow: { x: 0, y: 0 }, lightModulation: 1 }),
        };
        const budget = new ZoneAmbienceBudget();
        const water = new WaterRenderer(scene, spec, dependencies, {
            paintingKey: 'painting', budget,
            pixels: { width: image.width, height: image.height, data: new Uint8ClampedArray(image.data) },
        });
        const sheets = { get: () => undefined, ensureLoaded: () => Promise.resolve(false), frameNames: () => [] } as unknown as BiomeRendererOptions['sheets'];
        const biome = new BiomeRenderer(scene, spec, dependencies, {
            row: ZONE_REGISTRY.find(row => row.slug === 'treasure-sea')!, sheets, budget, alwaysDaytime: () => false,
        });
        try {
            expect(await water.ready).toBe(true);
            expect(await biome.ready).toBe(true);
            const waterReport = water.diagnostics(), biomeReport = biome.diagnostics();
            expect(waterReport).toMatchObject({ state: 'ready', regionCount: spec.water.length, issues: [] });
            expect(biomeReport.issues).toEqual([]);
            expect(sprites.some(item => item.name === 'treasure-sea:biome:caustics'), 'caustics over the water').toBe(true);
            expect(biomeReport.particleCount, 'bubbles').toBeGreaterThan(0);
            const { maxTextures, resourceBudgetBytes, maxParticles } = BALANCE.zoneAmbience.limits;
            expect(waterReport.textureCount + biomeReport.textureCount).toBeLessThanOrEqual(maxTextures);
            expect(waterReport.retainedBytes + biomeReport.retainedBytes).toBeLessThanOrEqual(resourceBudgetBytes);
            expect(waterReport.particleCount + biomeReport.particleCount).toBeLessThanOrEqual(maxParticles);
        } finally {
            water.destroy();
            biome.destroy();
        }
    });
});
