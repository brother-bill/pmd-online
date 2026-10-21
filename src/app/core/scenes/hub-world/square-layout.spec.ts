import { describe, expect, it, vi } from 'vitest';
import { HUB_AMBIENT_PROPS } from './hub-ambient-props';
import { SQUARE_POIS, SQUARE_TOWNSFOLK } from './square-pois';
import {
    DARK_BOARD_FACE,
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
    SQUARE_V3_LAYOUT,
    SQUARE_WIRE_SIZE,
    gateTriggerHolds,
    pickSquareLayout,
    withArtUrls,
} from './square-layout';
import { IDENTITY_PRESENCE } from './square-presence';
import {
    SQUARE_V3_CACHE_KEY,
    V3_SIGN_FACE,
    V3_SIGN_FACES,
    V3_STATION_POINTS,
    V3_TOWNSFOLK_POINTS,
    v3PresenceAnchors,
} from './square-v3-layout';
import {
    SQUARE_V3_PAINTING,
    SQUARE_V3_PAINTING_ABOVE,
    SQUARE_V3_SIZE,
} from '../../../shared/config/square-painting.config';

/**
 * Which square a visit stands in (owner 2026-10-20; v3 2026-10-21).
 *
 * The shipped square is its authored tables, untouched. v3 is its own
 * square: the same keepers, roads, landmarks and neighbours, re-stood on its
 * own streets (`square-v3-layout.ts`), whose walkability
 * `square-v3-layout.spec.ts` holds. This file holds what the two share and
 * how presence crosses between them.
 */

const V3 = SQUARE_V3_LAYOUT;

describe('the shipped square is the authored tables, untouched', () => {
    it('every field is the table itself', () => {
        expect(SQUARE_LAYOUT.id).toBe('shipped');
        expect(SQUARE_LAYOUT.descriptor).toBe(HUB_DESCRIPTOR);
        expect(SQUARE_LAYOUT.stations).toBe(SQUARE_STATIONS);
        expect(SQUARE_LAYOUT.roads).toBe(SQUARE_ROADS);
        expect(SQUARE_LAYOUT.river).toBe(SQUARE_RIVER);
        expect(SQUARE_LAYOUT.pois).toBe(SQUARE_POIS);
        expect(SQUARE_LAYOUT.ambientProps).toBe(HUB_AMBIENT_PROPS);
        expect(SQUARE_LAYOUT.visitorPoint).toBe(VISITOR_POINT);
        expect(SQUARE_LAYOUT.hillPoint).toBe(SQUARE_HILL_POINT);
        expect(SQUARE_LAYOUT.roadRearmDistance).toBe(ROAD_REARM_DISTANCE);
        expect(SQUARE_LAYOUT.townsfolk(SQUARE_TOWNSFOLK)).toBe(SQUARE_TOWNSFOLK);
        expect(SQUARE_LAYOUT.presence).toBe(IDENTITY_PRESENCE);
    });

    it('keeps its gate a station, its board a prop, and no decor pass', () => {
        expect(SQUARE_LAYOUT.gateTrigger).toBeUndefined();
        expect(SQUARE_LAYOUT.stageGate).toBeUndefined();
        expect(SQUARE_LAYOUT.boardPainted).toBe(false);
        expect(SQUARE_LAYOUT.decor).toBe(false);
        // Its signposts keep the dark board's gold-and-white text.
        for (const road of SQUARE_ROADS) expect(road.signpost?.face).toBeUndefined();
    });
});

