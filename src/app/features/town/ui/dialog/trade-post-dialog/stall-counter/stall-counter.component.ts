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
    untracked,
    viewChild,
} from '@angular/core';
import { Grid, GridCell, GridCellWidget, GridRow } from '@angular/aria/grid';
import {
    LibGameButtonDirective,
    LibGameStepperComponent,
    LibRovingToolbarDirective,
    LibRovingToolbarItemDirective,
} from '@singularity/ngx-ui';
import type { LibGameStepperCorrection, LibGameStepperValueText } from '@singularity/ngx-ui';
import {
    MARKET_CONFIG,
    POKEMON_PRICE_BOUNDS,
    importAskFor,
    listingFeeFor,
    priceBoundsFor,
    saleTaxFor,
    tradeRuleFor,
} from '@singularity/pmd-contracts';
import type { Listing } from '@singularity/pmd-contracts';
import { DialogService } from '../../../../../../core/services/dialog/dialog.service';
import { PmdCursorRailComponent } from '../../../../../../shared/components/cursor-list/pmd-cursor-rail.component';
import { PmdIconGridDirective } from '../../../../../../shared/components/cursor-list/pmd-icon-grid.directive';
import { PmdPagerDirective } from '../../../../../../shared/components/cursor-list/pmd-pager.directive';
import { ItemIconComponent } from '../../../../../../shared/components/item-icon/item-icon.component';
import { PmdItemTileComponent } from '../../../../../../shared/components/item-icon/item-tile.component';
import { PmdItemTileFitDirective } from '../../../../../../shared/components/item-icon/item-tile-fit.directive';
import { PmdItemShelfComponent } from '../../../../../../shared/components/item-icon/item-shelf.component';
import type { ItemShelfDetail } from '../../../../../../shared/components/item-icon/item-shelf.component';
import { PokemonIconComponent } from '../../../../../../shared/components/pokemon-icon/pokemon-icon.component';
import { SpeciesArtCache } from '../../../../../../shared/components/species-art-note/species-art-cache';
import type { TradeSummaryStatus } from '../../../../../../shared/components/trade-summary/trade-summary.component';
import { TRADE_SUMMARY_ITEM_GLYPH } from '../../../../../../shared/components/trade-summary/trade-summary.component';
import { MARKET } from '../../../../../../shared/config/balance.config';
import { describeItem } from '../../../../../../shared/config/item-registry';
import { hasItemIcon } from '../../../../../../shared/lib/items/item-icon';
import { PortraitLoaderService } from '../../../../../../shared/lib/portraits/portrait-loader.service';
import { portraitOf } from '../../../../../../shared/lib/portraits/species-portrait';
import { clamp } from '../../../../../../shared/lib/util/clamp';
import { TradePostStore } from '../trade-post-store';
import type { CounterLoader, VaultPick } from '../trade-post-store';
import { itemName, listingLabel, pickLabel, statusLabel } from '../trade-post-labels';

/** What the counter shows: the stall's listings, or the Vault goods to list. */
export type StallMode = 'listings' | 'new';

/** The two modes, as literals so validate:story-keys can see every label key. */
const MODES: readonly { value: StallMode; key: string }[] = [
    { value: 'listings', key: 'story.market.list.listings' },
    { value: 'new', key: 'story.market.stall.mode.new' },
];

/**
 * The marker over a tile's art for a listing that is no longer for sale,
 * beside the dimmed tile and the status in its label (WCAG 1.4.1).
 */
const CLOSED_MARKS: Readonly<Record<string, string>> = {
    sold: '✕',
    cancelled: '✕',
    expired: '⌛',
};

/** The words of a typed price the stepper had to correct, one key per reason. */
const CORRECTION_KEYS: Readonly<Record<LibGameStepperCorrection['reason'], string>> = {
    invalid: 'story.market.list.price.correct.invalid',
    below: 'story.market.list.price.correct.below',
    above: 'story.market.list.price.correct.above',
};

/** A price the form is filled in with, and what it comes to. */
interface ListingQuote {
    readonly qty: number;
    readonly priceEach: number;
    readonly total: number;
    readonly fee: number;
    readonly tax: number;
    readonly net: number;
}

let nextId = 0;

/**
 * What the Sell counter keeps between visits to its tab: the stall's
 * listings (shown until the refresh lands), which shelf is showing, where
 * each cursor stood and the half-filled listing form. The shell provides it.
 */
@Injectable()
export class StallCounterState {
    readonly myListings = signal<Listing[]>([]);
    readonly mode = signal<StallMode>('listings');
    readonly listingCursor = signal(0);
    readonly pickCursor = signal(0);
    /** The Vault good the form below was filled in for. */
    readonly formKey = signal<string | null>(null);
    readonly price = signal(0);
    readonly qty = signal(1);
}

