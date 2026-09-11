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
import {
    MARKET_CONFIG,
    POKEMON_PRICE_BOUNDS,
    importAskFor,
    importBidFor,
    listingFeeFor,
    priceBoundsFor,
    tradeRuleFor,
} from '@singularity/pmd-contracts';
import type {
    ImportStockRow,
    Listing,
    MarketErrorCode,
    Parcel,
    RegisteredPokemon,
    VaultItem,
    VaultResponse,
} from '@singularity/pmd-contracts';
import { MARKET_UI } from '../../../config/balance.config';
import { getItemDef } from '../../../config/item-registry';
import { stallSlotsForRankTier } from '../../../config/rank.config';
import { rankForRp } from '../../../lib/dungeon/progression';
import { MarketService } from '../../../../core/services/market/market.service';
import type { MarketSource, MarketWrite } from '../../../../core/services/market/market.service';
import { SaveService } from '../../../../core/services/save/save.service';
import { SyncService } from '../../../../core/services/sync/sync.service';
import { DialogService } from '../../../../core/services/dialog/dialog.service';
import { StoryStateService } from '../../../../core/services/story/story-state.service';
import { PmdDialogFrameComponent } from '../pmd-dialog-frame/pmd-dialog-frame.component';

type PostTab = 'market' | 'stall' | 'vault' | 'imports' | 'parcels';
type MarketSort = 'newest' | 'price-asc' | 'price-desc' | 'expiring';

/** Literal key maps, so validate:story-keys sees every key it must check. */
const STATUS_KEYS: Record<string, string> = {
    active: 'story.market.status.active',
    sold: 'story.market.status.sold',
    cancelled: 'story.market.status.cancelled',
    expired: 'story.market.status.expired',
};

const PARCEL_STATUS_KEYS: Record<string, string> = {
    pending: 'story.market.parcels.status.pending',
    accepted: 'story.market.parcels.status.accepted',
    declined: 'story.market.parcels.status.declined',
    cancelled: 'story.market.parcels.status.cancelled',
    expired: 'story.market.parcels.status.expired',
};

/**
 * One Pelipper line per server refusal (doc 24 §6.4). Spelled out as literals
 * rather than built from the code at runtime so the key validator can check
 * every one of them, and so a code the client has never seen still lands on
 * `error.offline` rather than rendering a raw key at the player.
 */
const ERROR_KEYS: Record<MarketErrorCode, string> = {
    'listing-gone': 'story.square.post.error.listing-gone',
    'own-listing': 'story.square.post.error.own-listing',
    'insufficient-wallet': 'story.square.post.error.insufficient-wallet',
    'not-in-vault': 'story.square.post.error.not-in-vault',
    'cap-reached': 'story.square.post.error.cap-reached',
    'price-out-of-bounds': 'story.square.post.error.price-out-of-bounds',
    'not-eligible': 'story.square.post.error.not-eligible',
    'stall-full': 'story.square.post.error.stall-full',
    frozen: 'story.square.post.error.frozen',
    offline: 'story.square.post.error.offline',
    'bad-cursor': 'story.square.post.error.bad-cursor',
    'idempotency-mismatch': 'story.square.post.error.idempotency-mismatch',
    'idempotency-required': 'story.square.post.error.idempotency-required',
    'market-paused': 'story.square.post.error.market-paused',
    'parcel-gone': 'story.square.post.error.parcel-gone',
    'out-of-stock': 'story.square.post.error.out-of-stock',
    'vault-full': 'story.square.post.error.vault-full',
    'withdrawal-gone': 'story.square.post.error.withdrawal-gone',
    'rate-limited': 'story.square.post.error.rate-limited',
};

const KIND_FILTERS: readonly { value: '' | 'item' | 'pokemon'; key: string }[] = [
    { value: '', key: 'story.market.filter.all' },
    { value: 'item', key: 'story.market.filter.item' },
    { value: 'pokemon', key: 'story.market.filter.pokemon' },
];

/** A vault row the player can act on, flattened for the pickers. */
interface VaultChoice {
    kind: 'item' | 'pokemon';
    /** itemId for an item row, register uuid for a Pokémon. */
    id: string;
    label: string;
    qty: number;
}

