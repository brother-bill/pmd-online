import { describe, expect, it } from 'vitest';

import { BOSS_MARKS_MAX, bossWasTaken, shiniesTakenOn, shinyRosterId, shinyWasTaken, withBossTaken, withShinyTaken, type BossMet } from './boss-taken';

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

    it('knows a wild shiny by its floor and coat draw, never for a boss of the same number, and lists a run\'s', () => {
        const { dungeonId, runSeed, coatSalt } = boss();
        const run = { dungeonId, runSeed, coatSalt };
        const shiny = { ...run, floor: 10, draw: 2 };
        let record = withShinyTaken(withBossTaken(undefined, boss({ slot: 3 }), true), shiny);
        expect(shinyWasTaken(record, shiny)).toBe(true);
        expect(shinyWasTaken(record, { ...shiny, draw: 3 })).toBe(false);
        expect(bossWasTaken(record, boss({ slot: 2 }))).toBe(false);
        record = withShinyTaken(withShinyTaken(record, { ...shiny, floor: 4 }), { ...shiny, coatSalt: 1 });
        expect(shiniesTakenOn(record, run)).toEqual([{ floor: 10, draw: 2 }, { floor: 4, draw: 2 }]);
        expect(shiniesTakenOn(undefined, run)).toEqual([]);
    });

    it('gives a shiny one roster id, and every other shiny another', () => {
        const shiny = { dungeonId: 'mt-thunder', runSeed: 7919, coatSalt: 4242, floor: 10, draw: 2 };
        const id = shinyRosterId(shiny, 'Mr. Mime');
        expect(shinyRosterId({ ...shiny }, 'Mr. Mime')).toBe(id);
        expect(id).toMatch(/^mr-mime-[0-9a-z]+$/);
        const ids = new Set([id]);
        for (let draw = 0; draw < 40; draw++) {
            for (let floor = 1; floor <= 40; floor++) ids.add(shinyRosterId({ ...shiny, draw, floor }, 'Mr. Mime'));
        }
        expect(ids.size).toBe(1600);
        expect(shinyRosterId(shiny, 'x'.repeat(90)).length).toBeLessThanOrEqual(64);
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
