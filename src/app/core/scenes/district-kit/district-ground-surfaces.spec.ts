import { parseZoneAmbienceSpec } from '../../../shared/lib/zone-ambience/zone-ambience-contract';
import { rasterWaterRegions } from './ambience/water/water-regions';
import { describe, expect, it } from 'vitest';
import type { ColliderSpec, MapRect, TiledMapJson, TiledObjectLike } from './district-map';
import { readDistrictMap } from './district-map';
import { GROUND_TIMBER, groundSurfaceTiles, groundSupportTiles, subtractGroundRect, safeGroundSurfaces, supportedGroundColliders } from './district-ground-surfaces';
import { readGroundSurfaces } from './district-map';
import { HOUSES } from '../../../shared/config/home/house-registry';
import { blockedYardCells, yardOrigin } from '../../../features/home/scenes/base-ground';
import { EXTERIOR_ID, exteriorSize, exteriorSlotCap, slotCap, validatePlacement, type PlacedItem, type RoomLayout } from '../../../shared/lib/home-layout/placement';

const object = (x = 152, y = 184, width = 128, height = 144): TiledObjectLike => ({
    x, y, width, height, properties: [
        { name: 'style', value: 'wood-deck' }, { name: 'sheet', value: GROUND_TIMBER.sheet },
    ],
});
const map = (objects = [object(), object(264, 280, 32, 32)]): TiledMapJson => ({
    width: 60, height: 42, tilewidth: 8, tileheight: 8,
    layers: [{ name: 'Ground Surfaces', type: 'objectgroup', objects }],
});
const inside = (rect: Readonly<MapRect>, x: number, y: number) => x >= rect.x && x < rect.x + rect.w && y >= rect.y && y < rect.y + rect.h;

describe('explicit native ground supports', () => {
    it('accepts the reference deck and connector without rounding or widening the world', () => {
        const data = readDistrictMap(map());
        expect([data.widthPx, data.heightPx]).toEqual([480, 336]);
        expect(data.groundSurfaces).toEqual([
            { x: 152, y: 184, w: 128, h: 144, style: 'wood-deck', sheet: GROUND_TIMBER.sheet },
            { x: 264, y: 280, w: 32, h: 32, style: 'wood-deck', sheet: GROUND_TIMBER.sheet },
        ]);
        expect(Object.isFrozen(data.groundSurfaces)).toBe(true);
        expect(Object.isFrozen(data.groundSurfaces[0])).toBe(true);
    });
    it.each([
        { x: -1 }, { y: 0.1 }, { x: NaN }, { width: Infinity }, { height: 0 }, { width: -1 },
        { x: 479, width: 2 }, { y: 335, height: 2 }, { rotation: 90 }, { visible: false },
        { text: {} }, { template: "external" }, { ellipse: true }, { point: true }, { polygon: [] }, { polyline: [] }, { gid: 1 },
        { properties: { style: 'grass', sheet: GROUND_TIMBER.sheet } },
        { properties: { style: 'wood-deck', sheet: '../../unsafe' } },
        { properties: {} },
    ])('fails the entire support layer closed for %j', patch => {
        expect(readGroundSurfaces(map([object(), { ...object(), ...patch }]))).toEqual([]);
    });
    it.each([{ type: 'imagelayer' }, { opacity: 0.5 }, { visible: false }, { offsetx: 1 }, { y: 1 }])('rejects unsupported layer transforms %j', patch => {
        const json = map(); Object.assign(json.layers[0], patch);
        expect(readGroundSurfaces(json)).toEqual([]);
    });
    it('rejects duplicate layers, missing rectangles and unsupported dimensions', () => {
        const json = map([{ properties: object().properties }]);
        expect(readGroundSurfaces(json)).toEqual([]);
        json.layers.push(json.layers[0]); expect(readGroundSurfaces(json)).toEqual([]);
        expect(readGroundSurfaces({ ...map(), width: Infinity })).toEqual([]);
        expect(readGroundSurfaces({ ...map(), layers: [] })).toEqual([]);
        for (const objects of [null, {}, [null], [17]]) {
            const bad = map(); Object.assign(bad.layers[0], { objects });
            expect(readGroundSurfaces(bad)).toEqual([]);
        }
    });
    it('subtracts exact disjoint rectangles in all four directions, partial overlaps and holes', () => {
        const raw = { x: 2, y: 3, w: 11, h: 9 };
        for (let y = 0; y <= 14; y += 2) for (let x = 0; x <= 16; x += 2) {
            const support = { x, y, w: 5, h: 5 };
            const parts = subtractGroundRect(raw, support);
            for (let py = 0; py < 16; py++) for (let px = 0; px < 19; px++) {
                const hits = parts.filter(part => inside(part, px + 0.5, py + 0.5)).length;
                expect(hits).toBe(Number(inside(raw, px + 0.5, py + 0.5) && !inside(support, px + 0.5, py + 0.5)));
            }
        }
        expect(subtractGroundRect(raw, raw)).toEqual([]);
    });
    it('keeps raw water holes, flow/foam, obstacles and pine immutable and separate', () => {
        const json = map();
        json.layers.push({ name: 'obstacles', type: 'objectgroup', objects: [
            { x: 0, y: 184, width: 152, height: 144 },
            { x: 152, y: 184, width: 328, height: 144 },
            { x: 300, y: 200, width: 24, ellipse: true },
        ] });
        const water = { holes: [[{ x: 4, y: 4 }]], flow: 'east', foam: true };
        json.properties = [{ name: 'water', value: JSON.stringify(water) }];
        const original = JSON.stringify(json);
        const data = readDistrictMap(json);
        const raw = JSON.stringify(data.rawColliders);
        const effective = supportedGroundColliders(data.rawColliders, data.groundSurfaces);
        expect(JSON.stringify(json)).toBe(original);
        expect(JSON.stringify(data.rawColliders)).toBe(raw);
        expect(data.colliders).toEqual(data.rawColliders); // parsing never grants traversal
        expect(effective).toContainEqual({ kind: 'circle', cx: 312, cy: 212, r: 12 });
        expect(Object.isFrozen(data.rawColliders[0])).toBe(true);
        expect(supportedGroundColliders(data.rawColliders, [])).toEqual(data.rawColliders);
    });
    it('draws overlapping deck and connector exactly once, with last-authored native repeat precedence', () => {
        const surfaces = readGroundSurfaces(map()), tiles = groundSupportTiles(surfaces);
        expect(tiles.reduce((area, tile) => area + tile.at.w * tile.at.h, 0)).toBe(128 * 144 + 32 * 32 - 16 * 32);
        for (let y = 180; y < 336; y++) for (let x = 148; x < 304; x++) {
            const hit = tiles.filter(tile => inside(tile.at, x, y));
            expect(hit.length).toBe(Number(surfaces.some(surface => inside(surface, x, y))));
            if (hit.length) {
                const owner = [...surfaces].reverse().find(surface => inside(surface, x, y))!;
                expect(hit[0].source.x + x - hit[0].at.x).toBe((x - owner.x) % 24);
                expect(hit[0].source.y + y - hit[0].at.y).toBe((y - owner.y) % 24);
            }
        }
    });
    it('repeats native 24px timber through partial edges without stretching', () => {
        const support = readGroundSurfaces(map())[0];
        const tiles = groundSurfaceTiles(support);
        expect(tiles).toHaveLength(36);
        expect(tiles.at(-1)).toEqual({ at: { x: 272, y: 304, w: 8, h: 24 }, source: { x: 0, y: 0, w: 8, h: 24 } });
        expect(tiles.reduce((sum, tile) => sum + tile.at.w * tile.at.h, 0)).toBe(128 * 144);
    });
});

