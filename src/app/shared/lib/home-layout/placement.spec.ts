import { BALANCE } from '../../config/balance.config';
import { getFurnitureDef } from '../../config/furniture-registry';
import {
    BACK_ROOM_ID,
    EXTERIOR_ID,
    LAYOUT_RULES_VERSION,
    MAIN_ROOM_ID,
    PERCH_RULES,
    backRoomDoor,
    backRoomDoorCells,
    blockedCells,
    boxCells,
    boxesOverlap,
    cellKey,
    doorPathSurvives,
    footprintBox,
    footprintCells,
    footprintSize,
    isNewerLayoutRules,
    isPerched,
    isWallCell,
    itemAt,
    layerAllowed,
    layerOccupancy,
    perchedPlacement,
    poseHeading,
    quarterTurnAnchor,
    reachableFrom,
    refusalKey,
    reservedDoorCells,
    roomBlocked,
    roomDoor,
    roomsForTier,
    slotCap,
    surfaceHostAt,
    surfaceHostUnder,
    surfaceSlotsOf,
    surfaceSlotsFree,
    unreachableCells,
    validatePlacement,
} from './placement';
import type { PlacedItem, PlacementReason, RoomLayout } from './placement';
import { useFurnitureShapes } from '../../../../testing/furniture-shapes';

useFurnitureShapes();

/** An 8×6 cabin room (tier 1) unless a test says otherwise. */
function room(overrides: Partial<RoomLayout> = {}): RoomLayout {
    return { id: 'main', w: 8, h: 6, placed: [], ...overrides };
}

let counter = 0;
function place(furnitureId: string, x: number, y: number, rot = 0): PlacedItem {
    const def = getFurnitureDef(furnitureId)!;
    return {
        instanceId: `${furnitureId}-${counter++}`,
        furnitureId,
        x,
        y,
        rot: rot as 0 | 1 | 2 | 3,
        layer: def.layer,
    };
}

function check(r: RoomLayout, candidate: PlacedItem, tier = 1, movingInstanceId?: string) {
    return validatePlacement(
        { room: r, tier, placedInBucket: r.placed.length, movingInstanceId },
        candidate,
    );
}

function expectRefused(result: ReturnType<typeof check>, reason: PlacementReason) {
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.reason).toBe(reason);
}

describe('placement geometry', () => {
    it('covers exactly the rotated footprint', () => {
        const bed = getFurnitureDef('bed')!; // 2×3
        expect(footprintCells(bed, { x: 1, y: 1, rot: 0 })).toHaveLength(6);
        const rotated = footprintCells(bed, { x: 1, y: 1, rot: 1 }); // 3×2
        expect(rotated).toHaveLength(6);
        expect(rotated.map(c => cellKey(c.x, c.y))).toEqual([
            '1,1', '2,1', '3,1', '1,2', '2,2', '3,2',
        ]);
    });

    it('derives the door on the bottom edge, left of centre when even', () => {
        expect(roomDoor({ w: 8, h: 6 })).toEqual({ x: 3, y: 5 });
        expect(roomDoor({ w: 12, h: 8 })).toEqual({ x: 5, y: 7 });
        expect(roomDoor({ w: 7, h: 5 })).toEqual({ x: 3, y: 4 });
    });

    it('treats the top row, and only the top row, as the wall', () => {
        const r = room();
        expect(isWallCell(r, { x: 0, y: 0 })).toBe(true);
        expect(isWallCell(r, { x: 7, y: 0 })).toBe(true);
        expect(isWallCell(r, { x: 0, y: 1 })).toBe(false);
    });

    it('gives every refusal an announceable key', () => {
        expect(refusalKey('blocks-door')).toBe('story.home.editor.blocked.blocks-door');
    });

    it('reads a pose\'s heading, or `rot × 90` when it has none (doc 73 §2.2)', () => {
        expect(poseHeading({ rot: 3 })).toBe(270);
        expect(poseHeading({ rot: 1, heading: 75 })).toBe(75);
        expect(poseHeading({ rot: 0, heading: -30 })).toBe(330);
        expect(poseHeading({ rot: 2, heading: Number.NaN })).toBe(180);
    });

    it('centres the nearest quarter-turn on the true footprint box, and is the anchor itself on a quarter-turn (doc 73 H3)', () => {
        const bed = getFurnitureDef('bed')!; // 2×3
        for (let rot = 0; rot < 4; rot++) {
            const turn = rot as PlacedItem['rot'];
            expect(quarterTurnAnchor(bed, { x: 1.5, y: 2, rot: turn })).toEqual({ x: 1.5, y: 2 });
            expect(quarterTurnAnchor(bed, { x: 1.5, y: 2, rot: turn, heading: rot * 90 })).toEqual({ x: 1.5, y: 2 });
        }
        // 30°: the 2×3 box rounds out to 3.25 × 3.625 tiles, so the 2×3 picture sits 0.625 and 0.3125 in.
        const pose = { x: 1, y: 1, rot: 0 as const, heading: 30 };
        expect(footprintSize(bed, pose)).toEqual({ w: 3.25, h: 3.625 });
        expect(quarterTurnAnchor(bed, pose)).toEqual({ x: 1.625, y: 1.3125 });
    });
});

