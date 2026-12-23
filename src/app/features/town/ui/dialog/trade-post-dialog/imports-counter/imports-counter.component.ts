import {
    ChangeDetectionStrategy,
    Component,
    DestroyRef,
    ElementRef,
    Injectable,
    Injector,
    afterNextRender,
    computed,
    effect,
    inject,
    signal,
    viewChild,
} from '@angular/core';
import { Grid, GridCell, GridCellWidget, GridRow } from '@angular/aria/grid';
import {
    LibGameButtonDirective,
    LibGameStepperComponent,
    LibRovingToolbarDirective,
    LibRovingToolbarItemDirective,
} from '@singularity/ngx-ui';
import type { LibGameStepperValueText } from '@singularity/ngx-ui';
import { MARKET_CONFIG, importAskFor, importBidFor, tradeRuleFor } from '@singularity/pmd-contracts';
import type { ImportStockRow } from '@singularity/pmd-contracts';
import { DialogService } from '../../../../../../core/services/dialog/dialog.service';
import { PmdCursorRailComponent } from '../../../../../../shared/components/cursor-list/pmd-cursor-rail.component';
import { PmdIconGridDirective } from '../../../../../../shared/components/cursor-list/pmd-icon-grid.directive';
import { PmdPagerDirective } from '../../../../../../shared/components/cursor-list/pmd-pager.directive';
import { ItemIconComponent } from '../../../../../../shared/components/item-icon/item-icon.component';
import { PmdItemTileComponent } from '../../../../../../shared/components/item-icon/item-tile.component';
import { PmdItemTileFitDirective } from '../../../../../../shared/components/item-icon/item-tile-fit.directive';
import { PmdItemShelfComponent } from '../../../../../../shared/components/item-icon/item-shelf.component';
import type { ItemShelfDetail } from '../../../../../../shared/components/item-icon/item-shelf.component';
import type { TradeSummaryStatus } from '../../../../../../shared/components/trade-summary/trade-summary.component';
import { TRADE_SUMMARY_ITEM_GLYPH } from '../../../../../../shared/components/trade-summary/trade-summary.component';
import { MARKET } from '../../../../../../shared/config/balance.config';
import { describeItem } from '../../../../../../shared/config/item-registry';
import { hasItemIcon } from '../../../../../../shared/lib/items/item-icon';
import { clamp } from '../../../../../../shared/lib/util/clamp';
import { TradePostStore } from '../trade-post-store';
import type { CounterLoader, TradePostSummary } from '../trade-post-store';
import { itemName } from '../trade-post-labels';

/** Which way the trade goes: buying the day's stock, or selling vault items back. */
export type ImportsMode = 'buy' | 'sell';

/** The two modes, as literals so validate:story-keys can see every label key. */
const MODES: readonly { value: ImportsMode; key: string }[] = [
    { value: 'buy', key: 'story.market.imports.mode.buy' },
    { value: 'sell', key: 'story.market.imports.mode.sell' },
];

/** The marker over a sold-out tile's art, beside the dimmed tile and the words (WCAG 1.4.1). */
const SOLD_OUT_MARK = '✕';

/**
 * One tile on either shelf: an item, what the brothers ask for one and pay
 * for one, and how many the trade may move (the day's stock, or the stack).
 * `ask` / `bid` are null only for an item the brothers have no price for.
 */
export interface ImportGood {
    readonly key: string;
    readonly itemId: string;
    /** Buy: today's `qtyLeft`. Sell: the vault stack. */
    readonly qty: number;
    readonly ask: number | null;
    readonly bid: number | null;
}

/** What How many may reach, and what bound it. */
interface QtyBound {
    readonly max: number;
    /** The Post wallet covers fewer than the stock and the wire allow (buy). */
    readonly byWallet: boolean;
    /** The wire's cap is below the stack (sell). */
    readonly byCap: boolean;
}

/**
 * What the Imports counter keeps between visits to its tab: the last stock
 * the server really served, which shelf is showing, where each cursor stood
 * and how many the player chose. The shell provides it, so a failed read on a
 * later visit still has those offers to keep (see the loader).
 */
@Injectable()
export class ImportsCounterState {
    readonly offers = signal<ImportStockRow[]>([]);
    readonly mode = signal<ImportsMode>('buy');
    readonly buyCursor = signal(0);
    readonly sellCursor = signal(0);
    /** How many, for which good on which shelf: another good starts afresh. */
    readonly picked = signal<{ key: string; qty: number } | null>(null);
}

