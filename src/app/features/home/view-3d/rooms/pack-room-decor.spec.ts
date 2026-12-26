import { describe, expect, it } from 'vitest';

import { carry, familyOf, freshId, inPlaceOf, isShell, nextIn, parseDecor, pieceLabel, pieceName, putAway, readCatalog, type DecorPiece } from './pack-room-decor';

const piece = (id: string, x: number, y: number, z: number, on: string | null = null): DecorPiece => ({ id, file: 1, name: `R1_${id}`, x, y, z, turn: 0, on });
/** A cup on a tray on a table, and a chair by itself. */
const ROOM = [piece('table', 1, 0, 1), piece('tray', 1.5, 0.8, 1, 'table'), piece('cup', 1.5, 0.85, 1.2, 'tray'), piece('chair', 3, 0, 3)];
const at = (pieces: readonly DecorPiece[], id: string): DecorPiece => pieces.find(each => each.id === id)!;

describe('decorating: what stands on what', () => {
    it('carries a whole stack along, each thing keeping its place on the one below', () => {
        const moved = carry(ROOM, 'table', { x: 0, y: 0, z: 0, turn: 90 }, null);
        // A quarter turn takes +x to -z.
        expect(at(moved, 'tray')).toMatchObject({ on: 'table', turn: 90 });
        expect(at(moved, 'tray').x).toBeCloseTo(0);
        expect(at(moved, 'tray').z).toBeCloseTo(-0.5);
        expect(at(moved, 'cup').x).toBeCloseTo(0.2);
        expect(at(moved, 'cup').y).toBeCloseTo(0.85);
        expect(at(moved, 'chair')).toBe(ROOM[3]);
    });

    it('comes back to where it was after a full turn in steps', () => {
        let pieces: DecorPiece[] = [...ROOM];
        for (let step = 1; step <= 24; step++) pieces = carry(pieces, 'table', { ...at(pieces, 'table'), turn: step * 15 }, null);
        for (const before of ROOM) {
            expect(at(pieces, before.id).x).toBeCloseTo(before.x);
            expect(at(pieces, before.id).z).toBeCloseTo(before.z);
            expect(at(pieces, before.id).turn).toBeCloseTo(0);
        }
    });

    it('moves a cup off its tray without the tray, and never stands a table on its own cup', () => {
        const off = carry(ROOM, 'cup', { x: 3, y: 0.5, z: 3, turn: 0 }, 'chair');
        expect(at(off, 'cup').on).toBe('chair');
        expect(at(off, 'tray')).toBe(ROOM[1]);
        expect(at(carry(ROOM, 'table', { x: 0, y: 0, z: 0, turn: 0 }, 'cup'), 'table').on).toBeNull();
    });

    it('puts a table away with what is on it', () => {
        expect(putAway(ROOM, 'table').map(({ id }) => id)).toEqual(['chair']);
        expect([...familyOf(ROOM, 'tray')]).toEqual(['tray', 'cup']);
        // Two things each on the other end, rather than going round for ever.
        expect(familyOf([piece('a', 0, 0, 0, 'b'), piece('b', 0, 0, 0, 'a')], 'a').size).toBe(2);
    });

    it('gives a second copy an id of its own', () => {
        expect(freshId([...ROOM, piece('R1_cup+1', 0, 0, 0)], 'R1_cup')).toBe('R1_cup+2');
    });
});

