import { describe, expect, it } from 'vitest';
import { BALANCE } from '../../../../shared/config/balance.config';
import { darkened, darknessForFloor, DUNGEON_REGISTRY } from '../../../../shared/config/dungeon-registry';
import type { DarknessLevel } from '../../../../shared/config/dungeon-registry';
import { HALL_ROOM_INDEX, isVisible, visibleTiles, type VisibilityState } from './visible-tiles';

/**
 * The darkness rule (doc 30 §1.3), asserted on the one pure function every
 * consumer shares. If this file and the mask ever disagree, the mask is
 * wrong — it erases what this returns.
 */

const HALL = HALL_ROOM_INDEX;

/**
 * A 20×10 floor with one room: the rectangle [5..9]×[3..6] is room 0, and
 * everything else is hall. Small enough to reason about by hand, big enough
 * that a radius-2 box never touches the room from the far corridor.
 */
function floor(darkness: DarknessLevel, lit = false): VisibilityState {
    return {
        darkness,
        lit,
        width: 20,
        height: 10,
        roomIndexAt: (x, y) => (x >= 5 && x <= 9 && y >= 3 && y <= 6 ? 0 : HALL),
    };
}

function keys(area: { tiles: ReadonlySet<string> }): string[] {
    return [...area.tiles].sort();
}

describe('visibleTiles — the hall radius', () => {
    it('shows a chebyshev box of the level radius around the viewer', () => {
        const area = visibleTiles(floor('dark'), { x: 15, y: 8 });
        const radius = BALANCE.darknessSightTiles.dark;

        expect(area.unlimited).toBe(false);
        expect(area.radius).toBe(radius);
        expect(area.room).toBe(HALL);
        // Corners of the box in, one tile past it out.
        expect(isVisible(area, 15 + radius, 8 - radius)).toBe(true);
        expect(isVisible(area, 15 + radius + 1, 8)).toBe(false);
    });

    it('clamps the box to the floor — no negative or off-floor tiles', () => {
        const area = visibleTiles(floor('dark'), { x: 0, y: 0 });
        expect(keys(area).some(k => k.startsWith('-') || k.includes(',-'))).toBe(false);
        expect(isVisible(area, 0, 0)).toBe(true);
        expect(isVisible(area, 20, 0)).toBe(false);
    });

    it('a dim floor sees further than a dark one, and both are bounded', () => {
        const dim = visibleTiles(floor('dim'), { x: 15, y: 8 });
        const dark = visibleTiles(floor('dark'), { x: 15, y: 8 });
        expect(dim.radius).toBeGreaterThan(dark.radius);
        expect(dim.tiles.size).toBeGreaterThan(dark.tiles.size);
    });

    it('standing in a hall NEXT to a room does not light the room', () => {
        // x=11 is 2 tiles clear of the room's right edge (x=9).
        const area = visibleTiles(floor('dark'), { x: 12, y: 4 });
        expect(area.room).toBe(HALL);
        expect(isVisible(area, 6, 4)).toBe(false);
    });
});

describe('visibleTiles — the lit room', () => {
    it('lights the whole room plus its wall ring when you stand inside it', () => {
        const area = visibleTiles(floor('dark'), { x: 5, y: 3 });
        expect(area.room).toBe(0);
        // The room half is reported separately — the mask erases it flat to
        // its walls, and it must not be the sight box in disguise.
        expect(area.roomTiles.size).toBe(7 * 6); // 5x4 room + its one-tile ring
        expect([...area.roomTiles].every(k => area.tiles.has(k))).toBe(true);
        // The far corner of the room, well outside a radius-2 box.
        expect(isVisible(area, 9, 6)).toBe(true);
        // The ring: one tile of wall all the way round, so the room reads
        // as a room on the minimap.
        expect(isVisible(area, 4, 2)).toBe(true);
        expect(isVisible(area, 10, 7)).toBe(true);
        // Two tiles out is still dark.
        expect(isVisible(area, 11, 4)).toBe(false);
    });

    it('reports no room tiles at all from a hall', () => {
        const area = visibleTiles(floor('dark'), { x: 15, y: 8 });
        expect(area.roomTiles.size).toBe(0);
    });

    it('clamps the room ring to the floor', () => {
        const cornerRoom: VisibilityState = {
            darkness: 'dark',
            width: 20,
            height: 10,
            roomIndexAt: (x, y) => (x <= 1 && y <= 1 ? 0 : HALL),
        };
        const area = visibleTiles(cornerRoom, { x: 0, y: 0 });
        expect([...area.roomTiles].some(k => k.startsWith('-') || k.includes(',-'))).toBe(false);
    });
});