/**
 * Pelipper's Trade Post (design doc 24 §6).
 *
 * Five counters behind one tab strip: browse the Market, run My Stall, empty
 * the Vault, deal with Kecleon Imports, and settle Parcels. Every good on
 * every tab is a SERVER-side vault row — the List, Sell and Compose pickers
 * read `market.vault()` and nothing else, so a bag stack or a roster member is
 * not merely disallowed here, it is unreachable. The only traffic the other
 * way is Withdraw, which is two-phase: the server hands over a claimed
 * withdrawal, `SaveService.applyVaultWithdrawal` applies it at most once, and
 * only then is it acked.
 *
 * Fees and price bounds come from the shared `MARKET_CONFIG` arithmetic, not
 * from a second copy here: the player is shown the fee before the server
 * charges it, so the two have to agree by construction.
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
            <p class="wallet" role="status" pmdDialogHeader>
                {{ t('story.market.wallet', { poke: wallet() }) }}
                @if (frozen()) {
                <span class="frozen">{{ t('story.market.frozen') }}</span>
                }
            </p>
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
                            <th scope="row" class="good">{{ listingLabel(listing) }}</th>
                            <td>{{ listing.sellerTeamName ?? t('story.market.seller.unknown') }}</td>
                            <td class="num">{{ listing.priceEach }}P</td>
                            <td><span class="status">{{ statusLabel(listing.status) }}</span></td>
                            <td class="detail">{{ onDate(listing.createdAt) }}</td>
                            <td>
                                @if (listing.status === 'active' && signedIn() && !frozen()) {
                                <button
                                    type="button"
                                    class="pmd-button action"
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
                    {{ t('story.market.list.slots', { open: openListings(), slots: stallSlots() }) }}
                </p>
                <ul class="rows">
                    @for (listing of myListings(); track listing.id) {
                    <li class="row">
                        <span class="good">{{ listingLabel(listing) }}</span>
                        <span class="detail">
                            {{ listing.priceEach }}P · {{ statusLabel(listing.status) }}
                        </span>
                        @if (listing.status === 'active') {
                        <button
                            type="button"
                            class="pmd-button action"
                            [attr.aria-label]="
                                t('story.market.cancel.action', { good: listingLabel(listing) })
                            "
                            (click)="cancelListing(listing)">
                            {{ t('story.market.action.cancel') }}
                        </button>
                        }
                    </li>
                    } @empty {
                    <li class="row">{{ t('story.market.empty.stall') }}</li>
                    }
                </ul>
                <h3 class="section">{{ t('story.market.list.heading') }}</h3>
                <ul class="rows">
                    @for (choice of vaultChoices(); track choice.id) {
                    <li class="row" [class.selected]="listChoiceId() === choice.id">
                        <span class="good">{{ choice.label }}</span>
                        <button
                            type="button"
                            class="pmd-button action"
                            [attr.aria-pressed]="listChoiceId() === choice.id"
                            (click)="selectListChoice(choice)">
                            {{ t('story.market.list.pick') }}
                        </button>
                    </li>
                    } @empty {
                    <li class="row">{{ t('story.market.empty.vault') }}</li>
                    }
                </ul>
                @if (listChoice(); as choice) {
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
                        {{ t('story.market.list.fee', { fee: listingFee() }) }}
                        @if (referencePrice(choice); as reference) {
                        <span class="reference">{{
                            t('story.market.reference', { price: reference })
                        }}</span>
                        }
                    </p>
                    <button type="button" class="pmd-button action" (click)="list(choice)">
                        {{ t('story.market.action.list') }}
                    </button>
                </div>
                }
                } @else if (tab() === 'vault') {
                <ul class="rows">
                    @for (item of vaultItems(); track item.id) {
                    <li class="row">
                        <span class="good">{{ itemLabel(item.itemId, item.qty) }}</span>
                        <button
                            type="button"
                            class="pmd-button action"
                            [disabled]="!signedIn()"
                            [attr.aria-label]="
                                t('story.market.withdraw.action', {
                                    good: itemLabel(item.itemId, item.qty)
                                })
                            "
                            (click)="withdrawItem(item)">
                            {{ t('story.market.action.withdraw') }}
                        </button>
                    </li>
                    }
                    @for (mon of vaultPokemon(); track mon.id) {
                    <li class="row">
                        <span class="good">{{ pokemonLabel(mon) }}</span>
                        <span class="detail">{{ holderLabel(mon.holder) }}</span>
                        <button
                            type="button"
                            class="pmd-button action"
                            [disabled]="!signedIn() || mon.holder !== 'vault'"
                            [attr.aria-label]="
                                t('story.market.withdraw.action', { good: pokemonLabel(mon) })
                            "
                            (click)="withdrawPokemon(mon)">
                            {{ t('story.market.action.withdraw') }}
                        </button>
                    </li>
                    }
                    @if (wallet() > 0) {
                    <li class="row">
                        <span class="good">{{ t('story.market.good.poke', { amount: wallet() }) }}</span>
                        <button
                            type="button"
                            class="pmd-button action"
                            [disabled]="!signedIn()"
                            [attr.aria-label]="
                                t('story.market.withdraw.action', {
                                    good: t('story.market.good.poke', { amount: wallet() })
                                })
                            "
                            (click)="withdrawPoke()">
                            {{ t('story.market.action.withdraw') }}
                        </button>
                    </li>
                    }
                    @if (vaultItems().length === 0 && vaultPokemon().length === 0 && wallet() === 0) {
                    <li class="row">{{ t('story.market.empty.vault') }}</li>
                    }
                </ul>
                } @else if (tab() === 'imports') {
                <p class="note" role="note">{{ t('story.square.post.kecleon.1') }}</p>
                <ul class="rows">
                    @for (row of importRows(); track row.itemId) {
                    <li class="row">
                        <span class="good">{{ itemLabel(row.itemId, 1) }}</span>
                        <span class="detail">
                            {{ t('story.market.imports.price', { price: row.price }) }} ·
                            {{ t('story.market.imports.sellback', { price: row.buyback }) }} ·
                            {{ t('story.market.imports.stock', { qty: row.qtyLeft }) }}
                        </span>
                        <button
                            type="button"
                            class="pmd-button action"
                            [disabled]="!signedIn() || row.qtyLeft === 0 || frozen()"
                            [attr.aria-label]="
                                t('story.market.imports.buy.action', {
                                    good: itemLabel(row.itemId, 1),
                                    price: row.price
                                })
                            "
                            (click)="buyImport(row)">
                            {{ t('story.market.action.import') }}
                        </button>
                    </li>
                    } @empty {
                    <li class="row">{{ t('story.square.post.kecleon.2') }}</li>
                    }
                </ul>
                <h3 class="section">{{ t('story.market.imports.sell.heading') }}</h3>
                <ul class="rows">
                    @for (item of vaultItems(); track item.id) {
                    <li class="row">
                        <span class="good">{{ itemLabel(item.itemId, item.qty) }}</span>
                        <span class="detail">
                            {{ t('story.market.imports.sellback', { price: buybackFor(item.itemId) }) }}
                        </span>
                        <button
                            type="button"
                            class="pmd-button action"
                            [disabled]="frozen()"
                            [attr.aria-label]="
                                t('story.market.imports.sell.action', {
                                    good: itemLabel(item.itemId, item.qty)
                                })
                            "
                            (click)="sellImport(item)">
                            {{ t('story.market.action.sell') }}
                        </button>
                    </li>
                    } @empty {
                    <li class="row">{{ t('story.market.empty.vault') }}</li>
                    }
                </ul>
                } @else {
                <h3 class="section">{{ t('story.market.parcels.inbox') }}</h3>
                <ul class="rows">
                    @for (parcel of inbox(); track parcel.id) {
                    <li class="row">
                        <span class="good">{{ parcelLabel(parcel) }}</span>
                        <span class="detail">
                            {{ t('story.market.parcels.from', { who: parcel.fromId }) }} ·
                            {{ parcelStatusLabel(parcel.status) }}
                        </span>
                        @if (parcel.status === 'pending') {
                        <span class="row-actions">
                            <button type="button" class="pmd-button action" (click)="acceptParcel(parcel)">
                                {{ t('story.market.parcels.accept') }}
                            </button>
                            <button type="button" class="pmd-button action" (click)="declineParcel(parcel)">
                                {{ t('story.market.parcels.decline') }}
                            </button>
                        </span>
                        }
                    </li>
                    } @empty {
                    <li class="row">{{ t('story.market.empty.parcels') }}</li>
                    }
                </ul>
                <h3 class="section">{{ t('story.market.parcels.outbox') }}</h3>
                <ul class="rows">
                    @for (parcel of outbox(); track parcel.id) {
                    <li class="row">
                        <span class="good">{{ parcelLabel(parcel) }}</span>
                        <span class="detail">
                            {{ t('story.market.parcels.to', { who: parcel.toId }) }} ·
                            {{ parcelStatusLabel(parcel.status) }}
                        </span>
                    </li>
                    } @empty {
                    <li class="row">{{ t('story.market.empty.parcels') }}</li>
                    }
                </ul>
                <h3 class="section">{{ t('story.market.parcels.compose') }}</h3>
                <ul class="rows">
                    @for (choice of vaultChoices(); track choice.id) {
                    <li class="row" [class.selected]="parcelChoiceId() === choice.id">
                        <span class="good">{{ choice.label }}</span>
                        <button
                            type="button"
                            class="pmd-button action"
                            [attr.aria-pressed]="parcelChoiceId() === choice.id"
                            (click)="parcelChoiceId.set(choice.id)">
                            {{ t('story.market.list.pick') }}
                        </button>
                    </li>
                    } @empty {
                    <li class="row">{{ t('story.market.empty.vault') }}</li>
                    }
                </ul>
                @if (parcelChoiceId()) {
                <div class="price-form">
                    <label class="control" for="post-recipient">
                        <span>{{ t('story.market.parcels.recipient.label') }}</span>
                    </label>
                    <input
                        id="post-recipient"
                        type="number"
                        inputmode="numeric"
                        min="1"
                        [value]="recipient()"
                        aria-describedby="post-recipient-hint"
                        (input)="setRecipient($event)" />
                    <p id="post-recipient-hint" class="hint">
                        {{ t('story.market.parcels.recipient.hint') }}
                    </p>
                    <button
                        type="button"
                        class="pmd-button action"
                        [disabled]="recipient() <= 0 || frozen()"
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
                width: 540px;
            }

            .title {
                margin: 0 0 2px;
                font-size: calc(18px * var(--ui-font-scale, 1));
            }

            .wallet {
                margin: 0 0 6px;
                font-size: calc(11px * var(--ui-font-scale, 1));
                color: var(--pmd-gold-bright, #ffd54f);
            }

            .frozen {
                margin-left: 8px;
                color: #ff8a80;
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
        { sort: null, labelKey: 'story.market.column.good' },
        { sort: null, labelKey: 'story.market.column.seller' },
        { sort: 'price-asc', labelKey: 'story.market.column.price' },
        { sort: null, labelKey: 'story.market.column.status' },
        { sort: 'newest', labelKey: 'story.market.column.listed' },
    ];
    protected readonly kindFilters = KIND_FILTERS;

    protected readonly tab = signal<PostTab>('market');
    protected readonly notice = signal('');
    protected readonly source = signal<MarketSource>('server');
    protected readonly signedIn = signal(this.market.signedIn);

    protected readonly listings = signal<Listing[]>([]);
    /**
     * Keyset paging (shared `pageOf`): the cursors of the pages visited so
     * far, `undefined` for the first. Forward pushes the page's `nextCursor`,
     * back pops — which is why no total page COUNT is shown: a keyset page
     * deliberately cannot know how many follow, and on a market where listings
     * sell mid-browse an offset page would repeat and skip rows.
     */
    protected readonly cursors = signal<(string | undefined)[]>([undefined]);
    protected readonly nextCursor = signal<string | null>(null);
    protected readonly hasMore = signal(false);
    protected readonly sort = signal<MarketSort>('newest');
    protected readonly kind = signal<'' | 'item' | 'pokemon'>('');

    protected readonly myListings = signal<Listing[]>([]);
    protected readonly vaultItems = signal<VaultItem[]>([]);
    protected readonly vaultPokemon = signal<RegisteredPokemon[]>([]);
    protected readonly wallet = signal(0);
    protected readonly frozen = signal(false);
    protected readonly importRows = signal<ImportStockRow[]>([]);
    protected readonly inbox = signal<Parcel[]>([]);
    protected readonly outbox = signal<Parcel[]>([]);

    protected readonly listChoiceId = signal<string | null>(null);
    protected readonly parcelChoiceId = signal<string | null>(null);
    protected readonly price = signal(0);
    protected readonly recipient = signal(0);
    protected readonly stallSlots = signal(stallSlotsForRankTier(1));

    protected readonly pageIndex = computed(() => this.cursors().length - 1);
    protected readonly openListings = computed(
        () => this.myListings().filter(listing => listing.status === 'active').length,
    );

    /** Everything in the vault the player can list, sell or parcel. */
    protected readonly vaultChoices = computed<VaultChoice[]>(() => [
        ...this.vaultItems().map(item => ({
            kind: 'item' as const,
            id: item.itemId,
            label: this.itemLabel(item.itemId, item.qty),
            qty: item.qty,
        })),
        // Only rows the vault still holds: one already on a listing or in a
        // parcel has a claim on it.
        ...this.vaultPokemon()
            .filter(mon => mon.holder === 'vault')
            .map(mon => ({
                kind: 'pokemon' as const,
                id: mon.id,
                label: this.pokemonLabel(mon),
                qty: 1,
            })),
    ]);

    protected readonly listChoice = computed(
        () => this.vaultChoices().find(choice => choice.id === this.listChoiceId()) ?? null,
    );

    /** The price band the server will accept, from the shared arithmetic. */
    protected readonly priceBounds = computed(() => {
        const choice = this.listChoice();
        if (!choice) return { min: 1, max: MARKET_CONFIG.maxPrice };
        if (choice.kind === 'pokemon') return POKEMON_PRICE_BOUNDS;
        return priceBoundsFor(choice.id) ?? { min: 1, max: MARKET_CONFIG.maxPrice };
    });

    /** The fee the seller pays up front — shown before the server charges it. */
    protected readonly listingFee = computed(() =>
        listingFeeFor(this.price(), this.listChoice()?.kind === 'pokemon' ? 1 : 1),
    );

    constructor() {
        void this.loadRank();
        void this.collectPendingWithdrawals();
        void this.reload();
        // Dialog-scoped polling (doc 24 §6): the Post is a live market, but it
        // only breathes while a player is standing at the counter — nothing
        // polls once this dialog closes.
        const timer = setInterval(() => void this.reload(true), MARKET_UI.pollIntervalMs);
        inject(DestroyRef).onDestroy(() => clearInterval(timer));
    }

    protected t(key: string, params?: Record<string, string | number>): string {
        return String(this.trans.instant(key, params));
    }

    // ─── loading ───

    private async loadRank(): Promise<void> {
        const profile = await this.save.getProfile();
        this.stallSlots.set(stallSlotsForRankTier(rankForRp(profile.rankPoints).tier));
    }

    /**
     * Crash recovery (doc 24 §3.5): a withdrawal claimed but never acked still
     * has its goods out of the vault and its payload on the server. Applying
     * them on open is why a session that died mid-withdrawal loses nothing —
     * and why the local side de-duplicates on the withdrawal id.
     */
    private async collectPendingWithdrawals(): Promise<void> {
        if (!this.market.signedIn) return;
        for (const withdrawal of await this.market.pendingWithdrawals()) {
            const outcome = await this.save.applyVaultWithdrawal(withdrawal);
            if (outcome.applied || outcome.reason === 'duplicate') {
                await this.market.ackWithdrawal(withdrawal.id);
            }
        }
        this.sync.markDirty();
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
                this.applyVault(vault.data);
                this.source.set(mine.source === 'server' ? vault.source : mine.source);
                break;
            }
            case 'vault': {
                const { data, source } = await this.market.vault();
                this.applyVault(data);
                this.source.set(source);
                break;
            }
            case 'imports': {
                const [stall, vault] = await Promise.all([
                    this.market.imports(),
                    this.market.vault(),
                ]);
                this.importRows.set(stall.data.rows);
                this.applyVault(vault.data);
                this.source.set(stall.source === 'server' ? vault.source : stall.source);
                break;
            }
            case 'parcels': {
                const [parcels, vault] = await Promise.all([
                    this.market.parcels(),
                    this.market.vault(),
                ]);
                this.inbox.set(parcels.data.inbox);
                this.outbox.set(parcels.data.outbox);
                this.applyVault(vault.data);
                this.source.set(parcels.source === 'server' ? vault.source : parcels.source);
                break;
            }
        }
        if (!quiet) this.notice.set('');
    }

    private applyVault(vault: VaultResponse): void {
        this.vaultItems.set(vault.items);
        this.vaultPokemon.set(vault.pokemon);
        this.wallet.set(vault.wallet);
        this.frozen.set(vault.frozen);
    }

    // ─── labels ───

    protected itemLabel(itemId: string, qty: number): string {
        const name = getItemDef(itemId)?.name ?? itemId;
        return this.t('story.market.good.item', { name, qty });
    }

    protected pokemonLabel(mon: RegisteredPokemon): string {
        return this.t('story.market.good.pokemon', {
            name: this.storyState.speciesName(mon.species),
            // A register row that has never been played has no mirror and
            // therefore no level — say so rather than invent one.
            level: mon.mirror?.level ?? '—',
        });
    }

    protected listingLabel(listing: Listing): string {
        if (listing.kind === 'pokemon' && listing.pokemon) return this.pokemonLabel(listing.pokemon);
        return this.itemLabel(listing.itemId ?? '', listing.qty);
    }

    protected parcelLabel(parcel: Parcel): string {
        const side = parcel.offer;
        const parts = [
            ...side.items.map(entry => this.itemLabel(entry.itemId, entry.qty)),
            ...side.pokemonIds.map(() => this.t('story.market.parcels.a-pokemon')),
            ...(side.poke > 0 ? [this.t('story.market.good.poke', { amount: side.poke })] : []),
        ];
        return parts.length > 0 ? parts.join(' · ') : this.t('story.market.parcels.empty-side');
    }

    protected statusLabel(status: string): string {
        return this.t(STATUS_KEYS[status] ?? 'story.market.status.active');
    }

    protected parcelStatusLabel(status: string): string {
        return this.t(PARCEL_STATUS_KEYS[status] ?? 'story.market.parcels.status.pending');
    }

    /** Where a register row currently sits — never colour alone. */
    protected holderLabel(holder: string): string {
        return holder === 'vault'
            ? this.t('story.market.vault.ready')
            : this.t('story.market.vault.locked');
    }

    /** Kecleon Imports' asking price for the same good, when there is one. */
    protected referencePrice(choice: VaultChoice): number | null {
        if (choice.kind !== 'item') return null;
        const rule = tradeRuleFor(choice.id);
        return rule ? importAskFor(rule) : null;
    }

    protected buybackFor(itemId: string): number {
        const rule = tradeRuleFor(itemId);
        return rule ? importBidFor(rule) : 0;
    }

    protected onDate(iso: string): string {
        const date = new Date(iso);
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
        this.kind.set((event.target as HTMLSelectElement).value as '' | 'item' | 'pokemon');
        this.resetPaging();
        void this.reload();
    }

    protected setPrice(event: Event): void {
        this.price.set(Math.floor(Number((event.target as HTMLInputElement).value) || 0));
    }

    protected setRecipient(event: Event): void {
        this.recipient.set(Math.floor(Number((event.target as HTMLInputElement).value) || 0));
    }

    protected selectListChoice(choice: VaultChoice): void {
        this.listChoiceId.set(choice.id);
        this.price.set(this.referencePrice(choice) ?? this.priceBounds().min);
    }

    // ─── actions ───

    /** Pelipper's line for a refusal (doc 24 §6.4), or the generic one. */
    private errorLine(code: MarketErrorCode): string {
        return this.t(ERROR_KEYS[code] ?? ERROR_KEYS.offline);
    }

    /** Narrate a write: the success line, or the server's own reason. */
    private narrate<T>(result: MarketWrite<T>, okKey: string, params?: Record<string, string | number>): boolean {
        this.notice.set(result.ok ? this.t(okKey, params) : this.errorLine(result.code));
        return result.ok;
    }

    protected async buy(listing: Listing): Promise<void> {
        const fee = listing.total - listing.priceEach * listing.qty;
        const confirmed = await this.dialogService.confirm({
            title: this.t('story.market.buy.confirm.title'),
            body: this.t('story.market.buy.confirm.body', {
                good: this.listingLabel(listing),
                price: listing.priceEach * listing.qty,
                fee: Math.max(0, fee),
                total: listing.total,
            }),
            confirmLabel: this.t('story.market.action.buy'),
            cancelLabel: this.t('story.market.action.dismiss'),
        });
        if (!confirmed) return;
        // A bought good lands in MY vault; withdrawing it is a separate,
        // deliberate act on the Vault tab (doc 24 §2.4's one-way door).
        this.narrate(await this.market.buy(listing.id), 'story.market.buy.ok', {
            good: this.listingLabel(listing),
        });
        await this.reload(true);
    }

    protected async list(choice: VaultChoice): Promise<void> {
        const bounds = this.priceBounds();
        // Clamp rather than reject: the hint already quotes the window, and a
        // silent server rejection is a worse answer than a nudged price.
        const priceEach = Math.max(bounds.min, Math.min(bounds.max, this.price()));
        const confirmed = await this.dialogService.confirm({
            title: this.t('story.market.list.confirm.title'),
            body: this.t('story.market.list.confirm.body', {
                good: choice.label,
                price: priceEach,
                fee: listingFeeFor(priceEach, 1),
            }),
            confirmLabel: this.t('story.market.action.list'),
            cancelLabel: this.t('story.market.action.dismiss'),
        });
        if (!confirmed) return;
        const result = await this.market.list(
            choice.kind === 'item'
                ? { kind: 'item', itemId: choice.id, qty: 1, priceEach }
                : { kind: 'pokemon', pokemonId: choice.id, priceEach },
        );
        this.narrate(result, 'story.market.list.ok', { good: choice.label, price: priceEach });
        this.listChoiceId.set(null);
        await this.reload(true);
    }

    protected async cancelListing(listing: Listing): Promise<void> {
        const confirmed = await this.dialogService.confirm({
            title: this.t('story.market.cancel.confirm.title'),
            body: this.t('story.market.cancel.confirm.body', { good: this.listingLabel(listing) }),
            confirmLabel: this.t('story.market.action.cancel'),
            cancelLabel: this.t('story.market.action.dismiss'),
        });
        if (!confirmed) return;
        this.narrate(await this.market.cancelListing(listing.id), 'story.market.cancel.ok');
        await this.reload(true);
    }

    protected withdrawItem(item: VaultItem): Promise<void> {
        return this.withdraw(
            { kind: 'item', itemId: item.itemId, qty: item.qty },
            this.itemLabel(item.itemId, item.qty),
        );
    }

    protected withdrawPokemon(mon: RegisteredPokemon): Promise<void> {
        return this.withdraw({ kind: 'pokemon', pokemonId: mon.id }, this.pokemonLabel(mon));
    }

    protected withdrawPoke(): Promise<void> {
        return this.withdraw(
            { kind: 'poke', poke: this.wallet() },
            this.t('story.market.good.poke', { amount: this.wallet() }),
        );
    }

    /**
     * The one-way door (doc 24 §3.5), both phases. The server moves the goods
     * out and hands over a claimed withdrawal; the save applies it at most
     * once; only then is it acked. A refused apply is narrated, never thrown —
     * and an unacked row stays claimable, so nothing is lost either way.
     */
    private async withdraw(
        input: { kind: 'item' | 'pokemon' | 'poke'; itemId?: string; qty?: number; pokemonId?: string; poke?: number },
        label: string,
    ): Promise<void> {
        const confirmed = await this.dialogService.confirm({
            title: this.t('story.market.withdraw.confirm.title'),
            body: this.t('story.market.withdraw.confirm.body', { good: label }),
            confirmLabel: this.t('story.market.action.withdraw'),
            cancelLabel: this.t('story.market.action.dismiss'),
        });
        if (!confirmed) return;
        const claimed = await this.market.withdraw(input);
        if (!claimed.ok) {
            this.notice.set(this.errorLine(claimed.code));
            await this.reload(true);
            return;
        }
        const outcome = await this.save.applyVaultWithdrawal(claimed.data);
        if (!outcome.applied) {
            this.notice.set(
                outcome.reason === 'duplicate'
                    ? this.t('story.market.withdraw.duplicate')
                    : outcome.reason === 'poke-gated'
                      ? this.t('story.market.withdraw.gated')
                      : this.t('story.market.withdraw.unsupported'),
            );
            // A duplicate has already landed once — ack it so the Post stops
            // offering it back. An unsupported payload is deliberately NOT
            // acked: it stays claimable for a build that understands it.
            if (outcome.reason === 'duplicate') await this.market.ackWithdrawal(claimed.data.id);
            await this.reload(true);
            return;
        }
        await this.market.ackWithdrawal(claimed.data.id);
        // Checkpoint, never a push: markDirty coalesces into the ordinary save
        // cadence (doc 09 §2). The market never pushes the save itself.
        this.sync.markDirty();
        this.notice.set(
            outcome.kind === 'item'
                ? outcome.toStorage > 0
                    ? this.t('story.market.withdraw.ok.item-storage', { good: label })
                    : this.t('story.market.withdraw.ok.item', { good: label })
                : outcome.kind === 'pokemon'
                  ? this.t('story.market.withdraw.ok.pokemon', { good: label })
                  : this.t('story.market.withdraw.ok.poke', { amount: outcome.amount }),
        );
        await this.reload(true);
    }

    protected async buyImport(row: ImportStockRow): Promise<void> {
        const label = this.itemLabel(row.itemId, 1);
        const confirmed = await this.dialogService.confirm({
            title: this.t('story.market.imports.buy.confirm.title'),
            body: this.t('story.market.imports.buy.confirm.body', { good: label, price: row.price }),
            confirmLabel: this.t('story.market.action.import'),
            cancelLabel: this.t('story.market.action.dismiss'),
        });
        if (!confirmed) return;
        this.narrate(await this.market.buyImport(row.itemId, 1), 'story.market.imports.buy.ok', {
            good: label,
        });
        await this.reload(true);
    }

    protected async sellImport(item: VaultItem): Promise<void> {
        const label = this.itemLabel(item.itemId, 1);
        const confirmed = await this.dialogService.confirm({
            title: this.t('story.market.imports.sell.confirm.title'),
            body: this.t('story.market.imports.sell.confirm.body', {
                good: label,
                price: this.buybackFor(item.itemId),
            }),
            confirmLabel: this.t('story.market.action.sell'),
            cancelLabel: this.t('story.market.action.dismiss'),
        });
        if (!confirmed) return;
        this.narrate(await this.market.sellImport(item.itemId, 1), 'story.market.imports.sell.ok', {
            good: label,
        });
        await this.reload(true);
    }

    /** A gift: the chosen vault row as the offer, nothing asked in return. */
    protected async compose(): Promise<void> {
        const choice = this.vaultChoices().find(c => c.id === this.parcelChoiceId());
        if (!choice) return;
        const confirmed = await this.dialogService.confirm({
            title: this.t('story.market.parcels.confirm.title'),
            body: this.t('story.market.parcels.confirm.body', {
                good: choice.label,
                who: this.recipient(),
            }),
            confirmLabel: this.t('story.market.parcels.send'),
            cancelLabel: this.t('story.market.action.dismiss'),
        });
        if (!confirmed) return;
        const empty = { items: [], pokemonIds: [], poke: 0 };
        const result = await this.market.compose({
            toUserId: this.recipient(),
            offer:
                choice.kind === 'item'
                    ? { items: [{ itemId: choice.id, qty: 1 }], pokemonIds: [], poke: 0 }
                    : { items: [], pokemonIds: [choice.id], poke: 0 },
            ask: empty,
        });
        this.narrate(result, 'story.market.parcels.ok');
        this.parcelChoiceId.set(null);
        await this.reload(true);
    }

    protected async acceptParcel(parcel: Parcel): Promise<void> {
        this.narrate(await this.market.acceptParcel(parcel.id), 'story.market.parcels.accepted');
        await this.reload(true);
    }

    protected async declineParcel(parcel: Parcel): Promise<void> {
        this.narrate(await this.market.declineParcel(parcel.id), 'story.market.parcels.declined');
        await this.reload(true);
    }
}