/**
 * The Sell counter, "Your stall" (doc 24 §5, §7): what the team has on the
 * Market, and the Vault goods it may list, in clear steps.
 *
 * ## Layout: the shop's shelf, one at a time
 *
 * A meter says how many stall slots are in use (and, when the stall is
 * full, a note says what to do about it). Beside it, on the same line where
 * the pane is wide enough, two `libGameBtn` toggles with `aria-pressed` in a
 * `libRovingToolbar` choose the shelf: Your listings, or List something new.
 * One shelf at a time, because a 390px phone held upright already puts the
 * shelf's pane under its grid, and two of them would leave each a strip.
 *
 * ## Room for the shelf
 *
 * Every 16:9 screen gives the pane ~331 authored px of height. At 1920x1080
 * the pick shelf got one row of tiles, two stacks a page ("Page 1 / 2" for
 * four), and the pane beside it cut its description off at its foot, under
 * the subtitle, four 73.6 px step-header cards, the meter's own line and the
 * toolbar (operator, 2026-11-23). Now the meter shares the toolbar's line,
 * and the shell, on a landscape window, makes the step header compact and
 * folds the subtitle while it is up. The shelf gains 61.7 px at 1080p: two
 * rows of two, and a pane tall enough for its description. At 1280x720 it
 * gains 42 (the subtitle was folded there already): one full row and a pane
 * 42 px taller. `stall-shelf-room.spec.ts` holds the arithmetic. The
 * footer under the shelf, the Post's live region, takes no height while it
 * has nothing to say (the shell's `footerQuiet`), so at 1080p the shelf and
 * the pane also get the ~95 CSS px band it held, and How many and the
 * asking price fit the pane without a scroll (see the Market's "Room for
 * the shelf").
 *
 * Each shelf is `app-pmd-item-shelf`, the Kecleon counters' layout: an
 * `appPmdIconGrid` + `appPmdItemTileFit` grid of item tiles with its rail,
 * and the detail pane beside it (under it on a portrait phone). The rail is
 * the shelf's one pager, and there is none while the shelf fits on one page
 * (`hideSingle`): "Page 1 / 1" turns nothing.
 *
 * - **Your listings.** A tile per listing, its status in words (For sale,
 *   Sold, Taken down, Expired) and its expiry date under the name; a closed
 *   one is a blocked tile with a marker. The pane shows the listing and, for
 *   one still for sale, Take down, whose confirmation says what goes back to
 *   the Vault.
 * - **List something new.** A tile per Vault good. Its pane is the form,
 *   one step a line: How many (a `lib-game-stepper` bounded by the stack and
 *   `MARKET_CONFIG.maxListingQty`), the Asking price each (an editable
 *   `lib-game-stepper` bounded by `priceBoundsFor`, which corrects a typed
 *   price out loud and never clamps it silently), "Use Kecleon's price" when
 *   the good has a trade rule, the listing fee (`listingFeeFor`) and what the
 *   seller receives if it sells (less `saleTaxFor`), then List. While the
 *   form is up the shell's step header (`store.summary`) says the same:
 *   give the good and the fee, get the Poké when it sells, with anyone at
 *   the Market, "Review". The confirmation restates all of it, with the
 *   date the listing expires.
 *
 * ## Keys
 *
 * Arrows, the d-pad and Tab move a grid's cursor; a press (click, tap,
 * Enter, Space, A) opens the pane with focus on its first control (How
 * many, else the price, else Take down). In the form, Up/Down,
 * PageUp/PageDown and Home/End are the stepper's; LT/RT step the focused
 * number by its big step; Enter goes on to the next step (How many → price
 * → List). Escape or B in the pane goes back to the tile.
 *
 * Windowed, so the frame does not scroll (`store.scroll` is `'none'`, doc 29
 * §7b).
 */
