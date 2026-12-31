import {
    ChangeDetectionStrategy,
    Component,
    ElementRef,
    Injector,
    afterNextRender,
    computed,
    effect,
    inject,
    linkedSignal,
    signal,
    untracked,
    viewChild,
} from '@angular/core';
import type { Signal } from '@angular/core';
import { Grid, GridCell, GridCellWidget, GridRow } from '@angular/aria/grid';
import { DIALOG_DATA } from '@angular/cdk/dialog';
import { TranslateService } from '@ngx-translate/core';
import { LibGameButtonDirective, LibGameSearchComponent, LibGameStepperComponent } from '@singularity/ngx-ui';
import type { LibGameStepperValueText } from '@singularity/ngx-ui';
import { DialogService } from '../../../../../core/services/dialog/dialog.service';
import { PmdDialogFrameComponent } from '../../../../../shared/components/dialog/pmd-dialog-frame/pmd-dialog-frame.component';
import { PmdCursorListDirective } from '../../../../../shared/components/cursor-list/pmd-cursor-list.directive';
import { PmdCursorRowDirective } from '../../../../../shared/components/cursor-list/pmd-cursor-row.directive';
import { PmdCursorRailComponent } from '../../../../../shared/components/cursor-list/pmd-cursor-rail.component';
import { PmdIconGridDirective } from '../../../../../shared/components/cursor-list/pmd-icon-grid.directive';
import { PmdPagerDirective } from '../../../../../shared/components/cursor-list/pmd-pager.directive';
import { ItemIconComponent } from '../../../../../shared/components/item-icon/item-icon.component';
import { PmdItemShelfComponent } from '../../../../../shared/components/item-icon/item-shelf.component';
import type { ItemShelfDetail } from '../../../../../shared/components/item-icon/item-shelf.component';
import { PmdItemTileComponent } from '../../../../../shared/components/item-icon/item-tile.component';
import { PmdItemTileFitDirective } from '../../../../../shared/components/item-icon/item-tile-fit.directive';
import {
    PmdTradeSummaryComponent,
    TRADE_SUMMARY_ITEM_GLYPH,
} from '../../../../../shared/components/trade-summary/trade-summary.component';
import type {
    TradeSummaryLine,
    TradeSummaryStatus,
} from '../../../../../shared/components/trade-summary/trade-summary.component';
import { describeItem } from '../../../../../shared/config/item-registry';
import { BALANCE } from '../../../../../shared/config/balance.config';
import { hasItemIcon } from '../../../../../shared/lib/items/item-icon';
import { itemNameText } from '../../../../../shared/lib/items/item-name';
import { isTradeable } from '../../../../../shared/lib/items/item-trade';
import { tradeRowMost, wareOfRow, wareRow } from '../../../../../shared/lib/items/ware-trade';
import { clampQty, pickerMax, stepQty } from '../../../../../shared/lib/items/storage-quantity';
import { mintId } from '../../../../../shared/lib/util/mint-id';
import { searchText } from '../../../../../shared/lib/util/search-text';
import { TRADE_FURNITURE } from '../../../services/trade-furniture';
import type { TradeRow } from '../../../lib/trade-protocol';
import type { TradeChange, TradePhase, TradeView } from '../../../lib/trade/trade-machine';

/** One bag stack as the picker sees it. `stickyQty` copies can never be offered. */
export interface TradeBagStack {
    readonly itemId: string;
    readonly qty: number;
    readonly stickyQty: number;
}

/**
 * Everything the dialog can ask for. It never moves an item itself: each
 * call is a request the session (TR-4/TR-5) turns into a machine event, and
 * the answer comes back as the next `TradeView`.
 */
export interface TradeDialogActions {
    /** My whole side, replacing what was on the table. */
    setOffer(rows: readonly TradeRow[]): void;
    toggleReady(): void;
    cancel(): void;
    /** The trade has settled and the player has read the result. */
    done(): void;
}

export interface TradeDialogData {
    readonly view: Signal<TradeView>;
    readonly bag: Signal<readonly TradeBagStack[]>;
    readonly actions: TradeDialogActions;
}

/** A bag cell: the stack, what of it can go on the table, and why not. */
interface TradeCell {
    readonly itemId: string;
    readonly name: string;
    readonly qty: number;
    readonly stickyQty: number;
    /** Copies that may be offered: the loose ones, if the item trades at all. */
    readonly offerable: number;
    /** What is on the table now, 0 if none. */
    readonly offered: number;
    /** Why this stack cannot be offered, or null. */
    readonly blocked: 'untradeable' | 'sticky' | null;
    /** The picture of a piece of the home's furniture; null for an item, whose icon shows it. */
    readonly picture: string | null;
}

/** One row of the partner's side, resolved for display. */
interface TradeLine {
    readonly itemId: string;
    readonly name: string;
    readonly qty: number;
    readonly picture: string | null;
}

/** So many pieces of the home get a search over them. */
const SEARCHED_FROM = 12;

/** The phases before anything moves (the machine's `NEGOTIATING`). */
const NEGOTIATING: readonly TradePhase[] = ['asking', 'asked', 'open'];

