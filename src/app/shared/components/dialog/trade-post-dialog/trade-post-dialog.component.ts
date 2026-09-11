import {
    ChangeDetectionStrategy,
    Component,
    DestroyRef,
    computed,
    inject,
    signal,
} from '@angular/core';
import { DialogRef } from '@angular/cdk/dialog';
import { TranslationService } from '@singularity/ngx-utils';
import { marketItem } from '@singularity/pmd-contracts';
import type {
    ImportOffer,
    MarketListing,
    MarketSort,
    Parcel,
    VaultGood,
    VaultRow,
} from '@singularity/pmd-contracts';
import { MARKET } from '../../../config/balance.config';
import { getItemDef } from '../../../config/item-registry';
import { rankForRp } from '../../../lib/dungeon/progression';
import { MarketService } from '../../../../core/services/market/market.service';
import type { MarketSource } from '../../../../core/services/market/market.service';
import { SaveService } from '../../../../core/services/save/save.service';
import { SyncService } from '../../../../core/services/sync/sync.service';
import { DialogService } from '../../../../core/services/dialog/dialog.service';
import { StoryStateService } from '../../../../core/services/story/story-state.service';
import { PmdDialogFrameComponent } from '../pmd-dialog-frame/pmd-dialog-frame.component';

type PostTab = 'market' | 'stall' | 'vault' | 'imports' | 'parcels';

/** Filters, as literals so validate:story-keys can see every label key. */
const KIND_FILTERS: readonly { value: '' | 'item' | 'pokemon' | 'poke'; key: string }[] = [
    { value: '', key: 'story.market.filter.all' },
    { value: 'item', key: 'story.market.filter.item' },
    { value: 'pokemon', key: 'story.market.filter.pokemon' },
    { value: 'poke', key: 'story.market.filter.poke' },
];

const STATUS_KEYS: Record<string, string> = {
    open: 'story.market.status.open',
    sold: 'story.market.status.sold',
    expired: 'story.market.status.expired',
};

const PARCEL_STATUS_KEYS: Record<string, string> = {
    pending: 'story.market.parcels.status.pending',
    accepted: 'story.market.parcels.status.accepted',
    declined: 'story.market.parcels.status.declined',
    collected: 'story.market.parcels.status.collected',
};

/**
 * Pelipper's Trade Post (design doc 24 §5–§8).
 *
 * Five counters behind one tab strip: browse the Market, run My Stall, empty
 * the Vault, deal with Kecleon Imports, and send/receive Parcels. Every good
 * on every tab is a SERVER-side Vault good — the List and Compose pickers
 * read `market.vault()` and nothing else, so a bag stack or a roster member
 * is not merely disallowed here, it is unreachable. The only traffic in the
 * other direction is Withdraw, which hands the server's ack to
 * `SaveService.applyVaultWithdrawal` (idempotent by ack id).
 *
 * Offline the Post still opens: the Market shows the last page the server
 * really served, marked as such, with Pelipper's "the courier is delayed"
 * line. Nothing is ever simulated.
 */
