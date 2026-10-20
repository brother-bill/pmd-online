import { describe, expect, it, vi } from 'vitest';
import SQUARE from '../../../../../public/maps/square.json';
import { readDistrictMap } from '../district/district-map';
import type { MapPoint, MapRect, TiledMapJson } from '../district/district-map';
import { HUB_AMBIENT_PROPS } from './hub-ambient-props';
import { SQUARE_LIGHTING } from './square-lighting';
import { SQUARE_POIS, SQUARE_TOWNSFOLK } from './square-pois';
import {
    HUB_DESCRIPTOR,
    ROAD_REARM_DISTANCE,
    SQUARE_RIVER,
    SQUARE_ROADS,
    SQUARE_STATIONS,
    VISITOR_POINT,
} from './square-stations';
import {
    SQUARE_HILL_POINT,
    SQUARE_LAYOUT,
    SQUARE_V2_CACHE_KEY,
    SQUARE_V2_LAYOUT,
    pickSquareLayout,
    scalePixelRect,
    scaleTownsfolk,
    squareMapJson,
} from './square-layout';
import {
    SQUARE_V2_PAINTING,
    SQUARE_V2_PAINTING_ABOVE,
    SQUARE_V2_SCALE,
} from '../../../shared/config/square-painting.config';

/**
 * The native-density square's geometry (doc 42 §13b, owner 2026-10-20).
 *
 * The repaint is the shipped square's layout at exactly 1.5×, and the layout
 * the game walks on it is DERIVED from the authored tables rather than typed
 * a second time. So this holds two things: the derivation is a pure ×1.5 of
 * every row (nothing dropped, nothing left at 1×), and it lands on §13b's own
 * landmark table, which is what the operator's painting is checked against.
 */

const json = SQUARE as unknown as TiledMapJson;
const V2 = SQUARE_V2_LAYOUT;

function station(key: string): MapPoint {
    const row = V2.stations.find(candidate => candidate.key === key);
    if (!row) throw new Error(`no station ${key}`);
    return { x: row.x, y: row.y };
}

function road(name: string) {
    const row = V2.roads.find(candidate => candidate.name === name);
    if (!row) throw new Error(`no road ${name}`);
    return row;
}

describe('the shipped square is the authored tables, untouched', () => {
    it('scale 1, and every field is the table itself', () => {
        expect(SQUARE_LAYOUT.scale).toBe(1);
        expect(SQUARE_LAYOUT.descriptor).toBe(HUB_DESCRIPTOR);
        expect(SQUARE_LAYOUT.stations).toBe(SQUARE_STATIONS);
        expect(SQUARE_LAYOUT.roads).toBe(SQUARE_ROADS);
        expect(SQUARE_LAYOUT.river).toBe(SQUARE_RIVER);
        expect(SQUARE_LAYOUT.pois).toBe(SQUARE_POIS);
        expect(SQUARE_LAYOUT.ambientProps).toBe(HUB_AMBIENT_PROPS);
        expect(SQUARE_LAYOUT.visitorPoint).toBe(VISITOR_POINT);
        expect(SQUARE_LAYOUT.hillPoint).toBe(SQUARE_HILL_POINT);
        expect(SQUARE_LAYOUT.roadRearmDistance).toBe(ROAD_REARM_DISTANCE);
    });

    it('its map JSON is the parsed square.json object, not a copy', () => {
        expect(squareMapJson(json, SQUARE_LAYOUT)).toBe(json);
        expect(scaleTownsfolk(SQUARE_TOWNSFOLK, 1)).toBe(SQUARE_TOWNSFOLK);
    });
});