/**
 * The trade table (doc 54 §6.3, TR-3). Presentational: it renders a
 * `TradeView` and a bag, and every press is a `TradeDialogActions` call. It
 * knows nothing of the party, the wire or the ledger, which is what lets
 * TR-5 adapt it to the session and this spec drive it with two signals.
 *
 * - **The summary** (`app-pmd-trade-summary`) sits above both sides: what I
 *   give, what I get, who with, and where the trade stands, in words.
 * - **My side** is the bag as a shelf of item tiles with the detail pane
 *   beside it (`app-pmd-item-shelf`, the Kecleon counter's and storage's
 *   layout). A tile is the icon, the name, the count as a badge and, under
 *   the name, how many are on the table. A stack that cannot be offered is
 *   `tone="blocked"` with a lock marker and its reason in the label, never
 *   `disabled`, so it stays reachable. The pane shows the CURSOR's stack:
 *   its facts, its description, a `lib-game-stepper` bounded by
 *   `storage-quantity.ts`'s `pickerMax`, and Put on the table (Change the
 *   amount once it is there) and Remove. Pressing a tile moves focus into
 *   the pane; Escape or B comes back to the tile.
 * - **The home's furniture** (doc 54 §12) is the other shelf of my side: two
 *   toggles choose between them, and a search finds a piece by its name. Only
 *   what is free to give is on it, with the packs' own pictures.
 * - **Their side** is a read-only cursor list of the same tiles.
 * - **Footer:** Ready (a toggle, `aria-pressed`, its name never changes,
 *   its description the whole trade in one sentence), Cancel while nothing
 *   has moved, and Done once the trade has settled.
 * - **The live region** speaks the machine's `lastChange`, keyed by its
 *   `seq`, so the same words twice are announced twice.
 */
