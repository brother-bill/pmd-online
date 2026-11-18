import { describe, expect, it } from 'vitest';
import NORTH_MAP from '../../../../../../public/maps/north.json';
import NORTH_OBSTACLES from '../../../../../testing/fixtures/north-obstacles.json';
import OBJECTS_MANIFEST from '../../../../../testing/fixtures/objects-manifest.json';
import { mapReach } from '../../../../../testing/station-reach';
import type { ObstacleFixture } from '../../../../../testing/station-reach';
import { readDistrictMap } from '../../../../core/scenes/district-kit/district-map';
import type { MapPoint, MapRect, TiledMapJson } from '../../../../core/scenes/district-kit/district-map';
import { poiPropPoint, poiSolidRect, poiSolidRects, resolvePoiAnchor } from './district-poi';
import type { DistrictPoi } from './district-poi';
import { objectSheetFor } from './district-props';
import { GUILD_GROUNDS_POIS } from './guild-grounds-pois';
import { NORTH_DESCRIPTOR } from './guild-grounds-stations';

/**
 * The Guild Grounds' two dead-end roads are closed, and the piles that close
 * them sit properly (owner polish pass, 2026-11-18).
 *
 * PMDO drew three roads off `north.json`: the carved south opening the
 * square's road arrives through, and a west and a north road that lead to
 * maps doc 32 §6 parks. A player could walk into either and stop at the map
 * edge. `guild-grounds-pois.ts` stacks logs across both mouths, the way the
 * Landing's side roads are stacked shut; this holds two things about them:
 *
 * 1. **They close the road.** Flooded from where the player arrives, each
 *    road's end (PMDO's own `entrance_*` marker) can be walked to on the bare
 *    map, and with the piles' footprints added nothing between them and the
 *    map edge can be stood on: no squeezing round a pile past a tree.
 * 2. **They are placed, not dropped.** Every frame of art is on the map's
 *    8px grid, wholly inside the 912×696 painting (no sprite cut off at the
 *    edge), clear of every painted collider (no logs drawn over a tree or a
 *    hedge), clear of every door and station point, and clear of the map's
 *    own decorations and of each other. Each footprint is on the grid and
 *    inside its own art, so nothing invisible blocks the road.
 *
 * The first rule of 2 (in the map, over no door) is asked of every prop the
 * Guild Grounds' spots draw, the blanket included.
 */

const FIXTURE = NORTH_OBSTACLES as ObstacleFixture;
const MAP = readDistrictMap(NORTH_MAP as unknown as TiledMapJson);
const GRID = 8;

/**
 * The two rows this spec is about, the marker at each road's end, and the
 * strip of SPRITE positions between the map edge and the far side of the
 * piles: a walker standing anywhere in it has got round them. The walker's
 * 16px body hangs from the sprite point (`walker-body.ts`: centred on x, its
 * top at y), so on the west road a sprite at x 16 already has its body's
 * left edge on the piles' (x 8), and on the north road a sprite at y 8 has
 * its body's top on theirs.
 */
const ROADS = [
    { id: 'road-west', entrance: 'entrance_west', beyond: { x: 0, y: 480, w: 16, h: 136 } },
    { id: 'road-north', entrance: 'entrance_north', beyond: { x: 104, y: 0, w: 112, h: 8 } },
] as const;

const SHEETS = OBJECTS_MANIFEST.sheets;
const loader = {
    exists: (_category: 'objects', key: string) => SHEETS.some(sheet => sheet.key === key),
} as unknown as Parameters<typeof objectSheetFor>[0];

function marker(name: string): MapPoint {
    const point = FIXTURE.stations?.find(station => station.name === name);
    if (!point) throw new Error(`north.json no longer has a '${name}' point`);
    return { x: point.x, y: point.y };
}

const ANCHORS = new Map((FIXTURE.stations ?? []).map(station => [station.name, { x: station.x, y: station.y }]));

function row(id: string): DistrictPoi {
    const poi = GUILD_GROUNDS_POIS.find(candidate => candidate.id === id);
    if (!poi) throw new Error(`no '${id}' spot on the Guild Grounds`);
    return poi;
}

/** A sprite's frame on the map: drawn centred on its point (origin 0.5). */
function frameBox(sheetName: string, at: MapPoint): MapRect {
    const key = objectSheetFor(loader, sheetName);
    const sheet = SHEETS.find(candidate => candidate.key === key);
    if (!sheet) throw new Error(`no objects/ sheet for ${sheetName}`);
    return {
        x: at.x - sheet.frame_width / 2,
        y: at.y - sheet.frame_height / 2,
        w: sheet.frame_width,
        h: sheet.frame_height,
    };
}

/** Every prop a row draws, with its frame. */
function frames(poi: DistrictPoi): { what: string; at: MapPoint; box: MapRect; solid: MapRect | null }[] {
    const anchor = resolvePoiAnchor(poi, ANCHORS);
    if (!anchor) throw new Error(`${poi.id}: anchor not on the map`);
    return (poi.props ?? []).map((prop, index) => {
        const at = poiPropPoint(anchor, prop);
        return {
            what: `${poi.id} prop ${index} (${prop.sheet})`,
            at,
            box: frameBox(prop.sheet, at),
            solid: poiSolidRect(anchor, prop),
        };
    });
}

function overlaps(a: MapRect, b: MapRect): boolean {
    return a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
}

function contains(box: MapRect, point: MapPoint): boolean {
    return point.x >= box.x && point.x <= box.x + box.w && point.y >= box.y && point.y <= box.y + box.h;
}

const show = (rect: MapRect) => `${rect.w}×${rect.h} at (${rect.x},${rect.y})`;

