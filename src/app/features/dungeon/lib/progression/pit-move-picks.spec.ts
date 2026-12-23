import { describe, expect, it } from 'vitest';
import { clearPitMovePick, readPitMovePick, writePitMovePick } from './pit-move-picks';

/** The gate's Pit move picks, on this device only (doc 97 §4). */

const KEY = 'pmd:pit-move-picks';

function memory(initial?: string) {
    const store = new Map<string, string>(initial === undefined ? [] : [[KEY, initial]]);
    return {
        store,
        getItem: (k: string) => store.get(k) ?? null,
        setItem: (k: string, v: string) => void store.set(k, v),
    };
}

const blocked = {
    getItem: (): string | null => {
        throw new Error('blocked');
    },
    setItem: (): void => {
        throw new Error('blocked');
    },
};

describe('pit move picks', () => {
    it('round-trips one to four moves per Pokémon, in their slots', () => {
        const storage = memory();
        const roster = ['a', 'b'];
        expect(readPitMovePick('a', storage)).toBeNull();
        writePitMovePick('a', ['Feint'], roster, storage);
        writePitMovePick('b', ['Detect', 'Counter', 'Feint', 'Bone Rush'], roster, storage);
        expect(readPitMovePick('a', storage)).toEqual(['Feint']);
        expect(readPitMovePick('b', storage)).toEqual(['Detect', 'Counter', 'Feint', 'Bone Rush']);
    });

    it('clears one pick and leaves the others', () => {
        const storage = memory();
        writePitMovePick('a', ['Feint'], ['a', 'b'], storage);
        writePitMovePick('b', ['Detect'], ['a', 'b'], storage);
        clearPitMovePick('a', storage);
        expect(readPitMovePick('a', storage)).toBeNull();
        expect(readPitMovePick('b', storage)).toEqual(['Detect']);
    });

    it('clears the pick when what is written is not one to four names', () => {
        for (const moves of [[], ['A', 'B', 'C', 'D', 'E'], ['A', ' ']]) {
            const storage = memory(JSON.stringify({ a: ['Feint'] }));
            writePitMovePick('a', moves, ['a'], storage);
            expect(readPitMovePick('a', storage)).toBeNull();
        }
    });

    it('drops the picks of Pokémon that left the roster when it writes', () => {
        const storage = memory(JSON.stringify({ gone: ['Feint'], b: ['Detect'] }));
        writePitMovePick('a', ['Counter'], ['a', 'b'], storage);
        expect(JSON.parse(storage.store.get(KEY) ?? '')).toEqual({ a: ['Counter'], b: ['Detect'] });
    });

    it('reads a malformed record as no pick, and can be written over', () => {
        for (const raw of ['', '{', 'null', '7', '"Feint"', '["Feint"]']) {
            const storage = memory(raw);
            expect(readPitMovePick('a', storage)).toBeNull();
            writePitMovePick('a', ['Feint'], ['a'], storage);
            expect(readPitMovePick('a', storage)).toEqual(['Feint']);
        }
    });

    it('reads a malformed entry as no pick without losing the others', () => {
        for (const bad of ['Feint', 3, null, {}, [], [1], ['Feint', null], [''], ['A', 'B', 'C', 'D', 'E']]) {
            const storage = memory(JSON.stringify({ a: bad, b: ['Detect'] }));
            expect(readPitMovePick('a', storage)).toBeNull();
            expect(readPitMovePick('b', storage)).toEqual(['Detect']);
        }
    });

    it('blocked or missing storage reads as no pick and never throws', () => {
        for (const storage of [blocked, null]) {
            expect(readPitMovePick('a', storage)).toBeNull();
            expect(() => writePitMovePick('a', ['Feint'], ['a'], storage)).not.toThrow();
            expect(() => clearPitMovePick('a', storage)).not.toThrow();
        }
    });
});