describe('rule 1 — footprint fit and per-layer occupancy', () => {
    it('refuses a footprint that runs off the room', () => {
        expectRefused(check(room(), place('bed', 7, 3)), 'out-of-bounds');
        expectRefused(check(room(), place('table', 1, 5)), 'out-of-bounds');
        expectRefused(check(room(), place('lamp', -1, 2)), 'out-of-bounds');
    });

    it('accepts a footprint fully inside the room', () => {
        expect(check(room(), place('bed', 1, 1)).ok).toBe(true);
    });

    it('refuses a second piece on the same cell of the same layer', () => {
        const r = room({ placed: [place('table', 2, 2)] });
        expectRefused(check(r, place('chair_wood', 2, 2)), 'occupied');
        expectRefused(check(r, place('chair_wood', 3, 3)), 'occupied');
        expect(check(r, place('chair_wood', 4, 2)).ok).toBe(true);
    });

    it('stacks different layers on one cell — a rug UNDER a table', () => {
        const r = room({ placed: [place('rug_round', 2, 2)] });
        expect(check(r, place('table', 2, 2)).ok).toBe(true);
        expect(layerOccupancy(r.placed, 'rug').size).toBe(4);
        expect(layerOccupancy(r.placed, 'object').size).toBe(0);
    });

    it('lets a piece move onto cells it already occupies', () => {
        const existing = place('table', 2, 2);
        const r = room({ placed: [existing] });
        const moved = { ...existing, x: 2, y: 3 };
        expect(check(r, moved, 1, existing.instanceId).ok).toBe(true);
        // …but not without declaring that it is the SAME instance moving
        expectRefused(check(r, moved), 'occupied');
    });
});

describe('rule 2 — the wall row', () => {
    it('hangs wall pieces on the wall row', () => {
        expect(check(room(), place('clock', 3, 0)).ok).toBe(true);
        expect(check(room(), place('painting_large', 2, 0)).ok).toBe(true);
    });

    it('refuses a wall piece anywhere else', () => {
        expectRefused(check(room(), place('clock', 3, 2)), 'not-a-wall-cell');
    });

    it('refuses floor furniture on the wall row', () => {
        expectRefused(check(room(), place('table', 2, 0)), 'wall-only-on-wall');
        expectRefused(check(room(), place('rug_round', 2, 0)), 'wall-only-on-wall');
        expectRefused(check(room(), place('chair_wood', 0, 0)), 'wall-only-on-wall');
    });

    it('refuses wall pieces outdoors — the yard has no wall', () => {
        const yard: RoomLayout = { id: EXTERIOR_ID, w: 6, h: 4, placed: [] };
        expectRefused(check(yard, place('clock', 0, 0), 4), 'indoors-only');
    });
});

describe('resolved surface capacity', () => {
    const box = getFurnitureDef('bookcase_wide')!;

    it('defaults a box to its footprint area', () => {
        expect(box.surfaceSlots).toBeUndefined();
        expect(surfaceSlotsOf(box)).toBe(2);
    });

    it('honours explicit capacity, including zero, on any kind', () => {
        expect(surfaceSlotsOf({ ...box, surfaceSlots: 0 })).toBe(0);
        expect(surfaceSlotsOf({ ...box, surfaceSlots: 1 })).toBe(1);
        expect(surfaceSlotsOf({ ...box, view3d: 'card', surfaceSlots: 3 })).toBe(3);
        expect(surfaceSlotsOf(getFurnitureDef('table')!)).toBe(2);
    });

    it('gives cards and turnarounds no implicit capacity', () => {
        expect(surfaceSlotsOf(getFurnitureDef('chair_wood')!)).toBe(0);
        expect(surfaceSlotsOf({ ...box, turnaround: { sheet: 'fixture', art: { w: 32, h: 32 }, frames: ['S', 'W', 'N', 'E'] } })).toBe(0);
    });

    it('follows explicit kind and layer precedence over cuts and turnarounds', () => {
        expect(surfaceSlotsOf({ ...box, view3d: 'card' })).toBe(0);
        expect(surfaceSlotsOf({ ...box, view3d: 'turnaround' })).toBe(0);
        expect(surfaceSlotsOf({ ...box, view3d: 'box', turnaround: { sheet: 'fixture', art: { w: 32, h: 32 }, frames: ['S', 'W', 'N', 'E'] } })).toBe(2);
        expect(surfaceSlotsOf({ ...box, layer: 'surface', view3d: 'box' })).toBe(0);
    });
});

