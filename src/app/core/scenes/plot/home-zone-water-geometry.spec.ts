import { describe, expect, it } from 'vitest';
import SWAMP_MAP from '../../../../../public/maps/zone-peanut-swamp.json';
import RIVER_MAP from '../../../../../public/maps/zone-rub-a-dub-river.json';
import POND_MAP from '../../../../../public/maps/zone-turtleshell-pond.json';
import SWAMP from '../../../../testing/fixtures/zone-peanut-swamp-obstacles.json';
import RIVER from '../../../../testing/fixtures/zone-rub-a-dub-river-obstacles.json';
import POND from '../../../../testing/fixtures/zone-turtleshell-pond-obstacles.json';
import FRAMES from '../../../../testing/fixtures/sprite-frame-sizes.json';
import { mapReach, STATION_RADIUS, type ObstacleFixture } from '../../../../testing/station-reach';
import { rosterBodies, type SpriteFrameSizes } from '../../../../testing/sprite-frames';
import { BALANCE } from '../../../shared/config/balance.config';
import { getFurnitureDef } from '../../../shared/config/furniture-registry';
import { HOUSES, getHouse } from '../../../shared/config/house-registry';
import { CELL_PX } from '../../../shared/lib/home/furniture-draw';
import { EXTERIOR_ID, exteriorSize, validatePlacement, type PlacedItem, type RoomLayout } from '../../../shared/lib/home/placement';
import { readDistrictMap, type MapPoint } from '../district/district-map';
import { blockedYardCells, houseArtBox, houseSolidBox, yardOrigin } from './base-ground';

// These maps deliberately need no TerrainId registration. Integration owns the
// picker/ambience; this guard reads the authored layers and their emitted copies.
type HomeFixture = ObstacleFixture & { tileWidth: number };

const ZONES = [
    {
        slug: 'peanut-swamp', map: SWAMP_MAP, fixture: SWAMP as HomeFixture, width: 528,
        water: [{ x: 272, y: 96 }, { x: 400, y: 224 }, { x: 240, y: 300 }],
        scenery: [{ x: 64, y: 96 }, { x: 480, y: 240 }],
        ground: { x: 244, y: 224 },
    },
    {
        slug: 'rub-a-dub-river', map: RIVER_MAP, fixture: RIVER as HomeFixture, width: 480,
        water: [{ x: 240, y: 224 }, { x: 400, y: 200 }, { x: 352, y: 256 }],
        scenery: [{ x: 312, y: 168 }, { x: 420, y: 312 }],
        ground: { x: 344, y: 296 },
    },
    {
        slug: 'turtleshell-pond', map: POND_MAP, fixture: POND as HomeFixture, width: 480,
        water: [{ x: 136, y: 128 }, { x: 360, y: 216 }, { x: 232, y: 240 }],
        scenery: [{ x: 272, y: 128 }, { x: 432, y: 120 }],
        ground: { x: 240, y: 312 },
    },
] as const;

function marker(fixture: ObstacleFixture, name: string): MapPoint {
    const point = fixture.stations?.find(station => station.name === name);
    if (!point) throw new Error(`${fixture.source}: missing ${name}`);
    return { x: point.x, y: point.y };
}

