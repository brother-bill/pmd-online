import {
    ChangeDetectionStrategy,
    Component,
    DestroyRef,
    Injectable,
    inject,
    signal,
} from '@angular/core';
import type { Listing } from '@singularity/pmd-contracts';
import type { MarketKind, MarketSort } from '../../../../services/market.service';
import { DialogService } from '../../../../../../core/services/dialog/dialog.service';
import { PmdPageCueComponent, injectPageCue } from '../../../../../../shared/components/cursor-list/pmd-page-cue.component';
import { PmdPagerDirective } from '../../../../../../shared/components/cursor-list/pmd-pager.directive';
import { LibGameButtonDirective } from '@singularity/ngx-ui';
import { TradePostStore } from '../trade-post-store';
import type { CounterLoader } from '../trade-post-store';
import { listingLabel, resolveItemId, statusLabel } from '../trade-post-labels';

/** Filters, as literals so validate:story-keys can see every label key. */
const KIND_FILTERS: readonly { value: '' | MarketKind; key: string }[] = [
    { value: '', key: 'story.market.filter.all' },
    { value: 'item', key: 'story.market.filter.item' },
    { value: 'pokemon', key: 'story.market.filter.pokemon' },
];

/**
 * What the Market keeps between visits to its tab: the page on screen, the
 * cursors walked to reach it, and the query. The shell provides it, so
 * leaving for the Vault and coming back finds the same sort, filter and page
 * (and the last page shown until the refresh lands), as it always has.
 */
@Injectable()
export class MarketCounterState {
    readonly listings = signal<Listing[]>([]);
    /** Cursors used to reach pages 2…N — its length IS the page index. */
    readonly trail = signal<string[]>([]);
    /** The cursor that opens the NEXT page, or null at the end of the list. */
    readonly nextCursor = signal<string | null>(null);
    readonly sort = signal<MarketSort>('newest');
    readonly kind = signal<'' | MarketKind>('');
    readonly search = signal('');
}

/**
 * The Market counter (doc 24 §5): every open listing, as a sortable data
 * table with a keyset pager. It keeps the frame's body scroll — a table
 * whose page is a place you are told you are on already answers doc 29's
 * complaint, and its aria-sorted headers are semantics a `role="list"`
 * cannot carry (doc 29 §7b).
 */
