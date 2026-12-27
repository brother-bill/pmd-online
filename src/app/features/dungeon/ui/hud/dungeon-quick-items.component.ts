import {
    ChangeDetectionStrategy,
    ChangeDetectorRef,
    Component,
    DestroyRef,
    ElementRef,
    afterNextRender,
    afterRenderEffect,
    computed,
    inject,
    input,
    output,
    signal,
    viewChild,
} from '@angular/core';
import { Directionality } from '@angular/cdk/bidi';
import { TranslationService } from '@singularity/ngx-utils';
import { LibGameButtonDirective, LibGamepadButton, LibRovingToolbarDirective, LibRovingToolbarItemDirective, LibToolTipDirective } from '@singularity/ngx-ui';
import { DungeonTurnStore } from '../../lib/turn-system';
import { QUICK_SLOT_COUNT, resolveQuickSlots } from '../../lib/quick-slots/quick-slots';
import { QUICK_SLOTS_WHERE, QuickSlotsService } from '../../services/quick-slots/quick-slots.service';
import { CrashReportService } from '../../../../core/services/crash-report/crash-report.service';
import { InputBindingsService } from '../../../../core/services/input/input-bindings.service';
import { InputDeviceService } from '../../../../core/services/input/input-device.service';
import type { PageDirection } from '../../../../core/services/input/dialog-page-input.service';
import { UiSettingsService, touchDeckShown } from '../../../../core/services/ui-settings/ui-settings.service';
import { BALANCE } from '../../../../shared/config/balance.config';
import { INPUT_ACTIONS, type InputAction } from '../../../../shared/config/input-bindings.config';
import { keyName, padButtonName } from '../../../../shared/lib/controls-labels/controls-labels';
import { ItemIconComponent } from '../../../../shared/components/item-icon/item-icon.component';
import { HudIconComponent } from '../../../../shared/components/hud-icon/hud-icon.component';
import { PmdPagerDirective } from '../../../../shared/components/cursor-list/pmd-pager.directive';
import { DragPage } from '../../../../shared/lib/input/drag-page';
import { WheelPage } from '../../../../shared/lib/input/wheel-page';
import { PAGE_LANGUAGE } from '../../../../core/services/i18n/page-language';
import { heldBagRows } from './bag-held-rows';
import { HudAnnouncerService } from './hud-announcer.service';
import {
    QUICK_SLOT_COLUMNS,
    clampPage,
    focusablePositions,
    quickCellLabel,
    quickCells,
    quickItemName,
    quickSlotKey,
    restOfBag,
    stripMove,
    stripPages,
    type BagCell,
    type QuickCell,
    type StripCell,
    type StripPage,
} from './quick-items';
import { inSight, rowPage, rowShow, type HudBarShape, type RowScroll } from './hud-fit';

/**
 * The bottom bar's right end (doc 69 §3 [I] and [J], ticket H4): the quick
 * item strip and the Bag and Menu buttons.
 *
 * **Pages** (owner playtest 2026-12-10, doc 86 §4). Page 1 is the player's
 * eight quick slots (#6105, doc 69 D13, "Quick-slot pinning (v2)"): always
 * the same eight cells, cell n being slot n and pressed by
 * `DUNGEON_ITEM_ACTIONS[n - 1]` (Shift+n by default). Pages 2 and on are the
 * rest of the usable bag, eight to a page, leaving out every item that is
 * in a quick slot (`restOfBag`). ‹ and › turn the page (disabled, not
 * hidden, at the ends) and a "2/3" count sits centered under the cells; so
 * do a wheel gesture or a sideways swipe over the strip, PageUp / PageDown
 * and the pad's LT / RT while focus is in it (through `appPmdPager`, the one
 * page-input owner every list shares), and an arrow off either end of a
 * page. Home and End reach the strip's first and last cell. Each turn is
 * said once ("Rest of the bag, page 2 of 3"). The strip is ONE stop of the
 * HUD's group order: ‹ and › are pointer controls (tabindex -1), since the
 * keys above already page it.
 *
 * Shift+n ALWAYS presses quick slot n, whichever page is showing (`press`):
 * the page is only what is drawn. A later page's cells have no key; they
 * are pressed by click, tap or focus and Enter / Space / A (`pressCell`).
 *
 * Which item each slot holds is `QuickSlotsService`, read again (`load()`)
 * each time the HUD mounts on a floor, and each cell is that item read
 * against the bag (`resolveQuickSlots`). Every cell is a `libGameBtn` in ONE
 * `libRovingToolbar`, and pressing one:
 * - a filled quick slot, "Oran Berry, 3, Shift + 1", or a stack of a later
 *   page, "Pecha Berry, 2": asks the ground menu to open that stack's
 *   action list (`DungeonGroundMenuComponent.activateQuickSlot`), with Use
 *   (Throw for ammunition) under the cursor; Settings, Controls, "Quick
 *   slots use instantly" makes it the old one-press use;
 * - an assigned slot with none left, "Oran Berry, none left, Shift + 1":
 *   the item dimmed with 0, `aria-disabled` (so the roving toolbar steps
 *   over it), and pressing it says "No Oran Berry left." and opens nothing.
 *   The slot keeps its item for the next one picked up;
 * - an empty slot, "Quick slot 3, empty, Shift + 3. Choose an item": opens
 *   the bag to choose the item for that slot
 *   (`DungeonGroundMenuComponent.chooseForQuickSlot`).
 * A quick slot wears its number in the corner, so page 1 reads as the
 * slots and a later page as the bag (the names say so too).
 *
 * Bag opens the menu on the bag, Menu on its main page: the touch player's
 * way to both. Bag's title and name say the key bound to `dhud.bag`
 * ("Bag (I)"), which the ground menu answers the same way (#6105).
 *
 * This component only reports which; the overlay owns the menu. A pointer
 * press never takes focus, so Space after a tap is still the walker's.
 *
 * Low on space (`HudBarShape`, by the room there is and not by the device):
 * - `cards`: smaller cells with no page count, the numbers going on past
 *   eight on the bag's pages, and Bag and Menu as icons. Where the bar has no
 *   room for the slots (`inPanel`) they are behind one button, which opens the
 *   same strip over the bar until an item is picked, Escape or B, or a press
 *   beside it. The slots are in the bar or behind the button, never both.
 * - `row`: one slim row. The slots that hold an item scroll sideways (a
 *   swipe, the wheel, focus, and an arrow on a side with more), and Bag and
 *   Menu stand still at their right. Shift+n and R have all eight.
 */