/**
 * Kecleon Imports (doc 24 §7): the day's stock to buy into the Vault, and the
 * vault items the brothers buy back.
 *
 * ## Layout: the shop's shelf, one at a time
 *
 * The brothers' standing line (`story.square.post.kecleon.1`) under the
 * shell's subtitle. Then, for an account, two `libGameBtn` toggles with
 * `aria-pressed` in a `libRovingToolbar`: Buy from the brothers, or Sell to
 * the brothers. One shelf at a time, as on Your stall. A guest browses the
 * stock (a public read) with no toggles and no trade.
 *
 * Each shelf is `app-pmd-item-shelf`, the Kecleon counters' layout:
 *
 * - **Buy.** A tile per stock row: the icon and name, the asking price in
 *   gold, and how many are left as the badge. A sold-out row is a blocked
 *   tile with a marker and "Sold out today" in words. Empty, the brothers'
 *   second line (`story.square.post.kecleon.2`).
 * - **Sell.** A tile per vault ITEM (`ImportTradeSchema` trades items only):
 *   the stack as the badge and what the brothers pay for one.
 *
 * The pane names the item and puts both prices side by side, then How many:
 * a `lib-game-stepper` bounded by the stock (buy) or the stack (sell), the
 * wire's cap (`MARKET_CONFIG.maxListingQty`) and, buying, the day's units of
 * one item (`MARKET_CONFIG.importUnitsPerItemPerDay`, doc 100 §4.7) and what
 * the Post wallet covers at this price. The Buy pane says that daily limit in
 * words before the press. The vault does not say how many were bought earlier
 * today, so a buy past the limit is the Post's `unit-cap` to refuse. Then the
 * total, and one Buy or Sell button that says the count and the total. While a good is under the cursor the
 * shell's step header (`store.summary`) says the same trade.
 *
 * The confirmation restates the count, the price each and the total, and
 * where the goods and the Poké go. A frozen account sees prices and no
 * trade; a sold-out row and a wallet short of one can not be bought, and the
 * pane says why.
 *
 * ## Keys
 *
 * Arrows, the d-pad and Tab move the grid's cursor; a press (click, tap,
 * Enter, Space, A) opens the pane with focus on How many (else the button).
 * Up/Down, PageUp/PageDown and Home/End are the stepper's, LT/RT step it by
 * its big step, and Enter goes on to the button, so a second, deliberate
 * press trades. Escape or B in the pane goes back to the tile.
 *
 * Windowed, so the frame does not scroll (`store.scroll` is `'none'`, doc 29
 * §7b).
 */
