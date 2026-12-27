import { convert, OLD_FURNITURE } from '../../lib/furniture-conversion';
import { SAVE_LIMITS } from '@singularity/pmd-contracts';
import { describe, expect, it } from 'vitest';

import { BIG_HOME, DESIGN_ROOMS } from './pack-room';
import { emptyPackHome, PACK_HOME_MOST, mostPieces, readPackHome } from './pack-home';
import { YARD_ID } from './pack-yard';

const times = <T>(count: number, make: (index: number) => T): T[] => Array.from({ length: count }, (_, index) => make(index));
/** Nineteen in twenty of the packs' 9,187 names are no longer than this (22 letters; the middle one is 14). The fullest pack room holds 189 pieces of 75 kinds. */
const NAME = 'R104_Wall_Decoration_1';
const piece = (index: number) => ({ id: `${NAME}-${index}`, file: 104, name: NAME, x: -12.345, y: 1.234, z: -12.345, turn: -1.571, on: `${NAME}-${index + 1}` });
const ware = (index: number) => `104/${NAME}_${index}`;

/** Everything the game lets one player keep, and `more` of each past it. */
function full(more = 0) {
    const pieces = times(PACK_HOME_MOST.pieces + more, piece);
    return {
        id: 'pack-home',
        rooms: Object.fromEntries([BIG_HOME, { id: YARD_ID }, ...DESIGN_ROOMS].map(({ id }) => [id, { pieces: pieces.map((each, index) => (index === pieces.length - 1 ? { ...each, on: null } : each)) }])),
        owned: Object.fromEntries(times(PACK_HOME_MOST.wares + more, index => [ware(index), 12])),
        tracked: times(PACK_HOME_MOST.tracked + more, ware),
        designs: times(PACK_HOME_MOST.designs + more, index => ({ id: `room-${index}`, wares: times(PACK_HOME_MOST.designWares + more, ware) })),
        // Every old piece there is, twelve of each, not yet told.
        trades: times(PACK_HOME_MOST.trades + more, index => `${String(index).padStart(22, 'A')}:back`),
        converted: convert(emptyPackHome(), Object.fromEntries([...OLD_FURNITURE.keys()].map(id => [id, 12]))).converted,
    };
}

describe('the packs’ home in the save', () => {
    it('leaves the old home its 128 KB of the save’s limit when it is as full as the game lets it be', () => {
        const home = readPackHome([full()]);
        expect(Object.entries(home.rooms).every(([id, { pieces }]) => pieces?.length === mostPieces(id))).toBe(true);
        expect(Object.keys(home.owned)).toHaveLength(PACK_HOME_MOST.wares);
        expect(new TextEncoder().encode(JSON.stringify(home)).length).toBeLessThan(SAVE_LIMITS.homeBytes - 128 * 1024);
    });

    it('keeps where the house and the shop were moved, and forgets a place that is none', () => {
        const spots = { camp: 'forest', house: { x: 2, y: -1 } };
        expect(readPackHome([{ id: 'pack-home', spots }]).spots).toEqual(spots);
        expect(readPackHome([{ id: 'pack-home', spots: { camp: 'forest', house: { x: 0, y: 0 } } }])).not.toHaveProperty('spots');
    });

    it('keeps the mark of the last list that was bought, and no other thing for one', () => {
        expect(readPackHome([{ id: 'pack-home', bought: 'm1' }]).bought).toBe('m1');
        expect(readPackHome([{ id: 'pack-home', bought: 5 }])).not.toHaveProperty('bought');
    });

    it('reads no more than that back, the newest marks first', () => {
        const home = readPackHome([full(3)]);
        expect(home.rooms[BIG_HOME.id].pieces).toHaveLength(PACK_HOME_MOST.pieces);
        expect(home.rooms[YARD_ID].pieces).toHaveLength(PACK_HOME_MOST.yardPieces);
        expect(Object.keys(home.owned)).toHaveLength(PACK_HOME_MOST.wares + 3);
        expect(home.tracked).toHaveLength(PACK_HOME_MOST.tracked);
        expect(home.tracked.at(-1)).toBe(ware(PACK_HOME_MOST.tracked + 2));
        expect(home.trades).toHaveLength(PACK_HOME_MOST.trades);
        expect(home.designs.map(({ id }) => id)).toEqual(times(PACK_HOME_MOST.designs, index => `room-${index + 3}`));
    });
});