@Component({
    selector: 'app-trade-post-dialog',
    standalone: true,
    changeDetection: ChangeDetectionStrategy.OnPush,
    imports: [PmdDialogFrameComponent],
    template: `
        <app-pmd-dialog-frame role="dialog" [attr.aria-label]="t('story.market.title')" scroll="child">
            <h2 class="title" pmdDialogHeader>{{ t('story.market.title') }}</h2>
            <div class="tabs" role="tablist" [attr.aria-label]="t('story.market.title')" pmdDialogHeader>
                @for (entry of tabs; track entry.key) {
                <button
                    type="button"
                    role="tab"
                    class="tab"
                    [id]="'post-tab-' + entry.key"
                    [attr.aria-controls]="'post-panel-' + entry.key"
                    [attr.aria-selected]="tab() === entry.key"
                    [class.active]="tab() === entry.key"
                    (click)="selectTab(entry.key)">
                    {{ t(entry.labelKey) }}
                </button>
                }
            </div>

            <div
                class="tab-panel"
                role="tabpanel"
                [id]="'post-panel-' + tab()"
                [attr.aria-labelledby]="'post-tab-' + tab()">
                @if (!signedIn()) {
                <p class="empty">{{ t('story.market.guest.signin') }}</p>
                <p class="empty hint">{{ t('story.market.guest.hint') }}</p>
                }

                @if (tab() === 'market') {
                <div class="controls">
                    <label class="control">
                        <span>{{ t('story.market.filter.label') }}</span>
                        <select [value]="kind()" (change)="setKind($event)">
                            @for (option of kindFilters; track option.value) {
                            <option [value]="option.value">{{ t(option.key) }}</option>
                            }
                        </select>
                    </label>
                    <label class="control">
                        <span>{{ t('story.market.search.label') }}</span>
                        <input
                            type="search"
                            [value]="search()"
                            (input)="setSearch($event)"
                            (keydown.enter)="reloadNow()" />
                    </label>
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
                            <th scope="row" class="good">{{ goodLabel(listing.good) }}</th>
                            <td>{{ listing.sellerName }}</td>
                            <td class="num">{{ listing.price }}P</td>
                            <td>
                                <span class="status">{{ statusLabel(listing.status) }}</span>
                            </td>
                            <td class="detail">{{ listedOn(listing) }}</td>
                            <td>
                                @if (listing.status === 'open' && signedIn()) {
                                <button
                                    type="button"
                                    class="pmd-button action"
                                    [attr.aria-label]="
                                        t('story.market.buy.action', {
                                            good: goodLabel(listing.good),
                                            price: listing.price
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
                <div class="pager">
                    <button
                        type="button"
                        class="pmd-button action"
                        [disabled]="pageIndex() === 0"
                        (click)="turnPage(-1)">
                        {{ t('story.market.page.prev') }}
                    </button>
                    <span class="page-label">{{
                        t('story.market.page.number', { page: pageIndex() + 1 })
                    }}</span>
                    <button
                        type="button"
                        class="pmd-button action"
                        [disabled]="!hasMore()"
                        (click)="turnPage(1)">
                        {{ t('story.market.page.next') }}
                    </button>
                </div>
                } @else if (tab() === 'stall') {
                <p class="note" role="note">
                    {{ t('story.market.list.slots', { open: myListings().length, slots: stallSlots() }) }}
                </p>
                <ul class="rows">
                    @for (listing of myListings(); track listing.id) {
                    <li class="row">
                        <span class="good">{{ goodLabel(listing.good) }}</span>
                        <span class="detail">
                            {{ listing.price }}P · {{ statusLabel(listing.status) }}
                        </span>
                        <button
                            type="button"
                            class="pmd-button action"
                            [attr.aria-label]="
                                t('story.market.cancel.action', { good: goodLabel(listing.good) })
                            "
                            (click)="cancelListing(listing)">
                            {{ t('story.market.action.cancel') }}
                        </button>
                    </li>
                    } @empty {
                    <li class="row">{{ t('story.market.empty.stall') }}</li>
                    }
                </ul>
                <h3 class="section">{{ t('story.market.list.heading') }}</h3>
                <ul class="rows">
                    @for (row of listableRows(); track row.id) {
                    <li class="row" [class.selected]="listRowId() === row.id">
                        <span class="good">{{ goodLabel(row.good) }}</span>
                        <button
                            type="button"
                            class="pmd-button action"
                            [attr.aria-pressed]="listRowId() === row.id"
                            (click)="selectListRow(row)">
                            {{ t('story.market.list.pick') }}
                        </button>
                    </li>
                    } @empty {
                    <li class="row">{{ t('story.market.empty.vault') }}</li>
                    }
                </ul>
                @if (listRow(); as row) {
                <div class="price-form">
                    <label class="control" for="post-price">
                        <span>{{ t('story.market.list.price.label') }}</span>
                    </label>
                    <input
                        id="post-price"
                        type="number"
                        inputmode="numeric"
                        [min]="priceBounds().min"
                        [max]="priceBounds().max"
                        [value]="price()"
                        aria-describedby="post-price-hint"
                        (input)="setPrice($event)" />
                    <p id="post-price-hint" class="hint">
                        {{
                            t('story.market.list.price.hint', {
                                min: priceBounds().min,
                                max: priceBounds().max
                            })
                        }}
                        @if (referencePrice(row.good); as reference) {
                        <span class="reference">{{
                            t('story.market.reference', { price: reference })
                        }}</span>
                        }
                    </p>
                    <button type="button" class="pmd-button action" (click)="list(row)">
                        {{ t('story.market.action.list') }}
                    </button>
                </div>
                }
                } @else if (tab() === 'vault') {
                <ul class="rows">
                    @for (row of vaultRows(); track row.id) {
                    <li class="row">
                        <span class="good">{{ goodLabel(row.good) }}</span>
                        <span class="detail">
                            @if (row.locked) {
                            {{ t('story.market.vault.locked') }}
                            } @else {
                            {{ t('story.market.vault.ready') }}
                            }
                        </span>
                        <button
                            type="button"
                            class="pmd-button action"
                            [disabled]="!!row.locked || !signedIn()"
                            [attr.aria-label]="
                                t('story.market.withdraw.action', { good: goodLabel(row.good) })
                            "
                            (click)="withdraw(row)">
                            {{ t('story.market.action.withdraw') }}
                        </button>
                    </li>
                    } @empty {
                    <li class="row">{{ t('story.market.empty.vault') }}</li>
                    }
                </ul>
                } @else if (tab() === 'imports') {
                <p class="note" role="note">{{ t('story.square.post.kecleon.1') }}</p>
                <ul class="rows">
                    @for (offer of offers(); track offer.itemId) {
                    <li class="row">
                        <span class="good">{{ itemName(offer.itemId) }}</span>
                        <span class="detail">
                            {{ t('story.market.imports.price', { price: offer.price }) }} ·
                            {{ t('story.market.imports.sellback', { price: offer.sellBackPrice }) }}
                        </span>
                        <button
                            type="button"
                            class="pmd-button action"
                            [disabled]="!signedIn()"
                            [attr.aria-label]="
                                t('story.market.imports.buy.action', {
                                    good: itemName(offer.itemId),
                                    price: offer.price
                                })
                            "
                            (click)="buyImport(offer)">
                            {{ t('story.market.action.import') }}
                        </button>
                    </li>
                    } @empty {
                    <li class="row">{{ t('story.square.post.kecleon.2') }}</li>
                    }
                </ul>
                <h3 class="section">{{ t('story.market.imports.sell.heading') }}</h3>
                <ul class="rows">
                    @for (row of listableRows(); track row.id) {
                    <li class="row">
                        <span class="good">{{ goodLabel(row.good) }}</span>
                        <button
                            type="button"
                            class="pmd-button action"
                            [attr.aria-label]="
                                t('story.market.imports.sell.action', { good: goodLabel(row.good) })
                            "
                            (click)="sellImport(row)">
                            {{ t('story.market.action.sell') }}
                        </button>
                    </li>
                    } @empty {
                    <li class="row">{{ t('story.market.empty.vault') }}</li>
                    }
                </ul>
                } @else {
                <ul class="rows">
                    @for (parcel of parcels(); track parcel.id) {
                    <li class="row">
                        <span class="good">{{ goodLabel(parcel.good) }}</span>
                        <span class="detail">
                            {{
                                parcel.direction === 'incoming'
                                    ? t('story.market.parcels.from', { code: parcel.friendCode })
                                    : t('story.market.parcels.to', { code: parcel.friendCode })
                            }}
                            · {{ parcelStatusLabel(parcel.status) }}
                        </span>
                        @if (parcel.direction === 'incoming' && parcel.status === 'pending') {
                        <span class="row-actions">
                            <button
                                type="button"
                                class="pmd-button action"
                                (click)="acceptParcel(parcel)">
                                {{ t('story.market.parcels.accept') }}
                            </button>
                            <button
                                type="button"
                                class="pmd-button action"
                                (click)="declineParcel(parcel)">
                                {{ t('story.market.parcels.decline') }}
                            </button>
                        </span>
                        }
                    </li>
                    } @empty {
                    <li class="row">{{ t('story.market.empty.parcels') }}</li>
                    }
                </ul>
                <h3 class="section">{{ t('story.market.parcels.compose') }}</h3>
                <ul class="rows">
                    @for (row of listableRows(); track row.id) {
                    <li class="row" [class.selected]="parcelRowId() === row.id">
                        <span class="good">{{ goodLabel(row.good) }}</span>
                        <button
                            type="button"
                            class="pmd-button action"
                            [attr.aria-pressed]="parcelRowId() === row.id"
                            (click)="parcelRowId.set(row.id)">
                            {{ t('story.market.list.pick') }}
                        </button>
                    </li>
                    } @empty {
                    <li class="row">{{ t('story.market.empty.vault') }}</li>
                    }
                </ul>
                @if (parcelRowId()) {
                <div class="price-form">
                    <label class="control" for="post-code">
                        <span>{{ t('story.market.parcels.code.label') }}</span>
                    </label>
                    <input
                        id="post-code"
                        type="text"
                        [value]="friendCode()"
                        aria-describedby="post-code-hint"
                        (input)="setFriendCode($event)" />
                    <p id="post-code-hint" class="hint">
                        {{ t('story.market.parcels.code.hint') }}
                    </p>
                    <button
                        type="button"
                        class="pmd-button action"
                        [disabled]="friendCode().trim().length === 0"
                        (click)="compose()">
                        {{ t('story.market.parcels.send') }}
                    </button>
                </div>
                }
                }
            </div>

            <div class="footer" pmdDialogFooter>
                <!-- One live region for every counter: results are ANNOUNCED,
                     not only shown (doc 24 §8). -->
                <p class="notice" role="status" aria-live="polite">{{ notice() }}</p>
                @if (source() === 'local') {
                <p class="delayed" role="note">{{ t('story.square.post.delayed') }}</p>
                }
                <button type="button" class="pmd-button action close" (click)="dialogRef.close()">
                    {{ t('story.market.action.close') }}
                </button>
            </div>
        </app-pmd-dialog-frame>
    `,
    styles: [
        `
            app-pmd-dialog-frame {
                width: 520px;
            }

            .title {
                margin: 0 0 8px;
                font-size: calc(18px * var(--ui-font-scale, 1));
            }

            .tabs {
                display: flex;
                gap: 4px;
                margin-bottom: 8px;
            }

            .tab {
                flex: 1;
                background: rgba(255, 255, 255, 0.08);
                border: 1px solid rgba(255, 255, 255, 0.3);
                border-radius: 4px 4px 0 0;
                color: inherit;
                font: inherit;
                font-size: calc(12px * var(--ui-font-scale, 1));
                padding: 4px;
                cursor: pointer;
            }

            .tab.active {
                background: rgba(255, 255, 255, 0.25);
                /* Not colour alone: the selected tab also carries the gold rule */
                border-bottom: 2px solid var(--pmd-gold-bright, #ffd54f);
            }

            /* Fixed-height panel: switching counters must not resize the frame.
               It is the scroll owner (scroll="child" on the frame). */
            .tab-panel {
                height: calc(52dvh * var(--ui-dialog-zoom-inv, 0.3333));
                min-height: 0;
                overflow-y: auto;
            }

            .controls {
                display: flex;
                gap: 8px;
                margin-bottom: 6px;
                flex-wrap: wrap;
            }

            .control {
                display: flex;
                gap: 4px;
                align-items: center;
                font-size: calc(11px * var(--ui-font-scale, 1));
            }

            .control select,
            .control input,
            .price-form input {
                font: inherit;
                font-size: calc(11px * var(--ui-font-scale, 1));
                background: rgba(255, 255, 255, 0.1);
                color: inherit;
                border: 1px solid rgba(255, 255, 255, 0.35);
                border-radius: 3px;
                padding: 2px 4px;
            }

            .grid {
                width: 100%;
                border-collapse: collapse;
                font-size: calc(11px * var(--ui-font-scale, 1));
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

            .sort {
                background: none;
                border: none;
                color: inherit;
                font: inherit;
                padding: 0;
                cursor: pointer;
                text-decoration: underline dotted;
            }

            .rows {
                list-style: none;
                margin: 0;
                padding: 0;
            }

            .row {
                display: flex;
                flex-wrap: wrap;
                gap: 6px;
                align-items: center;
                justify-content: space-between;
                background: rgba(255, 255, 255, 0.07);
                border: 1px solid rgba(255, 255, 255, 0.2);
                border-radius: 4px;
                padding: 6px 8px;
                margin-bottom: 4px;
                font-size: calc(12px * var(--ui-font-scale, 1));
            }

            .row.selected {
                border-color: var(--pmd-gold-bright, #ffd54f);
            }

            .row-actions {
                display: flex;
                gap: 6px;
            }

            .detail,
            .hint,
            .page-label {
                font-size: calc(10px * var(--ui-font-scale, 1));
                color: #80d8ff;
            }

            .reference {
                margin-left: 6px;
                color: var(--pmd-gold-bright, #ffd54f);
            }

            .section {
                margin: 10px 0 4px;
                font-size: calc(12px * var(--ui-font-scale, 1));
                font-weight: normal;
            }

            .note {
                margin: 0 0 6px;
                font-size: calc(11px * var(--ui-font-scale, 1));
                opacity: 0.85;
                line-height: 1.4;
            }

            .price-form {
                display: flex;
                flex-wrap: wrap;
                gap: 6px;
                align-items: center;
                margin-top: 6px;
            }

            .pager {
                display: flex;
                gap: 8px;
                align-items: center;
                justify-content: center;
                margin-top: 6px;
            }

            .empty,
            .empty-row {
                margin: 0 0 6px;
                font-size: calc(12px * var(--ui-font-scale, 1));
                opacity: 0.8;
                line-height: 1.5;
            }

            .muted {
                opacity: 0.7;
                font-size: calc(10px * var(--ui-font-scale, 1));
            }

            .footer {
                display: flex;
                flex-direction: column;
                gap: 4px;
                margin-top: 8px;
            }

            .notice {
                margin: 0;
                min-height: calc(14px * var(--ui-font-scale, 1));
                font-size: calc(11px * var(--ui-font-scale, 1));
                color: #80d8ff;
            }

            .delayed {
                margin: 0;
                font-size: calc(11px * var(--ui-font-scale, 1));
                color: var(--pmd-gold-bright, #ffd54f);
            }

            .action {
                font-size: calc(10px * var(--ui-font-scale, 1));
                padding: 2px 10px;
            }

            .action.close {
                align-self: flex-end;
                font: inherit;
                padding: 4px 14px;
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
export class TradePostDialogComponent {
    protected readonly dialogRef = inject<DialogRef<void>>(DialogRef);
    private readonly market = inject(MarketService);
    private readonly save = inject(SaveService);
    private readonly sync = inject(SyncService);
    private readonly dialogService = inject(DialogService);
    private readonly storyState = inject(StoryStateService);
    private readonly trans = inject(TranslationService);

    protected readonly tabs = [
        { key: 'market' as const, labelKey: 'story.market.tabs.market' },
        { key: 'stall' as const, labelKey: 'story.market.tabs.stall' },
        { key: 'vault' as const, labelKey: 'story.market.tabs.vault' },
        { key: 'imports' as const, labelKey: 'story.market.tabs.imports' },
        { key: 'parcels' as const, labelKey: 'story.market.tabs.parcels' },
    ];
    /** `sort: null` = a plain header; the rest carry the sortable-button UI. */
    protected readonly marketColumns: readonly { sort: MarketSort | null; labelKey: string }[] = [
        { sort: 'name', labelKey: 'story.market.column.good' },
        { sort: null, labelKey: 'story.market.column.seller' },
        { sort: 'price-asc', labelKey: 'story.market.column.price' },
        { sort: null, labelKey: 'story.market.column.status' },
        { sort: 'recent', labelKey: 'story.market.column.listed' },
    ];
    protected readonly kindFilters = KIND_FILTERS;

    protected readonly tab = signal<PostTab>('market');
    protected readonly notice = signal('');
    protected readonly source = signal<MarketSource>('server');
    protected readonly signedIn = signal(this.market.signedIn);

    protected readonly listings = signal<MarketListing[]>([]);
    /**
     * Keyset paging (shared `pageOf`): the cursors of the pages visited so
     * far, `undefined` for the first. Forward pushes the page's `nextCursor`,
     * back pops — which is why a total page COUNT is not shown: a keyset page
     * deliberately cannot know how many pages follow, and inventing one from
     * a stale total is how offset paging repeats and skips rows on a market
     * where listings sell mid-browse.
     */
    protected readonly cursors = signal<(string | undefined)[]>([undefined]);
    protected readonly nextCursor = signal<string | null>(null);
    protected readonly hasMore = signal(false);
    protected readonly sort = signal<MarketSort>('recent');
    protected readonly kind = signal<'' | 'item' | 'pokemon' | 'poke'>('');
    protected readonly search = signal('');

    protected readonly myListings = signal<MarketListing[]>([]);
    protected readonly vaultRows = signal<VaultRow[]>([]);
    protected readonly offers = signal<ImportOffer[]>([]);
    protected readonly parcels = signal<Parcel[]>([]);

    protected readonly listRowId = signal<string | null>(null);
    protected readonly parcelRowId = signal<string | null>(null);
    protected readonly price = signal(0);
    protected readonly friendCode = signal('');
    protected readonly stallSlots = signal(1);

    protected readonly pageIndex = computed(() => this.cursors().length - 1);
    /** Vault rows that may leave the Post — locked rows are already committed. */
    protected readonly listableRows = computed(() =>
        this.vaultRows().filter(row => !row.locked),
    );
    protected readonly listRow = computed(
        () => this.vaultRows().find(row => row.id === this.listRowId()) ?? null,
    );

    constructor() {
        void this.loadRank();
        void this.reload();
        // Dialog-scoped polling (doc 24 §6): the Post is a live market, but it
        // only breathes while a player is standing at the counter — nothing
        // polls once this dialog closes.
        const timer = setInterval(() => void this.reload(true), MARKET.pollIntervalMs);
        inject(DestroyRef).onDestroy(() => clearInterval(timer));
    }

    protected t(key: string, params?: Record<string, string | number>): string {
        return String(this.trans.instant(key, params));
    }

    // ─── loading ───

    private async loadRank(): Promise<void> {
        const profile = await this.save.getProfile();
        this.stallSlots.set(rankForRp(profile.rankPoints).stallSlots);
    }

    protected selectTab(tab: PostTab): void {
        this.tab.set(tab);
        this.notice.set('');
        void this.reload();
    }

    /** @param quiet a poll tick — must never stomp a notice the player is reading. */
    private async reload(quiet = false): Promise<void> {
        this.signedIn.set(this.market.signedIn);
        switch (this.tab()) {
            case 'market': {
                const { data, source } = await this.market.browse({
                    cursor: this.cursors()[this.cursors().length - 1],
                    sort: this.sort(),
                    search: this.search() || undefined,
                    kind: this.kind() || undefined,
                });
                this.listings.set(data.items);
                this.nextCursor.set(data.nextCursor);
                this.hasMore.set(data.hasMore);
                this.source.set(source);
                break;
            }
            case 'stall': {
                const [mine, vault] = await Promise.all([
                    this.market.myListings(),
                    this.market.vault(),
                ]);
                this.myListings.set(mine.data.items);
                this.vaultRows.set(vault.data.items);
                this.source.set(mine.source === 'server' ? vault.source : mine.source);
                break;
            }
            case 'vault': {
                const { data, source } = await this.market.vault();
                this.vaultRows.set(data.items);
                this.source.set(source);
                break;
            }
            case 'imports': {
                const [stall, vault] = await Promise.all([
                    this.market.imports(),
                    this.market.vault(),
                ]);
                this.offers.set(stall.data.offers);
                this.vaultRows.set(vault.data.items);
                this.source.set(stall.source === 'server' ? vault.source : stall.source);
                break;
            }
            case 'parcels': {
                const [list, vault] = await Promise.all([
                    this.market.parcels(),
                    this.market.vault(),
                ]);
                this.parcels.set(list.data);
                this.vaultRows.set(vault.data.items);
                this.source.set(list.source === 'server' ? vault.source : list.source);
                break;
            }
        }
        if (!quiet) this.notice.set('');
    }

    // ─── labels ───

    protected itemName(itemId: string): string {
        return getItemDef(itemId)?.name ?? marketItem(itemId)?.name ?? itemId;
    }

    protected goodLabel(good: VaultGood): string {
        switch (good.kind) {
            case 'item':
                return this.t('story.market.good.item', {
                    name: this.itemName(good.itemId),
                    qty: good.qty,
                });
            case 'pokemon':
                return this.t('story.market.good.pokemon', {
                    name: this.storyState.speciesName(good.pokemon.species),
                    // A register row that has never been played has no mirror
                    // and therefore no level — say so rather than invent one.
                    level: good.pokemon.mirror?.level ?? '—',
                });
            case 'poke':
                return this.t('story.market.good.poke', { amount: good.amount });
        }
    }

    protected statusLabel(status: string): string {
        return this.t(STATUS_KEYS[status] ?? 'story.market.status.open');
    }

    protected parcelStatusLabel(status: string): string {
        return this.t(PARCEL_STATUS_KEYS[status] ?? 'story.market.parcels.status.pending');
    }

    /** Kecleon Imports' asking price for the same good, when there is one. */
    protected referencePrice(good: VaultGood): number | null {
        return good.kind === 'item' ? (marketItem(good.itemId)?.importPrice ?? null) : null;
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
        this.resetPaging();
        void this.reload();
    }

    /** Back to the first page — any filter/sort change invalidates a cursor. */
    private resetPaging(): void {
        this.cursors.set([undefined]);
        this.nextCursor.set(null);
        this.hasMore.set(false);
    }

    protected turnPage(delta: number): void {
        if (delta > 0) {
            const next = this.nextCursor();
            if (!next) return;
            this.cursors.update(stack => [...stack, next]);
        } else {
            if (this.cursors().length <= 1) return;
            this.cursors.update(stack => stack.slice(0, -1));
        }
        void this.reload();
    }

    protected setKind(event: Event): void {
        this.kind.set((event.target as HTMLSelectElement).value as '' | 'item' | 'pokemon' | 'poke');
        this.resetPaging();
        void this.reload();
    }

    protected setSearch(event: Event): void {
        this.search.set((event.target as HTMLInputElement).value);
    }

    protected setPrice(event: Event): void {
        this.price.set(Math.floor(Number((event.target as HTMLInputElement).value) || 0));
    }

    protected setFriendCode(event: Event): void {
        this.friendCode.set((event.target as HTMLInputElement).value);
    }

    /** The sensible-price window the hint quotes, from the reference price. */
    protected readonly priceBounds = computed(() => {
        const row = this.listRow();
        const reference = row ? this.referencePrice(row.good) : null;
        if (!reference) return { min: MARKET.minPrice, max: MARKET.maxPrice };
        return {
            min: Math.max(MARKET.minPrice, Math.floor(reference * MARKET.minPriceMultiplier)),
            max: Math.min(MARKET.maxPrice, Math.ceil(reference * MARKET.maxPriceMultiplier)),
        };
    });

    /** Listing date, localised — the sortable "Listed" column's cell. */
    protected listedOn(listing: MarketListing): string {
        const date = new Date(listing.listedAt);
        return Number.isNaN(date.getTime()) ? '—' : date.toLocaleDateString();
    }

    protected selectListRow(row: VaultRow): void {
        this.listRowId.set(row.id);
        this.price.set(this.referencePrice(row.good) ?? MARKET.minPrice);
    }

    // ─── actions ───

    protected async buy(listing: MarketListing): Promise<void> {
        const fee = listing.fee || Math.ceil(listing.price * MARKET.feeRate);
        const reference = listing.referencePrice ?? this.referencePrice(listing.good);
        const confirmed = await this.dialogService.confirm({
            title: this.t('story.market.buy.confirm.title'),
            body:
                this.t('story.market.buy.confirm.body', {
                    good: this.goodLabel(listing.good),
                    price: listing.price,
                    fee,
                    total: listing.price + fee,
                }) +
                (reference
                    ? ` ${this.t('story.market.reference', { price: reference })}`
                    : ''),
            confirmLabel: this.t('story.market.action.buy'),
            cancelLabel: this.t('story.market.action.dismiss'),
        });
        if (!confirmed) return;
        const withdrawal = await this.market.buy(listing.id);
        if (!withdrawal) {
            this.notice.set(this.t('story.market.buy.fail'));
            await this.reload(true);
            return;
        }
        // A bought good lands in MY Vault; withdrawing it is a separate,
        // deliberate act on the Vault tab (doc 24 §5 one-way door).
        this.notice.set(this.t('story.market.buy.ok', { good: this.goodLabel(listing.good) }));
        await this.reload(true);
    }

    protected async list(row: VaultRow): Promise<void> {
        const bounds = this.priceBounds();
        // Clamp rather than reject: the hint already quotes the window, and a
        // silent server rejection is a worse answer than a nudged price.
        const price = Math.max(bounds.min, Math.min(bounds.max, this.price()));
        const confirmed = await this.dialogService.confirm({
            title: this.t('story.market.list.confirm.title'),
            body: this.t('story.market.list.confirm.body', {
                good: this.goodLabel(row.good),
                price,
            }),
            confirmLabel: this.t('story.market.action.list'),
            cancelLabel: this.t('story.market.action.dismiss'),
        });
        if (!confirmed) return;
        const ok = await this.market.list(row.id, price);
        this.notice.set(
            ok
                ? this.t('story.market.list.ok', { good: this.goodLabel(row.good), price })
                : this.t('story.market.list.fail'),
        );
        this.listRowId.set(null);
        await this.reload(true);
    }

    protected async cancelListing(listing: MarketListing): Promise<void> {
        const confirmed = await this.dialogService.confirm({
            title: this.t('story.market.cancel.confirm.title'),
            body: this.t('story.market.cancel.confirm.body', {
                good: this.goodLabel(listing.good),
            }),
            confirmLabel: this.t('story.market.action.cancel'),
            cancelLabel: this.t('story.market.action.dismiss'),
        });
        if (!confirmed) return;
        const ok = await this.market.cancelListing(listing.id);
        this.notice.set(
            ok ? this.t('story.market.cancel.ok') : this.t('story.market.cancel.fail'),
        );
        await this.reload(true);
    }

    /**
     * The one-way door (doc 24 §5): the server hands over an ack id, and the
     * save applies it at most once. A refused apply is narrated, never thrown.
     */
    protected async withdraw(row: VaultRow): Promise<void> {
        const confirmed = await this.dialogService.confirm({
            title: this.t('story.market.withdraw.confirm.title'),
            body: this.t('story.market.withdraw.confirm.body', {
                good: this.goodLabel(row.good),
            }),
            confirmLabel: this.t('story.market.action.withdraw'),
            cancelLabel: this.t('story.market.action.dismiss'),
        });
        if (!confirmed) return;
        const withdrawal = await this.market.withdraw(row.id);
        if (!withdrawal) {
            this.notice.set(this.t('story.market.withdraw.fail'));
            await this.reload(true);
            return;
        }
        const outcome = await this.save.applyVaultWithdrawal(withdrawal);
        if (!outcome.applied) {
            this.notice.set(
                outcome.reason === 'duplicate'
                    ? this.t('story.market.withdraw.duplicate')
                    : outcome.reason === 'poke-gated'
                      ? this.t('story.market.withdraw.gated')
                      : this.t('story.market.withdraw.unsupported'),
            );
            await this.reload(true);
            return;
        }
        // Checkpoint, never a push: markDirty coalesces into the ordinary
        // save cadence (doc 09 §2). The market never pushes the save itself.
        this.sync.markDirty();
        this.notice.set(
            outcome.kind === 'item'
                ? outcome.toStorage > 0
                    ? this.t('story.market.withdraw.ok.item-storage', {
                          good: this.goodLabel(row.good),
                      })
                    : this.t('story.market.withdraw.ok.item', {
                          good: this.goodLabel(row.good),
                      })
                : outcome.kind === 'pokemon'
                  ? this.t('story.market.withdraw.ok.pokemon', {
                        good: this.goodLabel(row.good),
                    })
                  : this.t('story.market.withdraw.ok.poke', { amount: outcome.amount }),
        );
        await this.reload(true);
    }

    protected async buyImport(offer: ImportOffer): Promise<void> {
        const confirmed = await this.dialogService.confirm({
            title: this.t('story.market.imports.buy.confirm.title'),
            body: this.t('story.market.imports.buy.confirm.body', {
                good: this.itemName(offer.itemId),
                price: offer.price,
            }),
            confirmLabel: this.t('story.market.action.import'),
            cancelLabel: this.t('story.market.action.dismiss'),
        });
        if (!confirmed) return;
        const ok = await this.market.buyImport(offer.itemId);
        this.notice.set(
            ok
                ? this.t('story.market.imports.buy.ok', { good: this.itemName(offer.itemId) })
                : this.t('story.market.imports.fail'),
        );
        await this.reload(true);
    }

    protected async sellImport(row: VaultRow): Promise<void> {
        const confirmed = await this.dialogService.confirm({
            title: this.t('story.market.imports.sell.confirm.title'),
            body: this.t('story.market.imports.sell.confirm.body', {
                good: this.goodLabel(row.good),
            }),
            confirmLabel: this.t('story.market.action.sell'),
            cancelLabel: this.t('story.market.action.dismiss'),
        });
        if (!confirmed) return;
        const ok = await this.market.sellImport(row.id);
        this.notice.set(
            ok
                ? this.t('story.market.imports.sell.ok', { good: this.goodLabel(row.good) })
                : this.t('story.market.imports.fail'),
        );
        await this.reload(true);
    }

    protected async compose(): Promise<void> {
        const rowId = this.parcelRowId();
        const row = this.vaultRows().find(r => r.id === rowId);
        if (!row) return;
        const confirmed = await this.dialogService.confirm({
            title: this.t('story.market.parcels.confirm.title'),
            body: this.t('story.market.parcels.confirm.body', {
                good: this.goodLabel(row.good),
                code: this.friendCode().trim(),
            }),
            confirmLabel: this.t('story.market.parcels.send'),
            cancelLabel: this.t('story.market.action.dismiss'),
        });
        if (!confirmed) return;
        const ok = await this.market.compose(row.id, this.friendCode());
        this.notice.set(
            ok ? this.t('story.market.parcels.ok') : this.t('story.market.parcels.fail'),
        );
        this.parcelRowId.set(null);
        await this.reload(true);
    }

    protected async acceptParcel(parcel: Parcel): Promise<void> {
        const ok = await this.market.acceptParcel(parcel.id);
        this.notice.set(
            ok ? this.t('story.market.parcels.accepted') : this.t('story.market.parcels.fail'),
        );
        await this.reload(true);
    }

    protected async declineParcel(parcel: Parcel): Promise<void> {
        const ok = await this.market.declineParcel(parcel.id);
        this.notice.set(
            ok ? this.t('story.market.parcels.declined') : this.t('story.market.parcels.fail'),
        );
        await this.reload(true);
    }

    /** Re-run the current counter (Enter in the search box). */
    protected reloadNow(): void {
        void this.reload();
    }
}