@Component({
    selector: 'app-dungeon-quick-items',
    standalone: true,
    changeDetection: ChangeDetectionStrategy.OnPush,
    imports: [LibToolTipDirective,
        LibGameButtonDirective,
        LibRovingToolbarDirective,
        LibRovingToolbarItemDirective,
        ItemIconComponent,
        HudIconComponent,
        PmdPagerDirective,
    ],
    host: {
        // After the roving toolbar's own keydown (it is a descendant): the
        // strip's cross-page moves land here (onStripKeydownCapture).
        '(keydown)': 'settleStripFocus()',
        '[class.slim]': 'slimSlots() !== null',
        '[class.low]': "shape() !== 'roomy'",
        '[class.row]': 'row()',
        '[class.panel]': 'panel()',
        '(click)': 'onHostClick($event)',
        '(focusin)': 'onRowFocus($event)',
        '(document:pointerdown)': 'onAnyPointer($event)',
        '(focusout)': 'onPanelFocusOut($event)',
    },
    template: `
        <div
            #strip
            class="strip"
            data-hud-obstacle
            data-screen-notice-avoid
            data-hud-group="items"
            appPmdPager
            (pmdPageTurn)="pageBy($event)"
            [hidden]="slimSlots() === 0 || (panel() && !panelOpen()) || (row() && shownCells().length === 0)"
            id="dhud-quick-strip"
            (wheel)="onWheel($event)">
            @if (slimSlots() === null && !row()) {
            <button
                type="button"
                libGameBtn
                variant="secondary"
                class="pager prev"
                tabindex="-1"
                [disabled]="page() === 0"
                [attr.aria-label]="t('dungeon.hud.items.prev')"
                [libTooltip]="pageHint('dungeon.hud.items.prev', INPUT_ACTIONS.DIALOG_PAGE_PREV)" libTooltipPosition="above" libTooltipPassEscape
                (mousedown)="$event.preventDefault()"
                (click)="pageBy(-1)">
                <app-hud-icon class="chevron" name="chevron-left" />
            </button>
            }
            <div class="slots" libRovingToolbar (scroll)="readScroll()" [attr.aria-label]="toolbarLabel()"
                [attr.aria-describedby]="slimMore() > 0 ? 'dhud-more-slots' : null">
            @for (cell of shownCells(); track $index) {
            <!-- One button per position, whatever it holds, so the focus a
                 page turn keeps survives the cell changing kind. A spent
                 quick slot is aria-disabled and out of the Tab order (the
                 roving toolbar steps over it); its click still answers. -->
            @if (cell) {
            <button
                type="button"
                libGameBtn
                variant="card"
                libRovingToolbarItem
                class="slot"
                [class.bag-stack]="cell.kind === 'bag'"
                [class.empty]="cell.kind === 'quick' && cell.cell.kind === 'empty'"
                [class.spent]="cell.kind === 'quick' && cell.cell.kind === 'spent'"
                [attr.data-strip-cell]="$index + 1"
                [attr.data-quick-slot]="cell.kind === 'quick' ? cell.cell.slot + 1 : null"
                [attr.data-bag-index]="cell.kind === 'bag' ? cell.stack.bagIndex : null"
                [attr.aria-disabled]="cell.kind === 'quick' && cell.cell.kind === 'spent' ? 'true' : null"
                [attr.tabindex]="cell.kind === 'quick' && cell.cell.kind === 'spent' ? -1 : null"
                [attr.aria-label]="cellLabel(cell)"
                [libTooltip]="cellLabel(cell)" libTooltipPosition="above" libTooltipPassEscape
                (mousedown)="$event.preventDefault()"
                (click)="pressCell($index)">
                @if (cell.kind === 'quick') {
                <!-- The slot's number: page 1 reads as the slots, a later
                     page as the bag. The name says the key instead. -->
                <span class="slot-no" aria-hidden="true">{{ cell.cell.slot + 1 }}</span>
                @if (cell.cell.item; as item) {
                <app-item-icon class="icon" [itemId]="item.itemKey" />
                @if (cell.cell.kind === 'spent') {
                <span class="count none" aria-hidden="true">0</span>
                } @else if (item.sticky) {
                <span class="count" aria-hidden="true">🔒</span>
                } @else {
                <span class="count" aria-hidden="true">{{ item.count }}</span>
                }
                } @else {
                <span class="choose" aria-hidden="true">+</span>
                }
                } @else {
                @if (shape() !== 'roomy') {
                <!-- Low on space there is no page count: the numbers go on
                     past the eight slots and say where in the strip this is.
                     No key presses one (the name gives none). -->
                <span class="slot-no past" aria-hidden="true">{{ bagCellNumber(cell.stack.bagIndex) }}</span>
                }
                <app-item-icon class="icon" [itemId]="cell.stack.itemKey" />
                <span class="count" aria-hidden="true">{{ cell.stack.count }}</span>
                }
            </button>
            } @else {
            <span class="slot gap" [attr.data-strip-cell]="$index + 1" aria-hidden="true"></span>
            }
            }
            @if (slimMore() > 0) {
            <!-- The slots the slim row leaves out, on its last cell's edge:
                 "R +4", the button that opens them and how many hold an
                 item. A mark, never a control: a tap goes to the cell. -->
            <span class="more-slots" aria-hidden="true">{{ slimMoreMark() }}</span>
            <span id="dhud-more-slots" class="sr-only">{{ t('dungeon.hud.items.more_slots', { count: slimMore() }) }}</span>
            }
            </div>
            @if (slimSlots() === null && !row()) {
            <button
                type="button"
                libGameBtn
                variant="secondary"
                class="pager next"
                tabindex="-1"
                [disabled]="page() >= pageCount() - 1"
                [attr.aria-label]="t('dungeon.hud.items.next')"
                [libTooltip]="pageHint('dungeon.hud.items.next', INPUT_ACTIONS.DIALOG_PAGE_NEXT)" libTooltipPosition="above" libTooltipPassEscape
                (mousedown)="$event.preventDefault()"
                (click)="pageBy(1)">
                <app-hud-icon class="chevron" name="chevron-right" />
            </button>
            @if (shape() === 'roomy') {
            <span class="page-count" aria-hidden="true">{{ t('dungeon.hud.items.page', { page: page() + 1, total: pageCount() }) }}</span>
            }
            }
            <!-- The slim row's arrows, each on the end cell of a side with
                 more items: opaque and a whole cell, so no item shows cut. -->
            @if (moreBefore()) {
            <button
                type="button"
                libGameBtn
                variant="secondary"
                class="edge before"
                data-row-arrow="-1"
                [attr.aria-label]="t('dungeon.hud.items.prev')"
                [libTooltip]="pageHint('dungeon.hud.items.prev', INPUT_ACTIONS.DIALOG_PAGE_PREV)" libTooltipPosition="above" libTooltipPassEscape
                (mousedown)="$event.preventDefault()"
                (click)="pageBy(-1)">
                <app-hud-icon class="chevron" name="chevron-left" />
            </button>
            }
            @if (moreAfter()) {
            <button
                type="button"
                libGameBtn
                variant="secondary"
                class="edge after"
                data-row-arrow="1"
                [attr.aria-label]="t('dungeon.hud.items.next')"
                [libTooltip]="pageHint('dungeon.hud.items.next', INPUT_ACTIONS.DIALOG_PAGE_NEXT)" libTooltipPosition="above" libTooltipPassEscape
                (mousedown)="$event.preventDefault()"
                (click)="pageBy(1)">
                <app-hud-icon class="chevron" name="chevron-right" />
            </button>
            }
        </div>
        @if (panelOpen()) {
        <!-- A press beside the open panel shuts it and does nothing else: on
             the floor it would be a step, and a turn. -->
        <div class="shade" aria-hidden="true"></div>
        }
        <!-- Bag and Menu are ONE stop (doc 86 §2.1, §6 row 2): a roving
             toolbar of two, Left and Right between them (settleSystemStop
             keeps the one stop when an emptied bag disables Bag). -->
        <div #system class="system" data-hud-group="system" [hidden]="slimSlots() !== null" libRovingToolbar [attr.aria-label]="t('dungeon.hud.items.system_aria')">
            @if (panel()) {
            <!-- Only where the bar has no room for the eight slots -->
            <button
                #panelButton
                type="button"
                libGameBtn
                variant="secondary"
                class="sys quick"
                libRovingToolbarItem
                aria-controls="dhud-quick-strip"
                [attr.aria-expanded]="panelOpen()"
                [attr.aria-label]="t('dungeon.hud.items.aria')"
                [libTooltip]="t('dungeon.hud.items.aria')" libTooltipPosition="above" libTooltipPassEscape
                (mousedown)="$event.preventDefault()"
                (click)="togglePanel()">
                <app-item-icon class="glyph" itemId="oran_berry" />
            </button>
            }
            <button
                type="button"
                libGameBtn
                variant="secondary"
                class="sys bag"
                libRovingToolbarItem
                [disabled]="bagEmpty()"
                [attr.aria-label]="bagHint(t(bagEmpty() ? 'dungeon.hud.items.bag_empty_aria' : 'dungeon.hud.items.bag_aria', { count: bagCount() }))"
                [libTooltip]="bagHint(bagEmpty() ? t('dungeon.hud.items.bag_empty') : t('dungeon.hud.items.bag'))" libTooltipPosition="above" libTooltipPassEscape
                (mousedown)="$event.preventDefault()"
                (click)="pressBag()">
                <app-hud-icon class="glyph" name="bag" />
                <span class="label" aria-hidden="true">{{ t('dungeon.hud.items.bag') }}</span>
            </button>
            <button
                type="button"
                libGameBtn
                variant="secondary"
                class="sys menu"
                libRovingToolbarItem
                [libTooltip]="shape() === 'roomy' ? '' : t('dungeon.hud.items.menu')" libTooltipPosition="above" libTooltipPassEscape
                (mousedown)="$event.preventDefault()"
                (click)="openMenu.emit()">
                <app-hud-icon class="glyph" name="menu" />
                <span class="label">{{ t('dungeon.hud.items.menu') }}</span>
            </button>
        </div>
    `,
    styles: [
        `
            @use './dungeon-hud-chrome' as chrome;

            /* Design space: raw 1920x1080 px, fonts times --ui-font-scale,
               colors from the tokens. A cell of the bottom bar, which draws
               the panel; the buttons are ngx-ui's (focus is ngx-ui's). */
            :host {
                display: flex;
                align-items: center;
                gap: 8px;
                height: 100%;
                box-sizing: border-box;
                padding: 8px 10px 8px 8px;
                pointer-events: none;
                --quick-slot-size: 54px;
            }

            /* The strip: the prev arrow, the page of cells, the next arrow on
               one row, and the "2/3" count centered under the cells on a
               second (owner 2026-12-06: a count under the next arrow alone
               pushed that arrow up out of line with the other). Both arrows
               sit in the first row only, so they share its height and
               center whatever the count's size. The whole of it takes the
               wheel and a sideways swipe (a vertical pan and a pinch stay
               the browser's). */
            .strip {
                pointer-events: auto;
                display: grid;
                grid-template-columns: auto auto auto;
                grid-template-areas:
                    'prev slots next'
                    '. count .';
                align-items: center;
                column-gap: 4px;
                row-gap: 2px;
                touch-action: pan-y pinch-zoom;
            }

            .prev {
                grid-area: prev;
            }

            .next {
                grid-area: next;
            }

            /* SC 2.5.8: 24 CSS px at every scale (--ui-target-min is real
               px here), and as tall as a slot */
            .pager {
                box-sizing: border-box;
                width: max(var(--ui-target-min, 24px), 26px);
                min-width: 0;
                height: max(var(--ui-target-min, 24px), var(--quick-slot-size));
                min-height: 0;
                padding: 0;
                display: inline-flex;
                align-items: center;
                justify-content: center;
            }

            .chevron {
                --hud-icon-size: calc(12px * var(--ui-font-scale, 1));
            }

            .pager:disabled .chevron {
                color: var(--dhud-text-dim);
            }

            /* Text only, never a target (the pointer goes through to the
               strip's swipe). The bar has ~26 design px under the two rows
               of slots, so the line box is the font's own (0.625,
               UI_FONT_LINE_HEIGHT: digits and the slash are all
               Pokemon-MD's). The floor is the HUD's 12px rendered size
               (--pmd-hud-text-floor, raised on a touch screen for this
               font's small capitals), said in design space over the scale. */
            .page-count {
                grid-area: count;
                justify-self: center;
                pointer-events: none;
                color: var(--dhud-text);
                font-family: var(--font-family-base, 'Pokemon-MD', sans-serif);
                font-size: max(
                    calc(var(--pmd-hud-text-floor, 12px) / var(--ui-scale, 1)),
                    calc(9px * var(--ui-font-scale, 1))
                );
                line-height: 0.625;
                font-variant-numeric: tabular-nums;
                white-space: nowrap;
            }

            .slots {
                grid-area: slots;
                display: grid;
                grid-template-columns: repeat(4, var(--quick-slot-size));
                grid-auto-rows: var(--quick-slot-size);
                gap: 6px;
            }

            .slot {
                border-radius: 10px;
            }

            .slot {
                pointer-events: auto;
                position: relative;
                box-sizing: border-box;
                width: var(--quick-slot-size);
                height: var(--quick-slot-size);
                min-width: 0;
                min-height: 0;
                padding: 6px;
                --lib-game-btn-bg: var(--dhud-track);
                --lib-game-btn-border-color: var(--dhud-frame-soft);
                display: flex;
                align-items: center;
                justify-content: center;
            }

            /* The art grows with the cell (34 of 54) */
            .icon {
                width: calc(var(--quick-slot-size) * 0.63);
                height: calc(var(--quick-slot-size) * 0.63);
            }

            /* The count badge sits in the corner on a panel chip, never on
               the art itself */
            .count {
                position: absolute;
                right: 2px;
                bottom: 2px;
                padding: 0 3px;
                border-radius: 3px;
                background: var(--dhud-panel-bg);
                color: var(--dhud-text);
                font-family: var(--font-family-base, 'Pokemon-MD', sans-serif);
                font-size: calc(9px * var(--ui-font-scale, 1));
                line-height: chrome.$line-height;
                font-variant-numeric: tabular-nums;
            }

            /* A quick slot's number, in the opposite corner on the same
               chip: what tells page 1 (the slots) from a page of the bag,
               in a shape and a digit, never a color */
            .slot-no {
                position: absolute;
                left: 2px;
                top: 2px;
                padding: 0 3px;
                border-radius: 3px;
                background: var(--dhud-panel-bg);
                color: var(--pmd-gold);
                font-family: var(--font-family-base, 'Pokemon-MD', sans-serif);
                font-size: calc(9px * var(--ui-font-scale, 1));
                line-height: chrome.$line-height;
                font-variant-numeric: tabular-nums;
            }

            /* An empty slot is a control (it opens the bag to choose one):
               the dashed frame says "nothing here yet", the plus what a
               press does. Neither is the slot's name; that is its label. */
            .slot.empty {
                border-style: dashed;
                --lib-game-btn-border-color: var(--dhud-frame);
            }

            .choose {
                color: var(--dhud-text-dim);
                font-family: var(--font-family-base, 'Pokemon-MD', sans-serif);
                font-size: calc(16px * var(--ui-font-scale, 1));
                line-height: chrome.$line-height;
            }

            /* Assigned, none left: the item dimmed with its 0, never color
               alone (the name says "none left") */
            .slot.spent .icon {
                opacity: 0.4;
                filter: grayscale(1);
            }

            .count.none {
                color: var(--dhud-text-dim);
            }

            /* After a bag page's last stack: the grid keeps its shape, and
               nothing there is a control */
            .slot.gap {
                display: block;
                border: 1px dashed var(--dhud-frame-soft);
                background: transparent;
                pointer-events: none;
            }

            .system {
                display: flex;
                flex-direction: column;
                align-self: stretch;
                justify-content: center;
                gap: 6px;
            }

            /* 44x44 or larger: the deck's touch floor (SC 2.5.8) */
            .sys {
                pointer-events: auto;
                position: relative;
                display: flex;
                flex-direction: row;
                align-items: center;
                justify-content: flex-start;
                gap: 6px;
                box-sizing: border-box;
                min-width: 96px;
                min-height: 54px;
                padding: 4px 10px;
                font-family: var(--font-family-base, 'Pokemon-MD', sans-serif);
                font-size: calc(10px * var(--ui-font-scale, 1));
                line-height: chrome.$line-height;
            }

            .glyph {
                --hud-icon-size: calc(13px * var(--ui-font-scale, 1));
            }

            .bag .glyph {
                color: var(--pmd-gold);
            }

            /* Low on space (HudBarShape): every control of the bar is one size,
               which the overlay sets (--quick-slot-size), and Bag and Menu are
               their icons, the words their names, out of sight. */
            :host(.low) {
                gap: 6px;
                padding: 6px;

                .strip:not([hidden]) {
                    column-gap: 3px;
                    grid-template-areas: 'prev slots next';
                }

                .slots {
                    gap: 4px;
                }

                .pager {
                    width: max(var(--dhud-target, 24px), 20px);
                    height: calc(2 * var(--quick-slot-size) + 4px);
                    font-size: inherit;
                }

                .slot {
                    padding: 2px;
                    border-radius: 8px;
                }

                .count,
                .slot-no {
                    padding: 0 2px;
                    font-size: calc(min(8px, 0.18 * var(--quick-slot-size)) * var(--ui-font-scale, 1));
                    line-height: 1;
                }

                .slot-no.past {
                    color: var(--dhud-text-dim);
                }

                .choose {
                    font-size: calc(11px * var(--ui-font-scale, 1));
                }

                .system {
                    align-self: center;
                    gap: 4px;
                }

                .sys {
                    justify-content: center;
                    width: var(--bar-button-size, 40px);
                    min-width: 0;
                    height: var(--bar-button-size, 40px);
                    min-height: 0;
                    padding: 0;
                }

                .glyph {
                    --hud-icon-size: calc(var(--bar-button-size, 40px) * 0.55);
                }

                .quick .glyph {
                    width: calc(var(--bar-button-size, 40px) * 0.7);
                    height: calc(var(--bar-button-size, 40px) * 0.7);
                }

                .label {
                    position: absolute;
                    width: 1px;
                    height: 1px;
                    overflow: hidden;
                    clip: rect(0, 0, 0, 0);
                    white-space: nowrap;
                }
            }

            /* The slots behind their button, over the bar's right end */
            :host(.panel) {
                position: relative;

                .strip {
                    @include chrome.panel-frame;
                    position: absolute;
                    right: 0;
                    bottom: calc(100% + 8px);
                    z-index: 3;
                    padding: 8px;
                }

                /* Over the shade: it shuts the panel too */
                .quick {
                    z-index: 3;
                }
            }

            .shade {
                position: absolute;
                inset: -4000px;
                z-index: 2;
                pointer-events: auto;
            }

            /* The slim row: each control is its own solid button with no
               panel round them, so the floor shows between. The slots scroll
               a cell at a time; Bag and Menu stand still. */
            :host(.row) {
                flex: none;
                height: auto;
                padding: 0;
                gap: var(--row-gap);
                --row-gap: calc(2 * var(--ui-real-px, 1px));

                .strip:not([hidden]) {
                    display: block;
                    position: relative;
                    touch-action: pan-x;
                }

                .slots {
                    display: flex;
                    gap: var(--row-gap);
                    width: calc(var(--row-cells, 4) * (var(--quick-slot-size) + var(--row-gap)) - var(--row-gap));
                    overflow: auto hidden;
                    overscroll-behavior-x: contain;
                    scroll-snap-type: x mandatory;
                    scrollbar-width: none;
                    touch-action: pan-x;
                }

                .system {
                    flex-direction: row;
                    gap: var(--row-gap);
                }

                .slot,
                .sys,
                .edge {
                    flex: none;
                    width: var(--quick-slot-size);
                    height: var(--row-height, 76px);
                    --lib-game-btn-bg: var(--dhud-panel-bg);
                }

                .slot {
                    scroll-snap-align: start;
                }

                .edge {
                    position: absolute;
                    top: 0;
                    min-width: 0;
                    min-height: 0;
                    padding: 0;
                    display: inline-flex;
                    align-items: center;
                    justify-content: center;
                    pointer-events: auto;
                }

                .chevron {
                    --hud-icon-size: calc(var(--quick-slot-size) * 0.5);
                }

                .before {
                    left: 0;
                }

                .after {
                    right: 0;
                }

                .icon {
                    width: min(26px * 3, var(--quick-slot-size) * 0.8);
                    height: min(26px * 3, var(--quick-slot-size) * 0.8);
                }

                .glyph {
                    --hud-icon-size: calc(var(--quick-slot-size) * 0.62);
                }

                .count,
                .slot-no {
                    padding: 0 1px;
                    font-size: calc(var(--pmd-hud-text-floor, 12px) / var(--ui-scale, 1));
                    line-height: 0.75;
                }
            }

            /* Nothing to open (owner 2026-11-03: "it should be greyed out
               or not clickable"): disabled, and the word dims to the text
               floor rather than an opacity a bright floor could wash out */
            .sys.bag:disabled .glyph,
            .sys.bag:disabled .label {
                color: var(--dhud-text-dim);
            }

            .strip[hidden],
            .system[hidden] {
                display: none;
            }

            /* A touch phone on its side (doc 69 §7): the first
               quick slots beside the moves, the phone bar's one size, with
               no arrows, count, Bag or Menu. R has all eight slots, and
               START the bag. */
            .slots:has(.more-slots) {
                position: relative;
            }

            /* Half over the last cell's top edge, clear of its number and
               its count */
            .more-slots {
                position: absolute;
                right: calc(-2 * var(--ui-real-px, 1px));
                top: calc(-14 * var(--ui-real-px, 1px));
                padding: calc(2 * var(--ui-real-px, 1px)) calc(4 * var(--ui-real-px, 1px));
                border: 1px solid var(--dhud-frame);
                border-radius: 999px;
                background: var(--dhud-panel-bg);
                color: var(--pmd-gold);
                font-family: var(--font-family-base, 'Pokemon-MD', sans-serif);
                font-size: calc(var(--pmd-hud-text-floor, 12px) / var(--ui-scale, 1));
                line-height: chrome.$line-height;
                white-space: nowrap;
                pointer-events: none;
            }

            :host(.slim) {
                --quick-slot-size: #{chrome.$slim-control};
                height: auto;
                padding: 0;

                .strip:not([hidden]) {
                    display: block;
                }

                .slots {
                    position: relative;
                    display: flex;
                    gap: calc(3 * var(--ui-real-px, 1px));
                }

                /* No panel behind it here: solid, for the numbers over snow */
                .slot {
                    --lib-game-btn-bg: var(--dhud-panel-bg);
                }

                .count,
                .slot-no {
                    font-size: max(26px, calc(var(--pmd-hud-text-floor, 12px) / var(--ui-scale, 1)));
                }
            }
        `,
    ],
})
export class DungeonQuickItemsComponent {
    protected readonly store = inject(DungeonTurnStore);
    private readonly quickSlots = inject(QuickSlotsService);
    private readonly bindings = inject(InputBindingsService);
    private readonly inputDevice = inject(InputDeviceService);
    private readonly trans = inject(TranslationService);
    /** Read by `t()`, so everything it translates follows a language switch. */
    private readonly language = inject(PAGE_LANGUAGE);
    private readonly announcer = inject(HudAnnouncerService);
    private readonly uiSettings = inject(UiSettingsService);
    private readonly cdr = inject(ChangeDetectorRef);
    private readonly dir = inject(Directionality, { optional: true });
    private readonly host = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;
    private readonly strip = viewChild.required<ElementRef<HTMLElement>>('strip');
    private readonly system = viewChild.required<ElementRef<HTMLElement>>('system');

