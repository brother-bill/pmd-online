import { HOME_LIMITS, HomePackSchema, HomeYardSchema } from '@singularity/pmd-contracts';
import { describe, expect, it } from 'vitest';

import { HOME_PLAN_START } from './home-plan';
import { packForVisitors, spotsForVisitors, visitedHome, visitedYard, yardForVisitors } from './pack-home-visit';
import type { DecorPiece } from './pack-room-decor';
import { NATURE_FILE } from './pack-yard';

const piece = (over: Partial<DecorPiece> & { readonly id: string }): DecorPiece => ({ file: 1, name: over.id.split('+')[0], x: 0, y: 0, z: 0, turn: 0, on: null, ...over });
const CUP = piece({ id: 'R1_Cup_1+2', x: 1.2345, y: 0.756, z: -2.001, turn: -90, on: 'R1_Table_1' });
const TABLE = piece({ id: 'R1_Table_1', x: 1.2, z: -2, turn: 359.8 });

describe('a pack home for visitors', () => {
    it('comes out as it went in, to the centimeter, with the same ids', () => {
        const pack = packForVisitors({ plan: HOME_PLAN_START, pieces: [CUP, TABLE] }, HOME_PLAN_START)!;
        expect(HomePackSchema.parse(JSON.parse(JSON.stringify(pack)))).toEqual(pack);
        expect(pack.pieces).toEqual([{ f: 1, n: 'R1_Table_1', x: 1.2, z: -2 }, { f: 1, n: 'R1_Cup_1', c: 2, x: 1.23, y: 0.76, z: -2, t: 270, o: 0 }]);
        const { plan, pieces } = visitedHome(pack)!;
        expect(plan).toEqual(HOME_PLAN_START);
        expect(pieces).toEqual([{ ...TABLE, turn: 0 }, { ...CUP, x: 1.23, y: 0.76, z: -2, turn: 270 }]);
    });

    it('is of the first rooms where only furniture was saved, and none before any is', () => {
        const start = { ...HOME_PLAN_START, rooms: HOME_PLAN_START.rooms.slice(0, 1) };
        expect(packForVisitors({ pieces: [TABLE] }, start)!.rooms).toHaveLength(1);
        for (const bare of [{}, { pieces: [] }, { plan: HOME_PLAN_START }]) expect(packForVisitors(bare, start)).toBeNull();
    });

    it('leaves out the last pieces of a home too large to send, never one that others stand on', () => {
        const pile = Array.from({ length: HOME_LIMITS.packPieces }, (_, i) => piece({ id: `${'ル'.repeat(40)}+${i + 1}`, on: i % 2 ? null : `${'ル'.repeat(40)}+${i + 2}` }));
        const pack = packForVisitors({ pieces: pile }, HOME_PLAN_START)!;
        expect(pack.pieces.length).toBeGreaterThan(200);
        expect(pack.pieces.length).toBeLessThan(HOME_LIMITS.packPieces);
        expect(HomePackSchema.safeParse(pack).success).toBe(true);
        expect(pack.pieces.filter(({ o }) => o !== undefined).length).toBeGreaterThan(100);
    });

    it('brings its yard beside it: nothing for a bare one, and no more than may be sent', () => {
        const tree = piece({ id: 'BirchTree_1', file: NATURE_FILE, x: 6, z: -3.004 });
        const yard = yardForVisitors({ pieces: [CUP, TABLE, tree] })!;
        expect(HomeYardSchema.parse(JSON.parse(JSON.stringify(yard)))).toEqual(yard);
        expect(visitedYard(yard)).toEqual([{ ...TABLE, turn: 0 }, { ...CUP, x: 1.23, y: 0.76, z: -2, turn: 270 }, { ...tree, z: -3 }]);
        for (const bare of [{}, { pieces: [] }]) expect(yardForVisitors(bare)).toBeNull();
        const full = yardForVisitors({ pieces: Array.from({ length: 200 }, (_, i) => piece({ id: `R1_Chair_1+${i + 1}` })) })!;
        expect(full.pieces).toHaveLength(HOME_LIMITS.yardPieces);
        expect(visitedYard({ pieces: [yard.pieces[0], yard.pieces[0]] })).toEqual([]);
    });

    it('tells where the house stands on any camp, and the shop only on the one it was moved on', () => {
        const [house, shop] = [{ x: 1, y: 2 }, { x: -3, y: 0 }];
        expect(spotsForVisitors({ camp: 'forest', house, shop }, 'forest')).toEqual({ house, shop });
        expect(spotsForVisitors({ camp: 'forest', house, shop }, 'cliff')).toEqual({ house });
        expect(spotsForVisitors({ camp: 'forest', shop }, 'cliff')).toBeNull();
        expect(spotsForVisitors(undefined, 'cliff')).toBeNull();
    });

    it('is refused when its rooms lie over each other or two pieces go by one name', () => {
        const pack = packForVisitors({ pieces: [TABLE] }, HOME_PLAN_START)!;
        expect(visitedHome({ ...pack, rooms: [pack.rooms[0], { ...pack.rooms[1], x: 0 }] })).toBeNull();
        expect(visitedHome({ ...pack, pieces: [pack.pieces[0], pack.pieces[0]] })).toBeNull();
    });
});
