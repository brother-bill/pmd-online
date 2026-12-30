import { describe, expect, it } from 'vitest';

import { terrainObstacles } from '../../../../testing/home-zone-maps';
import { mapReachOn, reachGround, type ReachGround } from '../../../../testing/station-reach';
import type { DistrictMapData } from '../../../core/scenes/district-kit/district-map';
import { CAMP_IDS, terrainFor, type CampId } from '../../../shared/config/terrain-registry';
import { CELL_PX } from '../../../shared/lib/home-draw/furniture-draw';
import { packHouseFor } from '../config/pack-houses.config';
import { WARES_STALLS, waresStallApproach, waresStallCollider } from '../config/wares-stall';
import { houseModelFootprintPx } from '../lib/house-model-footprint';
import { readSpots } from '../lib/camp-spots';
import { HOUSES, type HouseDef } from '../../../shared/config/home/house-registry';
import { houseModelId } from '../../../shared/config/model-registry';
import { CampSpotsCheck } from './camp-spots-check';
import { campWalls } from './camp-walls';
import { fitHouseModel, houseColliderBoxes, scaleHouseModel, type PlotHouse } from './plot-prop-colliders';

interface HouseDefAt extends PlotHouse {
    readonly id: HouseDef['id'];
}
/** Every house a home can have, at its full size: each structure as it comes and as the packs' larger ones, no ground twice. */
const EVERY_HOUSE: readonly HouseDefAt[] = [...new Map(HOUSES.flatMap(def => [houseModelId(def.id), ...[2, 3, 4].map(level => packHouseFor(level)!)].map((id): HouseDefAt => ({ ...def, model: houseModelFootprintPx(id) })))
    .map(house => [JSON.stringify(houseColliderBoxes({ x: 0, y: 0 }, house)), house])).values()];
const LARGEST: PlotHouse = { ...HOUSES[0], model: houseModelFootprintPx(packHouseFor(4)!) };

type Camp = ReturnType<typeof buildCamp>;
const camps = new Map<string, Camp>();

/** One of each camp and house for the whole file: its check remembers what it has answered, and the tests ask about the same places. */
function camp(id: CampId, full = LARGEST): Camp {
    const key = `${id} ${JSON.stringify(full)}`;
    const built = camps.get(key) ?? buildCamp(id, full);
    camps.set(key, built);
    return built;
}

const grounds = new Map<CampId, ReachGround>();

/** The camp's own walls are the same for every place and house: sampled once, not once a place. */
function groundOf(id: CampId, { fixture, walls }: Camp): ReachGround {
    const ground = grounds.get(id) ?? reachGround({ ...fixture, colliders: walls });
    grounds.set(id, ground);
    return ground;
}

/** The camp as it ships, with the largest house a home grows into, or another. */
function buildCamp(id: CampId, full: PlotHouse) {
    const fixture = terrainObstacles(id);
    const stations = fixture.stations!;
    const home = stations.find(({ name }) => name === 'house')!;
    const map = {
        widthPx: fixture.mapWidth, heightPx: fixture.mapHeight, stations,
        anchors: new Map(stations.map(({ name, x, y }) => [name, { x, y }])),
        exits: new Map(fixture.exits!.map(({ name, x, y, w, h }) => [name, { x, y, w, h }])),
    } as unknown as DistrictMapData;
    const walls = campWalls(id) ?? fixture.colliders;
    // At the size it stands on this camp (`PlotScene.fittedHouse`).
    const house = scaleHouseModel(full, fitHouseModel({
        door: { x: home.x, y: home.y }, house: full, spawn: map.anchors.get('spawn')!, exit: map.exits.get('hub'),
        map: { colliders: [...fixture.colliders, waresStallCollider(WARES_STALLS[id])], widthPx: map.widthPx, heightPx: map.heightPx },
        stations: [map.anchors.get('sign')!, WARES_STALLS[id]],
    }));
    return { fixture, map, home: { x: home.x, y: home.y }, house, walls, check: new CampSpotsCheck({ terrain: terrainFor(id), map, home: { x: home.x, y: home.y }, walls, house }) };
}

interface Cells {
    readonly x: number;
    readonly y: number;
}
const put = ({ x, y }: Cells, by: Cells): Cells => ({ x: x + by.x * CELL_PX, y: y + by.y * CELL_PX });

