import { describe, expect, it } from 'vitest';

import { CRAFTING_TABLE_WARE as WARE } from '../../../shared/config/crafting-table-piece';
import { FURNITURE_SWAPS } from '../../../shared/config/furniture-swaps.config';
import { getFurnitureDef } from '../../../shared/config/furniture-registry';
import { EXTERIOR_ID } from '../../../shared/lib/home-layout/placement';
import { emptyPackHome, PACK_HOME_MOST, readPackHome, type PackHome } from '../view-3d/rooms/pack-home';
import type { DecorPiece } from '../view-3d/rooms/pack-room-decor';
import { YARD_ID } from '../view-3d/rooms/pack-yard';
import { BIG_HOME } from '../view-3d/rooms/pack-room';
import { hasTable, standTables, tableStands } from './crafting-table';
import { convert, CRAFTED_BEFORE, craftedBefore, oldPieces, readConverted } from './furniture-conversion';

const TABLE = 'crafting_table';
const old = (over: object = {}) => ({ instanceId: `${TABLE}-1`, furnitureId: TABLE, x: 1, y: 2, rot: 0, layer: 'object', ...over });
const yard = (...placed: object[]) => [{ id: 'main', w: 8, h: 6, placed: [old()] }, { id: EXTERIOR_ID, w: 7, h: 7, placed }];
/** What the conversion does to a home with so many old tables, `rooms` as saved. */
function converted(have: number, rooms: Record<string, unknown>[], home: PackHome = emptyPackHome(), terrain = 'forest'): PackHome {
    return standTables(home, convert(home, { [TABLE]: have }), { rooms, terrain });
}
const outside = (home: PackHome): readonly DecorPiece[] => home.rooms[YARD_ID]?.pieces ?? [];

describe('an old Crafting Table', () => {
    it('is the packs’ one at the same worth, and its owner is told nothing', () => {
        expect(FURNITURE_SWAPS.find(([id]) => id === TABLE)).toEqual([TABLE, WARE, 850, 850]);
        const home = converted(1, yard());
        expect(home.owned).toEqual({ [WARE]: 1 });
        expect(home.converted).toMatchObject({ done: { [TABLE]: 1 }, due: [], paid: { money: 0 } });
        // Beside other old furniture, that alone is told of.
        expect(convert(emptyPackHome(), { [TABLE]: 1, barrel: 1 }).converted.due.map(({ from }) => from)).toEqual([{ barrel: 1 }]);
    });

    it('that stood in the yard stands there still, on the same ground and turned the same way', () => {
        // Two cells wide and one deep, in a yard of seven by seven: its middle is at 2, 2.5 of them.
        expect(getFurnitureDef(TABLE)!.footprint).toEqual({ w: 2, h: 1 });
        const [table] = outside(converted(2, yard(old())));
        expect(table).toMatchObject({ file: 1606, name: 'R1606_Crafting_Table_1', x: -1.5, y: 0, z: -1, turn: 0, on: null });
        const [turned] = outside(converted(1, yard(old({ rot: 1 }))));
        expect(turned).toMatchObject({ x: -2, z: -0.5, turn: 270 });
        // It is read back from the save as it was written.
        const home = converted(1, yard(old()));
        expect(readPackHome([JSON.parse(JSON.stringify(home)) as Record<string, unknown>])).toEqual(home);
    });

    it('that stood in the old house or lay in storage is in the home’s list, not put out for them', () => {
        const home = converted(3, yard());
        expect(home.owned).toEqual({ [WARE]: 3 });
        expect(outside(home)).toEqual([]);
    });

    it('is out of the yard where the camp shows less ground than the save has', () => {
        const wide = [{ id: EXTERIOR_ID, w: 19, h: 19, placed: [old({ x: 0, y: 0 })] }];
        expect(outside(converted(1, wide, emptyPackHome(), 'spring'))).toEqual([]);
        expect(outside(converted(1, wide, emptyPackHome(), 'cliff'))).toHaveLength(1);
    });

    it('keeps what the yard has, and stands nowhere in a full one', () => {
        const piece = (i: number): DecorPiece => ({ id: `R1_Chair_1+${i}`, file: 1, name: 'R1_Chair_1', x: i, y: 0, z: 0, turn: 0, on: null });
        const full = Array.from({ length: PACK_HOME_MOST.yardPieces }, (_, i) => piece(i));
        const with_ = (pieces: DecorPiece[]): PackHome => ({ ...emptyPackHome(), rooms: { [YARD_ID]: { pieces } } });
        expect(outside(converted(1, yard(old()), with_([piece(1)]))).map(({ name }) => name)).toEqual(['R1_Chair_1', 'R1606_Crafting_Table_1']);
        const home = converted(1, yard(old()), with_(full));
        expect(outside(home)).toHaveLength(PACK_HOME_MOST.yardPieces);
        expect(home.owned[WARE]).toBe(1);
    });

    it('is one table however often it is converted, and is not put out again after it was put away', () => {
        const once = converted(1, yard(old()));
        expect(converted(1, yard(old()), once)).toBe(once);
        const away: PackHome = { ...once, rooms: { [YARD_ID]: { pieces: [] } } };
        const later = converted(2, yard(old()), away);
        expect(later.owned[WARE]).toBe(2);
        expect(outside(later)).toEqual([]);
    });

    it('is still one when a build from before this forgot that it was converted, and none once it was given away', () => {
        const once = converted(1, yard(old()));
        const forgot: PackHome = { ...once, converted: { ...once.converted, done: {} } };
        const again = converted(1, yard(old()), forgot);
        expect(again.owned[WARE]).toBe(1);
        expect(outside(again)).toHaveLength(1);
        const given: PackHome = { ...again, owned: {} };
        expect(converted(1, yard(old()), given)).toBe(given);
    });
});

