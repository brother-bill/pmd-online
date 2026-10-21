import { describe, expect, it } from 'vitest';
import OBSTACLES from '../../../../testing/fixtures/hub-v3-obstacles.json';
import V3_MAP from '../../../../../public/maps/square-v3.json';
import { DEFAULT_BODY, INTENT_FACING, OCTANTS, STATION_RADIUS, mapReach } from '../../../../testing/station-reach';
import type { MapReach, ObstacleFixture, PromptTarget } from '../../../../testing/station-reach';
import { poiInteractable, SQUARE_TOWNSFOLK, townsfolkInteractable, townsfolkLineSet } from './square-pois';
import { SQUARE_ROADS, SQUARE_STATIONS } from './square-stations';
import { SQUARE_V3_LAYOUT, gateTriggerHolds } from './square-layout';
import { V3_AMBIENT_PROPS, V3_BUILDINGS, V3_GATE_TRIGGER, V3_LIGHTING, V3_STATION_POINTS } from './square-v3-layout';
import { readDistrictMap } from '../district/district-map';
import type { MapPoint, TiledMapJson } from '../district/district-map';
import { SQUARE_V3_PAINTING, SQUARE_V3_SIZE } from '../../../shared/config/square-painting.config';
import type { ChatterConditions } from '../../../shared/config/hub-chatter';

/**
 * Square v3's layout invariants (owner 2026-10-21): the things a re-composed
 * painting or a moved row must not break, judged on the composer's own
 * collider layer (`public/maps/square-v3.json` → `hub-v3-obstacles.json`,
 * `pnpm run emit:map-obstacles hub-v3`) with the same flood, body model and
 * prompt rule the shipped square's reach spec uses (`station-reach.ts`).
 *
 * - every station can be walked up to, and the prompt NAMES it somewhere;
 * - no two interaction zones fight: every station, townsfolk and landmark
 *   is offered somewhere, and nothing stands inside another's keeper space;
 * - a keeper behind a counter is in the obstacle layer, one out on the
 *   grass is `swappable` (the shipped table's rule, both ways);
 * - every road can be walked into from the spawn, and the gate's strip;
 * - the roads themselves are clear of colliders down their middles.
 */

const FIXTURE = OBSTACLES as ObstacleFixture;
const V3 = SQUARE_V3_LAYOUT;
const SPAWN = V3.descriptor.spawnDefault;
const REACH: MapReach = mapReach(FIXTURE, SPAWN);

/** Everything with a walk-up prompt on v3: stations (not the gate — it is touched), the visitor. */
const STATIONS: PromptTarget[] = [
    ...V3.stations.filter(station => station.key !== 'gate').map(station => ({ key: station.key, x: station.x, y: station.y })),
    { key: 'visitor', ...V3.visitorPoint },
];

/** Late story: every townsfolk who can be there is (the cultivator's whole group). */
const CONDITIONS: ChatterConditions = {
    rankTier: 1,
    beats: new Set(['act1.guild-induction', 'act1.complete']),
    choices: {},
    standing: {},
    weekday: 5,
    visitor: null,
    partySize: 2,
    partySpecies: new Set(['Pikachu', 'Eevee']),
    hasCast: true,
};

const TOWNSFOLK = V3.townsfolk(SQUARE_TOWNSFOLK);
const ROWS: PromptTarget[] = [
    ...TOWNSFOLK.map(row => townsfolkInteractable(row, townsfolkLineSet(row, CONDITIONS))),
    ...V3.pois.map(poiInteractable),
].map(row => ({ key: row.key, x: row.x, y: row.y }));

const ALL: PromptTarget[] = [...STATIONS, ...ROWS];

function solidAt(point: MapPoint): boolean {
    return FIXTURE.colliders.some(c =>
        c.kind === 'rect' && point.x >= c.x && point.x < c.x + c.w && point.y >= c.y && point.y < c.y + c.h);
}

describe('square v3: the map file and the art agree', () => {
    it('is 60×44 cells of 16 px, the painting and the world the same 960×704', () => {
        const json = V3_MAP as unknown as TiledMapJson;
        expect([json.width, json.height, json.tilewidth, json.tileheight]).toEqual([60, 44, 16, 16]);
        expect(FIXTURE.mapWidth).toBe(SQUARE_V3_SIZE.width);
        expect(FIXTURE.mapHeight).toBe(SQUARE_V3_SIZE.height);
        expect(readDistrictMap(json).belowImage).toBe(SQUARE_V3_PAINTING);
        expect(V3.descriptor.mapJson).toBe('maps/square-v3.json');
        expect(V3.descriptor.stationsOnMap).toBe(false);
    });

    it('the fixture is a re-emit of the map in this commit', () => {
        expect(FIXTURE.source).toBe('public/maps/square-v3.json');
        const json = V3_MAP as unknown as TiledMapJson;
        const rects = json.layers.find(layer => layer.name === 'obstacles')?.objects ?? [];
        expect(FIXTURE.colliders).toHaveLength(rects.length);
    });
});

