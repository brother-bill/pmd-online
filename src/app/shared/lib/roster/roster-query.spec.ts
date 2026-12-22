import {
    activeFilterCount,
    applyRosterQuery,
    buildRosterSelector,
    clampPage,
    defaultRosterFilters,
    originOf,
    pageCountFor,
    rosterComparator,
    rosterMangoSort,
    ROSTER_SORTS,
} from './roster-query';
import type { RosterFilters, RosterQuery } from './roster-query';
import { RosterQueryStore } from './roster-query.store';
import { BALANCE } from '../../config/balance.config';
import { matchesSelector } from '../../../core/services/database/database.testing';
import type { PmdRosterEntry } from '../../../core/services/database/database.service';

const SPECIES = ['Pikachu', 'Bulbasaur', 'Charmander', 'Squirtle', 'Eevee'];
const ORIGINS = ['quiz', 'partner', 'wild', 'boss', 'raid'] as const;

/**
 * A full roster at the cap — the size the register actually has to survive.
 * Deterministic (index-derived, no RNG) so a failure is reproducible.
 */
function fullRoster(count: number = BALANCE.rosterCap): PmdRosterEntry[] {
    return Array.from({ length: count }, (_, i) => ({
        id: `mon-${String(i).padStart(4, '0')}`,
        species: SPECIES[i % SPECIES.length],
        dexNo: (i % 300) + 1,
        level: (i % 100) + 1,
        xp: 0,
        moves: [],
        heldItem: null,
        partySlot: i < 2 ? i : -1,
        isBossRecruit: false,
        recruitedAt: new Date(Date.UTC(2026, 0, 1) + i * 60_000).toISOString(),
        ...(i % 3 === 0 ? { registered: true } : {}),
        ...(i % 7 === 0 ? { shiny: true } : {}),
        ...(i % 11 === 0 ? {} : { origin: ORIGINS[i % ORIGINS.length] }),
    }));
}

const query = (overrides: Partial<RosterQuery> = {}): RosterQuery => ({
    page: 0,
    pageSize: BALANCE.rosterPageSize,
    sort: 'recruited-desc',
    filters: defaultRosterFilters(),
    ...overrides,
});

