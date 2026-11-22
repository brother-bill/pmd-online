import { createHash } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { inflateSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';
import FRAMES from '../../../../../testing/fixtures/sprite-frame-sizes.json';
import OBJECTS from '../../../../../testing/fixtures/objects-manifest.json';
import { zoneObstacles } from '../../../../../testing/home-zone-maps';
import { mapReach, reachGrid } from '../../../../../testing/station-reach';
import { rosterBodies } from '../../../../../testing/sprite-frames';
import type { SpriteFrameSizes } from '../../../../../testing/sprite-frames';
import type { ColliderSpec, MapPoint, MapRect } from '../../../../core/scenes/district-kit/district-map';
import { rasterWaterRegions } from '../../../../core/scenes/district-kit/ambience/water/water-regions';
import { BALANCE } from '../../../../shared/config/balance.config';
import { ZONE_REGISTRY } from '../../../../shared/config/zones/zone-registry';
import { lightLuma, lightMapAt, presentLights } from '../../../../shared/lib/lighting/light-map';
import type { LightSource } from '../../../../shared/lib/lighting/light-map';
import { lightingAtMinute } from '../../../../shared/lib/lighting/lighting-clock';
import type { SheetEntry } from '../../../../shared/lib/rendering/sheet-manifest';
import { decodePng } from '../../../../shared/lib/wardrobe/wardrobe-art';
import { parseZoneAmbienceSpec } from '../../../../shared/lib/zone-ambience/zone-ambience-contract';
import type { ZoneAmbienceLamp, ZoneAmbienceSpec, ZoneMood } from '../../../../shared/lib/zone-ambience/zone-ambience-contract';
import { zoneMoodAmbientAt, zoneMoodFor } from '../../../../shared/lib/zone-ambience/zone-mood';
import type { colliderCovers as ColliderCovers, zoneLampFootprint as ZoneLampFootprint, zoneLampLights as ZoneLampLights } from './zone-lamps';

/*
 * What `ZoneLamps` stands up, restated over the same BALANCE rows. A type-only
 * import of `zone-lamps.ts`, as `zone-night.spec.ts` keeps one: importing it at
 * run time brings Phaser (and a Phaser mock) into the worker, and under
 * `isolate: false` that moves which mock `LightMapLayer` binds, which failed
 * `zone-night.spec.ts`'s earcut spy in the full suite. `zone-lamps.spec.ts`
 * pins the real functions; the signatures below are held to theirs.
 */
const colliderCovers: typeof ColliderCovers = (point, colliders: readonly ColliderSpec[]) => colliders.some(c => c.kind === 'rect'
    ? point.x >= c.x && point.x <= c.x + c.w && point.y >= c.y && point.y <= c.y + c.h
    : Math.hypot(point.x - c.cx, point.y - c.cy) <= c.r);
const zoneLampFootprint: typeof ZoneLampFootprint = (lamp, frameWidth) => {
    const { widthShare, minWidth, maxWidth, height } = BALANCE.zoneNight.lamps.footprint;
    const w = Math.min(maxWidth, Math.max(minWidth, Math.round(frameWidth * widthShare)));
    return { x: lamp.x - w / 2, y: lamp.y - height / 2, w, h: height };
};
const zoneLampLights: typeof ZoneLampLights = (lamp, level, reach = 1) => {
    const tuning = BALANCE.zoneNight.lamps;
    const colour = Number.parseInt(lamp.color.slice(1), 16);
    const pool = lamp.radius * tuning.pool.radiusScale;
    return [
        { id: `lamp:${lamp.id}`, x: lamp.x + lamp.lightOffset.x, y: lamp.y + lamp.lightOffset.y,
            radius: lamp.radius * reach, baseRadius: lamp.radius, colour, level, strength: tuning.headStrength },
        { id: `lamp:${lamp.id}:pool`, x: lamp.x, y: lamp.y,
            radius: pool * reach, baseRadius: pool, colour, level, strength: tuning.pool.strength },
    ];
};

/**
 * The plains, badlands and desert Friend Areas' nights (parent #4613): one
 * sidecar each under `public/zone-ambience/`, held here to the painting it
 * was authored over and to the map the player walks.
 *
 * - **The painting** is the tracked reference (`docs/reference/zone-paintings`),
 *   pinned by SHA-256 here AND in its manifest row, at the sidecar's size and
 *   the map's.
 * - **The parse** is strict and exact: the file parses to itself, a stray
 *   field or the wrong size rejects it, and its mood is the one its habitat
 *   tag already names (`temperate` for plains, `arid` for badlands and
 *   desert), so writing it down changes no grade.
 * - **Water** only where the painting has some: Beau Plains' distant lake,
 *   and nothing on the other eight.
 * - **Lamps** are real objects-manifest art with the flame where the art's
 *   flame is, stand wholly on the painting, keep clear of the road home and
 *   the spawn, and light the night: every area has at least one source.
 * - **Reach** is unchanged: with each lamp's footprint (`zoneLampFootprint`,
 *   what `ZoneLamps` stands up on walkable ground) the spawn still floods to
 *   every cell it reached before, short of the footprints themselves, walks
 *   into the road home, and stands where it stood on every station marker,
 *   for each of the roster's extreme bodies.
 */

interface Area {
    readonly mood: ZoneMood;
    readonly sha256: string;
    readonly water: number;
    readonly lights: number;
    readonly lamps: number;
}

const AREAS: Readonly<Record<string, Area>> = {
    'beau-plains': { mood: 'temperate', sha256: '5602050ab9e1f175c860db8ea3403f0fc416b12ca3724ed0c0bef33df214dda7', water: 1, lights: 0, lamps: 3 },
    'sky-blue-plains': { mood: 'temperate', sha256: 'df7403555a66878c0e66f0eb1eef7c27d6e44cead039025d9b833ebfba453cae', water: 0, lights: 0, lamps: 3 },
    'sacred-field': { mood: 'temperate', sha256: 'e20ddc24f77da9f05ace5c4030feb7551cb1e3fb3423abb92745f59535bce526', water: 0, lights: 0, lamps: 3 },
    'safari': { mood: 'temperate', sha256: '60fa123a0e24fab4550535d1ff76413251f5166aa46fe4c160498f7a08a79eff', water: 0, lights: 0, lamps: 3 },
    'wild-plains': { mood: 'temperate', sha256: '731956e382ca372e52f839cfba1e632d2c11121f04a8754dfdecb9979e212c1f', water: 0, lights: 0, lamps: 3 },
    'ravaged-field': { mood: 'arid', sha256: '0270d20b391dbd6ba227c5b337816c5ed04ead174071c746568f980ddef66d7d', water: 0, lights: 0, lamps: 3 },
    'magnetic-quarry': { mood: 'arid', sha256: 'dd710f693064d8258944cd7d8f7ab85e4fdf6b196bc3cb8418c1d7a4897e3d48', water: 0, lights: 0, lamps: 2 },
    'thunder-meadow': { mood: 'arid', sha256: 'e952fd7406f5fa5c3168f48480fdf87ea8ae246b6e7ae813171a2061d2d0da72', water: 0, lights: 0, lamps: 3 },
    'furnace-desert': { mood: 'arid', sha256: '67464b8585f2a3bb364e0fc68386cd36aafc4bb5aadffc6c70b80a819504f330', water: 0, lights: 1, lamps: 2 },
};

/**
 * Where each lamp art's flame is, from its foot (bottom center): the
 * centroid of the frame's bright warm pixels (alpha > 200, red > 220,
 * green > 160), measured on the CDN's `objects/<sheet>.png` on 2026-11-22
 * and rounded. A sidecar's `lightOffset` for that art is this, so the head
 * light sits in the lantern and not beside it.
 */
const LAMP_ART: Readonly<Record<string, MapPoint>> = {
    'Garden_Lantern_Post.None': { x: 0, y: -26 },
    'Lantern_Stone.None': { x: -1, y: -18 },
    'Campfire_Set.None': { x: 1, y: -21 },
    'Explorer_Campfire_Set.None': { x: 0, y: -15 },
    'Crafted_Iron_Lantern.None': { x: 4, y: -14 },
};

/** How far a lamp's art and footprint stay from the road home's rect, px. */
const EXIT_CLEARANCE = 32;
/** How far a lamp's footprint stays from the spawn point, px. */
const SPAWN_CLEARANCE = 32;
const MIDNIGHT = 23 * 60;

const SHEETS = new Map((OBJECTS.sheets as SheetEntry[]).map(sheet => [sheet.key, sheet]));
const BODIES = rosterBodies(FRAMES as SpriteFrameSizes);
const STAGING = 'docs/reference/zone-paintings/staging/feature/zone';
const APP_ROOT = ['.', 'apps/pmd-online'].map(base => join(process.cwd(), base)).find(root => existsSync(join(root, STAGING)))!;
const MANIFEST = JSON.parse(readFileSync(join(APP_ROOT, STAGING, 'manifest.json'), 'utf8')) as {
    zones: { slug: string; width: number; height: number; sha256: string }[];
};

function sidecarText(slug: string): string {
    return readFileSync(join(APP_ROOT, 'public/zone-ambience', `${slug}.json`), 'utf8');
}

/** A lamp's art on the painting: its frame, bottom edge on the foot. */
function artBox(lamp: ZoneAmbienceLamp): MapRect {
    const sheet = SHEETS.get(lamp.sheet)!;
    return { x: lamp.x - sheet.frame_width / 2, y: lamp.y - sheet.frame_height, w: sheet.frame_width, h: sheet.frame_height };
}

/** The footprint `ZoneLamps` stands up, or null where the foot is already on the map's own collision. */
function footprint(lamp: ZoneAmbienceLamp, slug: string): MapRect | null {
    if (colliderCovers(lamp, zoneObstacles(slug).colliders)) return null;
    return zoneLampFootprint(lamp, SHEETS.get(lamp.sheet)!.frame_width);
}

/** The gap between two rects, 0 when they touch or overlap. */
function rectGap(a: MapRect, b: MapRect): number {
    const dx = Math.max(0, b.x - (a.x + a.w), a.x - (b.x + b.w));
    const dy = Math.max(0, b.y - (a.y + a.h), a.y - (b.y + b.h));
    return Math.hypot(dx, dy);
}

function inside(rect: MapRect, width: number, height: number): boolean {
    return rect.x >= 0 && rect.y >= 0 && rect.x + rect.w <= width && rect.y + rect.h <= height;
}

describe('plains, badlands and desert Friend Area sidecars (parent #4613)', () => {
    it('covers every friend area tagged plains, badlands or desert', () => {
        const rows = ZONE_REGISTRY.filter(row => row.kind === 'friend-area'
            && row.tags.some(tag => tag === 'plains' || tag === 'badlands' || tag === 'desert'));
        expect(rows.map(row => row.slug).sort()).toEqual(Object.keys(AREAS).sort());
    });

    it('names lamp art the objects manifest carries, one frame each', () => {
        for (const key of Object.keys(LAMP_ART)) {
            expect(SHEETS.get(key), key).toBeDefined();
            expect(SHEETS.get(key)!.rows * SHEETS.get(key)!.frames_per_row, key).toBe(1);
        }
    });
});

describe.each(Object.entries(AREAS))('%s at night', (slug, area) => {
    const bytes = readFileSync(join(APP_ROOT, STAGING, `${slug}.png`));
    const image = decodePng(bytes, input => new Uint8Array(inflateSync(input)));
    const text = sidecarText(slug);
    const input = JSON.parse(text) as ZoneAmbienceSpec;
    const spec = parseZoneAmbienceSpec(input, slug, image)!;
    const row = ZONE_REGISTRY.find(candidate => candidate.slug === slug)!;
    const fixture = zoneObstacles(slug);
    const spawn = fixture.stations!.find(station => station.name === 'spawn')!;
    const exits = fixture.exits ?? [];

    it('is authored over the tracked painting at its native size, the size of its map', () => {
        expect(createHash('sha256').update(bytes).digest('hex')).toBe(area.sha256);
        const record = MANIFEST.zones.find(zone => zone.slug === slug)!;
        expect(record.sha256).toBe(area.sha256);
        expect([image.width, image.height]).toEqual([record.width, record.height]);
        expect(input.painting).toEqual({ width: record.width, height: record.height });
        expect([fixture.mapWidth, fixture.mapHeight]).toEqual([record.width, record.height]);
    });

    it('parses strictly to exactly what the file says', () => {
        expect(spec).not.toBeNull();
        expect(spec).toStrictEqual(input);
        expect(parseZoneAmbienceSpec(input, 'wrong-zone', image)).toBeNull();
        expect(parseZoneAmbienceSpec(input, slug, { width: image.width + 1, height: image.height })).toBeNull();
        expect(parseZoneAmbienceSpec({ ...input, extra: true }, slug, image)).toBeNull();
        const strayLampField = { ...input, lamps: input.lamps!.map((lamp, i) => i === 0 ? { ...lamp, glow: 1 } : lamp) };
        expect(parseZoneAmbienceSpec(strayLampField, slug, image)).toBeNull();
        expect(text.endsWith('\n')).toBe(true);
    });

    it(`grades its night ${area.mood}, the mood its habitat tag already names, and keeps its particles`, () => {
        expect(spec.mood).toBe(area.mood);
        expect(zoneMoodFor(row)).toBe(area.mood);
        expect(zoneMoodFor(row, spec)).toBe(area.mood);
        // No biome override: the particles stay the ones its tags infer.
        expect(spec.biome).toBeUndefined();
        expect(spec.lava).toBeUndefined();
    });

    it(area.water ? 'animates the water the painting shows' : 'animates no water: the painting shows none', () => {
        expect(spec.water).toHaveLength(area.water);
        expect(spec.lights ?? []).toHaveLength(area.lights);
        expect(spec.lamps).toHaveLength(area.lamps);
    });

    it('stands real lamp art wholly on the painting, its flame where the art has one', () => {
        for (const lamp of spec.lamps!) {
            expect(LAMP_ART[lamp.sheet], `${lamp.id}: ${lamp.sheet}`).toBeDefined();
            expect(lamp.lightOffset, lamp.id).toEqual(LAMP_ART[lamp.sheet]);
            const box = artBox(lamp);
            expect(inside(box, image.width, image.height), `${lamp.id} art ${JSON.stringify(box)}`).toBe(true);
            const head = { x: lamp.x + lamp.lightOffset.x, y: lamp.y + lamp.lightOffset.y };
            expect(head.x > box.x && head.x < box.x + box.w && head.y > box.y && head.y < box.y + box.h, lamp.id).toBe(true);
            const print = footprint(lamp, slug);
            if (print) expect(inside(print, image.width, image.height), `${lamp.id} footprint`).toBe(true);
        }
    });

    it('keeps every lamp off the road home and clear of the spawn', () => {
        expect(exits.length).toBeGreaterThan(0);
        for (const lamp of spec.lamps!) {
            const print = footprint(lamp, slug) ?? zoneLampFootprint(lamp, SHEETS.get(lamp.sheet)!.frame_width);
            for (const exit of exits) {
                expect(rectGap(artBox(lamp), exit), `${lamp.id} art to ${exit.name}`).toBeGreaterThanOrEqual(EXIT_CLEARANCE);
                expect(rectGap(print, exit), `${lamp.id} footprint to ${exit.name}`).toBeGreaterThanOrEqual(EXIT_CLEARANCE);
            }
            expect(rectGap(print, { x: spawn.x, y: spawn.y, w: 0, h: 0 }), `${lamp.id} to the spawn`)
                .toBeGreaterThanOrEqual(SPAWN_CLEARANCE);
            for (const station of fixture.stations!) {
                expect(colliderCovers(station, [{ kind: 'rect', ...print }]), `${lamp.id} on ${station.name}`).toBe(false);
            }
        }
    });

    it('lights its night: every lamp, and every painted glow, brightens the ground round it at midnight', () => {
        const frame = lightingAtMinute(MIDNIGHT, {});
        const ambient = zoneMoodAmbientAt(spec.mood!, MIDNIGHT, {});
        const dark = lightLuma(lightMapAt(0, 0, ambient, []));
        const sources = spec.lamps!.length + (spec.lights?.length ?? 0);
        expect(sources).toBeGreaterThanOrEqual(1);
        for (const lamp of spec.lamps!) {
            const lit = presentLights(zoneLampLights(lamp, 1), frame.duskMix);
            expect(lightLuma(lightMapAt(lamp.x, lamp.y, ambient, lit)), lamp.id).toBeGreaterThan(dark + 0.2);
        }
        for (const light of spec.lights ?? []) {
            const source: LightSource = {
                id: light.id, x: light.x, y: light.y, radius: light.radius,
                colour: Number.parseInt(light.color.slice(1), 16), level: 1, strength: light.strength,
            };
            expect(lightLuma(lightMapAt(light.x, light.y, ambient, presentLights([source], frame.duskMix))), light.id)
                .toBeGreaterThan(dark + 0.2);
        }
    });

    describe.each(BODIES)('a walker with the $label', body => {
        const prints = spec.lamps!.map(lamp => footprint(lamp, slug)).filter((rect): rect is MapRect => rect !== null);

        it('reaches all the ground it reached before, short of the footprints', () => {
            const before = reachGrid(fixture, spawn, body.box);
            const after = reachGrid(fixture, spawn, body.box, prints);
            let cut = 0;
            for (let cell = 0; cell < before.open.length; cell++) {
                if (before.open[cell] && after.walkable[cell] && !after.open[cell]) cut++;
            }
            expect(cut, 'open ground a lamp walled off').toBe(0);
        });

        it('still walks into the road home and stands where it stood on every station marker', () => {
            const before = mapReach(fixture, spawn, body.box);
            const after = mapReach(fixture, spawn, body.box, prints);
            for (const exit of exits) {
                const into = exit.x > spawn.x ? 'E' : exit.x + exit.w < spawn.x ? 'W' : exit.y > spawn.y ? 'S' : 'N';
                expect(after.walkInto(spawn, exit, into).arrived, exit.name).toBe(before.walkInto(spawn, exit, into).arrived);
                expect(after.walkInto(spawn, exit, into).arrived, exit.name).toBe(true);
            }
            for (const station of fixture.stations!) {
                expect(after.standable(station), station.name).toBe(before.standable(station));
            }
        });
    });
});

describe('Beau Plains: the distant lake', () => {
    const bytes = readFileSync(join(APP_ROOT, STAGING, 'beau-plains.png'));
    const image = decodePng(bytes, input => new Uint8Array(inflateSync(input)));
    const spec = parseZoneAmbienceSpec(JSON.parse(sidecarText('beau-plains')), 'beau-plains', image)!;
    /**
     * The lake's own inks: its blues, the pale band along its far shore and
     * the rainbow's reflected stripes. The rainbow's green stripe is the
     * bank's ink (#40c8a0), so it is not here; the lake is read as this
     * palette's component and everything it encloses, row by row.
     */
    const LAKE = new Set([0x28a8f8, 0x58c8f8, 0xa0d8f8, 0x4888d8, 0x9888f0, 0xc890b0, 0x98a078, 0xb0d0a0, 0x88d8f8]);
    const rgb = (x: number, y: number) => {
        const p = (y * image.width + x) * 4;
        return (image.data[p] << 16) | (image.data[p + 1] << 8) | image.data[p + 2];
    };
    // The lake's open water, below the rainbow's reflection.
    const seed = { x: 300, y: 85 };
    const lake = new Uint8Array(image.width * image.height);
    const queue = [seed.y * image.width + seed.x];
    lake[queue[0]] = 1;
    for (let head = 0; head < queue.length; head++) {
        const p = queue[head], x = p % image.width, y = (p - x) / image.width;
        for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
            const nx = x + dx, ny = y + dy, next = ny * image.width + nx;
            if (nx < 0 || ny < 0 || nx >= image.width || ny >= image.height || lake[next] || !LAKE.has(rgb(nx, ny))) continue;
            lake[next] = 1;
            queue.push(next);
        }
    }
    const spans = new Map<number, [number, number]>();
    for (let p = 0; p < lake.length; p++) if (lake[p]) {
        const x = p % image.width, y = (p - x) / image.width, span = spans.get(y);
        spans.set(y, span ? [Math.min(span[0], x), Math.max(span[1], x)] : [x, x]);
    }

    it('finds the painted lake where the art has it, walled in by its banks', () => {
        expect(LAKE.has(rgb(seed.x, seed.y))).toBe(true);
        expect(queue.length).toBeGreaterThan(3000);
        expect(Math.min(...spans.keys())).toBeGreaterThan(60);
        expect(Math.max(...spans.keys())).toBeLessThan(100);
    });

    it('animates one quiet still region inside the lake, never the bank, the hills or the meadow', () => {
        const [region] = rasterWaterRegions(spec);
        expect(spec.water).toHaveLength(1);
        expect(region.region).toMatchObject({ id: 'distant-lake', kind: 'still', shoreFoam: false, opacity: 0.14 });
        let masked = 0, outside = 0, onLake = 0;
        for (let p = 0; p < region.mask.data.length; p++) if (region.mask.data[p]) {
            masked++;
            const x = p % image.width, y = (p - x) / image.width, span = spans.get(y);
            if (!span || x < span[0] || x > span[1]) outside++;
            if (lake[p]) onLake++;
        }
        expect(outside, 'masked pixels beyond the lake row by row').toBe(0);
        // The mask is the lake bar its staircase rim, and the lake is most of the mask.
        expect(onLake / queue.length).toBeGreaterThan(0.9);
        expect(onLake / masked).toBeGreaterThan(0.9);
    });

    it('is the only water on these nine paintings', () => {
        for (const slug of Object.keys(AREAS)) {
            const other = JSON.parse(sidecarText(slug)) as ZoneAmbienceSpec;
            expect(other.water.length, slug).toBe(slug === 'beau-plains' ? 1 : 0);
        }
    });
});
