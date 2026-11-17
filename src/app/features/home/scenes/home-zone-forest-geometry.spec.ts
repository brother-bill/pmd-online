import { describe, expect, it } from 'vitest';
import ENERGETIC_MAP from '../../../../../public/maps/zone-energetic-forest.json';
import OVERGROWN_MAP from '../../../../../public/maps/zone-overgrown-forest.json';
import TRANSFORM_MAP from '../../../../../public/maps/zone-transform-forest.json';
import DEEPGREEN_MAP from '../../../../../public/maps/zone-mt-deepgreen.json';
import ENERGETIC from '../../../../testing/fixtures/zone-energetic-forest-obstacles.json';
import OVERGROWN from '../../../../testing/fixtures/zone-overgrown-forest-obstacles.json';
import TRANSFORM from '../../../../testing/fixtures/zone-transform-forest-obstacles.json';
import DEEPGREEN from '../../../../testing/fixtures/zone-mt-deepgreen-obstacles.json';
import { mapReach } from '../../../../testing/station-reach';
import type { ObstacleFixture } from '../../../../testing/station-reach';
import { BALANCE } from '../../../shared/config/balance.config';
import { getFurnitureDef } from '../../../shared/config/furniture-registry';
import { HOUSES } from '../../../shared/config/home/house-registry';
import { CELL_PX } from '../../../shared/lib/home-draw/furniture-draw';
import { EXTERIOR_ID, exteriorSize, validatePlacement } from '../../../shared/lib/home-layout/placement';
import type { PlacedItem, RoomLayout } from '../../../shared/lib/home-layout/placement';
import { readDistrictMap } from '../../../core/scenes/district-kit/district-map';
import type { MapPoint, MapRect, TiledMapJson } from '../../../core/scenes/district-kit/district-map';
import { blockedYardCells, houseArtBox, houseSolidBox, yardOrigin } from './base-ground';

/**
 * Native paintings, reviewed with collision/house/exit overlays. The first
 * three have enclosed clearings: their eastern road-home strip is on grass,
 * before the tree band, rather than a tunnel through the image's solid edge.
 * Deepgreen uses the lower eastern path. None paints usable water.
 *
 * Transform's central boulder remains solid; the structure stands SOUTH of
 * it. Roof/canopy overhang is not ground (base-ground.ts), so it may obscure
 * that boulder. Final combined screenshot acceptance still checks the art.
 * These are content zones, deliberately independent of TerrainId/registry.
 */
const ZONES = [
    { slug: 'energetic-forest', map: ENERGETIC_MAP, fixture: ENERGETIC,
        width: 480, height: 336, scenery: [{ x: 188, y: 180 }, { x: 300, y: 280 }] },
    { slug: 'overgrown-forest', map: OVERGROWN_MAP, fixture: OVERGROWN,
        width: 480, height: 312, scenery: [{ x: 100, y: 208 }, { x: 376, y: 208 }] },
    { slug: 'transform-forest', map: TRANSFORM_MAP, fixture: TRANSFORM,
        width: 460, height: 309, scenery: [{ x: 224, y: 192 }, { x: 232, y: 120 }] },
    { slug: 'mt-deepgreen', map: DEEPGREEN_MAP, fixture: DEEPGREEN,
        width: 504, height: 336, scenery: [{ x: 320, y: 224 }, { x: 120, y: 264 }] },
] as const;

function marker(fixture: ObstacleFixture, name: string): MapPoint {
    const point = fixture.stations?.find(station => station.name === name);
    if (!point) throw new Error(`${fixture.source}: missing ${name}`);
    return { x: point.x, y: point.y };
}

function overlaps(a: MapRect, b: MapRect): boolean {
    return a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y;
}