describe('roster query (doc 28 §7)', () => {
    const roster = fullRoster();

    it('pages a full 1,000-entry roster without dropping or repeating anyone', () => {
        const seen = new Set<string>();
        const pages = pageCountFor(roster.length, BALANCE.rosterPageSize);
        expect(pages).toBe(20);
        for (let page = 0; page < pages; page++) {
            const result = applyRosterQuery(roster, query({ page }));
            expect(result.rows).toHaveLength(BALANCE.rosterPageSize);
            expect(result.total).toBe(BALANCE.rosterCap);
            expect(result.page).toBe(page);
            for (const row of result.rows) seen.add(row.id);
        }
        // Every Pokémon appeared exactly once across the 20 pages
        expect(seen.size).toBe(BALANCE.rosterCap);
    });

    it('clamps a page past the end instead of serving a blank one', () => {
        const result = applyRosterQuery(roster, query({ page: 99 }));
        expect(result.page).toBe(19);
        expect(result.rows).toHaveLength(BALANCE.rosterPageSize);
        expect(clampPage(-5, 1000, 50)).toBe(0);
    });

    it('filters by seal, origin, level band and shiny', () => {
        const sealed = applyRosterQuery(
            roster,
            query({ filters: { ...defaultRosterFilters(), registered: 'registered' } }),
        );
        expect(sealed.total).toBe(roster.filter(r => r.registered === true).length);
        expect(sealed.rows.every(r => r.registered === true)).toBe(true);

        const unsealed = applyRosterQuery(
            roster,
            query({ filters: { ...defaultRosterFilters(), registered: 'unregistered' } }),
        );
        // Absent `registered` counts as unregistered — pre-v6 saves have no field
        expect(sealed.total + unsealed.total).toBe(roster.length);

        const band = applyRosterQuery(
            roster,
            query({ filters: { ...defaultRosterFilters(), levelMin: 40, levelMax: 45 } }),
        );
        expect(band.rows.every(r => r.level >= 40 && r.level <= 45)).toBe(true);
        expect(band.total).toBe(roster.filter(r => r.level >= 40 && r.level <= 45).length);

        const shiny = applyRosterQuery(
            roster,
            query({ filters: { ...defaultRosterFilters(), shiny: true } }),
        );
        expect(shiny.rows.every(r => r.shiny === true)).toBe(true);

        const wild = applyRosterQuery(
            roster,
            query({ filters: { ...defaultRosterFilters(), origin: 'wild' } }),
        );
        expect(wild.rows.every(r => originOf(r) === 'wild')).toBe(true);

        const unfiled = applyRosterQuery(
            roster,
            query({ filters: { ...defaultRosterFilters(), origin: 'unfiled' } }),
        );
        expect(unfiled.total).toBe(roster.filter(r => r.origin === undefined).length);
        expect(unfiled.total).toBeGreaterThan(0);
    });

    it('filters by species text and shelf', () => {
        const pika = applyRosterQuery(
            roster,
            query({ filters: { ...defaultRosterFilters(), species: 'pika' } }),
        );
        expect(pika.total).toBe(roster.filter(r => r.species === 'Pikachu').length);

        const party = applyRosterQuery(
            roster,
            query({ filters: { ...defaultRosterFilters(), shelf: 'party' } }),
        );
        expect(party.total).toBe(2);
        const storage = applyRosterQuery(
            roster,
            query({ filters: { ...defaultRosterFilters(), shelf: 'storage' } }),
        );
        expect(storage.total).toBe(roster.length - 2);
    });

    it('sorts stably — the same Pokémon never lands on two pages', () => {
        for (const sort of ['level-desc', 'species-asc', 'registered-first'] as const) {
            const first = applyRosterQuery(roster, query({ sort, page: 0 }));
            const second = applyRosterQuery(roster, query({ sort, page: 1 }));
            const overlap = first.rows.filter(r => second.rows.some(o => o.id === r.id));
            expect(overlap).toEqual([]);
            // …and the order really is the requested one
            const compare = rosterComparator(sort);
            const ordered = [...first.rows].sort(compare);
            expect(ordered.map(r => r.id)).toEqual(first.rows.map(r => r.id));
        }
    });

    it('puts every sealed Pokémon ahead of every unsealed one', () => {
        const sorted = [...roster].sort(rosterComparator('registered-first'));
        const sealedFlags = sorted.map(r => r.registered === true);
        const firstUnsealed = sealedFlags.indexOf(false);
        expect(firstUnsealed).toBeGreaterThan(0);
        // Nothing sealed appears after the first unsealed row
        expect(sealedFlags.slice(firstUnsealed).some(Boolean)).toBe(false);
    });

    it('compiles a mango selector that agrees with the in-memory filters', () => {
        // The database path and the pure path must answer identically, or
        // skip/limit would page over a different set than the count counted.
        const cases: RosterFilters[] = [
            { ...defaultRosterFilters(), registered: 'registered' },
            { ...defaultRosterFilters(), registered: 'unregistered' },
            { ...defaultRosterFilters(), shiny: true },
            { ...defaultRosterFilters(), shiny: false },
            { ...defaultRosterFilters(), levelMin: 20, levelMax: 30 },
            { ...defaultRosterFilters(), origin: 'wild' },
            { ...defaultRosterFilters(), origin: 'unfiled' },
            { ...defaultRosterFilters(), shelf: 'party' },
            { ...defaultRosterFilters(), shelf: 'storage' },
        ];
        for (const filters of cases) {
            const selector = buildRosterSelector(filters);
            const viaDb = roster.filter(r => matchesSelector(r, selector));
            const viaMemory = applyRosterQuery(roster, query({ filters, pageSize: 10_000 }));
            expect(viaDb.map(r => r.id).sort()).toEqual(
                viaMemory.rows.map(r => r.id).sort(),
            );
        }
    });

    it('compiles an EMPTY species allow-list as "nothing matches", not "no filter"', () => {
        const selector = buildRosterSelector(defaultRosterFilters(), []);
        expect(roster.filter(r => matchesSelector(r, selector))).toEqual([]);
    });

    it('names the sort fields the comparator orders by', () => {
        // Favorites lead every order; the chosen sort comes right after.
        for (const sort of ['level-desc', 'registered-first', 'dex-asc'] as const) {
            expect(rosterMangoSort(sort)[0]).toEqual({ favorite: 'desc' });
        }
        expect(rosterMangoSort('level-desc')[1]).toEqual({ level: 'desc' });
        expect(rosterMangoSort('registered-first')[1]).toEqual({ registered: 'desc' });
        // Every order ends on the id tiebreak that makes paging stable
        for (const sort of ['recruited-desc', 'species-asc', 'dex-asc'] as const) {
            const parts = rosterMangoSort(sort);
            expect(parts[parts.length - 1]).toEqual({ id: 'asc' });
        }
    });
});

