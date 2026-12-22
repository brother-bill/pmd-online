import { matchesStorageKind, type StorageKind } from '../../../../shared/lib/items/storage-pools';

/**
 * Kangaskhan Storage's list narrowing (owner, 2026-12-09): the kind filter
 * (`matchesStorageKind`) and a search by item name, which work TOGETHER.
 * The search narrows within the chosen kind, never instead of it, so
 * "Held items" plus "band" is the held items whose name says band.
 *
 * The name searched is the one the tile shows, in the player's language,
 * and whatever else the dialog says a row answers to (`textOf`): the item's
 * English name, for a player who learned "Oran" before the names were
 * translated.
 */

/** What the dialog narrows its lists by. */
export interface StorageListFilter {
    readonly kind: StorageKind;
    /** What the player typed; '' (or only spaces) is no search. */
    readonly query: string;
}

/**
 * Text as a search compares it: accents off ("Poké" finds "poke" and
 * "Pokémon" finds "POKEMON"), case off, full-width forms folded to their
 * plain ones (NFKD), hiragana read as katakana, and every run of spaces one
 * space. The same folding the wiki's finder does (`spawn-words.ts`'s
 * `searchKey`), short of dropping the spaces: here a space splits a query
 * into words.
 */
export function foldSearchText(text: string): string {
    return text
        .normalize('NFKD')
        .replace(/\p{M}/gu, '')
        .replace(/[ぁ-ゖ]/g, ch => String.fromCharCode(ch.charCodeAt(0) + 0x60))
        .toLowerCase()
        .replace(/\s+/g, ' ')
        .trim();
}

/** A query's words, folded; none for an empty or all-space query. */
export function searchTerms(query: string): string[] {
    const folded = foldSearchText(query);
    return folded === '' ? [] : folded.split(' ');
}

/** Is anything being searched for? Spaces alone are not a search. */
export function isSearching(query: string): boolean {
    return searchTerms(query).length > 0;
}

/**
 * Does this name match the query? Every word of the query must appear
 * somewhere in the name, in any order ("berry oran" finds Oran Berry), and
 * no query matches everything.
 */
export function matchesStorageSearch(name: string, query: string): boolean {
    const terms = searchTerms(query);
    if (terms.length === 0) return true;
    const folded = foldSearchText(name);
    return terms.every(term => folded.includes(term));
}

/**
 * One side's rows after the door, the kind and the search, in their own
 * order. `accepts` is the door's rule (the home chest takes only what is
 * kept at home; Kangaskhan's counter everything). `textOf` is what a row is
 * searched by, its name unless the caller has more names for it.
 */
export function filterStorageList<T extends { readonly itemId: string; readonly name: string }>(
    rows: readonly T[],
    filter: StorageListFilter,
    accepts: (itemId: string) => boolean = () => true,
    textOf: (row: T) => string = row => row.name,
): T[] {
    const terms = searchTerms(filter.query);
    return rows.filter(row => {
        if (!accepts(row.itemId) || !matchesStorageKind(row.itemId, filter.kind)) return false;
        if (terms.length === 0) return true;
        const folded = foldSearchText(textOf(row));
        return terms.every(term => folded.includes(term));
    });
}

/**
 * Why a narrowed list is empty, which decides what its empty cell says:
 * - `search`: nothing in the whole list matches the query;
 * - `search-kind`: nothing of the chosen kind matches it;
 * - `kind`: nothing of the chosen kind at all;
 * - `side`: the side is empty (the bag, or storage), with every kind shown.
 *
 * "Everything" (`all`) and the chest's "All home" (`base`) are the
 * unfiltered views, so they never name a kind.
 */
export type StorageEmptyReason = 'search' | 'search-kind' | 'kind' | 'side';

export function storageEmptyReason(filter: StorageListFilter): StorageEmptyReason {
    const narrowedByKind = filter.kind !== 'all' && filter.kind !== 'base';
    if (isSearching(filter.query)) return narrowedByKind ? 'search-kind' : 'search';
    return narrowedByKind ? 'kind' : 'side';
}