describe('rule 3 — surface slots', () => {
    it('accepts a surface item on an implicit bookshelf host', () => {
        const host = place('bookshelf', 2, 2);
        const r = room({ placed: [host] });
        expect(surfaceSlotsFree(r, host)).toBe(1);
        expect(check(r, place('vase', 2, 2)).ok).toBe(true);
    });

    it.each([0, 1])('fills an implicit box by area at rotation %s', rot => {
        const host = place('bookcase_wide', 2, 2, rot);
        const r = room({ placed: [host] });
        const cells = footprintCells(getFurnitureDef(host.furnitureId)!, host);
        expect(surfaceSlotsFree(r, host)).toBe(2);
        for (const [index, cell] of cells.entries()) {
            expect(surfaceHostAt(r, cell)).toBe(host);
            const vase = place('vase', cell.x, cell.y);
            expect(check(r, vase).ok).toBe(true);
            r.placed.push(vase);
            expect(surfaceSlotsFree(r, host)).toBe(1 - index);
        }
        expectRefused(check(r, place('candle', cells[0].x, cells[0].y)), 'occupied');
        expect(surfaceHostAt(r, cells[0], host.instanceId)).toBeUndefined();
    });

    it('counts implicit hosts separately and excludes the moving item', () => {
        const host = place('bookcase_wide', 2, 2);
        const other = place('bookshelf', 5, 2);
        const vase = place('vase', 2, 2);
        const r = room({ placed: [host, other, vase, place('candle', 3, 2)] });
        expect(surfaceSlotsFree(r, host)).toBe(0);
        expect(surfaceSlotsFree(r, other)).toBe(1);
        expect(surfaceSlotsFree(r, host, vase.instanceId)).toBe(1);
        expect(check(r, vase, 1, vase.instanceId).ok).toBe(true);
        expectRefused(check(r, vase), 'occupied');
    });

    it('refuses a surface piece with nothing under it', () => {
        expectRefused(check(room(), place('vase', 3, 3)), 'needs-surface');
    });

    it('accepts a surface piece on a table', () => {
        const r = room({ placed: [place('table', 2, 2)] });
        expect(check(r, place('vase', 2, 2)).ok).toBe(true);
        expect(check(r, place('vase', 3, 3)).ok).toBe(true);
    });

    it('refuses a surface piece on a host that has no slots', () => {
        const r = room({ placed: [place('chair_wood', 2, 2)] }); // card, no surfaceSlots
        expectRefused(check(r, place('vase', 2, 2)), 'needs-surface');
    });

    it('fills a host only to its declared slot count', () => {
        const table = place('table', 2, 2); // surfaceSlots: 2
        const r = room({ placed: [table, place('vase', 2, 2), place('teaset', 3, 2)] });
        expect(surfaceSlotsFree(r, table)).toBe(0);
        expectRefused(check(r, place('candle', 3, 3)), 'surface-full');
    });

    it('counts free slots per host, not per room', () => {
        const table = place('table', 2, 2);
        const other = place('driftwood_table', 5, 2);
        const r = room({ placed: [table, other, place('vase', 2, 2)] });
        expect(surfaceSlotsFree(r, table)).toBe(1);
        expect(surfaceSlotsFree(r, other)).toBe(2);
    });
});

describe('rule 4/5 — the yard and rotations', () => {
    it('refuses an indoors-only piece in the yard', () => {
        const yard: RoomLayout = { id: EXTERIOR_ID, w: 6, h: 4, placed: [] };
        expectRefused(check(yard, place('bookshelf', 1, 1), 4), 'outdoors-only');
        expect(check(yard, place('bench', 1, 1), 4).ok).toBe(true);
    });

    it('refuses a yard-only piece indoors — and takes it in the yard', () => {
        // The mirror of the rule above (doc 31 §4 D1): `outdoors` widens,
        // `yardOnly` narrows, and a house is scenery rather than furniture.
        expectRefused(check(room(), place('house_normal', 2, 2)), 'yard-only');
        const yard: RoomLayout = { id: EXTERIOR_ID, w: 8, h: 4, placed: [] };
        expect(check(yard, place('house_normal', 1, 1), 4).ok).toBe(true);
    });

    it('refuses a rotation the piece does not have', () => {
        const lamp = place('lamp', 2, 2);
        expectRefused(check(room(), { ...lamp, rot: 1 }), 'bad-rotation');
        const pot = place('pot', 2, 2);
        expectRefused(check(room(), { ...pot, rot: 2 }), 'bad-rotation');
        expect(check(room(), { ...pot, rot: 1 }).ok).toBe(true);
    });

    it('checks the ROTATED footprint against the bounds', () => {
        // bed is 2×3; at (6,1) it fits upright but not turned
        expect(check(room(), place('bed', 6, 1, 0)).ok).toBe(true);
        expectRefused(check(room(), place('bed', 6, 1, 1)), 'out-of-bounds');
    });

    it('refuses a piece whose declared layer contradicts the registry', () => {
        const forged = { ...place('table', 2, 2), layer: 'rug' as const };
        expectRefused(check(room(), forged), 'unknown-piece');
        expectRefused(check(room(), { ...place('lamp', 2, 2), furnitureId: 'nope' }), 'unknown-piece');
    });
});

