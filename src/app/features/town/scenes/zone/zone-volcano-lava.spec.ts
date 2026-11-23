import { readFileSync } from 'node:fs';
import { hashString } from '@singularity/pmd-contracts';
import type Phaser from 'phaser';
import { describe, expect, it } from 'vitest';
import MANIFEST from '../../../../../testing/fixtures/zone-manifest.json';
import { decodeRuns, loadPixelFixture, paintingFacts, standInPainting } from '../../../../../testing/zone-pixels/pixel-fixtures';
import { BALANCE } from '../../../../shared/config/balance.config';
import { ZONE_REGISTRY } from '../../../../shared/config/zones/zone-registry';
import { lightLuma, lightMapAt, type LightSource } from '../../../../shared/lib/lighting/light-map';
import { parseZoneAmbienceSpec, type ZoneAmbienceSpec, type ZoneLavaRegion } from '../../../../shared/lib/zone-ambience/zone-ambience-contract';
import { zoneMoodFor } from '../../../../shared/lib/zone-ambience/zone-mood';
import { readDistrictMap } from '../../../../core/scenes/district-kit/district-map';
import { safeGroundSurfaces, supportedGroundColliders } from '../../../../core/scenes/district-kit/district-ground-surfaces';
import { rasterLavaRegions } from '../../../../core/scenes/district-kit/ambience/lava/lava-regions';
import { LavaRenderer } from '../../../../core/scenes/district-kit/ambience/lava/lava-renderer';
import { ZoneAmbienceBudget } from '../../../../core/scenes/district-kit/ambience/water/water-renderer';
import { campCell, campGroundOf, campReach, type CampGround } from '../../../home/lib/camps/camp-layout';
import type { LavaRgb } from '../district/ambience/authoring/lava-proposal';
import {
    CRATER_CORE, CRATER_LAVA_PALETTE, SCORCHED_CAP_HEART, SCORCHED_CAP_RIM, VOLCANIC_PIT_LAVA_PALETTE,
} from '../district/ambience/authoring/volcano-lava-traces';
import { zoneLavaLights, zoneSidecarLights, type ZoneNightLight } from './zone-night-lights';

/*
 * The three Volcanoes friend areas' sidecars (parent #4613), held against the
 * native paintings they were traced on. Every pixel claim reads what the zone
 * pixel generator derived from the painting
 * (`src/testing/zone-pixels/zone-volcano-lava.derive.ts`): the lava
 * proposal's output over it, and each pixel's class against the zone's traced
 * palettes (below). Never a copy of the authored numbers.
 *
 * Thresholds, the same for all three:
 * - a sidecar's lava owns at least 97% of the painting's molten pixels;
 * - at most 3% of what it owns is anything else (rock, bark, the ground);
 * - at full night, every point a walker can stand on reads at least
 *   `LIT_LUMA` under the area's lava and lights, and every authored light is
 *   needed for that (take any one away and some ground goes dark);
 * - the map's walk is the map's: the sidecar draws, it never collides.
 */
const manifest: { zones: { slug: string; width: number; height: number; sha256: string }[] } = MANIFEST;
/**
 * Per zone: the lava proposal's issues and regions over the painting with the
 * shipped traces, and each pixel's class as runs (`MOLTEN` set where it is one
 * of `Zone.molten`, `ALLOWED` where it is one of `Zone.allowed`).
 */
const DERIVED = loadPixelFixture<Record<Zone['slug'], {
    width: number;
    height: number;
    /** `hashString` of the JSON of the palettes the classes were drawn with. */
    palettes: { molten: number; allowed: number };
    proposal: { issues: string[]; lava: ZoneLavaRegion[] | null };
    classes: number[];
}>>('zone-volcano-lava');
const MOLTEN = 1;
const ALLOWED = 2;
const MIN_COVERAGE = 0.97;
const MAX_STRAY = 0.03;
/** The light map's luma at a foot, the volcanic night's ambient alone being ~0.19. */
const LIT_LUMA = 0.3;