@Component({
    selector: 'app-trade-post-imports-counter',
    standalone: true,
    changeDetection: ChangeDetectionStrategy.OnPush,
    imports: [
        LibGameButtonDirective,
        LibGameStepperComponent,
        LibRovingToolbarDirective,
        LibRovingToolbarItemDirective,
        Grid,
        GridRow,
        GridCell,
        GridCellWidget,
        PmdIconGridDirective,
        PmdCursorRailComponent,
        PmdItemTileComponent,
        PmdItemTileFitDirective,
        PmdItemShelfComponent,
        PmdPagerDirective,
        ItemIconComponent,
    ],
    template: `
        <p class="note" role="note">{{ t('story.square.post.kecleon.1') }}</p>

        <!-- Which way: toggles, one tab stop. Selling reads the player's
             own vault, an account's, so a guest gets the stock alone. -->
        @if (signedIn()) {
        <div class="toolbar" libRovingToolbar [attr.aria-label]="t('story.market.imports.toolbar.label')">
            @for (option of modes; track option.value) {
            <button
                type="button"
                libGameBtn variant="secondary" class="toggle"
                libRovingToolbarItem
                [attr.aria-pressed]="mode() === option.value"
                (click)="setMode(option.value)">
                {{ t(option.key) }}
            </button>
            }
        </div>
        }

        <app-pmd-item-shelf class="imports-shelf" [detail]="detail()" (back)="returnToShelf()">
            <ul
                class="grid"
                ngGrid
                focusMode="roving"
                rowWrap="nowrap"
                colWrap="continuous"
                #goodsGrid="appPmdIconGrid"
                [appPmdIconGrid]="goods()"
                [appPmdItemTileFit]="goods().length"
                [ariaLabel]="t(mode() === 'buy' ? 'story.market.imports.grid.buy' : 'story.market.imports.grid.sell')">
                @for (gridRow of goodsGrid.rows(); track gridRow.index) {
                <li class="grid-row" ngGridRow [rowIndex]="gridRow.index">
                    @for (slot of gridRow.cells; track slot.item.key) {
                    @let good = slot.item;
                    <span class="cell" ngGridCell [colIndex]="slot.column">
                        <button
                            type="button"
                            class="icon"
                            appPmdItemTile
                            ngGridCellWidget
                            [name]="itemName(good.itemId)"
                            [iconId]="tileIcon(good)"
                            [glyph]="tileIcon(good) ? null : itemGlyph"
                            [qty]="blocked(good) ? null : good.qty"
                            [detail]="tileDetail(good)"
                            [detailTone]="blocked(good) ? 'note' : 'price'"
                            [mark]="blocked(good) ? soldOutMark : ''"
                            [tone]="blocked(good) ? 'blocked' : 'plain'"
                            [active]="slot.active"
                            [attr.aria-label]="cellLabel(good)"
                            (iconFailed)="iconFailed($event)"
                            (focus)="point(slot.index)"
                            (click)="openPanel(slot.index)">
                        </button>
                    </span>
                    }
                </li>
                } @empty {
                <li class="grid-row" ngGridRow>
                    <span class="cell empty" ngGridCell>{{
                        t(mode() === 'buy' ? 'story.square.post.kecleon.2' : 'story.market.imports.sell.empty')
                    }}</span>
                </li>
                }
            </ul>
            <!-- The shelf's one pager; none while it fits on one page. -->
            <app-pmd-cursor-rail [list]="goodsGrid" [hideSingle]="true" />

            <ng-container ngProjectAs="[pmdShelfArt]">
                @if (selected(); as good) {
                @if (tileIcon(good); as id) {
                <app-item-icon class="art" [itemId]="id" (failed)="iconFailed(id)" />
                } @else {
                {{ itemGlyph }}
                }
                }
            </ng-container>
            <!-- The prices, How many, the total and the one move. A page
                 owner (appPmdPager): while focus is in here LT/RT step the
                 number by its big step and never turn the shelf behind it. -->
            <div
                class="trade"
                pmdShelfActions
                appPmdPager
                (pmdPageTurn)="nudge($event)">
                @if (selected(); as good) {
                <dl class="prices">
                    <div class="price" [class.this-way]="mode() === 'buy'">
                        <dt>{{ t('story.market.imports.prices.ask') }}</dt>
                        <dd>{{ priceEach(good.ask) }}</dd>
                    </div>
                    <div class="price" [class.this-way]="mode() === 'sell'">
                        <dt>{{ t('story.market.imports.prices.bid') }}</dt>
                        <dd>{{ priceEach(good.bid) }}</dd>
                    </div>
                </dl>
                @if (dayLimit(); as limit) {
                <p class="day-limit" [id]="limitId">{{ limit }}</p>
                }
                @if (canTrade()) {
                @if (bound().max > 1) {
                <div class="step">
                    <span class="step-label" aria-hidden="true">{{ t('story.market.list.qty.label') }}</span>
                    <lib-game-stepper
                        #qtyStepper
                        class="qty"
                        [value]="pickQty()"
                        (valueChange)="setQty($event)"
                        [min]="1"
                        [max]="bound().max"
                        [bigStep]="qtyBigStep"
                        [label]="t('story.market.list.qty.label')"
                        [decreaseLabel]="t('story.market.list.qty.less')"
                        [increaseLabel]="t('story.market.list.qty.more')"
                        [valueText]="qtyText"
                        [spinbuttonAttrs]="spinbuttonAttrs"
                        (keydown)="onQtyKeydown($event)" />
                </div>
                }
                <p class="total" [id]="totalId">{{ totalLine() }}</p>
                <button
                    type="button"
                    libGameBtn variant="secondary" class="action trade-button"
                    [attr.aria-label]="tradeAria()"
                    [attr.aria-describedby]="tradeDescribedBy()"
                    (click)="trade()">
                    {{ tradeLabel() }}
                </button>
                }
                }
            </div>
        </app-pmd-item-shelf>
    `,
    styleUrl: '../trade-post-counter.scss',
    styles: [
        `
            .toolbar {
                display: flex;
                flex: 0 0 auto;
                flex-wrap: wrap;
                gap: var(--ui-space-2, 4px);
                margin-bottom: var(--ui-space-2, 4px);
            }

            .toggle {
                font-size: max(var(--ui-text-floor, 0px), calc(11px * var(--ui-font-scale, 1)));
                /* Stated: screen space re-resolves and re-rounds 'normal' at
                   every used font size. */
                line-height: 1;
                padding: var(--ui-space-3, 6px) var(--ui-space-4, 8px);
            }

            /* The gap between tiles, the one the tile fit counts with. */
            .imports-shelf {
                --pmd-icon-gap: var(--ui-space-2, 4px);
            }

            /* No flex or overflow here: PmdIconGridDirective host-binds
               them, so the measured box is what the shelf had left. */
            .grid {
                list-style: none;
                margin: 0;
                padding: 0;
                display: flex;
                flex-direction: column;
                row-gap: var(--pmd-icon-gap);
            }

            /* Never wraps: a wrapped row is a row of another height, which
               desynchronizes the measured window (doc 29 §6.1). */
            .grid-row {
                display: flex;
                flex-wrap: nowrap;
                column-gap: var(--pmd-icon-gap);
                flex: 0 0 auto;
                margin-inline-start: var(--pmd-icon-inset, 0);
            }

            /* Only the tile's wrapper: the tile is a FIXED box the fit
               directive sizes, and the ring clearance belongs to the button
               inside it. */
            .cell {
                display: block;
                flex: 0 0 auto;
                box-sizing: border-box;
                padding: 0;
            }

            /* The empty cell holds no widget, so it IS the focus target and
               keeps the clearance floor. */
            .cell.empty {
                flex: 1 1 auto;
                padding: var(--lib-game-ring-clearance);
                color: rgba(255, 255, 255, 0.75);
                font-size: max(var(--ui-text-floor, 0px), calc(11px * var(--ui-font-scale, 1)));
                line-height: 1.3;
            }

            .art {
                width: 100%;
                height: 100%;
            }

            /* The prices, How many, the total, the move: one step a line. */
            .trade {
                display: flex;
                flex-direction: column;
                align-items: flex-start;
                gap: var(--ui-space-3, 6px);
                width: 100%;
            }

            /* Both prices side by side, the one this trade pays in gold. */
            .prices {
                display: flex;
                flex-wrap: wrap;
                gap: var(--ui-space-2, 4px) var(--ui-space-5, 10px);
                margin: 0;
            }

            .price {
                display: flex;
                flex-direction: column;
                gap: var(--ui-space-1, 2px);
            }

            .price dt {
                font-size: max(var(--ui-text-floor, 0px), calc(10px * var(--ui-font-scale, 1)));
                line-height: 1.2;
                color: var(--pmd-info);
            }

            .price dd {
                margin: 0;
                font-size: max(var(--ui-text-floor, 0px), calc(12px * var(--ui-font-scale, 1)));
                line-height: 1.2;
            }

            .price.this-way dd {
                color: var(--pmd-gold-bright, #ffd54f);
            }

            .step {
                display: flex;
                flex-wrap: wrap;
                align-items: center;
                gap: var(--ui-space-2, 4px) var(--ui-space-3, 6px);
            }

            .step-label {
                flex-basis: 100%;
                font-size: max(var(--ui-text-floor, 0px), calc(11px * var(--ui-font-scale, 1)));
                line-height: 1.2;
                color: var(--pmd-info);
            }

            .trade lib-game-stepper {
                font-size: calc(12px * var(--ui-font-scale, 1));
            }

            .day-limit {
                margin: 0;
                font-size: max(var(--ui-text-floor, 0px), calc(11px * var(--ui-font-scale, 1)));
                line-height: 1.3;
                color: var(--pmd-info);
            }

            .total {
                margin: 0;
                font-size: max(var(--ui-text-floor, 0px), calc(10px * var(--ui-font-scale, 1)));
                line-height: 1.3;
                color: var(--pmd-gold-bright, #ffd54f);
            }

            .action {
                font-size: max(var(--ui-text-floor, 0px), calc(11px * var(--ui-font-scale, 1)));
                line-height: 1;
                padding: var(--ui-space-3, 6px) var(--ui-space-5, 10px);
            }
        `,
    ],
})
export class ImportsCounterComponent {
    protected readonly store = inject(TradePostStore);
    private readonly dialogService = inject(DialogService);
    private readonly state = inject(ImportsCounterState);
    private readonly market = this.store.market;
    private readonly injector = inject(Injector);
    private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
    private readonly destroyRef = inject(DestroyRef);

