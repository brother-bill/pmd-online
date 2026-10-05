import { describe, expect, it } from 'vitest';
import { craftingRecordOf, emptyCraftingRecord, learnRecipes } from './crafting-records';

describe('crafting records (doc 53 §5)', () => {
    it('reads anything that is not a record with a known list as empty', () => {
        for (const raw of [undefined, null, 7, 'known', [], {}, { v: 1 }, { v: 1, known: 'plank-shelf' }]) {
            expect(craftingRecordOf(raw)).toEqual(emptyCraftingRecord());
        }
    });

    it('drops non-strings, empty ids and duplicates, and sorts what is left', () => {
        expect(craftingRecordOf({ v: 1, known: ['wood-stool', 7, 'plank-shelf', null, '', 'wood-stool', { id: 'x' }] })).toEqual({
            v: 1,
            known: ['plank-shelf', 'wood-stool'],
        });
    });

    it('keeps recipe ids this build does not know, so a newer save round-trips', () => {
        const fromNewerBuild = { v: 1, known: ['plank-shelf', 'recipe-from-the-future'] };
        expect(craftingRecordOf(fromNewerBuild).known).toEqual(['plank-shelf', 'recipe-from-the-future']);
        const stored = learnRecipes(craftingRecordOf(fromNewerBuild), ['wood-stool']);
        expect(craftingRecordOf(JSON.parse(JSON.stringify(stored)))).toEqual(stored);
        expect(stored.known).toContain('recipe-from-the-future');
    });

    it('returns the SAME object when nothing is new, so the caller can skip the write', () => {
        const first = learnRecipes(emptyCraftingRecord(), ['wood-stool', 'plank-shelf', 'wood-stool']);
        expect(first).toEqual({ v: 1, known: ['plank-shelf', 'wood-stool'] });
        expect(learnRecipes(first, ['plank-shelf'])).toBe(first);
        expect(learnRecipes(first, [])).toBe(first);
        expect(learnRecipes(first, ['', 'wood-stool'])).toBe(first);
    });

    it('learns only the new ids and never mutates the record it was given', () => {
        const first = learnRecipes(emptyCraftingRecord(), ['wood-stool']);
        const next = learnRecipes(first, ['wood-stool', 'leaf-rug', 'leaf-rug']);
        expect(next).not.toBe(first);
        expect(next.known).toEqual(['leaf-rug', 'wood-stool']);
        expect(first.known).toEqual(['wood-stool']);
    });

    it('bounds what a corrupt blob can make it hold', () => {
        const flood = Array.from({ length: 5000 }, (_, i) => `r${String(i).padStart(5, '0')}`);
        expect(craftingRecordOf({ v: 1, known: flood }).known.length).toBe(1024);
    });
});