describe('the repaint: doc 42 §13b landmark table', () => {
    it('is 1.5×', () => {
        expect(V2.scale).toBe(1.5);
        expect(SQUARE_V2_SCALE).toBe(1.5);
    });

    it.each([
        ['plot', { x: 0, y: 438, w: 18, h: 66 }, { x: 30, y: 459 }],
        ['north', { x: 708, y: 0, w: 102, h: 24 }, { x: 759, y: 144 }],
        ['south', { x: 756, y: 1032, w: 60, h: 24 }, { x: 786, y: 984 }],
    ])('the %s road: trigger and return spawn', (name, rect, spawn) => {
        expect(road(name).exit.rect).toEqual(rect);
        expect(road(name).returnSpawn).toEqual(spawn);
        // The descriptor carries the same rect and fallback the scene mounts.
        expect(V2.descriptor.exits[name].rect).toEqual(rect);
        expect(V2.descriptor.spawnFallbacks?.[name]).toEqual(spawn);
    });

    it.each([
        ['gate', { x: 1321.5, y: 477 }],
        ['shop', { x: 420, y: 355.5 }],
        ['tmshop', { x: 456, y: 355.5 }],
        ['party', { x: 582, y: 396 }],
        ['storage', { x: 486, y: 726 }],
        ['bank', { x: 979.5, y: 388.5 }],
        ['team', { x: 1159.5, y: 390 }],
        ['appraisal', { x: 979.5, y: 714 }],
    ])('the %s keeper', (key, point) => {
        expect(station(key)).toEqual(point);
    });

    it('the bridge crop: exact target (160.5,444,126,97.5), cut on whole pixels within 0.5', () => {
        const [bridge] = V2.river.above;
        expect(bridge).toEqual(scalePixelRect({ x: 107, y: 296, w: 84, h: 65 }, 1.5));
        const exact = { x: 160.5, y: 444, w: 126, h: 97.5 };
        for (const [got, want] of [
            [bridge.x, exact.x],
            [bridge.y, exact.y],
            [bridge.x + bridge.w, exact.x + exact.w],
            [bridge.y + bridge.h, exact.y + exact.h],
        ]) {
            expect(Number.isInteger(got)).toBe(true);
            expect(Math.abs(got - want)).toBeLessThanOrEqual(0.5);
        }
    });

    it('the map: 59×44 cells of 24 px, 1416×1056, every collider ×1.5 and none lost', () => {
        const shipped = readDistrictMap(json);
        const scaled = readDistrictMap(squareMapJson(json, V2));
        expect([shipped.widthPx, shipped.heightPx]).toEqual([944, 704]);
        expect([scaled.widthPx, scaled.heightPx]).toEqual([1416, 1056]);
        expect(scaled.tileWidth).toBe(24);
        expect(scaled.colliders).toHaveLength(shipped.colliders.length);
        expect(scaled.colliders.length).toBeGreaterThan(400);
        shipped.colliders.forEach((collider, index) => {
            const got = scaled.colliders[index];
            if (collider.kind === 'rect' && got.kind === 'rect') {
                expect(got).toEqual({
                    kind: 'rect',
                    x: collider.x * 1.5,
                    y: collider.y * 1.5,
                    w: collider.w * 1.5,
                    h: collider.h * 1.5,
                });
            } else {
                expect(got).toEqual(collider.kind === 'circle'
                    ? { kind: 'circle', cx: collider.cx * 1.5, cy: collider.cy * 1.5, r: collider.r * 1.5 }
                    : collider);
            }
        });
        // It draws the repaint, so the mount's "map draws X" check agrees.
        expect(scaled.belowImage).toBe(SQUARE_V2_PAINTING);
        // …and the shipped JSON is never written to.
        expect(readDistrictMap(json).belowImage).toBe(HUB_DESCRIPTOR.image);
    });

    it('the scaled map is built once per parsed JSON', () => {
        expect(squareMapJson(json, V2)).toBe(squareMapJson(json, V2));
    });
});