describe('rule 6 — slot caps by tier', () => {
    it('reads the caps out of BALANCE', () => {
        for (let tier = 0; tier <= 4; tier++) {
            expect(slotCap(tier, false)).toBe(BALANCE.homeSlotsByTier[tier]);
            expect(slotCap(tier, true)).toBe(BALANCE.homeExteriorSlotsByTier[tier]);
        }
        // Out-of-range tiers clamp instead of returning undefined
        expect(slotCap(-3, false)).toBe(BALANCE.homeSlotsByTier[0]);
        expect(slotCap(99, false)).toBe(BALANCE.homeSlotsByTier[4]);
    });

    it('refuses the piece that would exceed the tier cap', () => {
        const cap = BALANCE.homeSlotsByTier[1];
        const r = room();
        const atCap = validatePlacement(
            { room: r, tier: 1, placedInBucket: cap },
            place('lamp', 2, 2),
        );
        expectRefused(atCap, 'slots-full');
        const underCap = validatePlacement(
            { room: r, tier: 1, placedInBucket: cap - 1 },
            place('lamp', 2, 2),
        );
        expect(underCap.ok).toBe(true);
    });

    it('does not charge a slot for MOVING a piece already placed', () => {
        const existing = place('lamp', 2, 2);
        const r = room({ placed: [existing] });
        const result = validatePlacement(
            {
                room: r,
                tier: 1,
                placedInBucket: BALANCE.homeSlotsByTier[1],
                movingInstanceId: existing.instanceId,
            },
            { ...existing, x: 4, y: 2 },
        );
        expect(result.ok).toBe(true);
    });

    it('gives the tent almost nothing and the yard its own budget', () => {
        expect(slotCap(0, false)).toBe(4);
        expect(slotCap(4, true)).toBe(12);
    });
});

describe('rule 7 — the door path stays open', () => {
    /** A 3-wide room whose only corridor is one cell across. */
    function corridorRoom(): RoomLayout {
        return { id: 'main', w: 3, h: 4, placed: [] };
    }

    it('refuses a placement that seals the only corridor', () => {
        // Room is 3 wide, wall row at y=0, door at (1,3). Blocking (0,2)
        // and (2,2) leaves (1,2) as the single way north.
        const r = corridorRoom();
        r.placed = [place('crate', 0, 2), place('crate', 2, 2)];
        expectRefused(check(r, place('crate', 1, 2)), 'blocks-door');
    });

    it('says so with an announceable reason, not just a colour', () => {
        const r = corridorRoom();
        r.placed = [place('crate', 0, 2), place('crate', 2, 2)];
        const result = check(r, place('crate', 1, 2));
        expect(result.ok).toBe(false);
        if (!result.ok) {
            expect(refusalKey(result.reason)).toBe('story.home.editor.blocked.blocks-door');
        }
    });

    it('refuses a placement standing ON the doorway', () => {
        const r = room();
        const door = roomDoor(r);
        expectRefused(check(r, place('crate', door.x, door.y)), 'blocks-door');
    });

    it('allows a rug across the corridor — you walk on rugs', () => {
        const r = corridorRoom();
        r.placed = [place('crate', 0, 2), place('crate', 2, 2)];
        expect(check(r, place('cushion', 1, 2)).ok).toBe(true);
        const door = roomDoor(r);
        expect(check(r, place('cushion', door.x, door.y)).ok).toBe(true);
    });

    it('allows a wall piece over the corridor — a painting hangs, it does not stand', () => {
        const r = room();
        // Fill the whole floor row below the wall except one gap, then hang
        // a painting above: the floor path is untouched.
        expect(check(r, place('painting_small', 3, 0)).ok).toBe(true);
    });

    it('refuses a placement that strands a corner even when the door is still reachable', () => {
        // The door keeps its own patch; the far corner is what gets sealed.
        const r: RoomLayout = { id: 'main', w: 4, h: 4, placed: [] };
        r.placed = [place('crate', 1, 1), place('crate', 1, 2)];
        // (0,1)+(0,2)+(0,3) are the west pocket, still open at (0,3)
        expect(unreachableCells(r)).toEqual([]);
        expectRefused(check(r, place('crate', 0, 3)), 'blocks-door');
    });

    it('lets a piece MOVE out of the corridor it was blocking', () => {
        const blocker = place('crate', 1, 2);
        const r: RoomLayout = {
            id: 'main',
            w: 3,
            h: 4,
            placed: [place('crate', 0, 2), place('crate', 2, 2), blocker],
        };
        // The saved room is sealed north of y=2. Moving the blocker down into
        // the door row re-opens the corridor…
        expect(check(r, { ...blocker, x: 0, y: 3 }, 1, blocker.instanceId).ok).toBe(true);
        // …but sliding it one cell north only moves the seal, so it stays refused
        expectRefused(check(r, { ...blocker, x: 1, y: 1 }, 1, blocker.instanceId), 'blocks-door');
    });

    it('never applies the door rule to the yard', () => {
        const yard: RoomLayout = { id: EXTERIOR_ID, w: 3, h: 3, placed: [] };
        yard.placed = [place('fence', 0, 1), place('fence', 2, 1)];
        expect(check(yard, place('fence', 1, 1), 4).ok).toBe(true);
    });

    it('exposes the raw BFS for the renderer', () => {
        const r = corridorRoom();
        r.placed = [place('crate', 0, 2), place('crate', 1, 2), place('crate', 2, 2)];
        const blocked = roomBlocked(r);
        const reach = reachableFrom(r, blocked, roomDoor(r));
        expect(reach.has('1,3')).toBe(true);
        expect(reach.has('1,1')).toBe(false);
        expect(unreachableCells(r).sort()).toEqual(['0,1', '1,1', '2,1']);
    });

    it('counts the wall row as unwalkable, not as furniture', () => {
        const r = room({ placed: [place('clock', 3, 0)] });
        expect(blockedCells(r.placed).size).toBe(0);
        expect(roomBlocked(r).size).toBe(r.w);
    });

    it('agrees with doorPathSurvives called directly', () => {
        const r = corridorRoom();
        r.placed = [place('crate', 0, 2), place('crate', 2, 2)];
        expect(doorPathSurvives(r, place('crate', 1, 2))).toBe(false);
        // One cell north seals the same corridor from the other side
        expect(doorPathSurvives(r, place('crate', 1, 1))).toBe(false);
        // Against the west wall, the corridor stays open
        expect(doorPathSurvives(r, place('crate', 0, 1))).toBe(true);
    });
});