interface Zone {
    readonly slug: 'volcanic-pit' | 'crater' | 'scorched-plains';
    /** The painted lava, every pixel of it: what the masks must cover. */
    readonly molten: readonly LavaRgb[];
    /** What a mask may own: the molten colors and what is painted inside them. */
    readonly allowed: readonly LavaRgb[];
    readonly regions: number;
    readonly lights: readonly string[];
    /** Walk-up stations the arrival must reach (`spawn` is where it starts). */
    readonly stations: readonly string[];
    readonly exits: readonly string[];
    /** Grid points the walker reaches from the arrival (`campReach`): pinned, because the sidecar must not move it. */
    readonly reach: number;
}
const ZONES: readonly Zone[] = [
    { slug: 'volcanic-pit', molten: VOLCANIC_PIT_LAVA_PALETTE, allowed: VOLCANIC_PIT_LAVA_PALETTE, regions: 14, lights: [],
        stations: [], exits: ['square'], reach: 1411 },
    // The rings' red (208,40,0) is walkable ground, so it is neither.
    { slug: 'crater', molten: CRATER_CORE, allowed: CRATER_LAVA_PALETTE, regions: 15,
        lights: ['rings', 'west-pool-glow', 'east-pool-glow'], stations: ['house', 'sign'], exits: ['hub', 'square'], reach: 2986 },
    // A stump's rim is its own color; inside it, the plain's oranges are molten too.
    { slug: 'scorched-plains', molten: SCORCHED_CAP_RIM.slice(0, 1), allowed: [...SCORCHED_CAP_RIM, ...SCORCHED_CAP_HEART], regions: 8,
        lights: ['plain-heat', 'west-embers', 'east-ember'], stations: ['house', 'sign'], exits: ['hub'], reach: 2819 },
];

function load(slug: Zone['slug']) {
    const image = paintingFacts(slug);
    const input: unknown = JSON.parse(readFileSync(`public/zone-ambience/${slug}.json`, 'utf8'));
    const spec = parseZoneAmbienceSpec(input, slug, { width: image.width, height: image.height });
    return { image, input, spec: spec as ZoneAmbienceSpec };
}

/** What a visit walks on: the map's obstacles after its bridges, flooded from `spawn` (as friend-area-collision.spec.ts). */
function walk(slug: string): { ground: CampGround; reach: Set<string> } {
    const map = readDistrictMap(JSON.parse(readFileSync(`public/maps/zone-${slug}.json`, 'utf8')));
    const surfaces = safeGroundSurfaces(map.rawColliders, map.groundSurfaces, map.supportableWater);
    const colliders = supportedGroundColliders(map.rawColliders, surfaces, map.supportableWater);
    const ground = campGroundOf({ ...map, colliders }, map.anchors.get('spawn')!);
    return { ground, reach: campReach(ground) };
}
const points = (reach: ReadonlySet<string>) => [...reach].map(id => id.split(',').map(Number) as [number, number]);

/** The night's lights at full strength (`ZoneNight` lays these), as light-map sources. */
function nightSources(lights: readonly ZoneNightLight[]): LightSource[] {
    return lights.map(light => ({ id: light.id, x: light.x, y: light.y, radius: light.radius, colour: light.colour, strength: light.strength, level: 1 }));
}
function darkPoints(reach: ReadonlySet<string>, lights: readonly LightSource[]): number {
    const ambient = BALANCE.zoneNight.moods.volcanic.night;
    return points(reach).filter(([x, y]) => lightLuma(lightMapAt(x, y, ambient, lights)) < LIT_LUMA).length;
}

/** Just enough scene for `LavaRenderer` to bake and mount its atlas and halo. */
function rendererScene(): Phaser.Scene {
    const textures = new Map<string, object>();
    const sprite = () => {
        const item: Record<string, unknown> = { once: () => item, destroy: () => undefined };
        for (const name of ['setOrigin', 'setName', 'setDepth', 'setBlendMode', 'setTint', 'setAlpha', 'setVisible', 'setFrame',
            'setScale', 'setPosition', 'setCrop']) item[name] = () => item;
        return item;
    };
    return {
        events: { on: () => undefined, once: () => undefined, off: () => undefined },
        add: { sprite },
        textures: {
            exists: (key: string) => textures.has(key), get: (key: string) => textures.get(key),
            remove: (key: string) => textures.delete(key),
            createCanvas: (key: string) => {
                const texture = { getContext: () => ({ createImageData: (w: number, h: number) => ({ data: new Uint8ClampedArray(w * h * 4) }),
                    putImageData: () => undefined }), add: () => undefined, refresh: () => undefined, setFilter: () => undefined };
                textures.set(key, texture);
                return texture;
            },
        },
    } as unknown as Phaser.Scene;
}

