import { EventEmitter } from 'node:events';
import { readFileSync } from 'node:fs';
import type Phaser from 'phaser';
import { describe, expect, it, vi } from 'vitest';
import RIDGE_MAP from '../../../../../../public/maps/zone-darkness-ridge.json';
import CLEFT_MAP from '../../../../../../public/maps/zone-mt-cleft.json';
import DEEPGREEN_MAP from '../../../../../../public/maps/zone-mt-deepgreen.json';
import DISCIPLINE_MAP from '../../../../../../public/maps/zone-mt-discipline.json';
import MOONVIEW_MAP from '../../../../../../public/maps/zone-mt-moonview.json';
import RAINBOW_MAP from '../../../../../../public/maps/zone-rainbow-peak.json';
import STRATOS_MAP from '../../../../../../public/maps/zone-stratos-lookout.json';
import RIDGE from '../../../../../testing/fixtures/zone-darkness-ridge-obstacles.json';
import CLEFT from '../../../../../testing/fixtures/zone-mt-cleft-obstacles.json';
import DEEPGREEN from '../../../../../testing/fixtures/zone-mt-deepgreen-obstacles.json';
import DISCIPLINE from '../../../../../testing/fixtures/zone-mt-discipline-obstacles.json';
import MOONVIEW from '../../../../../testing/fixtures/zone-mt-moonview-obstacles.json';
import RAINBOW from '../../../../../testing/fixtures/zone-rainbow-peak-obstacles.json';
import STRATOS from '../../../../../testing/fixtures/zone-stratos-lookout-obstacles.json';
import OBJECTS from '../../../../../testing/fixtures/objects-manifest.json';
import FRAMES from '../../../../../testing/fixtures/sprite-frame-sizes.json';
import ZONE_MANIFEST from '../../../../../testing/fixtures/zone-manifest.json';
import { decodeRuns, loadPixelFixture, paintingFacts, type PaintingFacts } from '../../../../../testing/zone-pixels/pixel-fixtures';
import { STATION_RADIUS, mapReach, reachGrid, type ObstacleFixture } from '../../../../../testing/station-reach';
import { rosterBodies, type SpriteFrameSizes } from '../../../../../testing/sprite-frames';
import { readDistrictMap, type ColliderSpec, type MapPoint, type MapRect } from '../../../../core/scenes/district-kit/district-map';
import { rasterWaterRegions } from '../../../../core/scenes/district-kit/ambience/water/water-regions';
import { ZONE_REGISTRY } from '../../../../shared/config/zones/zone-registry';
import { lightLuma, lightMapAt, presentLights } from '../../../../shared/lib/lighting/light-map';
import { lightingAtMinute } from '../../../../shared/lib/lighting/lighting-clock';
import type { SheetEntry } from '../../../../shared/lib/rendering/sheet-manifest';
import { parseZoneAmbienceSpec, type ZoneAmbienceLamp, type ZoneAmbienceSpec, type ZoneMood } from '../../../../shared/lib/zone-ambience/zone-ambience-contract';
import { zoneMoodAmbientAt, zoneMoodFor } from '../../../../shared/lib/zone-ambience/zone-mood';
import { objectSheetFor } from '../district/object-sheet';
import { ZoneLamps, zoneLampLights, type ZoneLampsHost } from './zone-lamps';
import { colliderCovers, zoneLampFootprint } from './zone-lamp-footprint';

// `ZoneLamps` draws through the plain mock, as `zone-lamps.spec.ts` does (and
// for its reason: no `LightMapLayer` here; the map is read through
// `lightMapAt`, the sum `LightMapLayer.sample` answers with).
vi.mock('phaser', async () => (await import('../../../../../testing/phaser.mock')).phaserModuleMock());

/**
 * The mountain and sky Friend Areas' ambience sidecars (parent #4613): each
 * one's mood, its placed lamps, the glows painted into the art, and open
 * water where the painting has any (only Rainbow Peak's sea). Every claim is
 * held against the native painting it was authored on, through what the zone
 * pixel generator derived from it
 * (`src/testing/zone-pixels/zone-ambience-mountains-sky.derive.ts`: its size,
 * the crystal cyan and sea masks, the color under the moon light), the zone
 * manifest whose byte pins the generator audits, the objects manifest
 * fixture the lamp art comes from, and the
 * map's own collision, flooded with the lamps' runtime footprints as
 * `extra` (a runtime solid has to reach `station-reach.ts`, says
 * `DistrictScene.addSolidRect`).
 */