describe('the back room\'s door (owner playtest 2026-11-21)', () => {
    /** The tier-3 house's main room, where the back room's door stands. */
    const main = (placed: PlacedItem[] = []): RoomLayout => ({ id: MAIN_ROOM_ID, w: 12, h: 8, placed });

    it('stands in the main room\'s back wall, three cells in from the right, once the house has a back room', () => {
        expect(roomsForTier(3)).toHaveLength(2);
        expect(backRoomDoor(main(), 3)).toEqual({ wall: { x: 9, y: 0 }, threshold: { x: 9, y: 1 } });
        expect(backRoomDoor(main(), 4)).toEqual(backRoomDoorCells(main()));
        expect(isWallCell(main(), backRoomDoorCells(main()).wall)).toBe(true);
        // Never the front door's column, so the two doors never share a line of cells.
        expect(backRoomDoorCells(main()).wall.x).not.toBe(roomDoor(main()).x);
    });

    it('is not there before the back room is bought, nor in any other room', () => {
        expect(backRoomDoor(main(), 2)).toBeNull();
        expect(backRoomDoor({ id: BACK_ROOM_ID, w: 8, h: 6 }, 3)).toBeNull();
        expect(backRoomDoor({ id: EXTERIOR_ID, w: 9, h: 9 }, 4)).toBeNull();
        expect(reservedDoorCells(main(), 2).size).toBe(0);
        expect([...reservedDoorCells(main(), 3)].sort()).toEqual(['9,0', '9,1']);
    });

    it('refuses a wall piece over the door, and anything at all on its step, a rug included', () => {
        expectRefused(check(main(), place('clock', 9, 0), 3), 'blocks-door');
        expectRefused(check(main(), place('crate', 9, 1), 3), 'blocks-door');
        expectRefused(check(main(), place('rug_round', 9, 1), 3), 'blocks-door');
        // A wide picture hung across it is refused too: any cell of the footprint counts.
        expectRefused(check(main(), place('painting_large', 8, 0), 3), 'blocks-door');
    });

    it('leaves the cells beside it free, and the same cells free before the deed', () => {
        expect(check(main(), place('clock', 8, 0), 3).ok).toBe(true);
        expect(check(main(), place('crate', 10, 1), 3).ok).toBe(true);
        expect(check(main(), place('clock', 9, 0), 2).ok).toBe(true);
        expect(check(main(), place('crate', 9, 1), 2).ok).toBe(true);
    });

    it('keeps the way to the door open: nothing may wall off its step', () => {
        // Crates either side of the step and one below leave it reachable; a
        // crate that closes the last way in is the door path rule's to refuse.
        const r = main([place('crate', 8, 1), place('crate', 10, 1)]);
        expectRefused(check(r, place('crate', 9, 2), 3), 'blocks-door');
    });
});

