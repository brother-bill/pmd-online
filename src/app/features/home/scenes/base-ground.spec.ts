import { describe, expect, it } from 'vitest';
import { HOME_LIMITS } from '@singularity/pmd-contracts';
import { BALANCE } from '../../../shared/config/balance.config';
import { getHouse } from '../../../shared/config/home/house-registry';
import { CELL_PX } from '../../../shared/lib/home-draw/furniture-draw';
import {
    boundHomeSnapshot,
    homeSnapshotBytes,
    sanitizeHomeSnapshot,
} from '../../../shared/lib/home-snapshot/home-snapshot';
import type { HomeSnapshot } from '../../../shared/lib/home-snapshot/home-snapshot';
import {
    EXTERIOR_ID,
    cellKey,
    exteriorSize,
    validatePlacement,
    yardDoorCell,
    yardRadius,
} from '../../../shared/lib/home-layout/placement';
import type { PlacedItem, RoomLayout } from '../../../shared/lib/home-layout/placement';
import type { ColliderSpec, DistrictObject } from '../../../core/scenes/district-kit/district-map';
import {
    blockedYardCells,
    footprintYardCells,
    houseArtBox,
    houseSolidBox,
    seedYardPlacements,
    starterGardenPlacements,
    yardOrigin,
} from './base-ground';
import { reconcileRooms } from '../lib/layout-reconcile';
import { yardStructureDepth, yardWalkerDepth } from './yard-set';
import { DISTRICT_DEPTHS } from '../../../core/scenes/district-kit/district-plumbing';

/**
 * The ground a base owns, and what rides to a visitor (doc 33 §3, W5a).
 *
 * `terrain-station-reach.spec.ts` drives the same functions over the seven
 * REAL camps, which is where "is this base livable" is settled. This one is
 * the unit half: hand-made geometry where every cell's answer is obvious, so
 * the rules themselves are pinned rather than inferred from a map that
 * happens to agree with them.
 */

const HOUSE = getHouse('house')!;
const DOOR = { x: 200, y: 200 };

function yardRoom(tier: number, placed: PlacedItem[] = []): RoomLayout {
    const size = exteriorSize(tier);
    return { id: EXTERIOR_ID, w: size.w, h: size.h, placed };
}

function snapshot(overrides: Partial<HomeSnapshot> = {}): HomeSnapshot {
    return {
        tier: 2,
        terrain: 'spring',
        house: 'house',
        rooms: [{ id: 'main', w: 12, h: 8, placed: [] }, yardRoom(2)],
        residents: [{ species: 'Chansey', shiny: false }],
        teamName: 'Team Ground',
        leaderSpecies: 'Chansey',
        badge: '🥇',
        rankTier: 4,
        visibility: 'public',
        updatedAt: '2026-09-15T00:00:00.000Z',
        ...overrides,
    };
}

describe('the yard is the ground around the door (doc 33 §3)', () => {
    it('grows with the tier and always puts the door dead centre', () => {
        for (const tier of [0, 1, 2, 3, 4]) {
            const size = exteriorSize(tier);
            const radius = yardRadius(tier);
            expect(size).toEqual({ w: radius * 2 + 1, h: radius * 2 + 1 });
            // Odd-sided on purpose: an even grid has no middle cell, and the
            // middle cell is where the house is standing.
            expect(size.w % 2).toBe(1);
            expect(yardDoorCell(size)).toEqual({ x: radius, y: radius });
        }
    });

    it('never grows past the wire cap a snapshot will carry', () => {
        // `MAX_ROOM_SIDE` in home-snapshot.ts is the contract's
        // `HOME_LIMITS.maxRoomSide`; a yard wider than that would be dropped
        // by the sanitiser on arrival, so the owner would see their yard and
        // every visitor would see a bare camp.
        expect(Math.max(...BALANCE.yardRadiusByTier) * 2 + 1).toBeLessThanOrEqual(HOME_LIMITS.maxRoomSide);
    });

    it('gives the tier more grid than it gives slots', () => {
        // WHERE a piece goes should be the decision, never whether a free
        // cell is left — so the grid is roomier than the cap at every tier.
        for (const tier of [0, 1, 2, 3, 4]) {
            const size = exteriorSize(tier);
            expect(size.w * size.h).toBeGreaterThan(BALANCE.homeExteriorSlotsByTier[tier]);
        }
    });

    it('lands the origin so cell (r,r) is centred on the door', () => {
        const tier = 2;
        const radius = yardRadius(tier);
        const origin = yardOrigin(DOOR, tier);
        expect({
            x: origin.x + radius * CELL_PX + CELL_PX / 2,
            y: origin.y + radius * CELL_PX + CELL_PX / 2,
        }).toEqual(DOOR);
    });
});