describe('square v3: the same town, re-stood', () => {
    it('new art under its own loader key; the same scene, zoom, music and presence channel', () => {
        const d = V3.descriptor;
        expect(V3.id).toBe('v3');
        expect(d.key).toBe(HUB_DESCRIPTOR.key);
        expect(d.cacheKey).toBe(SQUARE_V3_CACHE_KEY);
        expect(d.cacheKey).not.toBe(HUB_DESCRIPTOR.key);
        expect(d.image).toBe(SQUARE_V3_PAINTING);
        expect(d.imageAbove).toBe(SQUARE_V3_PAINTING_ABOVE);
        expect(d.mapJson).toBe('maps/square-v3.json');
        expect(d.zoom).toBe(HUB_DESCRIPTOR.zoom);
        expect(d.bgm).toBe(HUB_DESCRIPTOR.bgm);
        expect(d.presence).toBe(HUB_DESCRIPTOR.presence);
        expect(V3.river.textureKey).toBe(`${SQUARE_V3_CACHE_KEY}-below`);
        expect(V3.river.imageUrl).toBe(SQUARE_V3_PAINTING);
    });

    it('every keeper, cast and label comes along; only the post moves', () => {
        expect(V3.stations.map(row => row.key)).toEqual(SQUARE_STATIONS.map(row => row.key));
        for (const [index, station] of V3.stations.entries()) {
            const shipped = SQUARE_STATIONS[index];
            const { x: _x, y: _y, swappable: _s, ...same } = shipped;
            expect(station, station.key).toMatchObject(same);
            expect({ x: station.x, y: station.y }).toEqual(V3_STATION_POINTS[station.key]);
        }
    });

    it('every road keeps its destination, beat and line; north and south sign on the painted planks', () => {
        for (const [index, road] of V3.roads.entries()) {
            const shipped = SQUARE_ROADS[index];
            expect(road.name).toBe(shipped.name);
            expect(road.exit.to).toBe(shipped.exit.to);
            expect(road.exit.intent).toBe(shipped.exit.intent);
            expect(road.beat).toBe(shipped.beat);
            expect(road.closedLineKey).toBe(shipped.closedLineKey);
            if (shipped.signpost) {
                expect(road.signpost?.face, road.name).toBe(V3_SIGN_FACE);
                expect(road.signpost?.titleKey).toBe(shipped.signpost.titleKey);
                expect(road.signpost?.lockedKey).toBe(shipped.signpost.lockedKey);
            }
        }
        const north = V3.roads.find(road => road.name === 'north')!;
        expect(north.signpost?.bodyKey).toBe('story.district.north.sign.bodyV3');
        expect(V3.descriptor.exits['north']).toBe(north.exit);
        expect(V3.descriptor.spawnFallbacks?.['north']).toBe(north.returnSpawn);
    });

    it('the painted sign faces hold all three lines, centred (composer meta: 42 px planks)', () => {
        // The title's top and the locked line's baseline both inside the plank.
        for (const road of V3.roads) {
            const sign = road.signpost;
            if (!sign) continue;
            const face = V3_SIGN_FACES[road.name as 'north' | 'south'];
            expect(sign.y - V3_SIGN_FACE.titlePx, road.name).toBeGreaterThanOrEqual(face.y);
            expect(sign.y + 2 * V3_SIGN_FACE.lineStepPx, road.name).toBeLessThanOrEqual(face.y + face.h);
            expect(sign.x, road.name).toBe(face.x + face.w / 2);
        }
        expect(DARK_BOARD_FACE.lineStepPx).toBe(12);
    });

    it('every landmark and every neighbour has a spot; nothing else about them changes', () => {
        expect(V3.pois.map(poi => poi.id)).toEqual(SQUARE_POIS.map(poi => poi.id));
        for (const [index, poi] of V3.pois.entries()) {
            expect(poi.lines).toBe(SQUARE_POIS[index].lines);
            expect(poi.nameKey).toBe(SQUARE_POIS[index].nameKey);
        }
        const rows = V3.townsfolk(SQUARE_TOWNSFOLK);
        for (const [index, row] of rows.entries()) {
            const shipped = SQUARE_TOWNSFOLK[index];
            expect(V3_TOWNSFOLK_POINTS[row.id], row.id).toBeDefined();
            expect(row.response).toBe(shipped.response);
            expect(row.species).toBe(shipped.species);
        }
        // A row it does not know (a spec's own) stays where it was.
        const stranger = { ...SQUARE_TOWNSFOLK[0], id: 'stranger', x: 1, y: 2 };
        expect(V3.townsfolk([stranger])[0]).toBe(stranger);
    });

    it('has a touch gate, a stage for the act-1 arrival, a painted board and the decor pass', () => {
        expect(V3.gateTrigger).toBeDefined();
        expect(V3.stageGate).toBeDefined();
        expect(V3.boardPainted).toBe(true);
        expect(V3.decor).toBe(true);
    });
});

describe('gateTriggerHolds: a body against the strip, the way an exit overlaps', () => {
    const rect = { x: 944, y: 320, w: 16, h: 48 };
    const body = (left: number, top: number) => ({ left, top, right: left + 16, bottom: top + 16 });

    it('holds when the body overlaps or touches, not when it is a pixel short', () => {
        expect(gateTriggerHolds(rect, body(930, 330))).toBe(true);
        expect(gateTriggerHolds(rect, body(928, 330))).toBe(true);
        expect(gateTriggerHolds(rect, body(927, 330))).toBe(false);
        expect(gateTriggerHolds(rect, body(940, 300))).toBe(false);
        expect(gateTriggerHolds(rect, body(940, 368))).toBe(true);
        expect(gateTriggerHolds(rect, body(940, 369))).toBe(false);
    });
});