describe('lookups the editor leans on', () => {
    it('finds the topmost item under a cell', () => {
        const rug = place('rug_round', 2, 2);
        const table = place('table', 2, 2);
        const vase = place('vase', 2, 2);
        const r = room({ placed: [rug, table, vase] });
        expect(itemAt(r, { x: 2, y: 2 })?.instanceId).toBe(vase.instanceId);
        expect(itemAt(r, { x: 3, y: 3 })?.instanceId).toBe(table.instanceId);
        expect(itemAt(r, { x: 6, y: 4 })).toBeUndefined();
    });

    it('reads room shapes per tier out of BALANCE', () => {
        expect(roomsForTier(0)).toEqual([]);
        expect(roomsForTier(1)).toEqual([{ w: 8, h: 6 }]);
        expect(roomsForTier(2)).toEqual([{ w: 12, h: 8 }]);
        expect(roomsForTier(3)).toEqual([{ w: 12, h: 8 }, { w: 8, h: 6 }]);
        expect(roomsForTier(4)).toEqual(roomsForTier(3));
    });
});

/**
 * Continuous placements (doc 73 §5, H1): a piece may stand anywhere on the
 * 1/16-tile quantum and at any heading. Pieces meet as boxes, and the cell
 * structures cover every cell a box overlaps. Integer layouts are pinned
 * against the old cell rules in `placement-continuous.equivalence.spec.ts`.
 */
describe('placements off the grid (doc 73 H1)', () => {
    const at = (furnitureId: string, x: number, y: number, extra: Partial<PlacedItem> = {}): PlacedItem =>
        ({ ...place(furnitureId, 0, 0), x, y, ...extra });

    it('rasterizes a box to every cell it overlaps with positive area', () => {
        expect(boxCells({ x: 2, y: 2, w: 1, h: 1 })).toEqual([{ x: 2, y: 2 }]);
        expect(boxCells({ x: 0.5, y: 1, w: 1, h: 1 })).toEqual([{ x: 0, y: 1 }, { x: 1, y: 1 }]);
        expect(boxCells({ x: 1, y: 1.25, w: 1.5, h: 0.5 })).toEqual([{ x: 1, y: 1 }, { x: 2, y: 1 }]);
        // A box ending ON a cell edge does not reach into the next cell.
        expect(boxCells({ x: 0.5, y: 0, w: 1.5, h: 1 })).toEqual([{ x: 0, y: 0 }, { x: 1, y: 0 }]);
    });

    it('sizes a footprint by its heading: quarter-turns exactly, anything else by its bounds, rounded out', () => {
        const bed = getFurnitureDef('bed')!; // 2×3
        expect(footprintSize(bed, { rot: 0 })).toEqual({ w: 2, h: 3 });
        expect(footprintSize(bed, { rot: 1, heading: 90 })).toEqual({ w: 3, h: 2 });
        // An unnormalised heading still names its turn.
        expect(footprintSize(bed, { rot: 1, heading: -270 })).toEqual({ w: 3, h: 2 });
        // 30°: 2·cos30 + 3·sin30 = 3.232 → 3.25, 2·sin30 + 3·cos30 = 3.598 → 3.625.
        expect(footprintSize(bed, { rot: 0, heading: 30 })).toEqual({ w: 3.25, h: 3.625 });
        // A 1×1 turned 45° is √2 a side, rounded out to the sixteenth.
        expect(footprintSize(getFurnitureDef('crate')!, { rot: 1, heading: 45 })).toEqual({ w: 1.4375, h: 1.4375 });
        expect(footprintBox(bed, { x: 1.5, y: 2.25, rot: 0 })).toEqual({ x: 1.5, y: 2.25, w: 2, h: 3 });
        expect(footprintCells(getFurnitureDef('crate')!, { x: 2.5, y: 2.25, rot: 0 })).toHaveLength(4);
    });

    it('lets two pieces stand flush, and refuses any shared area', () => {
        // Both crates rasterize cell 2, and their boxes only touch.
        const left = at('crate', 1.5, 2);
        const r = room({ placed: [left] });
        expect(boxesOverlap(footprintBox(getFurnitureDef('crate')!, left), { x: 2.5, y: 2, w: 1, h: 1 })).toBe(false);
        expect(check(r, at('crate', 2.5, 2)).ok).toBe(true);
        expectRefused(check(r, at('crate', 2.4375, 2)), 'occupied');
        expectRefused(check(r, at('crate', 1.5, 2.9375)), 'occupied');
        expect(check(r, at('crate', 1.5, 3)).ok).toBe(true);
        // Moving a piece never collides with itself.
        expect(check(r, { ...left, x: 1.75 }, 1, left.instanceId).ok).toBe(true);
    });

    it('blocks every cell a standing piece overlaps, for the walker and the door path alike', () => {
        const crate = at('crate', 1.5, 2.5);
        expect([...blockedCells([crate])].sort()).toEqual(['1,2', '1,3', '2,2', '2,3']);
        const r = room({ placed: [crate] });
        expect(roomBlocked(r).has('2,3')).toBe(true);
        // A 3-wide corridor: the door is (1, 4). A crate across the two
        // left cells of row 2, off the grid, leaves the right one open…
        const corridor: RoomLayout = { id: 'main', w: 3, h: 5, placed: [at('crate', 0.5, 2)] };
        expect(check(corridor, at('crate', 0, 3)).ok).toBe(true);
        // …and a second one flush beside it, over the last open cell, seals
        // the back row off.
        expectRefused(check(corridor, at('crate', 1.5, 2)), 'blocks-door');
    });

    it('holds the walls and the room edge to every cell the box reaches', () => {
        const r = room();
        expectRefused(check(r, at('chair_wood', 3, 0.5)), 'wall-only-on-wall');
        expect(check(r, at('painting_small', 2.5, 0)).ok).toBe(true);
        expectRefused(check(r, at('painting_small', 2.5, 0.25)), 'not-a-wall-cell');
        expect(check(r, at('crate', 7, 3)).ok).toBe(true);
        expectRefused(check(r, at('crate', 7.0625, 3)), 'out-of-bounds');
        expectRefused(check(r, at('crate', -0.0625, 3)), 'out-of-bounds');
    });

    it('rests a surface piece on ONE host box that holds all of it', () => {
        const table = at('table', 2.5, 2.5); // 2×2, two slots
        const r = room({ placed: [table] });
        expect(surfaceHostUnder(r, { x: 3, y: 3, w: 1, h: 1 })).toBe(table);
        expect(check(r, at('vase', 3, 3)).ok).toBe(true);
        expect(check(r, at('vase', 3.5, 3.5)).ok).toBe(true);
        // Half off the table's left edge.
        expectRefused(check(r, at('vase', 2, 3)), 'needs-surface');
        // Two tables flush: a vase across the seam is on neither.
        const pair = room({ placed: [at('table', 1, 2), at('table', 3, 2)] });
        expectRefused(check(pair, at('vase', 2.5, 2)), 'needs-surface');
        // The slots count by area.
        const full = room({ placed: [table, at('vase', 2.5, 2.5), at('vase', 3.5, 3.5)] });
        expect(surfaceSlotsFree(full, table)).toBe(0);
        expectRefused(check(full, at('candle', 2.5, 3.5)), 'surface-full');
    });

    it('refuses a turn that does not agree with itself', () => {
        const r = room();
        expectRefused(check(r, at('crate', 3, 3, { rot: 1.5 as never })), 'bad-rotation');
        expectRefused(check(r, at('crate', 3, 3, { rot: 0, heading: 180 })), 'bad-rotation');
        expectRefused(check(r, at('crate', 3, 3, { rot: 0, heading: 360 })), 'bad-rotation');
        expectRefused(check(r, at('crate', 3, 3, { rot: 0, heading: Number.NaN })), 'bad-rotation');
        expect(check(r, at('crate', 3, 3, { rot: 2, heading: 180 })).ok).toBe(true);
        expect(check(r, at('crate', 3, 3, { rot: 0, heading: 44 })).ok).toBe(true);
        expect(check(r, at('crate', 3, 3, { rot: 1, heading: 46 })).ok).toBe(true);
        // The lamp has one view; any heading nearest another turn has no art.
        expectRefused(check(r, at('lamp', 3, 3, { rot: 1 as never, heading: 90 })), 'bad-rotation');
    });
});

