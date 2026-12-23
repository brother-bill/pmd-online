import {
    filterStorageList,
    foldSearchText,
    isSearching,
    matchesStorageSearch,
    searchTerms,
    storageEmptyReason,
} from './storage-search';
import { matchesStorageKind } from '../../../../shared/lib/items/storage-pools';
import { ITEM_CONFIGS } from '../../../../shared/types/dungeon-item-types';

/** Real registry rows, named as the dialog names them. */
function row(itemId: string): { itemId: string; name: string } {
    return { itemId, name: ITEM_CONFIGS[itemId]?.name ?? itemId };
}

const ROWS = ['oran_berry', 'power_band', 'wood', 'chisel', 'stump_chair', 'watering_can', 'reviver_seed'].map(row);

function ids(rows: readonly { itemId: string }[]): string[] {
    return rows.map(r => r.itemId);
}

describe('storage search', () => {
    it('reads the fixture names from the registry', () => {
        // The cases below lean on these names; a renamed item fails here
        // first, not as a puzzling filter result.
        expect(ROWS.map(r => r.name)).toEqual([
            'Oran Berry',
            'Power Band',
            'Wood',
            'Chisel',
            'Stump Stool',
            'Watering Can',
            'Reviver Seed',
        ]);
    });

    describe('folding', () => {
        it('drops case and accents', () => {
            expect(foldSearchText('Poké Ball')).toBe('poke ball');
            expect(foldSearchText('POKÉMON')).toBe('pokemon');
            expect(foldSearchText('Piñata Ñandú')).toBe('pinata nandu');
        });

        it('folds full-width forms and reads hiragana as katakana', () => {
            expect(foldSearchText('ＯＲＡＮ')).toBe('oran');
            expect(foldSearchText('おれん')).toBe(foldSearchText('オレン'));
        });

        it('trims and collapses spaces', () => {
            expect(foldSearchText('  oran \t  berry ')).toBe('oran berry');
        });

        it('splits a query into words, and spaces alone are no search', () => {
            expect(searchTerms(' Oran  BERRY ')).toEqual(['oran', 'berry']);
            expect(searchTerms('   ')).toEqual([]);
            expect(isSearching('')).toBe(false);
            expect(isSearching('  ')).toBe(false);
            expect(isSearching('o')).toBe(true);
        });
    });

    describe('matching a name', () => {
        it('matches part of a name, ignoring case and accents', () => {
            expect(matchesStorageSearch('Oran Berry', 'ran')).toBe(true);
            expect(matchesStorageSearch('Oran Berry', 'BERR')).toBe(true);
            expect(matchesStorageSearch('Poké Ball', 'poke')).toBe(true);
            expect(matchesStorageSearch('Poke Ball', 'poké')).toBe(true);
            expect(matchesStorageSearch('Oran Berry', 'seed')).toBe(false);
        });

        it('wants every word, in any order', () => {
            expect(matchesStorageSearch('Oran Berry', 'berry oran')).toBe(true);
            expect(matchesStorageSearch('Oran Berry', 'oran seed')).toBe(false);
        });

        it('matches everything with no query', () => {
            expect(matchesStorageSearch('Oran Berry', '')).toBe(true);
            expect(matchesStorageSearch('Oran Berry', '   ')).toBe(true);
        });
    });

    describe('the filter and the search together', () => {
        it('is the kind filter alone with no query', () => {
            for (const kind of ['all', 'dungeon', 'held', 'crafting', 'materials', 'furniture'] as const) {
                expect(ids(filterStorageList(ROWS, { kind, query: '' }))).toEqual(
                    ids(ROWS.filter(r => matchesStorageKind(r.itemId, kind))),
                );
            }
        });

        it('searches the whole list under "Everything"', () => {
            expect(ids(filterStorageList(ROWS, { kind: 'all', query: 'seed' }))).toEqual(['reviver_seed']);
            // "an" is in Oran Berry, Power Band and Watering Can.
            expect(ids(filterStorageList(ROWS, { kind: 'all', query: 'an' }))).toEqual([
                'oran_berry',
                'power_band',
                'watering_can',
            ]);
        });

        it('searches WITHIN the chosen kind, never past it', () => {
            // Power Band is held, so the dungeon items do not have it.
            expect(ids(filterStorageList(ROWS, { kind: 'dungeon', query: 'an' }))).toEqual(['oran_berry']);
            expect(ids(filterStorageList(ROWS, { kind: 'held', query: 'an' }))).toEqual(['power_band']);
            expect(ids(filterStorageList(ROWS, { kind: 'furniture', query: 'an' }))).toEqual(['watering_can']);
            expect(ids(filterStorageList(ROWS, { kind: 'materials', query: 'an' }))).toEqual([]);
        });

        it("keeps the door's rule under both", () => {
            const homeOnly = (itemId: string) => itemId !== 'oran_berry';
            expect(ids(filterStorageList(ROWS, { kind: 'all', query: 'oran' }, homeOnly))).toEqual([]);
            expect(ids(filterStorageList(ROWS, { kind: 'all', query: '' }, homeOnly))).toEqual(
                ids(ROWS).filter(id => id !== 'oran_berry'),
            );
        });

        it("matches a row by every name the caller gives it, and by the shown one alone otherwise", () => {
            const rows = [
                { itemId: 'oran_berry', name: 'Baya Aranja', also: 'Oran Berry' },
                { itemId: 'power_band', name: 'Lazo Energía', also: 'Power Band' },
            ];
            const found = (query: string) =>
                ids(filterStorageList(rows, { kind: 'all', query }, () => true, row => `${row.name} ${row.also}`));
            expect(found('aranja')).toEqual(['oran_berry']);
            expect(found('oran')).toEqual(['oran_berry']);
            expect(found('energia')).toEqual(['power_band']);
            expect(ids(filterStorageList(rows, { kind: 'all', query: 'oran' }))).toEqual([]);
        });

        it('keeps the rows in their own order and leaves them unchanged', () => {
            const rows = [row('reviver_seed'), row('oran_berry')];
            const shown = filterStorageList(rows, { kind: 'all', query: 'e' });
            expect(shown).toEqual(rows);
            expect(shown[0]).toBe(rows[0]);
        });
    });

    describe('why a list is empty', () => {
        it('names the search when one is typed, with the kind when one is chosen', () => {
            expect(storageEmptyReason({ kind: 'all', query: 'zzz' })).toBe('search');
            expect(storageEmptyReason({ kind: 'base', query: 'zzz' })).toBe('search');
            expect(storageEmptyReason({ kind: 'held', query: 'zzz' })).toBe('search-kind');
        });

        it('names the kind, or the side, with no search', () => {
            expect(storageEmptyReason({ kind: 'held', query: '' })).toBe('kind');
            expect(storageEmptyReason({ kind: 'held', query: '  ' })).toBe('kind');
            expect(storageEmptyReason({ kind: 'all', query: '' })).toBe('side');
            expect(storageEmptyReason({ kind: 'base', query: '' })).toBe('side');
        });
    });
});
