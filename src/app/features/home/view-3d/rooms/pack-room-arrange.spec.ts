import { describe, expect, it } from 'vitest';

import { arrangeRoom, sortOf, type ArrangedPiece, type ArrangeRoom, type FloorRect } from './pack-room-arrange';

const piece = (name: string, x: number, z: number, more: Partial<ArrangedPiece> = {}): ArrangedPiece => ({
    id: name, file: 2, name, x, y: 0, z, turn: 0, on: null, mount: 'stand', faces: 0, standoff: 2, size: [1, 0.8, 1], ...more,
});
const FLOOR: FloorRect = { minX: -2.5, maxX: 2.5, minZ: -2.5, maxZ: 2.5 };
const CURTAIN = piece('R1_Curtains_1', 2, -2.4, { file: 1, mount: 'wall', size: [0.7, 3, 0.2], standoff: 0.1 });
const CHAIR = piece('R1_Chair_1', 0, 0, { file: 1 });
const TABLE = piece('R2_Table_4', 0, 0);
const JAR = piece('R2_Jar_1', 0.3, 0, { y: 0.8, on: TABLE.id, size: [0.1, 0.1, 0.1] });
const MIRROR = piece('R2_Mirror_1', 1, -2.45, { y: 1.2, mount: 'wall', size: [0.8, 1, 0.1], standoff: 0.05 });
const arrange = (pieces: readonly ArrangedPiece[], more: Partial<ArrangeRoom> = {}) => arrangeRoom({ id: '1', room: FLOOR, own: [CHAIR, CURTAIN], after: { room: FLOOR, pieces }, openings: [], ...more });
const find = (out: ReturnType<typeof arrange>, name: string) => out.pieces.find(each => each.name === name);