@Component({
    selector: 'app-trade-post-stall-counter',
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
        PokemonIconComponent,
    ],
    template: `
        <!-- One bar: the stall's size as a meter (the words, and one pip a
             slot), then the toolbar on the same line where the width allows
             (every landscape window), so the shelf under it keeps the line
             the meter took. The full note, when there is one, takes a line
             of its own between them, in reading order. -->
        <div class="stall-bar">
            <div
                class="slots"
                role="meter"
                aria-valuemin="0"
                [attr.aria-valuenow]="openListings().length"
                [attr.aria-valuemax]="stallCap()"
                [attr.aria-valuetext]="slotsText()"
                [attr.aria-label]="t('story.market.stall.slots.label')">
                <span class="slots-text" aria-hidden="true">{{ slotsText() }}</span>
                <span class="pips" aria-hidden="true">
                    @for (slot of slotPips(); track $index) {
                    <span class="pip" [class.used]="slot"></span>
                    }
                </span>
            </div>
            @if (full()) {
            <p class="full" role="note">{{ t('story.market.stall.full') }}</p>
            }

            <!-- Which shelf: toggles, one tab stop. -->
            <div class="toolbar" libRovingToolbar [attr.aria-label]="t('story.market.stall.toolbar.label')">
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
        </div>

        @if (mode() === 'listings') {
        <app-pmd-item-shelf class="stall-shelf" [detail]="listingDetail()" (back)="returnToShelf()">
            <ul
                class="grid"
                ngGrid
                focusMode="roving"
                rowWrap="nowrap"
                colWrap="continuous"
                #listingGrid="appPmdIconGrid"
                [appPmdIconGrid]="myListings()"
                [appPmdItemTileFit]="myListings().length"
                [ariaLabel]="t('story.market.list.listings')">
                @for (gridRow of listingGrid.rows(); track gridRow.index) {
                <li class="grid-row" ngGridRow [rowIndex]="gridRow.index">
                    @for (slot of gridRow.cells; track slot.item.id) {
                    @let listing = slot.item;
                    <span class="cell" ngGridCell [colIndex]="slot.column">
                        <button
                            type="button"
                            class="icon"
                            appPmdItemTile
                            ngGridCellWidget
                            [name]="listingName(listing)"
                            [iconId]="listingIcon(listing)"
                            [glyph]="listingGlyph(listing)"
                            [qty]="listing.kind === 'item' ? listing.qty : null"
                            [detail]="listingState(listing)"
                            detailTone="note"
                            [mark]="closedMark(listing)"
                            [tone]="listing.status === 'active' ? 'plain' : 'blocked'"
                            [active]="slot.active"
                            [attr.aria-label]="listingCellLabel(listing)"
                            (iconFailed)="iconFailed($event)"
                            (focus)="point(slot.index)"
                            (click)="openPanel(slot.index)">
                            @if (listing.kind === 'pokemon' && listing.pokemon) {
                            <app-pokemon-icon
                                class="art"
                                [portraitUrl]="art.url(portraitOf(listing.pokemon)) ?? undefined"
                                [shiny]="listing.pokemon.shiny" />
                            }
                        </button>
                    </span>
                    }
                </li>
                } @empty {
                <li class="grid-row" ngGridRow>
                    <span class="cell empty" ngGridCell>{{ t('story.market.empty.stall') }}</span>
                </li>
                }
            </ul>
            <app-pmd-cursor-rail [list]="listingGrid" [hideSingle]="true" />

            <ng-container ngProjectAs="[pmdShelfArt]">
                @if (selectedListing(); as row) {
                @if (row.kind === 'pokemon' && row.pokemon) {
                <app-pokemon-icon class="art" [portraitUrl]="art.url(portraitOf(row.pokemon)) ?? undefined" [shiny]="row.pokemon.shiny" />
                } @else if (listingIcon(row); as id) {
                <app-item-icon class="art" [itemId]="id" (failed)="iconFailed(id)" />
                } @else {
                {{ listingGlyph(row) }}
                }
                }
            </ng-container>
            <ng-container ngProjectAs="[pmdShelfActions]">
                <!-- Only a listing still for sale can be taken down; the
                     pane's facts say what became of the others. -->
                @if (selectedListing(); as row) { @if (row.status === 'active') {
                <button
                    type="button"
                    libGameBtn variant="secondary" class="action take-down"
                    [attr.aria-label]="t('story.market.cancel.action', { good: listingLabel(row) })"
                    (click)="cancelListing(row)">
                    {{ t('story.market.action.cancel') }}
                </button>
                } }
            </ng-container>
        </app-pmd-item-shelf>
        } @else {
        <app-pmd-item-shelf class="stall-shelf" [detail]="pickDetail()" (back)="returnToShelf()">
            <ul
                class="grid"
                ngGrid
                focusMode="roving"
                rowWrap="nowrap"
                colWrap="continuous"
                #pickGrid="appPmdIconGrid"
                [appPmdIconGrid]="vaultPicks()"
                [appPmdItemTileFit]="vaultPicks().length"
                [ariaLabel]="t('story.market.stall.grid.picks')">
                @for (gridRow of pickGrid.rows(); track gridRow.index) {
                <li class="grid-row" ngGridRow [rowIndex]="gridRow.index">
                    @for (slot of gridRow.cells; track slot.item.key) {
                    @let pick = slot.item;
                    <span class="cell" ngGridCell [colIndex]="slot.column">
                        <button
                            type="button"
                            class="icon"
                            appPmdItemTile
                            ngGridCellWidget
                            [name]="pickName(pick)"
                            [iconId]="pickIcon(pick)"
                            [glyph]="pickGlyph(pick)"
                            [qty]="pick.kind === 'item' ? pick.qty : null"
                            [detail]="pickTileDetail(pick)"
                            detailTone="note"
                            [active]="slot.active"
                            [attr.aria-label]="pickCellLabel(pick)"
                            (iconFailed)="iconFailed($event)"
                            (focus)="point(slot.index)"
                            (click)="openPanel(slot.index)">
                            @if (pick.kind === 'pokemon') {
                            <app-pokemon-icon class="art" [portraitUrl]="art.url(pick.portrait) ?? undefined" [shiny]="pick.portrait.shiny" />
                            }
                        </button>
                    </span>
                    }
                </li>
                } @empty {
                <!-- Says WHY, and what to do: only vault goods trade (doc
                     24 §4), and the line names where they come from. -->
                <li class="grid-row" ngGridRow>
                    <span class="cell empty" ngGridCell>{{ t('story.market.empty.listable') }}</span>
                </li>
                }
            </ul>
            <app-pmd-cursor-rail [list]="pickGrid" [hideSingle]="true" />

            <ng-container ngProjectAs="[pmdShelfArt]">
                @if (selectedPick(); as pick) {
                @if (pick.kind === 'pokemon') {
                <app-pokemon-icon class="art" [portraitUrl]="art.url(pick.portrait) ?? undefined" [shiny]="pick.portrait.shiny" />
                } @else if (pickIcon(pick); as id) {
                <app-item-icon class="art" [itemId]="id" (failed)="iconFailed(id)" />
                } @else {
                {{ pickGlyph(pick) }}
                }
                }
            </ng-container>
            <!-- The form. A page owner (appPmdPager): while focus is in here
                 LT/RT step the focused number by its big step and never turn
                 the shelf behind it. -->
            <div
                class="form"
                pmdShelfActions
                appPmdPager
                (pmdPageTurn)="nudge($event)">
                @if (selectedPick(); as pick) { @if (!frozen()) {
                @if (maxQty() > 1) {
                <div class="step">
                    <span class="step-label" aria-hidden="true">{{ t('story.market.list.qty.label') }}</span>
                    <lib-game-stepper
                        #qtyStepper
                        class="qty"
                        [value]="listQty()"
                        (valueChange)="qty.set($event)"
                        [min]="1"
                        [max]="maxQty()"
                        [bigStep]="qtyBigStep"
                        [label]="t('story.market.list.qty.label')"
                        [decreaseLabel]="t('story.market.list.qty.less')"
                        [increaseLabel]="t('story.market.list.qty.more')"
                        [valueText]="qtyText"
                        [spinbuttonAttrs]="spinbuttonAttrs"
                        (keydown)="onQtyKeydown($event)" />
                </div>
                }
                <div class="step">
                    <span class="step-label" aria-hidden="true">{{ t('story.market.list.price.label') }}</span>
                    <lib-game-stepper
                        #priceStepper
                        class="price"
                        editable
                        [(value)]="price"
                        [min]="priceBounds().min"
                        [max]="priceBounds().max"
                        [bigStep]="priceBigStep"
                        [label]="t('story.market.list.price.label')"
                        [decreaseLabel]="t('story.market.list.price.less')"
                        [increaseLabel]="t('story.market.list.price.more')"
                        [valueText]="priceText"
                        [correctionText]="correctionText"
                        [spinbuttonAttrs]="spinbuttonAttrs"
                        (keydown)="onPriceKeydown($event)" />
                    <p class="hint">{{ t('story.market.list.price.hint', priceBounds()) }}</p>
                    @if (referencePrice(pick); as reference) {
                    <button
                        type="button"
                        libGameBtn variant="secondary" class="action kecleon"
                        (click)="useKecleonPrice(reference)">
                        {{ t('story.market.list.price.kecleon', { price: reference }) }}
                    </button>
                    }
                </div>
                @if (quote(); as quote) {
                <p class="fee" [id]="feeId">{{ t('story.market.list.fee', { fee: quote.fee }) }}</p>
                <p class="proceeds" [id]="proceedsId">
                    {{ t('story.market.list.proceeds', { total: quote.total, tax: quote.tax, net: quote.net }) }}
                </p>
                <!-- Compared with null: an empty wallet is 0, and short. -->
                @if (feeShort() !== null) {
                <p class="short" role="note">{{ t('story.market.list.feeShort', { wallet: feeShort()!, fee: quote.fee }) }}</p>
                }
                <button
                    type="button"
                    libGameBtn variant="secondary" class="action list"
                    [disabled]="!canList()"
                    [attr.aria-describedby]="feeId + ' ' + proceedsId"
                    (click)="list(pick)">
                    {{ t('story.market.list.button', { total: quote.total }) }}
                </button>
                }
                } }
            </div>
        </app-pmd-item-shelf>
        }
    `,
    styleUrl: '../trade-post-counter.scss',
    styles: [
        `
            /* The meter and the toolbar on one line: the line is the
               toolbar's toggles, which are taller than the meter's text, so
               the meter costs the shelf nothing. A narrow pane (a phone held
               upright) wraps the toolbar under the meter, as it was. */
            .stall-bar {
                display: flex;
                flex: 0 0 auto;
                flex-wrap: wrap;
                align-items: center;
                gap: var(--ui-space-2, 4px) var(--ui-space-5, 12px);
                margin-bottom: var(--ui-space-2, 4px);
            }

            .slots {
                display: flex;
                flex-wrap: wrap;
                align-items: center;
                gap: var(--ui-space-2, 4px) var(--ui-space-4, 8px);
            }

            .slots-text {
                font-size: max(var(--ui-text-floor, 0px), calc(11px * var(--ui-font-scale, 1)));
                line-height: 1.3;
            }

            .pips {
                display: inline-flex;
                gap: 3px;
            }

            /* One slot. A used one is filled; the count in words beside it
               is what says it (1.4.1). */
            .pip {
                width: 10px;
                height: 10px;
                box-sizing: border-box;
                border: 1px solid var(--pmd-gold, #d4af37);
                border-radius: 2px;
            }

            .pip.used {
                background: var(--pmd-gold, #d4af37);
            }

            /* A line of its own, between the meter and the toolbar. */
            .full {
                flex: 1 0 100%;
                margin: 0;
                font-size: max(var(--ui-text-floor, 0px), calc(11px * var(--ui-font-scale, 1)));
                line-height: 1.4;
                color: var(--pmd-warn);
            }

            .toolbar {
                display: flex;
                flex: 0 0 auto;
                flex-wrap: wrap;
                gap: var(--ui-space-2, 4px);
            }

            .toggle {
                font-size: max(var(--ui-text-floor, 0px), calc(11px * var(--ui-font-scale, 1)));
                /* Stated: screen space re-resolves and re-rounds 'normal' at
                   every used font size. */
                line-height: 1;
                padding: var(--ui-space-3, 6px) var(--ui-space-4, 8px);
            }

            /* The gap between tiles, the one the tile fit counts with. */
            .stall-shelf {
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
               desynchronises the measured window (doc 29 §6.1). */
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

            /* The form: one step a line, in the order they are filled in. */
            .form {
                display: flex;
                flex-direction: column;
                align-items: flex-start;
                gap: var(--ui-space-3, 6px);
                width: 100%;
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

            .form lib-game-stepper {
                font-size: calc(12px * var(--ui-font-scale, 1));
            }

            .form .hint,
            .fee,
            .proceeds,
            .short {
                margin: 0;
                font-size: max(var(--ui-text-floor, 0px), calc(10px * var(--ui-font-scale, 1)));
                line-height: 1.3;
            }

            .form .hint {
                flex-basis: 100%;
            }

            .fee,
            .proceeds {
                color: var(--pmd-gold-bright, #ffd54f);
            }

            .short {
                color: var(--pmd-warn);
            }

            .action {
                font-size: max(var(--ui-text-floor, 0px), calc(11px * var(--ui-font-scale, 1)));
                line-height: 1;
                padding: var(--ui-space-3, 6px) var(--ui-space-5, 10px);
            }
        `,
    ],
})
export class StallCounterComponent {
    protected readonly store = inject(TradePostStore);
    private readonly dialogService = inject(DialogService);
    private readonly state = inject(StallCounterState);
    private readonly market = this.store.market;
    private readonly injector = inject(Injector);
    private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
    private readonly destroyRef = inject(DestroyRef);