describe('reference support placement across every house and tier', () => {
    const door = { x: 216, y: 256 };
    const surfaces = readGroundSurfaces(map());
    // Worst case: the entire native extent is unsafe, apart from authored supports.
    const raw: ColliderSpec[] = [{ kind: 'rect', x: 0, y: 0, w: 480, h: 336 }];
    const colliders = supportedGroundColliders(raw, surfaces, [0]);
    for (const house of [...HOUSES, { ...HOUSES[1], id: 'future-house', footprint: { w: 7, h: 4 } }]) {
        // The tier's own table stays 4/4/8/8/12; tier 4's 13×13 default yard
        // holds the `wide` row, whose cap is 16 (`exteriorSlotCap`, #4606).
        it(`${house.id} retains real placements with yard allowances 4/4/8/8/16`, () => {
            for (let tier = 0; tier < 5; tier++) {
                const size = exteriorSize(tier), origin = yardOrigin(door, tier);
                const room: RoomLayout = { id: EXTERIOR_ID, ...size, placed: [] };
                const blocked = blockedYardCells({ size, origin, door, house: { ...house, id: 'house' }, colliders, mapWidthPx: 480, mapHeightPx: 336 });
                const cap = [4, 4, 8, 8, 16][tier];
                expect(slotCap(tier, true)).toBe([4, 4, 8, 8, 12][tier]);
                expect(exteriorSlotCap(tier, size)).toBe(cap);
                let placed = 0;
                for (let y = 0; y < size.h && placed < cap; y++) for (let x = 0; x < size.w && placed < cap; x++) {
                    const candidate: PlacedItem = { instanceId: `native-${x}-${y}`, furnitureId: 'flowers_town_3', x, y, rot: 0, layer: 'floor' };
                    const result = validatePlacement({ room, tier, placedInBucket: placed, blockedGround: blocked }, candidate);
                    if (result.ok) { room.placed.push(candidate); placed++; }
                }
                expect(placed).toBe(cap);
                const last = room.placed.at(-1)!;
                expect(validatePlacement({ room: { ...room, placed: [] }, tier, placedInBucket: cap, blockedGround: blocked }, last))
                    .toEqual({ ok: false, reason: 'slots-full' });
                const unsupported = blockedYardCells({ size, origin, door, house: { ...house, id: 'house' }, colliders: raw, mapWidthPx: 480, mapHeightPx: 336 });
                expect(validatePlacement({ room: { ...room, placed: [] }, tier, placedInBucket: 0, blockedGround: unsupported }, last))
                    .toEqual({ ok: false, reason: 'not-your-ground' });
                expect(room.placed.every(item => !blocked.has(`${item.x},${item.y}`))).toBe(true);
            }
        });
    }
});

