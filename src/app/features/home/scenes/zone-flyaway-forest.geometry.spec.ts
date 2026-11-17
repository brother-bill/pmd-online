import { describe, expect, it } from 'vitest';
import MAP from '../../../../../public/maps/zone-flyaway-forest.json';
import FIXTURE from '../../../../testing/fixtures/zone-flyaway-forest-obstacles.json';
import FRAMES from '../../../../testing/fixtures/sprite-frame-sizes.json';
import { mapReach, type ObstacleFixture } from '../../../../testing/station-reach';
import { rosterBodies, type SpriteFrameSizes } from '../../../../testing/sprite-frames';
import { BALANCE } from '../../../shared/config/balance.config';
import { getFurnitureDef } from '../../../shared/config/furniture-registry';
import { HOUSES, getHouse } from '../../../shared/config/home/house-registry';
import { CELL_PX } from '../../../shared/lib/home-draw/furniture-draw';
import { EXTERIOR_ID, exteriorSize, validatePlacement, type PlacedItem, type RoomLayout } from '../../../shared/lib/home-layout/placement';
import { readDistrictMap, type MapPoint, type MapRect } from '../../../core/scenes/district-kit/district-map';
import { blockedYardCells, houseArtBox, houseSolidBox, yardOrigin } from './base-ground';

// Only the lower TOP terrace of the main stump is ground. Neither ladder is
// a second-level transition; the upper stump and detached stumps stay closed.
const fixture = FIXTURE as ObstacleFixture;
const data = readDistrictMap(MAP);
function marker(name: string): MapPoint {
    const station = fixture.stations?.find(candidate => candidate.name === name);
    if (!station) throw new Error(`Missing Flyaway Forest station: ${name}`);
    return { x: station.x, y: station.y };
}
const spawn = marker('spawn');
const door = marker('house');
const targets = ['house', 'sign'].map(key => ({ key, ...marker(key) }));
const hazards = [
    { x: 16, y: 144 }, // Blue sky west of the main platform.
    { x: 424, y: 144 }, // Blue sky east of the main platform.
    { x: 224, y: 64 }, // Raised stump top: no single-level route onto it.
    { x: 176, y: 136 }, // Raised stump's vertical wall.
    { x: 224, y: 144 }, // Ladder on that wall, not flat ground.
    { x: 224, y: 272 }, // Front ladder / outer cliff, below the terrace.
    { x: 64, y: 256 }, // Detached southwest stump.
    { x: 384, y: 256 }, // Detached southeast stump.
];
function overlaps(a: MapRect, b: MapRect): boolean {
    return a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y;
}