    protected readonly modes = MODES;
    protected readonly qtyBigStep = MARKET.listQtyBigStep;
    protected readonly priceBigStep = MARKET.listPriceBigStep;
    /** The dialog walk leaves Up/Down to the number (`DialogService`'s arrow owners). */
    protected readonly spinbuttonAttrs = {
        'data-pmd-arrow-owner': true,
        'aria-keyshortcuts': 'PageUp PageDown Home End',
    } as const;

    private readonly instance = nextId++;
    protected readonly feeId = `pmd-stall-fee-${this.instance}`;
    protected readonly proceedsId = `pmd-stall-proceeds-${this.instance}`;

    protected readonly signedIn = this.store.signedIn;
    protected readonly frozen = this.store.frozen;
    protected readonly stallCap = this.store.stallCap;
    protected readonly vaultPicks = this.store.vaultPicks;
    protected readonly myListings = this.state.myListings;
    protected readonly mode = this.state.mode;
    protected readonly price = this.state.price;
    protected readonly qty = this.state.qty;

    /** Portraits for the Pokémon tiles, one lookup per species. */
    protected readonly art = new SpeciesArtCache(inject(PortraitLoaderService));
    /** For the template: a listed Pokémon's own face (its coat and arrived form). */
    protected readonly portraitOf = portraitOf;
    /** Item ids whose every icon link failed: they draw the glyph instead. */
    private readonly brokenIcons = signal(new Set<string>());
    /** A write is still landing: a second press waits for it. */
    private acting = false;
    /**
     * The form a listing was refused for, so the step header keeps saying
     * "Not listed" until the player changes something.
     */
    private readonly refusedFor = signal<string | null>(null);

