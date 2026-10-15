import { describe, expect, it } from 'vitest';
import MAP from '../../../../../public/maps/zone-sky-blue-plains.json';
import GROUND from '../../../../testing/fixtures/zone-sky-blue-plains-obstacles.json';
import FRAMES from '../../../../testing/fixtures/sprite-frame-sizes.json';
import { mapReach, STATION_RADIUS } from '../../../../testing/station-reach';
import type { ObstacleFixture } from '../../../../testing/station-reach';
import { rosterBodies, type SpriteFrameSizes } from '../../../../testing/sprite-frames';
import { BALANCE } from '../../../shared/config/balance.config';
import { getFurnitureDef } from '../../../shared/config/furniture-registry';
import { getHouse } from '../../../shared/config/house-registry';
import { CELL_PX } from '../../../shared/lib/home/furniture-draw';
import { EXTERIOR_ID, exteriorSize, validatePlacement } from '../../../shared/lib/home/placement';
import type { PlacedItem, RoomLayout } from '../../../shared/lib/home/placement';
import { edgeFacing, readDistrictMap } from '../district/district-map';
import type { MapPoint, MapRect, TiledMapJson } from '../district/district-map';
import { blockedYardCells, houseArtBox, houseSolidBox, yardOrigin } from './base-ground';

// The native painting is a grass bowl around a central tree, with cliff faces
// along the north and side edges and rocky foreground corners. Those remain
// solid; only the broad grass clearing is ground.
const WIDTH = 456;
const HEIGHT = 336;
const fixture = GROUND as ObstacleFixture & { tileWidth: number };
const data = readDistrictMap(MAP as TiledMapJson);
const marker = (name: string): MapPoint => {
    const point = fixture.stations?.find(station => station.name === name);
    if (!point) throw new Error(`${fixture.source}: missing ${name}`);
    return { x: point.x, y: point.y };
};
const spawn = marker('spawn');
const door = marker('house');
const reach = mapReach(fixture, spawn);
function overlaps(a: MapRect, b: MapRect): boolean {
    return a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y;
}

