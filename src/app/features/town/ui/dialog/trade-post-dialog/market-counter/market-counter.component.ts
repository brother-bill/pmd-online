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
    LibEmptyStateComponent,
    LibGameButtonDirective,
    LibInfoTipComponent,
    LibRovingToolbarDirective,
    LibRovingToolbarItemDirective,
} from '@singularity/ngx-ui';
import type { Listing } from '@singularity/pmd-contracts';
import type { MarketKind, MarketSort } from '../../../../services/market.service';
import { DialogService } from '../../../../../../core/services/dialog/dialog.service';
import { PmdPagerDirective } from '../../../../../../shared/components/cursor-list/pmd-pager.directive';
import { PmdCursorRailComponent } from '../../../../../../shared/components/cursor-list/pmd-cursor-rail.component';
import type { PmdCursorRailHost } from '../../../../../../shared/components/cursor-list/pmd-cursor-list.directive';
import { PmdIconGridDirective } from '../../../../../../shared/components/cursor-list/pmd-icon-grid.directive';
import { ItemIconComponent } from '../../../../../../shared/components/item-icon/item-icon.component';
import { PmdItemTileComponent } from '../../../../../../shared/components/item-icon/item-tile.component';
import { PmdItemTileFitDirective } from '../../../../../../shared/components/item-icon/item-tile-fit.directive';
import { PmdItemShelfComponent } from '../../../../../../shared/components/item-icon/item-shelf.component';
import type { ItemShelfDetail } from '../../../../../../shared/components/item-icon/item-shelf.component';
import { PokemonIconComponent } from '../../../../../../shared/components/pokemon-icon/pokemon-icon.component';
import { PmdPointerMediaService } from '../../../../../../shared/components/hover-detail/pmd-pointer-media.service';
import { SpeciesArtCache } from '../../../../../../shared/components/species-art-note/species-art-cache';
import type {
    TradeSummaryLine,
    TradeSummaryStatus,
} from '../../../../../../shared/components/trade-summary/trade-summary.component';
import { TRADE_SUMMARY_ITEM_GLYPH } from '../../../../../../shared/components/trade-summary/trade-summary.component';
import { MARKET } from '../../../../../../shared/config/balance.config';
import { describeItem } from '../../../../../../shared/config/item-registry';
import { hasItemIcon } from '../../../../../../shared/lib/items/item-icon';
import { PortraitLoaderService } from '../../../../../../shared/lib/portraits/portrait-loader.service';
import { portraitOf, speciesPortrait } from '../../../../../../shared/lib/portraits/species-portrait';
import { TradePostStore } from '../trade-post-store';
import type { CounterLoader, PostTab } from '../trade-post-store';
import { itemName, listingLabel, matchItemId, resolveItemId, statusLabel } from '../trade-post-labels';
import { registerOriginBadge } from '../../../../../../shared/lib/roster/register-origin-badge';

/** Filters, as literals so validate:story-keys can see every label key. */
const KIND_FILTERS: readonly { value: '' | MarketKind; key: string }[] = [
    { value: '', key: 'story.market.filter.all' },
    { value: 'item', key: 'story.market.filter.item' },
    { value: 'pokemon', key: 'story.market.filter.pokemon' },
];

/**
 * Every order `MarketQuerySchema` accepts, and nothing else: a toggle for a
 * sort the Post has no name for would be a 400 dressed as a feature.
 */
const SORTS: readonly { value: MarketSort; key: string }[] = [
    { value: 'newest', key: 'story.market.sort.newest' },
    { value: 'price-asc', key: 'story.market.sort.priceAsc' },
    { value: 'price-desc', key: 'story.market.sort.priceDesc' },
    { value: 'expiring', key: 'story.market.sort.expiring' },
];

/**
 * The marker over a tile's art for a listing that can no longer be bought,
 * beside the dimmed tile and the reason in its label (WCAG 1.4.1).
 */
const BLOCKED_MARKS: Readonly<Record<string, string>> = {
    sold: '✕',
    cancelled: '✕',
    expired: '⌛',
};

/** The Post's keeper, whose portrait stands over an empty Market (doc 24 §5). */
const PELIPPER = 'Pelipper';

