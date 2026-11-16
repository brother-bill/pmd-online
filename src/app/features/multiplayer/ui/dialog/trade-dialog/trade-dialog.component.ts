import {
    ChangeDetectionStrategy,
    Component,
    DestroyRef,
    ElementRef,
    Injector,
    afterNextRender,
    computed,
    effect,
    inject,
    signal,
    untracked,
    viewChild,
} from '@angular/core';
import type { Signal } from '@angular/core';
import { Grid, GridCell, GridCellWidget, GridRow } from '@angular/aria/grid';
import { DIALOG_DATA } from '@angular/cdk/dialog';
import { TranslateService } from '@ngx-translate/core';
import { DialogService } from '../../../../../core/services/dialog/dialog.service';
import { PmdDialogFrameComponent } from '../../../../../shared/components/dialog/pmd-dialog-frame/pmd-dialog-frame.component';
import { PmdCursorListDirective } from '../../../../../shared/components/cursor-list/pmd-cursor-list.directive';
import { PmdCursorRowDirective } from '../../../../../shared/components/cursor-list/pmd-cursor-row.directive';
import { PmdCursorRailComponent } from '../../../../../shared/components/cursor-list/pmd-cursor-rail.component';
import { PmdIconGridDirective } from '../../../../../shared/components/cursor-list/pmd-icon-grid.directive';
import { PmdPagerDirective } from '../../../../../shared/components/cursor-list/pmd-pager.directive';
import { ItemIconComponent } from '../../../../../shared/components/item-icon/item-icon.component';
import { describeItem, getItemDef } from '../../../../../shared/config/item-registry';
import { BALANCE } from '../../../../../shared/config/balance.config';
import { hasItemIcon } from '../../../../../shared/lib/items/item-icon';
import { isTradeable } from '../../../../../shared/lib/items/item-trade';
import { stackCapFor } from '../../../../../shared/lib/items/item-stacking';
import { clampQty, pickerMax, stepQty } from '../../../../../shared/lib/items/storage-quantity';
import type { TradeRow } from '../../../lib/trade-protocol';
import type { TradeChange, TradePhase, TradeView } from '../../../lib/trade/trade-machine';
import { LibGameButtonDirective } from '@singularity/ngx-ui';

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
}

/** One row on either side of the table, resolved for display. */
interface TradeLine {
    readonly itemId: string;
    readonly name: string;
    readonly qty: number;
}

/** The phases before anything moves (the machine's `NEGOTIATING`). */
const NEGOTIATING: readonly TradePhase[] = ['asking', 'asked', 'open'];

function itemName(itemId: string): string {
    return getItemDef(itemId)?.name ?? itemId;
}

/**
 * The trade table (doc 54 §6.3, TR-3). Presentational: it renders a
 * `TradeView` and a bag, and every press is a `TradeDialogActions` call. It
 * knows nothing of the party, the wire or the ledger, which is what lets
 * TR-5 adapt it to the session and this spec drive it with two signals.
 *
 * - **My side** is the bag as an icon grid (the storage dialog's shape).
 *   A stack that cannot be offered is dimmed and `aria-disabled`, never
 *   `disabled`, so it stays reachable and its reason is on focus: in the
 *   cell's own label and in the info line. A picked stack opens the shared
 *   quantity spinbutton over the grid; its bounds are `storage-quantity.ts`'s.
 *   What I offer is a cursor list under it, one Remove per row.
 * - **Their side** is a read-only cursor list.
 * - **Footer:** Ready (a toggle, `aria-pressed`, its name never changes),
 *   Cancel while nothing has moved, and Done once the trade has settled.
 * - **The live region** speaks the machine's `lastChange`, keyed by its
 *   `seq`, so the same words twice are announced twice.
 */