    protected readonly modes = MODES;
    protected readonly soldOutMark = SOLD_OUT_MARK;
    protected readonly itemGlyph = TRADE_SUMMARY_ITEM_GLYPH;
    protected readonly qtyBigStep = MARKET.importQtyBigStep;
    /** The dialog walk leaves Up/Down to the number (`DialogService`'s arrow owners). */
    protected readonly spinbuttonAttrs = {
        'data-pmd-arrow-owner': true,
        'aria-keyshortcuts': 'PageUp PageDown Home End',
    } as const;

    private static nextId = 0;
    private readonly instance = ImportsCounterComponent.nextId++;
    protected readonly totalId = `pmd-imports-total-${this.instance}`;
    protected readonly limitId = `pmd-imports-limit-${this.instance}`;

    protected readonly signedIn = this.store.signedIn;
    protected readonly frozen = this.store.frozen;
    protected readonly offers = this.state.offers;
    protected readonly mode = this.state.mode;

    /** Item ids whose every icon link failed: they draw the parcel instead. */
    private readonly brokenIcons = signal(new Set<string>());
    /** A trade is still landing: a second press waits for it. */
    private acting = false;
    /**
     * How the last trade of exactly this good, way and amount went, so the
     * step header keeps saying it until the player changes something.
     */
    private readonly result = signal<{ signature: string; ok: boolean } | null>(null);

