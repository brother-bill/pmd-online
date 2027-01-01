import { describe, expect, it } from 'vitest';
import { BALANCE } from '../../config/balance.config';
import { getFurnitureDef } from '../../config/furniture-registry';
import { EXTERIOR_ID, footprintBox, perchedPlacement, validatePlacement } from './placement';
import type { PlacedItem, Pose, RoomLayout } from './placement';
import { snapFreePose } from './snap';
import type { SnapRules } from './snap';
import { useFurnitureShapes } from '../../../../testing/furniture-shapes';

useFurnitureShapes();

/** An 8×6 cabin room (tier 1) unless a row says otherwise. */
function room(placed: PlacedItem[] = [], overrides: Partial<RoomLayout> = {}): RoomLayout {
    return { id: 'main', w: 8, h: 6, placed, ...overrides };
}

let counter = 0;
function piece(furnitureId: string, x: number, y: number, rot: 0 | 1 | 2 | 3 = 0): PlacedItem {
    return { instanceId: `${furnitureId}-${counter++}`, furnitureId, x, y, rot, layer: getFurnitureDef(furnitureId)!.layer };
}

const RULES: SnapRules = { tier: 1, placedInBucket: 0 };

function snap(r: RoomLayout, furnitureId: string, pose: Pose, movingId?: string, rules: SnapRules = RULES): Pose {
    return snapFreePose(r, getFurnitureDef(furnitureId)!, pose, movingId, rules);
}

const at = (x: number, y: number, rot: 0 | 1 | 2 | 3 = 0): Pose => ({ x, y, rot });

