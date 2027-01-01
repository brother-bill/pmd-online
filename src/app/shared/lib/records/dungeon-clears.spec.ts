import { describe, expect, it } from 'vitest';
import { dungeonClearsOf, withDungeonClear, type PmdDungeonClearsRecord } from './dungeon-clears';

const run = (runSeed: number, over: { dungeonId?: string; coatSalt?: number } = {}) =>
    ({ dungeonId: over.dungeonId ?? 'mt-steel', runSeed, coatSalt: over.coatSalt ?? 9 });

/** The record after clears of these runs, from nothing. */
const after = (...runs: ReturnType<typeof run>[]) =>
    runs.reduce<PmdDungeonClearsRecord | null>((stored, one) => withDungeonClear(stored, one, false) ?? stored, null);

describe('how often a dungeon was cleared (doc 105 §4)', () => {
    it('counts each dungeon on its own, from its first clear', () => {
        const stored = after(run(1), run(2), run(3, { dungeonId: 'tiny-woods' }), run(4));
        expect(dungeonClearsOf(stored, 'mt-steel')).toBe(3);
        expect(dungeonClearsOf(stored, 'tiny-woods')).toBe(1);
        expect(dungeonClearsOf(stored, 'sky-tower')).toBe(0);
    });

    it('counts a run once, however often its settlement begins', () => {
        const stored = after(run(1));
        expect(withDungeonClear(stored, run(1), true)).toBeNull();
        // Another dungeon cleared in between does not make it a new run
        const between = withDungeonClear(stored, run(1, { dungeonId: 'tiny-woods' }), false);
        expect(withDungeonClear(between, run(1), true)).toBeNull();
    });

    it('counts the same seed played again as a fresh run', () => {
        expect(dungeonClearsOf(withDungeonClear(after(run(1)), run(1, { coatSalt: 10 }), true), 'mt-steel')).toBe(2);
    });

    it('takes a dungeon cleared before the count began as cleared once', () => {
        const stored = withDungeonClear(undefined, run(1), true);
        expect(dungeonClearsOf(stored, 'mt-steel')).toBe(2);
        expect(dungeonClearsOf(withDungeonClear(stored, run(2), true), 'mt-steel')).toBe(3);
    });

    it.each([
        undefined, null, 5, [], {}, { byDungeon: null }, { byDungeon: { 'mt-steel': 12 } },
        { byDungeon: { 'mt-steel': { count: -1, run: '' } } }, { byDungeon: { 'mt-steel': { count: '12', run: '' } } },
    ])('reads %j as nothing counted', stored => {
        expect(dungeonClearsOf(stored, 'mt-steel')).toBe(0);
        expect(dungeonClearsOf(withDungeonClear(stored, run(1), false), 'mt-steel')).toBe(1);
    });

    it('never reads a name every object has as a dungeon', () => {
        expect(dungeonClearsOf(after(run(1)), 'constructor')).toBe(0);
    });
});