describe('favorites (starred at Chansey, owner 2026-12-06)', () => {
    // Every fifth Pokémon starred, spread through every other property.
    const roster = fullRoster().slice(0, 200).map((entry, i) =>
        i % 5 === 2 ? { ...entry, favorite: true as const } : entry,
    );
    const starred = roster.filter(r => r.favorite === true).length;

    it('come first under every sort, and the sort still orders each group', () => {
        for (const sort of ROSTER_SORTS) {
            const sorted = [...roster].sort(rosterComparator(sort));
            const flags = sorted.map(r => r.favorite === true);
            expect(flags.slice(0, starred).every(Boolean)).toBe(true);
            expect(flags.slice(starred).some(Boolean)).toBe(false);
            // Inside each group the order is the chosen sort's alone.
            const plain = (rows: PmdRosterEntry[]) =>
                rows.map(({ favorite: _f, ...rest }) => rest as PmdRosterEntry);
            for (const group of [sorted.slice(0, starred), sorted.slice(starred)]) {
                const reordered = [...plain(group)].sort(rosterComparator(sort));
                expect(reordered.map(r => r.id)).toEqual(group.map(r => r.id));
            }
        }
    });

    it('lead page 1 of the box, then the pages go on without a repeat', () => {
        const first = applyRosterQuery(roster, query({ sort: 'level-desc', pageSize: starred }));
        expect(first.rows.every(r => r.favorite === true)).toBe(true);
        const second = applyRosterQuery(
            roster,
            query({ sort: 'level-desc', pageSize: starred, page: 1 }),
        );
        expect(second.rows.some(r => r.favorite === true)).toBe(false);
    });

    it('filter to the starred, or to everyone else', () => {
        const only = applyRosterQuery(
            roster,
            query({ filters: { ...defaultRosterFilters(), favorite: true }, pageSize: 10_000 }),
        );
        expect(only.total).toBe(starred);
        const rest = applyRosterQuery(
            roster,
            query({ filters: { ...defaultRosterFilters(), favorite: false }, pageSize: 10_000 }),
        );
        expect(rest.total).toBe(roster.length - starred);
    });

    it('compile to a mango selector that agrees with the in-memory filter', () => {
        for (const favorite of [true, false] as const) {
            const filters = { ...defaultRosterFilters(), favorite };
            const viaDb = roster.filter(r => matchesSelector(r, buildRosterSelector(filters)));
            const viaMemory = applyRosterQuery(roster, query({ filters, pageSize: 10_000 }));
            expect(viaDb.map(r => r.id).sort()).toEqual(viaMemory.rows.map(r => r.id).sort());
        }
    });

    it('count as a filter only when the view did not start on them', () => {
        const base = { ...defaultRosterFilters(), shelf: 'storage' as const };
        expect(activeFilterCount({ ...base, favorite: true }, base)).toBe(1);
        expect(activeFilterCount(base, base)).toBe(0);
    });
});