    private readonly goodsGrid = viewChild<PmdIconGridDirective<ImportGood>>('goodsGrid');
    private readonly qtyStepper = viewChild<LibGameStepperComponent>('qtyStepper');

    /** The day's stock, as tiles. */
    protected readonly stock = computed<ImportGood[]>(() =>
        this.offers().map(offer => ({
            key: `buy:${offer.itemId}`,
            itemId: offer.itemId,
            qty: offer.qtyLeft,
            ask: offer.price,
            bid: offer.buyback,
        })),
    );

    /**
     * The vault's items (`ImportTradeSchema` trades items only), each with
     * what the brothers pay: today's stock row's own buyback when the item
     * is on the stall, else the contract's `importBidFor`, the arithmetic
     * the Post itself prices a sale with.
     */
    protected readonly sellable = computed<ImportGood[]>(() => {
        const stocked = new Map(this.offers().map(offer => [offer.itemId, offer]));
        // The Post refuses a sale of what it no longer trades: withdrawing it is what is left.
        return this.store.vaultItems().filter(({ itemId }) => tradeRuleFor(itemId)?.vaultEligible !== false).map(item => {
            const offer = stocked.get(item.itemId);
            const rule = tradeRuleFor(item.itemId);
            return {
                key: `sell:${item.id}`,
                itemId: item.itemId,
                qty: item.qty,
                ask: offer?.price ?? (rule ? importAskFor(rule) : null),
                bid: offer?.buyback ?? (rule ? importBidFor(rule) : null),
            };
        });
    });

    /** The shelf showing: a guest only ever has the stock. */
    protected readonly goods = computed(() =>
        this.mode() === 'sell' && this.signedIn() ? this.sellable() : this.stock(),
    );

    private cursorSignal() {
        return this.mode() === 'sell' ? this.state.sellCursor : this.state.buyCursor;
    }

    protected readonly selected = computed<ImportGood | null>(() => {
        const rows = this.goods();
        return rows[Math.min(this.cursorSignal()(), rows.length - 1)] ?? null;
    });

    /** What this trade's side of the counter costs or pays for one. */
    private readonly unitPrice = computed(() => {
        const good = this.selected();
        if (!good) return null;
        return this.mode() === 'buy' ? good.ask : good.bid;
    });

    /**
     * The most one trade may move. Buying: the day's stock, the day's units
     * of one item, the wire's cap, and the Post wallet over the price, once
     * the Post has said what the wallet holds. Selling: the stack and the
     * wire's cap.
     */
    protected readonly bound = computed<QtyBound>(() => {
        const good = this.selected();
        if (!good) return { max: 0, byWallet: false, byCap: false };
        const buying = this.mode() === 'buy';
        const cap = MARKET_CONFIG.maxListingQty;
        const supply = Math.min(good.qty, cap, buying ? MARKET_CONFIG.importUnitsPerItemPerDay : cap);
        // Buying, the pane says the day's limit instead (`dayLimit`).
        const byCap = !buying && good.qty > cap;
        const price = this.unitPrice();
        const wallet = this.store.postWallet();
        if (buying && price !== null && price > 0 && wallet !== null) {
            const affordable = Math.floor(wallet / price);
            if (affordable < supply) return { max: affordable, byWallet: true, byCap: false };
        }
        return { max: supply, byWallet: false, byCap };
    });