describe('a player who could craft before the packs (player report 2026-12-30)', () => {
    /** The home after its conversion, from the old rooms, what lay in storage and the recipes known. */
    function after(rooms: Record<string, unknown>[], stored: string[], known: string[] = [], home: PackHome = emptyPackHome()): PackHome {
        const pieces = oldPieces(rooms, stored.map(itemId => ({ itemId, qty: 1 })));
        return convert(home, { ...pieces, ...craftedBefore(known, pieces) });
    }

    it('has a table still, wherever the old one was', () => {
        expect(after(yard(), []).owned[WARE]).toBe(1);
        expect(after(yard(old()).slice(1), []).owned[WARE]).toBe(1);
        expect(after([], [TABLE]).owned[WARE]).toBe(1);
    });

    it('is given one, once and told of it, who crafted at another station only or has upgraded a table that is gone', () => {
        for (const station of ['anvil', 'spinning_wheel', 'loom', 'sewing_machine', 'potters_wheel']) {
            const home = after([], [station]);
            expect(home.owned, station).toEqual({ [WARE]: 1 });
            expect(home.converted.due[0].from, station).toEqual({ [station]: 1, [CRAFTED_BEFORE]: 1 });
            expect(after([], [station], [], home), station).toBe(home);
        }
        expect(after([], [], ['crafting_table_level_2']).owned).toEqual({ [WARE]: 1 });
    });

    it('is given one though the live build paid the stations back already, and it costs nothing', () => {
        const paid = convert(emptyPackHome(), { anvil: 1 });
        const home = after([], ['anvil'], [], paid);
        expect(home.owned).toEqual({ [WARE]: 1 });
        expect(home.converted.paid).toEqual(paid.converted.paid);
        expect(home.converted.due.at(-1)).toMatchObject({ from: { [CRAFTED_BEFORE]: 1 }, money: 0, yard: 0, fishing: 0 });
    });

    it('is given none beside their own, nor for one they gave away, nor after a save and a load', () => {
        const both = after([], [TABLE, 'anvil']);
        expect(both.owned).toEqual({ [WARE]: 1 });
        expect(both.converted.due.map(({ from }) => from)).toEqual([{ anvil: 1 }]);
        const bought = after([], ['anvil'], [], { ...emptyPackHome(), owned: { [WARE]: 1 } });
        expect(bought.owned).toEqual({ [WARE]: 1 });
        const saved: PackHome = { ...both, owned: {}, converted: readConverted(JSON.parse(JSON.stringify(both.converted))) };
        expect(after([], [TABLE, 'anvil'], [], saved)).toBe(saved);
    });

    it('is not somebody who never could: they buy their first', () => {
        const home = emptyPackHome();
        expect(after([], ['barrel'], ['plank', 'patchwork_quilt_bed']).owned[WARE]).toBeUndefined();
        expect(hasTable(home, craftedBefore(['plank'], {}))).toBe(false);
        // And is not sold one while theirs still waits to be handed over.
        expect(hasTable(home, { anvil: 1, ...craftedBefore([], { anvil: 1 }) })).toBe(true);
    });
});

describe('whether the table is out', () => {
    it('is by the house and the yard, not by a room to try things in', () => {
        const table = { id: 'a', file: 1606, name: 'R1606_Crafting_Table_1', x: 0, y: 0, z: 0, turn: 0, on: null };
        expect(tableStands(emptyPackHome())).toBe(false);
        for (const [room, out] of [[BIG_HOME.id, true], [YARD_ID, true], ['template', false]] as const) {
            expect(tableStands({ rooms: { [room]: { pieces: [table] } } }), room).toBe(out);
        }
    });
});

describe('whether the Workshop shelf sells one', () => {
    it('is by the table at home, or an old one that still waits', () => {
        const home = emptyPackHome();
        expect(hasTable(home, {})).toBe(false);
        expect(hasTable(home, { [TABLE]: 1 })).toBe(true);
        expect(hasTable({ ...home, owned: { [WARE]: 1 } }, {})).toBe(true);
        const once = converted(1, yard());
        expect(hasTable(once, { [TABLE]: 1 })).toBe(true);
        // Given to a friend: they may buy another.
        expect(hasTable({ ...once, owned: {} }, { [TABLE]: 1 })).toBe(false);
    });
});
