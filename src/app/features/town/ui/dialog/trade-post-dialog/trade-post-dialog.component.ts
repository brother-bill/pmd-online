import {
    ChangeDetectionStrategy,
    Component,
    DestroyRef,
    computed,
    inject,
    isDevMode,
    signal,
} from '@angular/core';
import { TranslationService } from '@singularity/ngx-utils';
import {
    MARKET_CONFIG,
    POKEMON_PRICE_BOUNDS,
    importAskFor,
    listingFeeFor,
    priceBoundsFor,
    stallSlotsForTier,
    tradeRuleFor,
} from '@singularity/pmd-contracts';
import type {
    ImportStockRow,
    Listing,
    Parcel,
    ParcelSide,
    VaultItem,
    VaultPokemon,
    Withdrawal,
} from '@singularity/pmd-contracts';
import { MARKET } from '../../../../../shared/config/balance.config';
import { getItemDef, ITEM_REGISTRY } from '../../../../../shared/config/item-registry';
import { rankForRp } from '../../../../../shared/lib/dungeon/progression';
import { MarketService, refusalLine } from '../../../services/market.service';
import type {
    MarketKind,
    MarketRefusal,
    MarketSort,
    MarketSource,
} from '../../../services/market.service';
import { VaultWithdrawalService } from '../../../services/vault-withdrawal.service';
import type { WithdrawalDelivery } from '../../../services/vault-withdrawal.service';
import { SaveService } from '../../../../../core/services/save/save.service';
import { DialogService } from '../../../../../core/services/dialog/dialog.service';
import { StoryStateService } from '../../../../../core/services/story/story-state.service';
import { PmdDialogFrameComponent } from '../../../../../shared/components/dialog/pmd-dialog-frame/pmd-dialog-frame.component';
import { PmdTabStripComponent } from '../../../../../shared/components/dialog/pmd-tab-strip/pmd-tab-strip.component';
import { PmdCursorListDirective } from '../../../../../shared/components/cursor-list/pmd-cursor-list.directive';
import { PmdCursorRailComponent } from '../../../../../shared/components/cursor-list/pmd-cursor-rail.component';
import { PmdPageCueComponent, injectPageCue } from '../../../../../shared/components/cursor-list/pmd-page-cue.component';
import { PmdPagerDirective } from '../../../../../shared/components/cursor-list/pmd-pager.directive';
import { PmdCursorRowDirective } from '../../../../../shared/components/cursor-list/pmd-cursor-row.directive';
import { AutoScrollOverflowDirective } from '../../../../../shared/directives/auto-scroll-overflow.directive';
import { LibGameButtonDirective } from '@singularity/ngx-ui';

type PostTab = 'market' | 'stall' | 'vault' | 'imports' | 'parcels';

/**
 * One picker row, whether it came from `vault.items` or `vault.pokemon`. The
 * pickers on three tabs offer the same rows, so the two arrays are flattened
 * into one shape once rather than branched at every call site.
 */
type VaultPick =
    | { key: string; kind: 'item'; itemId: string; qty: number }
    | { key: string; kind: 'pokemon'; pokemonId: string; species: string; level: number | null };

/**
 * A withdrawable vault row: the wallet, or one of `vaultPicks`.
 *
 * The wallet used to be a one-row `<ul>` above the picks. Windowed, that
 * would have cost a second 44px rail for a single line of Poké — so it is
 * the list's FIRST row instead, with `pick: null` marking it.
 */
interface VaultRow {
    key: string;
    label: string;
    pick: VaultPick | null;
}

/** An inbox/outbox row, with the side it came from carried alongside. */
interface ParcelView {
    parcel: Parcel;
    direction: 'incoming' | 'outgoing';
    /** The other team's player id — parcels are addressed by id, never free text. */
    counterparty: number;
}

/** Filters, as literals so validate:story-keys can see every label key. */
const KIND_FILTERS: readonly { value: '' | MarketKind; key: string }[] = [
    { value: '', key: 'story.market.filter.all' },
    { value: 'item', key: 'story.market.filter.item' },
    { value: 'pokemon', key: 'story.market.filter.pokemon' },
];

/** `LISTING_STATUSES`, each with the line the Post says out loud. */
const STATUS_KEYS: Record<string, string> = {
    active: 'story.market.status.active',
    sold: 'story.market.status.sold',
    cancelled: 'story.market.status.cancelled',
    expired: 'story.market.status.expired',
};

/** `PARCEL_STATUSES`, likewise. */
const PARCEL_STATUS_KEYS: Record<string, string> = {
    pending: 'story.market.parcels.status.pending',
    accepted: 'story.market.parcels.status.accepted',
    declined: 'story.market.parcels.status.declined',
    cancelled: 'story.market.parcels.status.cancelled',
    expired: 'story.market.parcels.status.expired',
};

/**
 * The typed filter is an EXACT id on the wire (`MarketQuerySchema` has no
 * free-text field — doc 24 §5 item 18), so a player's "Reviver Seed" is
 * resolved to `reviver_seed` here. An unresolvable name is sent as typed:
 * an empty result is the honest answer, and quietly dropping the filter
 * would show everything and look like the filter had been ignored.
 */
function resolveItemId(text: string): string {
    const needle = text.trim().toLowerCase();
    if (ITEM_REGISTRY[needle]) return needle;
    const match = Object.values(ITEM_REGISTRY).find(item => item.name.toLowerCase() === needle);
    return match?.id ?? needle;
}

/**
 * Pelipper's Trade Post (design doc 24 §5–§8).
 *
 * Five counters behind one tab strip: browse the Market, list goods and run
 * your stall under Sell, empty the Vault, deal with Kecleon Imports, and
 * send/receive Parcels. Every good
 * on every tab is a SERVER-side Vault good — the List and Compose pickers
 * read `market.vault()` and nothing else, so a bag stack or a roster member
 * is not merely disallowed here, it is unreachable. The only traffic in the
 * other direction is Withdraw, which hands the claimed withdrawal to
 * `VaultWithdrawalService.deliver` — into the save at most once per id, then
 * acked — and every visit starts by recovering any withdrawal an earlier one
 * claimed but never acked.
 *
 * Offline the Post still opens: the Market shows the last page the server
 * really served, marked as such, with Pelipper's "the courier is delayed"
 * line. Nothing is ever simulated.
 */