describe('presence across the two squares', () => {
    const anchors = v3PresenceAnchors({
        stations: SQUARE_STATIONS,
        visitor: VISITOR_POINT,
        roads: SQUARE_ROADS,
        wireSize: SQUARE_WIRE_SIZE,
    });

    it('the shipped square sends and draws the wire as it is', () => {
        const point = { x: 506, y: 268 };
        expect(SQUARE_LAYOUT.presence.toWire(point)).toEqual(point);
        expect(SQUARE_LAYOUT.presence.fromWire(point)).toEqual(point);
    });

    it('anchors every station, the visitor, each road mouth and landing, and the corners', () => {
        const names = anchors.map(anchor => anchor.name);
        for (const station of SQUARE_STATIONS) expect(names).toContain(station.key);
        for (const road of SQUARE_ROADS) expect(names).toEqual(expect.arrayContaining([`${road.name}-mouth`, `${road.name}-landing`]));
        expect(names).toEqual(expect.arrayContaining(['visitor', 'nw', 'ne', 'sw', 'se']));
        expect(names).not.toContain('spawn');
    });

    it('is exact at every anchor, both ways: a v3 player at a counter is at that counter on 5327.png', () => {
        for (const anchor of anchors) {
            const wire = V3.presence.toWire(anchor.here);
            expect(wire.x, anchor.name).toBeCloseTo(anchor.wire.x, 6);
            expect(wire.y, anchor.name).toBeCloseTo(anchor.wire.y, 6);
            const here = V3.presence.fromWire(anchor.wire);
            expect(here.x, anchor.name).toBeCloseTo(anchor.here.x, 6);
            expect(here.y, anchor.name).toBeCloseTo(anchor.here.y, 6);
        }
    });

    it('near a counter it is a translation: pacing in front of it paces in front of the other', () => {
        // 16 px in front of each keeper, on both squares: within 5 px of the
        // anchor's own move, so a ghost stands where its player does. (The
        // worst is the notice board, 4.6 px: it crossed the map, from the
        // crossroads on 5327.png to the east road on v3.)
        // Not the plot's sign: on v3 it stands 12 px from the west road's
        // landing (the strip west of the river is 40 px wide), on 5327.png
        // 40 px, so a step off it is pulled by the landing's own move. It is
        // exact AT the sign, which is what the toggle promises.
        for (const station of SQUARE_STATIONS.filter(row => row.key !== 'plot')) {
            const here = V3_STATION_POINTS[station.key];
            const wire = V3.presence.toWire({ x: here.x, y: here.y + 16 });
            expect(Math.hypot(wire.x - station.x, wire.y - (station.y + 16)), station.key).toBeLessThanOrEqual(5);
        }
    });

    it('is continuous: a step on one square is never a jump on the other', () => {
        let worst = 0;
        for (let y = 0; y <= SQUARE_V3_SIZE.height; y += 8) {
            for (let x = 0; x < SQUARE_V3_SIZE.width; x += 8) {
                const a = V3.presence.toWire({ x, y });
                const b = V3.presence.toWire({ x: x + 2, y });
                worst = Math.max(worst, Math.hypot(a.x - b.x, a.y - b.y));
            }
        }
        // A 2 px step anywhere on v3 moves the wire point under two tiles
        // (measured 22.6 px: between Chansey's register and the notice board,
        // 80 px apart on v3 and 250 px apart on 5327.png, the field has to
        // stretch). A ghost there walks fast, never teleports.
        expect(worst).toBeLessThan(32);
    });

    it('never leaves the other square', () => {
        for (let y = 0; y <= 704; y += 32) {
            for (let x = 0; x <= 960; x += 32) {
                const wire = V3.presence.toWire({ x, y });
                expect(wire.x).toBeGreaterThanOrEqual(0);
                expect(wire.x).toBeLessThanOrEqual(SQUARE_WIRE_SIZE.width);
                const here = V3.presence.fromWire({ x: Math.min(x, 944), y });
                expect(here.y).toBeLessThanOrEqual(SQUARE_V3_SIZE.height);
            }
        }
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

    it('wanted, and both layers arrived: v3', async () => {
        const load = vi.fn(async () => true);
        const markAvailability = vi.fn();
        await expect(pickSquareLayout({ wanted: true, load, markAvailability })).resolves.toBe(V3);
        expect(load).toHaveBeenCalledWith(V3);
        expect(markAvailability).toHaveBeenCalledWith(true);
    });

    it('wanted, but the pair 404ed: the shipped square, and the row learns it is unavailable', async () => {
        const markAvailability = vi.fn();
        const layout = await pickSquareLayout({ wanted: true, load: async () => false, markAvailability });
        expect(layout).toBe(SQUARE_LAYOUT);
        expect(markAvailability).toHaveBeenCalledWith(false);
    });

    it('from a local base: the paintings and the river load from it, everything else is v3', async () => {
        const art = (path: string) => `http://localhost:8790/${path}`;
        const load = vi.fn(async () => true);
        const layout = await pickSquareLayout({ wanted: true, art, load, markAvailability: vi.fn() });
        expect(layout.descriptor.image).toBe(`http://localhost:8790/${SQUARE_V3_PAINTING}`);
        expect(layout.descriptor.imageAbove).toBe(`http://localhost:8790/${SQUARE_V3_PAINTING_ABOVE}`);
        expect(layout.river.imageUrl).toBe(`http://localhost:8790/${SQUARE_V3_PAINTING}`);
        expect(layout.descriptor.mapJson).toBe(V3.descriptor.mapJson);
        expect(layout.descriptor.cacheKey).toBe(SQUARE_V3_CACHE_KEY);
        expect(layout.stations).toBe(V3.stations);
        expect(load).toHaveBeenCalledWith(layout);
        expect(withArtUrls(V3, art)).toEqual(layout);
    });
});
