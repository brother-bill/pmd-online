import { describe, expect, it } from 'vitest';

import { terrainObstacles } from '../../../../testing/home-zone-maps';
import { mapReachOn, reachGround } from '../../../../testing/station-reach';
import type { DistrictMapData } from '../../../core/scenes/district-kit/district-map';
import { CAMP_IDS, terrainFor, type CampId } from '../../../shared/config/terrain-registry';
import { CELL_PX } from '../../../shared/lib/home-draw/furniture-draw';
import { packHouseFor } from '../config/pack-houses.config';
import { WARES_STALLS, waresStallApproach, waresStallCollider } from '../config/wares-stall';
import { houseModelFootprintPx } from '../lib/house-model-footprint';
import { readSpots } from '../lib/camp-spots';
import { HOUSES } from '../../../shared/config/home/house-registry';
import { CampSpotsCheck } from './camp-spots-check';
import { campWalls } from './camp-walls';
import { fitHouseModel, houseColliderBoxes, scaleHouseModel, type PlotHouse } from './plot-prop-colliders';

type Camp = ReturnType<typeof buildCamp>;
const camps = new Map<CampId, Camp>();

/** One of each camp for the whole file: its check remembers what it has answered, and the tests ask about the same places. */
function camp(id: CampId): Camp {
    const built = camps.get(id) ?? buildCamp(id);
    camps.set(id, built);
    return built;
}

/** The camp as it ships, with the largest house a home grows into. */
function buildCamp(id: CampId, level = 4) {
    const fixture = terrainObstacles(id);
    const stations = fixture.stations!;
    const home = stations.find(({ name }) => name === 'house')!;
    const map = {
        widthPx: fixture.mapWidth, heightPx: fixture.mapHeight, stations,
        anchors: new Map(stations.map(({ name, x, y }) => [name, { x, y }])),
        exits: new Map(fixture.exits!.map(({ name, x, y, w, h }) => [name, { x, y, w, h }])),
    } as unknown as DistrictMapData;
    const walls = campWalls(id) ?? fixture.colliders;
    const full: PlotHouse = { ...HOUSES[0], model: houseModelFootprintPx(packHouseFor(level)!) };
    // At the size it stands on this camp (`PlotScene.fittedHouse`).
    const house = scaleHouseModel(full, fitHouseModel({
        door: { x: home.x, y: home.y }, house: full, spawn: map.anchors.get('spawn')!, exit: map.exits.get('hub'),
        map: { colliders: [...fixture.colliders, waresStallCollider(WARES_STALLS[id])], widthPx: map.widthPx, heightPx: map.heightPx },
        stations: [map.anchors.get('sign')!, WARES_STALLS[id]],
    }));
    return { fixture, map, home: { x: home.x, y: home.y }, house, walls, check: new CampSpotsCheck({ terrain: terrainFor(id), map, home: { x: home.x, y: home.y }, walls, house }) };
}

const HERE = { x: 0, y: 0 };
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
        const { check, fixture, map, home, house, walls } = camp(id);
        const spawn = map.anchors.get('spawn')!;
        const exit = map.exits.get('hub')!;
        const spots = around(9).filter(by => !check.trouble(by, HERE));
        // The camp's own walls are the same for every spot: sampled once, not once a spot.
        const ground = reachGround({ ...fixture, colliders: walls });
        const stall = waresStallCollider(WARES_STALLS[id]);
        const wide = Math.ceil(exit.w / 4);
        const out = Array.from({ length: wide * Math.ceil(exit.h / 4) }, (_, i) => ({ x: exit.x + (i % wide) * 4, y: exit.y + Math.floor(i / wide) * 4 }));
        for (const by of spots) {
            const door = { x: home.x + by.x * CELL_PX, y: home.y + by.y * CELL_PX };
            const reach = mapReachOn(ground, spawn, [...houseColliderBoxes(door, house), stall]);
            const where = `${id} ${by.x},${by.y}`;
            // The reach map's own samples are 2 px apart: a step that touches a rock is found beside it.
            expect([-4, 0, 4].some(dx => reach.standable({ x: door.x + dx, y: door.y + CELL_PX })), `${where}: the step`).toBe(true);
            expect(reach.standable(waresStallApproach(WARES_STALLS[id])), `${where}: the counter`).toBe(true);
            // The body of a walker 12 px off already overlaps it.
            expect(out.some(({ x, y }) => [-12, 0, 12].some(dx => [-24, -12, 0].some(dy => reach.standable({ x: x + dx, y: y + dy })))), `${where}: the road home`).toBe(true);
            const targets = [{ key: 'door', ...door }, { key: 'wares', ...WARES_STALLS[id] }, { key: 'sign', ...map.anchors.get('sign')! }];
            for (const { key } of targets) expect(reach.promptSpot(key, targets), `${where}: ${key} is offered`).not.toBeNull();
        }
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

    it('reads only whole cells, and nothing for what moves nothing', () => {
        expect(readSpots({ camp: 'forest', house: { x: 2, y: -1 }, shop: { x: 0.5, y: 0 } })).toEqual({ camp: 'forest', house: { x: 2, y: -1 } });
        for (const bad of [null, 3, {}, { camp: 'forest' }, { camp: 'forest', house: { x: 0, y: 0 } }, { camp: 'forest', house: { x: 99, y: 0 } }, { house: { x: 1, y: 1 } }]) expect(readSpots(bad)).toBeUndefined();
    });
});