const MANIFEST = ZONE_MANIFEST;
const DERIVED = loadPixelFixture<{
    /** Which pixels are the crystal tops' painted cyan (green and blue at least 180, red under 140), as runs. */
    'darkness-ridge': { width: number; height: number; cyan: number[] };
    /** The moon light's place as the generator read it, and the painted color there. */
    'mt-moonview': { moon: { x: number; y: number; rgb: [number, number, number] } };
    /** Which pixels are the painted sea's blue, or the pale crest band along its edge and in its wisps, as runs. */
    'rainbow-peak': { width: number; height: number; sea: number[] };
}>('zone-ambience-mountains-sky');
const SHEETS = new Map((OBJECTS.sheets as SheetEntry[]).map(sheet => [sheet.key, sheet]));
const BODIES = rosterBodies(FRAMES as SpriteFrameSizes);
const MIDNIGHT = 23 * 60;

/**
 * Where each lamp's flame is, from its foot (the frame's bottom center),
 * measured off the CDN art (`objects/<key>.png`, 2026-11-22): the centroid
 * of its bright pixels, rounded. A lamp's light goes on its flame.
 */
const FLAME: Readonly<Record<string, MapPoint>> = {
    'Lantern_Stone.None': { x: 0, y: -16 },
    'Crafted_Iron_Lantern.None': { x: 4, y: -14 },
    'Guild_Lantern.None': { x: 0, y: -22 },
    'Spooky_Ghost_Lamp.None': { x: -2, y: -17 },
};

interface Area {
    slug: string;
    mood: ZoneMood;
    fixture: ObstacleFixture;
    map: unknown;
}

const AREAS: readonly Area[] = [
    { slug: 'mt-deepgreen', mood: 'alpine', fixture: DEEPGREEN as ObstacleFixture, map: DEEPGREEN_MAP },
    { slug: 'mt-cleft', mood: 'alpine', fixture: CLEFT as ObstacleFixture, map: CLEFT_MAP },
    { slug: 'mt-moonview', mood: 'alpine', fixture: MOONVIEW as ObstacleFixture, map: MOONVIEW_MAP },
    { slug: 'mt-discipline', mood: 'alpine', fixture: DISCIPLINE as ObstacleFixture, map: DISCIPLINE_MAP },
    { slug: 'darkness-ridge', mood: 'eerie', fixture: RIDGE as ObstacleFixture, map: RIDGE_MAP },
    { slug: 'rainbow-peak', mood: 'alpine', fixture: RAINBOW as ObstacleFixture, map: RAINBOW_MAP },
    { slug: 'stratos-lookout', mood: 'alpine', fixture: STRATOS as ObstacleFixture, map: STRATOS_MAP },
];

interface Painting { image: PaintingFacts; input: unknown; spec: ZoneAmbienceSpec }

/** The native painting's facts (its size is the manifest's), and the sidecar parsed strictly against it. */
function painting(slug: string): Painting {
    const record = MANIFEST.zones.find(row => row.slug === slug)!;
    const image = paintingFacts(record.image);
    expect([image.width, image.height], `${slug} painting`).toEqual([record.width, record.height]);
    const input: unknown = JSON.parse(readFileSync(`public/zone-ambience/${slug}.json`, 'utf8'));
    const spec = parseZoneAmbienceSpec(input, slug, { width: image.width, height: image.height });
    expect(spec, `${slug} sidecar parses strictly against its native painting`).not.toBeNull();
    return { image, input, spec: spec! };
}

const sheetOf = (lamp: ZoneAmbienceLamp): SheetEntry => {
    const key = objectSheetFor({ exists: (_category: string, name: string) => SHEETS.has(name) }, lamp.sheet);
    return SHEETS.get(key ?? '')!;
};

/** The lamp's drawn frame: its bottom edge on the foot, centered (origin 0.5, 1). */
const artBox = (lamp: ZoneAmbienceLamp): MapRect => {
    const sheet = sheetOf(lamp);
    return { x: lamp.x - sheet.frame_width / 2, y: lamp.y - sheet.frame_height, w: sheet.frame_width, h: sheet.frame_height };
};

const overlaps = (a: MapRect, b: MapRect) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
const inside = (p: MapPoint, r: MapRect) => p.x >= r.x && p.x <= r.x + r.w && p.y >= r.y && p.y <= r.y + r.h;

/** The solids `ZoneLamps` stands up on this map: a footprint for each foot on walkable ground. */
function footprints(lamps: readonly ZoneAmbienceLamp[], colliders: readonly ColliderSpec[]): MapRect[] {
    return lamps.filter(lamp => !colliderCovers(lamp, colliders)).map(lamp => zoneLampFootprint(lamp, sheetOf(lamp).frame_width));
}

