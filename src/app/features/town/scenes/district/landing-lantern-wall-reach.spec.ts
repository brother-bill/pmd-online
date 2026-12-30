import { describe, expect, it } from 'vitest';
import SOUTH_MAP from '../../../../../../public/maps/south.json';
import SOUTH_OBSTACLES from '../../../../../testing/fixtures/south-obstacles.json';
import { STATION_RADIUS, mapReach, type ObstacleFixture, type PromptTarget } from '../../../../../testing/station-reach';
import { pickClickTarget } from '../../../../core/scenes/district-kit/click-walk';
import { readDistrictMap, type MapPoint, type MapRect, type TiledMapJson } from '../../../../core/scenes/district-kit/district-map';
import { getPMDSpriteInfo } from '../../../../shared/lib/pokemon-data';
import { ACT4_FESTIVAL_BANK, ACT4_FESTIVAL_MARKS, type Act4BankId } from './act4-festival-cutscene';
import { ambientNpcInteractable, ambientNpcPlacements } from './district-props';
import { poiInspectInteractable, poiSolidRects, resolvePoiAnchor } from './district-poi';
import { LANTERN_WALL_KEY, LANTERN_WALL_POINT, lanternWallFootprint, lanternWallInteractable, lanternWallPromptPoint } from './landing-lantern-wall';
import { CRESCENT_LOOK, DRAWN_WALL_SLOTS, drawnWallLook, lanternWallFrameAt } from './landing-lantern-wall-looks';
import { LANDING_LAMP_LAYOUTS, landingLampSolids } from './landing-lights';
import { LANDING_POIS } from './landing-pois';
import { PIER_DECK, SOUTH_DESCRIPTOR, SOUTH_STATIONS } from './landing-stations';

/**
 * The lantern wall on the Landing's west shore (doc 92 §2.1, the owner's
 * place, 2026-12-27): on free grass, walked up to from the path, and in
 * nobody's way. Its foot is a collider the scene adds at run time, so these
 * walks add it to the map's own and walk again.
 */

const FIXTURE = SOUTH_OBSTACLES as ObstacleFixture;
const ANCHORS = new Map((FIXTURE.stations ?? []).map(station => [station.name, { x: station.x, y: station.y }]));
const ROAD = ANCHORS.get(SOUTH_DESCRIPTOR.spawns!['hub'])!;
const MAP = readDistrictMap(SOUTH_MAP as unknown as TiledMapJson);
const foot = lanternWallFootprint();
const SOLIDS = [...poiSolidRects(LANDING_POIS, ANCHORS), ...landingLampSolids(LANDING_LAMP_LAYOUTS)];
const before = mapReach(FIXTURE, ROAD, undefined, SOLIDS);
const reach = mapReach(FIXTURE, ROAD, undefined, [...SOLIDS, foot]);

const stations: PromptTarget[] = SOUTH_STATIONS.map(station => ({ key: station.key, ...ANCHORS.get(station.anchor)! }));
const drawnNpcs = ambientNpcPlacements(MAP.npcs, stations, {
    hasSprite: species => getPMDSpriteInfo(species).hasSprite,
    minStationDistance: 24,
});
const townsfolk = drawnNpcs.flatMap(npc => {
    const row = ambientNpcInteractable(SOUTH_DESCRIPTOR.key, 'south', npc, getPMDSpriteInfo(String(npc.props['species'])));
    return row ? [row] : [];
});
const spots = LANDING_POIS.flatMap(poi => {
    const row = poiInspectInteractable(SOUTH_DESCRIPTOR.key, poi, resolvePoiAnchor(poi, ANCHORS)!);
    return row ? [row] : [];
});
const wall = lanternWallInteractable(CRESCENT_LOOK.frame.w, CRESCENT_LOOK.frame.h);
const TARGETS: PromptTarget[] = [...stations, ...townsfolk, ...spots, { key: wall.key, x: wall.x, y: wall.y }];

const overlaps = (a: MapRect, b: MapRect) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
/** Either look's solid art, on the map. */
const art = (look = CRESCENT_LOOK): MapRect => {
    const at = lanternWallFrameAt(look);
    return { x: at.x + look.solid.x0, y: at.y, w: look.solid.x1 - look.solid.x0 + 1, h: look.frame.h };
};

