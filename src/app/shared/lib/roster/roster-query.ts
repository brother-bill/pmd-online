import type { PmdRosterEntry, RosterOrigin } from '../../../core/services/database/database.service';
import { countCopies, duplicateKey } from './roster-duplicates';

/**
 * Roster paging + filtering (doc 28 §7). Pure and Angular-free: this module
 * owns the FILTER SEMANTICS exactly once, and both consumers read them from
 * here — `RosterQueryStore`'s in-memory source and `SaveService.queryRoster`,
 * which compiles the same query into an RxDB `.find().sort().skip().limit()`
 * (or, for `duplicates`, reads the roster and calls `applyRosterQuery`).
 *
 * Why no virtual scroll (doc 28 §7): a thousand-entry list has to be a
 * PLACE, not a scroll position. "Page 7 of 20" is announceable, resumable,
 * reachable by keyboard/pad/touch and survives a re-render; a virtual
 * viewport's scrollTop is none of those things, and the roster is the one
 * screen where a player needs to say "it's on page 12".
 */

/** Sort orders offered by the roster surfaces. */
export type RosterSort =
    /** The Register desk's default: sealed Pokémon first, newest first. */
    | 'registered-first'
    | 'recruited-desc'
    | 'recruited-asc'
    | 'level-desc'
    | 'level-asc'
    | 'species-asc'
    | 'dex-asc';

export const ROSTER_SORTS: readonly RosterSort[] = [
    'registered-first',
    'recruited-desc',
    'recruited-asc',
    'level-desc',
    'level-asc',
    'species-asc',
    'dex-asc',
] as const;

/** Which shelf a row sits on — partySlot >= 0 is in the party. */
export type RosterShelf = 'all' | 'party' | 'storage';

export interface RosterFilters {
    /** Case-insensitive substring of the species name; '' = every species. */
    species: string;
    /** Pokémon type name ('Water'); '' = every type. */
    type: string;
    /** Seal state (doc 28 §2). */
    registered: 'any' | 'registered' | 'unregistered';
    /** How it joined; 'any' = every origin, 'unfiled' = origin absent. */
    origin: RosterOrigin | 'any';
    /** Inclusive level band; null = that end is open. */
    levelMin: number | null;
    levelMax: number | null;
    /** true = shiny only, false = non-shiny only, null = both. */
    shiny: boolean | null;
    /** Starred at Chansey: true = favorites only, false = the rest, null = both. */
    favorite: boolean | null;
    /**
     * Only Pokémon there are two or more of (`duplicateKey`), counted over the
     * whole roster before any other filter: a storage copy of a party member
     * is one of two even on the storage shelf.
     */
    duplicates: boolean;
    shelf: RosterShelf;
}

export interface RosterQuery {
    /** 0-based. Callers display page + 1. */
    page: number;
    pageSize: number;
    sort: RosterSort;
    filters: RosterFilters;
    /**
     * Opaque continuation token for the SERVER-paged tabs later tickets add
     * (the market, the sparring ladder). The local RxDB source ignores it —
     * offset paging over a capped roster needs no cursor — but the store's
     * shape carries it so those tabs reuse this store unchanged.
     */
    cursor?: string | null;
}

export interface RosterPage {
    rows: PmdRosterEntry[];
    /** Matching rows across every page, for "742 / 1,000" and page counts. */
    total: number;
    /** The page actually served (clamped into range). */
    page: number;
    pageCount: number;
    /**
     * Row id → how many copies the whole roster holds, for this page's rows.
     * Set only while the `duplicates` filter is on.
     */
    copies?: ReadonlyMap<string, number>;
    /** Set only by cursor-paged sources; null for the local roster. */
    nextCursor?: string | null;
}

/** A page of roster rows from somewhere — RxDB locally, the API later. */
export type RosterQuerySource = (query: RosterQuery) => Promise<RosterPage>;

export function defaultRosterFilters(): RosterFilters {
    return {
        species: '',
        type: '',
        registered: 'any',
        origin: 'any',
        levelMin: null,
        levelMax: null,
        shiny: null,
        favorite: null,
        duplicates: false,
        shelf: 'all',
    };
}

/**
 * How many of the filters are actually narrowing anything.
 *
 * The number, not just the boolean, because a UI that folds the filters
 * away behind a disclosure has to say on the closed control how many are in
 * force — "Filters (2)" is the only thing standing between a collapsed panel
 * and a player wondering why their Pokémon is missing.
 *
 * Counted against `base` — a view's own resting state. The register's box
 * is `shelf: 'storage'` before the player touches anything, and a filter
 * the player did not set is not one the closed control should count.
 */
export function activeFilterCount(
    filters: RosterFilters,
    base: RosterFilters = defaultRosterFilters(),
): number {
    return (Object.keys(base) as (keyof RosterFilters)[]).filter(
        key => filters[key] !== base[key],
    ).length;
}