    private readonly listingGrid = viewChild<PmdIconGridDirective<Listing>>('listingGrid');
    private readonly pickGrid = viewChild<PmdIconGridDirective<VaultPick>>('pickGrid');
    private readonly qtyStepper = viewChild<LibGameStepperComponent>('qtyStepper');
    private readonly priceStepper = viewChild<LibGameStepperComponent>('priceStepper');

    /** Only `active` rows occupy a stall slot; sold and expired ones are history. */
    protected readonly openListings = computed(() =>
        this.myListings().filter(listing => listing.status === 'active'),
    );

    protected readonly full = computed(() => this.openListings().length >= this.stallCap());

    protected readonly slotsText = computed(() =>
        this.t('story.market.list.slots', { open: this.openListings().length, slots: this.stallCap() }),
    );

    /** One pip a slot, filled for each one in use. */
    protected readonly slotPips = computed(() => {
        const open = this.openListings().length;
        return Array.from({ length: this.stallCap() }, (_, index) => index < open);
    });

    protected readonly selectedListing = computed<Listing | null>(() => {
        const rows = this.myListings();
        return rows[Math.min(this.state.listingCursor(), rows.length - 1)] ?? null;
    });

    protected readonly selectedPick = computed<VaultPick | null>(() => {
        const rows = this.vaultPicks();
        return rows[Math.min(this.state.pickCursor(), rows.length - 1)] ?? null;
    });

    /** One stack per listing (doc 24 §2.5), so How many stops at the cap. */
    protected readonly maxQty = computed(() => {
        const pick = this.selectedPick();
        if (!pick || pick.kind !== 'item') return 1;
        return Math.max(1, Math.min(pick.qty, MARKET_CONFIG.maxListingQty));
    });

    /** How many, held inside the stack a refresh may have shrunk. */
    protected readonly listQty = computed(() => clamp(this.qty(), 1, this.maxQty()));

    /**
     * The price band. It is the CONTRACT'S band (`priceBoundsFor`), not a
     * local multiple: the server refuses anything outside it.
     */
    protected readonly priceBounds = computed(() => {
        const pick = this.selectedPick();
        return pick ? this.boundsFor(pick) : POKEMON_PRICE_BOUNDS;
    });

    /** What the form comes to: the total, the fee, the tax and what is left. */
    protected readonly quote = computed<ListingQuote | null>(() => {
        if (!this.selectedPick()) return null;
        const bounds = this.priceBounds();
        const qty = this.listQty();
        const priceEach = clamp(this.price(), bounds.min, bounds.max);
        const total = priceEach * qty;
        const tax = saleTaxFor(total);
        return { qty, priceEach, total, fee: listingFeeFor(priceEach, qty), tax, net: total - tax };
    });

    /** The Post wallet, when the Post has said it holds less than the fee. */
    protected readonly feeShort = computed<number | null>(() => {
        const wallet = this.store.postWallet();
        const quote = this.quote();
        return wallet !== null && quote !== null && wallet < quote.fee ? wallet : null;
    });

    protected readonly canList = computed(
        () => this.signedIn() && !this.frozen() && !this.full() && this.feeShort() === null,
    );