describe('square v3: stations', () => {
    it.each(STATIONS.map(station => [station.key, station] as const))(
        '%s can be walked up to from the spawn and is offered somewhere',
        (_key, station) => {
            const { octants, closest } = REACH.approach(station);
            expect(octants.length, `${station.key}: nearest standable ${closest.toFixed(0)}px`).toBeGreaterThan(0);
            expect(closest, station.key).toBeLessThan(STATION_RADIUS);
            expect(REACH.promptSpot(station.key, STATIONS), `${station.key} is never offered`).not.toBeNull();
        },
    );

    it('the open-air keepers are approachable from every side', () => {
        for (const key of ['guild', 'visitor', 'plot']) {
            const station = STATIONS.find(candidate => candidate.key === key)!;
            expect([...REACH.approach(station).octants].sort(), key).toEqual([...OCTANTS].sort());
        }
    });

    it('a keeper behind a counter is solid; one on open ground is swappable (both ways)', () => {
        for (const station of V3.stations) {
            if (!station.npcId) continue;
            const standable = REACH.standable(station);
            expect(!!station.swappable, `${station.key} at (${station.x},${station.y})`).toBe(standable);
        }
    });

    it('every station a building serves is one of that building’s', () => {
        const served = V3_BUILDINGS.flatMap(building => building.stations);
        expect(new Set(served).size).toBe(served.length);
        for (const key of served) expect(V3_STATION_POINTS[key], key).toBeDefined();
    });
});

describe('square v3: no two interaction zones fight', () => {
    it('every station, townsfolk and landmark is named by the prompt somewhere a player can stand', () => {
        for (const target of ALL) {
            const spot = REACH.promptSpot(target.key, ALL);
            expect(spot, `${target.key} is never offered`).not.toBeNull();
            expect(Math.hypot(spot!.x - target.x, spot!.y - target.y), target.key).toBeLessThanOrEqual(STATION_RADIUS);
        }
    });

    it('adding the townsfolk and landmarks moves no station’s best spot', () => {
        for (const station of STATIONS) {
            expect(REACH.promptSpot(station.key, ALL), station.key).toEqual(REACH.promptSpot(station.key, STATIONS));
        }
    });

    it('no townsfolk or landmark stands within 40 px of a keeper', () => {
        for (const row of ROWS) {
            for (const station of STATIONS) {
                expect(Math.hypot(row.x - station.x, row.y - station.y), `${row.key} ↔ ${station.key}`)
                    .toBeGreaterThanOrEqual(40);
            }
        }
    });

    it('nobody is walked through: every townsfolk stands on something solid', () => {
        for (const row of TOWNSFOLK) expect(REACH.standable(row), row.id).toBe(false);
    });

    it('the gate has no prompt to fight over: its strip is away from every target', () => {
        for (const target of ALL) {
            const cx = V3_GATE_TRIGGER.x + V3_GATE_TRIGGER.w / 2;
            const cy = V3_GATE_TRIGGER.y + V3_GATE_TRIGGER.h / 2;
            expect(Math.hypot(target.x - cx, target.y - cy), target.key).toBeGreaterThan(STATION_RADIUS);
        }
    });
});