describe('a yard that is not square (#4606: the 13×9 farm strip)', () => {
    const STRIP = { w: 13, h: 9 };

    it('is 7×7 by default from tier 0 to 2, 9×9 at tier 3 and 13×13 at tier 4', () => {
        expect([0, 1, 2, 3, 4].map(tier => exteriorSize(tier))).toEqual([
            { w: 7, h: 7 }, { w: 7, h: 7 }, { w: 7, h: 7 }, { w: 9, h: 9 }, { w: 13, h: 13 },
        ]);
    });

    it('centres each axis on the door on its own', () => {
        expect(yardDoorCell(STRIP)).toEqual({ x: 6, y: 4 });
        const origin = yardOrigin(DOOR, 1, STRIP);
        expect(origin).toEqual({ x: DOOR.x - 6 * CELL_PX - CELL_PX / 2, y: DOOR.y - 4 * CELL_PX - CELL_PX / 2 });
    });

    it('refuses the ground under the house and off the map on both axes, and nothing past its own w×h', () => {
        const origin = yardOrigin(DOOR, 1, STRIP);
        // A map that ends one cell inside the strip's right edge, and one row above its bottom.
        const blocked = blockedYardCells({
            size: STRIP, origin, door: DOOR, house: HOUSE, colliders: [],
            mapWidthPx: origin.x + 12 * CELL_PX, mapHeightPx: origin.y + 8 * CELL_PX,
        });
        for (let y = 0; y < STRIP.h; y++) expect(blocked.has(cellKey(12, y)), `column 12 row ${y}`).toBe(true);
        for (let x = 0; x < STRIP.w; x++) expect(blocked.has(cellKey(x, 8)), `row 8 column ${x}`).toBe(true);
        expect(blocked.has(cellKey(0, 0))).toBe(false);
        expect(blocked.has(cellKey(11, 7))).toBe(false);
        // The door cell is the doorway row: walkable, so not refused.
        expect(blocked.has(cellKey(6, 4))).toBe(false);
        // Only cells of the strip are ever named.
        for (const key of blocked) {
            const [x, y] = key.split(',').map(Number);
            expect(x >= 0 && x < STRIP.w && y >= 0 && y < STRIP.h, key).toBe(true);
        }
    });

    it('seeds a camp\'s 2×2 beds onto the far columns of the strip and keeps a bed hanging off it out', () => {
        const origin = yardOrigin(DOOR, 1, STRIP);
        const bed = (x: number, y: number): DistrictObject => ({
            name: 'Flowers_Town_1', x: origin.x + x * CELL_PX + 1, y: origin.y + y * CELL_PX + 1, props: {},
        });
        const seeds = seedYardPlacements({
            decorations: [bed(11, 0), bed(0, 8), bed(12, 3), bed(11, 7)],
            size: STRIP, origin, blocked: new Set(), taken: new Set(), freeSlots: 8, cap: 8,
        });
        // A 2×2 bed at (0,8) would hang off the strip's ninth row, one at (12,3) off its thirteenth column.
        expect(seeds.map(seed => [seed.x, seed.y])).toEqual([[11, 0], [11, 7]]);
    });
});