    protected readonly listingDetail = computed<ItemShelfDetail | null>(() => {
        const listing = this.selectedListing();
        if (!listing) return null;
        const good = this.listingLabel(listing);
        return {
            rowKey: listing.id,
            label: this.t('story.market.detail.label', { good }),
            title: good,
            sub: this.t('story.market.stall.detail.sub', {
                status: this.statusLabel(listing),
                price: listing.total,
                listed: this.dateLabel(listing.createdAt),
                expires: this.dateLabel(listing.expiresAt),
            }),
            description:
                listing.kind === 'pokemon'
                    ? this.t('story.market.stall.detail.pokemon')
                    : describeItem(listing.itemId ?? ''),
            itemId: listing.itemId,
        };
    });

    protected readonly pickDetail = computed<ItemShelfDetail | null>(() => {
        const pick = this.selectedPick();
        if (!pick) return null;
        const good = this.pickLabel(pick);
        const parts = [this.t('story.market.stall.pick.sub', this.boundsFor(pick))];
        if (this.frozen()) parts.push(this.t('story.market.detail.frozen'));
        else if (this.full()) parts.push(this.t('story.market.stall.full'));
        return {
            rowKey: pick.key,
            label: this.t('story.market.detail.label', { good }),
            title: good,
            sub: parts.join(' '),
            description:
                pick.kind === 'pokemon' ? this.t('story.market.stall.pick.pokemon') : describeItem(pick.itemId),
            itemId: pick.kind === 'item' ? pick.itemId : null,
        };
    });

    protected readonly qtyText: LibGameStepperValueText = (count, { max }) =>
        this.t('story.market.list.qty.valuetext', { count, max: max ?? count });

    protected readonly priceText: LibGameStepperValueText = (value, { min, max }) =>
        this.t('story.market.list.price.valuetext', { value, min, max: max ?? value });

    protected readonly correctionText = (correction: LibGameStepperCorrection): string =>
        this.t(CORRECTION_KEYS[correction.reason], {
            value: correction.value,
            min: correction.min,
            max: correction.max ?? correction.value,
        });

    private readonly load: CounterLoader = async current => {
        const [mine, vault] = await Promise.all([this.market.myListings(), this.market.vault()]);
        if (!current()) return false;
        this.myListings.set(mine.data.items);
        this.store.applyVault(vault.data);
        this.store.source.set(mine.source === 'server' ? vault.source : mine.source);
        return true;
    };

    constructor() {
        this.store.scroll.set('none');
        void this.store.attach(this.load);
        // A new good under the cursor gets a fresh form: all of the stack
        // (up to the cap), at Kecleon's price when there is one. The same
        // good keeps what the player set, across tab visits too.
        effect(() => {
            const pick = this.selectedPick();
            if (!pick || pick.key === untracked(this.state.formKey)) return;
            untracked(() => this.resetForm(pick));
        });
        // The step header follows the form, field by field.
        effect(() => this.store.summary.set(this.summary()));
        effect(() => {
            const species = [
                ...this.myListings().flatMap(listing =>
                    listing.kind === 'pokemon' && listing.pokemon ? [portraitOf(listing.pokemon)] : [],
                ),
                ...this.vaultPicks().flatMap(pick => (pick.kind === 'pokemon' ? [pick.portrait] : [])),
            ];
            // Never rejects: a lookup that fails resolves to no portrait.
            if (species.length > 0) void this.art.load(species);
        });
        this.destroyRef.onDestroy(() => this.store.detach(this.load));
    }

    protected t(key: string, params?: Record<string, string | number>): string {
        return this.store.t(key, params);
    }

    // ─── labels ───

    protected listingLabel(listing: Listing): string {
        return listingLabel(this.store.labels, listing);
    }

    protected pickLabel(pick: VaultPick): string {
        return pickLabel(this.store.labels, pick);
    }

    private statusLabel(listing: Listing): string {
        return statusLabel(this.store.labels, listing.status);
    }

    /** An item tile's name is the item's (its stack is the badge); a Pokémon's is "Name Lv n". */
    protected listingName(listing: Listing): string {
        return listing.kind === 'item' ? itemName(this.store.labels, listing.itemId ?? '') : this.listingLabel(listing);
    }

    protected pickName(pick: VaultPick): string {
        return pick.kind === 'item' ? itemName(this.store.labels, pick.itemId) : this.pickLabel(pick);
    }

    private iconFor(itemId: string | null): string | null {
        if (!itemId) return null;
        return hasItemIcon(itemId) && !this.brokenIcons().has(itemId) ? itemId : null;
    }

    protected listingIcon(listing: Listing): string | null {
        return listing.kind === 'item' ? this.iconFor(listing.itemId) : null;
    }

    protected pickIcon(pick: VaultPick): string | null {
        return pick.kind === 'item' ? this.iconFor(pick.itemId) : null;
    }

    /** No art to draw: the parcel for an item, a "?" for a Pokémon row with no Pokémon. */
    protected listingGlyph(listing: Listing): string | null {
        if (listing.kind === 'pokemon') return listing.pokemon ? null : '?';
        return this.listingIcon(listing) ? null : TRADE_SUMMARY_ITEM_GLYPH;
    }

    protected pickGlyph(pick: VaultPick): string | null {
        if (pick.kind === 'pokemon') return null;
        return this.pickIcon(pick) ? null : TRADE_SUMMARY_ITEM_GLYPH;
    }

    protected iconFailed(itemId: string): void {
        this.brokenIcons.update(ids => new Set(ids).add(itemId));
    }