describe('square v3: roads and the gate', () => {
    /** The legs a player walks from the spawn: round the crossroads stone, then down the road. */
    const ROUTES: Record<string, MapPoint[]> = {
        north: [{ x: 440, y: 344 }, { x: 480, y: 290 }],
        south: [],
        plot: [{ x: 440, y: 344 }, { x: 160, y: 344 }],
    };

    function route(points: readonly MapPoint[]): MapPoint {
        let at: MapPoint = SPAWN;
        for (const point of points) {
            const leg = REACH.walk(at, point);
            expect(leg.arrived, `to (${point.x},${point.y}): stopped at (${leg.end.x},${leg.end.y})`).toBe(true);
            at = leg.end;
        }
        return at;
    }

    it.each(V3.roads.map(road => [road.name, road] as const))('walks from the spawn into the %s road', (name, road) => {
        const end = route([...ROUTES[name], road.returnSpawn]);
        const out = REACH.walkInto(end, road.exit.rect, INTENT_FACING[road.exit.intent]);
        expect(out.arrived, `${name}: stopped at (${out.end.x},${out.end.y})`).toBe(true);
    });

    it('lands a returning player on open ground for every road', () => {
        for (const road of V3.roads) expect(REACH.standable(road.returnSpawn), road.name).toBe(true);
        expect(REACH.standable(SPAWN)).toBe(true);
    });

    it('walks from the spawn east down the road and into the gate strip', () => {
        const end = route([{ x: 540, y: 344 }, { x: 900, y: 344 }]);
        const into = REACH.walkInto(end, V3_GATE_TRIGGER, 'E');
        expect(into.arrived, `stopped at (${into.end.x},${into.end.y})`).toBe(true);
        const centre = { x: into.end.x + DEFAULT_BODY.dx, y: into.end.y + DEFAULT_BODY.dy };
        expect(gateTriggerHolds(V3_GATE_TRIGGER, {
            left: centre.x - DEFAULT_BODY.halfWidth,
            right: centre.x + DEFAULT_BODY.halfWidth,
            top: centre.y - DEFAULT_BODY.halfHeight,
            bottom: centre.y + DEFAULT_BODY.halfHeight,
        })).toBe(true);
    });

    it('keeps the four streets clear down their middles', () => {
        // The cross: the north–south road (x 453–506) and the east–west road
        // (y 311–362), sampled every 4 px down their centre lines, skipping
        // the crossroads stone in the plaza's middle (a landmark you walk
        // round) and the bridge rails (the deck itself is open).
        const stone = V3.pois.find(poi => poi.id === 'crossroads')!;
        const nearStone = (point: MapPoint): boolean => Math.hypot(point.x - stone.x, point.y - stone.y) < 28;
        for (let y = 0; y < SQUARE_V3_SIZE.height; y += 4) {
            const point = { x: 480, y };
            if (!nearStone(point)) expect(solidAt(point), `N–S road at (480,${y})`).toBe(false);
        }
        for (let x = 0; x < SQUARE_V3_SIZE.width; x += 4) {
            const point = { x, y: 344 };
            if (!nearStone(point)) expect(solidAt(point), `E–W road at (${x},344)`).toBe(false);
        }
    });

    it('keeps the roads and the stations the shipped square has, nothing more or less', () => {
        expect(V3.roads.map(road => road.name)).toEqual(SQUARE_ROADS.map(road => road.name));
        expect(V3.stations.map(station => station.key)).toEqual(SQUARE_STATIONS.map(station => station.key));
    });
});

describe('square v3: props and evening light', () => {
    it('stands each ground prop on open ground', () => {
        for (const prop of V3_AMBIENT_PROPS) {
            expect(prop.over).toBe('ground');
            expect(solidAt(prop), `${prop.sheet} at (${prop.x},${prop.y})`).toBe(false);
        }
    });

    it('seeds every lit window inside its own opening, on whole pixels', () => {
        const windows = V3_LIGHTING.windows ?? [];
        expect(windows.length).toBeGreaterThan(0);
        for (const seed of windows) {
            const { x, y, width, height } = seed.opening;
            expect([seed.x, seed.y, x, y, width, height].every(Number.isInteger)).toBe(true);
            expect(seed.x).toBeGreaterThanOrEqual(x);
            expect(seed.x).toBeLessThan(x + width);
            expect(seed.y).toBeGreaterThanOrEqual(y);
            expect(seed.y).toBeLessThan(y + height);
        }
    });

    it('pools a door light just in front of every door, and footprints each wall', () => {
        // In front, not necessarily on open ground: three doors open onto
        // the keeper's side of a counter, and the light falls there.
        for (const building of V3_BUILDINGS) {
            expect(building.pool.y - building.door.y, `${building.id} pool`).toBeGreaterThan(0);
            expect(building.pool.y - building.door.y, `${building.id} pool`).toBeLessThanOrEqual(16);
            expect(Math.abs(building.pool.x - building.door.x), `${building.id} pool`).toBeLessThanOrEqual(4);
            expect(building.footprint?.points.length ?? 0, building.id).toBeGreaterThanOrEqual(4);
        }
        expect(V3_LIGHTING.pools).toHaveLength(V3_BUILDINGS.length);
    });
});