describe('the structure stands on the yard without sealing it (doc 33 §3)', () => {
    it('draws feet-anchored on the door, art overhanging upward only', () => {
        const box = houseArtBox(DOOR, HOUSE);
        expect(box.w).toBe(HOUSE.art.w);
        expect(box.h).toBe(HOUSE.art.h);
        // Bottom edge ON the door, centred over it: the door IS the sprite's
        // bottom-centre cell, which is what makes "press E at the door" and
        // "the yard is centred on the house" the same point.
        expect(box.y + box.h).toBe(DOOR.y);
        expect(box.x + box.w / 2).toBe(DOOR.x);
    });

    it('stands the dome\'s and the hut\'s drawn doorway on the door, not their middle', () => {
        for (const [id, doorX] of [['dome', 67], ['hut', 69]] as const) {
            const house = getHouse(id)!;
            const box = houseArtBox(DOOR, house);
            expect(box.x + doorX, id).toBe(DOOR.x);
            expect(box.y + box.h, id).toBe(DOOR.y);
            // The ground is still centred on the door.
            const solid = houseSolidBox(DOOR, house);
            expect(solid.x + solid.w / 2, id).toBe(DOOR.x);
        }
    });

    it('is solid over its FOOTPRINT, not under its roof', () => {
        const solid = houseSolidBox(DOOR, HOUSE);
        const art = houseArtBox(DOOR, HOUSE);
        // The walls, in cells — everything above them is eaves the yard keeps.
        expect(solid.w).toBe(HOUSE.footprint.w * CELL_PX);
        expect(solid.h).toBe((HOUSE.footprint.h - 1) * CELL_PX);
        expect(solid.w).toBeLessThan(art.w);
        expect(solid.h).toBeLessThan(art.h);
        // Centred on the door, and stopping at the top of the doorway row so
        // a piece may stand in front of the door.
        expect(solid.x + solid.w / 2).toBe(DOOR.x);
        expect(solid.y + solid.h).toBe(DOOR.y - CELL_PX / 2);
    });

    it('refuses the cells the house is standing in, and only those', () => {
        // Open ground, no colliders: every refusal below is the structure's.
        const tier = 4;
        const size = exteriorSize(tier);
        const origin = yardOrigin(DOOR, tier);
        const blocked = blockedYardCells({
            size,
            origin,
            door: DOOR,
            house: HOUSE,
            colliders: [],
            mapWidthPx: 2000,
            mapHeightPx: 2000,
        });
        expect(blocked.size).toBeGreaterThan(0);
        // The door's own cell is walkable ground in front of the doorway —
        // it has to be, or the middle of the yard refuses everything with no
        // visible reason.
        expect(blocked.has(cellKey(yardRadius(tier), yardRadius(tier)))).toBe(false);
        // The cell directly above the door is wall.
        expect(blocked.has(cellKey(yardRadius(tier), yardRadius(tier) - 1))).toBe(true);
        // A corner of a 13×13 yard is well clear of a 112px house.
        expect(blocked.has(cellKey(0, 0))).toBe(false);
    });

    it('refuses a cell the MAP refuses, and a cell hanging off the map', () => {
        const tier = 1;
        const size = exteriorSize(tier);
        const origin = yardOrigin(DOOR, tier);
        // A boulder over the yard's bottom-left cell.
        const boulder: ColliderSpec = {
            kind: 'rect',
            x: origin.x,
            y: origin.y + (size.h - 1) * CELL_PX,
            w: CELL_PX,
            h: CELL_PX,
        };
        const blocked = blockedYardCells({
            size,
            origin,
            door: DOOR,
            house: HOUSE,
            colliders: [boulder],
            mapWidthPx: 2000,
            mapHeightPx: 2000,
        });
        expect(blocked.has(cellKey(0, size.h - 1))).toBe(true);

        // …and the same yard on a map that ends before it does.
        const cramped = blockedYardCells({
            size,
            origin,
            door: DOOR,
            house: HOUSE,
            colliders: [],
            mapWidthPx: origin.x + CELL_PX,
            mapHeightPx: 2000,
        });
        expect(cramped.has(cellKey(1, 0))).toBe(true);
        // …while the column still ON the map is refused for the map's own
        // reason and not for the bound's: at tier 1 a 5×5 yard is 80px wide
        // and a 112px house covers its top two rows outright, so the cell
        // that proves the bound is the one at the BOTTOM of the first column.
        expect(cramped.has(cellKey(0, size.h - 1))).toBe(false);
    });

    it('refuses every cell past the camp\'s yard limit, a square centered on the door (#6142)', () => {
        // A 19×19 yard moved onto a camp that holds 15×15: the yard keeps its
        // size, and only the 15×15 square round the door is ground.
        const size = { w: 19, h: 19 };
        const origin = yardOrigin(DOOR, 1, size);
        const base = { size, origin, door: DOOR, house: HOUSE, colliders: [], mapWidthPx: 4000, mapHeightPx: 4000 };
        const open = blockedYardCells(base);
        const limited = blockedYardCells({ ...base, limit: { w: 15, h: 15 } });
        // The two-cell ring round the square, and nothing inside it the open yard allowed.
        for (let y = 0; y < size.h; y++) {
            for (let x = 0; x < size.w; x++) {
                const outside = x < 2 || x > 16 || y < 2 || y > 16;
                const key = cellKey(x, y);
                expect(limited.has(key), key).toBe(outside || open.has(key));
            }
        }
        // A limit the yard already fits in refuses nothing more.
        expect(blockedYardCells({ ...base, limit: { w: 19, h: 19 } })).toEqual(open);
    });

    it('is the refusal the editor announces, not a silently dead cell', () => {
        // `not-your-ground` exists so the editor can SAY why a cell refuses
        // (doc 22 §10 / WCAG 4.1.3). A ground veto that fell through to
        // `occupied` or to nothing would be the dead-click the 2026-09-15
        // playtest filed.
        const room = yardRoom(1);
        const candidate: PlacedItem = {
            instanceId: 'flowerbed-1',
            furnitureId: 'flowerbed',
            // The bottom-left of a tier-1 yard: clear of the house, which
            // covers the top two rows of a 5×5 grid on its own.
            x: 0,
            y: exteriorSize(1).h - 1,
            rot: 0,
            // The registry owns the layer (home-snapshot.ts's rule); a
            // candidate that disagrees is `unknown-piece` before any of this.
            layer: 'floor',
        };
        expect(
            validatePlacement({ room, tier: 1, placedInBucket: 0 }, candidate).ok,
        ).toBe(true);
        expect(
            validatePlacement(
                {
                    room,
                    tier: 1,
                    placedInBucket: 0,
                    blockedGround: new Set([cellKey(0, exteriorSize(1).h - 1)]),
                },
                candidate,
            ),
        ).toEqual({ ok: false, reason: 'not-your-ground' });
    });
});

