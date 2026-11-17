import { describe, expect, it } from 'vitest';
import MAP from '../../../../../public/maps/zone-magnetic-quarry.json';
import FIXTURE from '../../../../testing/fixtures/zone-magnetic-quarry-obstacles.json';
import FRAMES from '../../../../testing/fixtures/sprite-frame-sizes.json';
import { mapReach, type ObstacleFixture } from '../../../../testing/station-reach';
import { rosterBodies, type SpriteFrameSizes } from '../../../../testing/sprite-frames';
import { BALANCE } from '../../../shared/config/balance.config';
import { getFurnitureDef } from '../../../shared/config/furniture-registry';
import { HOUSES } from '../../../shared/config/home/house-registry';
import { CELL_PX } from '../../../shared/lib/home-draw/furniture-draw';
import { EXTERIOR_ID, exteriorSize, validatePlacement, type PlacedItem, type RoomLayout } from '../../../shared/lib/home-layout/placement';
import { readDistrictMap, type MapPoint, type MapRect } from '../../../core/scenes/district-kit/district-map';
import { blockedYardCells, houseArtBox, houseSolidBox, yardOrigin } from './base-ground';

const fixture = FIXTURE as ObstacleFixture;
const data = readDistrictMap(MAP);
function station(name: string): MapPoint {
    const point = fixture.stations?.find(row => row.name === name);
    if (!point) throw new Error(`Missing ${name}`);
    return { x: point.x, y: point.y };
}
const spawn = station('spawn');
const door = station('house');
const targets = ['house', 'sign'].map(key => ({ key, ...station(key) }));
const house = HOUSES.find(row => row.id === 'house')!;
function overlaps(a: MapRect, b: MapRect): boolean {
    return a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y;
}