/** Whether a body standing in some flooded cell overlaps `rect`: the exit's walk-into handoff can fire. */
function entersRect(grid: ReturnType<typeof reachGrid>, rect: MapRect, box: { halfWidth: number; halfHeight: number }): boolean {
    for (let cell = 0; cell < grid.open.length; cell++) {
        if (!grid.open[cell]) continue;
        const cx = (cell % grid.cols) * grid.step + grid.step / 2;
        const cy = Math.floor(cell / grid.cols) * grid.step + grid.step / 2;
        if (overlaps({ x: cx - box.halfWidth, y: cy - box.halfHeight, w: box.halfWidth * 2, h: box.halfHeight * 2 }, rect)) return true;
    }
    return false;
}

/** A scene and a loader over the objects manifest fixture: what `ZoneLamps` draws through. */
function fakeHost(colliders: readonly ColliderSpec[]) {
    const textures = new Set<string>();
    const sprites: { name: string; destroy: () => void }[] = [];
    const sprite = () => {
        const object = {
            name: '', depth: 0,
            setOrigin: () => object,
            setDepth: (depth: number) => Object.assign(object, { depth }),
            setName: (name: string) => Object.assign(object, { name }),
            destroy: vi.fn(),
        };
        sprites.push(object);
        return object;
    };
    const scene = {
        events: new EventEmitter(),
        time: { now: 0 },
        textures: { exists: (key: string) => textures.has(key), createCanvas: () => null },
        add: { sprite },
    } as unknown as Phaser.Scene;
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
    const solids: MapRect[] = [];
    const host: ZoneLampsHost = {
        loader,
        colliders: () => colliders,
        addSolid: rect => { solids.push(rect); return { destroy: vi.fn() }; },
        alive: () => true,
    };
    return { scene, host, solids, sprites };
}