@Component({
    selector: 'app-trade-post-dialog',
    standalone: true,
    changeDetection: ChangeDetectionStrategy.OnPush,
    imports: [LibGameButtonDirective, 
        PmdDialogFrameComponent,
        PmdTabStripComponent,
        PmdCursorListDirective,
        PmdCursorRowDirective,
        PmdCursorRailComponent,
        PmdPageCueComponent,
        PmdPagerDirective,
        AutoScrollOverflowDirective,
    ],
    template: `
        <!-- Three of the five counters window their rows and nothing
             scrolls; the Market's sortable table and the Parcels desk keep
             the body scroll (doc 29 §7b — the same two-mode shape the dojo
             uses across its tab strip). -->
        <app-pmd-dialog-frame
            [label]="t('story.market.title')"
            [scroll]="windowedTab() ? 'none' : 'body'">
            <h2 class="title" pmdDialogHeader>{{ t('story.market.title') }}</h2>
            <app-pmd-tab-strip
                #strip="pmdTabStrip"
                class="tabs"
                pmdDialogHeader
                [tabs]="tabs"
                [selected]="tab()"
                (selectedChange)="selectTab($event)"
                [ariaLabel]="t('story.market.title')" />

            <div
                class="tab-panel"
                role="tabpanel"
                [id]="strip.panelId(tab())"
                [attr.aria-labelledby]="strip.tabId(tab())">
                @if (!signedIn()) {
                <p class="empty">{{ t('story.market.guest.signin') }}</p>
                <p class="empty hint">{{ t('story.market.guest.hint') }}</p>
                }
                @if (frozen()) {
                <p class="note" role="note">{{ t('story.market.vault.frozen') }}</p>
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
                } @else if (tab() === 'stall') {
                <p class="note" role="note">
                    {{ t('story.market.list.slots', { open: openListings().length, slots: stallCap() }) }}
                </p>
                <div class="pane">
                    <ul
                        class="rows"
                        [appPmdCursorList]="myListings()"
                        pageSize="auto"
                        #stallList="appPmdCursorList"
                        [ariaLabel]="t('story.market.list.listings')">
                        @for (slot of stallList.window(); track slot.item.id) {
                        @let listing = slot.item;
                        <li class="row" [appPmdCursorRow]="slot">
                            <span class="good" appAutoScrollLine>{{ listingLabel(listing) }}</span>
                            <span class="detail" appAutoScrollLine>
                                {{ listing.total }}P · {{ statusLabel(listing.status) }}
                            </span>
                            <!-- aria-disabled, never [disabled]: a sold or
                                 cancelled listing stays focusable so the
                                 cursor's "index n is row n" holds, and
                                 cancelListing() guards the press (§3.2). -->
                            <button
                                type="button"
                                libGameBtn variant="secondary" class="action"
                                [class.inert]="listing.status !== 'active'"
                                [attr.aria-disabled]="listing.status === 'active' ? null : 'true'"
                                [attr.aria-label]="
                                    t('story.market.cancel.action', { good: listingLabel(listing) })
                                "
                                [attr.aria-current]="slot.active ? 'true' : null"
                                [attr.tabindex]="slot.active ? 0 : -1"
                                (pointerenter)="hoverRow($event, stallList, slot.index)"
                                (focus)="stallList.pointTo(slot.index)"
                                (click)="cancelListing(listing)">
                                {{ t('story.market.action.cancel') }}
                            </button>
                        </li>
                        } @empty {
                        <li class="row empty-row">{{ t('story.market.empty.stall') }}</li>
                        }
                    </ul>
                    <app-pmd-cursor-rail [list]="stallList" />
                </div>
                <h3 class="section">{{ t('story.market.list.heading') }}</h3>
                <div class="pane">
                    <ul
                        class="rows"
                        [appPmdCursorList]="vaultPicks()"
                        pageSize="auto"
                        #stallPicks="appPmdCursorList"
                        [ariaLabel]="t('story.market.list.heading')">
                        @for (slot of stallPicks.window(); track slot.item.key) {
                        @let row = slot.item;
                        <li
                            class="row"
                            [appPmdCursorRow]="slot"
                            [class.selected]="listRowKey() === row.key">
                            <span class="good" appAutoScrollLine>{{ pickLabel(row) }}</span>
                            <button
                                type="button"
                                libGameBtn variant="secondary" class="action"
                                [class.inert]="frozen()"
                                [attr.aria-disabled]="frozen() ? 'true' : null"
                                [attr.aria-pressed]="listRowKey() === row.key"
                                [attr.aria-current]="slot.active ? 'true' : null"
                                [attr.tabindex]="slot.active ? 0 : -1"
                                (pointerenter)="hoverRow($event, stallPicks, slot.index)"
                                (focus)="stallPicks.pointTo(slot.index)"
                                (click)="selectListRow(row)">
                                {{ t('story.market.list.pick') }}
                            </button>
                        </li>
                        } @empty {
                        <!-- Says WHY, not just "empty": the Sell tab is where a
                             player looks to list what they carry, and the answer
                             is that only vault goods trade (doc 24 §4). -->
                        <li class="row empty-row">{{ t('story.market.empty.listable') }}</li>
                        }
                    </ul>
                    <app-pmd-cursor-rail [list]="stallPicks" />
                </div>
                @if (listRow(); as row) {
                <div class="price-form">
                    @if (row.kind === 'item' && row.qty > 1) {
                    <label class="control" for="post-qty">
                        <span>{{ t('story.market.list.qty.label') }}</span>
                    </label>
                    <input
                        id="post-qty"
                        type="number"
                        inputmode="numeric"
                        min="1"
                        [max]="maxListQty()"
                        [value]="qty()"
                        (input)="setQty($event)" />
                    }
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
                        @if (referencePrice(row); as reference) {
                        <span class="reference">{{
                            t('story.market.reference', { price: reference })
                        }}</span>
                        }
                    </p>
                    <button
                        type="button"
                        libGameBtn variant="secondary" class="action"
                        [disabled]="frozen()"
                        (click)="list(row)">
                        {{ t('story.market.action.list') }}
                    </button>
                </div>
                }
                } @else if (tab() === 'vault') {
                <!-- The wallet is the vault list's FIRST row rather than a
                     one-row list of its own: a second 44px rail for a single
                     line of Poké is the trade doc 29 §2 makes once. -->
                <div class="pane">
                    <ul
                        class="rows"
                        [appPmdCursorList]="vaultRows()"
                        pageSize="auto"
                        #vaultList="appPmdCursorList"
                        [ariaLabel]="t('story.market.tabs.vault')">
                        @for (slot of vaultList.window(); track slot.item.key) {
                        @let row = slot.item;
                        <li class="row" [appPmdCursorRow]="slot">
                            <span class="good" appAutoScrollLine>{{ row.label }}</span>
                            <span class="detail" appAutoScrollLine>{{ t('story.market.vault.ready') }}</span>
                            <button
                                type="button"
                                libGameBtn variant="secondary" class="action"
                                [class.inert]="!signedIn()"
                                [attr.aria-disabled]="signedIn() ? null : 'true'"
                                [attr.aria-label]="
                                    t('story.market.withdraw.action', { good: row.label })
                                "
                                [attr.aria-current]="slot.active ? 'true' : null"
                                [attr.tabindex]="slot.active ? 0 : -1"
                                (pointerenter)="hoverRow($event, vaultList, slot.index)"
                                (focus)="vaultList.pointTo(slot.index)"
                                (click)="withdrawRow(row)">
                                {{ t('story.market.action.withdraw') }}
                            </button>
                        </li>
                        } @empty {
                        <li class="row empty-row">{{ t('story.market.empty.vault') }}</li>
                        }
                    </ul>
                    <app-pmd-cursor-rail [list]="vaultList" />
                </div>
                } @else if (tab() === 'imports') {
                <p class="note" role="note">{{ t('story.square.post.kecleon.1') }}</p>
                <div class="pane">
                    <ul
                        class="rows"
                        [appPmdCursorList]="offers()"
                        pageSize="auto"
                        #importList="appPmdCursorList"
                        [ariaLabel]="t('story.market.tabs.imports')">
                        @for (slot of importList.window(); track slot.item.itemId) {
                        @let offer = slot.item;
                        <li class="row" [appPmdCursorRow]="slot">
                            <span class="good" appAutoScrollLine>{{ itemName(offer.itemId) }}</span>
                            <span class="detail" appAutoScrollLine>
                                {{ t('story.market.imports.price', { price: offer.price }) }} ·
                                {{ t('story.market.imports.sellback', { price: offer.buyback }) }} ·
                                {{
                                    offer.qtyLeft > 0
                                        ? t('story.market.imports.stock', { qty: offer.qtyLeft })
                                        : t('story.market.imports.soldout')
                                }}
                            </span>
                            <button
                                type="button"
                                libGameBtn variant="secondary" class="action"
                                [class.inert]="!signedIn() || frozen() || offer.qtyLeft === 0"
                                [attr.aria-disabled]="
                                    !signedIn() || frozen() || offer.qtyLeft === 0 ? 'true' : null
                                "
                                [attr.aria-label]="
                                    t('story.market.imports.buy.action', {
                                        good: itemName(offer.itemId),
                                        price: offer.price
                                    })
                                "
                                [attr.aria-current]="slot.active ? 'true' : null"
                                [attr.tabindex]="slot.active ? 0 : -1"
                                (pointerenter)="hoverRow($event, importList, slot.index)"
                                (focus)="importList.pointTo(slot.index)"
                                (click)="buyImport(offer)">
                                {{ t('story.market.action.import') }}
                            </button>
                        </li>
                        } @empty {
                        <li class="row empty-row">{{ t('story.square.post.kecleon.2') }}</li>
                        }
                    </ul>
                    <app-pmd-cursor-rail [list]="importList" />
                </div>
                <h3 class="section">{{ t('story.market.imports.sell.heading') }}</h3>
                <div class="pane">
                    <ul
                        class="rows"
                        [appPmdCursorList]="sellablePicks()"
                        pageSize="auto"
                        #sellList="appPmdCursorList"
                        [ariaLabel]="t('story.market.imports.sell.heading')">
                        @for (slot of sellList.window(); track slot.item.key) {
                        @let row = slot.item;
                        <li class="row" [appPmdCursorRow]="slot">
                            <span class="good" appAutoScrollLine>{{ pickLabel(row) }}</span>
                            <button
                                type="button"
                                libGameBtn variant="secondary" class="action"
                                [class.inert]="frozen()"
                                [attr.aria-disabled]="frozen() ? 'true' : null"
                                [attr.aria-label]="
                                    t('story.market.imports.sell.action', { good: pickLabel(row) })
                                "
                                [attr.aria-current]="slot.active ? 'true' : null"
                                [attr.tabindex]="slot.active ? 0 : -1"
                                (pointerenter)="hoverRow($event, sellList, slot.index)"
                                (focus)="sellList.pointTo(slot.index)"
                                (click)="sellImport(row)">
                                {{ t('story.market.action.sell') }}
                            </button>
                        </li>
                        } @empty {
                        <li class="row empty-row">{{ t('story.market.empty.vault') }}</li>
                        }
                    </ul>
                    <app-pmd-cursor-rail [list]="sellList" />
                </div>
                } @else {
                <ul class="rows">
                    @for (view of parcels(); track view.parcel.id) {
                    <li class="row">
                        <span class="good" appAutoScrollLine>{{ parcelLabel(view) }}</span>
                        <span class="detail" appAutoScrollLine>
                            {{
                                view.direction === 'incoming'
                                    ? t('story.market.parcels.from', { player: view.counterparty })
                                    : t('story.market.parcels.to', { player: view.counterparty })
                            }}
                            · {{ parcelStatusLabel(view.parcel.status) }}
                        </span>
                        @if (view.parcel.status === 'pending') {
                        <span class="row-actions">
                            @if (view.direction === 'incoming') {
                            <button
                                type="button"
                                libGameBtn variant="secondary" class="action"
                                [disabled]="frozen()"
                                (click)="acceptParcel(view.parcel)">
                                {{ t('story.market.parcels.accept') }}
                            </button>
                            <button
                                type="button"
                                libGameBtn variant="secondary" class="action"
                                (click)="declineParcel(view.parcel)">
                                {{ t('story.market.parcels.decline') }}
                            </button>
                            } @else {
                            <button
                                type="button"
                                libGameBtn variant="secondary" class="action"
                                (click)="cancelParcel(view.parcel)">
                                {{ t('story.market.parcels.cancel') }}
                            </button>
                            }
                        </span>
                        }
                    </li>
                    } @empty {
                    <li class="row">{{ t('story.market.empty.parcels') }}</li>
                    }
                </ul>
                <h3 class="section">{{ t('story.market.parcels.compose') }}</h3>
                <ul class="rows">
                    @for (row of vaultPicks(); track row.key) {
                    <li class="row" [class.selected]="parcelRowKey() === row.key">
                        <span class="good" appAutoScrollLine>{{ pickLabel(row) }}</span>
                        <button
                            type="button"
                            libGameBtn variant="secondary" class="action"
                            [disabled]="frozen()"
                            [attr.aria-pressed]="parcelRowKey() === row.key"
                            (click)="parcelRowKey.set(row.key)">
                            {{ t('story.market.list.pick') }}
                        </button>
                    </li>
                    } @empty {
                    <li class="row">{{ t('story.market.empty.vault') }}</li>
                    }
                </ul>
                @if (parcelRowKey()) {
                <div class="price-form">
                    <label class="control" for="post-player">
                        <span>{{ t('story.market.parcels.player.label') }}</span>
                    </label>
                    <input
                        id="post-player"
                        type="number"
                        inputmode="numeric"
                        min="1"
                        [value]="recipientId() || ''"
                        aria-describedby="post-player-hint"
                        (input)="setRecipientId($event)" />
                    <p id="post-player-hint" class="hint">
                        {{ t('story.market.parcels.player.hint') }}
                    </p>
                    <button
                        type="button"
                        libGameBtn variant="secondary" class="action"
                        [disabled]="recipientId() <= 0 || frozen()"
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
                <div role="status" aria-live="polite">
                    <p class="notice">{{ notice() }}</p>
                    @if (source() === 'local') {
                    <p class="delayed" role="note">{{
                        t(market.rateLimited() ? 'story.market.rateLimited' : 'story.square.post.delayed')
                    }}</p>
                    }
                </div>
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
                display: block;
                margin-bottom: 8px;
            }

            /* A DEFINITE height, so switching counters never resizes the
               frame AND the windowed tabs have a box to measure that does not
               come from the rows in it (doc 29 §3.6 — a content-sized panel
               is circular and settles on one row). The two tabs that keep
               the body scroll get their scrolling from the frame, not from
               here: one scroll owner per dialog, always.

               70dvh rather than the 52 this used to cap at. Measured on the
               built app at 1440x900 (scripts/probe-list-keys.cjs): 52dvh is
               ~208 authored px, and the Stall counter puts TWO railed lists
               and a heading in it — about 40px of list each, which one row
               fits and a three-line "nothing listed yet" does not. The probe
               reported that as a rendered row with nothing visible, which is
               exactly the clip doc 29 §3.6 exists to prevent. */
            .tab-panel {
                display: flex;
                flex-direction: column;
                height: calc(70dvh * var(--ui-dialog-zoom-inv, 0.3333));
                min-height: 0;
            }

            /* A windowed list's container. The share lives HERE, not on the
               list: the directive host-binds flex: 1 1 0 on the <ul> itself
               (an inline style, which beats this sheet) so that the measured
               box is "what the container had left" rather than "what the rows
               add up to". Two panes on a tab therefore split what the price
               form left them, and the floor keeps either from vanishing. */
            .pane {
                display: flex;
                flex-direction: column;
                flex: 1 1 0;
                /* One row (39) + the rail's 44px target box + its 4px margin,
                   rounded up: a pane that cannot hold one row and its rail is
                   a pane whose contents are unreachable. */
                min-height: calc(92px * var(--ui-font-scale, 1));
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
                font-size: max(var(--ui-text-floor, 0px), calc(11px * var(--ui-font-scale, 1)));
            }

            .control select,
            .control input,
            .price-form input {
                font: inherit;
                font-size: max(var(--ui-text-floor, 0px), calc(11px * var(--ui-font-scale, 1)));
                background: rgba(255, 255, 255, 0.1);
                color: inherit;
                border: 1px solid rgba(255, 255, 255, 0.35);
                border-radius: 3px;
                padding: 6px;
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

            /* Uniform by arithmetic, never by a clip (doc 29 §6.1):

                 button  11 x 1 + 12 padding + 2 border = 25
                 row     25 + 12 padding + 2 border     = 39
                 stride  39 + 4 margin                  = 43

               NOWRAP is the load-bearing half: these rows wrap by default,
               and a wrapped row is a taller row — one of those and the
               measured stride stops describing the list it measured. */
            .pane .row {
                flex-wrap: nowrap;
                box-sizing: border-box;
                min-height: calc(39px * var(--ui-font-scale, 1));
            }

            /* The empty placeholder is not a windowed row — it carries no
               cursor and nothing measures it — so it wraps its sentence and
               is as tall as it needs to be, rather than being squeezed into a
               row box built for one line. */
            .pane .row.empty-row {
                flex-wrap: wrap;
                min-height: 0;
                justify-content: flex-start;
                opacity: 0.75;
            }

            .pane .row.pmd-cursor-active {
                background: rgba(128, 216, 255, 0.18);
                border-color: rgba(128, 216, 255, 0.5);
            }

            /* One line each, and each states its box: a listing label can
               carry any species glyph, and 'normal' is re-resolved and
               re-rounded at every used size in a zoomed pane.
               NOT ellipsed — the single line stays (a wrapped line is a
               taller row, and one taller row desynchronises the measured
               window from the rows it measured) but the tail of a long
               listing pans into view instead of being promised and withheld.
               appAutoScrollLine on each span owns the overflow. */
            .pane .good,
            .pane .detail {
                min-width: 0;
                white-space: nowrap;
                line-height: 1;
            }

            .pane .good {
                flex: 1;
            }

            /* aria-disabled, never [disabled]: a row whose action is not
               available right now stays focusable, so the cursor's "index n
               is row n" holds and the handler guards the press (§3.2). The
               dimming is the third signal, not the only one (1.4.1). */
            .pane .action.inert {
                opacity: 0.5;
                cursor: not-allowed;
            }

            .pane .action {
                font-size: max(var(--ui-text-floor, 0px), calc(11px * var(--ui-font-scale, 1)));
                line-height: 1;
                padding: 6px 10px;
                white-space: nowrap;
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
                font-size: max(var(--ui-text-floor, 0px), calc(10px * var(--ui-font-scale, 1)));
                color: var(--pmd-info);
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
                font-size: max(var(--ui-text-floor, 0px), calc(11px * var(--ui-font-scale, 1)));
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
                font-size: max(var(--ui-text-floor, 0px), calc(10px * var(--ui-font-scale, 1)));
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
                font-size: max(var(--ui-text-floor, 0px), calc(11px * var(--ui-font-scale, 1)));
                color: var(--pmd-info);
            }

            .delayed {
                margin: 0;
                font-size: max(var(--ui-text-floor, 0px), calc(11px * var(--ui-font-scale, 1)));
                color: var(--pmd-gold-bright, #ffd54f);
            }

            .action {
                font-size: max(var(--ui-text-floor, 0px), calc(10px * var(--ui-font-scale, 1)));
                padding: 6px 10px;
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
    protected readonly market = inject(MarketService);
    private readonly save = inject(SaveService);
    private readonly withdrawals = inject(VaultWithdrawalService);
    private readonly dialogService = inject(DialogService);
    private readonly storyState = inject(StoryStateService);
    private readonly trans = inject(TranslationService);

    /** Labels resolved once: the strip prints strings, not keys. */
    protected readonly tabs = [
        { key: 'market' as const, label: this.t('story.market.tabs.market') },
        { key: 'stall' as const, label: this.t('story.market.tabs.stall') },
        { key: 'vault' as const, label: this.t('story.market.tabs.vault') },
        { key: 'imports' as const, label: this.t('story.market.tabs.imports') },
        { key: 'parcels' as const, label: this.t('story.market.tabs.parcels') },
    ];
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

    protected readonly tab = signal<PostTab>('market');
    /** LT/RT or PgUp/PgDn beside the Market's Prev/Next; null on touch. */
    protected readonly pageCue = injectPageCue();
    protected readonly notice = signal('');
    protected readonly source = signal<MarketSource>('server');
    /**
     * Live, not a snapshot. A `signal(this.market.signedIn)` read once at
     * construction froze whatever auth happened to say at open time, so a
     * Post opened before the session resolved — or before the player signed
     * in from the main menu — kept showing the guest note for the life of the
     * dialog. Reading through the getter inside a computed tracks the auth
     * signal behind it.
     */
    protected readonly signedIn = computed(() => this.market.signedIn);

    protected readonly listings = signal<Listing[]>([]);
    /** Cursors used to reach pages 2…N — its length IS the page index. */
    protected readonly trail = signal<string[]>([]);
    /** The cursor that opens the NEXT page, or null at the end of the list. */
    protected readonly nextCursor = signal<string | null>(null);
    protected readonly sort = signal<MarketSort>('newest');
    protected readonly kind = signal<'' | MarketKind>('');
    protected readonly search = signal('');

    protected readonly myListings = signal<Listing[]>([]);
    protected readonly vaultItems = signal<VaultItem[]>([]);
    protected readonly vaultPokemon = signal<VaultPokemon[]>([]);
    protected readonly wallet = signal(0);
    /** A sanctioned account browses, holds and withdraws; it does not trade. */
    protected readonly frozen = signal(false);
    protected readonly offers = signal<ImportStockRow[]>([]);
    protected readonly parcels = signal<ParcelView[]>([]);

    protected readonly listRowKey = signal<string | null>(null);
    protected readonly parcelRowKey = signal<string | null>(null);
    protected readonly price = signal(0);
    protected readonly qty = signal(1);
    protected readonly recipientId = signal(0);
    /** Listings this team may keep open — the Post's own rule (`stallSlotsForTier`). */
    protected readonly stallCap = signal(stallSlotsForTier(1));

    /** Only `active` rows occupy a stall slot; sold and expired ones are history. */
    protected readonly openListings = computed(() =>
        this.myListings().filter(listing => listing.status === 'active'),
    );

    /**
     * Every vault row the pickers may offer. A row that is already on a
     * listing or escrowed in a parcel is held under a different `holder` and
     * is not in this answer at all, so there is nothing to filter out.
     */
    /**
     * Which counters window their rows (doc 29 §7b). The Market is a sortable
     * data TABLE with its own keyset pager — it already answers the
     * complaint this document is about, since its page is a place you are
     * told you are on — and the Parcels desk has rows carrying two controls,
     * which §7a sends to the Aria grid rather than to a cursor list. Both
     * keep the frame's body scroll; the other three window and declare
     * `scroll="none"`.
     */
    protected readonly windowedTab = computed(
        () => this.tab() === 'stall' || this.tab() === 'vault' || this.tab() === 'imports',
    );

    /** The wallet, then every withdrawable pick — one list, one rail. */
    protected readonly vaultRows = computed<VaultRow[]>(() => {
        const rows: VaultRow[] = [];
        if (this.wallet() > 0) {
            rows.push({
                key: 'wallet',
                label: this.t('story.market.good.poke', { amount: this.wallet() }),
                pick: null,
            });
        }
        for (const pick of this.vaultPicks()) {
            rows.push({ key: pick.key, label: this.pickLabel(pick), pick });
        }
        return rows;
    });

    /** One vault row's Withdraw; the wallet takes the other route. */
    protected async withdrawRow(row: VaultRow): Promise<void> {
        if (!this.signedIn()) return;
        await (row.pick ? this.withdraw(row.pick) : this.withdrawPoke());
    }

    /**
     * Mouse hover moves the cursor; a TAP does not (doc 29 §3.4) — a phantom
     * cursor move before the tap's own activation is the double-fire that
     * gate exists to stop.
     */
    protected hoverRow(
        event: PointerEvent,
        list: { pointTo(index: number): void },
        index: number,
    ): void {
        if (event.pointerType !== 'mouse') return;
        list.pointTo(index);
    }

    protected readonly vaultPicks = computed<VaultPick[]>(() => [
        ...this.vaultItems().map(
            (item): VaultPick => ({
                key: `item:${item.id}`,
                kind: 'item',
                itemId: item.itemId,
                qty: item.qty,
            }),
        ),
        ...this.vaultPokemon().map(
            (mon): VaultPick => ({
                key: `mon:${mon.id}`,
                kind: 'pokemon',
                pokemonId: mon.id,
                species: mon.species,
                level: mon.mirror?.level ?? null,
            }),
        ),
    ]);

    /** Kecleon Imports deals in items only (`ImportTradeSchema`). */
    protected readonly sellablePicks = computed(() =>
        this.vaultPicks().filter(row => row.kind === 'item'),
    );

    protected readonly listRow = computed(
        () => this.vaultPicks().find(row => row.key === this.listRowKey()) ?? null,
    );

    /** One stack per listing (doc 24 §2.5), so the qty input stops at the cap. */
    protected readonly maxListQty = computed(() => {
        const row = this.listRow();
        if (!row || row.kind !== 'item') return 1;
        return Math.min(row.qty, MARKET_CONFIG.maxListingQty);
    });

    private reloadVersion = 0;
    private loading = false;

    constructor() {
        void this.loadRank();
        // Recovery starts with the visit, but is narrated only once the first
        // load is in: that load clears the notice when it lands, and would
        // otherwise wipe the line saying what arrived.
        const recovering = this.withdrawals.recover();
        void this.reload().then(async () => this.narrateRecovery(await recovering));
        // Dialog-scoped polling (doc 24 §6): the Post is a live market, but it
        // only breathes while a player is standing at the counter — nothing
        // polls once this dialog closes.
        const timer = setInterval(() => {
            if (!this.loading) void this.reload(true);
        }, MARKET.pollIntervalMs);
        inject(DestroyRef).onDestroy(() => {
            clearInterval(timer);
            this.reloadVersion++;
        });
    }

    protected t(key: string, params?: Record<string, string | number>): string {
        return String(this.trans.instant(key, params));
    }

    // ─── loading ───

    private async loadRank(): Promise<void> {
        const profile = await this.save.getProfile();
        this.stallCap.set(stallSlotsForTier(rankForRp(profile.rankPoints).tier));
    }

    protected selectTab(tab: PostTab): void {
        if (tab === this.tab()) return;
        this.tab.set(tab);
        this.notice.set('');
        void this.reload();
    }

    /** @param quiet a poll tick — must never stomp a notice the player is reading. */
    private async reload(quiet = false): Promise<void> {
        const version = ++this.reloadVersion;
        this.loading = true;
        try {
            switch (this.tab()) {
                case 'market': {
                    const trail = this.trail();
                    const { data, source } = await this.market.browse({
                        cursor: trail.length > 0 ? trail[trail.length - 1] : undefined,
                        sort: this.sort(),
                        kind: this.kind() || undefined,
                        ...this.textFilter(),
                    });
                    if (version !== this.reloadVersion) return;
                    this.listings.set(data.items);
                    this.nextCursor.set(data.hasMore ? data.nextCursor : null);
                    this.source.set(source);
                    break;
                }
                case 'stall': {
                    const [mine, vault] = await Promise.all([
                        this.market.myListings(),
                        this.market.vault(),
                    ]);
                    if (version !== this.reloadVersion) return;
                    this.myListings.set(mine.data.items);
                    this.applyVault(vault.data);
                    this.source.set(mine.source === 'server' ? vault.source : mine.source);
                    break;
                }
                case 'vault': {
                    const { data, source } = await this.market.vault();
                    if (version !== this.reloadVersion) return;
                    this.applyVault(data);
                    this.source.set(source);
                    break;
                }
                case 'imports': {
                    const [stall, vault] = await Promise.all([
                        this.market.imports(),
                        this.market.vault(),
                    ]);
                    if (version !== this.reloadVersion) return;
                    // A failed import read returns an empty local fallback, not
                    // authoritative stock. Keep the last offers (and cursor) while
                    // the delayed-courier notice is shown; only the server can
                    // tell us the stall is actually empty.
                    if (stall.source === 'server' || stall.data.rows.length > 0) {
                        this.offers.set(stall.data.rows);
                    }
                    this.applyVault(vault.data);
                    this.source.set(stall.source === 'server' ? vault.source : stall.source);
                    break;
                }
                case 'parcels': {
                    const [list, vault] = await Promise.all([
                        this.market.parcels(),
                        this.market.vault(),
                    ]);
                    if (version !== this.reloadVersion) return;
                    this.parcels.set([
                        ...list.data.inbox.map(
                            (parcel): ParcelView => ({
                                parcel,
                                direction: 'incoming',
                                counterparty: parcel.fromId,
                            }),
                        ),
                        ...list.data.outbox.map(
                            (parcel): ParcelView => ({
                                parcel,
                                direction: 'outgoing',
                                counterparty: parcel.toId,
                            }),
                        ),
                    ]);
                    this.applyVault(vault.data);
                    this.source.set(list.source === 'server' ? vault.source : list.source);
                    break;
                }
            }
            if (!quiet) this.notice.set('');
        } finally {
            if (version === this.reloadVersion) this.loading = false;
        }
    }

    private applyVault(vault: {
        items: VaultItem[];
        pokemon: VaultPokemon[];
        wallet: number;
        frozen: boolean;
    }): void {
        this.vaultItems.set(vault.items);
        this.vaultPokemon.set(vault.pokemon);
        this.wallet.set(vault.wallet);
        this.frozen.set(vault.frozen);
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

    protected itemName(itemId: string): string {
        return getItemDef(itemId)?.name ?? itemId;
    }

    protected listingLabel(listing: Listing): string {
        if (listing.kind === 'pokemon' && listing.pokemon) {
            return this.pokemonLabel(listing.pokemon.species, listing.pokemon.mirror?.level ?? null);
        }
        return this.t('story.market.good.item', {
            name: this.itemName(listing.itemId ?? ''),
            qty: listing.qty,
        });
    }

    private withdrawalLabel(payload: Withdrawal['payload']): string {
        switch (payload.kind) {
            case 'item':
                return this.t('story.market.good.item', {
                    name: this.itemName(payload.itemId),
                    qty: payload.qty,
                });
            case 'pokemon':
                return this.pokemonLabel(
                    payload.pokemon.species,
                    payload.pokemon.mirror?.level ?? null,
                );
            case 'poke':
                return this.t('story.market.good.poke', { amount: payload.poke });
        }
    }

    protected sellerLabel(listing: Listing): string {
        return listing.sellerTeamName ?? this.t('story.market.seller.anonymous');
    }

    protected pickLabel(row: VaultPick): string {
        return row.kind === 'item'
            ? this.t('story.market.good.item', { name: this.itemName(row.itemId), qty: row.qty })
            : this.pokemonLabel(row.species, row.level);
    }

    /**
     * A registered Pokémon's level lives in the mirror the client pushes at
     * sync (doc 28 §4), so a row the server minted and nobody has played yet
     * genuinely has no level to quote — it gets the species-only line rather
     * than an invented "Lv1".
     */
    private pokemonLabel(species: string, level: number | null): string {
        const name = this.storyState.speciesName(species);
        return level === null
            ? this.t('story.market.good.species', { name })
            : this.t('story.market.good.pokemon', { name, level });
    }

    protected parcelLabel(view: ParcelView): string {
        const side = view.direction === 'incoming' ? view.parcel.offer : view.parcel.ask;
        return this.sideLabel(side);
    }

    /**
     * Both sides of a parcel are vault ids and quantities — a Pokémon side
     * carries uuids and nothing else, so it is counted rather than named.
     */
    private sideLabel(side: ParcelSide): string {
        const parts = side.items.map(entry =>
            this.t('story.market.good.item', { name: this.itemName(entry.itemId), qty: entry.qty }),
        );
        if (side.pokemonIds.length > 0) {
            parts.push(
                this.t('story.market.parcels.side.pokemon', { count: side.pokemonIds.length }),
            );
        }
        if (side.poke > 0) parts.push(this.t('story.market.good.poke', { amount: side.poke }));
        return parts.length > 0 ? parts.join(' · ') : this.t('story.market.parcels.side.empty');
    }

    protected statusLabel(status: string): string {
        return this.t(STATUS_KEYS[status] ?? 'story.market.status.active');
    }

    protected parcelStatusLabel(status: string): string {
        return this.t(PARCEL_STATUS_KEYS[status] ?? 'story.market.parcels.status.pending');
    }

    /** Kecleon Imports' asking price for the same good, when there is one. */
    protected referencePrice(row: VaultPick): number | null {
        if (row.kind !== 'item') return null;
        const rule = tradeRuleFor(row.itemId);
        return rule ? importAskFor(rule) : null;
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
        void this.reload();
    }

    /**
     * Back a page. Keyset paging has no "cursor for the previous page", so the
     * trail of cursors already walked is what makes Previous possible at all.
     */
    protected previousPage(): void {
        if (this.trail().length === 0) return;
        this.trail.update(trail => trail.slice(0, -1));
        void this.reload();
    }

    /** Any change to the query invalidates every cursor drawn against the old one. */
    private rewind(): void {
        this.trail.set([]);
        this.nextCursor.set(null);
        void this.reload();
    }

    protected setKind(event: Event): void {
        this.kind.set((event.target as HTMLSelectElement).value as '' | MarketKind);
        this.rewind();
    }

    protected setSearch(event: Event): void {
        this.search.set((event.target as HTMLInputElement).value);
    }

    protected setPrice(event: Event): void {
        this.price.set(Math.floor(Number((event.target as HTMLInputElement).value) || 0));
    }

    protected setQty(event: Event): void {
        const typed = Math.floor(Number((event.target as HTMLInputElement).value) || 1);
        this.qty.set(Math.max(1, Math.min(this.maxListQty(), typed)));
    }

    protected setRecipientId(event: Event): void {
        this.recipientId.set(Math.floor(Number((event.target as HTMLInputElement).value) || 0));
    }

    /**
     * The price band the hint quotes. It is the CONTRACT'S band
     * (`priceBoundsFor`), not a local multiple: the server refuses anything
     * outside it, so a hint computed any other way would be advice that gets
     * the player rejected.
     */
    protected readonly priceBounds = computed(() => {
        const row = this.listRow();
        if (!row || row.kind !== 'item') return POKEMON_PRICE_BOUNDS;
        return priceBoundsFor(row.itemId) ?? POKEMON_PRICE_BOUNDS;
    });

    /** Listing date, localised — the sortable "Listed" column's cell. */
    protected listedOn(listing: Listing): string {
        const date = new Date(listing.createdAt);
        return Number.isNaN(date.getTime()) ? '—' : date.toLocaleDateString();
    }

    protected selectListRow(row: VaultPick): void {
        // Guarded here rather than with [disabled]: these rows keep their
        // focus so the cursor's "index n is row n" holds (doc 29 §3.2).
        if (this.frozen()) return;
        this.listRowKey.set(row.key);
        this.qty.set(row.kind === 'item' ? Math.min(row.qty, MARKET_CONFIG.maxListingQty) : 1);
        this.price.set(this.referencePrice(row) ?? this.priceBounds().min);
    }

    // ─── actions ───

    /**
     * A failed write's line: what the Post actually said when it refused (the
     * code, keyed under `story.market.refusal.*`), else this counter's own
     * "did not go through" — which is then the truth, because nothing came
     * back to quote.
     */
    private failLine(fallbackKey: string): string {
        const refusal = this.market.refusal();
        return refusal ? this.refusalText(refusal) : this.t(fallbackKey);
    }

    private refusalText(refusal: MarketRefusal): string {
        const line = refusalLine(refusal, isDevMode());
        return this.t(line.key, line.params);
    }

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
            this.notice.set(this.failLine('story.market.buy.fail'));
            await this.reload(true);
            return;
        }
        // A bought good lands in MY Vault; withdrawing it is a separate,
        // deliberate act on the Vault tab (doc 24 §5 one-way door).
        this.notice.set(this.t('story.market.buy.ok', { good: this.listingLabel(listing) }));
        await this.reload(true);
    }

    protected async list(row: VaultPick): Promise<void> {
        const bounds = this.priceBounds();
        // Clamp rather than reject: the hint already quotes the window, and a
        // silent server rejection is a worse answer than a nudged price.
        const priceEach = Math.max(bounds.min, Math.min(bounds.max, this.price()));
        const qty = row.kind === 'item' ? this.qty() : 1;
        const fee = listingFeeFor(priceEach, qty);
        const confirmed = await this.dialogService.confirm({
            title: this.t('story.market.list.confirm.title'),
            body: this.t('story.market.list.confirm.body', {
                good: this.pickLabel(row),
                price: priceEach,
                fee,
            }),
            confirmLabel: this.t('story.market.action.list'),
            cancelLabel: this.t('story.market.action.dismiss'),
            defaultTo: 'cancel',
        });
        if (!confirmed) return;
        const listed = await this.market.list(
            row.kind === 'item'
                ? { kind: 'item', itemId: row.itemId, qty, priceEach }
                : { kind: 'pokemon', pokemonId: row.pokemonId, qty: 1, priceEach },
        );
        this.notice.set(
            listed
                ? this.t('story.market.list.ok', { good: this.pickLabel(row), price: priceEach })
                : this.failLine('story.market.list.fail'),
        );
        this.listRowKey.set(null);
        await this.reload(true);
    }

    protected async cancelListing(listing: Listing): Promise<void> {
        // The row stays focusable when the listing is no longer active, so
        // the press is guarded instead (doc 29 §3.2).
        if (listing.status !== 'active') return;
        const confirmed = await this.dialogService.confirm({
            title: this.t('story.market.cancel.confirm.title'),
            body: this.t('story.market.cancel.confirm.body', {
                good: this.listingLabel(listing),
            }),
            confirmLabel: this.t('story.market.action.cancel'),
            cancelLabel: this.t('story.market.action.dismiss'),
        });
        if (!confirmed) return;
        const cancelled = await this.market.cancelListing(listing.id);
        this.notice.set(
            cancelled ? this.t('story.market.cancel.ok') : this.failLine('story.market.cancel.fail'),
        );
        await this.reload(true);
    }

    /**
     * The one-way door (doc 24 §5): the server hands over an ack id, and the
     * save applies it at most once. A refused apply is narrated, never thrown.
     */
    protected async withdraw(row: VaultPick): Promise<void> {
        const label = this.pickLabel(row);
        if (!(await this.confirmWithdrawal(label))) return;
        // One stack per withdrawal, the same cap the wire carries.
        const qty = row.kind === 'item' ? Math.min(row.qty, MARKET_CONFIG.maxListingQty) : 1;
        const withdrawal =
            row.kind === 'item'
                ? await this.market.withdrawItem(row.itemId, qty)
                : await this.market.withdrawPokemon(row.pokemonId);
        await this.applyWithdrawal(withdrawal, label);
    }

    protected async withdrawPoke(): Promise<void> {
        const amount = Math.min(this.wallet(), MARKET_CONFIG.maxPrice);
        if (amount <= 0) return;
        const label = this.t('story.market.good.poke', { amount });
        if (!(await this.confirmWithdrawal(label))) return;
        await this.applyWithdrawal(await this.market.withdrawPoke(amount), label);
    }

    private confirmWithdrawal(good: string): Promise<boolean> {
        return this.dialogService.confirm({
            title: this.t('story.market.withdraw.confirm.title'),
            body: this.t('story.market.withdraw.confirm.body', { good }),
            confirmLabel: this.t('story.market.action.withdraw'),
            cancelLabel: this.t('story.market.action.dismiss'),
            defaultTo: 'cancel',
        });
    }

    private async applyWithdrawal(withdrawal: Withdrawal | null, good: string): Promise<void> {
        if (!withdrawal) {
            this.notice.set(this.failLine('story.market.withdraw.fail'));
            await this.reload(true);
            return;
        }
        const delivery = await this.withdrawals.deliver(withdrawal);
        this.notice.set(this.withAckRefusal(this.deliveryLine(delivery, good), [delivery]));
        await this.reload(true);
    }

    private deliveryLine({ outcome }: WithdrawalDelivery, good: string): string {
        if (!outcome.applied) {
            return outcome.reason === 'duplicate'
                ? this.t('story.market.withdraw.duplicate')
                : outcome.reason === 'poke-gated'
                  ? this.t('story.market.withdraw.gated')
                  : this.t('story.market.withdraw.unsupported');
        }
        return outcome.kind === 'item'
            ? outcome.toStorage > 0
                ? this.t('story.market.withdraw.ok.item-storage', { good })
                : this.t('story.market.withdraw.ok.item', { good })
            : outcome.kind === 'pokemon'
              ? this.t('story.market.withdraw.ok.pokemon', { good })
              : this.t('story.market.withdraw.ok.poke', { amount: outcome.amount });
    }

    /**
     * The goods are in the save by the time an ack can be refused, so the
     * refusal is said AFTER the line that says so, never instead of it. Only a
     * refusal that names a code is quoted: an unknown one's line reads
     * "nothing changed hands", which is untrue here, and an unanswered ack is
     * simply finished by the next visit's recovery.
     */
    private withAckRefusal(line: string, deliveries: readonly WithdrawalDelivery[]): string {
        const refusal = deliveries
            .map(({ ack }) => (ack && !ack.acked ? ack.refusal : null))
            .find(said => said?.code);
        return refusal ? `${line} ${this.refusalText(refusal)}` : line;
    }

    /**
     * Entry-time recovery (doc 24 §3.5): a withdrawal an earlier visit claimed
     * but never acked is finished now. Only goods that actually landed THIS
     * time are news — a row the save already held is re-acked silently.
     */
    private narrateRecovery(deliveries: readonly WithdrawalDelivery[]): void {
        const landed = deliveries.filter(({ outcome }) => outcome.applied);
        if (landed.length === 0) return;
        const goods = landed.map(({ withdrawal }) => this.withdrawalLabel(withdrawal.payload));
        const line = this.withAckRefusal(
            this.t('story.market.withdraw.recovered', { goods: goods.join(' · ') }),
            landed,
        );
        this.notice.update(current => (current ? `${current} ${line}` : line));
    }

    protected async buyImport(offer: ImportStockRow): Promise<void> {
        if (!this.signedIn() || this.frozen() || offer.qtyLeft === 0) return;
        const confirmed = await this.dialogService.confirm({
            title: this.t('story.market.imports.buy.confirm.title'),
            body: this.t('story.market.imports.buy.confirm.body', {
                good: this.itemName(offer.itemId),
                price: offer.price,
            }),
            confirmLabel: this.t('story.market.action.import'),
            cancelLabel: this.t('story.market.action.dismiss'),
            defaultTo: 'cancel',
        });
        if (!confirmed) return;
        const vault = await this.market.buyImport(offer.itemId, 1);
        if (vault) this.applyVault(vault);
        this.notice.set(
            vault
                ? this.t('story.market.imports.buy.ok', { good: this.itemName(offer.itemId) })
                : this.failLine('story.market.imports.fail'),
        );
        await this.reload(true);
    }

    protected async sellImport(row: VaultPick): Promise<void> {
        if (row.kind !== 'item' || this.frozen()) return;
        const confirmed = await this.dialogService.confirm({
            title: this.t('story.market.imports.sell.confirm.title'),
            body: this.t('story.market.imports.sell.confirm.body', { good: this.pickLabel(row) }),
            confirmLabel: this.t('story.market.action.sell'),
            cancelLabel: this.t('story.market.action.dismiss'),
            defaultTo: 'cancel',
        });
        if (!confirmed) return;
        const vault = await this.market.sellImport(
            row.itemId,
            Math.min(row.qty, MARKET_CONFIG.maxListingQty),
        );
        if (vault) this.applyVault(vault);
        this.notice.set(
            vault
                ? this.t('story.market.imports.sell.ok', { good: this.pickLabel(row) })
                : this.failLine('story.market.imports.fail'),
        );
        await this.reload(true);
    }

    protected async compose(): Promise<void> {
        const row = this.vaultPicks().find(pick => pick.key === this.parcelRowKey());
        const toUserId = this.recipientId();
        if (!row || toUserId <= 0) return;
        const confirmed = await this.dialogService.confirm({
            title: this.t('story.market.parcels.confirm.title'),
            body: this.t('story.market.parcels.confirm.body', {
                good: this.pickLabel(row),
                player: toUserId,
            }),
            confirmLabel: this.t('story.market.parcels.send'),
            cancelLabel: this.t('story.market.action.dismiss'),
            defaultTo: 'cancel',
        });
        if (!confirmed) return;
        // A one-sided parcel: the ask is empty, so this is a gift rather than
        // a swap. The contract carries both sides; the counter offers the one
        // the old Post offered, and nothing here can name a save row either way.
        const sent = await this.market.compose({
            toUserId,
            offer:
                row.kind === 'item'
                    ? {
                          items: [
                              {
                                  itemId: row.itemId,
                                  qty: Math.min(row.qty, MARKET_CONFIG.maxListingQty),
                              },
                          ],
                          pokemonIds: [],
                          poke: 0,
                      }
                    : { items: [], pokemonIds: [row.pokemonId], poke: 0 },
            ask: { items: [], pokemonIds: [], poke: 0 },
        });
        this.notice.set(
            sent ? this.t('story.market.parcels.ok') : this.failLine('story.market.parcels.fail'),
        );
        this.parcelRowKey.set(null);
        await this.reload(true);
    }

    protected async acceptParcel(parcel: Parcel): Promise<void> {
        const accepted = await this.market.acceptParcel(parcel.id);
        this.notice.set(
            accepted
                ? this.t('story.market.parcels.accepted')
                : this.failLine('story.market.parcels.fail'),
        );
        await this.reload(true);
    }

    protected async declineParcel(parcel: Parcel): Promise<void> {
        const declined = await this.market.declineParcel(parcel.id);
        this.notice.set(
            declined
                ? this.t('story.market.parcels.declined')
                : this.failLine('story.market.parcels.fail'),
        );
        await this.reload(true);
    }

    protected async cancelParcel(parcel: Parcel): Promise<void> {
        const cancelled = await this.market.cancelParcel(parcel.id);
        this.notice.set(
            cancelled
                ? this.t('story.market.parcels.cancelled')
                : this.failLine('story.market.parcels.fail'),
        );
        await this.reload(true);
    }

    /** Re-run the current counter (Enter in the search box). */
    protected reloadNow(): void {
        this.rewind();
    }
}