describe.each(ZONES)('$slug home geometry', zone => {
    const fixture = zone.fixture as ObstacleFixture;
    const data = readDistrictMap(zone.map as TiledMapJson);
    const spawn = marker(fixture, 'spawn');
    const door = marker(fixture, 'house');
    const reach = mapReach(fixture, spawn);

    it('preserves native dimensions and image, with fixtures matching the shipped geometry', () => {
        expect([data.widthPx, data.heightPx]).toEqual([zone.width, zone.height]);
        expect(data.belowImage).toBe(`feature/zone/${zone.slug}.png`);
        expect(fixture.source).toBe(`public/maps/zone-${zone.slug}.json`);
        expect([fixture.mapWidth, fixture.mapHeight]).toEqual([data.widthPx, data.heightPx]);
        expect(zone.fixture.tileWidth).toBe(data.tileWidth);
        expect(fixture.colliders).toEqual(data.colliders);
        expect(fixture.stations).toEqual(data.stations.map(({ name, x, y }) => ({ name, x, y })));
        expect(fixture.exits).toEqual([...data.exits].map(([name, rect]) => ({ name, ...rect })));
        expect(fixture.stations?.map(station => station.name).sort()).toEqual(['house', 'sign', 'spawn']);
        expect(data.stations.some(station => station.name === 'wares')).toBe(false);
        for (const collider of fixture.colliders) {
            expect(collider.kind).toBe('rect');
            if (collider.kind !== 'rect') continue;
            expect(collider.x).toBeGreaterThanOrEqual(0);
            expect(collider.y).toBeGreaterThanOrEqual(0);
            expect(collider.x + collider.w).toBeLessThanOrEqual(zone.width);
            expect(collider.y + collider.h).toBeLessThanOrEqual(zone.height);
        }
        // The 309px capture retains its final partial collision row.
        if (zone.slug === 'transform-forest') {
            expect([data.tileWidth, data.tileHeight]).toEqual([1, 1]);
            expect(data.colliders.some(c => c.kind === 'rect' && c.y + c.h === 309)).toBe(true);
        }
    });

    it('keeps reviewed rocks, roots and tree bands solid', () => {
        for (const point of zone.scenery) expect(reach.standable(point)).toBe(false);
        expect(reach.standable({ x: 16, y: 16 })).toBe(false);
    });

    it('offers distinct house/sign prompts and a south-side door approach', () => {
        const targets = ['house', 'sign'].map(key => ({ key, ...marker(fixture, key) }));
        const spots = targets.map(target => {
            expect(reach.approach(target).octants.length).toBeGreaterThan(0);
            const spot = reach.promptSpot(target.key, targets);
            expect(spot, target.key).not.toBeNull();
            expect(reach.promptAt(spot!, targets)).toBe(target.key);
            return spot;
        });
        expect(spots[0]).not.toEqual(spots[1]);
        expect(reach.approach(door).octants).toContain('S');
        expect(reach.standable({ x: door.x, y: door.y + CELL_PX })).toBe(true);
    });

    it('arrives on ground with a clear westward entry and an eastward hub walk', () => {
        const exit = fixture.exits?.find(rect => rect.name === 'hub');
        expect(exit).toBeDefined();
        expect(reach.standable(spawn)).toBe(true);
        expect(spawn.x + 8).toBeLessThan(exit!.x);
        expect(reach.walk(spawn, { x: spawn.x - 48, y: spawn.y }).arrived).toBe(true);
        expect(reach.walkInto(spawn, exit!, 'E').arrived).toBe(true);
    });

    it('fits every selectable structure footprint on scenery-free ground', () => {
        for (const house of HOUSES.filter(house => !house.awaitingArt)) {
            const solid = houseSolidBox(door, house);
            // Include the doorway row in the ground test, even though the
            // yard intentionally leaves it walkable rather than solid.
            const footprint = { ...solid, h: solid.h + CELL_PX };
            const art = houseArtBox(door, house);
            for (const rect of [footprint, art]) {
                expect(rect.x, house.id).toBeGreaterThanOrEqual(0);
                expect(rect.y, house.id).toBeGreaterThanOrEqual(0);
                expect(rect.x + rect.w, house.id).toBeLessThanOrEqual(zone.width);
                expect(rect.y + rect.h, house.id).toBeLessThanOrEqual(zone.height);
            }
            for (const collider of fixture.colliders) {
                if (collider.kind === 'rect') expect(overlaps(footprint, collider), house.id).toBe(false);
            }
            const approach = mapReach(fixture, spawn, undefined, [solid]);
            expect(approach.approach(door).octants, house.id).toContain('S');
        }
    });

    it('can fill the tier-1 yard slots with actual outdoor placements', () => {
        const house = HOUSES.find(house => house.id === 'house')!;
        const size = exteriorSize(1);
        const origin = yardOrigin(door, 1);
        const blockedGround = blockedYardCells({ size, origin, door, house,
            colliders: fixture.colliders, mapWidthPx: zone.width, mapHeightPx: zone.height });
        const capacity = BALANCE.homeExteriorSlotsByTier[1];
        expect(size.w * size.h - blockedGround.size).toBeGreaterThanOrEqual(capacity);
        const room: RoomLayout = { id: EXTERIOR_ID, ...size, placed: [] };
        const flower = getFurnitureDef('flowers_town_3')!;
        for (let y = 0; y < size.h && room.placed.length < capacity; y++) {
            for (let x = 0; x < size.w && room.placed.length < capacity; x++) {
                // Usable ground must also be reachable from the road.
                if (!reach.standable({ x: origin.x + (x + 0.5) * CELL_PX,
                    y: origin.y + (y + 0.5) * CELL_PX })) continue;
                const candidate: PlacedItem = { instanceId: `flower-${x}-${y}`,
                    furnitureId: flower.id, layer: flower.layer, x, y, rot: 0 };
                if (validatePlacement({ room, tier: 1, placedInBucket: room.placed.length,
                    blockedGround }, candidate).ok) room.placed.push(candidate);
            }
        }
        expect(room.placed).toHaveLength(capacity);
    });
});