describe.each(ZONES)('$slug volcano sidecar', zone => {
    const { image, input, spec } = load(zone.slug);
    const derived = DERIVED[zone.slug];
    const rasters = rasterLavaRegions(spec);
    const owner = new Int16Array(image.width * image.height).fill(-1);
    rasters.forEach((raster, index) => raster.mask.forEach((on, p) => { if (on) owner[p] = index; }));
    const classes = decodeRuns(derived.classes);

    it('is read against the manifest painting and parses strictly to exactly what it says', () => {
        const record = manifest.zones.find(row => row.slug === zone.slug)!;
        expect([image.width, image.height]).toEqual([record.width, record.height]);
        expect([derived.width, derived.height]).toEqual([record.width, record.height]);
        expect(spec).not.toBeNull();
        expect(spec).toStrictEqual(input);
        expect(parseZoneAmbienceSpec(input, zone.slug, { width: image.width + 1, height: image.height })).toBeNull();
        expect(spec.mood).toBe('volcanic');
        expect(zoneMoodFor(ZONE_REGISTRY.find(row => row.slug === zone.slug)!, spec)).toBe('volcanic');
        expect(spec.water).toEqual([]);
        expect(spec.lamps).toBeUndefined();
        expect(spec.biome).toBeUndefined();
        expect(spec.lava).toHaveLength(zone.regions);
        expect((spec.lights ?? []).map(light => light.id)).toEqual(zone.lights);
    });

    it('ships exactly what the lava proposal traces off the painting', () => {
        expect(derived.proposal.issues).toEqual([]);
        expect(derived.proposal.lava).toEqual(spec.lava);
    });

    it(`owns at least ${MIN_COVERAGE * 100}% of the painted lava, and at most ${MAX_STRAY * 100}% of anything else`, () => {
        const molten = (p: number) => (classes[p]! & MOLTEN) !== 0, allowed = (p: number) => (classes[p]! & ALLOWED) !== 0;
        expect(classes.length).toBe(owner.length);
        // Classed with this zone's palettes, not some other list.
        expect(derived.palettes).toEqual({ molten: hashString(JSON.stringify(zone.molten)), allowed: hashString(JSON.stringify(zone.allowed)) });
        let painted = 0, covered = 0, owned = 0, stray = 0;
        for (let p = 0; p < owner.length; p++) {
            if (molten(p)) { painted++; if (owner[p] >= 0) covered++; }
            if (owner[p] < 0) continue;
            owned++;
            if (!allowed(p)) stray++;
        }
        expect(covered / painted).toBeGreaterThanOrEqual(MIN_COVERAGE);
        expect(stray / owned).toBeLessThanOrEqual(MAX_STRAY);
        // No region is mostly rock: a small vent's edge is the most any carries (Crater's ring vents, 86% their own).
        for (const raster of rasters) {
            let own = 0;
            raster.mask.forEach((on, p) => { if (on && allowed(p)) own++; });
            expect(own / raster.px, raster.region.id).toBeGreaterThan(0.8);
        }
    });

    it('lays its lights and its lava lights inside the painting', () => {
        const inside = ({ x, y }: { x: number; y: number }) => x >= 0 && y >= 0 && x <= image.width && y <= image.height;
        for (const light of [...zoneSidecarLights(spec.lights ?? []), ...zoneLavaLights(spec.lava ?? [])]) {
            expect(inside(light), light.id).toBe(true);
            expect(light.radius, light.id).toBeLessThanOrEqual(Math.max(image.width, image.height));
        }
    });

    it('leaves no ground a walker reaches dark at night, and needs every light it authors for that', () => {
        const { reach } = walk(zone.slug);
        const lava = nightSources(zoneLavaLights(spec.lava ?? []));
        const lights = nightSources(zoneSidecarLights(spec.lights ?? []));
        expect(darkPoints(reach, [...lights, ...lava])).toBe(0);
        if (!lights.length) return;
        expect(darkPoints(reach, lava), 'lava alone leaves ground dark').toBeGreaterThan(0);
        for (const light of lights) {
            expect(darkPoints(reach, [...lights.filter(other => other !== light), ...lava]), `without ${light.id}`).toBeGreaterThan(0);
        }
    });

    it('keeps the walk the map gives: arrival to every station and exit, and no foot on lava', () => {
        const { ground, reach } = walk(zone.slug);
        expect(reach.size).toBe(zone.reach);
        const map = readDistrictMap(JSON.parse(readFileSync(`public/maps/zone-${zone.slug}.json`, 'utf8')));
        const stations = map.stations.filter(station => station.name !== 'spawn');
        expect(stations.map(station => station.name).sort()).toEqual(zone.stations);
        for (const station of stations) {
            const near = points(reach).some(([x, y]) => Math.hypot(x - station.x, y - station.y) <= BALANCE.walkUpPromptRadiusPx);
            expect(near, station.name).toBe(true);
        }
        expect([...map.exits.keys()].sort()).toEqual(zone.exits);
        for (const exit of ground.exits) {
            const touches = points(reach).some(([x, y]) => x + 8 > exit.x && x - 8 < exit.x + exit.w && y + 16 > exit.y && y < exit.y + exit.h);
            expect(touches, `${exit.x},${exit.y}`).toBe(true);
        }
        expect(points(reach).filter(([x, y]) => owner[y * image.width + x] >= 0)).toEqual([]);
        expect(reach.has(`${campCell(ground.spawn).x},${campCell(ground.spawn).y}`)).toBe(true);
    });

    it('mounts every region inside the visit budget, on Full and Light', async () => {
        for (const quality of ['full', 'light'] as const) {
            const renderer = new LavaRenderer(rendererScene(), spec, {
                isVisitValid: () => true, reducedMotion: () => false, quality: () => quality,
                lightingFrame: () => ({ tint: 0xffffff, duskMix: 0, nightStrength: 0, emissiveStrength: 0, shadow: { x: 0, y: 0 }, lightModulation: 1 }),
            }, { pixels: standInPainting(zone.slug), budget: new ZoneAmbienceBudget() });
            expect(await renderer.ready).toBe(true);
            const diagnostics = renderer.diagnostics();
            expect(diagnostics).toMatchObject({ state: 'ready', regionCount: zone.regions, textureCount: 2, issues: [] });
            // Room left for the biome's sheets beside it.
            expect(diagnostics.retainedBytes, quality).toBeLessThanOrEqual(BALANCE.zoneAmbience.limits.resourceBudgetBytes * 0.6);
            renderer.destroy();
        }
    });
});

describe('Volcanic Pit lava kinds', () => {
    const { spec } = load('volcanic-pit');

    it('pours six falls, each with its splash as the foot band, into a sea of pools', () => {
        const falls = spec.lava!.filter(region => region.kind === 'falling');
        expect(falls.map(region => region.id)).toEqual(['west-fall', 'west-cascade', 'north-west-fall', 'north-east-fall', 'east-cascade', 'east-fall']);
        for (const fall of falls) {
            if (fall.kind !== 'falling') continue;
            expect(Math.min(...fall.outline.map(p => p.y)), fall.id).toBe(0);
            const footTop = Math.min(...fall.footBand.map(p => p.y));
            expect(fall.height, fall.id).toBe(footTop);
            expect(Math.max(...fall.footBand.map(p => p.y)), fall.id).toBe(Math.max(...fall.outline.map(p => p.y)));
        }
        const seas = spec.lava!.filter(region => region.kind === 'pool');
        expect(seas.every(region => region.kind === 'pool' && region.pulse === 4 && region.glow === 0.6)).toBe(true);
        expect(spec.lava!.some(region => region.kind === 'flowing')).toBe(false);
    });
});