describe('the lantern wall on the Landing: where it stands', () => {
    it("is at the owner's place, on the free grass between the hedge and Wingull, above the water", () => {
        expect(LANTERN_WALL_POINT).toEqual({ x: 126, y: 428 });
        const wingull = drawnNpcs.find(npc => npc.name === 'NPC_Coast')!;
        for (const look of [CRESCENT_LOOK, drawnWallLook(DRAWN_WALL_SLOTS)]) {
            const { x, w, y, h } = art(look);
            expect(x).toBeGreaterThanOrEqual(96); // the hedge's edge on south.png
            expect(x + w).toBeLessThanOrEqual(170);
            expect(wingull.x - (x + w)).toBeGreaterThan(32);
            expect(y + h).toBeLessThanOrEqual(432); // the sea's first row
            // Its feet are inside the collider the walks below meet.
            const left = lanternWallFrameAt(look).x;
            expect(left + look.feet.x0).toBeGreaterThanOrEqual(foot.x);
            expect(left + look.feet.x1 + 1).toBeLessThanOrEqual(foot.x + foot.w);
        }
    });

    it('stands on open ground: no collider and no prop under its foot', () => {
        const solids = FIXTURE.colliders.filter((collider): collider is typeof collider & MapRect => collider.kind === 'rect');
        expect([...solids, ...SOLIDS].filter(rect => overlaps(rect as MapRect, foot))).toEqual([]);
    });
});

describe('the lantern wall on the Landing: walking to it and past it', () => {
    it('is offered by the walk-up prompt from in front of it and from either side, on ground a player can walk to', () => {
        const { octants, closest } = reach.approach(lanternWallPromptPoint());
        expect(octants.length).toBeGreaterThan(0);
        expect(closest).toBeLessThan(STATION_RADIUS);
        const { x, y } = lanternWallPromptPoint();
        for (const at of [{ x, y: y - 10 }, { x: 110, y: 392 }, { x: 157, y: 407 }]) {
            expect(reach.standable(at), `${at.x},${at.y}`).toBe(true);
            expect(reach.promptAt(at, TARGETS), `${at.x},${at.y}`).toBe(LANTERN_WALL_KEY);
        }
    });

    it('leaves every station, townsfolk and spot of the map a place that offers it', () => {
        for (const target of TARGETS) {
            expect(reach.promptSpot(target.key, TARGETS), target.key).not.toBeNull();
        }
    });

    it('closes off nothing but the ground at its own foot', () => {
        const lost: MapPoint[] = [];
        for (let y = 200; y < 480; y += 2) for (let x = 90; x < 420; x += 2) {
            if (before.standable({ x, y }) && !reach.standable({ x, y })) lost.push({ x, y });
        }
        expect(lost.length).toBeGreaterThan(0);
        for (const at of lost) {
            expect(at.x, `${at.x},${at.y}`).toBeGreaterThan(foot.x - 16);
            expect(at.x, `${at.x},${at.y}`).toBeLessThan(foot.x + foot.w + 16);
            expect(at.y, `${at.x},${at.y}`).toBeGreaterThan(foot.y - 20);
        }
    });

    it('leaves the way behind it, the shore to its right and the pier open', () => {
        const hedgeSide = { x: 106, y: 390 };
        const shore = { x: 168, y: 412 };
        expect(reach.standable(hedgeSide)).toBe(true);
        expect(reach.walk({ x: 118, y: 404 }, { x: 164, y: 404 }).arrived).toBe(true);
        expect(reach.walk(shore, { x: 206, y: 412 }).arrived).toBe(true);
        const deck = PIER_DECK.deck;
        expect(reach.promptAt({ x: deck.x + deck.w / 2, y: deck.y + 8 }, TARGETS)).toBe('pond');
    });
});

describe('the lantern wall on the Landing: a click or a tap', () => {
    const candidates = [...spots, wall].map(row => ({ key: row.key, point: { x: row.x, y: row.y }, box: row.clickBox }));

    it('anywhere on the moon means the wall, its horns and its foot too', () => {
        const at = lanternWallFrameAt(CRESCENT_LOOK);
        for (const [x, y] of [[28, 2], [5, 20], [42, 31], [25, 48], [25, 23]]) {
            expect(pickClickTarget({ x: at.x + x, y: at.y + y }, candidates)?.key, `${x},${y}`).toBe(LANTERN_WALL_KEY);
        }
    });

    it('beside it still means the plinth and the tide line', () => {
        for (const id of ['plinth-west', 'tide-line']) {
            const spot = spots.find(row => row.key.endsWith(id))!;
            expect(pickClickTarget(spot, candidates)?.key).toBe(spot.key);
        }
    });
});

describe('the second Lantern Festival, with the wall standing', () => {
    it('puts nobody of the bank in front of it or behind it', () => {
        const pond = ANCHORS.get('ferry')!;
        // A Pokémon's body: about this much round the middle of its sprite.
        const body = { half: 12, up: 14, down: 14 };
        const ids = [...(Object.keys(ACT4_FESTIVAL_BANK) as Act4BankId[]), 'hero', 'partner'] as const;
        for (const id of ids) {
            const at = { x: pond.x + ACT4_FESTIVAL_MARKS[id].x, y: pond.y + ACT4_FESTIVAL_MARKS[id].y };
            const box = { x: at.x - body.half, y: at.y - body.up, w: body.half * 2, h: body.up + body.down };
            expect(overlaps(box, art()), id).toBe(false);
        }
    });
});
