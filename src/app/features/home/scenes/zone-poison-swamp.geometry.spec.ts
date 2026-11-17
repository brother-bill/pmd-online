import { describe, expect, it } from 'vitest';
import MAP from '../../../../../public/maps/zone-poison-swamp.json';
import FIXTURE from '../../../../testing/fixtures/zone-poison-swamp-obstacles.json';
import FRAMES from '../../../../testing/fixtures/sprite-frame-sizes.json';
import { mapReach, STATION_RADIUS, type ObstacleFixture } from '../../../../testing/station-reach';
import { rosterBodies, type SpriteFrameSizes } from '../../../../testing/sprite-frames';
import { BALANCE } from '../../../shared/config/balance.config';
import { getFurnitureDef } from '../../../shared/config/furniture-registry';
import { HOUSES, getHouse } from '../../../shared/config/home/house-registry';
import { CELL_PX } from '../../../shared/lib/home-draw/furniture-draw';
import { EXTERIOR_ID, exteriorSize, validatePlacement, type PlacedItem, type RoomLayout } from '../../../shared/lib/home-layout/placement';
import { readDistrictMap, type MapRect } from '../../../core/scenes/district-kit/district-map';
import { blockedYardCells, houseArtBox, houseSolidBox, yardOrigin } from './base-ground';

const fixture = FIXTURE as ObstacleFixture;
const map = readDistrictMap(MAP);
const marker = (name: string) => {
    const point = fixture.stations?.find(station => station.name === name);
    if (!point) throw new Error(`poison-swamp: missing ${name}`);
    return { x: point.x, y: point.y };
};
const spawn = marker('spawn'), door = marker('house');
const targets = ['house', 'sign'].map(key => ({ key, ...marker(key) }));
const overlaps = (a: MapRect, b: MapRect) =>
    a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y;
const scenery = [{ x: 224, y: 96 }, { x: 208, y: 152 }, { x: 24, y: 160 }, { x: 416, y: 160 }, { x: 248, y: 216 }, { x: 416, y: 312 }];

// Native collision is independently emitted from this exact authored map.
// Roof overhang is allowed (the established Transform policy); actual house
// ground is solid in the reach oracle and every art rectangle stays on canvas.
describe('poison-swamp native fallback home', () => {
    it('preserves native dimensions, image identity and the actual emitted geometry', () => {
        expect([map.widthPx, map.heightPx]).toEqual([456, 336]);
        expect(map.belowImage).toBe('feature/zone/poison-swamp.png');
        expect(fixture.source).toBe('public/maps/zone-poison-swamp.json');
        expect([fixture.mapWidth, fixture.mapHeight, FIXTURE.tileWidth]).toEqual([456, 336, map.tileWidth]);
        expect(fixture.colliders).toEqual(map.colliders);
        expect(fixture.stations).toEqual(map.stations.map(({ name, x, y }) => ({ name, x, y })));
        expect(fixture.exits).toEqual([...map.exits].map(([name, rect]) => ({ name, ...rect })));
        expect(map.stations.map(point => point.name)).toEqual(['spawn', 'house', 'sign']);
        expect([...map.exits.keys()]).toEqual(['hub']);
        expect(map.groundSurfaces).toEqual([]);
        expect(map.npcs).toEqual([]);
    });

    it('keeps each shipped structure on canvas and its real ground off the protected painting', () => {
        for (const house of HOUSES) {
            const art = houseArtBox(door, house), solid = houseSolidBox(door, house);
            expect(art.x, house.id).toBeGreaterThanOrEqual(0);
            expect(art.y, house.id).toBeGreaterThanOrEqual(0);
            expect(art.x + art.w, house.id).toBeLessThanOrEqual(456);
            expect(art.y + art.h, house.id).toBeLessThanOrEqual(336);
            for (const collider of fixture.colliders) {
                expect(collider.kind).toBe('rect');
                if (collider.kind === 'rect') expect(overlaps(solid, collider), house.id).toBe(false);
            }
        }
    });

    describe.each(rosterBodies(FRAMES as SpriteFrameSizes))('$label', body => {
        const house = getHouse('house')!;
        const reach = mapReach(fixture, spawn, body.box, [houseSolidBox(door, house)]);

        it('admits a real body, enters west, and leaves by the right-side internal road strip', () => {
            expect(body.box.dy).toBe(8);
            expect(reach.standable(spawn)).toBe(true);
            expect(reach.walk(spawn, { x: spawn.x - 32, y: spawn.y }).arrived).toBe(true);
            const exit = map.exits.get('hub')!;
            expect(exit.x).toBeGreaterThan(456 / 2);
            expect(spawn.x + 8).toBeLessThan(exit.x);
            expect(reach.walkInto(spawn, exit, 'E').arrived).toBe(true);
            // The trigger must genuinely be accessible: a wall immediately
            // before it prevents the same physical walk rather than passing
            // because the trigger exists or the body starts inside it.
            const blocked = mapReach(fixture, spawn, body.box, [houseSolidBox(door, house),
                { x: exit.x - 8, y: exit.y, w: 8, h: exit.h }]);
            expect(blocked.walkInto(spawn, exit, 'E').arrived).toBe(false);
        });

        it('retains separate reachable prompts and the actual south-side house approach', () => {
            expect(Math.hypot(targets[0].x - targets[1].x, targets[0].y - targets[1].y))
                .toBeGreaterThanOrEqual(STATION_RADIUS);
            expect(reach.approach(door).octants).toContain('S');
            expect(reach.standable({ x: door.x, y: door.y + 16 })).toBe(true);
            for (const target of targets) {
                const spot = reach.promptSpot(target.key, targets);
                expect(spot, target.key).not.toBeNull();
                if (spot) expect(reach.promptAt(spot, targets)).toBe(target.key);
            }
        });

        it('blocks native scenery instead of routing through it', () => {
            for (const point of scenery) {
                expect(reach.standable(point), JSON.stringify(point)).toBe(false);
                expect(reach.walk(spawn, point).arrived, JSON.stringify(point)).toBe(false);
            }
            for (const point of [{ x: 120, y: 144 }, { x: 352, y: 192 }]) expect(reach.standable(point), JSON.stringify(point)).toBe(true);
        });

        it.each(['tent', 'house'])('places the real tier-1 allowance on reachable %s yard ground', id => {
            const structure = getHouse(id)!;
            const yardReach = mapReach(fixture, spawn, body.box, [houseSolidBox(door, structure)]);
            const size = exteriorSize(1), origin = yardOrigin(door, 1, size);
            const blocked = blockedYardCells({ size, origin, door, house: structure,
                colliders: fixture.colliders, mapWidthPx: 456, mapHeightPx: 336 });
            const flower = getFurnitureDef('flowers_town_3')!;
            const room: RoomLayout = { id: EXTERIOR_ID, ...size, placed: [] };
            for (let y = 0; y < size.h; y++) for (let x = 0; x < size.w; x++) {
                if (blocked.has(`${x},${y}`) || !yardReach.standable({
                    x: origin.x + (x + 0.5) * CELL_PX - body.box.dx,
                    y: origin.y + (y + 0.5) * CELL_PX - body.box.dy,
                })) continue;
                const candidate: PlacedItem = { instanceId: `flower-${x}-${y}`, furnitureId: flower.id,
                    layer: flower.layer, x, y, rot: 0 };
                if (validatePlacement({ room, tier: 1, placedInBucket: room.placed.length,
                    blockedGround: blocked }, candidate).ok) room.placed.push(candidate);
            }
            expect(room.placed.length).toBeGreaterThanOrEqual(BALANCE.homeExteriorSlotsByTier[1]);
        });
    });
});
