import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { inflateSync } from 'node:zlib';
import type Phaser from 'phaser';
import { describe, expect, it, vi } from 'vitest';
import OBJECTS from '../../../../../testing/fixtures/objects-manifest.json';
import FRAMES from '../../../../../testing/fixtures/sprite-frame-sizes.json';
import { reachGrid, type ObstacleFixture, type ReachGrid } from '../../../../../testing/station-reach';
import { rosterBodies, type SpriteFrameSizes } from '../../../../../testing/sprite-frames';
import { BALANCE } from '../../../../shared/config/balance.config';
import { ZONE_REGISTRY } from '../../../../shared/config/zones/zone-registry';
import { decodePng, type RgbaImage } from '../../../../shared/lib/wardrobe/wardrobe-art';
import type { ZoneAmbienceDependencies, ZoneAmbienceSpec, ZoneMood } from '../../../../shared/lib/zone-ambience/zone-ambience-contract';
import { parseZoneAmbienceSpec } from '../../../../shared/lib/zone-ambience/zone-ambience-contract';
import { zoneMoodFor } from '../../../../shared/lib/zone-ambience/zone-mood';
import type { MapRect } from '../../../../core/scenes/district-kit/district-map';
import { isWaterPixel, rgbToHsl, type WaterMaskSpec } from '../../../../core/scenes/district-kit/district-water-mask';
import { rasterWaterRegions } from '../../../../core/scenes/district-kit/ambience/water/water-regions';
import { WaterRenderer, ZoneAmbienceBudget } from '../../../../core/scenes/district-kit/ambience/water/water-renderer';
import { colliderCovers, zoneLampFootprint } from './zone-lamp-footprint';

/**
 * The seven Friend Areas of ponds, lakes, the river and the marsh at night
 * (parent #4613): every sidecar's water, lights, lamps and mood, held against
 * the unchanged native painting it was authored on (SHA-checked against the
 * zone manifest) and the shipped map's own collision.
 *
 * - Turtleshell Pond, Waterfall Lake, Rub-a-Dub River and Peanut Swamp
 *   already had water; their regions are pinned by hash here, so adding the
 *   night left them exactly as they were. Their pixel claims live in
 *   `zone-water-real-zones.spec.ts` and `native-home-pond-ambience.spec.ts`.
 * - Tadpole Pond, Mystic Lake and Poison Swamp were traced with
 *   `water-proposal.ts` (`fitPx` with an equal erosion, and enclosed specks
 *   under 80 px read as water), so their masks are judged here against the
 *   colour window they were traced in: no land, almost nothing outside the
 *   window, most of the painted water.
 * - Lamps: every sheet is a key of the objects manifest; foot, lit point,
 *   drawn art and footprint are on the painting, off every exit and off the
 *   water; and the footprints `ZoneLamps` stands up change no one's reach.
 */
const ART = 'docs/reference/zone-paintings/staging/feature/zone';
const manifest = JSON.parse(readFileSync(`${ART}/manifest.json`, 'utf8')) as {
    zones: { slug: string; image: string; width: number; height: number; sha256: string; source: string }[];
};
const SHEETS = new Map((OBJECTS.sheets as { key: string; frame_width: number; frame_height: number }[]).map(sheet => [sheet.key, sheet]));

interface Traced {
    /** The colour window the water was traced in. */
    window: WaterMaskSpec;
    /** Painted ground, banks and props: never animated. */
    land: (r: number, g: number, b: number) => boolean;
    /** Floors measured on 2026-11-22, each a little under the traced value. */
    coverage: number;
    outsideWindow: number;
    /** Owned land: the enclosed specks under 80 px the trace read as water (Tadpole's smallest lily pads). */
    ownedLand: number;
}

interface Area {
    slug: string;
    mood: ZoneMood;
    /** sha256 of the water array as it shipped before the night, when it had one. */
    water?: string;
    traced?: Traced;
}

