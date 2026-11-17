import { describe, expect, it } from 'vitest';
import MAP from '../../../../../public/maps/zone-frigid-cavern.json';
import GROUND from '../../../../testing/fixtures/zone-frigid-cavern-obstacles.json';
import FRAMES from '../../../../testing/fixtures/sprite-frame-sizes.json';
import { mapReach, STATION_RADIUS } from '../../../../testing/station-reach';
import type { ObstacleFixture } from '../../../../testing/station-reach';
import { rosterBodies, type SpriteFrameSizes } from '../../../../testing/sprite-frames';
import { BALANCE } from '../../../shared/config/balance.config';
import { getFurnitureDef } from '../../../shared/config/furniture-registry';
import { getHouse } from '../../../shared/config/home/house-registry';
import { CELL_PX } from '../../../shared/lib/home-draw/furniture-draw';
import { EXTERIOR_ID, exteriorSize, validatePlacement, type PlacedItem, type RoomLayout } from '../../../shared/lib/home-layout/placement';
import { edgeFacing, readDistrictMap } from '../../../core/scenes/district-kit/district-map';
import type { TiledMapJson } from '../../../core/scenes/district-kit/district-map';
import { blockedYardCells, houseArtBox, houseSolidBox, yardOrigin } from './base-ground';

/** Native 480×360 ice basin: the upper ice wall/stairs and side cliffs are
 * solid; the central snow plaza and southern clearing remain connected. */