    protected readonly INPUT_ACTIONS = INPUT_ACTIONS;

    /**
     * A filled quick slot was pressed: slot `slot` (0-based), on the bag
     * stack at `bagIndex` (the ground menu's `activateQuickSlot`).
     */
    readonly use = output<{ slot: number; bagIndex: number }>();
    /**
     * A stack of a later page was pressed: the bag stack at `bagIndex`, at
     * position `cell` (0-based) of the page on show. The ground menu answers
     * it as it answers a filled quick slot (`activateQuickSlot`).
     */
    readonly useStack = output<{ cell: number; bagIndex: number }>();
    /** An empty quick slot was pressed: choose its item from the bag (`chooseForQuickSlot`). */
    readonly choose = output<{ slot: number }>();
    readonly openBag = output<void>();
    readonly openMenu = output<void>();

    constructor() {
        // The HUD mounts with each floor (the overlay's dungeonActive block),
        // so this is the read the ticket asks for on every floor, and picks
        // up a cloud restore made since the last one. It never rejects for
        // want of a database (the read waits for it).
        const crashReports = inject(CrashReportService);
        this.quickSlots.load().catch(crashReports.reportRejection(QUICK_SLOTS_WHERE));
        // Capture, so it runs before the roving toolbar's own keydown: an
        // arrow off a page's end turns the page first (onStripKeydownCapture).
        this.host.addEventListener('keydown', this.onStripKeydownCapture, true);
        const destroyRef = inject(DestroyRef);
        const document = this.host.ownerDocument;
        document.addEventListener('keydown', this.onPanelEscape, true);
        destroyRef.onDestroy(() => {
            this.host.removeEventListener('keydown', this.onStripKeydownCapture, true);
            document.removeEventListener('keydown', this.onPanelEscape, true);
        });
        // The sideways swipe (doc 86 §4, doc 29 R2): on the strip alone, as
        // the wheel is, so a finger dragged off the Bag or Menu pages nothing.
        // The strip follows the finger, flipped for right to left.
        const swipe = new DragPage({
            // The slim row scrolls under the finger by itself.
            pageBy: step => {
                if (!this.row()) this.pageBy(step);
            },
            minPx: BALANCE.quickBarSwipeMinPx,
            axis: 'x',
            rightToLeft: () => this.dir?.value === 'rtl',
        });
        afterNextRender(() => destroyRef.onDestroy(swipe.attach(this.strip().nativeElement)));
        afterRenderEffect(() => {
            this.bagEmpty();
            this.panel();
            this.settleSystemStop();
        });
        afterRenderEffect(() => {
            this.shownCells();
            this.rowCells();
            this.readScroll();
        });
    }