    /** How many, held inside what the good allows now (a refresh may have shrunk it). */
    protected readonly pickQty = computed(() => {
        const good = this.selected();
        const picked = this.state.picked();
        const max = Math.max(1, this.bound().max);
        if (!good) return 1;
        return clamp(picked?.key === good.key ? picked.qty : 1, 1, max);
    });

    protected readonly total = computed(() => (this.unitPrice() ?? 0) * this.pickQty());

    /** Why the good under the cursor can not be traded, in words; '' when it can. */
    private readonly refusal = computed(() => {
        const good = this.selected();
        if (!good || !this.signedIn()) return '';
        if (this.frozen()) return this.t('story.market.detail.frozen');
        if (this.blocked(good)) return this.t('story.market.imports.soldout');
        if (this.unitPrice() === null) return this.t('story.market.imports.sell.unpriced');
        if (this.bound().max < 1) {
            return this.t('story.market.imports.short', {
                wallet: this.store.postWallet() ?? 0,
                price: this.unitPrice() ?? 0,
            });
        }
        return '';
    });

    /** Signed in, not frozen, in stock, priced, and at least one affordable. */
    protected readonly canTrade = computed(
        () => this.signedIn() && !!this.selected() && this.refusal() === '',
    );

    /**
     * How many of one item the brothers sell an account in a day, in words;
     * '' on the Sell shelf and wherever there is no Buy to press.
     */
    protected readonly dayLimit = computed(() =>
        this.mode() === 'buy' && this.canTrade()
            ? this.t('story.market.imports.day-limit', { max: MARKET_CONFIG.importUnitsPerItemPerDay })
            : '',
    );

    /** What describes the Buy or Sell button: the total and, buying, the day's limit. */
    protected readonly tradeDescribedBy = computed(() =>
        this.dayLimit() ? `${this.totalId} ${this.limitId}` : this.totalId,
    );

    protected readonly detail = computed<ItemShelfDetail | null>(() => {
        const good = this.selected();
        if (!good) return null;
        const name = this.itemName(good.itemId);
        const parts = [
            this.mode() === 'buy'
                ? this.blocked(good)
                    ? ''
                    : this.t('story.market.imports.detail.stock', { count: good.qty })
                : this.t('story.market.imports.detail.held', { count: good.qty }),
        ];
        const refusal = this.refusal();
        if (refusal) parts.push(refusal);
        else if (this.canTrade() && this.bound().byWallet) {
            parts.push(this.t('story.market.imports.detail.affords', { count: this.bound().max }));
        } else if (this.canTrade() && this.bound().byCap) {
            parts.push(this.t('story.market.imports.detail.cap', { max: this.bound().max }));
        }
        return {
            label: this.t('story.market.detail.label', { good: name }),
            title: name,
            sub: parts.filter(Boolean).join(' '),
            description: describeItem(good.itemId),
            itemId: good.itemId,
        };
    });

    protected readonly qtyText: LibGameStepperValueText = (count, { max }) =>
        this.t('story.market.list.qty.valuetext', { count, max: max ?? count });

    protected readonly totalLine = computed(() =>
        this.t(this.mode() === 'buy' ? 'story.market.imports.total.buy' : 'story.market.imports.total.sell', {
            total: this.total(),
        }),
    );

    protected readonly tradeLabel = computed(() =>
        this.t(this.mode() === 'buy' ? 'story.market.imports.buy.button' : 'story.market.imports.sell.button', {
            count: this.pickQty(),
            total: this.total(),
        }),
    );

    protected readonly tradeAria = computed(() => {
        const good = this.selected();
        if (!good) return '';
        return this.t(this.mode() === 'buy' ? 'story.market.imports.buy.aria' : 'story.market.imports.sell.aria', {
            good: this.goodLabel(good, this.pickQty()),
            total: this.total(),
        });
    });