// A short native canvas: the house stands ABOVE the western boulder, not on
// the bottom rail. Its roof may overhang scenery; its actual solid base may
// not. The eastern exit is an internal ground strip BEFORE the quarry wall.
describe('magnetic-quarry native home', () => {
    it('retains the painting extent and authentic emitted collision/station geometry', () => {
        expect([data.widthPx, data.heightPx]).toEqual([480, 240]);
        expect(data.belowImage).toBe('feature/zone/magnetic-quarry.png');
        expect([fixture.mapWidth, fixture.mapHeight]).toEqual([480, 240]);
        expect(fixture.source).toBe('public/maps/zone-magnetic-quarry.json');
        expect(fixture.colliders).toEqual(data.colliders);
        expect(fixture.stations).toEqual(data.stations.map(({ name, x, y }) => ({ name, x, y })));
        expect(fixture.exits).toEqual([...data.exits].map(([name, rect]) => ({ name, ...rect })));
        expect(fixture.stations?.map(row => row.name).sort()).toEqual(['house', 'sign', 'spawn']);
        expect(door).toEqual({ x: 136, y: 152 });
        expect(spawn).toEqual({ x: 384, y: 200 });
        for (const collider of fixture.colliders) {
            expect(collider.kind).toBe('rect');
            if (collider.kind !== 'rect') continue;
            expect(collider.x).toBeGreaterThanOrEqual(0);
            expect(collider.y).toBeGreaterThanOrEqual(0);
            expect(collider.x + collider.w).toBeLessThanOrEqual(480);
            expect(collider.y + collider.h).toBeLessThanOrEqual(240);
        }
    });

    it('fits the full native house and every available tent without cropping or solid ground overlap', () => {
        expect(houseArtBox(door, house)).toEqual({ x: 80, y: 40, w: 112, h: 112 });
        expect(houseSolidBox(door, house)).toEqual({ x: 96, y: 112, w: 80, h: 32 });
        for (const structure of HOUSES.filter(row => !row.awaitingArt)) {
            const art = houseArtBox(door, structure);
            expect(art.x).toBeGreaterThanOrEqual(0);
            expect(art.y).toBeGreaterThanOrEqual(0);
            expect(art.x + art.w).toBeLessThanOrEqual(480);
            expect(art.y + art.h).toBeLessThanOrEqual(240);
            const solid = houseSolidBox(door, structure);
            for (const collider of fixture.colliders) {
                if (collider.kind === 'rect') expect(overlaps(solid, collider), structure.id).toBe(false);
            }
        }
    });

    describe.each(HOUSES.filter(row => row.id === 'tent' || row.id === 'house'))('$id structure', structure => {
        describe.each(rosterBodies(FRAMES as SpriteFrameSizes))('$label body', body => {
            const reach = mapReach(fixture, spawn, body.box, [houseSolidBox(door, structure)]);

            it('reaches separate prompts, the south-facing door and the actual indoor-return position', () => {
                expect(reach.standable(spawn)).toBe(true);
                const spots = targets.map(target => {
                    const point = reach.promptSpot(target.key, targets);
                    expect(point, target.key).not.toBeNull();
                    expect(reach.promptAt(point!, targets)).toBe(target.key);
                    return point;
                });
                expect(spots[0]).not.toEqual(spots[1]);
                expect(reach.approach(door).octants).toContain('S');
                const indoorReturn = { x: door.x, y: door.y + CELL_PX };
                expect(reach.standable(indoorReturn)).toBe(true);
                // Walk below the real cave, then north between it and the western boulder.
                const route = [spawn, { x: 336, y: 200 }, { x: 320, y: 216 },
                    { x: 144, y: 216 }, { x: 136, y: 200 }, indoorReturn];
                for (let index = 1; index < route.length; index++) {
                    expect(reach.walk(route[index - 1], route[index]).arrived).toBe(true);
                }
            });

            it('keeps an entry route and real eastward overlap before the outer cliff', () => {
                const exit = fixture.exits?.find(row => row.name === 'hub');
                expect(exit).toMatchObject({ x: 400, y: 192, w: 8, h: 32 });
                expect(spawn.x + 8).toBeLessThan(exit!.x);
                expect(reach.walk(spawn, { x: spawn.x - 48, y: spawn.y }).arrived).toBe(true);
                expect(reach.walkInto(spawn, exit!, 'E').arrived).toBe(true);
            });

            it('does not tunnel through the cave, boulders, upper roots or enclosing cliffs', () => {
                for (const point of [
                    { x: 240, y: 168 }, { x: 296, y: 160 },
                    { x: 104, y: 160 }, { x: 368, y: 160 },
                    { x: 344, y: 88 }, { x: 48, y: 208 }, { x: 432, y: 208 },
                ]) expect(reach.standable(point), JSON.stringify(point)).toBe(false);
            });

            it('admits all four tier-one outdoor slots on reachable native ground using actual placements', () => {
                const size = exteriorSize(1);
                expect(size).toEqual({ w: 5, h: 5 });
                const origin = yardOrigin(door, 1);
                const blockedGround = blockedYardCells({ size, origin, door, house: structure,
                    colliders: fixture.colliders, mapWidthPx: 480, mapHeightPx: 240 });
                const room: RoomLayout = { id: EXTERIOR_ID, ...size, placed: [] };
                const flower = getFurnitureDef('flowers_town_3')!;
                for (let y = 0; y < size.h; y++) {
                    for (let x = 0; x < size.w && room.placed.length < BALANCE.homeExteriorSlotsByTier[1]; x++) {
                        const point = { x: origin.x + (x + 0.5) * CELL_PX - body.box.dx,
                            y: origin.y + (y + 0.5) * CELL_PX - body.box.dy };
                        if (!reach.standable(point)) continue;
                        const candidate: PlacedItem = { instanceId: `flower-${x}-${y}`,
                            furnitureId: flower.id, layer: flower.layer, x, y, rot: 0 };
                        if (validatePlacement({ room, tier: 1, placedInBucket: room.placed.length,
                            blockedGround }, candidate).ok) room.placed.push(candidate);
                    }
                }
                expect(room.placed).toHaveLength(BALANCE.homeExteriorSlotsByTier[1]);
            });
        });
    });
});