/** An entry's origin, with the honest answer for entries that lack one. */
export function originOf(entry: PmdRosterEntry): RosterOrigin {
    return entry.origin ?? 'unfiled';
}

export function pageCountFor(total: number, pageSize: number): number {
    return Math.max(1, Math.ceil(total / Math.max(1, pageSize)));
}

/** Clamp a page into [0, pageCount - 1] — never a blank page past the end. */
export function clampPage(page: number, total: number, pageSize: number): number {
    return Math.min(Math.max(0, Math.trunc(page)), pageCountFor(total, pageSize) - 1);
}

/**
 * Does this entry pass the filters? `typeMembers` is the set of species
 * names of the requested type, resolved by the caller (the dex lives in
 * pokemon-data, which this module deliberately does not import) — pass
 * null when no type filter is active.
 *
 * `duplicates` is not answered here: it is a question about the roster, not
 * about one entry (`applyRosterQuery`).
 */
export function matchesRosterFilters(
    entry: PmdRosterEntry,
    filters: RosterFilters,
    typeMembers: ReadonlySet<string> | null = null,
): boolean {
    if (filters.shelf === 'party' && entry.partySlot < 0) return false;
    if (filters.shelf === 'storage' && entry.partySlot >= 0) return false;
    if (
        filters.species &&
        !entry.species.toLowerCase().includes(filters.species.trim().toLowerCase())
    ) {
        return false;
    }
    if (filters.type && !(typeMembers?.has(entry.species) ?? false)) return false;
    if (filters.registered === 'registered' && entry.registered !== true) return false;
    if (filters.registered === 'unregistered' && entry.registered === true) return false;
    if (filters.origin !== 'any' && originOf(entry) !== filters.origin) return false;
    if (filters.levelMin !== null && entry.level < filters.levelMin) return false;
    if (filters.levelMax !== null && entry.level > filters.levelMax) return false;
    if (filters.shiny !== null && (entry.shiny === true) !== filters.shiny) return false;
    if (filters.favorite !== null && (entry.favorite === true) !== filters.favorite) return false;
    return true;
}

/**
 * Total order for a sort. Ties break on id so paging is STABLE: an unstable
 * comparator can show the same Pokémon on two pages and hide another
 * entirely, which on a set-free screen is not a cosmetic bug.
 *
 * Favorites come first under EVERY sort (owner 2026-12-06, dec7 review):
 * the star is the player saying "these first", whatever order they then
 * read the rest in. The chosen sort orders each of the two groups.
 */
export function rosterComparator(
    sort: RosterSort,
): (a: PmdRosterEntry, b: PmdRosterEntry) => number {
    const within = sortWithinGroup(sort);
    const star = (e: PmdRosterEntry) => (e.favorite === true ? 1 : 0);
    return (a, b) => star(b) - star(a) || within(a, b);
}

/**
 * The order while the `duplicates` filter is on: favorites first, as under
 * every sort, then the most copies, then species, coat and arrived form so
 * that copies sit together, then the chosen sort (which ends on the id).
 */
function duplicatesComparator(
    sort: RosterSort,
    copiesOf: (entry: PmdRosterEntry) => number,
): (a: PmdRosterEntry, b: PmdRosterEntry) => number {
    const chosen = rosterComparator(sort);
    const flag = (value: boolean | undefined) => (value === true ? 1 : 0);
    return (a, b) =>
        flag(b.favorite) - flag(a.favorite) ||
        copiesOf(b) - copiesOf(a) ||
        a.species.localeCompare(b.species) ||
        flag(a.shiny) - flag(b.shiny) ||
        (a.arrivedAs?.id ?? '').localeCompare(b.arrivedAs?.id ?? '') ||
        chosen(a, b);
}

/** The chosen sort, inside the favorites and inside everyone else. */
function sortWithinGroup(
    sort: RosterSort,
): (a: PmdRosterEntry, b: PmdRosterEntry) => number {
    const byId = (a: PmdRosterEntry, b: PmdRosterEntry) => a.id.localeCompare(b.id);
    const seal = (e: PmdRosterEntry) => (e.registered === true ? 1 : 0);
    switch (sort) {
        case 'registered-first':
            return (a, b) =>
                seal(b) - seal(a) ||
                b.recruitedAt.localeCompare(a.recruitedAt) ||
                byId(a, b);
        case 'recruited-asc':
            return (a, b) => a.recruitedAt.localeCompare(b.recruitedAt) || byId(a, b);
        case 'level-desc':
            return (a, b) => b.level - a.level || byId(a, b);
        case 'level-asc':
            return (a, b) => a.level - b.level || byId(a, b);
        case 'species-asc':
            return (a, b) => a.species.localeCompare(b.species) || byId(a, b);
        case 'dex-asc':
            return (a, b) => a.dexNo - b.dexNo || byId(a, b);
        case 'recruited-desc':
        default:
            return (a, b) => b.recruitedAt.localeCompare(a.recruitedAt) || byId(a, b);
    }
}