const AREAS: readonly Area[] = [
    { slug: 'turtleshell-pond', mood: 'temperate', water: '071ba2142509c41eb267e1b095359d9e618fdff76dd99841a7c986a4fc33ba0b' },
    { slug: 'waterfall-lake', mood: 'forest', water: 'e38affaa76fb20cec21f4e65e72c6089c1a4276771f5abda4efb2d8b3f9f68a1' },
    { slug: 'rub-a-dub-river', mood: 'temperate', water: 'c20816f826273b8534a04ddd038c18324decd5f19d80c2703d023117d52b0d22' },
    { slug: 'peanut-swamp', mood: 'temperate', water: '2cc7fe1f589ffd92c321806e60b68d5883f4e161aac27e875e815e78f0d1fad2' },
    {
        slug: 'tadpole-pond', mood: 'forest', traced: {
            window: { hue: [155, 175], minSaturation: 0.6, minLightness: 0.35, maxLightness: 0.75, erode: 0, minRegionPx: 1 },
            // Lily pads, grass and the banks are green (the water is teal); the stumps are brown.
            land: (r, g, b) => {
                const [hue, saturation] = rgbToHsl(r, g, b);
                return saturation > 0.3 && hue >= 20 && hue <= 150;
            },
            coverage: 0.7, outsideWindow: 0.012, ownedLand: 0.004,
        },
    },
    {
        slug: 'mystic-lake', mood: 'underwater', traced: {
            window: { hue: [182, 206], minSaturation: 0.85, minLightness: 0.2, maxLightness: 0.55, erode: 0, minRegionPx: 1 },
            // The coral is yellow-green, the rocks and the weed purple.
            land: (r, g, b) => (r > b && g > b) || (r > g + 30 && b > g),
            coverage: 0.7, outsideWindow: 0.05, ownedLand: 0.001,
        },
    },
    {
        slug: 'poison-swamp', mood: 'eerie', traced: {
            window: { hue: [272, 300], minSaturation: 0.3, minLightness: 0.35, maxLightness: 0.78, erode: 0, minRegionPx: 1 },
            // The violet swamp floor, the teal stairs and towers.
            land: (r, g, b) => (b > r + 40 && b > g) || g > r,
            coverage: 0.9, outsideWindow: 0.002, ownedLand: 0.001,
        },
    },
];

interface Painting { image: RgbaImage; input: unknown; spec: ZoneAmbienceSpec; owner: Int16Array }
function painting(slug: string): Painting {
    const bytes = readFileSync(`${ART}/${slug}.png`);
    const record = manifest.zones.find(row => row.slug === slug)!;
    expect(createHash('sha256').update(bytes).digest('hex')).toBe(record.sha256);
    const image = decodePng(bytes, inflateSync);
    expect([image.width, image.height]).toEqual([record.width, record.height]);
    const input: unknown = JSON.parse(readFileSync(`public/zone-ambience/${slug}.json`, 'utf8'));
    const spec = parseZoneAmbienceSpec(input, slug, { width: image.width, height: image.height });
    expect(spec, `${slug} sidecar parses strictly against its native painting`).not.toBeNull();
    const owner = new Int16Array(image.width * image.height).fill(-1);
    rasterWaterRegions(spec!).forEach((raster, index) => raster.mask.data.forEach((on, p) => { if (on) owner[p] = index; }));
    return { image, input, spec: spec!, owner };
}

function obstacles(slug: string): ObstacleFixture {
    const fixture = JSON.parse(readFileSync(`src/testing/fixtures/zone-${slug}-obstacles.json`, 'utf8')) as ObstacleFixture;
    expect(fixture.source).toBe(`public/maps/zone-${slug}.json`);
    return fixture;
}

const overlaps = (a: MapRect, b: MapRect, margin = 0) =>
    a.x < b.x + b.w + margin && b.x < a.x + a.w + margin && a.y < b.y + b.h + margin && b.y < a.y + a.h + margin;
const onPainting = (rect: MapRect, width: number, height: number) =>
    rect.x >= 0 && rect.y >= 0 && rect.x + rect.w <= width && rect.y + rect.h <= height;

/** Mount the shipped renderer on the decoded art: the visit budget, not arithmetic, decides what mounts. */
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