describe('sky-blue-plains native home geometry', () => {
    it('preserves the native art bounds, CDN image key and emitted obstacle truth', () => {
        expect([data.widthPx, data.heightPx]).toEqual([WIDTH, HEIGHT]);
        expect(data.belowImage).toBe('feature/zone/sky-blue-plains.png');
        expect([MAP.tilewidth, MAP.tileheight]).toEqual([8, 8]);
        expect(MAP.layers.filter(layer => layer.type === 'imagelayer')).toHaveLength(1);
        expect(fixture.source).toBe('public/maps/zone-sky-blue-plains.json');
        expect([fixture.mapWidth, fixture.mapHeight, fixture.tileWidth]).toEqual([WIDTH, HEIGHT, data.tileWidth]);
        expect(fixture.colliders).toEqual(data.colliders);
        expect(fixture.stations).toEqual(data.stations.map(({ name, x, y }) => ({ name, x, y })));
        expect(fixture.exits).toEqual([...data.exits].map(([name, rect]) => ({ name, ...rect })));
        expect(fixture.entrances).toEqual(data.stations.filter(point => point.name === 'spawn')
            .map(({ name, x, y }) => ({ name, x, y, into: edgeFacing({ x, y }, WIDTH, HEIGHT) }))
            .filter(point => point.into));
        expect(fixture.colliders.length).toBeGreaterThan(0);
        for (const collider of fixture.colliders) {
            expect(collider.kind).toBe('rect');
            if (collider.kind !== 'rect') continue;
            expect(collider.x).toBeGreaterThanOrEqual(0);
            expect(collider.y).toBeGreaterThanOrEqual(0);
            expect(collider.x + collider.w).toBeLessThanOrEqual(WIDTH);
            expect(collider.y + collider.h).toBeLessThanOrEqual(HEIGHT);
        }
    });

    it('keeps the home station set and provides distinct usable prompts', () => {
        expect(data.stations.map(point => point.name).sort()).toEqual(['house', 'sign', 'spawn']);
        expect(data.npcs).toEqual([]);
        const targets = ['house', 'sign'].map(key => ({ key, ...marker(key) }));
        expect(Math.hypot(targets[0].x - targets[1].x, targets[0].y - targets[1].y))
            .toBeGreaterThanOrEqual(STATION_RADIUS);
        for (const target of targets) {
            expect(reach.approach(target).octants.length, target.key).toBeGreaterThan(0);
            expect(reach.promptSpot(target.key, targets), target.key).not.toBeNull();
        }
    });

    it('keeps cliff, central tree and rocky foreground scenery solid', () => {
        for (const point of [{ x: 220, y: 28 }, { x: 205, y: 200 }, { x: 84, y: 308 }, { x: 320, y: 308 }]) {
            expect(reach.standable(point), `${point.x},${point.y}`).toBe(false);
        }
    });

    it.each(rosterBodies(FRAMES as SpriteFrameSizes))('$label can arrive, use both stations and leave east to Hub', body => {
        const sizedReach = mapReach(fixture, spawn, body.box);
        expect(sizedReach.standable(spawn)).toBe(true);
        for (const name of ['house', 'sign']) expect(sizedReach.approach(marker(name)).octants.length).toBeGreaterThan(0);
        const exit = data.exits.get('hub')!;
        expect(exit).toBeDefined();
        expect(spawn.x + 8).toBeLessThan(exit.x);
        expect(spawn.y).toBeGreaterThan(exit.y);
        expect(spawn.y).toBeLessThan(exit.y + exit.h);
        for (let x = spawn.x; x < exit.x - 8; x += 2) {
            expect(sizedReach.standable({ x, y: spawn.y }), `${body.label} road at ${x}`).toBe(true);
        }
        expect(sizedReach.walkInto(spawn, exit, 'E').arrived).toBe(true);
        expect(sizedReach.standable({ x: exit.x + exit.w, y: spawn.y })).toBe(false);
    });

    it('fits the real house, clears its south door and supplies every tier-1 yard slot', () => {
        const house = getHouse('house')!;
        const solid = houseSolidBox(door, house);
        const art = houseArtBox(door, house);
        for (const box of [solid, art]) {
            expect(box.x).toBeGreaterThanOrEqual(0);
            expect(box.y).toBeGreaterThanOrEqual(0);
            expect(box.x + box.w).toBeLessThanOrEqual(WIDTH);
            expect(box.y + box.h).toBeLessThanOrEqual(HEIGHT);
        }
        for (const collider of fixture.colliders) {
            if (collider.kind === 'rect') expect(overlaps(art, collider), JSON.stringify(collider)).toBe(false);
        }
        expect(reach.approach(door).octants).toContain('S');
        const size = exteriorSize(1);
        const origin = yardOrigin(door, 1);
        const blockedGround = blockedYardCells({ size, origin, door, house, colliders: fixture.colliders,
            mapWidthPx: WIDTH, mapHeightPx: HEIGHT });
        const capacity = BALANCE.homeExteriorSlotsByTier[1];
        expect(size.w * size.h - blockedGround.size).toBeGreaterThanOrEqual(capacity);

        const room: RoomLayout = { id: EXTERIOR_ID, ...size, placed: [] };
        const flower = getFurnitureDef('flowers_town_3')!;
        for (let y = 0; y < size.h && room.placed.length < capacity; y++) {
            for (let x = 0; x < size.w && room.placed.length < capacity; x++) {
                const position = { x: origin.x + (x + 0.5) * CELL_PX, y: origin.y + (y + 0.5) * CELL_PX };
                if (!reach.standable(position)) continue;
                const candidate: PlacedItem = { instanceId: `flower-${x}-${y}`, furnitureId: flower.id,
                    layer: flower.layer, x, y, rot: 0 };
                if (validatePlacement({ room, tier: 1, placedInBucket: room.placed.length, blockedGround }, candidate).ok) {
                    room.placed.push(candidate);
                }
            }
        }
        expect(room.placed).toHaveLength(capacity);
    });
});