describe.each(AREAS)('$slug ambience sidecar', area => {
    const art = painting(area.slug);
    const { spec } = art;
    const row = ZONE_REGISTRY.find(entry => entry.slug === area.slug)!;
    const lamps = spec.lamps ?? [];
    const colliders = area.fixture.colliders;
    const spawn = area.fixture.stations!.find(station => station.name === 'spawn')!;

    it('is authored on the registry painting at its native size, and parses to exactly what it says', () => {
        const record = MANIFEST.zones.find(entry => entry.slug === area.slug)!;
        expect(row).toMatchObject({ image: record.image, sourceId: record.source, kind: 'friend-area' });
        expect(spec.painting).toEqual({ width: art.image.width, height: art.image.height });
        expect(spec).toStrictEqual(art.input);
    });

    it('keeps its emitted collision fixture in step with the shipped map', () => {
        const map = readDistrictMap(area.map as Parameters<typeof readDistrictMap>[0]);
        expect([area.fixture.mapWidth, area.fixture.mapHeight]).toEqual([art.image.width, art.image.height]);
        expect(area.fixture.colliders).toEqual(map.rawColliders);
        expect(area.fixture.stations).toEqual(map.stations.map(({ name, x, y }) => ({ name, x, y })));
    });

    it(`names its mood, ${area.mood}, and the night reads it`, () => {
        expect(spec.mood).toBe(area.mood);
        expect(zoneMoodFor(row, spec)).toBe(area.mood);
    });

    it('lights the night: at least one placed lamp, every lamp drawn from the objects manifest fixture with its light on the flame', () => {
        expect(lamps.length).toBeGreaterThan(0);
        expect(new Set(lamps.map(lamp => lamp.id)).size).toBe(lamps.length);
        for (const lamp of lamps) {
            const sheet = sheetOf(lamp);
            expect(sheet, `${lamp.id}: ${lamp.sheet}`).toBeDefined();
            expect(FLAME[sheet.key], `${lamp.id}: ${sheet.key} has a measured flame`).toBeDefined();
            expect(lamp.lightOffset, lamp.id).toEqual(FLAME[sheet.key]);
            // The whole frame is on the painting, so no lamp is cut by its edge.
            const box = artBox(lamp);
            expect(box.x >= 0 && box.y >= 0 && box.x + box.w <= art.image.width && box.y + box.h <= art.image.height, lamp.id).toBe(true);
            expect(lamp.color, lamp.id).toMatch(/^#[0-9a-f]{6}$/);
        }
    });

    it('stands each lamp on or at the edge of walkable ground, clear of the spawn, the exits, the stations and each other', () => {
        const solids = footprints(lamps, colliders);
        for (const lamp of lamps) {
            // A foot on a collider is at the walkable ground's edge, never out in the scenery.
            let beside = !colliderCovers(lamp, colliders);
            for (let dy = -12; dy <= 12 && !beside; dy += 2) for (let dx = -12; dx <= 12 && !beside; dx += 2) {
                if (Math.hypot(dx, dy) <= 12 && !colliderCovers({ x: lamp.x + dx, y: lamp.y + dy }, colliders)) beside = true;
            }
            expect(beside, `${lamp.id} stands beside walkable ground`).toBe(true);
            expect(Math.hypot(lamp.x - spawn.x, lamp.y - spawn.y), `${lamp.id} from the spawn`).toBeGreaterThanOrEqual(32);
            expect(inside(spawn, artBox(lamp)), `${lamp.id} hides the spawn`).toBe(false);
            for (const exit of area.fixture.exits ?? []) expect(overlaps(artBox(lamp), exit), `${lamp.id} over exit ${exit.name}`).toBe(false);
        }
        for (const solid of solids) {
            for (const station of area.fixture.stations ?? []) expect(inside(station, solid), `footprint on ${station.name}`).toBe(false);
        }
        for (let i = 0; i < lamps.length; i++) for (let j = i + 1; j < lamps.length; j++) {
            expect(Math.hypot(lamps[i].x - lamps[j].x, lamps[i].y - lamps[j].y), `${lamps[i].id} and ${lamps[j].id}`).toBeGreaterThanOrEqual(24);
        }
    });

    it('mounts every lamp through ZoneLamps with no issue, standing the footprints this spec floods', async () => {
        const fake = fakeHost(colliders);
        const mounted = new ZoneLamps(fake.scene, lamps, fake.host);
        await mounted.ready;
        expect(mounted.issues()).toEqual([]);
        expect(mounted.report().map(lamp => lamp.state)).toEqual(lamps.map(() => 'mounted'));
        expect(fake.solids).toEqual(footprints(lamps, colliders));
        // Drawn one sheet at a time, so in sheet order rather than row order.
        expect(fake.sprites.map(sprite => sprite.name).sort()).toEqual(lamps.map(lamp => `zone-lamp:${lamp.id}`).sort());
        mounted.destroy();
    });

    it('lifts the night map at every lamp\'s flame above the mood\'s own midnight', () => {
        const frame = lightingAtMinute(MIDNIGHT, {});
        const ambient = zoneMoodAmbientAt(area.mood, MIDNIGHT, {});
        const dark = lightLuma(lightMapAt(0, 0, ambient, []));
        const lit = presentLights(lamps.flatMap(lamp => zoneLampLights(lamp, 1)), frame.duskMix);
        for (const lamp of lamps) {
            const head = { x: lamp.x + lamp.lightOffset.x, y: lamp.y + lamp.lightOffset.y };
            expect(lightLuma(lightMapAt(head.x, head.y, ambient, lit)), lamp.id).toBeGreaterThan(dark * 1.5);
        }
    });

    describe.each(BODIES)('$label walker', body => {
        it('walks the same ground with the lamps standing: nothing walled off, every exit and station still reached', () => {
            const solids = footprints(lamps, colliders);
            const bare = reachGrid(area.fixture, spawn, body.box);
            const lit = reachGrid(area.fixture, spawn, body.box, solids);
            expect(mapReach(area.fixture, spawn, body.box, solids).standable(spawn)).toBe(true);
            // A cell the lamps take out of the flood is one a footprint itself blocks: no pocket sealed off behind one.
            for (let cell = 0; cell < bare.open.length; cell++) {
                if (bare.open[cell] && !lit.open[cell]) expect(lit.walkable[cell], `cell ${cell} cut off`).toBe(0);
            }
            for (const exit of area.fixture.exits ?? []) {
                if (entersRect(bare, exit, body.box)) expect(entersRect(lit, exit, body.box), `exit ${exit.name}`).toBe(true);
            }
            const bareReach = mapReach(area.fixture, spawn, body.box);
            const litReach = mapReach(area.fixture, spawn, body.box, solids);
            for (const station of area.fixture.stations ?? []) {
                if (bareReach.approach(station).closest <= STATION_RADIUS) {
                    expect(litReach.approach(station).closest, station.name).toBeLessThanOrEqual(STATION_RADIUS);
                }
            }
        });
    });
});

describe('the painted glows the mountain and sky nights light', () => {
    it('lights each glow painted into the art on the painting, and none where there is none', () => {
        const lit = Object.fromEntries(AREAS.map(area => [area.slug, (painting(area.slug).spec.lights ?? []).map(light => light.id)]));
        expect(lit).toEqual({
            'mt-deepgreen': [],
            'mt-cleft': [],
            'mt-moonview': ['moon', 'west-pines', 'south-pines', 'east-pines'],
            'mt-discipline': [],
            'darkness-ridge': ['clearing-glow', 'west-hollow', 'east-hollow', 'south-hollow', 'west-crystal', 'east-crystal'],
            'rainbow-peak': ['west-rainbow', 'east-rainbow', 'southwest-rainbow', 'southeast-rainbow'],
            'stratos-lookout': [],
        });
    });

    it('centers Darkness Ridge\'s crystal lights on the painted cyan crystal tops', () => {
        const { image, spec } = painting('darkness-ridge');
        const derived = DERIVED['darkness-ridge'];
        expect([derived.width, derived.height]).toEqual([image.width, image.height]);
        const mask = decodeRuns(derived.cyan);
        for (const id of ['west-crystal', 'east-crystal']) {
            const light = spec.lights!.find(entry => entry.id === id)!;
            let cyan = 0;
            for (let y = light.y - 12; y <= light.y + 12; y++) for (let x = light.x - 12; x <= light.x + 12; x++) {
                if (mask[y * image.width + x] === 1) cyan++;
            }
            expect(cyan, id).toBeGreaterThan(60);
        }
    });

    it('centers Mt. Moonview\'s moon light on the painted moon', () => {
        const { spec } = painting('mt-moonview');
        const moon = spec.lights!.find(entry => entry.id === 'moon')!;
        // The generator sampled the painting where the sidecar put the moon; a moved moon is sampled again first.
        const sampled = DERIVED['mt-moonview'].moon;
        expect({ x: sampled.x, y: sampled.y }).toEqual({ x: moon.x, y: moon.y });
        const [r, g, b] = sampled.rgb;
        // The pale yellow disc, not the night sky round it.
        expect(r).toBeGreaterThan(220);
        expect(g).toBeGreaterThan(220);
        expect(b).toBeGreaterThan(150);
        expect(b).toBeLessThan(r);
    });
});

describe('Rainbow Peak sea', () => {
    const { image, spec } = painting('rainbow-peak');
    const owner = new Int16Array(image.width * image.height).fill(-1);
    rasterWaterRegions(spec).forEach((raster, index) => raster.mask.data.forEach((on, p) => { if (on) owner[p] = index; }));
    /** The painted sea's blue, and the pale crest band along its edge and in its wisps (the generator's mask). */
    const seaMask = decodeRuns(DERIVED['rainbow-peak'].sea);
    const sea = (p: number) => seaMask[p] === 1;

    it('is the one painting of the seven with open water: two still reaches either side of the summit', () => {
        for (const area of AREAS) {
            if (area.slug !== 'rainbow-peak') expect(painting(area.slug).spec.water, area.slug).toEqual([]);
        }
        expect(spec.water.map(region => [region.id, region.kind])).toEqual([['sea-west', 'still'], ['sea-east', 'still']]);
    });

    it('owns painted sea only, and nearly all of it', () => {
        expect([DERIVED['rainbow-peak'].width, DERIVED['rainbow-peak'].height]).toEqual([image.width, image.height]);
        expect(seaMask.length).toBe(owner.length);
        let owned = 0, ownedSea = 0, seaTop = 0, seaTopOwned = 0;
        for (let p = 0; p < owner.length; p++) {
            const wet = sea(p);
            if (owner[p] >= 0) { owned++; if (wet) ownedSea++; }
            // The band above the cloud bank; the summit's own sky-blue rock shading is below it.
            if (wet && Math.floor(p / image.width) < 60) { seaTop++; if (owner[p] >= 0) seaTopOwned++; }
        }
        expect(owned).toBeGreaterThan(8000);
        expect(ownedSea / owned).toBe(1);
        // What is left out: the 3-8 px slivers between the summit's tree crowns
        // (x 181-207 and 248-277), which a ripple would paint over the trees,
        // and the cloud edge's pixel steps under a straight-edged trace.
        expect(seaTopOwned / seaTop).toBeGreaterThan(0.9);
    });

    it('lies wholly behind the map\'s colliders: a walker never stands in it', () => {
        for (let p = 0; p < owner.length; p++) {
            if (owner[p] < 0) continue;
            const point = { x: (p % image.width) + 0.5, y: Math.floor(p / image.width) + 0.5 };
            expect(colliderCovers(point, (RAINBOW as ObstacleFixture).colliders), `${point.x},${point.y}`).toBe(true);
        }
    });
});