/** What a walker from the road does not get to with the two there, on a map of samples 2 px apart that the check does not use. */
function shutOff(at: Camp, id: CampId, by: Cells, stallBy: Cells): string[] {
    const { map, home, house } = at;
    const spawn = map.anchors.get('spawn')!;
    const exit = map.exits.get('hub')!;
    const door = put(home, by);
    const stall = put(WARES_STALLS[id], stallBy);
    const boxes = [...houseColliderBoxes(door, house), waresStallCollider(stall)];
    const reach = mapReachOn(groundOf(id, at), spawn, boxes);
    const targets = [{ key: 'door', ...door }, { key: 'wares', ...stall }, { key: 'sign', ...map.anchors.get('sign')! }];
    const across = Math.ceil(exit.w / 4);
    const out = Array.from({ length: across * Math.ceil(exit.h / 4) }, (_, i) => ({ x: exit.x + (i % across) * 4, y: exit.y + Math.floor(i / across) * 4 }));
    const near = (point: Cells, dys: readonly number[]): boolean => [-4, -2, 0, 2, 4].some(dx => dys.some(dy => reach.standable({ x: point.x + dx, y: point.y + dy })));
    return [
        // The samples are 2 px apart: a step or a counter that touches something is found beside it.
        ...(near({ x: door.x, y: door.y + CELL_PX }, [-2, 0, 2]) ? [] : ['the step']),
        ...(near(waresStallApproach(stall), [-2, 0, 2]) ? [] : ['the counter']),
        ...targets.filter(({ key }) => !reach.promptSpot(key, targets)).map(({ key }) => `${key} is not offered`),
        // The body of a walker 12 px off already overlaps it.
        ...(out.some(({ x, y }) => [-12, 0, 12].some(dx => [-24, -12, 0].some(dy => reach.standable({ x: x + dx, y: y + dy })))) ? [] : ['the road home']),
    ];
}

/** So many of them, evenly. */
const some = <T>(all: readonly T[], most: number): T[] => all.filter((_, i) => i % Math.max(1, Math.floor(all.length / most)) === 0);
/** The first so many that will do, looked for all over the place. */
function scattered<T>(all: readonly T[], most: number, good: (each: T) => boolean): T[] {
    const found: T[] = [];
    // A prime that does not divide how many there are comes by each of them once.
    for (let i = 0; i < all.length && found.length < most; i++) {
        const each = all[(i * 997) % all.length];
        if (good(each)) found.push(each);
    }
    return found;
}
/** Places between the cells: a grid of steps that falls on another part of a cell each time, so far each way. */
const between = (reach: number, step: number): Cells[] => {
    const side = Array.from({ length: Math.floor((2 * reach) / step) + 1 }, (_, i) => Math.round((i * step - reach) * 100) / 100);
    return side.flatMap(x => side.map(y => ({ x, y })));
};

const HERE = { x: 0, y: 0 };
/** The places between the cells the house is asked about. */
const HOUSE_GRID = between(9, 0.37);
const housePlaces = new Map<CampId, readonly Cells[]>();

/** Those of them a camp allows its largest house: two tests ask, and there are more than its check remembers. */
function placesForHouse(id: CampId): readonly Cells[] {
    const places = housePlaces.get(id) ?? HOUSE_GRID.filter(by => !camp(id).check.trouble(by, HERE));
    housePlaces.set(id, places);
    return places;
}
/** How many of the places the check allows are walked to, for each house and for the shop; 40 and 100 of them held as well (2026-12-29, 100 s). */
const [HOUSE_PLACES, SHOP_PLACES] = [4, 8];
const around = (reach: number) => Array.from({ length: (2 * reach + 1) ** 2 }, (_, i) => ({ x: (i % (2 * reach + 1)) - reach, y: Math.floor(i / (2 * reach + 1)) - reach }));

