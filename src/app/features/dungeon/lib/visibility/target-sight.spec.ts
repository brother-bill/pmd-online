import { describe, expect, it } from 'vitest';
import { BALANCE } from '../../../../shared/config/balance.config';
import { canTarget } from './target-sight';
import { HALL_ROOM_INDEX, visibleTiles, type VisibilityState } from './visible-tiles';

/**
 * Z-targeting under darkness (doc 30 §1.3): you cannot target what you
 * cannot see — and the sight union that was already there still decides
 * everything else.
 *
 * The floor is the same one `visible-tiles.spec.ts` uses: a 20×10 grid whose
 * [5..9]×[3..6] rectangle is room 0. Every tile is walkable unless a test
 * says otherwise, so line-of-sight is open and any refusal below is the
 * darkness or the range, never a wall nobody declared.
 */

const HALL = HALL_ROOM_INDEX;
const roomIndexAt = (pos: { x: number; y: number }) =>
    pos.x >= 5 && pos.x <= 9 && pos.y >= 3 && pos.y <= 6 ? 0 : HALL;

function state(darkness: 'none' | 'dim' | 'dark', lit = false): VisibilityState {
    return {
        darkness,
        lit,
        width: 20,
        height: 10,
        roomIndexAt: (x, y) => roomIndexAt({ x, y }),
    };
}

const openFloor = { isWalkable: () => true, roomIndexAt };

describe('canTarget — the sight union, undarkened', () => {
    it('takes an adjacent enemy even through a clipped diagonal', () => {
        // Nothing walkable but the two tiles: adjacency short-circuits the
        // Bresenham test, which is exactly what the 2026-07-21 fix added.
        const deps = {
            isWalkable: (pos: { x: number; y: number }) =>
                (pos.x === 12 && pos.y === 8) || (pos.x === 13 && pos.y === 9),
            roomIndexAt,
        };
        expect(canTarget({ x: 12, y: 8 }, { x: 13, y: 9 }, deps)).toBe(true);
    });

    it('takes a room-mate across the room', () => {
        expect(canTarget({ x: 5, y: 3 }, { x: 9, y: 6 }, openFloor)).toBe(true);
    });

    it('takes a line-of-sight foe inside zTargetSight and refuses one past it', () => {
        const sight = BALANCE.zTargetSight;
        expect(canTarget({ x: 0, y: 9 }, { x: sight, y: 9 }, openFloor)).toBe(true);
        expect(canTarget({ x: 0, y: 9 }, { x: sight + 1, y: 9 }, openFloor)).toBe(false);
    });
});

describe('canTarget — darkness gates the union', () => {
    it('refuses a line-of-sight foe standing outside the dark hall radius', () => {
        const viewer = { x: 0, y: 9 };
        const area = visibleTiles(state('dark'), viewer);
        const target = { x: BALANCE.darknessSightTiles.dark + 1, y: 9 };

        // Undarkened it is a legal Z-target: open ground, inside zTargetSight.
        expect(canTarget(viewer, target, openFloor)).toBe(true);
        // In the dark it is simply not there.
        expect(canTarget(viewer, target, { ...openFloor, area })).toBe(false);
    });

    it('still takes an adjacent foe in the dark — they are inside the radius', () => {
        const viewer = { x: 0, y: 9 };
        const area = visibleTiles(state('dark'), viewer);
        expect(canTarget(viewer, { x: 1, y: 9 }, { ...openFloor, area })).toBe(true);
    });

    it('still takes a room-mate in the dark — the room you stand in is lit', () => {
        const viewer = { x: 5, y: 3 };
        const area = visibleTiles(state('dark'), viewer);
        expect(canTarget(viewer, { x: 9, y: 6 }, { ...openFloor, area })).toBe(true);
    });

    it('a Luminous-Orb-lit floor targets exactly like an undarkened one', () => {
        const viewer = { x: 0, y: 9 };
        const target = { x: BALANCE.zTargetSight, y: 9 };
        const lit = visibleTiles(state('dark', true), viewer);
        expect(canTarget(viewer, target, { ...openFloor, area: lit })).toBe(true);
    });

    it('a null area (no darkness on this floor) applies no gate at all', () => {
        const viewer = { x: 0, y: 9 };
        const target = { x: BALANCE.zTargetSight, y: 9 };
        expect(canTarget(viewer, target, { ...openFloor, area: null })).toBe(true);
    });
});