    /**
     * Bag and Menu stay ONE Tab stop whatever the bag holds. The roving
     * toolbar leaves a disabled item's tabindex alone, so a Bag that was the
     * stop when the bag ran out would leave the pair with none (F6 and Tab
     * would skip it), and a Bag the toolbar never saw enabled (its native 0)
     * would come back as a second stop when the bag fills. A disabled Bag
     * is therefore out of the order, and Menu is the stop while it is.
     */
    private settleSystemStop(): void {
        const box = this.system().nativeElement;
        const bag = box.querySelector<HTMLButtonElement>('.sys.bag');
        const menu = box.querySelector<HTMLButtonElement>('.sys.menu');
        if (!bag?.disabled || !menu) return;
        bag.tabIndex = -1;
        // The panel's button is the stop where there is one.
        if (!this.panel()) menu.tabIndex = 0;
    }

    protected t(key: string, params?: object): string {
        this.language();
        return String(this.trans.instant(key, params));
    }

    /** The eight quick slots, each the player's slot read against the bag as it is now. */
    readonly cells = computed((): QuickCell[] =>
        quickCells(resolveQuickSlots(this.quickSlots.slots(), this.store.inventory())),
    );

    /** The rest of the usable bag: every stack of an item in no quick slot (`restOfBag`). */
    readonly rest = computed((): BagCell[] => {
        const slotted = new Set(this.quickSlots.slots().filter((id): id is string => id !== null));
        return restOfBag(this.store.inventory(), slotted);
    });

