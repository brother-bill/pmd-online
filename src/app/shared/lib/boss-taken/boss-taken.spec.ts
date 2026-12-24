import { describe, expect, it } from 'vitest';

import { BOSS_MARKS_MAX, bossWasTaken, withBossTaken, type BossMet } from './boss-taken';

const boss = (over: Partial<BossMet> = {}): BossMet => ({ dungeonId: 'mt-thunder', runSeed: 7919, coatSalt: 4242, floor: 10, ...over });

/** Which bosses a save was given, apart from its parked runs (owner 2026-12-23). */
describe('boss-taken', () => {
    it('knows a boss by its run and floor: another floor, dungeon, seed or run of the seed is another boss', () => {
        const record = withBossTaken(undefined, boss(), true);
        expect(bossWasTaken(record, boss())).toBe(true);
        for (const other of [{ floor: 5 }, { dungeonId: 'the-pit' }, { runSeed: 1 }, { coatSalt: 1 }]) {
            expect(bossWasTaken(record, boss(other))).toBe(false);
        }
    });

    it('knows each member of a group boss by its slot, and never one for the other', () => {
        const record = withBossTaken(undefined, boss({ slot: 1 }), true);
        expect(bossWasTaken(record, boss({ slot: 1 }))).toBe(true);
        expect(bossWasTaken(record, boss({ slot: 0 }))).toBe(false);
        expect(bossWasTaken(record, boss())).toBe(false);
        expect(bossWasTaken(withBossTaken(undefined, boss(), true), boss({ slot: 0 }))).toBe(false);
        expect(withBossTaken(record, boss({ slot: 1 }), false).marks).toEqual([]);
    });

    it('takes a mark back, and keeps the others', () => {
        const both = withBossTaken(withBossTaken(undefined, boss(), true), boss({ floor: 5 }), true);
        const one = withBossTaken(both, boss(), false);
        expect(bossWasTaken(one, boss())).toBe(false);
        expect(bossWasTaken(one, boss({ floor: 5 }))).toBe(true);
    });

    it('holds the newest marks only, a boss marked again counting as new', () => {
        let record = withBossTaken(undefined, boss({ floor: 1 }), true);
        for (let floor = 2; floor <= BOSS_MARKS_MAX; floor++) record = withBossTaken(record, boss({ floor }), true);
        record = withBossTaken(record, boss({ floor: 1 }), true);
        expect(record.marks).toHaveLength(BOSS_MARKS_MAX);
        record = withBossTaken(record, boss({ floor: 1000 }), true);
        expect(record.marks).toHaveLength(BOSS_MARKS_MAX);
        expect(bossWasTaken(record, boss({ floor: 1 }))).toBe(true);
        expect(bossWasTaken(record, boss({ floor: 2 }))).toBe(false);
    });

    it('reads whatever the save holds', () => {
        for (const stored of [undefined, null, 'x', [], {}, { marks: 'x' }, { marks: [1, null] }]) {
            expect(bossWasTaken(stored, boss())).toBe(false);
            expect(withBossTaken(stored, boss(), true).marks).toHaveLength(1);
        }
    });
});