/**
 * The painted scenery: the map's colliders without the unwired exit strips,
 * which are 4px bands along the map edge rather than anything drawn.
 */
const PAINTED = FIXTURE.colliders.flatMap(collider => {
    if (collider.kind !== 'rect') return [];
    const isExit = (FIXTURE.exits ?? []).some(
        exit => exit.x === collider.x && exit.y === collider.y && exit.w === collider.w && exit.h === collider.h,
    );
    return isExit ? [] : [{ x: collider.x, y: collider.y, w: collider.w, h: collider.h }];
});

/** Points a prop must never be drawn over: every door and station but the two closed ends. */
const KEEP_CLEAR = (FIXTURE.stations ?? []).filter(
    station => !ROADS.some(road => road.entrance === station.name),
);

describe('Guild Grounds: the west and north roads are closed', () => {
    const spawn = marker(NORTH_DESCRIPTOR.spawns!['hub']);
    const bare = mapReach(FIXTURE, spawn);
    const closed = mapReach(FIXTURE, spawn, undefined, poiSolidRects(GUILD_GROUNDS_POIS, ANCHORS));

    /** Every standable sprite position in a strip, at 2px. */
    const standingIn = (reach: typeof bare, strip: MapRect): MapPoint[] => {
        const found: MapPoint[] = [];
        for (let y = strip.y; y <= strip.y + strip.h; y += 2) {
            for (let x = strip.x; x <= strip.x + strip.w; x += 2) {
                if (reach.standable({ x, y })) found.push({ x, y });
            }
        }
        return found;
    };

    it.each(ROADS)('$id: the road end can be walked to on the bare map, and not past the logs', ({ entrance, beyond }) => {
        expect(bare.standable(marker(entrance)), `${entrance} on the bare map`).toBe(true);
        expect(standingIn(bare, beyond).length, 'the strip is open ground without the piles').toBeGreaterThan(0);
        expect(
            standingIn(closed, beyond).map(point => `(${point.x},${point.y})`),
            `standable beyond the ${entrance} piles`,
        ).toEqual([]);
    });

    it('closes nothing else: the arrival point still stands', () => {
        expect(closed.standable(spawn)).toBe(true);
    });

    it('the descriptor no longer names an arrival inside a pile', () => {
        const spawnAnchors = Object.values(NORTH_DESCRIPTOR.spawns ?? {});
        for (const road of ROADS) expect(spawnAnchors).not.toContain(road.entrance);
    });
});

describe('Guild Grounds: the road piles are placed on the grid and clear of the painting', () => {
    for (const road of ROADS) {
        const props = frames(row(road.id));

        it(`${road.id}: draws art and a footprint for every pile`, () => {
            expect(props.length).toBeGreaterThan(0);
            for (const prop of props) expect(prop.solid, prop.what).not.toBeNull();
        });

        it.each(props)('$what: on the 8px grid, footprint inside its art', ({ what, box, solid }) => {
            expect([box.x % GRID, box.y % GRID], `${what} frame ${show(box)}`).toEqual([0, 0]);
            expect([box.w % GRID, box.h % GRID], `${what} frame ${show(box)}`).toEqual([0, 0]);
            expect(
                [solid!.x % GRID, solid!.y % GRID, solid!.w % GRID, solid!.h % GRID],
                `${what} footprint ${show(solid!)}`,
            ).toEqual([0, 0, 0, 0]);
            expect(
                solid!.x >= box.x && solid!.y >= box.y &&
                    solid!.x + solid!.w <= box.x + box.w && solid!.y + solid!.h <= box.y + box.h,
                `${what} footprint ${show(solid!)} outside its frame ${show(box)}`,
            ).toBe(true);
        });

        it.each(props)('$what: clear of every painted collider', ({ what, box }) => {
            const hits = PAINTED.filter(rect => overlaps(box, rect)).map(show);
            expect(hits, `${what} frame ${show(box)}`).toEqual([]);
        });

        it.each(props)('$what: clear of the map\'s own decorations', ({ what, box }) => {
            const hits = MAP.decorations
                .filter(decoration => objectSheetFor(loader, decoration.name))
                .filter(decoration => overlaps(box, frameBox(decoration.name, decoration)))
                .map(decoration => `${decoration.name} (${decoration.x},${decoration.y})`);
            expect(hits, `${what} frame ${show(box)}`).toEqual([]);
        });
    }

    it('no two piles overlap', () => {
        const all = ROADS.flatMap(road => frames(row(road.id)));
        for (const [index, prop] of all.entries()) {
            for (const other of all.slice(index + 1)) {
                expect(overlaps(prop.box, other.box), `${prop.what} / ${other.what}`).toBe(false);
            }
        }
    });
});

describe('Guild Grounds: every spot\'s art stays on the map and off the doors', () => {
    const all = GUILD_GROUNDS_POIS.flatMap(frames);

    it.each(all)('$what: wholly inside the painting', ({ what, box }) => {
        expect(
            box.x >= 0 && box.y >= 0 && box.x + box.w <= FIXTURE.mapWidth && box.y + box.h <= FIXTURE.mapHeight,
            `${what} frame ${show(box)} on the ${FIXTURE.mapWidth}×${FIXTURE.mapHeight} map`,
        ).toBe(true);
    });

    it.each(all)('$what: drawn over no door or station', ({ what, box }) => {
        const covered = KEEP_CLEAR.filter(station => contains(box, station)).map(station => station.name);
        const exits = (FIXTURE.exits ?? [])
            .filter(exit => exit.w > 4 && exit.h > 4 && overlaps(box, exit))
            .map(exit => exit.name);
        expect([...covered, ...exits], `${what} frame ${show(box)}`).toEqual([]);
    });
});