describe('the repaint: every authored row, ×1.5', () => {
    const times = (point: MapPoint) => ({ x: point.x * 1.5, y: point.y * 1.5 });
    const xy = (point: MapPoint) => ({ x: point.x, y: point.y });

    it('stations, landmarks, props, townsfolk and the fixed points', () => {
        expect(V2.stations.map(xy)).toEqual(SQUARE_STATIONS.map(times));
        expect(V2.stations.map(row => row.key)).toEqual(SQUARE_STATIONS.map(row => row.key));
        expect(V2.pois.map(xy)).toEqual(SQUARE_POIS.map(times));
        expect(V2.ambientProps.map(xy)).toEqual(HUB_AMBIENT_PROPS.map(times));
        expect(scaleTownsfolk(SQUARE_TOWNSFOLK, 1.5).map(xy)).toEqual(SQUARE_TOWNSFOLK.map(times));
        expect(V2.visitorPoint).toEqual(times(VISITOR_POINT));
        expect(V2.hillPoint).toEqual(times(SQUARE_HILL_POINT));
        expect(V2.descriptor.spawnDefault).toEqual(times(HUB_DESCRIPTOR.spawnDefault));
        expect(V2.roadRearmDistance).toBe(ROAD_REARM_DISTANCE * 1.5);
    });

    it('signposts and the gray sign offset move with their roads', () => {
        SQUARE_ROADS.forEach((authored, index) => {
            const scaled = V2.roads[index];
            if (authored.signpost) expect(xy(scaled.signpost!)).toEqual(times(authored.signpost));
            if (authored.forgottenSignOffsetX !== undefined) {
                expect(scaled.forgottenSignOffsetX).toBe(authored.forgottenSignOffsetX * 1.5);
            }
            // The gate on a sign is the same live function, never a copy.
            expect(scaled.signpost?.isLocked).toBe(authored.signpost?.isLocked);
        });
    });

    it('the evening: pools, shadow footprints and window seeds', () => {
        const lighting = V2.descriptor.lighting!;
        expect(lighting.pools!.map(pool => [pool.x, pool.y, pool.width, pool.height])).toEqual(
            SQUARE_LIGHTING.pools!.map(pool => [pool.x * 1.5, pool.y * 1.5, pool.width! * 1.5, pool.height! * 1.5]),
        );
        expect(lighting.buildingShadows!.map(shadow => shadow.points.map(xy))).toEqual(
            SQUARE_LIGHTING.buildingShadows!.map(shadow => shadow.points.map(times)),
        );
        // Window seeds name painting PIXELS: whole numbers, within half a
        // pixel of the exact ×1.5, the opening still containing its seed.
        expect(lighting.windows).toHaveLength(SQUARE_LIGHTING.windows!.length);
        lighting.windows!.forEach((seed, index) => {
            const authored = SQUARE_LIGHTING.windows![index];
            expect(Math.abs(seed.x - authored.x * 1.5)).toBeLessThanOrEqual(0.5);
            expect(Math.abs(seed.y - authored.y * 1.5)).toBeLessThanOrEqual(0.5);
            const { x, y, width, height } = seed.opening;
            expect([x, y, width, height].every(Number.isInteger)).toBe(true);
            expect(seed.x).toBeGreaterThanOrEqual(x);
            expect(seed.x).toBeLessThan(x + width);
            expect(seed.y).toBeGreaterThanOrEqual(y);
            expect(seed.y).toBeLessThan(y + height);
        });
    });

    it('new art under its own loader key; the same scene, zoom and music', () => {
        const d = V2.descriptor;
        expect(d.key).toBe(HUB_DESCRIPTOR.key);
        expect(d.cacheKey).toBe(SQUARE_V2_CACHE_KEY);
        expect(d.cacheKey).not.toBe(HUB_DESCRIPTOR.key);
        expect(d.image).toBe(SQUARE_V2_PAINTING);
        expect(d.imageAbove).toBe(SQUARE_V2_PAINTING_ABOVE);
        expect(d.mapJson).toBe(HUB_DESCRIPTOR.mapJson);
        // Drawn 1:1 like every painting: the Pokémon are smaller against it.
        expect(d.zoom).toBe(HUB_DESCRIPTOR.zoom);
        expect(d.bgm).toBe(HUB_DESCRIPTOR.bgm);
        expect(d.presence).toBe(HUB_DESCRIPTOR.presence);
        // The river is cut out of the repaint, not the shipped painting.
        expect(V2.river.textureKey).toBe(`${SQUARE_V2_CACHE_KEY}-below`);
        expect(V2.river.imageUrl).toBe(SQUARE_V2_PAINTING);
        expect(V2.river.mask.minRegionPx).toBe(SQUARE_RIVER.mask.minRegionPx * 2.25);
    });
});

describe('pickSquareLayout — the fallback', () => {
    it('not wanted: the shipped square, and nothing is fetched', async () => {
        const load = vi.fn(async () => true);
        const markAvailability = vi.fn();
        await expect(pickSquareLayout({ wanted: false, load, markAvailability })).resolves.toBe(SQUARE_LAYOUT);
        expect(load).not.toHaveBeenCalled();
        expect(markAvailability).not.toHaveBeenCalled();
    });

    it('wanted, and both layers arrived: the repaint', async () => {
        const load = vi.fn(async () => true);
        const markAvailability = vi.fn();
        await expect(pickSquareLayout({ wanted: true, load, markAvailability })).resolves.toBe(V2);
        expect(load).toHaveBeenCalledWith(V2);
        expect(markAvailability).toHaveBeenCalledWith(true);
    });

    it('wanted, but the pair 404ed: the shipped square, and the row learns it is unavailable', async () => {
        const markAvailability = vi.fn();
        const layout = await pickSquareLayout({ wanted: true, load: async () => false, markAvailability });
        expect(layout).toBe(SQUARE_LAYOUT);
        expect(markAvailability).toHaveBeenCalledWith(false);
    });
});

describe('scalePixelRect', () => {
    it('rounds each EDGE half upward, so the width follows the edges', () => {
        const rect: MapRect = scalePixelRect({ x: 1, y: 3, w: 1, h: 1 }, 1.5);
        // x edges 1.5→2 and 3→3; y edges 4.5→5 and 6→6
        expect(rect).toEqual({ x: 2, y: 5, w: 1, h: 1 });
    });
});
