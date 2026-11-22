import { describe, expect, it } from 'vitest';
import SWAMP_MAP from '../../../../../public/maps/zone-peanut-swamp.json';
import RIVER_MAP from '../../../../../public/maps/zone-rub-a-dub-river.json';
import POND_MAP from '../../../../../public/maps/zone-turtleshell-pond.json';
import SWAMP from '../../../../testing/fixtures/zone-peanut-swamp-obstacles.json';
import RIVER from '../../../../testing/fixtures/zone-rub-a-dub-river-obstacles.json';
import RIVER_NATIVE from '../../../../testing/fixtures/zone-rub-a-dub-river-native-obstacles.json';
import POND from '../../../../testing/fixtures/zone-turtleshell-pond-obstacles.json';
import FRAMES from '../../../../testing/fixtures/sprite-frame-sizes.json';
import { mapReach, STATION_RADIUS, type ObstacleFixture } from '../../../../testing/station-reach';
import { rosterBodies, type SpriteFrameSizes } from '../../../../testing/sprite-frames';
import { BALANCE } from '../../../shared/config/balance.config';
import { getFurnitureDef } from '../../../shared/config/furniture-registry';
import { HOUSES, getHouse } from '../../../shared/config/home/house-registry';
import { CELL_PX } from '../../../shared/lib/home-draw/furniture-draw';
import { EXTERIOR_ID, exteriorSize, exteriorSlotCap, validatePlacement, type PlacedItem, type RoomLayout } from '../../../shared/lib/home-layout/placement';
import { readDistrictMap, type ColliderSpec, type MapPoint, type MapRect } from '../../../core/scenes/district-kit/district-map';
import { GROUND_TIMBER, groundSupportTiles, safeGroundSurfaces, supportedGroundColliders } from '../../../core/scenes/district-kit/district-ground-surfaces';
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
        water: [{ x: 120, y: 232 }, { x: 400, y: 200 }, { x: 352, y: 256 }],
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
        // The emitted River fixture describes successful native support mounting.
        // Parsing the runtime map alone must remain closed until that actually succeeds.
        const supports = safeGroundSurfaces(map.rawColliders, map.groundSurfaces, map.supportableWater);
        expect(fixture.colliders).toEqual(supportedGroundColliders(map.rawColliders, supports, map.supportableWater));
        expect(map.colliders).toEqual(map.rawColliders);
        expect(map.activeGroundSurfaces).toEqual([]);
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


const RIVER_ISLAND: MapRect = { x: 264, y: 160, w: 88, h: 80 };
const RIVER_PINE: MapRect = { x: 145, y: 297, w: 39, h: 39 };
const RIVER_STRUCTURES = [
    ...HOUSES.map(house => ({ label: house.id, house })),
    // Bound the promised wider footprint AND the tallest existing canopy together.
    { label: 'planned 7x4 hut', house: { ...getHouse('hut')!, footprint: { w: 7, h: 4 } } },
];
const overlaps = (a: MapRect, b: MapRect): boolean =>
    a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y;
const contains = (rect: MapRect, x: number, y: number): boolean =>
    x >= rect.x && x < rect.x + rect.w && y >= rect.y && y < rect.y + rect.h;

/** Independent pixel-union comparison; neither masks nor map authoring are rewritten. */
function rectangleUnion(rectangles: readonly MapRect[], width: number, height: number): Uint8Array {
    const mask = new Uint8Array(width * height);
    for (const rect of rectangles) {
        for (let y = rect.y; y < rect.y + rect.h; y++) {
            mask.fill(1, y * width + rect.x, y * width + rect.x + rect.w);
        }
    }
    return mask;
}
function colliderRectangles(colliders: readonly ColliderSpec[]): MapRect[] {
    return colliders.map(collider => {
        if (collider.kind !== 'rect') throw new Error('The native River mask must remain rectangular');
        return collider;
    });
}