    protected closedMark(listing: Listing): string {
        return listing.status === 'active' ? '' : (CLOSED_MARKS[listing.status] ?? '✕');
    }

    /** The tile's line: the status in words, and the expiry date while it means something. */
    protected listingState(listing: Listing): string {
        const status = this.statusLabel(listing);
        const expires = this.dateLabel(listing.expiresAt);
        if (listing.status === 'active') return this.t('story.market.stall.tile.open', { status, expires });
        if (listing.status === 'expired') return this.t('story.market.stall.tile.ended', { status, expires });
        return status;
    }

    /** What a focused listing announces: the good, the price, the status and the date. */
    protected listingCellLabel(listing: Listing): string {
        return this.t('story.market.stall.cell', {
            good: this.listingLabel(listing),
            price: listing.total,
            state: this.listingState(listing),
        });
    }

    protected pickTileDetail(pick: VaultPick): string {
        const reference = this.referencePrice(pick);
        return reference === null ? '' : this.t('story.market.stall.pick.tile', { price: reference });
    }

    protected pickCellLabel(pick: VaultPick): string {
        return this.t('story.market.stall.pick.cell', { good: this.pickLabel(pick), ...this.boundsFor(pick) });
    }

    /** A date, localized; a dash for one the Post sent unreadable. */
    private dateLabel(iso: string): string {
        const date = new Date(iso);
        return Number.isNaN(date.getTime()) ? '—' : date.toLocaleDateString();
    }

    private boundsFor(pick: VaultPick): { min: number; max: number } {
        if (pick.kind !== 'item') return POKEMON_PRICE_BOUNDS;
        return priceBoundsFor(pick.itemId) ?? POKEMON_PRICE_BOUNDS;
    }

    /** Kecleon Imports' asking price for the same good, when there is one. */
    protected referencePrice(pick: VaultPick): number | null {
        if (pick.kind !== 'item') return null;
        const rule = tradeRuleFor(pick.itemId);
        return rule ? importAskFor(rule) : null;
    }

    // ─── the mode, the cursor and the pane ───

    protected setMode(mode: StallMode): void {
        if (mode === this.mode()) return;
        this.mode.set(mode);
    }

    private activeGrid(): PmdIconGridDirective<Listing> | PmdIconGridDirective<VaultPick> | undefined {
        return this.mode() === 'listings' ? this.listingGrid() : this.pickGrid();
    }

    private cursorSignal() {
        return this.mode() === 'listings' ? this.state.listingCursor : this.state.pickCursor;
    }

    /** Every way of reaching a cell ends here, so one cursor serves all of them. */
    protected point(index: number): void {
        this.cursorSignal().set(index);
        this.activeGrid()?.pointTo(index);
    }

    /**
     * A cell was pressed: select it, and put focus on the pane's first
     * control. A good with nothing to do (a closed listing, a frozen
     * account) keeps focus on its cell; the pane says why. In the READ
     * phase, for the shop's reason: ngGrid puts focus back on its active
     * cell in an afterRenderEffect of the same render.
     */
    protected openPanel(index: number): void {
        this.point(index);
        afterNextRender({ read: () => this.focusPane() }, { injector: this.injector });
    }

    private focusPane(): void {
        const pane = this.host.nativeElement.querySelector('.panel-actions');
        const target =
            pane?.querySelector<HTMLElement>('lib-game-stepper [role="spinbutton"]') ??
            pane?.querySelector<HTMLElement>('button.action:not([disabled])');
        target?.focus();
    }

    /** Focus back on the cursor's cell: Escape from the pane, or after a write. */
    protected returnToShelf(): void {
        const index = this.cursorSignal()();
        afterNextRender(() => this.activeGrid()?.restoreCursor(index), { injector: this.injector });
    }

    private panelHoldsFocus(): boolean {
        const active = this.host.nativeElement.ownerDocument.activeElement;
        return !!active && !!this.host.nativeElement.querySelector('.panel')?.contains(active);
    }

    // ─── the form ───

    private resetForm(pick: VaultPick): void {
        this.state.formKey.set(pick.key);
        this.qty.set(pick.kind === 'item' ? Math.max(1, Math.min(pick.qty, MARKET_CONFIG.maxListingQty)) : 1);
        const bounds = this.boundsFor(pick);
        this.price.set(clamp(this.referencePrice(pick) ?? bounds.min, bounds.min, bounds.max));
    }

    protected useKecleonPrice(reference: number): void {
        const bounds = this.priceBounds();
        this.price.set(clamp(reference, bounds.min, bounds.max));
    }

    /** Enter on How many goes on to the price. */
    protected onQtyKeydown(event: KeyboardEvent): void {
        if (event.key !== 'Enter') return;
        event.preventDefault();
        this.priceStepper()?.focus();
    }

    /**
     * Enter on the price (the stepper has already read what was typed, and
     * said any correction) goes on to List: a second, deliberate press lists.
     */
    protected onPriceKeydown(event: KeyboardEvent): void {
        if (event.key !== 'Enter') return;
        event.preventDefault();
        this.host.nativeElement.querySelector<HTMLButtonElement>('.form button.list:not([disabled])')?.focus();
    }

    /** LT/RT (and the dialog's page keys) in the form: the focused number, by its big step. */
    protected nudge(direction: 1 | -1): void {
        const active = this.host.nativeElement.ownerDocument.activeElement;
        const qtyStepper = this.host.nativeElement.querySelector('lib-game-stepper.qty');
        if (qtyStepper?.contains(active)) {
            this.qtyStepper()?.stepBy(direction * this.qtyBigStep);
        } else {
            this.priceStepper()?.stepBy(direction * this.priceBigStep);
        }
    }