describe('snapFreePose (#4859: Free placement snaps flush)', () => {
    it('reaches a quarter tile, no further', () => {
        expect(BALANCE.homeFreeSnapTiles).toBe(0.25);
    });

    // A table is 2×2, a chair 1×1, a rug 2×2, a small painting 1×1 on the wall.
    const ROWS: {
        name: string;
        room: () => RoomLayout;
        piece: string;
        pose: Pose;
        expected: { x: number; y: number };
    }[] = [
        // ── the room ──
        { name: 'left wall: a left edge within reach goes flush on x = 0', room: () => room(), piece: 'chair_wood', pose: at(0.25, 3.5), expected: { x: 0, y: 3.5 } },
        { name: 'right wall: a right edge within reach goes flush on x = w', room: () => room(), piece: 'table', pose: at(5.8125, 3.5), expected: { x: 6, y: 3.5 } },
        { name: 'front edge: a bottom edge within reach goes flush on y = h', room: () => room(), piece: 'table', pose: at(4.5, 3.875), expected: { x: 4.5, y: 4 } },
        { name: 'back wall line: a top edge just under y = 1 goes flush against it', room: () => room(), piece: 'chair_wood', pose: at(3.5, 1.1875), expected: { x: 3.5, y: 1 } },
        { name: 'a corner: both axes snap at once', room: () => room(), piece: 'chair_wood', pose: at(0.125, 1.25), expected: { x: 0, y: 1 } },
        { name: 'just past reach: nothing moves', room: () => room(), piece: 'chair_wood', pose: at(0.3125, 1.3125), expected: { x: 0.3125, y: 1.3125 } },
        { name: 'already flush stays flush: a 0 pull beats every other line', room: () => room([piece('chair_wood', 1.125, 3)]), piece: 'chair_wood', pose: at(0, 3), expected: { x: 0, y: 3 } },
        { name: 'a wall piece hangs from the top of the wall row', room: () => room(), piece: 'painting_small', pose: at(3.5, 0), expected: { x: 3.5, y: 0 } },
        { name: 'a wall piece slides flush onto a room corner along the wall', room: () => room(), piece: 'painting_small', pose: at(6.875, 0), expected: { x: 7, y: 0 } },
        { name: 'the yard has no wall line: its top edge goes to y = 0', room: () => room([], { id: EXTERIOR_ID, w: 8, h: 6 }), piece: 'sign', pose: at(3.5, 0.1875), expected: { x: 3.5, y: 0 } },

        // ── other pieces on the same layer ──
        { name: 'edge to edge: a chair just right of a table goes flush on its right edge', room: () => room([piece('table', 2, 2)]), piece: 'chair_wood', pose: at(4.1875, 2.5), expected: { x: 4, y: 2.5 } },
        { name: 'edge to edge: a chair just left of a table goes flush on its left edge', room: () => room([piece('table', 2, 2)]), piece: 'chair_wood', pose: at(0.875, 2.5), expected: { x: 1, y: 2.5 } },
        { name: 'edge to edge below: a chair under a table goes flush on its bottom edge', room: () => room([piece('table', 2, 2)]), piece: 'chair_wood', pose: at(2.5, 4.125), expected: { x: 2.5, y: 4 } },
        { name: 'aligned: flush below a table, its left edge lines up with the table\'s', room: () => room([piece('table', 2, 2)]), piece: 'chair_wood', pose: at(2.125, 4.125), expected: { x: 2, y: 4 } },
        { name: 'aligned: flush beside a table, its top edge lines up with the table\'s', room: () => room([piece('table', 2, 2)]), piece: 'chair_wood', pose: at(4.0625, 2.1875), expected: { x: 4, y: 2 } },
        { name: 'aligned: the right edges line up too', room: () => room([piece('table', 2, 2)]), piece: 'chair_wood', pose: at(2.8125, 4), expected: { x: 3, y: 4 } },
        { name: 'a piece off a free point snaps onto that point\'s edge, not the grid', room: () => room([piece('table', 2.375, 2)]), piece: 'chair_wood', pose: at(4.5, 2.5), expected: { x: 4.375, y: 2.5 } },
        { name: 'a far piece is not a target: its edge across the room pulls nothing', room: () => room([piece('chair_wood', 6, 5)]), piece: 'chair_wood', pose: at(4.875, 2.5), expected: { x: 4.875, y: 2.5 } },
        { name: 'another layer is not a target: a rug\'s edge does not pull a chair', room: () => room([piece('rug_round', 2, 2)]), piece: 'chair_wood', pose: at(4.125, 2.5), expected: { x: 4.125, y: 2.5 } },
        { name: 'rugs snap to rugs', room: () => room([piece('rug_round', 2, 2)]), piece: 'rug_round', pose: at(4.1875, 2), expected: { x: 4, y: 2 } },
        { name: 'the nearest of two targets wins', room: () => room([piece('chair_wood', 3, 2), piece('chair_wood', 5.25, 2)]), piece: 'chair_wood', pose: at(4.1875, 2.5), expected: { x: 4.25, y: 2.5 } },
        { name: 'the piece being moved is not its own target', room: () => room([{ ...piece('chair_wood', 4, 2.5), instanceId: 'mover' }]), piece: 'chair_wood', pose: at(4.125, 2.5), expected: { x: 4.125, y: 2.5 } },

        // ── a surface piece and its host ──
        { name: 'a vase aligns with its table\'s left edge, from inside', room: () => room([piece('table', 2, 2)]), piece: 'vase', pose: at(2.1875, 2.5), expected: { x: 2, y: 2.5 } },
        { name: 'a vase aligns with its table\'s right and bottom edges', room: () => room([piece('table', 2, 2)]), piece: 'vase', pose: at(2.8125, 2.875), expected: { x: 3, y: 3 } },
        { name: 'a vase a sliver off its table\'s edge is pulled back onto it', room: () => room([piece('table', 2, 2)]), piece: 'vase', pose: at(3.125, 2.5), expected: { x: 3, y: 2.5 } },
        { name: 'a vase snaps flush beside another vase on the same table', room: () => room([piece('table', 2, 2), piece('vase', 2, 2)]), piece: 'vase', pose: at(3.0625, 2.0625), expected: { x: 3, y: 2 } },

        // ── a perch row: on a top, or on the floor (#4859) ──
        { name: 'a doll a sliver off its table\'s edge is pulled back onto the top', room: () => room([piece('table', 2, 2)]), piece: 'doll_eevee', pose: at(3.125, 2.5), expected: { x: 3, y: 2.5 } },
        { name: 'a doll on the floor beside a table goes flush on its edge', room: () => room([piece('table', 2, 2)]), piece: 'doll_eevee', pose: at(4.1875, 2.5), expected: { x: 4, y: 2.5 } },
        { name: 'a doll on a top snaps flush beside a vase there', room: () => room([piece('table', 2, 2), piece('vase', 2, 2)]), piece: 'doll_eevee', pose: at(3.0625, 2.0625), expected: { x: 3, y: 2 } },

        // ── refused snaps keep the pointed pose ──
        { name: 'a snap onto the doorway is dropped, and the pose stays as pointed', room: () => room([piece('table', 1, 4)]), piece: 'chair_wood', pose: at(3.125, 4.875), expected: { x: 3.125, y: 4.875 } },
        { name: 'a garden piece is never snapped', room: () => room([], { id: EXTERIOR_ID, w: 8, h: 6 }), piece: 'crop_bed_reviver', pose: at(0.125, 0.125), expected: { x: 0.125, y: 0.125 } },
    ];

    for (const row of ROWS) {
        it(row.name, () => {
            const r = row.room();
            const movingId = r.placed.find(item => item.instanceId === 'mover')?.instanceId;
            const result = snap(r, row.piece, row.pose, movingId, { ...RULES, placedInBucket: r.placed.length });
            expect({ x: result.x, y: result.y }).toEqual(row.expected);
        });
    }

    it('every snapped pose in the table is one validatePlacement accepts', () => {
        for (const row of ROWS) {
            const r = row.room();
            const movingId = r.placed.find(item => item.instanceId === 'mover')?.instanceId;
            const result = snap(r, row.piece, row.pose, movingId, { ...RULES, placedInBucket: r.placed.length });
            if (result.x === row.pose.x && result.y === row.pose.y) continue;
            const def = getFurnitureDef(row.piece)!;
            // Where the editor would put it: a perch row aimed at a top goes on it.
            const probe = perchedPlacement(r, { instanceId: 'probe', furnitureId: def.id, layer: def.layer, ...result }, movingId);
            const verdict = validatePlacement(
                { room: r, tier: 1, placedInBucket: r.placed.length, movingInstanceId: movingId },
                probe,
            );
            expect(verdict, row.name).toEqual({ ok: true });
        }
    });

    it('a quarter-turned piece snaps by its turned box', () => {
        const def = getFurnitureDef('table')!;
        const turned = at(5.875, 3.5, 1);
        const box = footprintBox(def, turned);
        const result = snap(room(), 'table', turned);
        expect(result.x + box.w).toBe(8);
    });

    it('a free heading snaps by the bounds of its turned box', () => {
        const pose: Pose = { x: 0.1875, y: 2.5, rot: 0, heading: 30 };
        const result = snap(room(), 'chair_wood', pose);
        expect(result).toEqual({ ...pose, x: 0 });
    });

    it('keeps every other field of the pose, and returns the same object when nothing moves', () => {
        const pose = { x: 3.5, y: 3.5, rot: 0 as const, heading: 0 };
        expect(snap(room(), 'chair_wood', pose)).toBe(pose);
        expect(snap(room(), 'chair_wood', { ...pose, x: 0.0625 })).toEqual({ ...pose, x: 0 });
    });

    it('a new piece over a full bucket is refused either way, and keeps the pointed pose', () => {
        const result = snap(room(), 'chair_wood', at(0.125, 3.5), undefined, { tier: 1, placedInBucket: BALANCE.homeSlotsByTier[1] });
        expect(result).toEqual(at(0.125, 3.5));
    });

    it('a snap the ground refuses is dropped: a pull onto a neighbor that would reach a cell off your ground', () => {
        // The pull is to the sign's left edge, 1/8 tile right, which reaches into cell (2,3).
        const yard = room([piece('sign', 2.125, 4)], { id: EXTERIOR_ID, w: 8, h: 6 });
        const rules: SnapRules = { tier: 1, placedInBucket: 1 };
        expect(snap(yard, 'sign', at(1, 3), undefined, rules)).toEqual(at(1.125, 3));
        expect(snap(yard, 'sign', at(1, 3), undefined, { ...rules, blockedGround: new Set(['2,3']) })).toEqual(at(1, 3));
    });
});
