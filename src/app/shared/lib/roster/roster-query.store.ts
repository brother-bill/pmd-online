import { computed, signal } from '@angular/core';
import type { WritableSignal } from '@angular/core';
import { BALANCE } from '../../config/balance.config';
import {
    applyRosterQuery,
    clampPage,
    defaultRosterFilters,
    pageCountFor,
} from './roster-query';
import type {
    RosterFilters,
    RosterPage,
    RosterQuery,
    RosterQuerySource,
    RosterSort,
} from './roster-query';
import type { PmdRosterEntry } from '../../../core/services/database/database.service';

const EMPTY_PAGE: RosterPage = { rows: [], total: 0, page: 0, pageCount: 1, nextCursor: null };
const NO_COPIES: ReadonlyMap<string, number> = new Map();

/**
 * One paged view of the roster (doc 28 §7): page, page size, sort and
 * filters as signals, plus the rows the current query resolved to.
 *
 * Deliberately a PLAIN CLASS, not a root-provided service: the register
 * tab, the team desk and the storage list are three independent views of
 * the same roster and each owns its own page. A shared singleton would make
 * opening the register move the team desk's cursor.
 *
 * The store never reads the database itself — it calls a `RosterQuerySource`.
 * Locally that's `SaveService.queryRoster` (an RxDB
 * `.find().sort().skip().limit()`); the server-paged tabs later tickets add
 * pass a source that chains `cursor` instead, and nothing else changes.
 */
export class RosterQueryStore {
    private readonly _page = signal(0);
    private readonly _pageSize = signal<number>(BALANCE.rosterPageSize);
    private readonly _sort = signal<RosterSort>('recruited-desc');
    private readonly _filters: WritableSignal<RosterFilters>;
    private readonly _result = signal<RosterPage>(EMPTY_PAGE);
    private readonly _loading = signal(false);
    /** Guards against an older in-flight load overwriting a newer one. */
    private loadToken = 0;

    readonly page = this._page.asReadonly();
    readonly pageSize = this._pageSize.asReadonly();
    readonly sort = this._sort.asReadonly();
    /** Lazy, because `_filters` is only built in the constructor (its base). */
    readonly filters = computed(() => this._filters());
    readonly loading = this._loading.asReadonly();

    readonly rows = computed(() => this._result().rows);
    readonly total = computed(() => this._result().total);
    readonly pageCount = computed(() => this._result().pageCount);
    /** Row id → copies in the whole roster; empty unless `duplicates` is on. */
    readonly copies = computed(() => this._result().copies ?? NO_COPIES);
    /** 1-based, for "Page 3 / 20". */
    readonly pageLabelIndex = computed(() => this._result().page + 1);
    readonly hasPrev = computed(() => this._result().page > 0);
    readonly hasNext = computed(() => this._result().page < this._result().pageCount - 1);

    /**
     * The filters this view starts from and `clearFilters` returns to. The
     * register's box is the roster's storage shelf (`shelf: 'storage'`, its
     * party is a strip of its own), so "clear" must not pour the party back
     * into it.
     */
    readonly baseFilters: RosterFilters;

    constructor(
        private readonly source: RosterQuerySource,
        base: Partial<RosterFilters> = {},
    ) {
        this.baseFilters = { ...defaultRosterFilters(), ...base };
        this._filters = signal(this.baseFilters);
    }

    /** An in-memory source — the default for specs and offline fallbacks. */
    static fromEntries(entries: readonly PmdRosterEntry[]): RosterQueryStore {
        return new RosterQueryStore(query => Promise.resolve(applyRosterQuery(entries, query)));
    }

    /** The query the next load will run. */
    query(): RosterQuery {
        return {
            page: this._page(),
            pageSize: this._pageSize(),
            sort: this._sort(),
            filters: this._filters(),
        };
    }

    /**
     * Run the current query. The result's `page` is authoritative — the
     * source clamps it, so deleting the last row of the last page lands on
     * the new last page instead of an empty one.
     */
    async reload(): Promise<void> {
        const token = ++this.loadToken;
        this._loading.set(true);
        try {
            const result = await this.source(this.query());
            if (token !== this.loadToken) return;
            this._result.set(result);
            this._page.set(result.page);
        } finally {
            if (token === this.loadToken) this._loading.set(false);
        }
    }

    /** Jump to a 0-based page, clamped to what the last load knows about. */
    async goToPage(page: number): Promise<void> {
        const next = clampPage(page, this.total(), this._pageSize());
        if (next === this._page()) return;
        this._page.set(next);
        await this.reload();
    }

    async nextPage(): Promise<void> {
        await this.goToPage(this._page() + 1);
    }

    async prevPage(): Promise<void> {
        await this.goToPage(this._page() - 1);
    }

    async setSort(sort: RosterSort): Promise<void> {
        if (sort === this._sort()) return;
        this._sort.set(sort);
        this._page.set(0);
        await this.reload();
    }

    async setPageSize(pageSize: number): Promise<void> {
        const next = Math.max(1, Math.trunc(pageSize));
        if (next === this._pageSize()) return;
        this._pageSize.set(next);
        this._page.set(0);
        await this.reload();
    }

    /**
     * Narrow the view. Always back to page 1: page 7 of the old result set
     * is a meaningless position in the new one.
     */
    async patchFilters(patch: Partial<RosterFilters>): Promise<void> {
        this._filters.update(current => ({ ...current, ...patch }));
        this._page.set(0);
        await this.reload();
    }

    async clearFilters(): Promise<void> {
        this._filters.set(this.baseFilters);
        this._page.set(0);
        await this.reload();
    }

    /**
     * Page count derived from a total the caller already has — lets a
     * cap meter render before the first load resolves.
     */
    static pageCount(total: number, pageSize: number): number {
        return pageCountFor(total, pageSize);
    }
}