    /** A key for the form as it stands: the good, how many and the price. */
    private formSignature(): string | null {
        const pick = this.selectedPick();
        const quote = this.quote();
        return pick && quote ? `${pick.key}:${quote.qty}:${quote.priceEach}` : null;
    }

    /** The step header: what the form gives and gets, while it is up. */
    private readonly summary = computed(() => {
        if (this.mode() !== 'new' || this.frozen()) return null;
        const pick = this.selectedPick();
        const quote = this.quote();
        if (!pick || !quote) return null;
        const refused = this.refusedFor() !== null && this.refusedFor() === this.formSignature();
        const status: TradeSummaryStatus = refused
            ? { text: this.t('story.market.summary.notListed'), tone: 'refused' }
            : { text: this.t('story.market.summary.review'), tone: 'waiting' };
        return {
            give: [
                pick.kind === 'item'
                    ? { kind: 'item' as const, itemId: pick.itemId, qty: quote.qty }
                    : { kind: 'pokemon' as const, species: pick.species, level: pick.level, portrait: pick.portrait },
                { kind: 'count' as const, label: this.t('story.market.summary.listFee', { fee: quote.fee }) },
            ],
            get: [{ kind: 'count' as const, label: this.t('story.market.summary.whenSold', { net: quote.net }) }],
            with: this.t('story.market.summary.anyone'),
            status,
        };
    });

    /** The good as the confirmation names it: the quantity being listed, not the stack. */
    private listedGood(pick: VaultPick, qty: number): string {
        return pick.kind === 'item'
            ? this.t('story.market.good.item', { name: itemName(this.store.labels, pick.itemId), qty })
            : this.pickLabel(pick);
    }

    /** The day a listing made now would expire. */
    private expiryLabel(): string {
        return new Date(Date.now() + MARKET_CONFIG.listingExpiryDays * 86_400_000).toLocaleDateString();
    }

    // ─── actions ───

    protected async list(pick: VaultPick): Promise<void> {
        const quote = this.quote();
        if (this.acting || !quote || !this.canList()) return;
        this.acting = true;
        const fromPanel = this.panelHoldsFocus();
        let listedId: number | null = null;
        try {
            const good = this.listedGood(pick, quote.qty);
            const confirmed = await this.dialogService.confirm({
                title: this.t('story.market.list.confirm.title'),
                body: this.t('story.market.list.confirm.body', {
                    good,
                    price: quote.priceEach,
                    total: quote.total,
                    fee: quote.fee,
                    tax: quote.tax,
                    net: quote.net,
                    expires: this.expiryLabel(),
                }),
                confirmLabel: this.t('story.market.action.list'),
                cancelLabel: this.t('story.market.action.dismiss'),
                defaultTo: 'cancel',
            });
            if (!confirmed) return;
            const signature = this.formSignature();
            const created = await this.market.list(
                pick.kind === 'item'
                    ? { kind: 'item', itemId: pick.itemId, qty: quote.qty, priceEach: quote.priceEach }
                    : { kind: 'pokemon', pokemonId: pick.pokemonId, qty: 1, priceEach: quote.priceEach },
            );
            if (!created) {
                this.refusedFor.set(signature);
                this.store.notice.set(this.store.failLine('story.market.list.fail'));
                await this.store.afterWrite();
                return;
            }
            listedId = created.id;
            this.refusedFor.set(null);
            this.store.notice.set(this.t('story.market.list.ok', { good, price: quote.total }));
            // The new listing is on the other shelf now: show it there.
            this.state.formKey.set(null);
            this.mode.set('listings');
            await this.store.afterWrite();
        } finally {
            this.acting = false;
            // The cursor lands on the new listing (the first tile when the
            // refresh has not brought it yet), and focus follows it there
            // when it was in the pane.
            if (listedId !== null && !this.destroyRef.destroyed) {
                const index = Math.max(0, this.myListings().findIndex(row => row.id === listedId));
                this.state.listingCursor.set(index);
                if (fromPanel) this.returnToShelf();
            } else if (fromPanel && !this.destroyRef.destroyed) {
                // Refused, and what the Post answered took the good or the
                // right to list it: the List button is another good's now, or
                // disabled, and cannot hold focus.
                if (this.selectedPick()?.key !== pick.key || !this.canList()) this.returnToShelf();
            }
        }
    }

    protected async cancelListing(listing: Listing): Promise<void> {
        if (this.acting || listing.status !== 'active') return;
        this.acting = true;
        const fromPanel = this.panelHoldsFocus();
        try {
            const good = this.listingLabel(listing);
            const confirmed = await this.dialogService.confirm({
                title: this.t('story.market.cancel.confirm.title'),
                body: this.t('story.market.cancel.confirm.body', {
                    good,
                    fee: listingFeeFor(listing.priceEach, listing.qty),
                }),
                confirmLabel: this.t('story.market.action.cancel'),
                cancelLabel: this.t('story.market.action.dismiss'),
                defaultTo: 'cancel',
            });
            if (!confirmed) return;
            const cancelled = await this.market.cancelListing(listing.id);
            this.store.notice.set(
                cancelled
                    ? this.t('story.market.cancel.ok', { good })
                    : this.store.failLine('story.market.cancel.fail'),
            );
            await this.store.afterWrite();
        } finally {
            this.acting = false;
            if (fromPanel && !this.destroyRef.destroyed) this.returnToShelf();
        }
    }
}