@Component({
    selector: 'app-trade-dialog',
    standalone: true,
    changeDetection: ChangeDetectionStrategy.OnPush,
    imports: [LibGameButtonDirective, 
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
    ],
    template: `
        <app-pmd-dialog-frame [label]="title()" size="full" scroll="none">
            <h2 class="title" pmdDialogHeader>{{ title() }}</h2>

            <div class="sides">
                <section class="side mine" [attr.aria-labelledby]="'trade-mine-' + view().id">
                    <h3 class="side-head" [id]="'trade-mine-' + view().id">
                        {{ t('story.trade.mine.heading') }}
                        <span class="badge" [class.on]="view().myReady">{{ readyBadge(view().myReady) }}</span>
                    </h3>

                    <div class="pane">
                        <ul
                            class="grid"
                            ngGrid
                            focusMode="roving"
                            rowWrap="nowrap"
                            colWrap="continuous"
                            #grid="appPmdIconGrid"
                            [appPmdIconGrid]="cells()"
                            [ariaLabel]="t('story.trade.mine.bag')">
                            @for (row of grid.rows(); track row.index) {
                            <li class="grid-row" ngGridRow [rowIndex]="row.index">
                                @for (slot of row.cells; track slot.item.itemId) {
                                @let cell = slot.item;
                                <span class="cell" ngGridCell [colIndex]="slot.column">
                                    <button
                                        type="button"
                                        class="icon"
                                        [class.pmd-cursor-active]="slot.active"
                                        [class.dimmed]="cell.blocked !== null"
                                        [class.offered]="cell.offered > 0"
                                        ngGridCellWidget
                                        [attr.aria-disabled]="cell.blocked !== null || !view().canEdit ? 'true' : null"
                                        [attr.aria-label]="cellLabel(cell)"
                                        (pointerenter)="hoverCell($event, grid, slot.index)"
                                        (focus)="point(slot.index)"
                                        (click)="openPanel(cell, slot.index)">
                                        @if (hasIcon(cell.itemId)) {
                                        <app-item-icon
                                            class="art"
                                            [itemId]="cell.itemId"
                                            (failed)="iconFailed(cell.itemId)" />
                                        } @else {
                                        <span class="art placeholder" aria-hidden="true">?</span>
                                        }
                                        <span class="qty" aria-hidden="true">{{ cell.qty }}</span>
                                        <!-- A marker as well as the dimming, never
                                             the dimming alone (WCAG 1.4.1); the
                                             words are in the label. -->
                                        @if (cell.blocked !== null) {
                                        <span class="mark" aria-hidden="true">🔒</span>
                                        }
                                    </button>
                                </span>
                                }
                            </li>
                            } @empty {
                            <li class="grid-row" ngGridRow>
                                <span class="cell empty" ngGridCell>{{ t('story.trade.mine.bagEmpty') }}</span>
                            </li>
                            }
                        </ul>
                        <app-pmd-cursor-rail [list]="grid" />

                        @if (panelCell(); as cell) {
                        <!-- Over the grid, not instead of it: the storage
                             dialog's reasoning (a flow sibling would shrink
                             the box the grid measured). -->
                        <div
                            class="panel"
                            role="group"
                            appPmdPager
                            (pmdPageTurn)="nudge($event * bigStep)"
                            [attr.aria-label]="t('story.trade.pick.label', { item: cell.name })"
                            (keydown)="onPanelKeydown($event)">
                            <button
                                type="button"
                                libGameBtn variant="secondary" class="panel-close"
                                [attr.aria-label]="t('story.trade.pick.back')"
                                (click)="closePanel()">
                                <span aria-hidden="true">×</span>
                            </button>
                            <p class="panel-title">{{ cell.name }}</p>
                            <!-- The shared spinbutton (storage-dialog.component.ts):
                                 Up/Down by one, PageUp/PageDown and the triggers
                                 by ten, Home/End to the ends, Enter puts it on the
                                 table. The minus and plus say aria-disabled at an
                                 end rather than dropping the focus they hold. -->
                            <div class="qty-picker" role="group" [attr.aria-label]="t('story.trade.qty.label')">
                                <button
                                    type="button"
                                    libGameBtn variant="secondary" class="qty-step"
                                    [attr.aria-label]="t('story.trade.qty.less')"
                                    [attr.aria-disabled]="pickQty() <= 1"
                                    (click)="nudge(-1)">
                                    <span aria-hidden="true">−</span>
                                </button>
                                <span
                                    class="qty-value"
                                    role="spinbutton"
                                    tabindex="0"
                                    data-pmd-arrow-owner
                                    aria-keyshortcuts="PageUp PageDown Home End"
                                    [attr.aria-label]="t('story.trade.qty.label')"
                                    aria-valuemin="1"
                                    [attr.aria-valuemax]="pickMax()"
                                    [attr.aria-valuenow]="pickQty()"
                                    [attr.aria-valuetext]="t('story.trade.qty.valuetext', { count: pickQty(), max: pickMax() })"
                                    (keydown)="onQtyKeydown($event, cell)">
                                    ×{{ pickQty() }}<span class="qty-max" aria-hidden="true">/{{ pickMax() }}</span>
                                </span>
                                <button
                                    type="button"
                                    libGameBtn variant="secondary" class="qty-step"
                                    [attr.aria-label]="t('story.trade.qty.more')"
                                    [attr.aria-disabled]="pickQty() >= pickMax()"
                                    (click)="nudge(1)">
                                    <span aria-hidden="true">+</span>
                                </button>
                            </div>
                            <div class="panel-actions">
                                <button
                                    type="button"
                                    libGameBtn variant="secondary" class="action put"
                                    [attr.aria-label]="t('story.trade.pick.putAria', { count: pickQty(), item: cell.name })"
                                    (click)="put(cell, pickQty())">
                                    {{ cell.offered > 0 ? t('story.trade.pick.update') : t('story.trade.pick.put') }}
                                </button>
                            </div>
                        </div>
                        }
                    </div>

                    <p class="info" role="note">{{ infoText() }}</p>

                    <div class="offer-pane">
                        <ul
                            class="rows offer"
                            [appPmdCursorList]="mine()"
                            pageSize="auto"
                            #mineList="appPmdCursorList"
                            [ariaLabel]="t('story.trade.mine.offer', { count: mine().length, max: maxRows })">
                            @for (slot of mineList.window(); track slot.item.itemId) {
                            @let line = slot.item;
                            <li class="row" [appPmdCursorRow]="slot">
                                <span class="line-name">{{ line.name }} <small>×{{ line.qty }}</small></span>
                                <button
                                    type="button"
                                    libGameBtn variant="secondary" class="action remove"
                                    [attr.aria-label]="t('story.trade.mine.removeAria', { count: line.qty, item: line.name })"
                                    [attr.aria-disabled]="view().canEdit ? null : 'true'"
                                    [attr.aria-current]="slot.active ? 'true' : null"
                                    [attr.tabindex]="slot.active ? 0 : -1"
                                    (focus)="mineList.pointTo(slot.index)"
                                    (click)="remove(line.itemId)">
                                    {{ t('story.trade.mine.remove') }}
                                </button>
                            </li>
                            } @empty {
                            <li class="row empty">{{ t('story.trade.mine.offerEmpty') }}</li>
                            }
                        </ul>
                        <app-pmd-cursor-rail [list]="mineList" />
                    </div>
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
                                class="row their-row"
                                data-lib-cursor
                                [appPmdCursorRow]="slot"
                                [attr.tabindex]="slot.active ? 0 : -1"
                                (focus)="theirList.pointTo(slot.index)">
                                <span class="thumb" aria-hidden="true">
                                    @if (hasIcon(line.itemId)) {
                                    <app-item-icon
                                        class="art"
                                        [itemId]="line.itemId"
                                        (failed)="iconFailed(line.itemId)" />
                                    } @else { ? }
                                </span>
                                <span class="line-name">{{ line.name }} <small>×{{ line.qty }}</small></span>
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
                <!-- Where the trade stands. Not live itself: the region
                     below speaks every change, and two live regions saying
                     one thing would say it twice. tabindex -1 so focus has
                     somewhere to land when the buttons it was on go away. -->
                @if (stateText(); as state) {
                <p class="state" tabindex="-1" data-lib-focus-target>{{ state }}</p>
                }
                <div class="foot-row">
                    @if (stage() === 'negotiate') {
                    <button
                        type="button"
                        libGameBtn variant="secondary" class="ready"
                        [class.on]="view().myReady"
                        [attr.aria-pressed]="view().myReady"
                        [attr.aria-disabled]="readyBlocked() ? 'true' : null"
                        (click)="toggleReady()">
                        {{ t('story.trade.ready') }}
                    </button>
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
                <p class="live" role="status" aria-live="polite" aria-atomic="true">
                    @for (line of live(); track line.seq) {
                    <span>{{ line.text }}</span>
                    }
                </p>
            </div>
        </app-pmd-dialog-frame>
    `,
    styles: [
        `
            app-pmd-dialog-frame {
                --pmd-icon-cell: var(--ui-icon-grid-min, 44px);
                --pmd-icon-gap: var(--ui-space-2, 4px);
            }

            .title {
                margin: 0 0 var(--ui-space-3);
                font-size: calc(18px * var(--ui-font-scale, 1));
            }

            /* Two columns side by side; stacked on a portrait screen, where
               two columns would leave each grid two icons wide. */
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
                flex: 2 1 0;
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

            /* The grid's container, and the positioning context for the
               quantity card. */
            .pane {
                position: relative;
                display: flex;
                flex-direction: column;
                flex: 1 1 0;
                min-height: 0;
            }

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
                /* Centred once the cells stopped growing (appPmdIconGrid). */
                margin-inline-start: var(--pmd-icon-inset, 0);
            }

            .cell {
                display: block;
                flex: 0 0 auto;
                box-sizing: border-box;
                /* At least the minimum, and the row shared out once measured
                   (--pmd-icon-fill, appPmdIconGrid): the column count is taken
                   off min-width, so the filled width cannot feed back into it. */
                min-width: var(--pmd-icon-cell);
                width: var(--pmd-icon-fill, var(--pmd-icon-cell));
                height: var(--pmd-icon-fill, var(--pmd-icon-cell));
                padding: 0;
            }

            .cell.empty {
                width: auto;
                min-width: 0;
                height: auto;
                flex: 1 1 auto;
                padding: var(--lib-game-ring-clearance);
                color: rgba(255, 255, 255, 0.75);
                font-size: max(var(--ui-text-floor, 0px), calc(11px * var(--ui-font-scale, 1)));
                line-height: 1.2;
            }

            .icon {
                position: relative;
                display: flex;
                align-items: center;
                justify-content: center;
                box-sizing: border-box;
                width: 100%;
                height: 100%;
                background: rgba(255, 255, 255, 0.07);
                border: 1px solid rgba(255, 255, 255, 0.2);
                border-radius: var(--ui-radius-sm);
                color: inherit;
                font: inherit;
                cursor: pointer;
                image-rendering: pixelated;
            }

            .icon:hover {
                background: rgba(255, 255, 255, 0.18);
            }

            .icon.offered {
                border-color: var(--pmd-gold);
            }

            .icon.dimmed {
                opacity: 0.45;
                cursor: default;
            }

            .icon.pmd-cursor-active {
                background: rgba(128, 216, 255, 0.22);
                border-color: rgba(128, 216, 255, 0.65);
            }

            .art {
                width: 100%;
                height: 100%;
                object-fit: contain;
            }

            .art.placeholder {
                display: flex;
                align-items: center;
                justify-content: center;
                opacity: 0.45;
                font-size: calc(14px * var(--ui-font-scale, 1));
                line-height: 1;
            }

            .qty {
                position: absolute;
                right: 1px;
                bottom: 0;
                padding: 0 1px;
                background: rgba(0, 0, 0, 0.65);
                border-radius: calc(2px * var(--ui-chrome, 1));
                font-size: max(var(--ui-text-floor, 0px), calc(9px * var(--ui-font-scale, 1)));
                line-height: 1.1;
                color: #ffe082;
            }

            /* line-height 1 against its own size: the lock is a glyph the
               game font lacks, and its 0.625 box would clip the fallback. */
            .mark {
                position: absolute;
                left: 0;
                top: 0;
                font-size: max(var(--ui-text-floor, 0px), calc(9px * var(--ui-font-scale, 1)));
                line-height: 1;
            }

            .panel {
                position: absolute;
                left: 0;
                right: 0;
                bottom: 0;
                z-index: 2;
                display: flex;
                flex-direction: column;
                gap: var(--ui-space-4);
                box-sizing: border-box;
                padding: var(--ui-space-4) calc(10px * var(--ui-chrome, 1));
                background: rgba(12, 18, 38, 0.98);
                border: 1px solid var(--pmd-gold, #d4af37);
                border-radius: calc(6px * var(--ui-chrome, 1));
            }

            .panel-close {
                position: absolute;
                top: 4px;
                right: 4px;
                min-width: var(--ui-target-min, 24px);
                min-height: var(--ui-target-min, 24px);
                display: flex;
                align-items: center;
                justify-content: center;
                font-size: calc(13px * var(--ui-font-scale, 1));
                line-height: 1;
            }

            .panel-title {
                margin: 0;
                font-size: calc(14px * var(--ui-font-scale, 1));
                line-height: 1.1;
            }

            .panel-actions {
                display: flex;
                gap: var(--ui-space-3);
            }

            .qty-picker {
                display: flex;
                align-items: center;
                gap: var(--ui-space-3);
            }

            /* 24px floor against WCAG 2.2 AA's target size (2.5.8). */
            .qty-step {
                min-width: calc(28px * var(--ui-font-scale, 1));
                min-height: var(--ui-target-min, 24px);
                display: flex;
                align-items: center;
                justify-content: center;
                font-size: calc(13px * var(--ui-font-scale, 1));
                line-height: 1;
            }

            .qty-step[aria-disabled='true'] {
                opacity: 0.45;
                cursor: default;
            }

            .qty-value {
                min-width: 7ch;
                text-align: center;
                font-size: calc(13px * var(--ui-font-scale, 1));
                line-height: 1.2;
                color: #ffe082;
                border-radius: var(--ui-radius-sm);
            }

            .qty-max {
                opacity: 0.7;
                font-size: max(var(--ui-text-floor, 0px), calc(10px * var(--ui-font-scale, 1)));
            }

            /* Two lines reserved, so the grid above does not re-measure as
               the cursor's description changes length. */
            .info {
                flex: 0 0 auto;
                height: calc(2 * 1.35 * 11px * var(--ui-font-scale, 1));
                margin: var(--ui-space-2) 0;
                overflow: hidden;
                font-size: max(var(--ui-text-floor, 0px), calc(11px * var(--ui-font-scale, 1)));
                line-height: 1.35;
                opacity: 0.85;
            }

            /* A definite box for the offer list's measured window: it holds
               a handful of rows and pages the rest. */
            .offer-pane {
                display: flex;
                flex-direction: column;
                flex: 0 0 auto;
                height: calc(96px * var(--ui-font-scale, 1));
                border-top: 1px solid rgba(255, 255, 255, 0.25);
                padding-top: var(--ui-space-2);
            }

            .their-pane {
                display: flex;
                flex-direction: column;
                flex: 1 1 0;
                min-height: calc(72px * var(--ui-font-scale, 1));
            }

            .rows {
                list-style: none;
                margin: 0;
                padding: 0;
                display: flex;
                flex-direction: column;
                gap: var(--ui-space-1);
            }

            .row {
                display: flex;
                align-items: center;
                gap: var(--ui-space-4);
                min-height: calc(26px * var(--ui-font-scale, 1));
                font-size: calc(12px * var(--ui-font-scale, 1));
                line-height: 1.2;
            }

            /* Their row IS the focus stop, so it keeps the ring's band. */
            .their-row {
                padding: var(--lib-game-ring-clearance);
            }

            .row.empty {
                opacity: 0.75;
                font-size: max(var(--ui-text-floor, 0px), calc(11px * var(--ui-font-scale, 1)));
            }

            .line-name {
                padding-left: var(--ui-space-2);
                flex: 1 1 auto;
                min-width: 0;
                overflow: hidden;
                white-space: nowrap;
                text-overflow: ellipsis;
            }

            .thumb {
                display: flex;
                align-items: center;
                justify-content: center;
                flex: 0 0 auto;
                width: var(--ui-icon-md, 24px);
                height: var(--ui-icon-md, 24px);
                image-rendering: pixelated;
            }

            .action {
                font-size: max(var(--ui-text-floor, 0px), calc(11px * var(--ui-font-scale, 1)));
                line-height: 1;
                padding: var(--ui-space-3) calc(10px * var(--ui-chrome, 1));
                min-height: var(--ui-target-min, 24px);
            }

            .action[aria-disabled='true'] {
                opacity: 0.45;
                cursor: default;
            }

            .footer {
                display: flex;
                flex-direction: column;
                gap: var(--ui-space-2, 4px);
                /* No rule of its own above it: the frame's foot band draws
                   the divider and the padding (a second hr here doubled it). */
            }

            .state {
                margin: 0;
                font-size: calc(12px * var(--ui-font-scale, 1));
                line-height: 1.3;
                color: var(--pmd-info);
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
    /**
     * The card's big step. The triggers step by it too: the card is a page
     * owner (`appPmdPager`), and while focus is in it, it is the ACTIVE one,
     * so a trigger on the card does not also turn the grid behind it.
     */
    protected readonly bigStep = BALANCE.storageQtyBigStep;
    private readonly destroyRef = inject(DestroyRef);

    protected readonly view = this.data.view;
    protected readonly maxRows = BALANCE.trade.maxRows;

    protected t(key: string, params?: Record<string, string | number>): string {
        return this.trans.instant(key, params) as string;
    }

    protected readonly title = computed(() =>
        this.t('story.trade.title', { name: this.view().peer.name }),
    );

    /** What is on my side of the table, by item. */
    private readonly offeredQty = computed(() => new Map(this.view().mine));

    protected readonly mine = computed<TradeLine[]>(() =>
        this.view().mine.map(([itemId, qty]) => ({ itemId, name: itemName(itemId), qty })),
    );

    protected readonly theirs = computed<TradeLine[]>(() =>
        this.view().theirs.map(([itemId, qty]) => ({ itemId, name: itemName(itemId), qty })),
    );

    protected readonly cells = computed<TradeCell[]>(() => {
        const offered = this.offeredQty();
        return this.data.bag().map(stack => {
            const loose = Math.max(0, stack.qty - stack.stickyQty);
            const blocked = !isTradeable(stack.itemId) ? 'untradeable' : loose <= 0 ? 'sticky' : null;
            return {
                itemId: stack.itemId,
                name: itemName(stack.itemId),
                qty: stack.qty,
                stickyQty: stack.stickyQty,
                offerable: blocked === null ? loose : 0,
                offered: offered.get(stack.itemId) ?? 0,
                blocked,
            };
        });
    });

    /**
     * Negotiating, items moving, or over. Ready shows only while
     * negotiating, Done only once over; between them the state line says
     * "Handing over…" and nothing can be pressed.
     */
    protected readonly stage = computed<'negotiate' | 'moving' | 'settled'>(() => {
        const view = this.view();
        if (view.handingOver) return 'moving';
        return NEGOTIATING.includes(view.phase) ? 'negotiate' : 'settled';
    });

    /** Ready says no while nothing can be edited or the table is bare. */
    protected readonly readyBlocked = computed(() => {
        const view = this.view();
        return !view.canEdit || (view.mine.length === 0 && view.theirs.length === 0);
    });

    // ─── the cursor, the info line and the quantity card ───

    private readonly cursor = signal(0);
    private readonly grid = viewChild<PmdIconGridDirective<TradeCell>>('grid');

    protected readonly panelCell = signal<TradeCell | null>(null);
    private panelIndex = 0;
    protected readonly pickQty = signal(1);
    /** A side-message from the last press (the table is full). */
    private readonly notice = signal('');

    /**
     * The ceiling for the open card: the loose copies, and never more than
     * the receiving parser accepts for one row.
     */
    protected readonly pickMax = computed(() => {
        const cell = this.panelCell();
        if (!cell) return 0;
        return pickerMax(cell.offerable, stackCapFor(cell.itemId) * BALANCE.trade.maxRows);
    });

    /**
     * The focused cell's name and, for a dimmed one, why. Written by
     * `(focus)` as well as a mouse hover, so a keyboard and a pad see the
     * reason a pointer does.
     */
    protected readonly infoText = computed(() => {
        const notice = this.notice();
        if (notice) return notice;
        const cell = this.cells()[this.cursor()];
        if (!cell) return this.t('story.trade.mine.hint');
        const reason = this.reasonText(cell);
        return reason ? `${cell.name}: ${reason}` : `${cell.name} — ${describeItem(cell.itemId)}`;
    });

    constructor() {
        // Editing ends (Ready from both, a cancel): the card goes, with
        // nothing left to put on the table.
        effect(() => {
            if (!this.view().canEdit) untracked(() => this.panelCell.set(null));
        });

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
                        this.host.nativeElement.querySelector<HTMLElement>('.state')?.focus();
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

    /** The line under the buttons: where the trade stands, if not plain negotiation. */
    protected readonly stateText = computed(() => {
        const view = this.view();
        if (view.handingOver) return this.t('story.trade.state.handingOver');
        return this.phaseText(view.phase, view.peer.name, true);
    });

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
                return this.t('story.trade.result.refunded');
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
                    const item = itemName(d.itemId);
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

    // ─── the grid and the card ───

    protected point(index: number): void {
        this.cursor.set(index);
        this.notice.set('');
        this.grid()?.pointTo(index);
    }

    /** Mouse hover points the cursor; a tap does not (doc 29 §3.4). */
    protected hoverCell(
        event: PointerEvent,
        grid: { hover(event: PointerEvent, index: number): void },
        index: number,
    ): void {
        if (event.pointerType !== 'mouse') return;
        grid.hover(event, index);
        this.cursor.set(index);
        this.notice.set('');
    }

    protected openPanel(cell: TradeCell, index: number): void {
        this.cursor.set(index);
        // A dimmed cell answers with its reason, which focus already put in
        // the info line; there is nothing to pick.
        if (cell.blocked !== null || !this.view().canEdit) return;
        if (cell.offered === 0 && this.view().mine.length >= BALANCE.trade.maxRows) {
            this.notice.set(this.t('story.trade.notice.full', { max: BALANCE.trade.maxRows }));
            return;
        }
        this.notice.set('');
        this.panelIndex = index;
        this.panelCell.set(cell);
        this.pickQty.set(clampQty(cell.offered > 0 ? cell.offered : 1, this.pickMax()));
        afterNextRender(
            () => {
                // Onto the number: how many is the one question the card asks.
                this.host.nativeElement
                    .querySelector<HTMLElement>('.panel [role="spinbutton"]')
                    ?.focus();
            },
            { injector: this.injector },
        );
    }

    protected closePanel(): void {
        const index = this.panelIndex;
        this.panelCell.set(null);
        afterNextRender(() => this.grid()?.restoreCursor(index), { injector: this.injector });
    }

    protected nudge(delta: number): void {
        if (this.pickMax() <= 0) return;
        this.pickQty.set(stepQty(this.pickQty(), delta, this.pickMax()));
    }

    /** Escape closes the card, not the dialog; PageUp/PageDown step by ten. */
    protected onPanelKeydown(event: KeyboardEvent): void {
        if (event.key === 'PageUp' || event.key === 'PageDown') {
            event.preventDefault();
            event.stopPropagation();
            this.nudge(event.key === 'PageUp' ? BALANCE.storageQtyBigStep : -BALANCE.storageQtyBigStep);
            return;
        }
        if (event.key !== 'Escape') return;
        event.preventDefault();
        event.stopPropagation();
        this.closePanel();
    }

    /** The spinbutton's keys, as in storage; Left/Right go back to the dialog's walk. */
    protected onQtyKeydown(event: KeyboardEvent, cell: TradeCell): void {
        switch (event.key) {
            case 'ArrowUp':
                this.nudge(1);
                break;
            case 'ArrowDown':
                this.nudge(-1);
                break;
            case 'Home':
                this.pickQty.set(clampQty(1, this.pickMax()));
                break;
            case 'End':
                this.pickQty.set(this.pickMax());
                break;
            case 'ArrowLeft':
            case 'ArrowRight':
                this.dialog.walkFocus(event.key === 'ArrowRight' ? 1 : -1);
                break;
            case 'Enter':
                this.put(cell, this.pickQty());
                break;
            default:
                return;
        }
        event.preventDefault();
        event.stopPropagation();
    }

    // ─── the actions ───

    /** Put `qty` of a stack on the table, replacing what of it was there. */
    protected put(cell: TradeCell, qty: number): void {
        if (!this.view().canEdit) return;
        const amount = clampQty(qty, this.pickMax());
        if (amount <= 0) return;
        const rows = this.view().mine.filter(([itemId]) => itemId !== cell.itemId);
        if (rows.length >= BALANCE.trade.maxRows) return;
        this.data.actions.setOffer([...rows, [cell.itemId, amount]]);
        this.closePanel();
    }

    protected remove(itemId: string): void {
        if (!this.view().canEdit) return;
        this.data.actions.setOffer(this.view().mine.filter(([id]) => id !== itemId));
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