describe('furnishing a room after another', () => {
    it('lays the other out whole, with what stands on it, and leaves only its own curtains', () => {
        const out = arrange([TABLE, JAR, MIRROR]);
        expect(out.share).toBe(1);
        expect(out.pieces.map(({ name }) => name).sort()).toEqual([CURTAIN.name, JAR.name, MIRROR.name, TABLE.name].sort());
        expect(find(out, JAR.name)!.on).toBe(find(out, TABLE.name)!.id);
        expect(new Set(out.pieces.map(({ id }) => id)).size).toBe(4);
    });

    it('keeps what stood at a wall as near to it in a larger room, and what stood out in its share of the way', () => {
        const large = { minX: -5, maxX: 5, minZ: -4, maxZ: 4 };
        const out = arrange([piece('R2_Shelf_1', 2, -2.3, { size: [1, 2, 0.4], standoff: 0.2 }), TABLE], { room: large, own: [] });
        expect(find(out, 'R2_Shelf_1')).toMatchObject({ x: 4.5, z: -3.8 });
        expect(find(out, TABLE.name)).toMatchObject({ x: 0, z: 0 });
    });

    it('hangs and stands nothing over a door or a window, but goes beside it, or leaves it out', () => {
        const door = { min: { x: 0.3, y: 0, z: -2.9 }, max: { x: 1.7, y: 2.5, z: -2.5 } };
        const beside = find(arrange([MIRROR], { own: [], openings: [door] }), MIRROR.name)!;
        expect(beside.x - 0.4 >= 1.7 - 1e-6 || beside.x + 0.4 <= 0.3 + 1e-6).toBe(true);
        const wide = { min: { ...door.min, x: -2.5 }, max: { ...door.max, x: 2.5 } };
        expect(arrange([MIRROR], { own: [], openings: [wide] })).toEqual({ pieces: [], share: 0 });
        // What would stand in the way through, and what on a cabinet would hang over the window.
        expect(arrange([piece('R2_Cabinet_1', 1, -2, { standoff: 0.5 })], { own: [], openings: [wide] }).share).toBe(0);
        const over = { min: { ...wide.min, y: 1.2 }, max: wide.max };
        expect(arrange([piece('R2_Cabinet_1', 1, -2, { standoff: 0.5 })], { own: [], openings: [over] }).share).toBe(1);
    });

    it('leaves out what is too big for the room, and lays out no balcony indoors', () => {
        const out = arrange([piece('R2_Table_9', 0, 0, { size: [6, 0.8, 1] }), piece('R2_Barbecue_1', 0, 1)]);
        expect(out.pieces.map(({ name }) => name)).toEqual([CURTAIN.name]);
    });

    it('leaves nothing in the air that stood on the other room itself, a sill or a platform', () => {
        const sill = { y: 1.16, standoff: 0.2, size: [0.2, 0.2, 0.2] as const };
        const abacus = piece('R2_Abacus_1', 1, -2.3, sill);
        const alone = find(arrange([abacus], { own: [] }), abacus.name)!;
        expect(alone).toMatchObject({ y: 0, on: null });
        // On a table things stand on already, clear of them.
        const out = arrange([TABLE, JAR, abacus, piece('R2_Plant_1', 2, -2.2, { ...sill, size: [0.5, 0.9, 0.5] })], { own: [] });
        const put = find(out, abacus.name)!;
        expect(put).toMatchObject({ y: 0.8, on: find(out, TABLE.name)!.id });
        const jar = find(out, JAR.name)!;
        expect(Math.max(Math.abs(put.x - jar.x), Math.abs(put.z - jar.z))).toBeGreaterThanOrEqual(0.15);
        // Too large for a table top: the floor.
        expect(find(out, 'R2_Plant_1')).toMatchObject({ y: 0, on: null });
        // A bath's top is only its rim.
        const bath = piece('R2_Bath_1', 0, 0);
        const soap = piece('R2_Soap_1', 0.4, 0, { y: 0.8, on: bath.id, size: [0.1, 0.1, 0.1] });
        expect(find(arrange([bath, soap, abacus], { own: [] }), abacus.name)).toMatchObject({ y: 0, on: null });
        // And what stands on it comes down with it.
        const cabinet = piece('R2_Cabinet_1', 0, 0, { y: 0.15 });
        const cup = piece('R2_Cup_1', 0, 0, { y: 0.95, on: cabinet.id, size: [0.1, 0.1, 0.1] });
        const both = arrange([cabinet, cup], { own: [] });
        expect(find(both, cabinet.name)!.y).toBe(0);
        expect(find(both, cup.name)!.y).toBeCloseTo(0.8);
    });

    it('hangs what hung on a board of the other room on the wall itself', () => {
        const note = piece('R2_Note_1', 1, -2.2, { y: 1.8, mount: 'wall', size: [0.6, 0.6, 0.1], standoff: 0.3 });
        expect(find(arrange([note], { own: [] }), note.name)!.z).toBeCloseTo(-2.42);
    });

    it('leaves out what hangs from a ceiling where there is none', () => {
        const lamp = piece('R2_Lamp_1', 0, 0, { y: 2.4, mount: 'free', size: [0.4, 0.8, 0.4] });
        expect(arrange([lamp], { own: [] }).share).toBe(1);
        expect(arrange([lamp], { own: [], open: true }).pieces).toEqual([]);
    });

    it('comes to an end even where two pieces say they hold each other up', () => {
        const ring = [piece('R2_Box_1', 0, 0, { on: 'R2_Box_2' }), piece('R2_Box_2', 0, 0, { on: 'R2_Box_1' })];
        expect(arrange(ring).pieces.length).toBeGreaterThan(0);
    });

    it('knows a sofa for a couch, and a poster for a painting', () => {
        expect(sortOf('R1_Sofa_1')).toBe(sortOf('R7_Couch_1'));
        expect(sortOf('R1_Poster_1')).toBe(sortOf('R2_Painting_3'));
        expect(sortOf('R1_Table_1')).not.toBe(sortOf('R1_Chair_1'));
    });
});