describe('the house sorts against the walker, and under the camp roof (doc 33 §3)', () => {
    it('stands in the walker band, so the leader can be in front of it', () => {
        const doorRow = yardRadius(2);
        const house = yardStructureDepth(doorRow);
        const origin = yardOrigin(DOOR, 2);
        // At the door's own y the leader is level with the house's feet, so
        // the house wins — feet-anchoring's usual reading.
        expect(yardWalkerDepth(origin.y, DOOR.y)).toBeLessThan(house);
        // One cell further down and they are standing in front of it.
        expect(yardWalkerDepth(origin.y, DOOR.y + CELL_PX)).toBeGreaterThan(house);
        // …and one cell up, behind it.
        expect(yardWalkerDepth(origin.y, DOOR.y - CELL_PX)).toBeLessThan(house);
    });

    it('stays under a map layer that draws OVER the player', () => {
        // The snow camp's ice pillars are an `Above Player` imagelayer, and
        // W5a is the first build where a base can stand on a map that has
        // one — so the two bands meet here for the first time. A roof drawn
        // under the house it is a roof for is the regression this pins.
        const tallest = yardStructureDepth(yardRadius(4));
        expect(DISTRICT_DEPTHS.above).toBeGreaterThan(tallest);
        expect(DISTRICT_DEPTHS.above).toBeGreaterThan(
            yardWalkerDepth(yardOrigin(DOOR, 4).y, DOOR.y + 4 * CELL_PX),
        );
    });
});