    /** The step header: what the trade under the cursor gives and gets. */
    private readonly summary = computed<TradePostSummary | null>(() => {
        const good = this.selected();
        if (!good || !this.canTrade()) return null;
        const qty = this.pickQty();
        const total = this.total();
        const result = this.result();
        const buying = this.mode() === 'buy';
        const status: TradeSummaryStatus =
            result?.signature !== this.signature(good, qty)
                ? { text: this.t('story.market.summary.review'), tone: 'waiting' }
                : result.ok
                  ? { text: this.t(buying ? 'story.market.summary.bought' : 'story.market.summary.sold'), tone: 'done' }
                  : {
                        text: this.t(buying ? 'story.market.summary.refused' : 'story.market.summary.notSold'),
                        tone: 'refused',
                    };
        const item = { kind: 'item' as const, itemId: good.itemId, qty };
        return buying
            ? {
                  give: [{ kind: 'count', label: this.t('story.market.summary.give', { total }) }],
                  get: [item, { kind: 'count', label: this.t('story.market.summary.intoVault') }],
                  with: this.t('story.market.summary.kecleon'),
                  status,
              }
            : {
                  give: [item, { kind: 'count', label: this.t('story.market.summary.fromVault') }],
                  get: [{ kind: 'count', label: this.t('story.market.summary.intoWallet', { total }) }],
                  with: this.t('story.market.summary.kecleon'),
                  status,
              };
    });

    private readonly load: CounterLoader = async current => {
        const [stall, vault] = await Promise.all([this.market.imports(), this.market.vault()]);
        if (!current()) return false;
        // A failed import read returns an empty local fallback, not
        // authoritative stock. Keep the last offers (and cursor) while
        // the delayed-courier notice is shown; only the server can
        // tell us the stall is actually empty.
        if (stall.source === 'server' || stall.data.rows.length > 0) {
            this.offers.set(stall.data.rows);
        }
        this.store.applyVault(vault.data);
        this.store.source.set(stall.source === 'server' ? vault.source : stall.source);
        return true;
    };

    constructor() {
        this.store.scroll.set('none');
        void this.store.attach(this.load);
        // The step header follows the cursor, the way and the number.
        effect(() => this.store.summary.set(this.summary()));
        this.destroyRef.onDestroy(() => {
            this.store.detach(this.load);
            this.store.summary.set(null);
        });
    }

    protected t(key: string, params?: Record<string, string | number>): string {
        return this.store.t(key, params);
    }

    // ─── labels ───

    protected itemName(itemId: string): string {
        return itemName(this.store.labels, itemId);
    }

    /** A stock row with none left today. The sell shelf has no such tile. */
    protected blocked(good: ImportGood): boolean {
        return this.mode() === 'buy' && good.qty === 0;
    }

    protected tileIcon(good: ImportGood): string | null {
        return hasItemIcon(good.itemId) && !this.brokenIcons().has(good.itemId) ? good.itemId : null;
    }

    protected iconFailed(itemId: string): void {
        this.brokenIcons.update(ids => new Set(ids).add(itemId));
    }

    /** The tile's line: the price this way in gold, or "Sold out today" in words. */
    protected tileDetail(good: ImportGood): string {
        if (this.blocked(good)) return this.t('story.market.imports.soldout');
        const price = this.mode() === 'buy' ? good.ask : good.bid;
        if (price === null) return '';
        return this.t(this.mode() === 'buy' ? 'story.market.imports.tile.ask' : 'story.market.imports.tile.bid', {
            price,
        });
    }

    /** What a focused tile announces: the item, the price, and how many. */
    protected cellLabel(good: ImportGood): string {
        const name = this.itemName(good.itemId);
        if (this.mode() === 'sell') {
            return good.bid === null
                ? this.t('story.market.imports.cell.unpriced', { good: name, count: good.qty })
                : this.t('story.market.imports.cell.sell', { good: name, count: good.qty, price: good.bid });
        }
        return this.blocked(good)
            ? this.t('story.market.imports.cell.soldout', { good: name, price: good.ask ?? 0 })
            : this.t('story.market.imports.cell.buy', { good: name, price: good.ask ?? 0, count: good.qty });
    }

    /** "12 P each", or a dash when the brothers name no price. */
    protected priceEach(price: number | null): string {
        return price === null ? '—' : this.t('story.market.imports.prices.each', { price });
    }

    /** The good as a trade of `qty` names it: "Oran Berry ×3". */
    private goodLabel(good: ImportGood, qty: number): string {
        return this.t('story.market.good.item', { name: this.itemName(good.itemId), qty });
    }

    private signature(good: ImportGood, qty: number): string {
        return `${good.key}:${qty}`;
    }

    // ─── the mode, the cursor and the pane ───

    protected setMode(mode: ImportsMode): void {
        if (mode === this.mode()) return;
        this.mode.set(mode);
    }