describe.each(ZONES)('$slug home water geometry', zone => {
    const { fixture } = zone;
    const map = readDistrictMap(zone.map);
    const spawn = marker(fixture, 'spawn');
    const door = marker(fixture, 'house');
    const targets = ['house', 'sign', 'pond'].map(key => ({ key, ...marker(fixture, key) }));

    it('preserves the native painting, Safari layers and emitted fixture geometry', () => {
        expect([map.widthPx, map.heightPx]).toEqual([zone.width, 336]);
        expect(map.belowImage).toBe(`feature/zone/${zone.slug}.png`);
        const homeLayers = ['Below Player', 'obstacles', 'Stations', 'Exits'];
        expect(zone.map.layers.map(layer => layer.name).filter(name => homeLayers.includes(name)))
            .toEqual(homeLayers);
        expect(fixture.source).toBe(`public/maps/zone-${zone.slug}.json`);
        expect([fixture.mapWidth, fixture.mapHeight, fixture.tileWidth]).toEqual([
            map.widthPx, map.heightPx, map.tileWidth,
        ]);
        expect(fixture.colliders).toEqual(map.colliders);
        expect(fixture.stations).toEqual(map.stations.map(({ name, x, y }) => ({ name, x, y })));
        expect(fixture.exits).toEqual([...map.exits].map(([name, rect]) => ({ name, ...rect })));
        expect(map.stations.map(station => station.name))
            .toEqual(expect.arrayContaining(['spawn', 'house', 'sign', 'pond']));
        expect(map.stations.some(station => station.name === 'wares')).toBe(false);
        for (const collider of fixture.colliders) {
            if (collider.kind !== 'rect') throw new Error('Authored mask must emit rectangles');
            expect(collider.x).toBeGreaterThanOrEqual(0);
            expect(collider.y).toBeGreaterThanOrEqual(0);
            expect(collider.x + collider.w).toBeLessThanOrEqual(zone.width);
            expect(collider.y + collider.h).toBeLessThanOrEqual(336);
        }
    });

    it('fits every shipped structure on dry ground including its doorway row', () => {
        for (const house of HOUSES.filter(candidate => !candidate.awaitingArt)) {
            const art = houseArtBox(door, house);
            expect(art.x, house.id).toBeGreaterThanOrEqual(0);
            expect(art.y, house.id).toBeGreaterThanOrEqual(0);
            expect(art.x + art.w, house.id).toBeLessThanOrEqual(map.widthPx);
            expect(art.y + art.h, house.id).toBeLessThanOrEqual(map.heightPx);
            const solid = houseSolidBox(door, house);
            const ground = { ...solid, h: solid.h + CELL_PX };
            for (const collider of fixture.colliders) {
                if (collider.kind !== 'rect') throw new Error('Expected native mask rectangles');
                const overlap = ground.x < collider.x + collider.w &&
                    ground.x + ground.w > collider.x && ground.y < collider.y + collider.h &&
                    ground.y + ground.h > collider.y;
                expect(overlap, `${house.id} ground against ${JSON.stringify(collider)}`).toBe(false);
            }
        }
    });

    describe.each(rosterBodies(FRAMES as SpriteFrameSizes))('$label walker', body => {
        const reach = mapReach(fixture, spawn, body.box);

        it('offers distinct station prompts from dry ground and a southern door approach', () => {
            expect(reach.standable(spawn)).toBe(true);
            for (const target of targets) {
                const spot = reach.promptSpot(target.key, targets);
                expect(spot, target.key).not.toBeNull();
                expect(reach.standable(spot!)).toBe(true);
                expect(reach.promptAt(spot!, targets)).toBe(target.key);
                expect(reach.approach(target).closest).toBeLessThan(STATION_RADIUS);
                for (const other of targets.filter(candidate => candidate.key !== target.key)) {
                    expect(Math.hypot(target.x - other.x, target.y - other.y)).toBeGreaterThanOrEqual(STATION_RADIUS);
                }
            }
            expect(reach.approach(door).octants).toContain('S');
        });

        it('enters the clearing westward and leaves through the hub by holding right', () => {
            const exit = fixture.exits?.find(rect => rect.name === 'hub');
            expect(exit).toBeDefined();
            expect(spawn.x + 8).toBeLessThan(exit!.x);
            expect(reach.walk(spawn, { x: spawn.x - 16, y: spawn.y }).arrived).toBe(true);
            expect(reach.walkInto(spawn, exit!, 'E').arrived).toBe(true);
            expect(reach.standable(zone.ground)).toBe(true);
        });

        it('cannot cross painted water or scenery to manufacture reachability', () => {
            for (const point of [...zone.water, ...zone.scenery]) {
                expect(reach.standable(point), JSON.stringify(point)).toBe(false);
                expect(reach.walk(spawn, point).arrived, JSON.stringify(point)).toBe(false);
            }
        });

        it.each(['tent', 'house'])('has four usable tier-1 yard cells with a %s', houseId => {
            const house = getHouse(houseId)!;
            const size = exteriorSize(1);
            const origin = yardOrigin(door, 1, size);
            const blocked = blockedYardCells({
                size, origin, door, house, colliders: fixture.colliders,
                mapWidthPx: map.widthPx, mapHeightPx: map.heightPx,
            });
            const flower = getFurnitureDef('flowers_town_3')!;
            const room: RoomLayout = { id: EXTERIOR_ID, ...size, placed: [] };
            for (let y = 0; y < size.h; y++) {
                for (let x = 0; x < size.w; x++) {
                    if (!blocked.has(`${x},${y}`) && reach.standable({
                        x: origin.x + (x + 0.5) * CELL_PX - body.box.dx,
                        y: origin.y + (y + 0.5) * CELL_PX - body.box.dy,
                    })) {
                        const candidate: PlacedItem = {
                            instanceId: `flower-${x}-${y}`, furnitureId: flower.id,
                            layer: flower.layer, x, y, rot: 0,
                        };
                        if (validatePlacement({ room, tier: 1, placedInBucket: room.placed.length,
                            blockedGround: blocked }, candidate).ok) room.placed.push(candidate);
                    }
                }
            }
            expect(room.placed.length).toBeGreaterThanOrEqual(BALANCE.homeExteriorSlotsByTier[1]);
        });
    });
});

// The river's southwest ledge is painted grass, but has no bridge to the
// home bank. Flood reach must never quietly connect it across the river.
it('keeps the river home bank separate from the unbridged southwest grass', () => {
    const reach = mapReach(RIVER as ObstacleFixture, marker(RIVER as ObstacleFixture, 'spawn'));
    expect(reach.standable({ x: 80, y: 200 })).toBe(false);
    expect(reach.walk(marker(RIVER as ObstacleFixture, 'spawn'), { x: 80, y: 200 }).arrived).toBe(false);
});