let nextId = 0;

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
 * The Market counter (doc 24 §5): every open listing, as the Kecleon shop's
 * shelf of tiles with the detail pane beside it, one keyset page of the Post
 * at a time.
 *
 * ## Layout: the shop's (and Kangaskhan Storage's)
 *
 * `app-pmd-item-shelf` around an `appPmdIconGrid` + `appPmdItemTileFit` grid
 * of item tiles, with its rail; the pane beside the shelf (under it on a
 * tall, narrow screen) shows the CURSOR's listing: who sells it, the price,
 * when it was listed and when it expires, and what it does. Its one button
 * is Buy, with the price in its name. An item tile is the item's icon, its
 * name, the stack as the badge and the price in gold; a Pokémon tile is its
 * portrait (`app-pokemon-icon`) and "Name Lv n". A listing that is sold or
 * expired is a blocked tile with a marker, and its label and the pane both
 * say why; its Buy stays in the pane, disabled, with the reason above it
 * (doc 24 §8).
 *
 * - Arrows, the d-pad and Tab move the cursor (`(focus)`); a press (click,
 *   tap, Enter, Space, A) selects the cell and moves focus onto Buy; Escape
 *   or B in the pane comes back to the cell (`back`).
 * - A mouse passing over a cell moves nothing, so the pointer can reach Buy.
 *
 * ## One pager: the grid's windows, then the Post's pages
 *
 * The grid windows the page in hand (`MARKET.pageSize` listings), and the
 * Post's keyset pages lie past its last window. ONE rail, the shop's, pages
 * both (`pagerFor`, a rail host over the two): its chevrons, LT/RT and
 * PgUp/PgDn turn the grid's window first, and past its last window (or
 * before its first) the Post's page (`pageEdge`), so a page input is never
 * dead. A cursor names the row you last saw, so while the Post has another
 * page the rail says "Page 3", never "Page 3 / 4" (`openEnded`); at the
 * Post's end it can count, and says "Page 3 / 3". One page, or none, and
 * there is no rail at all (`hideSingle`). Until 2026-11-22 the grid's rail
 * and a Prev/Next row for the Post stood one under the other, and an empty
 * Market showed "Page 1 / 1" over "Previous · Page 1 · Next".
 *
 * ## An empty Market says where to go
 *
 * No listings: the shelf's place holds ngx-ui's empty state, centered, with
 * Pelipper's portrait over the line. The unfiltered line names Kecleon
 * Imports and Your stall, so two buttons go there (`store.openCounter`,
 * focus landing in the new counter); a filtered one names the toolbar and
 * the search, which are right above it.
 *
 * On a short screen (`UI_SHORT_SCREEN_QUERY`, a phone held sideways) the
 * shelf is about 100px tall under the toolbar and the search, and the
 * stacked state is nearly twice that: centered, it spilled up over the
 * search field and its buttons were clipped off the bottom (operator,
 * 844x390, 2026-11-22). There it is ONE row instead (`compactEmpty`): no
 * portrait, the line, and both buttons beside it (ngx-ui's `inline`
 * layout). And while the Market is empty there the frame body scrolls
 * (`store.scroll` is `'body'`; there is no grid to window), so a larger
 * text size still reaches every button. At every size the state centers
 * `safe`: when it is taller than the shelf it overflows downward, never
 * over the toolbar.
 *
 * ## Room for the shelf on a short window
 *
 * At 1280x720 the pane is zoomed 2, which is the chrome cap
 * (`UI_CHROME_MAX_MAGNIFICATION`), so its ~331 authored px of height carry
 * full-size padding, and the shelf under the subtitle, the toolbar, the
 * search and its two-line hint was ~92 px: one row of tiles over the rail,
 * two listings a page (operator, 2026-11-23). Two rows and the rail need
 * 122. On a short window (`UI_SHORT_WINDOW_QUERY`) the shell folds the
 * subtitle and this counter folds the hint, each still read by a screen
 * reader (the panel's and the field's descriptions), and the hint is
 * drawn in ngx-ui's `lib-info-tip` after the box, on the field's own line.
 * That gives the shelf ~49 px, two rows, four listings a page beside the
 * pane. Taller windows (390x844 included) are untouched, and a phone held
 * sideways only gains. `market-shelf-room.spec.ts` holds the arithmetic.
 *
 * The footer under the shelf is the Post's live region, and with nothing
 * in it it takes no height (the shell's `footerQuiet`): the shelf and the
 * pane get that band. A notice brings the band back while it is up, and
 * the grid re-windows to the box that leaves, keeping the cursor's cell on
 * the page (`remeasureWhenLayoutSettles`).
 *
 * ## Filters and sort (doc 24 §8)
 *
 * Kind and sort are `libGameBtn` toggles with `aria-pressed` in ngx-ui's
 * `libRovingToolbar`, one tab stop for both groups; a new order is announced
 * in the Post's one live region. The search has a visible label, and its
 * hint is helper text UNDER the field at every width (it used to wrap under
 * the label on a phone, a line away from the box it explains). It works on
 * every kind: with Everything, a whole item name filters by
 * item and anything else by species. Any change to the query rewinds the
 * page trail, because every cursor was drawn against the old one.
 *
 * ## Buying restates the trade
 *
 * Choosing Buy fills the shell's step header (`store.summary`): what you
 * give (the total, from your Post wallet), what you get, who from, and
 * "Review". The confirmation (`defaultTo: 'cancel'`) says the same in one
 * sentence, with what the wallet holds after it and that the good lands in
 * the Vault.
 *
 * Windowed, so the frame does not scroll (`store.scroll` is `'none'`, doc 29
 * §7b), except for an empty page on a short screen (above).
 */
@Component({
    selector: 'app-trade-post-market-counter',
    standalone: true,
    changeDetection: ChangeDetectionStrategy.OnPush,
    imports: [
        LibEmptyStateComponent,
        LibGameButtonDirective,
        LibInfoTipComponent,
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
        ItemIconComponent,
        PokemonIconComponent,
        PmdPagerDirective,
    ],
    template: `
        <!-- Kind and sort: toggles, not a select and sortable headers
             (doc 24 §8). One toolbar, so the seven buttons are one tab stop
             and the arrows walk them; each group is named. -->
        <div class="toolbar" libRovingToolbar [attr.aria-label]="t('story.market.toolbar.label')">
            <div class="group" role="group" [attr.aria-labelledby]="kindLabelId">
                <span class="group-label" [id]="kindLabelId">{{ t('story.market.filter.label') }}</span>
                @for (option of kindFilters; track option.value) {
                <button
                    type="button"
                    libGameBtn variant="secondary" class="toggle"
                    libRovingToolbarItem
                    [attr.aria-pressed]="kind() === option.value"
                    (click)="setKind(option.value)">
                    {{ t(option.key) }}
                </button>
                }
            </div>
            <div class="group" role="group" [attr.aria-labelledby]="sortLabelId">
                <span class="group-label" [id]="sortLabelId">{{ t('story.market.sort.label') }}</span>
                @for (option of sorts; track option.value) {
                <button
                    type="button"
                    libGameBtn variant="secondary" class="toggle"
                    libRovingToolbarItem
                    [attr.aria-pressed]="sort() === option.value"
                    (click)="setSort(option.value)">
                    {{ t(option.key) }}
                </button>
                }
            </div>
        </div>
        <!-- Outside the toolbar: a text field keeps its own arrows. The
             hint is the field's helper text, in the field's own column, so
             it stays under the box at every width. On a short window it is
             folded: read as the field's description still, and drawn in an
             info tip after the box, so its two lines go to the shelf. -->
        <div class="search">
            <label class="search-label" [for]="searchId">{{ t('story.market.search.label') }}</label>
            <div class="search-field">
                <input
                    type="search"
                    [id]="searchId"
                    [value]="search()"
                    [attr.aria-describedby]="searchHintId"
                    (input)="setSearch($event)"
                    (keydown.enter)="reloadNow()" />
                <p class="hint" [class.sr-only]="foldHint()" [id]="searchHintId">{{ t('story.market.search.hint') }}</p>
            </div>
            @if (foldHint()) {
            <lib-info-tip class="search-tip" [label]="t('story.market.search.about')">{{ t('story.market.search.hint') }}</lib-info-tip>
            }
        </div>

        <!-- The shelf and its pane: the ONE item-shelf layout the Kecleon
             counters and Kangaskhan Storage share. -->
        <app-pmd-item-shelf class="market-shelf" [detail]="panelDetail()" (back)="returnToShelf()">
            @if (listings().length > 0) {
            <ul
                class="grid"
                ngGrid
                focusMode="roving"
                rowWrap="nowrap"
                colWrap="continuous"
                #grid="appPmdIconGrid"
                [appPmdIconGrid]="listings()"
                [appPmdItemTileFit]="listings().length"
                [ariaLabel]="t('story.market.grid.label')"
                (pageEdge)="turnPost($event)">
                @for (gridRow of grid.rows(); track gridRow.index) {
                <li class="grid-row" ngGridRow [rowIndex]="gridRow.index">
                    @for (slot of gridRow.cells; track slot.item.id) {
                    @let listing = slot.item;
                    <span class="cell" ngGridCell [colIndex]="slot.column">
                        <!-- No hover handler: the pane follows the cursor,
                             which focus and a press move and a passing
                             pointer does not. -->
                        <button
                            type="button"
                            class="icon"
                            appPmdItemTile
                            ngGridCellWidget
                            [name]="tileName(listing)"
                            [iconId]="tileIcon(listing)"
                            [glyph]="tileGlyph(listing)"
                            [qty]="listing.kind === 'item' ? listing.qty : null"
                            [detail]="t('story.shop.grid.price', { price: listing.total })"
                            detailTone="price"
                            [mark]="markFor(listing)"
                            [tone]="blocked(listing) ? 'blocked' : 'plain'"
                            [active]="slot.active"
                            [attr.aria-label]="cellLabel(listing)"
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
                }
            </ul>
            <!-- The one pager: the grid's windows, then the Post's pages. -->
            <app-pmd-cursor-rail [list]="pagerFor(grid)" [hideSingle]="true" />
            } @else {
            <!-- Nothing on this page: the line, centered where the shelf
                 would be, under Pelipper. A page owner while it stands in
                 for the grid, so LT/RT still back out of an emptied page. -->
            <lib-empty-state
                class="market-empty"
                appPmdPager
                [class.compact]="compactEmpty()"
                [layout]="compactEmpty() ? 'inline' : 'stacked'"
                [heading]="emptyMessage()"
                (pmdPageTurn)="turnPost($event)">
                <span libEmptyStateArt class="empty-art" [class.no-art]="!emptyArtBox()" aria-hidden="true">@if (emptyArt(); as url) {<img [src]="url" alt="" />}</span>
                <ng-container ngProjectAs="[libEmptyStateAction]">
                    @if (!filtered()) {
                    <button
                        type="button"
                        libGameBtn variant="secondary" class="action"
                        (click)="openCounter('imports')">
                        {{ t('story.market.empty.toImports') }}
                    </button>
                    <button
                        type="button"
                        libGameBtn variant="secondary" class="action"
                        (click)="openCounter('stall')">
                        {{ t('story.market.empty.toStall') }}
                    </button>
                    }
                </ng-container>
            </lib-empty-state>
            <!-- An emptied page past the first still pages back. -->
            <app-pmd-cursor-rail [list]="pagerFor(null)" [hideSingle]="true" />
            }

            <!-- The pane's art and its button: projected, so the slot
                 elements stay outside every @if. -->
            <ng-container ngProjectAs="[pmdShelfArt]">
                @if (selected(); as row) {
                @if (row.kind === 'pokemon' && row.pokemon) {
                <app-pokemon-icon class="art" [portraitUrl]="art.url(portraitOf(row.pokemon)) ?? undefined" [shiny]="row.pokemon.shiny" />
                } @else if (tileIcon(row); as id) {
                <app-item-icon class="art" [itemId]="id" (failed)="iconFailed(id)" />
                } @else {
                {{ tileGlyph(row) }}
                }
                }
            </ng-container>
            <ng-container ngProjectAs="[pmdShelfActions]">
                <!-- A guest browses with no Buy: the header says why, and
                     the account tabs carry the one Sign in. -->
                @if (selected(); as row) { @if (signedIn()) {
                <button
                    type="button"
                    libGameBtn variant="secondary" class="action"
                    [disabled]="blocked(row) || frozen()"
                    [attr.aria-label]="t('story.market.buy.action', { good: listingLabel(row), price: row.total })"
                    (click)="buy(row)">
                    {{ t('story.market.buy.button', { price: row.total }) }}
                </button>
                } }
            </ng-container>
        </app-pmd-item-shelf>

    `,
    styleUrl: '../trade-post-counter.scss',
    styles: [
        `
            .toolbar {
                display: flex;
                flex: 0 0 auto;
                flex-wrap: wrap;
                align-items: center;
                gap: var(--ui-space-2, 4px) var(--ui-space-5, 10px);
                margin-bottom: var(--ui-space-2, 4px);
            }

            .group {
                display: flex;
                flex-wrap: wrap;
                align-items: center;
                gap: var(--ui-space-2, 4px);
            }

            .group-label {
                font-size: max(var(--ui-text-floor, 0px), calc(11px * var(--ui-font-scale, 1)));
                line-height: 1.2;
                color: var(--pmd-info);
            }

            .toggle {
                font-size: max(var(--ui-text-floor, 0px), calc(11px * var(--ui-font-scale, 1)));
                /* Stated: screen space re-resolves and re-rounds 'normal' at
                   every used font size. */
                line-height: 1;
                padding: var(--ui-space-3, 6px) var(--ui-space-4, 8px);
            }

            /* The label, then a column holding the field and its helper
               text: the hint wraps inside that column, never under the
               label, so it reads as the box's own line at every width. */
            .search {
                display: flex;
                flex: 0 0 auto;
                align-items: flex-start;
                column-gap: var(--ui-space-4, 8px);
                margin-bottom: var(--ui-space-3, 6px);
                font-size: max(var(--ui-text-floor, 0px), calc(11px * var(--ui-font-scale, 1)));
            }

            /* On the field's first line: the input's padding and border,
               centered against the label's own line box. */
            .search-label {
                flex: 0 0 auto;
                line-height: 1.2;
                padding-block: 7px;
            }

            .search-field {
                display: flex;
                flex-direction: column;
                gap: var(--ui-space-1, 2px);
                flex: 0 1 28em;
                min-width: 0;
            }

            .search-field input {
                box-sizing: border-box;
                width: 100%;
                font: inherit;
                line-height: 1.2;
                background: rgba(255, 255, 255, 0.1);
                color: inherit;
                border: 1px solid rgba(255, 255, 255, 0.35);
                border-radius: 3px;
                padding: 6px;
            }

            /* The folded hint's "i", on the field's line: the input's own
               box, so the row is no taller for it. */
            .search-tip {
                flex: 0 0 auto;
                align-self: center;
                font-size: calc(12px * var(--ui-font-scale, 1));
            }

            .search .hint {
                margin: 0;
                font-size: max(var(--ui-text-floor, 0px), calc(10px * var(--ui-font-scale, 1)));
                line-height: 1.3;
                color: var(--pmd-info);
            }

            /* The gap between tiles, the one the tile fit counts with. */
            .market-shelf {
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
               directive sizes. Padding stated, for the shop's reason (a
               gridcell matches the ring-clearance floor, and the clearance
               belongs to the button inside it). */
            .cell {
                display: block;
                flex: 0 0 auto;
                box-sizing: border-box;
                padding: 0;
            }

            /* The empty state takes the shelf's whole box and centers in
               it, rather than one line at the top-left over ~500px of
               blank panel at 1440p. ngx-ui's tokens restated for the
               Post's dark panel; its heading takes this font (the lib
               reads --ui-body-large, which the game leaves unset). */
            .market-empty {
                flex: 1 1 0;
                min-height: 0;
                /* Safe: a state taller than the shelf overflows downward
                   rather than up over the search field (844x390). */
                justify-content: safe center;
                gap: var(--ui-space-4, 8px);
                --ui-on-surface: rgba(255, 255, 255, 0.9);
                --ui-on-surface-variant: rgba(255, 255, 255, 0.75);
                font-size: max(var(--ui-text-floor, 0px), calc(12px * var(--ui-font-scale, 1)));
                line-height: 1.3;
                max-width: 36em;
                margin-inline: auto;
            }

            /* A short screen: one row (ngx-ui's inline layout), its own
               height, centered in the shelf by auto margins (which fall to
               0 when there is no room, so it never rises over the toolbar).
               The frame body scrolls meanwhile (compactEmpty). The full
               width, so the line and both buttons share the row. */
            .market-empty.compact {
                flex: 0 0 auto;
                margin-block: auto;
                max-width: none;
                padding: var(--ui-space-3, 6px) 0;
                justify-content: flex-start;
            }

            /* Pelipper's portrait, at the shelf's tile art size. Its box is
               held while the portrait loads (emptyArtBox), so the line and
               both buttons under it do not move when it lands. */
            .empty-art {
                display: block;
                width: calc(56px * var(--ui-font-scale, 1));
                height: calc(56px * var(--ui-font-scale, 1));
                flex: 0 0 auto;
            }

            .empty-art.no-art {
                display: none;
            }

            .empty-art img {
                display: block;
                width: 100%;
                height: 100%;
                image-rendering: pixelated;
                border-radius: 4px;
                box-shadow: inset 0 0 0 1px rgba(255, 255, 255, 0.25);
            }

            /* A portrait or an icon projected into a tile's art box or the
               pane's thumbnail: it fills that box. */
            .art {
                width: 100%;
                height: 100%;
            }

            .action {
                font-size: max(var(--ui-text-floor, 0px), calc(11px * var(--ui-font-scale, 1)));
                line-height: 1;
                padding: var(--ui-space-3, 6px) var(--ui-space-5, 10px);
            }

        `,
    ],
})
export class MarketCounterComponent {
    protected readonly store = inject(TradePostStore);
    private readonly dialogService = inject(DialogService);
    private readonly state = inject(MarketCounterState);
    private readonly market = this.store.market;
    private readonly injector = inject(Injector);
    private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
    private readonly destroyRef = inject(DestroyRef);
    private readonly media = inject(PmdPointerMediaService);
    /** A phone held sideways (`UI_SHORT_SCREEN_QUERY`): the empty state's one row. */
    private readonly shortScreen = this.media.shortScreen;
    /**
     * A short window (`UI_SHORT_WINDOW_QUERY`, 1280x720 and a phone on its
     * side): the search hint behind an info tip (see "Room for the shelf").
     */
    protected readonly foldHint = this.media.shortWindow;

    protected readonly kindFilters = KIND_FILTERS;
    protected readonly sorts = SORTS;

    private readonly instance = nextId++;
    protected readonly kindLabelId = `pmd-market-kind-${this.instance}`;
    protected readonly sortLabelId = `pmd-market-sort-${this.instance}`;
    protected readonly searchId = `pmd-market-search-${this.instance}`;
    protected readonly searchHintId = `pmd-market-search-hint-${this.instance}`;

    protected readonly signedIn = this.store.signedIn;
    protected readonly frozen = this.store.frozen;
    protected readonly listings = this.state.listings;
    protected readonly trail = this.state.trail;
    protected readonly nextCursor = this.state.nextCursor;
    protected readonly sort = this.state.sort;
    protected readonly kind = this.state.kind;
    protected readonly search = this.state.search;

    /** Portraits for the Pokémon tiles, one lookup per species. */
    protected readonly art = new SpeciesArtCache(inject(PortraitLoaderService));
    /** For the template: a listed Pokémon's own face (its coat and arrived form). */
    protected readonly portraitOf = portraitOf;
    /** Item ids whose every icon link failed: they draw the glyph instead. */
    private readonly brokenIcons = signal(new Set<string>());

    /** The cursor, mirrored out of the grid so the pane can read it. */
    private readonly cursor = signal(0);
    /** A buy is still landing: a second press waits for it. */
    private acting = false;

    /** The one icon grid: what it points at is what the pane shows. */
    private readonly grid = viewChild<PmdIconGridDirective<Listing>>('grid');

    /**
     * The ONE pager's host for each grid the shelf has drawn, and for none
     * (see "One pager" above). Handed to the rail from the template, beside
     * the grid, so the grid's inputs are bound before the rail reads it: a
     * `viewChild` read here could see a grid `@if` had just created, before
     * its required items arrived.
     */
    private readonly pagers = new WeakMap<object, PmdCursorRailHost>();
    private readonly noGridPager = this.buildPager(null);

    protected pagerFor(grid: PmdIconGridDirective<Listing> | null): PmdCursorRailHost {
        if (!grid) return this.noGridPager;
        let pager = this.pagers.get(grid);
        if (!pager) {
            pager = this.buildPager(grid);
            this.pagers.set(grid, pager);
        }
        return pager;
    }

    /**
     * The grid's windows of the page in hand, after the windows of every
     * Post page before it, and open-ended while the Post has another page.
     * With no grid (an emptied page) it is the Post's pages alone.
     *
     * Every Post page before this one is counted as the full
     * `MARKET.pageSize` the client asked for, so the pages before the grid's
     * own are `windowsPerPost` per trail step. A short page earlier on only
     * makes the number run a little ahead; it is a place in the list, and
     * the Post never offers a total to contradict it.
     */
    private buildPager(grid: PmdIconGridDirective<Listing> | null): PmdCursorRailHost {
        const windowsPerPost = computed(() =>
            grid ? Math.max(1, Math.ceil(MARKET.pageSize / grid.windowSize())) : 1,
        );
        const before = computed(() => this.trail().length * windowsPerPost());
        return {
            total: computed(() => this.trail().length * MARKET.pageSize + this.listings().length),
            pageIndex: computed(() => before() + (grid?.pageIndex() ?? 0)),
            pageCount: computed(() => before() + (grid?.pageCount() ?? 1) + (this.nextCursor() ? 1 : 0)),
            atStart: computed(() => this.trail().length === 0 && (grid?.atStart() ?? true)),
            atEnd: computed(() => !this.nextCursor() && (grid?.atEnd() ?? true)),
            openEnded: computed(() => this.nextCursor() !== null),
            // The grid's own: the rail writes its description's id there.
            describedBy: grid?.describedBy ?? signal(''),
            pageBy: direction => {
                // The grid turns its window, or hands the edge to `pageEdge`.
                if (grid) grid.pageBy(direction);
                else void this.turnPost(direction);
            },
        };
    }

    /** The cursor's listing, or null on an empty page (no pane at all). */
    protected readonly selected = computed<Listing | null>(() => {
        const rows = this.listings();
        return rows[Math.min(this.cursor(), rows.length - 1)] ?? null;
    });

    protected readonly panelDetail = computed<ItemShelfDetail | null>(() => {
        const listing = this.selected();
        if (!listing) return null;
        const good = this.listingLabel(listing);
        return {
            rowKey: listing.id,
            label: this.t('story.market.detail.label', { good }),
            title: good,
            sub: this.detailSub(listing),
            description:
                listing.kind === 'pokemon'
                    ? this.t('story.market.detail.pokemon')
                    : describeItem(listing.itemId ?? ''),
            itemId: listing.itemId,
        };
    });

    /** A kind or a search narrows the page: the empty line names those, not other counters. */
    protected readonly filtered = computed(() => this.kind() !== '' || this.search().trim() !== '');

    /** An empty page says what to do: where else to look, or how to widen the query. */
    protected readonly emptyMessage = computed(() =>
        this.t(this.filtered() ? 'story.market.empty.filtered' : 'story.market.empty.market'),
    );

    /** Pelipper's portrait for the empty state, or null until (unless) it loads. */
    protected readonly pelipperArt = computed(() => this.art.url(speciesPortrait(PELIPPER)));

    /**
     * An empty page on a short screen: the empty state is one row with no
     * portrait, and the frame body scrolls (see "An empty Market says where
     * to go").
     */
    protected readonly compactEmpty = computed(() => this.shortScreen() && this.listings().length === 0);

    /** The empty state's portrait: none in the compact row. */
    protected readonly emptyArt = computed(() => (this.compactEmpty() ? null : this.pelipperArt()));

    /**
     * The portrait's box is in the stacked state from its first paint, the
     * portrait still loading included; it goes only in the compact row, or
     * once the lookup came back with no portrait at all.
     *
     * It used to be drawn only once the URL was in (an empty box was
     * hidden). The lookup lands a moment after the Post opens, and
     * the state is centered, so the line and both "Go to" buttons jumped
     * half the box down under a finger already on its way: on the deploy
     * runner, where the lookup was slower than the reach for the button,
     * `dialog-phone-fill`'s tap on "Go to Your stall" landed beside it
     * (run 46713486014).
     */
    protected readonly emptyArtBox = computed(
        () => !this.compactEmpty() && (this.pelipperArt() !== null || !this.art.has(speciesPortrait(PELIPPER))),
    );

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
        // Windowed, except an empty page on a short screen: no grid to
        // window there, and the compact row scrolls with the body if a
        // larger text size outgrows the shelf.
        const scroll = () => this.store.scroll.set(this.compactEmpty() ? 'body' : 'none');
        scroll();
        effect(scroll);
        void this.store.attach(this.load);
        effect(() => {
            const species = this.listings().flatMap(listing =>
                listing.kind === 'pokemon' && listing.pokemon ? [portraitOf(listing.pokemon)] : [],
            );
            // Never rejects: a lookup that fails resolves to no portrait.
            if (species.length > 0) void this.art.load(species);
            else void this.art.load([speciesPortrait(PELIPPER)]);
        });

        this.destroyRef.onDestroy(() => this.store.detach(this.load));
    }

    protected t(key: string, params?: Record<string, string | number>): string {
        return this.store.t(key, params);
    }

    /** The empty Market's buttons: the counter its line names. */
    protected openCounter(tab: PostTab): void {
        this.store.openCounter(tab);
    }

    /**
     * The typed filter, routed to whichever exact field the kind implies.
     * Everything asks the item registry first: a whole item name is an item
     * filter, anything else is taken for a species.
     */
    private textFilter(): { itemId?: string; species?: string } {
        const text = this.search().trim();
        if (!text) return {};
        if (this.kind() === 'item') return { itemId: resolveItemId(this.store.labels, text) };
        if (this.kind() === 'pokemon') return { species: text };
        const itemId = matchItemId(this.store.labels, text);
        return itemId ? { itemId } : { species: text };
    }

    // ─── labels ───

    protected listingLabel(listing: Listing): string {
        return listingLabel(this.store.labels, listing);
    }

    private sellerLabel(listing: Listing): string {
        return listing.sellerTeamName ?? this.t('story.market.seller.anonymous');
    }

    private statusLabel(listing: Listing): string {
        return statusLabel(this.store.labels, listing.status);
    }

    /** Sold, taken down or expired: on the shelf, but nobody can buy it. */
    protected blocked(listing: Listing): boolean {
        return listing.status !== 'active';
    }

    /** An item tile's name is the item's (its stack is the badge); a Pokémon's is "Name Lv n". */
    protected tileName(listing: Listing): string {
        return listing.kind === 'item' ? itemName(this.store.labels, listing.itemId ?? '') : this.listingLabel(listing);
    }

    protected tileIcon(listing: Listing): string | null {
        if (listing.kind !== 'item' || !listing.itemId) return null;
        return hasItemIcon(listing.itemId) && !this.brokenIcons().has(listing.itemId)
            ? listing.itemId
            : null;
    }

    /** No art to draw: the parcel for an item, a "?" for a Pokémon row with no Pokémon. */
    protected tileGlyph(listing: Listing): string | null {
        if (listing.kind === 'pokemon') return listing.pokemon ? null : '?';
        return this.tileIcon(listing) ? null : TRADE_SUMMARY_ITEM_GLYPH;
    }

    protected iconFailed(itemId: string): void {
        this.brokenIcons.update(ids => new Set(ids).add(itemId));
    }

    protected markFor(listing: Listing): string {
        return this.blocked(listing) ? (BLOCKED_MARKS[listing.status] ?? '✕') : '';
    }

    /** What a focused cell announces: the good, the price, the seller, and any reason. */
    protected cellLabel(listing: Listing): string {
        let label = this.t('story.market.cell.label', {
            good: this.listingLabel(listing),
            price: listing.total,
            seller: this.sellerLabel(listing),
        });
        const origin = this.originWords(listing);
        if (origin) label = this.t('story.market.cell.origin', { label, origin });
        return this.blocked(listing)
            ? this.t('story.market.cell.blocked', { label, status: this.statusLabel(listing) })
            : label;
    }

    /**
     * "Caught in Cobblemon" / "From Twitch" for a Pokémon from another game
     * (`registerOriginBadge` over its register row, owner 2026-12-06): a
     * sealed one may be listed, and a buyer should know. Null otherwise.
     */
    private originWords(listing: Listing): string | null {
        const mark = listing.kind === 'pokemon' ? registerOriginBadge(listing.pokemon?.origin) : null;
        return mark ? this.t(mark.labelKey) : null;
    }

    /** The pane's facts: any reason it cannot be bought, where it came from, then seller, price and dates. */
    private detailSub(listing: Listing): string {
        const parts: string[] = [];
        if (this.blocked(listing)) {
            parts.push(this.t('story.market.detail.blocked', { status: this.statusLabel(listing) }));
        }
        const origin = this.originWords(listing);
        if (origin) parts.push(this.t('story.market.detail.origin', { origin }));
        parts.push(
            this.t('story.market.detail.sub', {
                price: listing.total,
                seller: this.sellerLabel(listing),
                listed: this.dateLabel(listing.createdAt),
                expires: this.dateLabel(listing.expiresAt),
            }),
        );
        if (this.signedIn() && !this.blocked(listing)) {
            const wallet = this.store.postWallet();
            if (this.frozen()) parts.push(this.t('story.market.detail.frozen'));
            else if (wallet !== null && wallet < listing.total) {
                parts.push(this.t('story.market.detail.short', { wallet }));
            }
        }
        return parts.join(' ');
    }

    /** A date, localized; a dash for one the Post sent unreadable. */
    private dateLabel(iso: string): string {
        const date = new Date(iso);
        return Number.isNaN(date.getTime()) ? '—' : date.toLocaleDateString();
    }

    // ─── the cursor and the pane ───

    /** Every way of reaching a cell ends here, so one cursor serves all of them. */
    protected point(index: number): void {
        this.cursor.set(index);
        this.grid()?.pointTo(index);
    }

    /**
     * A cell was pressed: select it, and put focus on the pane's Buy so the
     * next press buys. A listing that cannot be bought keeps focus on its
     * cell, because a disabled control cannot hold it; the pane says why.
     * In the READ phase, for the shop's reason: ngGrid puts focus back on its
     * active cell in an afterRenderEffect of the same render.
     */
    protected openPanel(index: number): void {
        this.point(index);
        afterNextRender(
            {
                read: () => {
                    this.host.nativeElement
                        .querySelector<HTMLElement>('.panel-actions button:not([disabled])')
                        ?.focus();
                },
            },
            { injector: this.injector },
        );
    }

    /** Focus back on the cursor's cell: Escape from the pane, or after a buy. */
    protected returnToShelf(): void {
        const index = this.cursor();
        afterNextRender(() => this.grid()?.restoreCursor(index), { injector: this.injector });
    }

    private panelHoldsFocus(): boolean {
        const active = this.host.nativeElement.ownerDocument.activeElement;
        return !!active && !!this.host.nativeElement.querySelector('.panel')?.contains(active);
    }

    // ─── sorting / paging / filters ───

    /**
     * One Post page, forward or back: the grid's `pageEdge` (the rail's
     * chevrons and the page keys past its last window), and the empty
     * state's `appPmdPager`. The cursor lands on the new page's first cell
     * going forward and its last going back, so it keeps travelling the way
     * the player pushed it, and focus stays in the grid if it was there.
     */
    protected async turnPost(direction: 1 | -1): Promise<void> {
        const hadFocus = this.grid()?.holdsFocus() ?? false;
        const turned = direction === 1 ? this.nextPage() : this.previousPage();
        if (!turned) return;
        await turned;
        if (this.destroyRef.destroyed) return;
        const index = direction === 1 ? 0 : Math.max(0, this.listings().length - 1);
        this.cursor.set(index);
        if (hadFocus) {
            afterNextRender(() => this.grid()?.restoreCursor(index), { injector: this.injector });
        } else {
            this.grid()?.pointTo(index);
        }
    }

    /** Forward a page: the cursor the last answer handed back opens the next. */
    private nextPage(): Promise<void> | null {
        const cursor = this.nextCursor();
        if (!cursor) return null;
        this.trail.update(trail => [...trail, cursor]);
        return this.store.reload();
    }

    /**
     * Back a page. Keyset paging has no "cursor for the previous page", so the
     * trail of cursors already walked is what makes Previous possible at all.
     */
    private previousPage(): Promise<void> | null {
        if (this.trail().length === 0) return null;
        this.trail.update(trail => trail.slice(0, -1));
        return this.store.reload();
    }

    /** Any change to the query invalidates every cursor drawn against the old one. */
    private rewind(): Promise<void> {
        this.trail.set([]);
        this.nextCursor.set(null);
        this.point(0);
        return this.store.reload();
    }

    protected setKind(kind: '' | MarketKind): void {
        if (kind === this.kind()) return;
        this.kind.set(kind);
        void this.rewind();
    }

    /**
     * A new order, said in the live region once its page is in (the reload
     * clears the notice as it lands, so it is said after that).
     */
    protected async setSort(sort: MarketSort): Promise<void> {
        if (sort === this.sort()) return;
        this.sort.set(sort);
        await this.rewind();
        if (this.destroyRef.destroyed || this.sort() !== sort) return;
        const order = this.t(SORTS.find(option => option.value === sort)!.key);
        this.store.notice.set(this.t('story.market.sort.announce', { order }));
    }

    protected setSearch(event: Event): void {
        this.search.set((event.target as HTMLInputElement).value);
    }

    /** Re-run the current counter (Enter in the search box). */
    protected reloadNow(): void {
        void this.rewind();
    }

    // ─── buying ───

    /** The step header for this listing: give, get, with whom, and where it stands. */
    private summaryFor(listing: Listing, status: TradeSummaryStatus): void {
        const get: TradeSummaryLine =
            listing.kind === 'pokemon' && listing.pokemon
                ? {
                      kind: 'pokemon',
                      species: listing.pokemon.species,
                      level: listing.pokemon.mirror?.level ?? null,
                      portrait: portraitOf(listing.pokemon),
                  }
                : { kind: 'item', itemId: listing.itemId ?? '', qty: listing.qty };
        this.store.summary.set({
            give: [{ kind: 'count', label: this.t('story.market.summary.give', { total: listing.total }) }],
            get: [get],
            with: this.sellerLabel(listing),
            status,
        });
    }

    /** The trade in one sentence: the good, the seller, the price, the wallet after, the Vault. */
    private confirmBody(listing: Listing): string {
        const params = {
            good: this.listingLabel(listing),
            seller: this.sellerLabel(listing),
            total: listing.total,
        };
        const wallet = this.store.postWallet();
        if (wallet === null) return this.t('story.market.buy.confirm.bodyUnknown', params);
        if (wallet < listing.total) return this.t('story.market.buy.confirm.bodyShort', { ...params, wallet });
        return this.t('story.market.buy.confirm.body', { ...params, after: wallet - listing.total });
    }

    protected async buy(listing: Listing): Promise<void> {
        if (this.acting || !this.signedIn() || this.frozen() || this.blocked(listing)) return;
        this.acting = true;
        const fromPanel = this.panelHoldsFocus();
        let bought = false;
        try {
            this.summaryFor(listing, { text: this.t('story.market.summary.review'), tone: 'waiting' });
            const confirmed = await this.dialogService.confirm({
                title: this.t('story.market.buy.confirm.title'),
                body: this.confirmBody(listing),
                confirmLabel: this.t('story.market.action.buy'),
                cancelLabel: this.t('story.market.action.dismiss'),
                defaultTo: 'cancel',
            });
            if (!confirmed) {
                this.store.summary.set(null);
                return;
            }
            bought = (await this.market.buy(listing.id)) !== null;
            if (!bought) {
                this.summaryFor(listing, { text: this.t('story.market.summary.refused'), tone: 'refused' });
                this.store.notice.set(this.store.failLine('story.market.buy.fail'));
                await this.store.afterWrite();
                return;
            }
            // A bought good lands in MY Vault; withdrawing it is a separate,
            // deliberate act on the Vault tab (doc 24 §5 one-way door).
            this.summaryFor(listing, { text: this.t('story.market.summary.bought'), tone: 'done' });
            this.store.notice.set(this.t('story.market.buy.ok', { good: this.listingLabel(listing) }));
            await this.store.afterWrite();
        } finally {
            this.acting = false;
            // A listing that left the page leaves the pane on the next one: a
            // second Enter must not buy that. One that somebody else bought
            // meanwhile stays with its Buy disabled, which cannot hold focus.
            if (fromPanel && !this.destroyRef.destroyed) {
                const now = this.selected();
                const canPressAgain = !bought && now?.id === listing.id && !this.blocked(now) && !this.frozen();
                if (!canPressAgain) this.returnToShelf();
            }
        }
    }
}
