import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import OBJECTS from '../../../../../testing/fixtures/objects-manifest.json';
import FRAMES from '../../../../../testing/fixtures/sprite-frame-sizes.json';
import { mapReach, reachGrid, STATION_RADIUS, type ObstacleFixture } from '../../../../../testing/station-reach';
import { rosterBodies, type SpriteFrameSizes } from '../../../../../testing/sprite-frames';
import { mountedWaterDiagnostics } from '../../../../../testing/zone-water-mount';
import { decodeRuns, loadPixelFixture, paintingFacts, standInPainting } from '../../../../../testing/zone-pixels/pixel-fixtures';
import { BALANCE } from '../../../../shared/config/balance.config';
import { ZONE_REGISTRY } from '../../../../shared/config/zones/zone-registry';
import type { RgbaImage } from '../../../../shared/lib/wardrobe/wardrobe-art';
import { parseZoneAmbienceSpec, type ZoneAmbienceLamp, type ZoneAmbiencePolygon, type ZoneAmbienceSpec, type ZoneMood } from '../../../../shared/lib/zone-ambience/zone-ambience-contract';
import { zoneMoodFor } from '../../../../shared/lib/zone-ambience/zone-mood';
import { readDistrictMap } from '../../../../core/scenes/district-kit/district-map';
import type { ColliderSpec, MapPoint, MapRect } from '../../../../core/scenes/district-kit/district-map';
import { pointInWaterPolygon, rasterWaterRegions } from '../../../../core/scenes/district-kit/ambience/water/water-regions';

// The beach and isle Friend Areas' sidecars (parent #4613): surf and sea as
// water, lamps for the night and a mood, each held against the unchanged
// native art it was traced on. Every pixel claim reads what the zone pixel
// generator derived from that painting by its own palette
// (`src/testing/zone-pixels/zone-coast-real-zones.derive.ts`: the painted
// water and lava, and the specks painted on them), never a copy of the
// authored numbers. Sizes and alpha come from the paintings fixture.
const manifest = JSON.parse(readFileSync('src/testing/fixtures/zone-manifest.json', 'utf8')) as {
    zones: { slug: string; image: string; width: number; height: number; source: string }[];
};
const PAINTED = loadPixelFixture<Record<string, { width: number; height: number; water: number[]; lava?: number[] }>>('zone-coast-real-zones');

interface Coast {
    slug: string;
    tag: 'beach' | 'island';
    mood: ZoneMood;
    /** The share of painted water the regions own (the rest is the traced margin off every shore). */
    coverage: number;
    /** The regions that foam: the ones whose water meets painted ground all along their shore. */
    foam: readonly string[];
    /** Where the art paints lava: the share of it the lava regions own. */
    lava?: { coverage: number };
}

// Each painting's palette (what is water, what is a speck on it, what is
// lava) is the generator's; the comments say what it reads.
const COAST: readonly Coast[] = [
    {
        // Sand, dark rock and palms; the sea runs from deep turquoise to the pale mint surf.
        slug: 'shallow-beach', tag: 'beach', mood: 'coastal',
        coverage: 0.85, foam: ['surf-1', 'surf-2', 'inlet-1', 'inlet-2', 'inlet-3'],
    },
    {
        // Deep blue sea between pale ice floes; a few white glints on the water.
        slug: 'ice-floe-beach', tag: 'beach', mood: 'alpine',
        coverage: 0.85, foam: ['sea-1', 'sea-2', 'sea-3', 'sea-4', 'sea-5'],
    },
    {
        // The sky and the sea below the bridge share one blue: the cove is read by place, under the bridge.
        slug: 'legendary-island', tag: 'island', mood: 'coastal',
        coverage: 0.74, foam: ['cove-1', 'cove-2'],
        lava: { coverage: 0.75 },
    },
    {
        // Deep sea, a ring of shallows round the island and sand; white glints on the sea.
        slug: 'southern-island', tag: 'island', mood: 'coastal',
        coverage: 0.9, foam: ['surf-1', 'surf-2'],
    },
    {
        // A floating island over a transparent void: no painted water at all.
        slug: 'final-island', tag: 'island', mood: 'coastal',
        coverage: 0, foam: [],
    },
    {
        // Open sea, the whirlpool's froth ring and its dark depths round the basalt island.
        slug: 'enclosed-island', tag: 'island', mood: 'coastal',
        coverage: 0.95, foam: ['whirlpool-1', 'whirlpool-2', 'whirlpool-3'],
    },
];

interface Art {
    /** The painting's size and real alpha (`standInPainting`); its colors are not here. */
    image: RgbaImage;
    spec: ZoneAmbienceSpec;
    input: unknown;
    /** Water region index owning each pixel (-1: none), by the renderer's own raster. */
    owner: Int16Array;
    /** Each pixel: 2 painted water, 1 a speck on it, 0 dry ground. */
    water: Uint8Array;
    lava: Uint8Array;
    lavaOwned: Uint8Array;
}