describe('decorating: names', () => {
    it('never picks up the room itself, and does pick up what is only called after it', () => {
        for (const name of ['R1_Wall_2', 'R1_Floor_1', 'R2_WIndow_2', 'R4_Tiles_3', 'Window_1']) expect(isShell(name), name).toBe(true);
        for (const name of ['R1_Wall_Clock_1', 'R11_Floor_Lamp_1', 'R1_Curtains_1', 'R2_Wall_Lamp_2', 'R16_Floor_Animal_Lamp']) expect(isShell(name), name).toBe(false);
    });

    it('reads a name for people, and lists the pack without its walls', () => {
        expect(pieceLabel('R10_Coffee_Bag_2')).toBe('Coffee Bag');
        const listed = readCatalog({ pieces: [{ id: 'R1_Wall_1', room: 1 }, { id: 'R2_Chair_10', room: 2 }, { id: 'R2_Chair_2', room: 2 }, { id: 7 }] });
        expect(listed.map(({ label }) => label)).toEqual(['Chair 2', 'Chair 10']);
        expect(readCatalog({ pieces: [{ id: 'R2_Painting_1', room: 2, hangs: true }, { id: 'R2_Table_1', room: 2 }] }).map(({ hangs }) => hangs)).toEqual([true, undefined]);
        expect(pieceName({ label: 'Coffee Bag 2' })).toBe('Coffee Bag');
        expect(readCatalog(null)).toEqual([]);
        // Its room has no model of it: nobody could put it down.
        expect(readCatalog({ pieces: [{ id: 'R8_Pencil_5', room: 8 }, { id: 'R8_Pencil_4', room: 8 }] }).map(({ name }) => name)).toEqual(['R8_Pencil_4']);
    });
});

describe('decorating: a kept arrangement', () => {
    it('reads back what was kept, and nothing that is not an arrangement', () => {
        expect(parseDecor(JSON.parse(JSON.stringify(ROOM)))).toEqual(ROOM);
        for (const bad of [null, {}, [null], [{ ...ROOM[0], x: 'left' }], [{ ...ROOM[0], on: 4 }], [ROOM[0], ROOM[0]]]) expect(parseDecor(bad)).toBeNull();
    });
});

describe('furniture coming into a room that is already walked in', () => {
    const size: Record<string, number> = { table: 5, tray: 1, cup: 0.1, chair: 2 };
    const pack = (...here: string[]) => ({ has: (_file: number, name: string) => here.includes(name.slice(3)), bulk: ({ id }: DecorPiece) => size[id] });
    const ids = (pieces: readonly DecorPiece[]) => pieces.map(({ id }) => id);

    it('comes as its files land, the large pieces first, and nothing before what it stands on', () => {
        expect(ids(nextIn(ROOM, new Set(), pack('chair', 'tray', 'cup'), false))).toEqual(['chair']);
        expect(ids(nextIn(ROOM, new Set(), pack('chair', 'table', 'tray'), false))).toEqual(['table', 'chair']);
        expect(ids(nextIn(ROOM, new Set(['table', 'chair']), pack('chair', 'table', 'tray', 'cup'), false))).toEqual(['tray']);
    });

    it('leaves only a piece whose file never came behind, once nothing more is to come', () => {
        expect(ids(nextIn(ROOM, new Set(['chair']), pack('chair', 'tray', 'cup'), true))).toEqual(['tray', 'cup']);
    });
});

describe('two pieces in one place', () => {
    const piece = (id: string, name: string, x: number, y = 0): DecorPiece => ({ id, file: 1, name, x, y, z: 0, turn: 0, on: null });

    it('is only the very same place; anything else overlaps', () => {
        const sign = piece('a', 'R1_Sign_1', 1);
        expect(inPlaceOf(sign, [sign])).toBe(false);
        expect(inPlaceOf(sign, [piece('b', 'R1_Bush_1', 1)])).toBe(true);
        expect(inPlaceOf(sign, [piece('b', 'R1_Bush_1', 1.05)])).toBe(false);
        expect(inPlaceOf(sign, [piece('b', 'R1_Bush_1', 1, 0.5)])).toBe(false);
        // Two of one model keep further off, however they are turned.
        expect(inPlaceOf(sign, [{ ...piece('b', 'R1_Sign_1', 1.05), turn: 90 }])).toBe(true);
        expect(inPlaceOf(sign, [piece('b', 'R1_Sign_1', 1.1)])).toBe(false);
    });

    it('leaves the middle of a carpet to what stands on it', () => {
        expect(inPlaceOf(piece('a', 'R1_Table_1', 1), [piece('b', 'R1_Carpet_1', 1)])).toBe(false);
        expect(inPlaceOf(piece('a', 'R1_Carpet_2', 1), [piece('b', 'R1_Carpet_1', 1)])).toBe(true);
    });
});