    /** The bar's shape (`HudBarShape`), which the overlay reads off the room there is. */
    readonly shape = input<HudBarShape>('roomy');
    /** `cards` with no room in the bar for the eight slots (`slotsFitBar`). */
    readonly inPanel = input(false);
    /** How many cells the slim row's item part is wide (`itemRow`). */
    readonly rowCells = input(4);

    protected readonly row = computed(() => this.shape() === 'row');
    /** The eight slots are behind one button. */
    protected readonly panel = computed(() => this.shape() === 'cards' && this.inPanel());

    // ─── the panel ───

    private readonly panelAsked = signal(false);
    protected readonly panelOpen = computed(() => this.panel() && this.panelAsked());
    private readonly panelButton = viewChild<ElementRef<HTMLButtonElement>>('panelButton');

    /** Opened from the keyboard or a pad (the button holds focus), focus goes on to the first cell. */
    protected togglePanel(): void {
        const open = !this.panelOpen();
        const held = this.host.ownerDocument.activeElement === this.panelButton()?.nativeElement;
        this.panelAsked.set(open);
        if (!open || !held) return;
        this.cdr.detectChanges();
        this.cellNear(0)?.focus();
    }

    /** Shut the open panel (Escape, the pad's B, an item picked); focus inside it goes back to its button. False when there is none. */
    shutPanel(): boolean {
        if (!this.panelOpen()) return false;
        const held = this.cellIndexOf(this.host.ownerDocument.activeElement) !== null;
        this.panelAsked.set(false);
        if (held) this.panelButton()?.nativeElement.focus();
        return true;
    }