describe("the camp's own flower beds become the owner's (doc 33 §2)", () => {
    const bed = (name: string, x: number, y: number): DistrictObject => ({
        name,
        x,
        y,
        props: {},
    });

    it('turns a Decorations point inside the grid into a placement', () => {
        const tier = 2;
        const size = exteriorSize(tier);
        const origin = yardOrigin(DOOR, tier);
        const seeds = seedYardPlacements({
            decorations: [bed('Flowers_Town_3', origin.x + 8, origin.y + 8)],
            size,
            origin,
            blocked: new Set(),
            taken: new Set(),
            freeSlots: 8,
        });
        expect(seeds).toHaveLength(1);
        expect(seeds[0]).toMatchObject({ furnitureId: 'flowers_town_3', x: 0, y: 0 });
        // Derived, never a counter: seeding twice mints one id, not two.
        expect(seeds[0].instanceId).toBe('flowers_town_3-camp-0-0');
    });

    it('leaves alone anything outside the grid, blocked, taken or unknown', () => {
        const tier = 1;
        const size = exteriorSize(tier);
        const origin = yardOrigin(DOOR, tier);
        const seeds = seedYardPlacements({
            decorations: [
                bed('Flowers_Town_3', origin.x - 200, origin.y), // off the grid
                bed('Flowers_Town_3', origin.x + 8, origin.y + 8), // blocked
                bed('Flowers_Town_2', origin.x + CELL_PX + 8, origin.y + 8), // taken
                bed('Not_A_Real_Sheet', origin.x + 2 * CELL_PX + 8, origin.y + 8),
                // An indoors-only row would be a piece the owner could remove
                // and never put back, so it is never handed over.
                bed('Bed', origin.x + 3 * CELL_PX + 8, origin.y + 8),
            ],
            size,
            origin,
            blocked: new Set([cellKey(0, 0)]),
            taken: new Set([cellKey(1, 0)]),
            freeSlots: 8,
        });
        expect(seeds).toEqual([]);
    });

    it('never hands over more than the cap, or more than the yard has left', () => {
        const tier = 2;
        const size = exteriorSize(tier);
        const origin = yardOrigin(DOOR, tier);
        const many = Array.from({ length: 9 }, (_, index) =>
            bed('Flowers_Town_3', origin.x + index * CELL_PX + 8, origin.y + 8),
        );
        expect(
            seedYardPlacements({
                decorations: many,
                size,
                origin,
                blocked: new Set(),
                taken: new Set(),
                freeSlots: 8,
            }),
        ).toHaveLength(BALANCE.terrainSeedFlowerCap);
        // A yard with one slot left gets one bed, not two.
        expect(
            seedYardPlacements({
                decorations: many,
                size,
                origin,
                blocked: new Set(),
                taken: new Set(),
                freeSlots: 1,
            }),
        ).toHaveLength(1);
        // …and a full yard gets none rather than going over the tier's cap.
        expect(
            seedYardPlacements({
                decorations: many,
                size,
                origin,
                blocked: new Set(),
                taken: new Set(),
                freeSlots: 0,
            }),
        ).toEqual([]);
    });
});

describe('what a yard is handed survives the next load (doc 33 §2)', () => {
    const bed = (name: string, x: number, y: number): DistrictObject => ({ name, x, y, props: {} });
    const yard = (tier: number, placed: PlacedItem[] = []): RoomLayout => ({
        id: EXTERIOR_ID,
        ...exteriorSize(tier),
        placed,
    });
    /** What a reload keeps: the same reconcile `HomeEditorStore.load` runs. */
    const keptOnLoad = (room: RoomLayout, tier: number) => reconcileRooms([room], tier);

    it('plants the starter garden without overlapping a 2×2 bed, so re-entry keeps every bed', () => {
        // The bug (2026-11-05): beds laid on consecutive "free" cells, one
        // cell apart; the write took four, the next load evicted two.
        const tier = 1;
        const beds = starterGardenPlacements({
            room: yard(tier),
            tier,
            blocked: new Set(),
            rows: BALANCE.debugStarterGarden,
        });
        expect(beds.length).toBeGreaterThan(1);
        const planted = yard(tier, beds);
        expect(keptOnLoad(planted, tier).evicted).toEqual([]);
        expect(keptOnLoad(planted, tier).rooms[0].placed).toEqual(beds);
    });

    it("plants around the yard's own pieces and the ground it refuses", () => {
        const tier = 4;
        const camp: PlacedItem = {
            instanceId: 'flowers_town_3-camp-0-0', furnitureId: 'flowers_town_3', x: 0, y: 0, rot: 0, layer: 'floor',
        };
        const blocked = new Set([cellKey(2, 0), cellKey(3, 1)]);
        const beds = starterGardenPlacements({
            room: yard(tier, [camp]),
            tier,
            blocked,
            rows: BALANCE.debugStarterGarden,
        });
        expect(beds).toHaveLength(6);
        const room = yard(tier, [camp, ...beds]);
        expect(keptOnLoad(room, tier).evicted).toEqual([]);
        const cells = [...footprintYardCells(beds)];
        expect(cells.filter(key => blocked.has(key) || footprintYardCells([camp]).has(key))).toEqual([]);
    });

    it('counts every yard cell a piece off the grid overlaps as taken (doc 73 H1)', () => {
        const crate: PlacedItem = { instanceId: 'crate-1', furnitureId: 'crate', x: 1.5, y: 2, rot: 0, layer: 'object' };
        expect([...footprintYardCells([crate])].sort()).toEqual([cellKey(1, 2), cellKey(2, 2)]);
    });

    it("never seeds a camp bed that hangs off the grid or lands on another bed's footprint", () => {
        const tier = 2;
        const size = exteriorSize(tier);
        const origin = yardOrigin(DOOR, tier);
        const at = (cx: number, cy: number) => ({ x: origin.x + cx * CELL_PX + 8, y: origin.y + cy * CELL_PX + 8 });
        const existing: PlacedItem = {
            instanceId: 'flowers_town_1-0', furnitureId: 'flowers_town_1', x: 4, y: 4, rot: 0, layer: 'floor',
        };
        const seeds = seedYardPlacements({
            decorations: [
                bed('Flowers_Town_2', at(size.w - 1, 0).x, at(size.w - 1, 0).y), // half off the grid
                bed('Flowers_Town_2', at(5, 5).x, at(5, 5).y), // on the existing bed's footprint
                bed('Flowers_Town_2', at(0, 0).x, at(0, 0).y),
                bed('Flowers_Town_2', at(1, 1).x, at(1, 1).y), // on the bed just seeded
            ],
            size,
            origin,
            blocked: new Set(),
            taken: footprintYardCells([existing]),
            freeSlots: 8,
            cap: 8,
        });
        expect(seeds.map(seed => [seed.x, seed.y])).toEqual([[0, 0]]);
        expect(keptOnLoad(yard(tier, [existing, ...seeds]), tier).evicted).toEqual([]);
    });
});