@Component({
    selector: 'app-trade-dialog',
    standalone: true,
    changeDetection: ChangeDetectionStrategy.OnPush,
    imports: [
        LibGameButtonDirective,
        LibGameSearchComponent,
        LibGameStepperComponent,
        PmdDialogFrameComponent,
        Grid,
        GridRow,
        GridCell,
        GridCellWidget,
        PmdIconGridDirective,
        PmdPagerDirective,
        PmdCursorListDirective,
        PmdCursorRowDirective,
        PmdCursorRailComponent,
        ItemIconComponent,
        PmdItemShelfComponent,
        PmdItemTileComponent,
        PmdItemTileFitDirective,
        PmdTradeSummaryComponent,
    ],
    template: `
        <app-pmd-dialog-frame [label]="title()" size="full" scroll="none">
            <h2 class="title" pmdDialogHeader>{{ title() }}</h2>

            <!-- The whole trade in four cells. Also where focus is parked
                 when the buttons it was on go away (Ready and Cancel, once
                 items move), so it carries a focus-target tabindex. -->
            <app-pmd-trade-summary
                class="summary"
                tabindex="-1"
                data-lib-focus-target
                [give]="giveLines()"
                [get]="getLines()"
                [with]="view().peer.name"
                [status]="status()" />

            <div class="sides">
                <section class="side mine" [attr.aria-labelledby]="'trade-mine-' + view().id">
                    <div class="mine-head">
                    <h3 class="side-head" [id]="'trade-mine-' + view().id">
                        {{ t('story.trade.mine.heading') }}
                        <span class="badge" [class.on]="view().myReady">{{ readyBadge(view().myReady) }}</span>
                    </h3>

                    @if (view().furniture !== 'mine') {
                    <div class="shelves">
                        <div class="pair" role="group" [attr.aria-label]="t('story.trade.shelf.label')">
                            <button type="button" libGameBtn variant="secondary" class="action" data-shelf="bag" [attr.aria-pressed]="shelf() === 'bag'" (click)="open('bag')">
                                {{ t('story.trade.shelf.bag') }}
                            </button>
                            <button type="button" libGameBtn variant="secondary" class="action" data-shelf="home" [attr.aria-pressed]="shelf() === 'home'" (click)="open('home')">
                                {{ t('story.trade.shelf.home') }}
                            </button>
                        </div>
                        @if (shelf() === 'home' && searchable()) {
                        <lib-game-search
                            class="search"
                            labelHidden
                            [label]="t('packRooms.decor.search')"
                            [placeholder]="t('packRooms.decor.search')"
                            [clearLabel]="t('packRooms.clearSearch')"
                            [value]="query()"
                            (valueChange)="search($event)" />
                        }
                    </div>
                    }
                    </div>

                    <app-pmd-item-shelf [detail]="panelDetail()" (back)="returnToShelf()">
                        <ul
                            class="grid"
                            ngGrid
                            focusMode="roving"
                            rowWrap="nowrap"
                            colWrap="continuous"
                            #grid="appPmdIconGrid"
                            [appPmdIconGrid]="cells()"
                            [appPmdItemTileFit]="cells().length"
                            [ariaLabel]="shelf() === 'bag' ? t('story.trade.mine.bag') : t('story.trade.shelf.home')">
                            @for (row of grid.rows(); track row.index) {
                            <li class="grid-row" ngGridRow [rowIndex]="row.index">
                                @for (slot of row.cells; track slot.item.itemId) {
                                @let cell = slot.item;
                                <span class="cell" ngGridCell [colIndex]="slot.column">
                                    <!-- The tile every item list shares: the
                                         icon (or a parcel glyph, never a
                                         question mark), the name, the count
                                         as the badge, and how many are on
                                         the table under the name. A blocked
                                         stack has the lock marker and the
                                         reason in its label as well as the
                                         dimming (WCAG 1.4.1). -->
                                    <button
                                        type="button"
                                        class="icon"
                                        appPmdItemTile
                                        [name]="cell.name"
                                        [iconId]="hasIcon(cell.itemId) ? cell.itemId : null"
                                        [glyph]="hasIcon(cell.itemId) || shown(cell) ? null : itemGlyph"
                                        [qty]="cell.qty"
                                        [detail]="tileNote(cell)"
                                        [mark]="cell.blocked !== null ? '🔒' : ''"
                                        [tone]="cell.blocked !== null ? 'blocked' : 'plain'"
                                        [active]="slot.active"
                                        [class.offered]="cell.offered > 0"
                                        ngGridCellWidget
                                        [attr.aria-disabled]="cell.blocked !== null ? 'true' : null"
                                        [attr.aria-label]="cellLabel(cell)"
                                        (iconFailed)="iconFailed($event)"
                                        (focus)="point(slot.index)"
                                        (click)="openPanel(slot.index)">
                                        @if (shown(cell); as url) {
                                        <img class="picture" alt="" loading="lazy" [src]="url" (error)="iconFailed(cell.itemId)" />
                                        }
                                    </button>
                                </span>
                                }
                            </li>
                            } @empty {
                            <li class="grid-row" ngGridRow>
                                <span class="cell empty" ngGridCell>{{ emptyText() }}</span>
                            </li>
                            }
                        </ul>
                        <app-pmd-cursor-rail [list]="grid" />

                        <!-- The pane's large icon and its moves: projected, so
                             the slot elements stay outside every @if. -->
                        <ng-container ngProjectAs="[pmdShelfArt]">
                            @if (selected(); as cell) {
                            @if (hasIcon(cell.itemId)) {
                            <app-item-icon class="art" [itemId]="cell.itemId" (failed)="iconFailed(cell.itemId)" />
                            } @else if (shown(cell); as url) {
                            <img class="art picture" alt="" [src]="url" (error)="iconFailed(cell.itemId)" />
                            } @else {
                            <span class="art glyph">{{ itemGlyph }}</span>
                            }
                            }
                        </ng-container>
                        <!-- A page owner (appPmdPager): while focus is in
                             here the triggers step the amount by ten and
                             never turn the shelf behind it. -->
                        <div
                            class="moves"
                            pmdShelfActions
                            appPmdPager
                            (pmdPageTurn)="nudge($event * bigStep)">
                            @if (selected(); as cell) {
                            @if (canPick(cell)) {
                            @if (pickMax() > 1) {
                            <!-- The ngx-ui stepper: Up/Down by one,
                                 PageUp/PageDown by ten, Home/End to the
                                 ends. Enter on the number puts it on the
                                 table; Left/Right go back to the dialog's
                                 walk. -->
                            <lib-game-stepper
                                class="qty"
                                [(value)]="pickQty"
                                [min]="1"
                                [max]="pickMax()"
                                [bigStep]="bigStep"
                                [label]="t('story.trade.qty.label')"
                                [decreaseLabel]="t('story.trade.qty.less')"
                                [increaseLabel]="t('story.trade.qty.more')"
                                [valueText]="qtyText"
                                [spinbuttonAttrs]="spinbuttonAttrs"
                                (keydown)="onStepperKeydown($event, cell)" />
                            }
                            <button
                                type="button"
                                libGameBtn variant="secondary" class="action put"
                                [attr.aria-label]="t('story.trade.pick.putAria', { count: pickQty(), item: cell.name })"
                                (click)="put(cell)">
                                {{ cell.offered > 0 ? t('story.trade.pick.update') : t('story.trade.pick.put') }}
                            </button>
                            }
                            @if (cell.offered > 0 && view().canEdit) {
                            <button
                                type="button"
                                libGameBtn variant="secondary" class="action remove"
                                [attr.aria-label]="t('story.trade.mine.removeAria', { count: cell.offered, item: cell.name })"
                                (click)="remove(cell.itemId)">
                                {{ t('story.trade.mine.remove') }}
                            </button>
                            }
                            }
                        </div>
                    </app-pmd-item-shelf>
                </section>

                <section class="side theirs" [attr.aria-labelledby]="'trade-theirs-' + view().id">
                    <h3 class="side-head" [id]="'trade-theirs-' + view().id">
                        {{ t('story.trade.theirs.heading', { name: view().peer.name }) }}
                        <span class="badge" [class.on]="view().theirReady">{{ readyBadge(view().theirReady) }}</span>
                    </h3>
                    <div class="their-pane">
                        <ul
                            class="rows"
                            [appPmdCursorList]="theirs()"
                            pageSize="auto"
                            #theirList="appPmdCursorList"
                            [ariaLabel]="t('story.trade.theirs.offer', { name: view().peer.name })">
                            @for (slot of theirList.window(); track slot.item.itemId) {
                            @let line = slot.item;
                            <!-- Read-only: the row itself is the stop, and
                                 there is nothing to press on it. -->
                            <li
                                class="their-row"
                                appPmdItemTile
                                data-lib-cursor
                                [appPmdCursorRow]="slot"
                                [name]="line.name"
                                [iconId]="hasIcon(line.itemId) ? line.itemId : null"
                                [glyph]="hasIcon(line.itemId) || shown(line) ? null : itemGlyph"
                                [qty]="line.qty"
                                [attr.aria-label]="t('story.tradeSummary.line.item', { name: line.name, qty: line.qty })"
                                [attr.tabindex]="slot.active ? 0 : -1"
                                (iconFailed)="iconFailed($event)"
                                (focus)="theirList.pointTo(slot.index)">
                                @if (shown(line); as url) {
                                <img class="picture" alt="" [src]="url" (error)="iconFailed(line.itemId)" />
                                }
                            </li>
                            } @empty {
                            <li class="row empty">{{ t('story.trade.theirs.empty', { name: view().peer.name }) }}</li>
                            }
                        </ul>
                        <app-pmd-cursor-rail [list]="theirList" />
                    </div>
                </section>
            </div>

            <div class="footer" pmdDialogFooter>
                <!-- Always in the DOM: a live region speaks only what changes
                     inside it. Beside Ready, which it describes. -->
                <p class="limit" role="status" data-pmd-foot-line [id]="limitId">{{ limitText() }}</p>
                <div class="foot-row">
                    @if (stage() === 'negotiate') {
                    <button
                        type="button"
                        libGameBtn variant="secondary" class="ready"
                        [class.on]="view().myReady"
                        [attr.aria-pressed]="view().myReady"
                        [attr.aria-disabled]="readyBlocked() ? 'true' : null"
                        [attr.aria-describedby]="limitId + ' ' + readyDescId"
                        (click)="toggleReady()">
                        {{ t('story.trade.ready') }}
                    </button>
                    <span class="sr-only" [id]="readyDescId">{{ readyDescription() }}</span>
                    }
                    @if (view().canCancel) {
                    <button type="button" libGameBtn variant="secondary" class="cancel" (click)="cancel()">
                        {{ t('story.trade.cancel') }}
                    </button>
                    }
                    @if (stage() === 'settled') {
                    <button type="button" libGameBtn variant="secondary" class="done" (click)="data.actions.done()">
                        {{ t('story.trade.done') }}
                    </button>
                    }
                </div>
                <p class="live" role="status" aria-live="polite" aria-atomic="true" data-pmd-foot-line>
                    @for (line of live(); track line.seq) {
                    <span>{{ line.text }}</span>
                    }
                </p>
            </div>
        </app-pmd-dialog-frame>
    `,
    styles: [
        `
            /* The gap between tiles, the one the tile fit counts with. */
            app-pmd-dialog-frame {
                --pmd-icon-gap: var(--ui-space-2, 4px);
            }

            .title {
                margin: 0 0 var(--ui-space-3);
                font-size: calc(18px * var(--ui-font-scale, 1));
            }

            .summary {
                flex: 0 0 auto;
                margin-bottom: var(--ui-space-4);
            }

            /* Two columns side by side; stacked on a portrait screen (a
               390x844 phone), where two columns would leave each shelf one
               tile wide. */
            .sides {
                display: flex;
                flex: 1;
                min-height: 0;
                gap: calc(10px * var(--ui-chrome, 1));
            }

            @media (orientation: portrait) {
                .sides {
                    flex-direction: column;
                }

                .theirs {
                    flex: 0 0 auto;
                    padding-left: 0;
                    padding-top: var(--ui-space-3);
                    border-left: none;
                    border-top: 1px solid rgba(255, 255, 255, 0.25);
                }
            }

            .side {
                display: flex;
                flex-direction: column;
                min-width: 0;
                min-height: 0;
            }

            .mine {
                flex: 3 1 0;
            }

            .theirs {
                flex: 1 1 0;
                padding-left: calc(10px * var(--ui-chrome, 1));
                border-left: 1px solid rgba(255, 255, 255, 0.25);
            }

            .side-head {
                display: flex;
                align-items: center;
                gap: var(--ui-space-4);
                margin: 0 0 var(--ui-space-2);
                font-size: calc(13px * var(--ui-font-scale, 1));
                line-height: 1.2;
            }

            .badge {
                padding: 1px var(--ui-space-3);
                border: 1px solid rgba(255, 255, 255, 0.3);
                border-radius: var(--ui-radius-sm);
                font-size: max(var(--ui-text-floor, 0px), calc(10px * var(--ui-font-scale, 1)));
                line-height: 1.2;
                opacity: 0.75;
            }

            .badge.on {
                border-color: var(--pmd-ok);
                color: var(--pmd-ok);
                opacity: 1;
            }

            /* No flex or overflow here: PmdIconGridDirective host-binds
               flex: 1 1 0, min-height: 0 and overflow: hidden, so the
               measured box is what the pane left. */
            .grid {
                list-style: none;
                margin: 0;
                padding: 0;
                display: flex;
                flex-direction: column;
                row-gap: var(--pmd-icon-gap);
            }

            .grid-row {
                display: flex;
                flex-wrap: nowrap;
                column-gap: var(--pmd-icon-gap);
                flex: 0 0 auto;
                /* Centered once the cells stopped growing (appPmdIconGrid). */
                margin-inline-start: var(--pmd-icon-inset, 0);
            }

            /* Only the tile's wrapper: the tile is a FIXED box the fit
               directive sizes, so no min-width here. Padding stated: a
               gridcell carries tabindex -1, which the global ring-clearance
               floor matches, and the clearance belongs to the button. */
            .cell {
                display: block;
                flex: 0 0 auto;
                box-sizing: border-box;
                padding: 0;
            }

            .cell.empty {
                flex: 1 1 auto;
                padding: var(--lib-game-ring-clearance);
                color: rgba(255, 255, 255, 0.75);
                font-size: max(var(--ui-text-floor, 0px), calc(11px * var(--ui-font-scale, 1)));
                line-height: 1.2;
            }

            /* On the table: a gold edge, beside the words under the name. */
            .icon.offered {
                border-color: var(--pmd-gold);
            }

            /* The heading, which of the two my side shows, and the search over
               the home's: one line where there is room, so the list keeps its
               height on a short window. */
            .mine-head {
                display: flex;
                flex-wrap: wrap;
                align-items: center;
                column-gap: var(--ui-space-4);
                margin-bottom: var(--ui-space-2);
            }

            .mine-head .side-head {
                margin-bottom: 0;
            }

            .shelves {
                display: flex;
                flex: 1 1 auto;
                flex-wrap: wrap;
                align-items: center;
                gap: var(--ui-space-2) var(--ui-space-3);
            }

            .pair {
                display: flex;
                gap: var(--ui-space-2);
            }

            .search {
                flex: 1 1 calc(120px * var(--ui-font-scale, 1));
                min-width: 0;
            }

            /* The packs' pictures are photographs of a model, not pixel art. */
            .picture {
                width: 100%;
                height: 100%;
                object-fit: contain;
                image-rendering: auto;
            }

            /* The pane's large icon, projected into the shelf's thumbnail. */
            .art {
                width: 100%;
                height: 100%;
            }

            .art.glyph {
                display: flex;
                align-items: center;
                justify-content: center;
                line-height: 1;
            }

            /* The moves are projected through this wrapper (the page owner
               the stepper needs); it draws no box of its own. */
            .moves {
                display: contents;
            }

            .qty {
                font-size: calc(13px * var(--ui-font-scale, 1));
                line-height: 1.2;
            }

            .action {
                font-size: max(var(--ui-text-floor, 0px), calc(11px * var(--ui-font-scale, 1)));
                line-height: 1;
                padding: var(--ui-space-3) calc(10px * var(--ui-chrome, 1));
                min-height: var(--ui-target-min, 24px);
            }

            .their-pane {
                display: flex;
                flex-direction: column;
                flex: 1 1 0;
                min-height: calc(56px * var(--ui-font-scale, 1));
            }

            .rows {
                list-style: none;
                margin: 0;
                padding: 0;
                display: flex;
                flex-direction: column;
                gap: var(--ui-space-1);
            }

            /* The shared tile, as a full-width read-only row. */
            .their-row {
                width: 100%;
                flex: 0 0 auto;
            }

            .row.empty {
                padding: var(--ui-space-2);
                opacity: 0.75;
                font-size: max(var(--ui-text-floor, 0px), calc(11px * var(--ui-font-scale, 1)));
                line-height: 1.2;
            }

            .footer {
                display: flex;
                flex-direction: column;
                gap: var(--ui-space-2, 4px);
            }

            .foot-row {
                display: flex;
                justify-content: flex-end;
                gap: var(--ui-space-4);
            }

            .ready,
            .cancel,
            .done {
                flex: 0 0 auto;
                padding: var(--ui-space-3) calc(14px * var(--ui-chrome, 1));
                font-size: calc(12px * var(--ui-font-scale, 1));
                line-height: 1;
                min-height: var(--ui-target-min, 24px);
            }

            .ready.on {
                border-color: var(--pmd-ok);
                color: var(--pmd-ok);
            }

            .ready[aria-disabled='true'] {
                opacity: 0.45;
                cursor: default;
            }

            .limit {
                margin: 0;
                color: var(--pmd-warn);
                font-size: max(var(--ui-text-floor, 0px), calc(11px * var(--ui-font-scale, 1)));
                line-height: 1.3;
            }

            .live {
                margin: 0;
                min-height: calc(1.3 * 11px * var(--ui-font-scale, 1));
                font-size: max(var(--ui-text-floor, 0px), calc(11px * var(--ui-font-scale, 1)));
                line-height: 1.3;
                opacity: 0.85;
            }
        `,
    ],
})
export class TradeDialogComponent {
    protected readonly data = inject<TradeDialogData>(DIALOG_DATA);
    private readonly trans = inject(TranslateService);
    private readonly dialog = inject(DialogService);
    private readonly injector = inject(Injector);
    private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);

    /** The stepper's big step (PageUp/PageDown, and the triggers through `appPmdPager`). */
    protected readonly bigStep = BALANCE.storageQtyBigStep;
    protected readonly itemGlyph = TRADE_SUMMARY_ITEM_GLYPH;
    protected readonly readyDescId = `trade-ready-desc-${mintId()}`;
    protected readonly limitId = `trade-limit-${mintId()}`;
    /** The dialog walk leaves Up/Down to the number (`DialogService`'s arrow owners). */
    protected readonly spinbuttonAttrs = {
        'data-pmd-arrow-owner': true,
        'aria-keyshortcuts': 'PageUp PageDown Home End',
    } as const;
    protected readonly qtyText: LibGameStepperValueText = (count, { max }) =>
        this.t('story.trade.qty.valuetext', { count, max: max ?? count });

    protected readonly view = this.data.view;
    private readonly furniture = inject(TRADE_FURNITURE);
    /** Which of my things the shelf shows. */
    protected readonly shelf = signal<'bag' | 'home'>('bag');
    protected readonly query = signal('');
    /** The home has more to give than one look finds. */
    protected readonly searchable = computed(() => (this.furniture.pieces()?.length ?? 0) > SEARCHED_FROM);

    protected t(key: string, params?: Record<string, string | number>): string {
        return this.trans.instant(key, params) as string;
    }

    /** In the player's language; the offer on the wire is ids. */
    private itemName(itemId: string): string {
        const ware = wareOfRow(itemId);
        if (ware !== null) return this.furniture.name(ware);
        return itemNameText(itemId, (key, params) => this.t(key, params));
    }

    protected readonly title = computed(() =>
        this.t('story.trade.title', { name: this.view().peer.name }),
    );

    /** What is on my side of the table, by item. */
    private readonly offeredQty = computed(() => new Map(this.view().mine));

    protected readonly theirs = computed<TradeLine[]>(() =>
        this.view().theirs.map(([itemId, qty]) => ({ itemId, name: this.itemName(itemId), qty, picture: this.pictureOf(itemId) })),
    );

    protected readonly cells = computed<TradeCell[]>(() => (this.shelf() === 'home' && this.view().furniture !== 'mine' ? this.homeCells() : this.bagCells()));

    private readonly bagCells = computed<TradeCell[]>(() => {
        const offered = this.offeredQty();
        const cells: TradeCell[] = this.data.bag().map(stack => {
            const loose = Math.max(0, stack.qty - stack.stickyQty);
            const blocked = !isTradeable(stack.itemId) ? 'untradeable' : loose <= 0 ? 'sticky' : null;
            return {
                itemId: stack.itemId,
                name: this.itemName(stack.itemId),
                qty: stack.qty,
                stickyQty: stack.stickyQty,
                offerable: blocked === null ? loose : 0,
                offered: offered.get(stack.itemId) ?? 0,
                blocked,
                picture: null,
            };
        });
        // A row on the table whose stack is no longer in the bag (the bag
        // is re-read on each phase change) still needs a tile, or nothing
        // could take it off again.
        const inBag = new Set(cells.map(cell => cell.itemId));
        for (const [itemId, qty] of this.view().mine) {
            if (inBag.has(itemId) || wareOfRow(itemId) !== null) continue;
            cells.push({ itemId, name: this.itemName(itemId), qty: 0, stickyQty: 0, offerable: 0, offered: qty, blocked: null, picture: null });
        }
        return cells;
    });

    /** What the home has to give, and what of it is on the table, whether or not it still has it. */
    private readonly homeCells = computed<TradeCell[]>(() => {
        const offered = this.offeredQty();
        const cell = (itemId: string, name: string, free: number): TradeCell => ({
            itemId, name, qty: free, stickyQty: 0, offerable: free, offered: offered.get(itemId) ?? 0, blocked: null, picture: this.pictureOf(itemId),
        });
        const free = this.view().furniture === 'yes' ? this.furniture.pieces() ?? [] : [];
        const cells = free.map(({ ware, name, free: count }) => cell(wareRow(ware), name, count));
        const listed = new Set(cells.map(({ itemId }) => itemId));
        for (const [itemId] of this.view().mine) if (wareOfRow(itemId) !== null && !listed.has(itemId)) cells.push(cell(itemId, this.itemName(itemId), 0));
        const wanted = searchText(this.query()).trim();
        return wanted ? cells.filter(({ name }) => searchText(name).includes(wanted)) : cells;
    });

    /** Why the shelf is bare. */
    protected readonly emptyText = computed(() => {
        if (this.shelf() === 'bag') return this.t('story.trade.mine.bagEmpty');
        if (this.view().furniture === 'theirs') return this.t('story.trade.furniture.theirGame', { name: this.view().peer.name });
        if (this.furniture.pieces() === null) return this.t('story.trade.furniture.unreachable');
        if (this.furniture.decorating()) return this.t('story.trade.furniture.decorating');
        return this.t(this.query().trim() ? 'story.trade.furniture.noMatch' : 'story.trade.furniture.none');
    });

    protected open(shelf: 'bag' | 'home'): void {
        this.shelf.set(shelf);
        this.point(0);
    }

    protected search(query: string): void {
        this.query.set(query);
        this.point(0);
    }

    private pictureOf(itemId: string): string | null {
        const ware = wareOfRow(itemId);
        return ware === null ? null : this.furniture.picture(ware);
    }

    /** Its picture, unless that would not load. */
    protected shown({ itemId, picture }: Pick<TradeCell, 'itemId' | 'picture'>): string | null {
        return this.brokenIcons().has(itemId) ? null : picture;
    }

    private summaryLines(rows: readonly TradeRow[]): TradeSummaryLine[] {
        return rows.map(([itemId, qty]) => {
            const ware = wareOfRow(itemId);
            return ware === null ? { kind: 'item', itemId, qty } : { kind: 'piece', name: this.itemName(itemId), picture: this.furniture.picture(ware), qty };
        });
    }

    // ─── the summary and the Ready sentence ───

    protected readonly giveLines = computed(() => this.summaryLines(this.view().mine));
    protected readonly getLines = computed(() => this.summaryLines(this.view().theirs));

    /**
     * Where the trade stands, for the summary's status cell: not ready, ready
     * and waiting, both ready and handing over, done, or the result line.
     */
    protected readonly status = computed<TradeSummaryStatus>(() => {
        const view = this.view();
        const name = view.peer.name;
        if (view.handingOver) return { text: this.t('story.trade.summary.handingOver'), tone: 'ready' };
        switch (view.phase) {
            case 'asking':
                return { text: this.t('story.trade.state.asking', { name }), tone: 'waiting' };
            case 'asked':
            case 'open':
                if (view.myReady && view.theirReady) {
                    return { text: this.t('story.trade.summary.handingOver'), tone: 'ready' };
                }
                if (view.myReady) return { text: this.t('story.trade.summary.waiting', { name }), tone: 'waiting' };
                if (view.theirReady) {
                    return { text: this.t('story.trade.summary.theirReady', { name }), tone: 'idle' };
                }
                return { text: this.t('story.trade.summary.notReady'), tone: 'idle' };
            case 'escrowing':
            case 'escrowed':
            case 'committing':
                return { text: this.t('story.trade.summary.handingOver'), tone: 'ready' };
            case 'committed':
            case 'done':
                return { text: this.t('story.trade.summary.done'), tone: 'done' };
            default:
                return { text: this.phaseText(view.phase, name, true) ?? '', tone: 'refused' };
        }
    });

    /** The Ready toggle's description: the whole trade in one sentence. */
    protected readonly readyDescription = computed(() => {
        const view = this.view();
        return this.t('story.trade.readyLine.sentence', {
            give: this.rowsText(view.mine),
            get: this.rowsText(view.theirs),
            name: view.peer.name,
        });
    });

    private rowsText(rows: readonly TradeRow[]): string {
        if (rows.length === 0) return this.t('story.trade.readyLine.nothing');
        return rows
            .map(([itemId, count]) => this.t('story.trade.readyLine.item', { count, item: this.itemName(itemId) }))
            .join(', ');
    }

    /**
     * Negotiating, items moving, or over. Ready shows only while
     * negotiating, Done only once over; between them the summary says
     * "Both ready, handing over" and nothing can be pressed.
     */
    protected readonly stage = computed<'negotiate' | 'moving' | 'settled'>(() => {
        const view = this.view();
        if (view.handingOver) return 'moving';
        return NEGOTIATING.includes(view.phase) ? 'negotiate' : 'settled';
    });

    /** Ready says no while nothing can be edited, the table is bare, or a side would take in too much today. */
    protected readonly readyBlocked = computed(() => {
        const view = this.view();
        return !view.canEdit || (view.mine.length === 0 && view.theirs.length === 0) || view.overLimit !== null || view.stop !== null;
    });

    /** Why the day's limit on goods from other players (doc 100 §4.8) or my home holds Ready back, or ''. */
    protected readonly limitText = computed(() => {
        const { overLimit: over, stop } = this.view();
        if (over === null && stop !== null) return this.t(`story.trade.furniture.stop.${stop}`);
        if (over === null) return '';
        const params = {
            name: this.view().peer.name,
            items: over.items,
            room: over.room,
            max: BALANCE.partyGoods.itemsPerDay,
        };
        if (over.side === 'mine') {
            return over.room === 0
                ? this.t('story.trade.limit.mineNone', params)
                : this.t('story.trade.limit.mine', params);
        }
        return over.room === 0
            ? this.t('story.trade.limit.theirsNone', params)
            : this.t('story.trade.limit.theirs', params);
    });

    // ─── the cursor and the pane ───

    private readonly cursor = signal(0);
    private readonly grid = viewChild<PmdIconGridDirective<TradeCell>>('grid');

    /** The stack the pane shows: the cursor's. Null for an empty bag (no pane). */
    protected readonly selected = computed<TradeCell | null>(() => {
        const cells = this.cells();
        return cells[Math.min(this.cursor(), cells.length - 1)] ?? null;
    });

    /**
     * The ceiling for the selected stack: the loose copies, and never more
     * than the receiving parser accepts for one row.
     */
    protected readonly pickMax = computed(() => {
        const cell = this.selected();
        if (!cell) return 0;
        return pickerMax(cell.offerable, tradeRowMost(cell.itemId, BALANCE.trade.maxRows));
    });

    /**
     * The amount picked. It starts at what is on the table (or one) and
     * starts again only when the cursor's stack, its amount on the table or
     * its ceiling changes, so the partner editing their side does not reset
     * a number the player is in the middle of choosing.
     */
    protected readonly pickQty = linkedSignal({
        source: computed(() => {
            const cell = this.selected();
            return cell ? `${cell.itemId}|${cell.offered}|${this.pickMax()}` : '';
        }),
        computation: () =>
            untracked(() => {
                const cell = this.selected();
                return cell ? clampQty(cell.offered > 0 ? cell.offered : 1, this.pickMax()) : 0;
            }),
    });

    /** The table holds `maxRows` kinds, and this stack is not one of them. */
    private tableFullFor(cell: TradeCell): boolean {
        return cell.offered === 0 && this.view().mine.length >= BALANCE.trade.maxRows;
    }

    /** Whether the pane offers the stepper and Put for this stack. */
    protected canPick(cell: TradeCell): boolean {
        return this.view().canEdit && cell.blocked === null && cell.offerable > 0 && !this.tableFullFor(cell);
    }

    protected readonly panelDetail = computed<ItemShelfDetail | null>(() => {
        const cell = this.selected();
        if (!cell) return null;
        return {
            label: this.t('story.trade.pane.label', { item: cell.name }),
            title: cell.name,
            sub: this.paneFacts(cell),
            description: wareOfRow(cell.itemId) === null ? describeItem(cell.itemId) : '',
            itemId: cell.itemId,
        };
    });

    constructor() {
        // Ready and Cancel leave the footer once items move, and Done
        // arrives when they settle. Focus on a button that went is focus on
        // <body>, so it is put where the trade now is.
        effect(() => {
            const stage = this.stage();
            if (stage === 'negotiate') return;
            untracked(() => afterNextRender(
                () => {
                    const doc = this.host.nativeElement.ownerDocument;
                    const active = doc.activeElement;
                    const lost = active === null || active === doc.body;
                    if (!lost && !this.host.nativeElement.contains(active)) return;
                    if (stage === 'settled') {
                        this.host.nativeElement.querySelector<HTMLElement>('.done')?.focus();
                    } else if (lost) {
                        this.host.nativeElement.querySelector<HTMLElement>('.summary')?.focus();
                    }
                },
                { injector: this.injector },
            ));
        });
    }

    // ─── words ───

    protected readyBadge(ready: boolean): string {
        return ready ? this.t('story.trade.badge.ready') : this.t('story.trade.badge.notReady');
    }

    private reasonText(cell: TradeCell): string {
        switch (cell.blocked) {
            case 'untradeable':
                return this.t('story.trade.reason.untradeable');
            case 'sticky':
                return this.t('story.trade.reason.sticky');
            default:
                return '';
        }
    }

    /** The tile's line under the name: on the table, or why it cannot go. */
    protected tileNote(cell: TradeCell): string {
        if (cell.offered > 0) return this.t('story.trade.mine.onTable', { count: cell.offered });
        if (cell.blocked === 'untradeable') return this.t('story.trade.mine.tile.untradeable');
        if (cell.blocked === 'sticky') return this.t('story.trade.mine.tile.sticky');
        return '';
    }

    /** The whole cell in words: what a screen reader hears on focus. */
    protected cellLabel(cell: TradeCell): string {
        const parts = [`${cell.name}, ×${cell.qty}`];
        if (cell.offered > 0) parts.push(this.t('story.trade.mine.onTable', { count: cell.offered }));
        if (cell.blocked !== null) {
            parts.push(this.reasonText(cell));
        } else if (cell.stickyQty > 0) {
            parts.push(this.t('story.trade.mine.looseOnly', { count: cell.offerable }));
        }
        return parts.join(' · ');
    }

    /** The pane's facts under the name: the count, the table, and any reason. */
    private paneFacts(cell: TradeCell): string {
        const parts = [this.t(wareOfRow(cell.itemId) === null ? 'story.trade.pane.inBag' : 'story.trade.furniture.free', { count: cell.qty })];
        if (cell.offered > 0) parts.push(this.t('story.trade.mine.onTable', { count: cell.offered }));
        if (cell.blocked !== null) {
            parts.push(this.reasonText(cell));
        } else if (cell.stickyQty > 0) {
            parts.push(this.t('story.trade.mine.looseOnly', { count: cell.offerable }));
        }
        if (cell.blocked === null && this.tableFullFor(cell)) {
            parts.push(this.t('story.trade.notice.full', { max: BALANCE.trade.maxRows }));
        } else if (cell.blocked === null && !this.view().canEdit && this.stage() === 'negotiate') {
            parts.push(this.t('story.trade.pane.locked'));
        }
        return parts.join(' · ');
    }

    /**
     * A phase in words. `standing` asks for the line that STAYS on screen,
     * which for `open` is nothing and for the partner's `done` (after
     * `committed` already said so) is still "complete"; the live region
     * passes false and announces each news once.
     */
    private phaseText(phase: TradePhase, name: string, standing: boolean): string | null {
        switch (phase) {
            case 'asking':
                return this.t('story.trade.state.asking', { name });
            case 'asked':
                return null;
            case 'open':
                return standing ? null : this.t('story.trade.live.joined', { name });
            case 'escrowing':
            case 'committing':
                return this.t('story.trade.state.handingOver');
            case 'escrowed':
                return standing ? this.t('story.trade.state.handingOver') : null;
            case 'committed':
                return this.t('story.trade.result.done');
            case 'done':
                return standing || this.view().role === 'requester'
                    ? this.t('story.trade.result.done')
                    : null;
            case 'refunded':
                return this.t(this.view().mine.some(([row]) => wareOfRow(row) !== null) ? 'story.trade.furniture.refunded' : 'story.trade.result.refunded');
            case 'reclaimed':
                return this.t('story.trade.result.reclaimed');
            case 'void':
                return this.t('story.trade.result.void');
            case 'cancelled':
                return this.t('story.trade.result.cancelled');
            case 'declined':
                return this.t('story.trade.result.declined', { name });
            case 'busy':
                return this.t('story.trade.result.busy', { name });
        }
    }

    private changeText(change: TradeChange, name: string): string | null {
        switch (change.c) {
            case 'theirOffer': {
                const lines = change.delta.map(d => {
                    const item = this.itemName(d.itemId);
                    if (d.from === 0) return this.t('story.trade.live.added', { name, count: d.to, item });
                    if (d.to === 0) return this.t('story.trade.live.removed', { name, item });
                    return this.t('story.trade.live.changed', { name, count: d.to, item });
                });
                if (change.clearedReady) lines.push(this.t('story.trade.live.theirChangeClearedReady'));
                return lines.length > 0 ? lines.join(' ') : null;
            }
            case 'readyCleared':
                return this.t('story.trade.live.readyCleared');
            case 'theirReady':
                return this.t('story.trade.live.theirReady', { name });
            case 'theirUnready':
                return this.t('story.trade.live.theirUnready', { name });
            case 'phase':
                return this.phaseText(change.phase, name, false);
        }
    }

    /**
     * The live region's one line, keyed by the change's `seq`: a new seq is
     * a new text node, which is what makes a repeat of the same words
     * announce again rather than read as no change.
     */
    protected readonly live = computed<{ seq: number; text: string }[]>(() => {
        const view = this.view();
        const last = view.lastChange;
        if (!last) return [];
        const text = this.changeText(last.change, view.peer.name);
        return text ? [{ seq: last.seq, text }] : [];
    });

    // ─── icons ───

    private readonly brokenIcons = signal(new Set<string>());

    protected hasIcon(itemId: string): boolean {
        return hasItemIcon(itemId) && !this.brokenIcons().has(itemId);
    }

    protected iconFailed(itemId: string): void {
        this.brokenIcons.update(ids => new Set(ids).add(itemId));
    }

    // ─── the shelf and the pane ───

    /** Every way of reaching a tile ends here, so one cursor serves all of them. */
    protected point(index: number): void {
        this.cursor.set(index);
        this.grid()?.pointTo(index);
    }

    /**
     * A tile was pressed (a click, a tap, Enter, Space or the pad's A):
     * point at it and put focus in the pane, on the number when there is a
     * choice of how many and on the first move otherwise. A stack with no
     * move (blocked, the table full, nothing editable) keeps focus on its
     * tile; the pane says why.
     */
    protected openPanel(index: number): void {
        this.point(index);
        // The READ phase: ngGrid puts focus back on its active cell in an
        // afterRenderEffect of the same render a press causes, and a hook
        // that ran before it would lose the focus to it.
        afterNextRender({ read: () => this.focusPane() }, { injector: this.injector });
    }

    private focusPane(): void {
        const pane = this.host.nativeElement.querySelector('.panel-actions');
        const target =
            pane?.querySelector<HTMLElement>('lib-game-stepper [role="spinbutton"]') ??
            pane?.querySelector<HTMLElement>('button.action');
        target?.focus();
    }

    /** Focus back on the cursor's tile (Escape or B from the pane, or a move made). */
    protected returnToShelf(): void {
        const index = this.cursor();
        afterNextRender(() => this.grid()?.restoreCursor(index), { injector: this.injector });
    }

    protected nudge(delta: number): void {
        if (this.pickMax() <= 0) return;
        this.pickQty.set(stepQty(this.pickQty(), delta, this.pickMax()));
    }

    /**
     * The keys the stepper leaves to its host, on its number only (the
     * minus and plus are buttons the dialog already walks and presses):
     * Enter puts that many on the table, Left/Right walk the dialog.
     */
    protected onStepperKeydown(event: KeyboardEvent, cell: TradeCell): void {
        if ((event.target as HTMLElement | null)?.getAttribute('role') !== 'spinbutton') return;
        switch (event.key) {
            case 'Enter':
                this.put(cell);
                break;
            case 'ArrowLeft':
            case 'ArrowRight':
                this.dialog.walkFocus(event.key === 'ArrowRight' ? 1 : -1);
                break;
            default:
                return;
        }
        event.preventDefault();
        event.stopPropagation();
    }

    // ─── the actions ───

    /** Put the picked amount of a stack on the table, replacing what of it was there. */
    protected put(cell: TradeCell): void {
        if (!this.canPick(cell)) return;
        const amount = clampQty(this.pickQty(), this.pickMax());
        if (amount <= 0) return;
        const rows = this.view().mine.filter(([itemId]) => itemId !== cell.itemId);
        if (rows.length >= BALANCE.trade.maxRows) return;
        this.data.actions.setOffer([...rows, [cell.itemId, amount]]);
        this.returnToShelf();
    }

    protected remove(itemId: string): void {
        if (!this.view().canEdit) return;
        this.data.actions.setOffer(this.view().mine.filter(([id]) => id !== itemId));
        this.returnToShelf();
    }

    protected toggleReady(): void {
        if (this.readyBlocked()) return;
        this.data.actions.toggleReady();
    }

    protected cancel(): void {
        if (!this.view().canCancel) return;
        this.data.actions.cancel();
    }
}