    /** A press on the shade beside the open panel. On the click, not the press: the shade has to be there until the press is over. */
    protected onHostClick(event: Event): void {
        if (event.target instanceof Element && event.target.classList.contains('shade')) this.shutPanel();
    }

    protected onAnyPointer(event: Event): void {
        if (this.panelOpen() && !event.composedPath().includes(this.host)) this.panelAsked.set(false);
    }

    protected onPanelFocusOut(event: FocusEvent): void {
        const to = event.relatedTarget;
        if (this.panelOpen() && !(to instanceof Node && this.host.contains(to))) this.panelAsked.set(false);
    }

    /** Escape shuts the open panel before it means the menu or the end of HUD focus mode. */
    private readonly onPanelEscape = (event: KeyboardEvent): void => {
        if (event.key !== 'Escape' || !this.shutPanel()) return;
        event.preventDefault();
        event.stopImmediatePropagation();
    };

    // ─── the slim row ───

    /** The slots that hold an item, which are what the slim row draws. */
    readonly rowItems = computed(() => this.cells().filter(cell => cell.kind !== 'empty'));
    protected readonly moreBefore = signal(false);
    protected readonly moreAfter = signal(false);

    /** Where the slim row stands, in cells, and how many design px one is. */
    private rowScroll(): RowScroll & { step: number } {
        const box = this.slotsBox();
        const [items, cells] = [this.rowItems().length, this.rowCells()];
        const step = items > 0 ? box.scrollWidth / items : 0;
        return { first: step > 0 ? Math.round(box.scrollLeft / step) : 0, cells, items, step };
    }

    private slotsBox(): HTMLElement {
        return this.strip().nativeElement.querySelector<HTMLElement>('.slots')!;
    }

    /** Which sides of the slim row have more items: where its arrows are. */
    protected readScroll(): void {
        const { scrollLeft, scrollWidth, clientWidth } = this.slotsBox();
        const more = this.row() && this.rowItems().length > this.rowCells();
        this.moreBefore.set(more && scrollLeft > 1);
        this.moreAfter.set(more && scrollLeft < scrollWidth - clientWidth - 1);
    }

    private scrollRow(to: number, step: number): void {
        this.slotsBox().scrollLeft = to * step;
        this.readScroll();
    }