describe('moving the house and Sudowoodo\'s shop (owner 2026-12-25: "as long as it doesn\'t softlock the player")', () => {
    it.each(CAMP_IDS)('%s: there is ground to move both to', id => {
        const { check } = camp(id);
        const house = around(9).filter(by => !check.trouble(by, HERE));
        const shop = around(28).filter(by => !check.trouble(HERE, by));
        expect(house.length).toBeGreaterThan(8);
        expect(shop.length).toBeGreaterThan(8);
    });

    it.each(CAMP_IDS)('%s: from everywhere the house may stand, its step, the counter, the sign and the road home are walked to', id => {
        const at = camp(id);
        for (const by of around(9).filter(each => !at.check.trouble(each, HERE))) expect(shutOff(at, id, by, HERE), `${id} ${by.x},${by.y}`).toEqual([]);
    });

    it('knows every house there is', () => expect(EVERY_HOUSE.length).toBeGreaterThan(5));

    it.each(CAMP_IDS.flatMap(id => EVERY_HOUSE.map((house, i) => [id, i, house] as const)))('%s, house %i: from between the cells nobody is locked in or out either', (id, _i, house) => {
        const at = camp(id, house);
        const good = scattered(HOUSE_GRID, HOUSE_PLACES, by => !at.check.trouble(by, HERE));
        expect(good).toHaveLength(HOUSE_PLACES);
        // On the spring the dome's and the hut's largest may stand against the front of the counter, on whole cells too: the shop is served from its side.
        const beside = id === 'spring' && ['dome', 'hut'].includes(house.id) && house.model!.depth === LARGEST.model!.depth;
        for (const by of good) expect(shutOff(at, id, by, HERE).filter(what => !beside || what !== 'the counter'), `${id} ${by.x},${by.y}`).toEqual([]);
    });

    it.each(CAMP_IDS)('%s: nor by the shop between the cells, with the house in its own place and with it moved', id => {
        const at = camp(id);
        const houses = [HERE, ...some(placesForHouse(id), 3)];
        for (const house of houses) {
            const good = between(28, 0.73).filter(by => !at.check.trouble(house, by));
            expect(good.length).toBeGreaterThan(20);
            for (const by of some(good, SHOP_PLACES)) expect(shutOff(at, id, house, by), `${id} house ${house.x},${house.y} shop ${by.x},${by.y}`).toEqual([]);
        }
    });

    it.each(CAMP_IDS)('%s: answers for the place itself, which may be bad where the nearest whole cell is good', id => {
        const { check } = camp(id);
        const cell = ({ x, y }: Cells): Cells => ({ x: Math.round(x) || 0, y: Math.round(y) || 0 });
        const may = new Set(placesForHouse(id));
        const differs = HOUSE_GRID.filter(by => !may.has(by) && !check.trouble(cell(by), HERE));
        expect(differs.length).toBeGreaterThan(0);
    });

    it('stands them between the cells to the hundredth they are kept to', () => {
        const { check, home } = camp('forest');
        const by = HOUSE_GRID.find(each => each.x % 1 && each.y % 1 && !check.trouble(each, HERE))!;
        const { door, house } = check.stand({ camp: 'forest', house: by });
        expect(house).toEqual(by);
        expect(door).toEqual({ x: home.x + by.x * CELL_PX, y: home.y + by.y * CELL_PX });
    });

    it('stands both, or the one that may, or neither', () => {
        const { check, home } = camp('forest');
        const good = around(9).find(by => (by.x || by.y) && !check.trouble(by, HERE))!;
        expect(check.stand(null)).toMatchObject({ door: home, house: HERE, stall: HERE });
        expect(check.stand({ camp: 'forest', house: good })).toMatchObject({ door: { x: home.x + good.x * CELL_PX, y: home.y + good.y * CELL_PX }, house: good });
        expect(check.stand({ camp: 'forest', house: { x: 30, y: 0 } })).toMatchObject({ door: home });
        expect(check.stand({ camp: 'forest', house: good, shop: { x: -30, y: 0 } })).toMatchObject({ house: good, stall: HERE });
        // Moved on another camp, the shop stands where this one puts it.
        expect(check.stand({ camp: 'cliff', shop: { x: 1, y: 0 } }).stall).toEqual(HERE);
    });

    it('the shop is never put in the house, nor the house on the shop', () => {
        const { check, home } = camp('forest');
        const onHouse = { x: Math.round((home.x - WARES_STALLS.forest.x) / CELL_PX), y: Math.round((home.y - 16 - WARES_STALLS.forest.y) / CELL_PX) };
        expect(check.trouble(HERE, onHouse)).toBe('blocked');
    });

    it('reads a place to the hundredth of a cell, a whole one as it is, and nothing for what moves nothing', () => {
        const whole = { camp: 'forest', house: { x: 2, y: -1 }, shop: { x: 0, y: 32 } };
        expect(readSpots(whole)).toEqual(whole);
        expect(readSpots({ camp: 'forest', house: { x: 2.3, y: -0.07 }, shop: { x: 0.1 + 0.2, y: -1.004 } })).toEqual({ camp: 'forest', house: { x: 2.3, y: -0.07 }, shop: { x: 0.3, y: -1 } });
        for (const house of [{ x: 0, y: 0 }, { x: 0.004, y: -0.004 }, { x: 99, y: 0 }, { x: 32.01, y: 0 }, { x: Number.NaN, y: 1 }, { x: '2', y: 1 }, { x: 1 }]) expect(readSpots({ camp: 'forest', house }), JSON.stringify(house)).toBeUndefined();
        for (const bad of [null, 3, {}, { camp: 'forest' }, { house: { x: 1, y: 1 } }]) expect(readSpots(bad)).toBeUndefined();
    });
});