describe('Flyaway Forest native home geometry', () => {
    it('preserves the 456x312 painting and derives the fixture from actual map layers', () => {
        expect([data.widthPx, data.heightPx, data.tileWidth, data.tileHeight]).toEqual([456, 312, 8, 8]);
        expect(data.belowImage).toBe('feature/zone/flyaway-forest.png');
        expect(MAP.layers.map(layer => layer.name)).toEqual(['Below Player', 'obstacles', 'Stations', 'Exits']);
        expect(fixture.source).toBe('public/maps/zone-flyaway-forest.json');
        expect([fixture.mapWidth, fixture.mapHeight, FIXTURE.tileWidth]).toEqual([456, 312, 8]);
        expect(fixture.colliders).toEqual(data.colliders);
        expect(fixture.stations).toEqual(data.stations.map(({ name, x, y }) => ({ name, x, y })));
        expect(fixture.exits).toEqual([...data.exits].map(([name, rect]) => ({ name, ...rect })));
        expect(data.stations.map(station => station.name).sort()).toEqual(['house', 'sign', 'spawn']);
        expect(data.groundSurfaces).toEqual([]);
        for (const collider of fixture.colliders) {
            expect(collider.kind).toBe('rect');
            if (collider.kind !== 'rect') continue;
            expect(collider.x).toBeGreaterThanOrEqual(0);
            expect(collider.y).toBeGreaterThanOrEqual(0);
            expect(collider.x + collider.w).toBeLessThanOrEqual(456);
            expect(collider.y + collider.h).toBeLessThanOrEqual(312);
        }
    });

    it('fits every shipped solid footprint and its doorway row on the lower terrace', () => {
        for (const house of HOUSES.filter(candidate => !candidate.awaitingArt)) {
            const solid = houseSolidBox(door, house);
            const footprint = { ...solid, h: solid.h + CELL_PX };
            const art = houseArtBox(door, house);
            for (const rect of [footprint, art]) {
                expect(rect.x, house.id).toBeGreaterThanOrEqual(0);
                expect(rect.y, house.id).toBeGreaterThanOrEqual(0);
                expect(rect.x + rect.w, house.id).toBeLessThanOrEqual(456);
                expect(rect.y + rect.h, house.id).toBeLessThanOrEqual(312);
            }
            // Roof overhang may cover the raised stump visually; it does not
            // make that stump walkable. The actual solid base must clear it.
            for (const collider of fixture.colliders) {
                if (collider.kind === 'rect') expect(overlaps(footprint, collider), house.id).toBe(false);
            }
        }
    });

    describe.each(rosterBodies(FRAMES as SpriteFrameSizes))('$label walker', body => {
        const reach = mapReach(fixture, spawn, body.box);

        it('has distinct real house/sign prompts and a south-side doorway', () => {
            const spots = targets.map(target => {
                const spot = reach.promptSpot(target.key, targets);
                expect(spot, target.key).not.toBeNull();
                expect(reach.standable(spot!)).toBe(true);
                expect(reach.promptAt(spot!, targets)).toBe(target.key);
                return spot;
            });
            expect(spots[0]).not.toEqual(spots[1]);
            expect(reach.approach(door).octants).toContain('S');
            const returned = { x: door.x, y: door.y + CELL_PX };
            expect(reach.standable(returned)).toBe(true);
            for (const house of HOUSES.filter(candidate => !candidate.awaitingArt)) {
                const occupied = mapReach(fixture, spawn, body.box, [houseSolidBox(door, house)]);
                expect(occupied.approach(door).octants, house.id).toContain('S');
                expect(occupied.standable(returned), house.id).toBe(true);
                const returnedBody = {
                    x: returned.x + body.box.dx - body.box.halfWidth,
                    y: returned.y + body.box.dy - body.box.halfHeight,
                    w: body.box.halfWidth * 2, h: body.box.halfHeight * 2,
                };
                expect(returnedBody.x, house.id).toBeGreaterThanOrEqual(0);
                expect(returnedBody.y, house.id).toBeGreaterThanOrEqual(0);
                expect(returnedBody.x + returnedBody.w, house.id).toBeLessThanOrEqual(456);
                expect(returnedBody.y + returnedBody.h, house.id).toBeLessThanOrEqual(312);
                expect(overlaps(returnedBody, houseSolidBox(door, house)), house.id).toBe(false);
                for (const collider of fixture.colliders) {
                    if (collider.kind === 'rect') expect(overlaps(returnedBody, collider), house.id).toBe(false);
                }
                // Leave the actual room return by the front terrace, then
                // around the east side of the mounted house to the road.
                const front = { x: door.x, y: 212 };
                const east = { x: 280, y: 212 };
                const road = { x: 280, y: spawn.y };
                expect(occupied.walk(returned, front).arrived, house.id).toBe(true);
                expect(occupied.walk(front, east).arrived, house.id).toBe(true);
                expect(occupied.walk(east, road).arrived, house.id).toBe(true);
                expect(occupied.walk(road, spawn).arrived, house.id).toBe(true);
                expect(occupied.promptSpot('house', targets), house.id).not.toBeNull();
                expect(occupied.promptSpot('sign', targets), house.id).not.toBeNull();
            }
        });

        it('spawns on the same terrace and walks east to the internal road before the cliff', () => {
            const exit = fixture.exits?.find(candidate => candidate.name === 'hub');
            expect(exit).toEqual({ name: 'hub', x: 328, y: 184, w: 8, h: 16 });
            expect(reach.standable(spawn)).toBe(true);
            expect(spawn.x + 8).toBeLessThan(exit!.x);
            expect(reach.walk(spawn, { x: spawn.x - 16, y: spawn.y }).arrived).toBe(true);
            expect(reach.walkInto(spawn, exit!, 'E').arrived).toBe(true);
            for (const house of HOUSES.filter(candidate => !candidate.awaitingArt)) {
                const occupied = mapReach(fixture, spawn, body.box, [houseSolidBox(door, house)]);
                // Keep every full body position before the trigger on the
                // connected terrace; early partial overlap alone is weaker.
                for (let x = spawn.x; x < exit!.x; x += 2) {
                    expect(occupied.standable({ x, y: spawn.y }), `${house.id} road ${x}`).toBe(true);
                }
                expect(occupied.standable({ x: exit!.x + exit!.w, y: spawn.y }), house.id).toBe(false);
                expect(occupied.walkInto(spawn, exit!, 'E').arrived, house.id).toBe(true);
            }
        });

        it('never uses sky, vertical walls, ladders or detached platforms as a route', () => {
            for (const point of hazards) {
                expect(reach.standable(point), JSON.stringify(point)).toBe(false);
                expect(reach.walk(spawn, point).arrived, JSON.stringify(point)).toBe(false);
            }
        });

        it.each(['tent', 'house'])('can fill the tier-1 yard slots beside the %s', houseId => {
            const house = getHouse(houseId)!;
            const size = exteriorSize(1);
            const origin = yardOrigin(door, 1);
            const blocked = blockedYardCells({ size, origin, door, house,
                colliders: fixture.colliders, mapWidthPx: 456, mapHeightPx: 312 });
            const occupied = mapReach(fixture, spawn, body.box, [houseSolidBox(door, house)]);
            const flower = getFurnitureDef('flowers_town_3')!;
            const room: RoomLayout = { id: EXTERIOR_ID, ...size, placed: [] };
            const capacity = BALANCE.homeExteriorSlotsByTier[1];
            for (let y = 0; y < size.h && room.placed.length < capacity; y++) {
                for (let x = 0; x < size.w && room.placed.length < capacity; x++) {
                    if (!occupied.standable({ x: origin.x + (x + 0.5) * CELL_PX - body.box.dx,
                        y: origin.y + (y + 0.5) * CELL_PX - body.box.dy })) continue;
                    const candidate: PlacedItem = { instanceId: `flower-${x}-${y}`,
                        furnitureId: flower.id, layer: flower.layer, x, y, rot: 0 };
                    if (validatePlacement({ room, tier: 1, placedInBucket: room.placed.length,
                        blockedGround: blocked }, candidate).ok) room.placed.push(candidate);
                }
            }
            expect(room.placed).toHaveLength(capacity);
        });
    });
});