    /**
     * An arrow, PageUp / PageDown, LT / RT or the wheel: on by the items in
     * sight. Focus on a cell moves with them; on an arrow that has nowhere
     * further to go and leaves, it goes to the last item on that side.
     */
    private pageRow(direction: PageDirection): void {
        const at = this.rowScroll();
        const active = this.host.ownerDocument.activeElement;
        const onCell = this.cellIndexOf(active) !== null;
        const onArrow = active instanceof HTMLElement && this.host.contains(active) && active.dataset['rowArrow'] !== undefined;
        const first = rowPage(at, direction);
        if (first === at.first) return;
        this.scrollRow(first, at.step);
        const [from, to] = inSight({ ...at, first });
        const end = direction > 0 ? !this.moreAfter() : !this.moreBefore();
        if (onCell || (onArrow && end)) this.cellNear(direction > 0 ? (onCell ? from : to) : onCell ? to : from)?.focus();
    }

    /** Focus brings its item into sight, clear of the arrows. */
    protected onRowFocus(event: FocusEvent): void {
        if (!this.row() || !(event.target instanceof Element)) return;
        const item = this.cellIndexOf(event.target);
        if (item === null) return;
        const at = this.rowScroll();
        this.scrollRow(rowShow(at, item), at.step);
    }

    /** The place of the stack at `bagIndex` in the whole strip, counted on from the eight slots. */
    protected bagCellNumber(bagIndex: number): number {
        return QUICK_SLOT_COUNT + 1 + this.rest().findIndex(stack => stack.bagIndex === bagIndex);
    }

    /**
     * The slim row of a touch phone on its side (doc 69 §7): how many quick
     * slots, from the first, there is room for beside the moves. Null
     * everywhere else: the strip and its pages.
     */
    readonly slimSlots = input<number | null>(null);

    /** How many quick slots that hold an item the slim row leaves out. */
    protected readonly slimMore = computed(() => {
        const slim = this.slimSlots();
        return slim ? this.cells().slice(slim).filter(cell => cell.kind !== 'empty').length : 0;
    });

    /** "R +4" while the touch deck and its R are up; hidden, or on a pad, the pad's own button. */
    protected slimMoreMark(): string {
        const r = touchDeckShown(this.uiSettings.onScreenControls(), this.inputDevice.isTouch(), this.uiSettings.touchButtonsHidden())
            ? 'R'
            : this.inputDevice.padGlyph(LibGamepadButton.RT);
        return `${r} +${this.slimMore()}`;
    }

    /** Every page: the quick slots, then the rest of the bag. The slim row is one page, of its slots. */
    readonly pages = computed((): StripPage[] => {
        const slim = this.slimSlots();
        if (slim !== null) return [{ kind: 'quick', cells: stripPages(this.cells(), [], QUICK_SLOT_COUNT)[0].cells.slice(0, slim) }];
        if (this.row()) return stripPages(this.rowItems(), [], QUICK_SLOT_COUNT);
        return stripPages(this.cells(), this.rest(), QUICK_SLOT_COUNT);
    });

    readonly pageCount = computed(() => this.pages().length);

    private readonly pageAsked = signal(0);

    /** The page on show (0-based), held in range as the bag shrinks. The HUD mounts with each floor, so a floor starts on the slots. */
    readonly page = computed(() => clampPage(this.pageAsked(), this.pageCount()));

    /** The cells of the page on show. */
    readonly shownCells = computed((): readonly StripCell[] => this.pages()[this.page()]?.cells ?? []);

    /** "Quick slots 1 to 8, page 1 of 3", "Rest of the bag, page 2 of 3" (`page_quick` / `page_bag`). */
    private pageName(page: number): string {
        const at = this.pages()[page];
        const params = { page: page + 1, total: this.pageCount() };
        if (at?.kind !== 'quick') return this.t('dungeon.hud.items.page_bag', params);
        const slots = at.cells.flatMap(cell => (cell?.kind === 'quick' ? [cell.cell.slot + 1] : []));
        return this.t('dungeon.hud.items.page_quick', { ...params, from: slots[0], to: slots[slots.length - 1] });
    }

    /** "Quick items" while the strip is one page, else the page on show's name. */
    protected readonly toolbarLabel = computed(() =>
        this.pageCount() > 1 ? this.pageName(this.page()) : this.t('dungeon.hud.items.aria'),
    );

    /** Items in the bag, every stack counted. */
    protected readonly bagCount = computed(() =>
        this.store.inventory().reduce((sum, stack) => sum + Math.max(0, stack.count), 0),
    );

    /**
     * Nothing for the Items page to list, neither a stack nor an item the
     * team holds: Bag is disabled rather than opening the main menu.
     */
    readonly bagEmpty = computed(() => this.store.inventory().length === 0 && heldBagRows(this.store).length === 0);

    /** Bag, unless it is empty (the button is disabled then; a key cannot get round it). */
    pressBag(): void {
        if (this.bagEmpty()) return;
        this.openBag.emit();
    }

    /**
     * "Bag (I)": `label` with the key bound to `dhud.bag` (#6105), so the
     * button's title and name say the bound key and a remap re-labels them
     * (doc 69 §6.2). Just `label` when the action has no key.
     */
    protected bagHint(label: string): string {
        const token = this.bindings.keysFor(INPUT_ACTIONS.DUNGEON_BAG)[0];
        return token ? this.t('dungeon.hud.log.fold_hint', { label, key: keyName(token, (k, p) => this.t(k, p)) }) : label;
    }

    /** The bag stack quick slot `index` (0-based) acts on, or null when it is empty or none are left. */
    bagIndexFor(index: number): number | null {
        return this.cells()[index]?.item?.bagIndex ?? null;
    }

    /**
     * Press quick slot `index` (0-based), whatever it holds and whichever
     * page is on show: its key through the overlay, the item wheel, or the
     * cell itself (`pressCell`). A filled slot opens its stack's action list
     * (`use`), an empty one the bag to choose its item (`choose`), and one
     * whose item has run out says so and opens nothing.
     */
    press(index: number): void {
        const cell = this.cells()[index];
        if (!cell) return;
        if (cell.kind === 'empty') {
            this.choose.emit({ slot: cell.slot });
            return;
        }
        const item = cell.item;
        if (cell.kind === 'spent' || item?.bagIndex == null) {
            const name = quickItemName(item?.itemKey ?? '', (key, params) => this.t(key, params));
            this.announcer.announce(this.t('dungeon.hud.items.none_left', { item: name }));
            return;
        }
        this.use.emit({ slot: cell.slot, bagIndex: item.bagIndex });
    }