const opaque = (image: RgbaImage, p: number) => image.data[p * 4 + 3] > 0;

/** A derived mask, held to the painting's size: 2 painted, 1 a speck painted on it, 0 dry ground. */
function paintedMask(slug: string, runs: readonly number[] | undefined, width: number, height: number): Uint8Array {
    if (!runs) return new Uint8Array(width * height);
    const mask = decodeRuns(runs);
    expect(mask, `${slug} derived mask covers the painting`).toHaveLength(width * height);
    return mask;
}

function insideRegion(x: number, y: number, region: { outline: ZoneAmbiencePolygon; holes?: readonly ZoneAmbiencePolygon[] }): boolean {
    return pointInWaterPolygon(x + 0.5, y + 0.5, region.outline) && !region.holes?.some(hole => pointInWaterPolygon(x + 0.5, y + 0.5, hole));
}

function readArt(coast: Coast): Art {
    const { slug } = coast;
    const record = manifest.zones.find(row => row.slug === slug)!;
    const facts = paintingFacts(slug);
    const stand = standInPainting(slug);
    const image: RgbaImage = { width: stand.width, height: stand.height, data: new Uint8Array(stand.data.buffer) };
    expect([image.width, image.height]).toEqual([record.width, record.height]);
    expect([facts.width, facts.height]).toEqual([record.width, record.height]);
    const painted = PAINTED[slug]!;
    expect([painted.width, painted.height], `${slug} masks were derived at the native size`).toEqual([image.width, image.height]);
    const input: unknown = JSON.parse(readFileSync(`public/zone-ambience/${slug}.json`, 'utf8'));
    const spec = parseZoneAmbienceSpec(input, slug, { width: image.width, height: image.height });
    expect(spec, `${slug} sidecar parses strictly against its native painting`).not.toBeNull();
    const owner = new Int16Array(image.width * image.height).fill(-1);
    rasterWaterRegions(spec!).forEach((raster, index) => raster.mask.data.forEach((on, p) => { if (on) owner[p] = index; }));
    const lavaOwned = new Uint8Array(owner.length);
    for (const region of spec!.lava ?? []) {
        for (let y = 0; y < image.height; y++) for (let x = 0; x < image.width; x++) if (insideRegion(x, y, region)) lavaOwned[y * image.width + x] = 1;
    }
    return {
        image, spec: spec!, input, owner, lavaOwned,
        water: paintedMask(slug, painted.water, image.width, image.height),
        lava: paintedMask(slug, coast.lava ? painted.lava : undefined, image.width, image.height),
    };
}

/** Does any pixel within `radius` (Chebyshev) of (x, y) satisfy `test`? */
function near(art: Art, x: number, y: number, radius: number, test: (p: number) => boolean): boolean {
    const { width, height } = art.image;
    for (let dy = -radius; dy <= radius; dy++) for (let dx = -radius; dx <= radius; dx++) {
        const nx = x + dx, ny = y + dy;
        if (nx >= 0 && ny >= 0 && nx < width && ny < height && test(ny * width + nx)) return true;
    }
    return false;
}

// ZoneLamps' rules, restated here on purpose: importing `zone-lamps` (or
// `district-props`) at run time from another spec moves the light-map chunk,
// and `zone-night.spec.ts`'s earcut spy is bound by whichever spec loads it
// first (friend-area-zone-lamps handoff). `zone-lamps.spec.ts` pins the real
// `objectSheetFor`, `colliderCovers`, `zoneLampFootprint` and `zoneLampLights`.
/** `objectSheetFor`: the name as written, then its `.Flip`, then its `.None`. */
const frameOf = (sheet: string) => [sheet, `${sheet}.Flip`, `${sheet}.None`]
    .map(key => OBJECTS.sheets.find(row => row.key === key))
    .find(row => row !== undefined) ?? null;
/** `colliderCovers`: a foot inside (or on the edge of) a map collider adds no footprint. */
const colliderCovers = (point: MapPoint, colliders: readonly ColliderSpec[]) => colliders.some(c => c.kind === 'rect'
    ? point.x >= c.x && point.x <= c.x + c.w && point.y >= c.y && point.y <= c.y + c.h
    : Math.hypot(point.x - c.cx, point.y - c.cy) <= c.r);
/** `zoneLampFootprint`: a share of the frame's width, clamped, by the footprint height, centered on the foot. */
function zoneLampFootprint(lamp: MapPoint, frameWidth: number): MapRect {
    const { widthShare, minWidth, maxWidth, height } = BALANCE.zoneNight.lamps.footprint;
    const w = Math.min(maxWidth, Math.max(minWidth, Math.round(frameWidth * widthShare)));
    return { x: lamp.x - w / 2, y: lamp.y - height / 2, w, h: height };
}
/** `zoneLampLights`' two points: the head at the flame and the pool round the foot. */
const lampLightPoints = (lamp: ZoneAmbienceLamp): MapPoint[] => [{ x: lamp.x + lamp.lightOffset.x, y: lamp.y + lamp.lightOffset.y }, { x: lamp.x, y: lamp.y }];