/** Cells a body centered there would overlap `rect` with. */
function cellsOver(grid: ReachGrid, rect: MapRect, halfWidth: number, halfHeight: number): number[] {
    const out: number[] = [];
    for (let cell = 0; cell < grid.open.length; cell++) {
        const cx = (cell % grid.cols) * grid.step + grid.step / 2, cy = Math.floor(cell / grid.cols) * grid.step + grid.step / 2;
        if (overlaps({ x: cx - halfWidth, y: cy - halfHeight, w: halfWidth * 2, h: halfHeight * 2 }, rect)) out.push(cell);
    }
    return out;
}

describe('pond, lake, river and marsh Friend Areas at night', () => {
    it('covers the seven water Friend Areas, each a registry row on its own painting', () => {
        expect(AREAS.map(area => area.slug).sort()).toEqual(['mystic-lake', 'peanut-swamp', 'poison-swamp', 'rub-a-dub-river', 'tadpole-pond', 'turtleshell-pond', 'waterfall-lake']);
        for (const { slug } of AREAS) {
            const row = ZONE_REGISTRY.find(entry => entry.slug === slug)!;
            const record = manifest.zones.find(entry => entry.slug === slug)!;
            expect(row, slug).toMatchObject({ kind: 'friend-area', image: record.image, sourceId: record.source });
        }
    });

    describe.each(AREAS)('$slug', area => {
        const art = painting(area.slug);
        const { width, height } = art.image;
        const fixture = obstacles(area.slug);
        const spec = art.spec;
        const lamps = spec.lamps ?? [];
        const lights = spec.lights ?? [];

        it('parses strictly to exactly what the file says', () => {
            expect(spec).toStrictEqual(art.input);
            expect(spec.painting).toEqual({ width, height });
            expect([fixture.mapWidth, fixture.mapHeight]).toEqual([width, height]);
        });

        it('authors its mood, and the zone night reads it', () => {
            expect(spec.mood).toBe(area.mood);
            const row = ZONE_REGISTRY.find(entry => entry.slug === area.slug)!;
            expect(zoneMoodFor(row, spec)).toBe(area.mood);
        });

        it('has at least one night light source', () => {
            expect(lights.length + lamps.length + (spec.lava?.length ?? 0)).toBeGreaterThan(0);
            expect(lamps.length).toBeGreaterThan(0);
        });

        if (area.water) {
            it('keeps the water regions it shipped with', () => {
                // The file's own water array, as authored (the parse is a fresh copy in its own key order).
                const authored = (art.input as { water: unknown }).water;
                expect(createHash('sha256').update(JSON.stringify(authored)).digest('hex')).toBe(area.water);
            });
        }

        const traced = area.traced;
        if (traced) {
            it('owns painted water only, and most of it', () => {
                let owned = 0, ownedLand = 0, outside = 0, water = 0, waterOwned = 0;
                for (let p = 0; p < art.owner.length; p++) {
                    const r = art.image.data[p * 4], g = art.image.data[p * 4 + 1], b = art.image.data[p * 4 + 2];
                    const inWindow = isWaterPixel(r, g, b, traced.window);
                    if (inWindow) { water++; if (art.owner[p] >= 0) waterOwned++; }
                    if (art.owner[p] < 0) continue;
                    owned++;
                    if (traced.land(r, g, b)) ownedLand++;
                    if (!inWindow) outside++;
                }
                expect(owned).toBeGreaterThan(10_000);
                expect(ownedLand / owned).toBeLessThan(traced.ownedLand);
                expect(outside / owned).toBeLessThan(traced.outsideWindow);
                expect(waterOwned / water).toBeGreaterThan(traced.coverage);
            });

            it('traces still water in one texture a region, inside the visit budget', async () => {
                expect(spec.water.every(region => region.kind === 'still')).toBe(true);
                expect(spec.water.length).toBeLessThanOrEqual(BALANCE.zoneAmbience.limits.maxTextures);
                const { ready, diagnostics } = await mountedDiagnostics(art);
                expect(ready).toBe(true);
                expect(diagnostics).toMatchObject({ state: 'ready', regionCount: spec.water.length, textureCount: spec.water.length, issues: [] });
                expect(diagnostics.retainedBytes).toBeLessThanOrEqual(BALANCE.zoneAmbience.limits.resourceBudgetBytes);
            });
        }

        it('draws every lamp from a sheet the objects manifest has', () => {
            for (const lamp of lamps) expect(SHEETS.has(lamp.sheet), `${lamp.id}: ${lamp.sheet}`).toBe(true);
        });

        it('stands lamps and lights inside the painting, off the exits and off the water', () => {
            const exits = fixture.exits ?? [];
            expect(exits.length).toBeGreaterThan(0);
            for (const lamp of lamps) {
                const sheet = SHEETS.get(lamp.sheet)!;
                const drawn = { x: lamp.x - sheet.frame_width / 2, y: lamp.y - sheet.frame_height, w: sheet.frame_width, h: sheet.frame_height };
                const footprint = zoneLampFootprint(lamp, sheet.frame_width);
                const lit = { x: lamp.x + lamp.lightOffset.x, y: lamp.y + lamp.lightOffset.y, w: 0, h: 0 };
                for (const [what, rect] of [['drawn art', drawn], ['footprint', footprint], ['lit point', lit]] as const) {
                    expect(onPainting(rect, width, height), `${lamp.id} ${what}`).toBe(true);
                    for (const exit of exits) expect(overlaps(rect, exit, 8), `${lamp.id} ${what} by exit ${exit.name}`).toBe(false);
                }
                // The post stands on ground: nothing under its base is animated water.
                for (let y = lamp.y - 6; y < lamp.y; y++) for (let x = lamp.x - 6; x < lamp.x + 6; x++) {
                    expect(art.owner[y * width + x], `${lamp.id} base over water at ${x},${y}`).toBe(-1);
                }
                for (const station of fixture.stations ?? []) {
                    expect(Math.hypot(station.x - lamp.x, station.y - lamp.y), `${lamp.id} by ${station.name}`).toBeGreaterThanOrEqual(24);
                }
            }
            for (const light of lights) {
                expect(light.x >= 0 && light.x <= width && light.y >= 0 && light.y <= height, light.id).toBe(true);
                for (const exit of exits) expect(overlaps({ x: light.x, y: light.y, w: 0, h: 0 }, exit, 8), `${light.id} by ${exit.name}`).toBe(false);
            }
        });

        describe.each(rosterBodies(FRAMES as SpriteFrameSizes))('$label walker', body => {
            it('keeps its reach: the lamps\' footprints wall nobody off', () => {
                const spawn = fixture.stations!.find(station => station.name === 'spawn')!;
                // What `ZoneLamps` stands up: a footprint for a foot on walkable ground, nothing on a collider.
                const footprints = lamps.filter(lamp => !colliderCovers(lamp, fixture.colliders))
                    .map(lamp => zoneLampFootprint(lamp, SHEETS.get(lamp.sheet)!.frame_width));
                const before = reachGrid(fixture, spawn, body.box);
                const after = reachGrid(fixture, spawn, body.box, footprints);
                expect(after.open[after.cellAt(spawn)]).toBe(1);
                for (let cell = 0; cell < before.open.length; cell++) {
                    // A cell the walker loses must be one a footprint covers, never ground cut off behind it.
                    if (before.open[cell] && !after.open[cell]) expect(after.walkable[cell], `cell ${cell} cut off`).toBe(0);
                }
                for (const station of fixture.stations ?? []) {
                    const cell = before.cellAt(station);
                    if (cell >= 0 && before.open[cell]) expect(after.open[cell], station.name).toBe(1);
                }
                for (const exit of fixture.exits ?? []) {
                    const reached = (grid: ReachGrid) => cellsOver(grid, exit, body.box.halfWidth, body.box.halfHeight).some(cell => grid.open[cell]);
                    expect(reached(before), `exit ${exit.name} before`).toBe(true);
                    expect(reached(after), `exit ${exit.name} with lamps`).toBe(true);
                }
            });
        });
    });
});