describe('River native notched supports', () => {
    const fixture = RIVER as ObstacleFixture;
    const baseline = RIVER_NATIVE as ObstacleFixture;
    const map = readDistrictMap(RIVER_MAP);
    const supports = safeGroundSurfaces(map.rawColliders, map.groundSurfaces, map.supportableWater);
    const door = marker(fixture, 'house');
    const spawn = marker(fixture, 'spawn');
    const pond = marker(fixture, 'pond');
    const targets = ['house', 'sign', 'pond'].map(key => ({ key, ...marker(fixture, key) }));

    it('pins reviewed native geometry while runtime parsing remains closed without mounted art', () => {
        expect(map.groundSurfaces).toEqual([
            { x: 128, y: 184, w: 128, h: 104, style: 'wood-deck', sheet: GROUND_TIMBER.sheet },
            { x: 248, y: 256, w: 32, h: 32, style: 'wood-deck', sheet: GROUND_TIMBER.sheet },
            { x: 200, y: 280, w: 80, h: 48, style: 'wood-deck', sheet: GROUND_TIMBER.sheet },
            { x: 248, y: 280, w: 48, h: 32, style: 'wood-deck', sheet: GROUND_TIMBER.sheet },
        ]);
        expect(supports).toEqual(map.groundSurfaces);
        expect(door).toEqual({ x: 200, y: 256 });
        expect(spawn).toEqual({ x: 264, y: 296 });
        expect(marker(fixture, 'sign')).toEqual({ x: 240, y: 304 });
        expect(pond).toEqual({ x: 120, y: 232 });
        // Plot leaves by the reviewed hub rect; ZoneScene's appended square is that same rect.
        expect(fixture.exits).toEqual([{ name: 'hub', x: 400, y: 280, w: 8, h: 32 }, { name: 'square', x: 400, y: 280, w: 8, h: 32 }]);
        expect(RIVER.rawColliders).toEqual(map.rawColliders);
        expect(RIVER.groundSurfaces).toEqual(map.groundSurfaces);
        expect(map.colliders).toEqual(map.rawColliders);
        expect(map.activeGroundSurfaces).toEqual([]);
        expect(supportedGroundColliders(map.rawColliders, [], map.supportableWater)).toEqual(map.rawColliders);
        for (const body of rosterBodies(FRAMES as SpriteFrameSizes)) {
            const withoutArt = mapReach({ ...fixture, colliders: map.colliders }, marker(baseline, 'spawn'), body.box);
            expect(withoutArt.standable(spawn), body.label).toBe(false);
            expect(withoutArt.standable(door), body.label).toBe(false);
        }
    });

    it('keeps the original blocked union and every pixel outside the explicit support corridor unchanged', () => {
        const native = rectangleUnion(colliderRectangles(baseline.colliders), map.widthPx, map.heightPx);
        const raw = rectangleUnion(colliderRectangles(map.rawColliders), map.widthPx, map.heightPx);
        expect(raw).toEqual(native);
        const effective = rectangleUnion(colliderRectangles(fixture.colliders), map.widthPx, map.heightPx);
        const outsideChanges: MapPoint[] = [];
        for (let y = 0; y < map.heightPx; y++) for (let x = 0; x < map.widthPx; x++) {
            if (!supports.some(surface => contains(surface, x, y)) && effective[y * map.widthPx + x] !== native[y * map.widthPx + x]) {
                outsideChanges.push({ x, y });
            }
        }
        expect(outsideChanges).toEqual([]);
        expect(map.supportableWater.length).toBeGreaterThan(0);
        expect(map.supportableWater.length).toBeLessThan(map.rawColliders.length);
        for (const surface of supports) {
            expect(overlaps(surface, RIVER_ISLAND)).toBe(false);
            expect(overlaps(surface, RIVER_PINE)).toBe(false);
        }
    });

    it('repeats native24px with coherent phase, disjoint overlap and cropped partial edges', () => {
        expect(GROUND_TIMBER.repeat).toBe(24);
        for (const clip of [{ x: 0, y: 0, w: 480, h: 336 }, { x: 137, y: 193, w: 152, h: 113 }]) {
            const tiles = groundSupportTiles(supports, clip);
            const coverage = new Uint8Array(map.widthPx * map.heightPx);
            for (const tile of tiles) {
                expect(tile.source.w).toBe(tile.at.w);
                expect(tile.source.h).toBe(tile.at.h);
                expect(tile.source.x + tile.source.w).toBeLessThanOrEqual(24);
                expect(tile.source.y + tile.source.h).toBeLessThanOrEqual(24);
                expect(tile.source.x).toBe(((tile.at.x - 152) % 24 + 24) % 24);
                expect(tile.source.y).toBe(((tile.at.y - 184) % 24 + 24) % 24);
                expect(overlaps(tile.at, RIVER_ISLAND) || overlaps(tile.at, RIVER_PINE)).toBe(false);
                for (let y = tile.at.y; y < tile.at.y + tile.at.h; y++) for (let x = tile.at.x; x < tile.at.x + tile.at.w; x++) {
                    coverage[y * map.widthPx + x]++;
                }
            }
            const expected = new Uint8Array(coverage.length);
            for (let y = 0; y < map.heightPx; y++) for (let x = 0; x < map.widthPx; x++) {
                if (contains(clip, x, y) && supports.some(surface => contains(surface, x, y))) expected[y * map.widthPx + x] = 1;
            }
            expect(coverage).toEqual(expected);
            expect(tiles.some(tile => tile.at.w < 24 || tile.at.h < 24)).toBe(true);
        }
    });

    it('leaves the reviewed pond target on unsupported native water and protects every structure art bound', () => {
        expect(supports.some(surface => contains(surface, pond.x, pond.y))).toBe(false);
        const native = rectangleUnion(colliderRectangles(baseline.colliders), map.widthPx, map.heightPx);
        const effective = rectangleUnion(colliderRectangles(fixture.colliders), map.widthPx, map.heightPx);
        expect(native[pond.y * map.widthPx + pond.x]).toBe(1);
        expect(effective[pond.y * map.widthPx + pond.x]).toBe(1);
        for (const { label, house } of RIVER_STRUCTURES) {
            const art = houseArtBox(door, house);
            expect(art.x, label).toBeGreaterThanOrEqual(0);
            expect(art.y, label).toBeGreaterThanOrEqual(0);
            expect(art.x + art.w, label).toBeLessThanOrEqual(map.widthPx);
            expect(art.y + art.h, label).toBeLessThanOrEqual(map.heightPx);
            expect(overlaps(art, RIVER_ISLAND), label).toBe(false);
            expect(overlaps(art, RIVER_PINE), label).toBe(false);
            const solid = houseSolidBox(door, house);
            const footprintAndDoor = { ...solid, h: solid.h + CELL_PX };
            expect(fixture.colliders.some(collider => collider.kind === 'rect' && overlaps(footprintAndDoor, collider)), label).toBe(false);
        }
    });

    describe.each(RIVER_STRUCTURES)('$label structure and its real solid', ({ house }) => {
        it.each(rosterBodies(FRAMES as SpriteFrameSizes))('$label walker retains entry, prompts, southern porch and all five allowances', body => {
            expect(body.box).toEqual({ dx: 0, dy: 8, halfWidth: 8, halfHeight: 8 });
            const solid = houseSolidBox(door, house);
            const reach = mapReach(fixture, spawn, body.box, [solid]);
            const exit = fixture.exits!.find(rect => rect.name === 'hub')!;
            const porch = { x: door.x, y: door.y + CELL_PX / 2 };
            expect(porch).toEqual({ x: 200, y: 264 });
            expect(porch.y).toBeGreaterThanOrEqual(solid.y + solid.h);
            expect(reach.standable(spawn)).toBe(true);
            expect(reach.walk({ x: exit.x, y: spawn.y }, spawn).arrived).toBe(true);
            expect(reach.walk(spawn, { x: spawn.x - 32, y: spawn.y }).arrived).toBe(true);
            expect(reach.walkInto(spawn, exit, 'E').arrived).toBe(true);
            const square = fixture.exits!.find(rect => rect.name === 'square')!;
            expect(reach.walkInto(spawn, square, 'E').arrived).toBe(true);
            expect(reach.walk(spawn, porch).arrived).toBe(true);
            expect(reach.promptAt(porch, targets)).toBe('house');
            expect(reach.approach(door).octants).toContain('S');
            expect(reach.standable(pond)).toBe(false);
            expect(reach.standable({ x: 80, y: 200 })).toBe(false);
            const spots = targets.map(target => {
                const spot = reach.promptSpot(target.key, targets);
                expect(spot, target.key).not.toBeNull();
                expect(reach.standable(spot!)).toBe(true);
                expect(reach.promptAt(spot!, targets)).toBe(target.key);
                return spot;
            });
            expect(new Set(spots.map(spot => JSON.stringify(spot))).size).toBe(3);
            for (let tier = 0; tier < BALANCE.homeExteriorSlotsByTier.length; tier++) {
                const size = exteriorSize(tier), origin = yardOrigin(door, tier, size);
                const blockedGround = blockedYardCells({ size, origin, door, house, colliders: fixture.colliders,
                    mapWidthPx: map.widthPx, mapHeightPx: map.heightPx });
                const room: RoomLayout = { id: EXTERIOR_ID, ...size, placed: [] };
                const flower = getFurnitureDef('flowers_town_3')!;
                for (let y = 0; y < size.h; y++) for (let x = 0; x < size.w; x++) {
                    if (!reach.standable({ x: origin.x + (x + 0.5) * CELL_PX - body.box.dx,
                        y: origin.y + (y + 0.5) * CELL_PX - body.box.dy })) continue;
                    const item: PlacedItem = { instanceId: `flower-${x}-${y}`, furnitureId: flower.id,
                        layer: flower.layer, x, y, rot: 0 };
                    if (validatePlacement({ room, tier, placedInBucket: room.placed.length, blockedGround }, item).ok) room.placed.push(item);
                }
                // The yard's own cap (`exteriorSlotCap`): tier 4's 13×13 holds `wide`, 16.
                expect(room.placed.length).toBe(exteriorSlotCap(tier, size));
                const last = room.placed.at(-1)!;
                expect(validatePlacement({ room: { ...room, placed: [] }, tier, placedInBucket: room.placed.length, blockedGround }, last))
                    .toEqual({ ok: false, reason: 'slots-full' });
            }
        });
    });
});
