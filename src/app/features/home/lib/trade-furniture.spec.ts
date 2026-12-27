import { describe, expect, it } from 'vitest';

import type { CatalogPiece, DecorPiece } from '../view-3d/rooms/pack-room-decor';
import { BIG_HOME, DESIGN_ROOMS } from '../view-3d/rooms/pack-room';
import { HOME_PLAN_START, type HomePlan } from '../view-3d/rooms/home-plan';
import { YARD_ID } from '../view-3d/rooms/pack-yard';
import { freeWares, withoutTraded } from './trade-furniture';

const listed = (file: number, name: string, picture = name): CatalogPiece => ({ name, file, label: name, kind: 'chair', size: [1, 1, 1], picture, repeat: picture !== name });
const CATALOG = [listed(1, 'R1_Chair_1'), listed(1, 'R1_Chair_2', 'R1_Chair_1'), listed(1, 'R1_Lamp_1'), listed(2, 'R2_Bed_1')];
const piece = (id: string, file: number, name: string, on: string | null = null): DecorPiece => ({ id, file, name, x: 0, y: 0, z: 0, turn: 0, on });
const planWith = (wall: number, floor: number): HomePlan => ({ ...HOME_PLAN_START, rooms: [{ ...HOME_PLAN_START.rooms[0], floor, looks: { left: wall, back: wall, right: wall, front: wall } }] });
const free = (owned: Record<string, number>, rooms = {}) => Object.fromEntries(freeWares({ owned, rooms }, CATALOG));

describe('what of the home can be given away', () => {
    it('is what stands neither in the home nor in the yard; two alike are one ware', () => {
        const rooms = { [BIG_HOME.id]: { pieces: [piece('a', 1, 'R1_Chair_2')] }, [YARD_ID]: { pieces: [piece('b', 1, 'R1_Chair_1')] } };
        expect(free({ '1/R1_Chair_1': 3, '1/R1_Lamp_1': 1 }, rooms)).toEqual({ '1/R1_Chair_1': 1, '1/R1_Lamp_1': 1 });
        expect(free({ '1/R1_Chair_1': 2 }, rooms)).toEqual({});
    });

    it('does not count what stands in the template house, which has everything', () => {
        expect(free({ '1/R1_Lamp_1': 1 }, { [DESIGN_ROOMS[0].id]: { pieces: [piece('a', 1, 'R1_Lamp_1')] } })).toEqual({ '1/R1_Lamp_1': 1 });
    });

    it('keeps a wall and a floor that are up somewhere, and gives their second', () => {
        const rooms = { [BIG_HOME.id]: { plan: planWith(500, 501) } };
        expect(free({ 'Wall/500': 1, 'Floor/501': 2, 'Wall/502': 1 }, rooms)).toEqual({ 'Floor/501': 1, 'Wall/502': 1 });
    });

    it('never gives the walls and floors every home starts with', () => {
        const { floor, looks } = HOME_PLAN_START.rooms[1];
        expect(free({ [`Floor/${floor}`]: 2, [`Wall/${looks.back}`]: 2 })).toEqual({});
    });

    it('holds back a whole file where a standing piece of it is not known, and what no list has', () => {
        expect(free({ '1/R1_Lamp_1': 1, '2/R2_Bed_1': 1, '9/R9_Gone_1': 1 }, { [BIG_HOME.id]: { pieces: [piece('a', 1, 'R1_Mystery_1')] } })).toEqual({ '2/R2_Bed_1': 1 });
    });
});

describe('a room kept after a trade in another tab', () => {
    const wareOf = ({ file, name }: DecorPiece) => `${file}/${name}`;
    const pieces = [piece('a', 1, 'R1_Table_1'), piece('b', 1, 'R1_Lamp_1', 'a'), piece('c', 1, 'R1_Table_1')];

    it('loses no piece while nothing was given away', () => {
        const owned = { '1/R1_Table_1': 1 };
        expect(withoutTraded({ owned, rooms: {} }, BIG_HOME.id, { pieces }, owned, wareOf)).toEqual({ pieces });
    });

    it('stands only as many as are left, with what lay on the rest put away', () => {
        const kept = withoutTraded({ owned: { '1/R1_Table_1': 1, '1/R1_Lamp_1': 1 }, rooms: { [YARD_ID]: { pieces: [piece('y', 1, 'R1_Table_1')] } } }, BIG_HOME.id, { pieces }, { '1/R1_Table_1': 3, '1/R1_Lamp_1': 1 }, wareOf);
        expect(kept.pieces).toEqual([]);
        const one = withoutTraded({ owned: { '1/R1_Table_1': 1 }, rooms: {} }, BIG_HOME.id, { pieces }, { '1/R1_Table_1': 2 }, wareOf);
        expect(one.pieces?.map(({ id }) => id)).toEqual(['a', 'b']);
    });

    it('keeps the plan of before where a wall of the new one was given away', () => {
        const was = planWith(500, 501);
        const home = { owned: {}, rooms: { [BIG_HOME.id]: { plan: was } } };
        expect(withoutTraded(home, BIG_HOME.id, { plan: planWith(600, 501) }, { 'Wall/600': 1 }, wareOf).plan).toBe(was);
        expect(withoutTraded(home, BIG_HOME.id, { plan: planWith(600, 501) }, {}, wareOf).plan).toEqual(planWith(600, 501));
    });
});