@Component({
    selector: 'app-trade-post-market-counter',
    standalone: true,
    changeDetection: ChangeDetectionStrategy.OnPush,
    imports: [LibGameButtonDirective, PmdPageCueComponent, PmdPagerDirective],
    template: `
        <div class="controls">
            <label class="control">
                <span>{{ t('story.market.filter.label') }}</span>
                <select [value]="kind()" (change)="setKind($event)">
                    @for (option of kindFilters; track option.value) {
                    <option [value]="option.value">{{ t(option.key) }}</option>
                    }
                </select>
            </label>
            @if (kind()) {
            <label class="control">
                <span>{{ t('story.market.search.label') }}</span>
                <input
                    type="search"
                    [value]="search()"
                    aria-describedby="post-search-hint"
                    (input)="setSearch($event)"
                    (keydown.enter)="reloadNow()" />
            </label>
            <p id="post-search-hint" class="hint">{{ t('story.market.search.hint') }}</p>
            }
        </div>
        <table class="grid">
            <caption class="sr-only">{{ t('story.market.table.caption') }}</caption>
            <thead>
                <tr>
                    @for (column of marketColumns; track column.labelKey) {
                    @if (column.sort; as columnSort) {
                    <th scope="col" [attr.aria-sort]="ariaSort(columnSort)">
                        <button
                            type="button"
                            libGameBtn variant="ghost"
                            class="sort"
                            [attr.aria-label]="
                                t('story.market.sort.action', {
                                    column: t(column.labelKey),
                                    order: t(sortStateKey(columnSort))
                                })
                            "
                            (click)="toggleSort(columnSort)">
                            {{ t(column.labelKey) }}{{ sortGlyph(columnSort) }}
                        </button>
                    </th>
                    } @else {
                    <th scope="col">{{ t(column.labelKey) }}</th>
                    }
                    }
                    <th scope="col">{{ t('story.market.column.action') }}</th>
                </tr>
            </thead>
            <tbody>
                @for (listing of listings(); track listing.id) {
                <tr>
                    <th scope="row" class="good">{{ listingLabel(listing) }}</th>
                    <td>{{ sellerLabel(listing) }}</td>
                    <td class="num">{{ listing.total }}P</td>
                    <td>
                        <span class="status">{{ statusLabel(listing.status) }}</span>
                    </td>
                    <td class="detail">{{ listedOn(listing) }}</td>
                    <td>
                        @if (listing.status === 'active' && signedIn() && !frozen()) {
                        <button
                            type="button"
                            libGameBtn variant="secondary" class="action"
                            [attr.aria-label]="
                                t('story.market.buy.action', {
                                    good: listingLabel(listing),
                                    price: listing.total
                                })
                            "
                            (click)="buy(listing)">
                            {{ t('story.market.action.buy') }}
                        </button>
                        } @else {
                        <span class="muted">{{ statusLabel(listing.status) }}</span>
                        }
                    </td>
                </tr>
                } @empty {
                <tr>
                    <td class="empty-row" colspan="6">{{ t('story.market.empty.market') }}</td>
                </tr>
                }
            </tbody>
        </table>
        <!-- Keyset paging (paging.ts): a cursor names the row you last
             saw, so there is no row count to divide into a page total.
             The pager states which page you are on and whether there is
             another — never "of N", which the Post cannot know.
             appPmdPager: LT/RT and PgUp/PgDn turn it from anywhere in
             the Post while the Market tab is up, with the device's
             pair printed beside Prev/Next. -->
        <div
            class="pager"
            appPmdPager
            (pmdPageTurn)="$event === 1 ? nextPage() : previousPage()">
            <app-pmd-page-cue side="prev" />
            <button
                type="button"
                libGameBtn variant="secondary" class="action"
                [disabled]="trail().length === 0"
                [attr.aria-describedby]="pageCue() ? 'trade-post-page-hint' : null"
                (click)="previousPage()">
                {{ t('story.market.page.prev') }}
            </button>
            <span class="page-label">{{
                t('story.market.page.current', { page: trail().length + 1 })
            }}</span>
            <button
                type="button"
                libGameBtn variant="secondary" class="action"
                [disabled]="!nextCursor()"
                [attr.aria-describedby]="pageCue() ? 'trade-post-page-hint' : null"
                (click)="nextPage()">
                {{ t('story.market.page.next') }}
            </button>
            <app-pmd-page-cue side="next" />
            @if (pageCue(); as cue) {
            <span class="sr-only" id="trade-post-page-hint">{{ cue.hint }}</span>
            }
        </div>
    `,
    styleUrl: '../trade-post-counter.scss',
    styles: [
        `
            .controls {
                display: flex;
                gap: 8px;
                margin-bottom: 6px;
                flex-wrap: wrap;
            }

            .grid {
                width: 100%;
                border-collapse: collapse;
                font-size: max(var(--ui-text-floor, 0px), calc(11px * var(--ui-font-scale, 1)));
            }

            .grid th,
            .grid td {
                text-align: left;
                padding: 4px 6px;
                border-bottom: 1px solid rgba(255, 255, 255, 0.15);
                font-weight: normal;
            }

            .grid .num {
                text-align: right;
            }

            /* A ghost game button: no fill or edge at rest, the lib's hover
               and focus, and a finger's target on a touch screen. */
            .sort {
                color: inherit;
                font: inherit;
                border-width: 0;
                padding: 6px;
                text-decoration: underline dotted;
            }

            .page-label {
                font-size: max(var(--ui-text-floor, 0px), calc(10px * var(--ui-font-scale, 1)));
                color: var(--pmd-info);
            }

            .pager {
                display: flex;
                gap: 8px;
                align-items: center;
                justify-content: center;
                margin-top: 6px;
            }

            .muted {
                opacity: 0.7;
                font-size: max(var(--ui-text-floor, 0px), calc(10px * var(--ui-font-scale, 1)));
            }

            .sr-only {
                position: absolute;
                width: 1px;
                height: 1px;
                overflow: hidden;
                clip: rect(0 0 0 0);
                white-space: nowrap;
            }
        `,
    ],
})
export class MarketCounterComponent {
    protected readonly store = inject(TradePostStore);
    private readonly dialogService = inject(DialogService);
    private readonly state = inject(MarketCounterState);
    private readonly market = this.store.market;

    /**
     * `sort: null` = a plain header. Only the orders `MarketQuerySchema`
     * actually accepts get the sortable-button UI — a header that asked for a
     * sort the Post has no name for would be a 400 dressed as a feature.
     */
    protected readonly marketColumns: readonly { sort: MarketSort | null; labelKey: string }[] = [
        { sort: null, labelKey: 'story.market.column.good' },
        { sort: null, labelKey: 'story.market.column.seller' },
        { sort: 'price-asc', labelKey: 'story.market.column.price' },
        { sort: null, labelKey: 'story.market.column.status' },
        { sort: 'newest', labelKey: 'story.market.column.listed' },
    ];
    protected readonly kindFilters = KIND_FILTERS;
    /** LT/RT or PgUp/PgDn beside the Market's Prev/Next; null on touch. */
    protected readonly pageCue = injectPageCue();

    protected readonly signedIn = this.store.signedIn;
    protected readonly frozen = this.store.frozen;
    protected readonly listings = this.state.listings;
    protected readonly trail = this.state.trail;
    protected readonly nextCursor = this.state.nextCursor;
    protected readonly sort = this.state.sort;
    protected readonly kind = this.state.kind;
    protected readonly search = this.state.search;