describe.each(COAST)('$slug sidecar', coast => {
    const art = readArt(coast);
    const { spec, image } = art;
    const row = ZONE_REGISTRY.find(entry => entry.slug === coast.slug)!;
    const lamps: readonly ZoneAmbienceLamp[] = spec.lamps ?? [];

    it('is the registry painting at its native size, and parses to exactly what the file says', () => {
        const record = manifest.zones.find(entry => entry.slug === coast.slug)!;
        expect(row).toMatchObject({ image: record.image, sourceId: record.source, tags: [coast.tag], kind: 'friend-area' });
        expect(spec.painting).toEqual({ width: image.width, height: image.height });
        expect(spec).toStrictEqual(art.input);
        expect(spec.biome).toBeUndefined();
    });

    it(`grades its night as ${coast.mood}`, () => {
        expect(spec.mood).toBe(coast.mood);
        expect(zoneMoodFor(row, spec)).toBe(coast.mood);
    });

    it('owns painted water only, and most of it', () => {
        let owned = 0, ownedSpeck = 0, ownedDry = 0, painted = 0, paintedOwned = 0;
        for (let p = 0; p < art.owner.length; p++) {
            if (art.water[p] === 2) { painted++; if (art.owner[p] >= 0) paintedOwned++; }
            if (art.owner[p] < 0) continue;
            owned++;
            if (art.water[p] === 1) ownedSpeck++;
            if (art.water[p] === 0) ownedDry++;
        }
        if (!coast.coverage) {
            // Nothing painted, nothing traced: the void round the island is transparent, not sea.
            expect(painted).toBe(0);
            expect(spec.water).toEqual([]);
            return;
        }
        expect(ownedDry, 'water over painted ground').toBe(0);
        expect(ownedSpeck / owned).toBeLessThan(0.01);
        expect(paintedOwned / painted).toBeGreaterThan(coast.coverage);
    });

    it('foams only where its water meets painted ground', () => {
        const rasters = rasterWaterRegions(spec);
        const foaming = rasters.filter(raster => raster.region.shoreFoam).map(raster => raster.region.id);
        expect(foaming).toEqual(coast.foam);
        const { widthPx } = BALANCE.zoneAmbience.water.shoreline;
        for (const raster of rasters.filter(entry => entry.region.shoreFoam)) {
            let shore = 0;
            raster.shore.forEach((on, p) => {
                if (!on) return;
                shore++;
                const x = p % image.width, y = Math.floor(p / image.width);
                // A shore pixel sits on the traced margin: within the foam's width plus that margin of ground.
                expect(near(art, x, y, widthPx + 6, q => art.water[q] === 0), `${raster.region.id} foam at ${x},${y} is out at sea`).toBe(true);
            });
            expect(shore, `${raster.region.id} has a shore`).toBeGreaterThan(0);
        }
    });

    it('mounts every water region inside the shared visit budget', async () => {
        const { ready, diagnostics } = await mountedWaterDiagnostics(spec, image);
        const regions = spec.water.length;
        expect(regions).toBeLessThanOrEqual(BALANCE.zoneAmbience.limits.maxTextures);
        if (!regions) return;
        expect(ready).toBe(true);
        expect(diagnostics).toMatchObject({ state: 'ready', regionCount: regions, textureCount: regions, issues: [] });
        expect(diagnostics.retainedBytes).toBeLessThanOrEqual(BALANCE.zoneAmbience.limits.resourceBudgetBytes);
    });

    it('owns painted lava only, where the art has any', () => {
        if (!coast.lava) {
            expect(spec.lava).toBeUndefined();
            return;
        }
        let owned = 0, ownedDry = 0, painted = 0, paintedOwned = 0;
        for (let p = 0; p < art.lava.length; p++) {
            if (art.lava[p] === 2) { painted++; if (art.lavaOwned[p]) paintedOwned++; }
            if (!art.lavaOwned[p]) continue;
            owned++;
            if (art.lava[p] === 0) ownedDry++;
            expect(art.owner[p], 'lava and water never share a pixel').toBe(-1);
        }
        expect(owned).toBeGreaterThan(0);
        expect(ownedDry, 'lava over cold rock').toBe(0);
        expect(paintedOwned / painted).toBeGreaterThan(coast.lava.coverage);
    });

    it('lights the night with placed lamps on single-frame sheets the objects manifest carries', () => {
        expect(lamps.length).toBeGreaterThan(0);
        expect(lamps.length).toBeLessThanOrEqual(BALANCE.zoneAmbience.limits.maxLamps);
        for (const lamp of lamps) {
            const frame = frameOf(lamp.sheet);
            expect(frame, `${lamp.id}: ${lamp.sheet}`).not.toBeNull();
            expect([frame!.rows, frame!.frames_per_row], `${lamp.id} is one frame`).toEqual([1, 1]);
            for (const light of lampLightPoints(lamp)) {
                expect(light.x).toBeGreaterThanOrEqual(0);
                expect(light.y).toBeGreaterThanOrEqual(0);
                expect(light.x).toBeLessThanOrEqual(image.width);
                expect(light.y).toBeLessThanOrEqual(image.height);
            }
        }
    });

    it('stands every lamp on dry painted ground, its footprint off every water and lava mask', () => {
        for (const lamp of lamps) {
            const foot = Math.floor(lamp.y) * image.width + Math.floor(lamp.x);
            expect(opaque(image, foot), `${lamp.id} stands on the art`).toBe(true);
            expect(art.water[foot], `${lamp.id} foot on painted water`).toBe(0);
            expect(art.lava[foot], `${lamp.id} foot on painted lava`).toBe(0);
            const box = zoneLampFootprint(lamp, frameOf(lamp.sheet)!.frame_width);
            for (let y = Math.floor(box.y); y < box.y + box.h; y++) for (let x = Math.floor(box.x); x < box.x + box.w; x++) {
                const p = y * image.width + x;
                expect(art.owner[p] < 0 && !art.lavaOwned[p], `${lamp.id} footprint at ${x},${y}`).toBe(true);
                expect(art.water[p], `${lamp.id} footprint on painted water at ${x},${y}`).not.toBe(2);
            }
        }
    });

    describe('with its map', () => {
        const fixture = JSON.parse(readFileSync(`src/testing/fixtures/zone-${coast.slug}-obstacles.json`, 'utf8')) as ObstacleFixture;
        const map = readDistrictMap(JSON.parse(readFileSync(`public/maps/zone-${coast.slug}.json`, 'utf8')));
        const spawn = fixture.stations!.find(station => station.name === 'spawn')!;
        const square = fixture.exits!.find(exit => exit.name === 'square')!;
        const facing = square.x >= spawn.x ? 'E' : 'W';
        // A lamp on open ground stands up a footprint (ZoneLamps); one already on a collider adds none.
        const footprints: MapRect[] = lamps
            .filter(lamp => !colliderCovers(lamp, fixture.colliders))
            .map(lamp => zoneLampFootprint(lamp, frameOf(lamp.sheet)!.frame_width));
        const targets: MapPoint[] = fixture.stations!.filter(station => station.name !== 'spawn');

        it('is the map whose collision the fixture froze, at the painting size', () => {
            expect([map.widthPx, map.heightPx]).toEqual([image.width, image.height]);
            expect(fixture.colliders).toEqual(map.rawColliders);
            expect(map.belowImage).toBe(row.image);
        });

        describe.each(rosterBodies(FRAMES as SpriteFrameSizes))('$label walker', body => {
            const open = mapReach(fixture, spawn, body.box);
            const lit = mapReach(fixture, spawn, body.box, footprints);

            it('keeps every station and the square exit in reach with the lamps standing, and walks up to each lamp', () => {
                for (const target of targets) {
                    if (open.approach(target).closest > STATION_RADIUS) continue;
                    expect(lit.approach(target).closest, JSON.stringify(target)).toBeLessThanOrEqual(STATION_RADIUS);
                }
                expect(lit.walkInto(spawn, square, facing).arrived).toBe(true);
                for (const lamp of lamps) {
                    expect(lit.approach(lamp).closest, `${lamp.id} is out of walking reach`).toBeLessThanOrEqual(STATION_RADIUS);
                }
            });

            it('never stands on painted water or lava', () => {
                const grid = reachGrid(fixture, spawn, body.box, footprints);
                const { halfWidth, halfHeight } = body.box;
                const wetUnderfoot: string[] = [];
                for (let cell = 0; cell < grid.open.length; cell++) {
                    if (!grid.open[cell]) continue;
                    const cx = (cell % grid.cols) * grid.step + grid.step / 2, cy = Math.floor(cell / grid.cols) * grid.step + grid.step / 2;
                    for (let y = Math.floor(cy - halfHeight); y < cy + halfHeight; y++) for (let x = Math.floor(cx - halfWidth); x < cx + halfWidth; x++) {
                        const p = y * image.width + x;
                        if (art.owner[p] >= 0 || art.lavaOwned[p]) wetUnderfoot.push(`body at ${cx},${cy} over ${x},${y}`);
                    }
                }
                expect(wetUnderfoot.slice(0, 5)).toEqual([]);
            });
        });
    });
});