describe('the ground rides the snapshot (doc 33 §3, MP-1)', () => {
    it('round-trips the camp and the structure to a visitor', () => {
        const out = sanitizeHomeSnapshot(snapshot())!;
        expect(out.terrain).toBe('spring');
        expect(out.house).toBe('house');
        // …and the yard's grid comes with them, so a visitor draws the
        // owner's yard at the owner's TIER rather than at their own.
        expect(out.rooms.find(room => room.id === EXTERIOR_ID)).toMatchObject(
            exteriorSize(2),
        );
    });

    it('clamps a camp this build does not ship, rather than refusing the home', () => {
        const out = sanitizeHomeSnapshot(
            snapshot({ terrain: 'peak' as never, house: 'castle' as never }),
        )!;
        expect(out.terrain).toBe('forest');
        expect(out.house).toBe('house');
    });

    it('fills both for a home uploaded before W5a existed', () => {
        const legacy = snapshot() as unknown as Record<string, unknown>;
        delete legacy['terrain'];
        delete legacy['house'];
        const out = sanitizeHomeSnapshot(legacy)!;
        expect(out.terrain).toBe('forest');
        expect(out.house).toBe('house');
    });

    it('keeps the ground when the wire budget forces furniture overboard', () => {
        // `boundHomeSnapshot` drops pieces, yard first, off a home too large
        // to send — but a visitor arriving at the wrong CAMP is a
        // worse failure than one arriving at a bare yard, and the two ids
        // cost eleven bytes between them.
        const stuffed = snapshot({
            rooms: [
                {
                    id: 'main',
                    w: 12,
                    h: 8,
                    placed: Array.from({ length: 40 }, (_, index) => ({
                        instanceId: `crate-${index}`.repeat(1000),
                        furnitureId: 'crate',
                        x: index % 12,
                        y: 1 + (index % 6),
                        rot: 0 as const,
                        layer: 'object' as const,
                    })),
                },
                yardRoom(2),
            ],
        });
        const bounded = boundHomeSnapshot(stuffed);
        expect(bounded.rooms[0].placed.length).toBeLessThan(40);
        expect(bounded.terrain).toBe('spring');
        expect(bounded.house).toBe('house');
        expect(homeSnapshotBytes(bounded)).toBeLessThanOrEqual(BALANCE.homeSnapshotMaxBytes);
    });
});