    private readonly load: CounterLoader = async current => {
        const trail = this.trail();
        const { data, source } = await this.market.browse({
            cursor: trail.length > 0 ? trail[trail.length - 1] : undefined,
            sort: this.sort(),
            kind: this.kind() || undefined,
            ...this.textFilter(),
        });
        if (!current()) return false;
        this.listings.set(data.items);
        this.nextCursor.set(data.hasMore ? data.nextCursor : null);
        this.store.source.set(source);
        return true;
    };

    constructor() {
        this.store.scroll.set('body');
        void this.store.attach(this.load);
        inject(DestroyRef).onDestroy(() => this.store.detach(this.load));
    }

    protected t(key: string, params?: Record<string, string | number>): string {
        return this.store.t(key, params);
    }

    /** The typed filter, routed to whichever exact field the kind implies. */
    private textFilter(): { itemId?: string; species?: string } {
        const text = this.search().trim();
        if (!text) return {};
        if (this.kind() === 'item') return { itemId: resolveItemId(text) };
        if (this.kind() === 'pokemon') return { species: text };
        return {};
    }

    // ─── labels ───

    protected listingLabel(listing: Listing): string {
        return listingLabel(this.store.labels, listing);
    }

    protected sellerLabel(listing: Listing): string {
        return listing.sellerTeamName ?? this.t('story.market.seller.anonymous');
    }

    protected statusLabel(status: string): string {
        return statusLabel(this.store.labels, status);
    }

    /** Listing date, localised — the sortable "Listed" column's cell. */
    protected listedOn(listing: Listing): string {
        const date = new Date(listing.createdAt);
        return Number.isNaN(date.getTime()) ? '—' : date.toLocaleDateString();
    }

    // ─── sorting / paging / filters ───

    protected ariaSort(column: MarketSort): 'ascending' | 'descending' | 'none' {
        if (column === 'price-asc') {
            if (this.sort() === 'price-asc') return 'ascending';
            if (this.sort() === 'price-desc') return 'descending';
            return 'none';
        }
        return this.sort() === column ? 'ascending' : 'none';
    }

    /** Sorted-state key so the header's accessible name says the order aloud. */
    protected sortStateKey(column: MarketSort): string {
        const state = this.ariaSort(column);
        if (state === 'ascending') return 'story.market.sort.ascending';
        if (state === 'descending') return 'story.market.sort.descending';
        return 'story.market.sort.unsorted';
    }

    /** Never colour-only: the active sort also carries a glyph in the label. */
    protected sortGlyph(column: MarketSort): string {
        const state = this.ariaSort(column);
        return state === 'ascending' ? ' ▲' : state === 'descending' ? ' ▼' : '';
    }

    protected toggleSort(column: MarketSort): void {
        this.sort.set(
            column === 'price-asc' && this.sort() === 'price-asc' ? 'price-desc' : column,
        );
        this.rewind();
    }

    /** Forward a page: the cursor the last answer handed back opens the next. */
    protected nextPage(): void {
        const cursor = this.nextCursor();
        if (!cursor) return;
        this.trail.update(trail => [...trail, cursor]);
        void this.store.reload();
    }

    /**
     * Back a page. Keyset paging has no "cursor for the previous page", so the
     * trail of cursors already walked is what makes Previous possible at all.
     */
    protected previousPage(): void {
        if (this.trail().length === 0) return;
        this.trail.update(trail => trail.slice(0, -1));
        void this.store.reload();
    }

    /** Any change to the query invalidates every cursor drawn against the old one. */
    private rewind(): void {
        this.trail.set([]);
        this.nextCursor.set(null);
        void this.store.reload();
    }

    protected setKind(event: Event): void {
        this.kind.set((event.target as HTMLSelectElement).value as '' | MarketKind);
        this.rewind();
    }

    protected setSearch(event: Event): void {
        this.search.set((event.target as HTMLInputElement).value);
    }

    /** Re-run the current counter (Enter in the search box). */
    protected reloadNow(): void {
        this.rewind();
    }

    // ─── actions ───

    protected async buy(listing: Listing): Promise<void> {
        const confirmed = await this.dialogService.confirm({
            title: this.t('story.market.buy.confirm.title'),
            body: this.t('story.market.buy.confirm.body', {
                good: this.listingLabel(listing),
                total: listing.total,
            }),
            confirmLabel: this.t('story.market.action.buy'),
            cancelLabel: this.t('story.market.action.dismiss'),
            defaultTo: 'cancel',
        });
        if (!confirmed) return;
        const bought = await this.market.buy(listing.id);
        if (!bought) {
            this.store.notice.set(this.store.failLine('story.market.buy.fail'));
            await this.store.afterWrite();
            return;
        }
        // A bought good lands in MY Vault; withdrawing it is a separate,
        // deliberate act on the Vault tab (doc 24 §5 one-way door).
        this.store.notice.set(this.t('story.market.buy.ok', { good: this.listingLabel(listing) }));
        await this.store.afterWrite();
    }
}