/**
 * The RxDB sort clause for an order — same order as `rosterComparator`.
 * `favorite` leads every clause: it is stored as `true` or not at all, and
 * an absent field sorts below `true`, which is favorites first.
 */
export function rosterMangoSort(sort: RosterSort): Record<string, 'asc' | 'desc'>[] {
    return [{ favorite: 'desc' }, ...mangoSortWithinGroup(sort)];
}

function mangoSortWithinGroup(sort: RosterSort): Record<string, 'asc' | 'desc'>[] {
    switch (sort) {
        // `registered` is optional, and an absent field sorts below `true` —
        // which is exactly the wanted order: sealed, then everyone else.
        case 'registered-first':
            return [{ registered: 'desc' }, { recruitedAt: 'desc' }, { id: 'asc' }];
        case 'recruited-asc':
            return [{ recruitedAt: 'asc' }, { id: 'asc' }];
        case 'level-desc':
            return [{ level: 'desc' }, { id: 'asc' }];
        case 'level-asc':
            return [{ level: 'asc' }, { id: 'asc' }];
        case 'species-asc':
            return [{ species: 'asc' }, { id: 'asc' }];
        case 'dex-asc':
            return [{ dexNo: 'asc' }, { id: 'asc' }];
        case 'recruited-desc':
        default:
            return [{ recruitedAt: 'desc' }, { id: 'asc' }];
    }
}

/**
 * Compile the filters into an RxDB mango selector.
 *
 * `speciesIn` is the species allow-list the caller resolved for the species
 * TEXT and TYPE filters (both are questions about the species name, and the
 * dex answers them without touching the database). `null` means "no species
 * narrowing"; an EMPTY array is a real answer — nothing matches — and is
 * compiled as such rather than dropped.
 *
 * `duplicates` has no selector (mango cannot ask for a group's size), so a
 * query with it on goes through `applyRosterQuery` instead.
 */
export function buildRosterSelector(
    filters: RosterFilters,
    speciesIn: readonly string[] | null = null,
): Record<string, unknown> {
    const selector: Record<string, unknown> = {};
    if (filters.shelf === 'party') selector['partySlot'] = { $gte: 0 };
    if (filters.shelf === 'storage') selector['partySlot'] = { $lt: 0 };
    if (speciesIn !== null) selector['species'] = { $in: [...speciesIn] };
    if (filters.registered === 'registered') selector['registered'] = true;
    // Unregistered is absent-OR-false: pre-v6 saves have no field at all.
    if (filters.registered === 'unregistered') selector['registered'] = { $ne: true };
    if (filters.origin !== 'any') {
        selector['origin'] =
            filters.origin === 'unfiled' ? { $in: ['unfiled', null] } : filters.origin;
    }
    if (filters.levelMin !== null || filters.levelMax !== null) {
        const level: Record<string, number> = {};
        if (filters.levelMin !== null) level['$gte'] = filters.levelMin;
        if (filters.levelMax !== null) level['$lte'] = filters.levelMax;
        selector['level'] = level;
    }
    if (filters.shiny !== null) {
        selector['shiny'] = filters.shiny ? true : { $ne: true };
    }
    if (filters.favorite !== null) {
        selector['favorite'] = filters.favorite ? true : { $ne: true };
    }
    return selector;
}

/**
 * Filter → sort → page an in-memory set. This is the reference
 * implementation of the query semantics (and the local fallback when a
 * derived filter can't be pushed into the database).
 *
 * `entries` is the whole roster, never a pre-filtered part of it: the
 * `duplicates` filter counts its groups over everything passed in.
 */
export function applyRosterQuery(
    entries: readonly PmdRosterEntry[],
    query: RosterQuery,
    typeMembers: ReadonlySet<string> | null = null,
): RosterPage {
    const counts = query.filters.duplicates ? countCopies(entries) : null;
    const copiesOf = (entry: PmdRosterEntry) => counts?.get(duplicateKey(entry)) ?? 1;
    const matched = entries.filter(
        e =>
            (counts === null || copiesOf(e) > 1) &&
            matchesRosterFilters(e, query.filters, typeMembers),
    );
    matched.sort(
        counts ? duplicatesComparator(query.sort, copiesOf) : rosterComparator(query.sort),
    );
    const pageSize = Math.max(1, query.pageSize);
    const page = clampPage(query.page, matched.length, pageSize);
    const rows = matched.slice(page * pageSize, page * pageSize + pageSize);
    return {
        rows,
        total: matched.length,
        page,
        pageCount: pageCountFor(matched.length, pageSize),
        ...(counts ? { copies: new Map(rows.map(row => [row.id, copiesOf(row)])) } : {}),
        nextCursor: null,
    };
}