    /**
     * Press the cell at position `at` (0-based) of the page on show: a click,
     * a tap, or Enter / Space / A on it. A quick slot is `press`; a stack of
     * the rest of the bag asks for its action list (`useStack`).
     */
    pressCell(at: number): void {
        const cell = this.shownCells()[at];
        if (!cell) return;
        this.shutPanel();
        if (cell.kind === 'quick') this.press(cell.cell.slot);
        else this.useStack.emit({ cell: at, bagIndex: cell.stack.bagIndex });
    }

    /** Quick slot `slot`'s (0-based) button, when the page on show draws it. */
    quickSlotButton(slot: number): HTMLElement | null {
        // Behind their button, the button is what a closed menu hands focus back to.
        if (this.panel() && !this.panelOpen()) return this.panelButton()?.nativeElement ?? null;
        return this.host.querySelector<HTMLElement>(`button[data-quick-slot="${slot + 1}"]`);
    }

    /**
     * The cell to hand focus back to at position `at` of the page on show:
     * that one, else the nearest before it that takes focus, else the first
     * (the bag may have shrunk under it). Null when the page has none.
     */
    cellNear(at: number): HTMLElement | null {
        const spots = focusablePositions(this.pages()[this.page()]);
        if (this.panel() && !this.panelOpen()) return this.panelButton()?.nativeElement ?? null;
        const to = [...spots].reverse().find(spot => spot <= at) ?? spots[0];
        return to === undefined ? null : this.cellButton(to);
    }

    /**
     * One page back (-1) or on (1): the arrows, PageUp / PageDown, LT / RT,
     * a wheel gesture or a swipe. Nothing past either end. Focus moves only
     * if it was already on a cell (doc 86 §2.7): it stays in the same
     * position, or the nearest before it that takes focus on the new page.
     */
    pageBy(direction: PageDirection): void {
        if (this.row()) {
            this.pageRow(direction);
            return;
        }
        const next = clampPage(this.page() + direction, this.pageCount());
        if (next === this.page()) return;
        const from = this.cellIndexOf(this.host.ownerDocument.activeElement);
        this.showPage(next);
        if (from !== null) {
            this.cdr.detectChanges();
            this.cellNear(from)?.focus();
        }
    }

    /** Show page `page` and say so, once ("Rest of the bag, page 2 of 3"). */
    private showPage(page: number): void {
        this.pageAsked.set(page);
        this.announcer.announce(this.pageName(page));
    }

    /** Position `at`'s (0-based) button on the page on show, once it is drawn. */
    private cellButton(at: number): HTMLElement | null {
        return this.host.querySelector<HTMLElement>(`button[data-strip-cell="${at + 1}"]`);
    }

    /** The 0-based position `el` is (or is inside), or null when it is no cell of this strip. */
    private cellIndexOf(el: Element | null): number | null {
        const cell = el instanceof Element ? el.closest<HTMLElement>('button[data-strip-cell]') : null;
        if (!cell || !this.host.contains(cell)) return null;
        const n = Number(cell.dataset['stripCell']);
        return Number.isInteger(n) && n > 0 ? n - 1 : null;
    }

    /** A cross-page move decided in the capture phase, landed after the toolbar's. */
    private pendingFocus: number | null = null;

    /**
     * The strip's keys (doc 86 §3) that the roving toolbar does not answer
     * the strip's way: an arrow off a page's end, Home / End over more than
     * one page, and Up / Down a row (staying put at the grid's edge, onto a
     * spent slot, and on the slim row's one). The page turns here,
     * before the toolbar's own handler moves focus inside the page it sees;
     * the cell is focused after it (`settleStripFocus`). The event is never
     * stopped: only its default is, so Phaser's window listener still sees
     * the key.
     */
    private readonly onStripKeydownCapture = (event: KeyboardEvent): void => {
        this.pendingFocus = null;
        if (event.altKey || event.ctrlKey || event.metaKey) return;
        const at = this.cellIndexOf(event.target as Element | null);
        if (at === null) return;
        const rtl = this.dir?.value === 'rtl';
        const move = stripMove(event.key, { page: this.page(), at }, this.pages().map(focusablePositions), {
            forward: rtl ? 'ArrowLeft' : 'ArrowRight',
            backward: rtl ? 'ArrowRight' : 'ArrowLeft',
        }, this.row() ? QUICK_SLOT_COUNT : QUICK_SLOT_COLUMNS);
        if (move === null) return;
        event.preventDefault();
        if (move === 'stay') return;
        if (move.page !== this.page()) this.showPage(move.page);
        this.pendingFocus = move.at;
    };

    /** After the toolbar's keydown: land a move `onStripKeydownCapture` planned. */
    protected settleStripFocus(): void {
        const at = this.pendingFocus;
        this.pendingFocus = null;
        if (at === null) return;
        this.cdr.detectChanges();
        this.cellButton(at)?.focus();
    }

    /** "Previous items (Page Up or LT button)": the name, its key and its pad button. */
    protected pageHint(labelKey: string, action: InputAction): string {
        const label = this.t(labelKey);
        const t = (key: string, params?: object) => this.t(key, params);
        const token = this.bindings.keysFor(action)[0];
        const button = this.bindings.buttonsFor(action)[0];
        if (token === undefined || button === undefined) return label;
        return this.t('dungeon.hud.items.page_hint', {
            label,
            key: keyName(token, t),
            pad: padButtonName(button, t, this.inputDevice.padFamily()),
        });
    }

    // ─── wheel (doc 86 §4; the swipe is DragPage's, in the constructor) ───

    /** One page per wheel gesture, the lists' own rule (`WheelPage`). */
    private readonly wheel = new WheelPage({
        pageBy: step => this.pageBy(step),
        gapMs: BALANCE.quickBarWheelGapMs,
    });

    /** A wheel event over the strip: the events inside one gesture after its first turn nothing. */
    protected onWheel(event: WheelEvent): void {
        this.wheel.onWheel(event);
    }

    /**
     * What a cell is called: a quick slot with the key that presses it
     * (`quickCellLabel`, "Oran Berry, 3, Shift + 1"), a stack of the bag
     * with its count ("Pecha Berry, 2"); the page's name says which page.
     */
    protected cellLabel(cell: NonNullable<StripCell>): string {
        const t = (key: string, params?: object) => this.t(key, params);
        if (cell.kind === 'quick') return quickCellLabel(cell.cell, t, quickSlotKey(this.bindings, cell.cell.slot, t));
        return this.t('dungeon.hud.items.slot_count', { item: quickItemName(cell.stack.itemKey, t), count: cell.stack.count });
    }
}