describe('duplicates (#7371)', () => {
    const only = (overrides: Partial<RosterFilters> = {}): RosterFilters => ({
        ...defaultRosterFilters(),
        duplicates: true,
        ...overrides,
    });
    const mon = (id: string, overrides: Partial<PmdRosterEntry> = {}): PmdRosterEntry => ({
        ...fullRoster(1)[0],
        partySlot: -1,
        registered: undefined,
        shiny: undefined,
        origin: 'wild',
        id,
        ...overrides,
    });
    const small = [
        mon('pika-party', { partySlot: 1 }),
        mon('pika-box', { level: 40 }),
        mon('pika-shiny-1', { shiny: true }),
        mon('pika-shiny-2', { shiny: true, level: 30 }),
        mon('eevee-1', { species: 'Eevee', level: 3 }),
        mon('eevee-2', { species: 'Eevee', level: 9 }),
        mon('eevee-3', { species: 'Eevee', level: 6 }),
        mon('mew', { species: 'Mew', level: 100 }),
    ];

    it('is off by default, and then carries no counts', () => {
        expect(defaultRosterFilters().duplicates).toBe(false);
        const result = applyRosterQuery(small, query());
        expect(result.total).toBe(small.length);
        expect(result.copies).toBeUndefined();
    });

    it('orders by most copies, then keeps copies together, then the chosen sort', () => {
        const result = applyRosterQuery(small, query({ sort: 'level-desc', filters: only() }));
        expect(result.rows.map(r => r.id)).toEqual([
            'eevee-2',
            'eevee-3',
            'eevee-1',
            'pika-box',
            'pika-party',
            'pika-shiny-2',
            'pika-shiny-1',
        ]);
        expect(result.copies?.get('eevee-1')).toBe(3);
        expect(result.copies?.get('pika-shiny-1')).toBe(2);
        expect(result.copies?.has('mew')).toBe(false);
    });

    it('puts favorites first, whatever their group size', () => {
        const starred = small.map(r => (r.id === 'pika-box' ? { ...r, favorite: true as const } : r));
        for (const sort of ROSTER_SORTS) {
            const { rows } = applyRosterQuery(starred, query({ sort, filters: only() }));
            expect(rows[0].id).toBe('pika-box');
            expect(rows[1].species).toBe('Eevee');
        }
    });

    it('keeps two Unown forms of one group size apart', () => {
        const unown = (id: string, form: string) =>
            mon(id, { species: 'Unown', arrivedAs: { id: `unown${form}`, name: `Unown-${form}` } });
        const { rows } = applyRosterQuery(
            [unown('1', 'c'), unown('2', 'b'), unown('3', 'c'), unown('4', 'b'), unown('5', 'd')],
            query({ filters: only() }),
        );
        expect(rows.map(r => r.id)).toEqual(['2', '4', '1', '3']);
    });

    it('counts the whole roster before the other filters narrow the rows', () => {
        // The party copy is off this shelf and still makes the stored one a x2.
        const storage = applyRosterQuery(
            small,
            query({ filters: only({ shelf: 'storage', shiny: false, species: 'pika' }) }),
        );
        expect(storage.rows.map(r => r.id)).toEqual(['pika-box']);
        expect(storage.copies?.get('pika-box')).toBe(2);

        const shiny = applyRosterQuery(small, query({ filters: only({ shiny: true }) }));
        expect(shiny.rows.map(r => r.id).sort()).toEqual(['pika-shiny-1', 'pika-shiny-2']);
    });

    it('pages 1,000 entries under every sort with no repeats and none missing', () => {
        const roster = fullRoster(1_000).map((r, i) => ({
            ...r,
            // One recruit date and few levels: ties everywhere, for the id to settle.
            recruitedAt: '2026-11-01T00:00:00.000Z',
            level: (i % 4) + 1,
            ...(i % 13 === 0 ? { favorite: true as const } : {}),
            ...(i % 100 === 99 ? { species: `Loner ${i}` } : {}),
        }));
        const expected = roster.filter(r => !r.species.startsWith('Loner')).map(r => r.id).sort();
        for (const sort of ROSTER_SORTS) {
            const seen: string[] = [];
            const { pageCount } = applyRosterQuery(roster, query({ sort, filters: only() }));
            for (let page = 0; page < pageCount; page++) {
                // A different input order per page: only a total order survives it.
                const rows = page % 2 === 0 ? roster : [...roster].reverse();
                const result = applyRosterQuery(rows, query({ sort, page, filters: only() }));
                expect(result.copies?.size).toBe(result.rows.length);
                seen.push(...result.rows.map(r => r.id));
            }
            expect(seen).toHaveLength(expected.length);
            expect([...seen].sort()).toEqual(expected);
        }
    });

    it('counts as one active filter', () => {
        expect(activeFilterCount(only())).toBe(1);
        const base = { ...defaultRosterFilters(), shelf: 'storage' as const };
        expect(activeFilterCount({ ...base, duplicates: true, shiny: true }, base)).toBe(2);
    });

    it('reaches the store as `copies`, which empties when the filter goes off', async () => {
        const store = RosterQueryStore.fromEntries(small);
        await store.reload();
        expect(store.copies().size).toBe(0);
        await store.patchFilters({ duplicates: true });
        expect(store.copies().get('eevee-2')).toBe(3);
        await store.clearFilters();
        expect(store.copies().size).toBe(0);
    });
});