describe('effective traversal retains native edges', () => {
    it('walks all four directions on the support and east through the connector, while unsupported water stays closed', async () => {
        const { mapReach } = await import('../../../../testing/station-reach');
        const raw: ColliderSpec[] = [{ kind: 'rect', x: 0, y: 0, w: 480, h: 336 }];
        const colliders = supportedGroundColliders(raw, readGroundSurfaces(map()), [0]);
        const spawn = { x: 264, y: 296 };
        const reach = mapReach({ mapWidth: 480, mapHeight: 336, colliders }, spawn);
        const centre = { x: 216, y: 256 };
        for (const point of [{ x: 192, y: 256 }, { x: 240, y: 256 }, { x: 216, y: 232 }, { x: 216, y: 280 }]) {
            expect(reach.walk(centre, point).arrived).toBe(true);
            expect(reach.walk(point, centre).arrived).toBe(true);
        }
        expect(reach.walk(spawn, { x: 288, y: 296 }).arrived).toBe(true);
        expect(reach.standable({ x: 312, y: 296 })).toBe(false);
        expect(reach.standable({ x: 144, y: 256 })).toBe(false);
    });
});


describe('protected scenery never becomes supportable by guesswork', () => {
    it('only opts explicit unambiguous water rectangles in, preserving legacy raw bytes', () => {
        const json = map([object(0, 0, 24, 24)]);
        json.layers.push({ name: 'obstacles', type: 'objectgroup', objects: [
            { x: 0, y: 0, width: 24, height: 24, properties: { ground: 'supportable-water' } },
            { x: 30, y: 0, width: 24, height: 24 },
            { x: 60, y: 0, width: 24, height: 24, properties: { ground: 'protected-solid' } },
            { x: 90, y: 0, width: 24, height: 24, properties: [{ name: 'ground', value: 'supportable-water' }, { name: 'ground', value: 'protected-solid' }] },
            { x: 120, y: 0, width: 24, ellipse: true, properties: { ground: 'supportable-water' } },
        ] });
        const data = readDistrictMap(json), raw = JSON.stringify(data.rawColliders);
        expect(data.supportableWater).toEqual([0]);
        expect(supportedGroundColliders(data.rawColliders, data.groundSurfaces)).toEqual(data.rawColliders);
        expect(supportedGroundColliders(data.rawColliders, data.groundSurfaces, data.supportableWater)).toEqual(data.rawColliders.slice(1));
        expect(JSON.stringify(data.rawColliders)).toBe(raw);
        expect(safeGroundSurfaces(data.rawColliders, data.groundSurfaces, data.supportableWater)).toBe(data.groundSurfaces);
        for (const x of [30, 60, 90, 120]) expect(safeGroundSurfaces(data.rawColliders, readGroundSurfaces(map([object(x, 0, 24, 24)])), data.supportableWater)).toEqual([]);
    });
});


describe('mounted supports do not rewrite native water masks', () => {
    it('retains authored holes, flowing direction and shoreline foam bytes under opaque support', () => {
        const outline = [{ x: 0, y: 0 }, { x: 24, y: 0 }, { x: 24, y: 24 }, { x: 0, y: 24 }];
        const holes = [[{ x: 4, y: 4 }, { x: 8, y: 4 }, { x: 8, y: 8 }, { x: 4, y: 8 }]];
        const water = parseZoneAmbienceSpec({ version: 1, slug: 'river', painting: { width: 24, height: 24 },
            water: [{ id: 'flow', kind: 'flowing', outline, holes, shoreFoam: true, direction: { x: 1, y: 0 }, speed: 2 }],
        }, 'river')!;
        const before = JSON.stringify(water), raster = rasterWaterRegions(water)[0];
        const json = map([object(0, 0, 24, 24)]);
        json.layers.push({ name: 'obstacles', type: 'objectgroup', objects: [{ x: 0, y: 0, width: 24, height: 24, properties: { ground: 'supportable-water' } }] });
        const data = readDistrictMap(json);
        expect(supportedGroundColliders(data.rawColliders, data.groundSurfaces, data.supportableWater)).toEqual([]);
        expect(JSON.stringify(water)).toBe(before);
        const after = rasterWaterRegions(water)[0];
        expect(after.mask.data).toEqual(raster.mask.data); expect(after.shore).toEqual(raster.shore);
        expect(after.mask.data[5 * 24 + 5]).toBe(0); expect(after.mask.data[12 * 24 + 12]).toBe(1);
    });
});