describe('visibleTiles — when nothing is hidden', () => {
    it('an undarkened floor is unlimited', () => {
        const area = visibleTiles(floor('none'), { x: 15, y: 8 });
        expect(area.unlimited).toBe(true);
        expect(area.radius).toBe(0);
        // The trap this exists for: `tiles` is EMPTY on a lit floor, so a
        // caller that asks `tiles.has` instead of `isVisible` sees a blind
        // floor where the player can actually see everything.
        expect(area.tiles.size).toBe(0);
        expect(isVisible(area, 0, 0)).toBe(true);
        expect(isVisible(area, 19, 9)).toBe(true);
    });

    it('a Luminous Orb lifts a dark floor entirely', () => {
        const dark = visibleTiles(floor('dark'), { x: 15, y: 8 });
        const lit = visibleTiles(floor('dark', true), { x: 15, y: 8 });
        expect(isVisible(dark, 0, 0)).toBe(false);
        expect(lit.unlimited).toBe(true);
        expect(isVisible(lit, 0, 0)).toBe(true);
    });
});

describe('darknessForFloor — the registry flag', () => {
    it('ships OFF: every one of the 104 dungeons is undarkened', () => {
        // Doc 30 §5 parks darkness with the owner. Turning a dungeon on is a
        // one-line edit to its registry row; this is the guard that makes
        // that edit a DELIBERATE one, per the handoff list.
        for (const dungeon of DUNGEON_REGISTRY) {
            expect(dungeon.darkness).toBeUndefined();
            expect(darknessForFloor(dungeon, 1)).toBe('none');
            expect(darknessForFloor(dungeon, dungeon.floors)).toBe('none');
        }
    });

    it('a whole-dungeon level applies to every floor', () => {
        expect(darknessForFloor({ darkness: 'dark' }, 1)).toBe('dark');
        expect(darknessForFloor({ darkness: 'dark' }, 40)).toBe('dark');
    });

    it('bands apply to their floors and leave the rest lit, first match wins', () => {
        const banded = {
            darkness: [
                { floors: [10, 12], level: 'dim' },
                { floors: [8, 20], level: 'dark' },
            ],
        } as const;
        expect(darknessForFloor(banded, 7)).toBe('none');
        expect(darknessForFloor(banded, 9)).toBe('dark');
        expect(darknessForFloor(banded, 11)).toBe('dim');
        expect(darknessForFloor(banded, 20)).toBe('dark');
        expect(darknessForFloor(banded, 21)).toBe('none');
    });

    it('darkened() is the one-line edit the handoff list proposes', () => {
        const row = DUNGEON_REGISTRY[69]; // Murky Cave, #70
        const dark = darkened(row, [{ floors: [48, 70], level: 'dark' }]);
        // The row is COPIED, never mutated — the registry is a shared
        // readonly array and a spec that darkened it in place would darken
        // it for every other spec in the worker (CLAUDE.md).
        expect(row.darkness).toBeUndefined();
        expect(darknessForFloor(dark, 47)).toBe('none');
        expect(darknessForFloor(dark, 48)).toBe('dark');
        expect(dark.id).toBe(row.id);
    });

    it('an absent dungeon (the pit, a raid) is never dark', () => {
        expect(darknessForFloor(undefined, 5)).toBe('none');
        expect(darknessForFloor(null, 5)).toBe('none');
    });
});