describe('frigid-cavern home geometry', () => {
    const ground = GROUND as ObstacleFixture;
    const data = readDistrictMap(MAP as TiledMapJson);
    const station = (name: string) => {
        const point = ground.stations?.find(entry => entry.name === name);
        if (!point) throw new Error(`frigid-cavern is missing ${name}`);
        return { x: point.x, y: point.y };
    };
    const spawn = station('spawn');
    const door = station('house');
    const reach = mapReach(ground, spawn);

    it('preserves native painting dimensions, path and emitted collision truth', () => {
        expect([data.widthPx, data.heightPx]).toEqual([480, 360]);
        expect(data.belowImage).toBe('feature/zone/frigid-cavern.png');
        expect([MAP.tilewidth, MAP.tileheight]).toEqual([8, 8]);
        expect(MAP.layers.filter(layer => layer.type === 'imagelayer')).toHaveLength(1);
        expect(ground.source).toBe('public/maps/zone-frigid-cavern.json');
        expect([ground.mapWidth, ground.mapHeight, GROUND.tileWidth]).toEqual([480, 360, 8]);
        expect(ground.colliders).toEqual(data.colliders);
        expect(ground.stations).toEqual(data.stations.map(({ name, x, y }) => ({ name, x, y })));
        expect(ground.exits).toEqual([...data.exits].map(([name, rect]) => ({ name, ...rect })));
        expect(ground.entrances).toEqual(data.stations
            .filter(point => point.name === 'spawn')
            .map(({ name, x, y }) => ({ name, x, y, into: edgeFacing({ x, y }, 480, 360) }))
            .filter(point => point.into));
        expect(ground.colliders.length).toBeGreaterThan(0);
        for (const collider of ground.colliders) {
            expect(collider.kind).toBe('rect');
            if (collider.kind !== 'rect') continue;
            expect(collider.x).toBeGreaterThanOrEqual(0);
            expect(collider.y).toBeGreaterThanOrEqual(0);
            expect(collider.x + collider.w).toBeLessThanOrEqual(480);
            expect(collider.y + collider.h).toBeLessThanOrEqual(360);
        }
    });

    it('keeps only native home stations and gives the house and sign distinct prompts', () => {
        expect(data.stations.map(point => point.name).sort()).toEqual(['house', 'sign', 'spawn']);
        expect(data.npcs).toEqual([]);
        const targets = ['house', 'sign'].map(key => ({ key, ...station(key) }));
        expect(Math.hypot(targets[0].x - targets[1].x, targets[0].y - targets[1].y))
            .toBeGreaterThanOrEqual(STATION_RADIUS);
        for (const target of targets) {
            expect(reach.approach(target).octants.length, target.key).toBeGreaterThan(0);
            expect(reach.promptSpot(target.key, targets), target.key).not.toBeNull();
        }
        expect(reach.approach(door).octants).toContain('S');
    });

    it('stands on the east arrival and walks west through the snow basin to home', () => {
        expect(reach.standable(spawn)).toBe(true);
        expect(reach.walk(spawn, door).arrived).toBe(true);
        const exit = data.exits.get('hub')!;
        expect(exit).toBeDefined();
        expect([...data.exits.keys()]).toEqual(['hub']);
        expect(spawn.x + 8).toBeLessThan(exit.x);
        expect(spawn.y + 16).toBeGreaterThan(exit.y);
        expect(spawn.y).toBeLessThan(exit.y + exit.h);
        expect(reach.walkInto(spawn, exit, 'E').arrived).toBe(true);
    });

    it('keeps the ice wall, cliff banks and isolated ice rocks impassable', () => {
        for (const point of [
            { x: 240, y: 40 },  // upper ice wall and stair shelves
            { x: 40, y: 300 },  // west cliff bank
            { x: 440, y: 300 }, // east cliff bank
            { x: 96, y: 180 },  // west ice boulder
            { x: 388, y: 284 }, // southern east ice boulder
        ]) expect(reach.standable(point), `${point.x},${point.y}`).toBe(false);
    });

    it.each(rosterBodies(FRAMES as SpriteFrameSizes))('$label retains physical house, room return, prompts and east road', body => {
        const exit = data.exits.get('hub')!;
        const porch = { x: door.x, y: door.y + CELL_PX };
        const targets = ['house', 'sign'].map(key => ({ key, ...station(key) }));
        for (const id of ['tent', 'house']) {
            const house = getHouse(id)!;
            const bodyReach = mapReach(ground, spawn, body.box, [houseSolidBox(door, house)]);
            expect(body.box.dy).toBe(8);
            expect(bodyReach.standable(spawn), id).toBe(true);
            expect(bodyReach.walk(spawn, { x: spawn.x - 16, y: spawn.y }).arrived, id).toBe(true);
            // The old direct diagonal walked through the unmodelled house.
            // Real native snow permits a route around its eastern side.
            let position = spawn;
            const route = [{ x: 296, y: spawn.y }, { x: 296, y: door.y + 8 }, porch];
            for (const target of route) {
                const leg = bodyReach.walk(position, target);
                expect(leg.arrived, `${id} to ${target.x},${target.y}`).toBe(true);
                position = leg.end;
            }
            // Plot's actual room-return position is door.y +16, with a16px
            // body shifted down8px. It must fit native world bounds as well
            // as the flood: the former330px door failed this at y346.
            expect(porch.y + body.box.dy + body.box.halfHeight).toBeLessThanOrEqual(360);
            expect(bodyReach.standable(porch), id).toBe(true);
            expect(bodyReach.approach(door).octants, id).toContain('S');
            expect(bodyReach.standable({ x: door.x, y: door.y - 24 }), id).toBe(false);
            for (const target of targets) {
                const spot = bodyReach.promptSpot(target.key, targets);
                expect(spot, `${id} ${target.key}`).not.toBeNull();
                if (spot) expect(bodyReach.promptAt(spot, targets)).toBe(target.key);
            }
            // Starting at the real room-return porch, walk back around the
            // physical house and then hold right into the actual hub strip.
            position = porch;
            for (const target of [{ x: 296, y: door.y + 8 }, { x: 296, y: spawn.y }, spawn]) {
                const leg = bodyReach.walk(position, target);
                expect(leg.arrived, `${id} return via ${target.x},${target.y}`).toBe(true);
                position = leg.end;
            }
            expect(bodyReach.walkInto(position, exit, 'E').arrived, id).toBe(true);
            for (const point of [{ x: 240, y: 40 }, { x: 40, y: 300 }, { x: 440, y: 300 },
                { x: 96, y: 180 }, { x: 388, y: 284 }]) {
                expect(bodyReach.standable(point), `${id} ${point.x},${point.y}`).toBe(false);
            }

            const size = exteriorSize(1), origin = yardOrigin(door, 1);
            const blocked = blockedYardCells({ size, origin, door, house,
                colliders: ground.colliders, mapWidthPx: 480, mapHeightPx: 360 });
            const flower = getFurnitureDef('flowers_town_3')!;
            const room: RoomLayout = { id: EXTERIOR_ID, ...size, placed: [] };
            for (let y = 0; y < size.h; y++) for (let x = 0; x < size.w; x++) {
                if (blocked.has(`${x},${y}`) || !bodyReach.standable({
                    x: origin.x + (x + 0.5) * CELL_PX - body.box.dx,
                    y: origin.y + (y + 0.5) * CELL_PX - body.box.dy,
                })) continue;
                const candidate: PlacedItem = { instanceId: `flower-${x}-${y}`, furnitureId: flower.id,
                    layer: flower.layer, x, y, rot: 0 };
                if (validatePlacement({ room, tier: 1, placedInBucket: room.placed.length,
                    blockedGround: blocked }, candidate).ok) room.placed.push(candidate);
            }
            expect(room.placed.length, id).toBe(BALANCE.homeExteriorSlotsByTier[1]);
        }
    });

    it('fits tier-one yard ground and full tent and house art inside the native snow clearing', () => {
        const size = exteriorSize(1);
        const blocked = blockedYardCells({
            size, origin: yardOrigin(door, 1), door, house: getHouse('house')!,
            colliders: ground.colliders, mapWidthPx: 480, mapHeightPx: 360,
        });
        expect(size.w * size.h - blocked.size).toBeGreaterThanOrEqual(
            BALANCE.homeExteriorSlotsByTier[1],
        );
        for (const id of ['tent', 'house']) {
            const box = houseArtBox(door, getHouse(id)!);
            expect(box.x).toBeGreaterThanOrEqual(0);
            expect(box.y).toBeGreaterThanOrEqual(0);
            expect(box.x + box.w).toBeLessThanOrEqual(480);
            expect(box.y + box.h).toBeLessThanOrEqual(360);
            for (const collider of ground.colliders) {
                if (collider.kind !== 'rect') throw new Error('Expected authored mask rectangles');
                const overlap = box.x < collider.x + collider.w && box.x + box.w > collider.x &&
                    box.y < collider.y + collider.h && box.y + box.h > collider.y;
                expect(overlap, `${id} against ${JSON.stringify(collider)}`).toBe(false);
            }
        }
    });
});