describe('small decor on a top (#4859, perch rows)', () => {
    /** A doll on the table's top: the row says object, the placement says surface. */
    const perched = (furnitureId: string, x: number, y: number): PlacedItem =>
        ({ ...place(furnitureId, x, y), layer: 'surface', rules: PERCH_RULES });

    it('lets a perch row stand on a table, and on the floor as itself', () => {
        const table = place('table', 2, 2);
        const r = room({ placed: [table] });
        expect(getFurnitureDef('doll_eevee')!.layer).toBe('object');
        expect(check(r, perched('doll_eevee', 3, 3)).ok).toBe(true);
        expect(check(r, place('doll_eevee', 5, 3)).ok).toBe(true);
        // On the table's own cells at its own layer, the table is in the way.
        expect(check(room({ placed: [table, place('vase', 2, 2), place('vase', 3, 2)] }), place('doll_eevee', 3, 3)))
            .toEqual({ ok: false, reason: 'surface-full' });
    });

    it('judges a perched piece by the surface rules', () => {
        // No host under it.
        expectRefused(check(room(), perched('doll_eevee', 3, 3)), 'needs-surface');
        // A host with no slot left.
        const table = place('table', 2, 2);
        const full = room({ placed: [table, place('vase', 2, 2), place('teaset', 3, 2)] });
        expectRefused(check(full, perched('doll_eevee', 3, 3)), 'surface-full');
        // A host with no top at all.
        expectRefused(check(room({ placed: [place('chair_wood', 2, 2)] }), perched('doll_eevee', 2, 2)), 'needs-surface');
        // Two pieces on one place of the top.
        const doll = perched('doll_eevee', 3, 3);
        expectRefused(check(room({ placed: [table, doll] }), perched('trophy_gold', 3, 3)), 'occupied');
        // A perched piece and a surface row share the host's slots.
        expect(surfaceSlotsFree(room({ placed: [table, doll, place('vase', 2, 2)] }), table)).toBe(0);
        // Outdoors it is still the yard's rule: a doll is not made for it.
        const yard: RoomLayout = { id: EXTERIOR_ID, w: 6, h: 6, placed: [place('plank_table', 1, 2)] };
        expectRefused(check(yard, perched('doll_eevee', 1, 2), 4), 'outdoors-only');
        expect(check(yard, perched('clay_vase', 1, 2), 4).ok).toBe(true);
    });

    it('lets only a perch row onto a top, and never onto another layer', () => {
        const r = room({ placed: [place('table', 2, 2)] });
        expectRefused(check(r, { ...place('chest', 3, 3), layer: 'surface' }), 'unknown-piece');
        expectRefused(check(r, { ...place('doll_eevee', 5, 3), layer: 'rug' }), 'unknown-piece');
        expectRefused(check(r, { ...place('doll_eevee', 5, 0), layer: 'wall' }), 'unknown-piece');
        const doll = getFurnitureDef('doll_eevee')!;
        expect(layerAllowed(doll, 'object')).toBe(true);
        expect(layerAllowed(doll, 'surface')).toBe(true);
        expect(layerAllowed(doll, 'floor')).toBe(false);
        expect(layerAllowed(getFurnitureDef('chest')!, 'surface')).toBe(false);
        expect(layerAllowed(getFurnitureDef('vase')!, 'surface')).toBe(true);
        expect(isPerched(doll, { layer: 'surface' })).toBe(true);
        expect(isPerched(doll, { layer: 'object' })).toBe(false);
        expect(isPerched(getFurnitureDef('vase')!, { layer: 'surface' })).toBe(false);
    });

    it('rides on its host: no wall for a walker, no door it can seal, never the host itself', () => {
        const table = place('table', 2, 3);
        const doll = perched('doll_eevee', 3, 4);
        const r = room({ placed: [table, doll] });
        expect([...blockedCells(r.placed)].sort()).toEqual([...blockedCells([table])].sort());
        // The topmost thing under the cursor is the doll, and the table carries it.
        expect(itemAt(r, { x: 3, y: 4 })).toBe(doll);
        expect(itemAt(r, { x: 2, y: 3 })).toBe(table);
        expect(surfaceHostAt(r, { x: 3, y: 4 })).toBe(table);
        // The same doll on the floor stands like any other piece.
        const floorDoll = place('doll_eevee', 6, 3);
        expect(blockedCells([floorDoll]).has(cellKey(6, 3))).toBe(true);
    });

    it('is placed on the top it is aimed at while a slot is free, and on the floor otherwise', () => {
        const table = place('table', 2, 2);
        const r = room({ placed: [table] });
        const onTop = perchedPlacement(r, place('doll_eevee', 3, 3));
        expect(onTop).toMatchObject({ layer: 'surface', rules: PERCH_RULES });
        expect(check(r, onTop).ok).toBe(true);
        const onFloor = perchedPlacement(r, place('doll_eevee', 5, 3));
        expect(onFloor.layer).toBe('object');
        expect('rules' in onFloor).toBe(false);
        // Set back down on the floor, a perched doll drops its stamp.
        expect('rules' in perchedPlacement(r, { ...perched('doll_eevee', 5, 3) })).toBe(false);
        // Half off the table's edge is not on it.
        expect(perchedPlacement(r, { ...place('doll_eevee', 3, 3), x: 3.5 }).layer).toBe('object');
        // A full top: the floor's layer, refused for the top's reason.
        const full = room({ placed: [table, place('vase', 2, 2), place('teaset', 3, 2)] });
        const aimed = perchedPlacement(full, place('doll_eevee', 3, 3));
        expect(aimed.layer).toBe('object');
        expectRefused(check(full, aimed), 'surface-full');
        // Moving the doll already on that top keeps its own slot.
        const doll = perched('doll_eevee', 3, 3);
        const own = room({ placed: [table, place('vase', 2, 2), doll] });
        expect(perchedPlacement(own, { ...doll, x: 2, y: 3 }, doll.instanceId).layer).toBe('surface');
        // Any other row comes back as it was.
        const chest = place('chest', 3, 3);
        expect(perchedPlacement(r, chest)).toBe(chest);
    });

    it('raises the layout rules to the version that brought perching in', () => {
        expect(LAYOUT_RULES_VERSION).toBe(2);
        expect(PERCH_RULES).toBe(2);
        expect(isNewerLayoutRules({ rules: PERCH_RULES })).toBe(false);
        expect(isNewerLayoutRules({ rules: 3 })).toBe(true);
    });
});