describe('RosterQueryStore', () => {
    const roster = fullRoster();

    it('walks pages and reports its position', async () => {
        const store = RosterQueryStore.fromEntries(roster);
        await store.reload();

        expect(store.total()).toBe(BALANCE.rosterCap);
        expect(store.pageCount()).toBe(20);
        expect(store.pageLabelIndex()).toBe(1);
        expect(store.hasPrev()).toBe(false);
        expect(store.hasNext()).toBe(true);

        await store.nextPage();
        expect(store.pageLabelIndex()).toBe(2);
        expect(store.hasPrev()).toBe(true);

        await store.goToPage(19);
        expect(store.pageLabelIndex()).toBe(20);
        expect(store.hasNext()).toBe(false);

        // Past the end clamps rather than emptying the list
        await store.goToPage(99);
        expect(store.pageLabelIndex()).toBe(20);
        expect(store.rows()).toHaveLength(BALANCE.rosterPageSize);
    });

    it('returns to page 1 when the filters change', async () => {
        const store = RosterQueryStore.fromEntries(roster);
        await store.reload();
        await store.goToPage(7);
        expect(store.pageLabelIndex()).toBe(8);

        await store.patchFilters({ registered: 'registered' });
        expect(store.pageLabelIndex()).toBe(1);
        expect(store.rows().every(r => r.registered === true)).toBe(true);

        await store.clearFilters();
        expect(store.total()).toBe(BALANCE.rosterCap);
    });

    it('starts from, and clears back to, the filters its view is built on', async () => {
        // The register's box is the storage shelf; its party is a strip of
        // its own. "Clear filters" must not pour the party back into it,
        // and the shelf is not a filter the player set, so it is not counted.
        const store = new RosterQueryStore(q => Promise.resolve(applyRosterQuery(roster, q)), {
            shelf: 'storage',
        });
        await store.reload();
        const stored = roster.filter(r => r.partySlot < 0).length;
        expect(store.total()).toBe(stored);
        expect(activeFilterCount(store.filters(), store.baseFilters)).toBe(0);

        await store.patchFilters({ shiny: true });
        expect(activeFilterCount(store.filters(), store.baseFilters)).toBe(1);

        await store.clearFilters();
        expect(store.filters().shelf).toBe('storage');
        expect(store.total()).toBe(stored);
    });

    it('returns to page 1 when the sort changes', async () => {
        const store = RosterQueryStore.fromEntries(roster);
        await store.reload();
        await store.goToPage(3);
        await store.setSort('level-desc');
        expect(store.pageLabelIndex()).toBe(1);
        expect(store.rows()[0].level).toBe(100);
    });

    it('ignores a stale load that resolves after a newer one', async () => {
        // Filter changes fire loads back to back; the slow first answer must
        // not overwrite the fast second one and show the wrong page.
        let resolveFirst: (() => void) | null = null;
        let call = 0;
        const store = new RosterQueryStore(async q => {
            call++;
            if (call === 1) {
                await new Promise<void>(resolve => (resolveFirst = resolve));
            }
            return applyRosterQuery(roster, q);
        });

        const first = store.reload();
        const second = store.patchFilters({ registered: 'registered' });
        resolveFirst!();
        await Promise.all([first, second]);

        expect(store.rows().every(r => r.registered === true)).toBe(true);
        expect(store.loading()).toBe(false);
    });
});