    /** Every way of reaching a cell ends here, so one cursor serves all of them. */
    protected point(index: number): void {
        this.cursorSignal().set(index);
        this.goodsGrid()?.pointTo(index);
    }

    /**
     * A cell was pressed: select it, and put focus on the pane's first
     * control. A good with nothing to do (sold out, frozen, a wallet short of
     * one) keeps focus on its cell; the pane says why. In the READ phase, for
     * the shop's reason: ngGrid puts focus back on its active cell in an
     * afterRenderEffect of the same render.
     */
    protected openPanel(index: number): void {
        this.point(index);
        afterNextRender({ read: () => this.focusPane() }, { injector: this.injector });
    }

    private focusPane(): void {
        const pane = this.host.nativeElement.querySelector('.panel-actions');
        const target =
            pane?.querySelector<HTMLElement>('lib-game-stepper [role="spinbutton"]') ??
            pane?.querySelector<HTMLElement>('button.action');
        target?.focus();
    }

    /** Focus back on the cursor's cell: Escape from the pane, or after a trade. */
    protected returnToShelf(): void {
        const index = this.cursorSignal()();
        afterNextRender(() => this.goodsGrid()?.restoreCursor(index), { injector: this.injector });
    }

    private panelHoldsFocus(): boolean {
        const active = this.host.nativeElement.ownerDocument.activeElement;
        return !!active && !!this.host.nativeElement.querySelector('.panel')?.contains(active);
    }

    // ─── how many ───

    protected setQty(qty: number): void {
        const good = this.selected();
        if (good) this.state.picked.set({ key: good.key, qty });
    }

    /** Enter on How many (the stepper has read the number) goes on to the button. */
    protected onQtyKeydown(event: KeyboardEvent): void {
        if (event.key !== 'Enter') return;
        event.preventDefault();
        this.host.nativeElement.querySelector<HTMLButtonElement>('.trade button.trade-button')?.focus();
    }

    /** LT/RT (and the dialog's page keys) in the pane: How many, by its big step. */
    protected nudge(direction: 1 | -1): void {
        this.qtyStepper()?.stepBy(direction * this.qtyBigStep);
    }

    // ─── the trade ───

    /** Buy or sell the good under the cursor, as many as How many says. */
    protected async trade(): Promise<void> {
        const good = this.selected();
        const price = this.unitPrice();
        if (this.acting || !good || price === null || !this.canTrade()) return;
        this.acting = true;
        const buying = this.mode() === 'buy';
        const fromPanel = this.panelHoldsFocus();
        try {
            const qty = clamp(this.pickQty(), 1, this.bound().max);
            const total = price * qty;
            const label = this.goodLabel(good, qty);
            if (!(await this.confirmTrade(buying, label, price, total))) return;
            const signature = this.signature(good, qty);
            const vault = buying
                ? await this.market.buyImport(good.itemId, qty)
                : await this.market.sellImport(good.itemId, qty);
            if (vault) this.store.applyVault(vault);
            this.result.set({ signature, ok: vault !== null });
            this.store.notice.set(
                vault
                    ? buying
                        ? this.t('story.market.imports.buy.ok', { good: label })
                        : this.t('story.market.imports.sell.ok', { good: label, total })
                    : this.store.failLine('story.market.imports.fail'),
            );
            await this.store.afterWrite();
        } finally {
            this.acting = false;
            if (fromPanel && !this.destroyRef.destroyed) this.returnToShelf();
        }
    }

    /**
     * Asks first, restating the count, the price each, the total and where
     * the goods and the Poké go. Buying, it says what the wallet keeps (or
     * that the Post has not said what it holds).
     */
    private confirmTrade(buying: boolean, good: string, price: number, total: number): Promise<boolean> {
        const wallet = this.store.postWallet();
        const body = buying
            ? wallet === null
                ? this.t('story.market.imports.buy.confirm.unknown', { good, price, total })
                : this.t('story.market.imports.buy.confirm.total', { good, price, total, after: wallet - total })
            : this.t('story.market.imports.sell.confirm.total', { good, price, total });
        return this.dialogService.confirm({
            title: this.t(buying ? 'story.market.imports.buy.confirm.title' : 'story.market.imports.sell.confirm.title'),
            body,
            confirmLabel: this.t(buying ? 'story.market.action.buy' : 'story.market.action.sell'),
            cancelLabel: this.t('story.market.action.dismiss'),
            defaultTo: 'cancel',
        });
    }
}
