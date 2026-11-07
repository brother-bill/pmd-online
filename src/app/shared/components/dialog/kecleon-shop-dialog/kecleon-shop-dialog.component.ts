import {
    ChangeDetectionStrategy,
    Component,
    DestroyRef,
    ElementRef,
    Injector,
    afterNextRender,
    afterRenderEffect,
    computed,
    inject,
    signal,
    untracked,
    viewChild,
} from '@angular/core';
import { Grid, GridCell, GridCellWidget, GridRow } from '@angular/aria/grid';
import { DIALOG_DATA } from '@angular/cdk/dialog';
import { TranslateService } from '@ngx-translate/core';
import { firstValueFrom } from 'rxjs';
import { SaveService } from '../../../../core/services/save/save.service';
import { SyncService } from '../../../../core/services/sync/sync.service';
import { ItemGrantService } from '../../../../core/services/grant/item-grant.service';
import { PmdDialogFrameComponent } from '../pmd-dialog-frame/pmd-dialog-frame.component';
import { PmdTabStripComponent } from '../pmd-tab-strip/pmd-tab-strip.component';
import { PmdCursorRailComponent } from '../../cursor-list/pmd-cursor-rail.component';
import { PmdIconGridDirective } from '../../cursor-list/pmd-icon-grid.directive';
import { PmdHoverDetailDirective } from '../../hover-detail/pmd-hover-detail.directive';
import type {
    PmdHoverDetail,
    PmdHoverDetailAction,
} from '../../hover-detail/pmd-hover-detail.directive';
import { PmdPointerMediaService } from '../../hover-detail/pmd-pointer-media.service';
import {
    SHOP_PRICING,
    TERRAIN_WARE_ID,
    CAMP_WARE_ID,
    WARES_CATEGORIES,
    dailyShopStock,
    emoteShelf,
    gardenShelf,
    groundShelf,
    WORKSHOP_STATIONS,
    WORKSHOP_TOOLS,
    scrollWareRecipe,
    swatchShelf,
    wardrobeShelf,
    wardrobeWareAccessory,
    waresCategory,
    workshopShelf,
} from '../../../config/shop.config';
import { WardrobeOwnershipService } from '../../../../core/services/wardrobe/wardrobe-ownership.service';
import { wardrobeKey } from '../../../config/accessories.config';
import { accessoryPreview } from '../../../lib/wardrobe/accessory-preview';
import type { AccessoryPreview } from '../../../lib/wardrobe/accessory-preview';
import { BALANCE } from '../../../config/balance.config';
import { FriendAreasDialogComponent, type FriendAreasData } from '../friend-areas-dialog/friend-areas-dialog.component';
import { TerrainPickerDialogComponent } from '../terrain-picker-dialog/terrain-picker-dialog.component';
import type { TerrainPickerData } from '../terrain-picker-dialog/terrain-picker-dialog.component';
import { DialogService } from '../../../../core/services/dialog/dialog.service';
import { HomeTerrainService } from '../../../../core/services/home/home-terrain.service';
import { getEmoteDef } from '../../../config/emote-registry';
import { EmoteService } from '../../../../core/services/emote/emote.service';
import type { ShopKind, ShopStockEntry, WaresCategory } from '../../../config/shop.config';
import { isPlaceholderFurniture } from '../../../config/furniture-registry';
import { CraftingService } from '../../../../core/services/crafting/crafting.service';
import { isFurniturePlaced, ownedCopies } from '../../../lib/home/transfer-recovery';
import { rankForRp } from '../../../lib/dungeon/progression';
import { ITEM_CONFIGS } from '../../../types/dungeon-item-types';
import { hasItemIcon } from '../../../lib/items/item-icon';
import { rowSlotsUsed } from '../../../lib/items/item-stacking';
import { ItemIconComponent } from '../../item-icon/item-icon.component';
import {
    ITEM_REGISTRY,
    WATERING_CAN_ID,
    describeItem,
    getItemDef,
} from '../../../config/item-registry';
import { unlockedWildRows } from '../../../lib/home/garden';
import { TownRecordsService } from '../../../../core/services/town-records/town-records.service';
import { ShopRefreshService } from '../../../../core/services/shop/shop-refresh.service';
import {
    recordShopSale,
    shopSalesRecordOf,
    soldThrough,
    withSalesApplied,
} from '../../../../core/services/shop/shop-sales';
import { DailyCycleService } from '../../../../core/services/daily/daily-cycle.service';
import { HAGGLER_DISCOUNT, hagglerActiveFor } from '../../../lib/dungeon/turn-system/iq-skills';
import { getPMDSpecies } from '../../../lib/pokemon-data';
import { ProgressService } from '../../../../core/services/progress/progress.service';
import { LibGameButtonDirective } from '@singularity/ngx-ui';
import { wareTileFit } from './shop-shelf-fit';
import type { WareTileFit } from './shop-shelf-fit';

interface BagRow {
    itemId: string;
    name: string;
    qty: number;
    sellPrice: number;
    /** Stuck copies (doc 30 §1.4) — Kecleon won't buy those. */
    stickyQty: number;
}

/**
 * One counter CELL, whichever tab it came from.
 *
 * All three tabs used to render their own `<ul>` with their own copy of the
 * `(mouseenter)`/`(focus)` hover pair on two controls each. One shape for all
 * of them is what lets the dialog hold ONE windowed list (doc 29 §7b) — and
 * with the list owning the cursor, those six handlers become one
 * `pointerenter` that a tap does not fire. That consolidation is unchanged by
 * the move to an icon grid (§6c): one shape, one cursor, one rail. Only the
 * shape of a cell changed.
 */
interface ShopRow {
    /** Item id — the key `describeItem` and every handler looks up. */
    key: string;
    name: string;
    /** Stock on the Buy side, owned count on the Sell side. */
    qty: number;
    /** Swatches are one-of-a-kind, so "×1" would be noise. */
    showQty: boolean;
    price: number;
    /** Stuck copies (doc 30 §1.4), Sell side only. */
    stickyQty: number;
    /**
     * This piece still draws as a labelled primitive (doc 31 §7, W4). Said
     * out loud on the shelf, because the counter is where you decide to spend
     * Poké on it and the bag icon beside the name is a real sprite either
     * way — buying a "Bed" and getting a pink rectangle is a surprise the row
     * can cheaply avoid.
     */
    noArt: boolean;
    /** Sold out, or a pile Kecleon will not take. */
    disabled: boolean;
    action: string;
    actionAria: string;
}

export interface KecleonShopDialogData {
    /** Which brother's counter: green sells items (default), purple sells TMs. */
    kind?: ShopKind;
}

/**
 * A tab on some counter: the two every counter has, plus the Wares shelves.
 * `'buy'` means "everything for sale here" and only the non-Wares counters
 * use it — the Wares counter's buy side is its ten shelves.
 */
type ShopTab = 'buy' | 'sell' | WaresCategory;

/**
 * Kecleon Shop (doc 08 §3): seeded daily rotation — same stock for every
 * player — with buy/sell at registry prices against the profile's money.
 * The counter is split like the original game: green Kecleon trades in
 * items, his purple brother in TMs (each side buys back only its wares).
 * The fourth counter, the Wares, is the same component under a different
 * keeper: Sudowoodo, on the square's east road (owner 2026-10-13).
 *
 * ## One windowed list, whichever tab is showing (doc 29 §7b)
 *
 * The tabs share ONE list SHAPE and one cursor rather than each owning its
 * own hover state, which is the change doc 29 §7 asked for: the `hovered`
 * signal and the `(mouseenter)`/`(focus)` pair repeated on six controls
 * across three tabs are gone, and the info line reads the LIST's cursor
 * instead. That matters beyond tidiness — a pane driven by hover is a pane a
 * keyboard player never sees change, and the cursor is the one position both
 * input worlds move.
 *
 * The strip is `@angular/aria` tabs with `[preserveContent]="false"`, so
 * exactly one shelf's grid is instantiated at a time and a tab change builds
 * a fresh one. That is what sends the cursor home for free: a cursor left in
 * a shorter shelf would point at something that is no longer on it, the page
 * is derived from the cursor, and `ngGrid`'s own roving tabindex cannot be
 * moved from the outside — there is no API for it, and the only other way is
 * to steal focus from the tab the player just pressed (§3.2 forbids that).
 *
 * ## An icon grid, not a column of rows (doc 29 §6c), 2026-09-20
 *
 * The owner's words:
 *
 * > "The kecleon shop needs the grid layout system too like the storage."
 *
 * A row here was a name, a price and one Buy button — one ware per line of
 * dialog, and at the desktop pane zoom of 3 a 420px counter showed five of
 * them. The same box holds an icon grid: a 44px cell per ware, a dozen a row
 * and three rows of them, which is the shape a shop counter actually had in
 * the games this imitates. Pagination is unchanged in kind — the grid still
 * renders a measured WINDOW with `app-pmd-cursor-rail` below it and nothing
 * scrolls (`scroll="none"`), it is simply two-dimensional now.
 *
 * `@angular/aria`'s `ngGrid` owns the arrows, the roving tabindex and the
 * single tab stop; `PmdIconGridDirective` owns the three questions the grid
 * has no opinion about — how many cells fit, which page of the list they are,
 * and what to do with an arrow the grid clamped. That is the same ONE roving
 * model the register uses, not a third one (§7a).
 *
 * **A cell is the icon; the price is its badge**, where storage puts the
 * quantity. Everything a row used to spell out — the name, the price, what
 * is in stock, whether you can afford it, whether the art is a placeholder —
 * follows the CURSOR and not the pointer, from three places:
 *
 * - every cell's `aria-label`, announced on focus;
 * - the info line in the footer, written by `(focus)` as well as by a mouse
 *   `pointerenter`, so a keyboard and a controller see what a pointer sees;
 * - the action menu the cell opens.
 *
 * Hover is the only one of the three a keyboard cannot reach, which is
 * exactly why it is the only one that is not load-bearing.
 *
 * **"You can't afford this" is a reason, never a silently dead button.**
 * Sold out and "every copy is stuck" disable the action — and the menu says
 * which, on the line above it. Being short of Poké does NOT: the Buy button
 * stays live, the shortfall is on the cell's label, in the info line and in
 * the menu, and pressing it gets Kecleon's own refusal in the notice. A
 * control that is dead for a reason nobody stated is the defect §6c's info
 * line exists to prevent.
 *
 * ## The Wares counter browses by shelf (doc 31 §4 D1)
 *
 * Three counters have two tabs; the fourth has eleven, because a catalogue
 * that grew from six real props to fifty is one you browse rather than
 * scroll. Its Buy tab became the ten `WARES_CATEGORIES` shelves, and the old
 * Swatches tab became two of them — a swatch's section IS a category, so
 * Wallpaper and Floor need no case of their own. That is the whole change:
 * one more filter on the one list, no second cursor, no second source.
 *
 * A tab is a filter over `buyable()` and nothing else, which is what keeps
 * the Floor shelf able to mix a daily-roll floor prop with the swatch shelf
 * beneath it. `showQty` moved onto the ENTRY for the same reason — asking
 * "which tab am I on" would have got that row wrong.
 *
 * Wares whose art has not been drawn say so (doc 31 §7, W4): the ✎ marker on
 * the cell plus the words in its label and in the info line, marker + word
 * like the sticky one beside it, so a piece that will place as a labelled
 * rectangle is not a surprise you pay Poké for. The flag is the registry's
 * own `placeholder`, read through `isPlaceholderFurniture()` — the same fact
 * `pnpm run audit:placeholders` counts and the F3 gallery lists.
 */
@Component({
    selector: 'app-kecleon-shop-dialog',
    standalone: true,
    changeDetection: ChangeDetectionStrategy.OnPush,
    imports: [LibGameButtonDirective, 
        PmdDialogFrameComponent,
        PmdTabStripComponent,
        Grid,
        GridRow,
        GridCell,
        GridCellWidget,
        PmdIconGridDirective,
        PmdCursorRailComponent,
        PmdHoverDetailDirective,
        ItemIconComponent,
    ],
    template: `
        <app-pmd-dialog-frame [label]="title" size="full" scroll="none">
            <h2 class="title" pmdDialogHeader>{{ title }}</h2>
            <p class="money" role="status" pmdDialogHeader>
                💰 {{ money() }} Poké
                <!-- The WHOLE bag in slots, not this counter's sell list:
                     whatever shelf you buy from, the bag is what fills -->
                @if (bagCapacity(); as capacity) {
                <span class="capacity">
                    <span aria-hidden="true">{{ t('capacity.bag', capacity) }}</span>
                    <span class="sr-only">{{ t('capacity.aria.bag', capacity) }}</span>
                </span>
                }
            </p>
            <app-pmd-tab-strip
                #strip="pmdTabStrip"
                class="tabs"
                [class.shelves]="kind === 'wares'"
                pmdDialogHeader
                [overflow]="kind === 'wares' && phone() ? 'scroll' : 'wrap'"
                [tabs]="tabs"
                [selected]="tab()"
                (selectedChange)="switchTab($event)"
                [ariaLabel]="title" />

            <!-- ONE pane at a time, and REBUILT when the shelf changes: the
                 loop plus the test is what destroys the old block and creates
                 a new one, where a bare @if on the shelf value would keep the
                 same block alive (its condition never stops being true) and
                 with it the same grid. That rebuild is what makes "the cursor
                 comes home" true by construction — ngGrid owns its own active
                 cell and exposes no way to move it, so a grid that survived
                 the switch would keep its roving tabindex on the previous
                 shelf's cell: the highlight would come home and the next Tab
                 into the shelf would not. -->
            @for (shelf of tabKeys; track shelf) { @if (tab() === shelf) {
            <div
                class="pane"
                role="tabpanel"
                [id]="strip.panelId(shelf)"
                [attr.aria-labelledby]="strip.tabId(shelf)">
                <!-- Portrait, narrow: the same pane, ABOVE the shelf, because
                     the footer is a phone's length away down there (owner,
                     2026-09-22). One instance at a time — it carries
                     role="note", and a second copy would be a second thing to
                     read. Storage makes the identical move. -->
                @if (nearDetail()) {
                <div class="info info-top" role="note">{{ infoText() }}</div>
                }
                <ul
                    class="grid"
                    ngGrid
                    focusMode="roving"
                    rowWrap="nowrap"
                    colWrap="continuous"
                    #grid="appPmdIconGrid"
                    #shelfGrid
                    [class.tiles]="tileFit() !== null"
                    [style.--pmd-tile-cols]="tileFit()?.cols"
                    [style.--pmd-tile-h.px]="tileFit()?.height"
                    [style.--pmd-tile-desc-lines]="tileFit()?.descLines"
                    [appPmdIconGrid]="rows()"
                    [appPmdHoverDetail]="hoverDetail()"
                    [hoverDetailDisabled]="panelRow() !== null || terrainPickerOpen()"
                    [ariaLabel]="listLabel()">
                    @for (gridRow of grid.rows(); track gridRow.index) {
                    <li class="grid-row" ngGridRow [rowIndex]="gridRow.index">
                        @for (slot of gridRow.cells; track slot.item.key) {
                        @let item = slot.item;
                        <span class="cell" ngGridCell [colIndex]="slot.column">
                            <button
                                type="button"
                                class="icon"
                                [class.pmd-cursor-active]="slot.active"
                                [class.blocked]="item.disabled"
                                ngGridCellWidget
                                [attr.aria-label]="cellLabel(item)"
                                (pointerenter)="hoverCell($event, grid, slot.index)"
                                (focus)="point(slot.index)"
                                (click)="openPanel(item, slot.index)">
                                <!-- The art's box: the whole cell in the
                                     icon grid, a square at the start of a
                                     tile (shop-shelf-fit.ts). -->
                                <span class="art-box">
                                @if (hasIcon(item.key)) {
                                <app-item-icon
                                    class="art"
                                    [itemId]="item.key"
                                    (failed)="iconFailed(item.key)" />
                                } @else if (previewFor(item.key); as preview) {
                                <!-- A Wardrobe piece is its own pixel rows, not a bag icon;
                                     the viewBox's 2px margin keeps an 11px hat off
                                     the cell's border. -->
                                <svg class="art accessory" aria-hidden="true" focusable="false"
                                    shape-rendering="crispEdges"
                                    [attr.viewBox]="'-2 -2 ' + (preview.w + 4) + ' ' + (preview.h + 4)">
                                    @for (run of preview.runs; track $index) {
                                    <rect [attr.x]="run.x" [attr.y]="run.y" [attr.width]="run.w" height="1"
                                        [attr.fill]="run.fill" />
                                    }
                                </svg>
                                } @else {
                                <span class="art glyph" aria-hidden="true">{{
                                    glyphFor(item.key)
                                }}</span>
                                }
                                <!-- Stock, or how many you hold: on the art,
                                     where storage puts a quantity, so it is
                                     never read as part of the price. -->
                                @if (tileFit() && item.showQty) {
                                <span class="tile-qty" aria-hidden="true">×{{ item.qty }}</span>
                                }
                                </span>
                                @if (tileFit()) {
                                <!-- A tile says what a cell keeps behind the
                                     cursor. Hidden from the accessibility
                                     tree: the button's label already says
                                     all of it, and the same words twice is
                                     noise. -->
                                <span class="tile-text" aria-hidden="true">
                                    <span class="tile-head">
                                        <span class="tile-name">{{ item.name }}</span>
                                        <span class="tile-price">{{ t('story.shop.grid.price', { price: item.price }) }}</span>
                                    </span>
                                    <span class="tile-desc">{{ describe(item.key) }}</span>
                                </span>
                                } @else {
                                <!-- The badge storage spends on a quantity: at
                                     a counter the one number you read off a
                                     shelf at a glance is the PRICE. -->
                                <span class="tag" aria-hidden="true">{{ item.price }}</span>
                                }
                                <!-- Marker AND the word — the word is in the
                                     label and the info line; never colour
                                     alone (WCAG 1.4.1). -->
                                @if (markFor(item); as mark) {
                                <span class="mark" aria-hidden="true">{{ mark }}</span>
                                }
                            </button>
                        </span>
                        }
                    </li>
                    } @empty {
                    <li class="grid-row" ngGridRow>
                        <span class="cell empty" ngGridCell>{{ emptyMessage() }}</span>
                    </li>
                    }
                </ul>
                <app-pmd-cursor-rail [list]="grid" />

                @if (panelRow(); as row) {
                <!-- The action menu, OVER the grid rather than instead of it
                     (doc 29 §6c): the grid stays mounted, so closing is a
                     focus move rather than a re-measure, and the card is
                     absolutely positioned so opening it does not shrink the
                     box the window was measured against. It cannot live
                     inside a CELL either — that would make the cell's height
                     depend on its state, and one taller cell desynchronises
                     the measured window (doc 29 §6.1). -->
                <div
                    class="panel"
                    role="group"
                    [attr.aria-label]="panelLabel(row)"
                    (keydown)="onPanelKeydown($event)">
                    <button
                        type="button"
                        libGameBtn variant="secondary" class="panel-close"
                        [attr.aria-label]="t('story.shop.grid.back')"
                        (click)="closePanel()">
                        <span aria-hidden="true">×</span>
                    </button>

                    <div class="panel-head">
                        <span class="thumb large" aria-hidden="true">
                            @if (hasIcon(row.key)) {
                            <app-item-icon
                                class="art"
                                [itemId]="row.key"
                                (failed)="iconFailed(row.key)" />
                            } @else {
                            {{ glyphFor(row.key) }}
                            }
                        </span>
                        <div class="panel-lines">
                            <h3 class="panel-title">{{ row.name }}</h3>
                            <p class="panel-sub">{{ cellDetail(row) }}</p>
                        </div>
                    </div>
                    <p class="panel-desc">{{ describe(row.key) }}</p>
                    <div class="panel-actions">
                        <button
                            type="button"
                            libGameBtn variant="secondary" class="action"
                            [disabled]="row.disabled"
                            [attr.aria-label]="row.actionAria"
                            (click)="act(row)">
                            {{ row.action }}
                        </button>
                    </div>
                </div>
                }
            </div>
            } }

            <div class="footer" pmdDialogFooter>
                <!-- One ROW, not three stacked blocks. Every authored pixel of
                     chrome is a pixel of grid, and at the desktop pane zoom of
                     3 the dialog only has ~331 of them to spend (doc 29 §6c).
                     The info line is what the CURSOR is on, so nobody buys
                     blind — written by focus as well as by hover. -->
                <!-- Leaving is the frame's X (and B, and Escape). The Mega
                     counter on a portrait screen has neither the info line
                     nor Refresh here, so it draws no empty row. -->
                @if (!nearDetail() || kind !== 'megas') {
                <div class="foot-row">
                    @if (!nearDetail()) {
                    <div class="info" role="note">{{ infoText() }}</div>
                    }
                    <!-- Never disabled and never removed: at the daily cap
                         it says so, and pressing it gets Kecleon's own
                         answer in the notice. A button that vanished
                         under the player's focus after the last refresh
                         would drop focus to the page, and a dead one
                         states no reason (doc 29 §6c). -->
                    @if (kind !== 'megas') {
                    <div class="actions">
                        <button
                            type="button"
                            libGameBtn variant="secondary" class="refresh"
                            (click)="performRefresh()"
                            [attr.aria-label]="refreshAria()"
                            [title]="refreshAria()">
                            {{ refreshLabel() }}
                        </button>
                    </div>
                    }
                </div>
                }
                @if (notice()) {
                <p class="notice" role="status">{{ notice() }}</p>
                }
            </div>
        </app-pmd-dialog-frame>
    `,
    styles: [
        `
            /* One cell size for the dialog, so the arithmetic here and the
               directive's measurement cannot drift apart. */
            app-pmd-dialog-frame {
                --pmd-icon-cell: var(--ui-icon-grid-min, 44px);
                --pmd-icon-gap: var(--ui-space-2, 4px);
            }

            /* Grid mode is size="full" — a counter is a workspace, and the
               frame's caps ARE the definite height the measurement needs
               (96dvw x 92dvh, padding trimmed). The old fixed 420px/560px
               widths are gone with the rows they sized: measured at 1920x1080
               where the pane zoom is 3, a 420px frame left the list five rows
               of ten, and eleven Wares shelves needed the 560px variant just
               to wrap the tab strip to two lines. At the caps the strip fits
               and the shelf below it is a grid. */

            .title {
                margin: 0;
                font-size: calc(18px * var(--ui-font-scale, 1));
            }

            .money {
                margin: var(--ui-space-1) 0 var(--ui-space-3);
                color: var(--pmd-gold-bright);
                font-size: calc(13px * var(--ui-font-scale, 1));
                /* 💰 is not in Pokemon-MD, so this line is sized by the
                   fallback face — state the box rather than let 'normal'
                   re-round it at every used size (ui-scale.config.ts). */
                line-height: 1.2;
                /* The bag counter rides the purse's line, at its far end */
                display: flex;
                align-items: baseline;
                gap: var(--ui-space-5);
            }

            .capacity {
                margin-left: auto;
                white-space: nowrap;
            }

            /* The counter's spoken form; the used/max glyphs are aria-hidden */
            .sr-only {
                position: absolute;
                width: 1px;
                height: 1px;
                overflow: hidden;
                clip: rect(0 0 0 0);
                white-space: nowrap;
            }

            .tabs {
                display: block;
                margin-bottom: var(--ui-space-4);
            }

            /* Fourteen shelves do not fit on one line, and a tab must never
               shrink below its label — shrinking is what stops a wrap from
               happening. The strip already wraps; these are the "do not
               shrink" and "a point smaller" halves, handed to it as custom
               properties (which inherit through emulated encapsulation)
               rather than reached for with ::ng-deep.
               On a phone the wrap took three or four rows (~130 px of a
               390 px-wide screen's dialog, hub UI audit 2026-11-06), so
               there the strip scrolls in ONE row instead (overflow, bound
               above); a desktop keeps its two wrapped rows, every shelf in
               sight. */
            .tabs.shelves {
                --pmd-tab-flex: 1 0 auto;
                --pmd-tab-font-size: calc(11px * var(--ui-font-scale, 1));
            }

            .pane {
                display: flex;
                flex-direction: column;
                flex: 1;
                min-height: 0;
                /* The positioning context for the action menu below, so
                   opening it does not take height from the grid. */
                position: relative;
            }

            /* Aria marks the unselected panels inert but leaves them in flow;
               without this every shelf's box stacks under the live one. */
            .pane[inert] {
                display: none;
            }

            /* No flex or overflow here: PmdIconGridDirective host-binds
               flex: 1 1 0, min-height: 0 and overflow: hidden, so the
               measured box is what the pane had left rather than what the
               cells add up to. */
            .grid {
                list-style: none;
                margin: 0;
                padding: 0;
                display: flex;
                flex-direction: column;
                row-gap: var(--pmd-icon-gap);
            }

            /* Never wraps: a wrapped row is a row of a different height, and
               one of those desynchronises the measured window from what it
               measured (doc 29 §6.1). */
            .grid-row {
                display: flex;
                flex-wrap: nowrap;
                column-gap: var(--pmd-icon-gap);
                flex: 0 0 auto;
                /* Centred once the cells stopped growing (appPmdIconGrid). */
                margin-inline-start: var(--pmd-icon-inset, 0);
            }

            /* A box the grid sizes: counted off its minimum, then grown to
               share the row out (appPmdIconGrid's markup contract). */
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
                /* Stated, and it has to be: a gridcell carries tabindex="-1",
                   which styles.scss's zero-specificity ring-clearance floor
                   matches — 6px of padding inside a fixed 44px box, twice
                   over (cell and button), would leave 14px of art. The cell
                   never takes the ring itself while it holds a widget (it
                   delegates its tab stop), so the clearance belongs to the
                   button inside it, which takes the floor untouched. */
                padding: 0;
            }

            /* …except the EMPTY cell, which holds no widget and therefore IS
               the focus target. It keeps the floor. */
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

            /* 40 authored px against WCAG 2.2 AA's 24 CSS-px minimum (2.5.8);
               a CDK pane's zoom only enlarges it from there. */
            .icon {
                position: relative;
                display: flex;
                align-items: center;
                justify-content: center;
                box-sizing: border-box;
                width: 100%;
                height: 100%;
                /* No padding of its own: styles.scss's --lib-game-ring-clearance
                   floor is the one that applies, so the inset focus ring has
                   the band it needs and the audit has nothing to argue with. */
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

            /* Sold out, or a pile Kecleon will not take. The dimming is the
               THIRD signal — the ✕ marker and the words in the label and the
               info line are the first two (WCAG 1.4.1). */
            .icon.blocked {
                opacity: 0.55;
                border-style: dashed;
            }

            /* The cursor cell, so the window's position is visible at a
               glance — alongside the focus ring, never instead of it. */
            .icon.pmd-cursor-active {
                background: rgba(128, 216, 255, 0.22);
                border-color: rgba(128, 216, 255, 0.65);
            }

            .art {
                width: 100%;
                height: 100%;
                object-fit: contain;
            }

            /* In the icon grid the art box is not a box at all: the art
               fills the cell, as it always did. */
            .art-box {
                display: contents;
            }

            /* ── Ware tiles (shop-shelf-fit.ts) ──
               The whole shelf on one page, each ware with its name, its
               price in gold and what it does, the row's width shared out
               between the columns the fit chose. Still FIXED boxes: the
               width depends on the box and the column count, never on how
               many tiles a row holds, so the directive's floor(box / stride)
               reads back the same count (less the one pixel kept in hand
               for offsetWidth's rounding). */
            .grid.tiles .cell {
                /* No minimum: a tile is counted off its drawn width, which
                   the shelf fit already shares out, so it does not fill. */
                min-width: 0;
                width: calc(
                    (100% - (var(--pmd-tile-cols) - 1) * var(--pmd-icon-gap)) / var(--pmd-tile-cols) - 1px
                );
                height: var(--pmd-tile-h);
            }

            /* Text from the top, so every tile's name sits on one line
               across the row whatever its description's length; the art
               stays centred in its own box. */
            .grid.tiles .icon {
                align-items: flex-start;
                justify-content: flex-start;
                gap: var(--ui-space-4);
                text-align: start;
            }

            .grid.tiles .art-box {
                display: flex;
                flex: 0 0 auto;
                align-items: center;
                justify-content: center;
                position: relative;
                align-self: center;
                width: 32px;
                height: 32px;
                image-rendering: pixelated;
            }

            .tile-text {
                display: flex;
                flex-direction: column;
                gap: 2px;
                flex: 1 1 auto;
                min-width: 0;
            }

            .tile-head {
                display: flex;
                align-items: baseline;
                gap: var(--ui-space-3);
                min-width: 0;
            }

            .tile-name {
                flex: 1 1 auto;
                min-width: 0;
                overflow: hidden;
                text-overflow: ellipsis;
                white-space: nowrap;
                font-size: calc(12px * var(--ui-font-scale, 1));
                line-height: 1.2;
            }

            /* The quantity badge, storage's shape. x is a fallback-face
               glyph: its own stated box. */
            .tile-qty {
                position: absolute;
                right: -4px;
                bottom: -4px;
                padding: 0 2px;
                background: rgba(0, 0, 0, 0.7);
                border-radius: calc(2px * var(--ui-chrome, 1));
                font-size: max(var(--ui-text-floor, 0px), calc(10px * var(--ui-font-scale, 1)));
                line-height: 1.1;
            }

            .tile-price {
                flex: 0 0 auto;
                white-space: nowrap;
                color: var(--pmd-gold);
                font-size: calc(12px * var(--ui-font-scale, 1));
                line-height: 1.2;
                font-variant-numeric: tabular-nums;
            }

            /* As many lines as the fit made room for, then an ellipsis: the
               whole sentence is in the label, the info line and the menu. */
            .tile-desc {
                display: -webkit-box;
                -webkit-box-orient: vertical;
                -webkit-line-clamp: var(--pmd-tile-desc-lines, 1);
                line-clamp: var(--pmd-tile-desc-lines, 1);
                overflow: hidden;
                font-size: max(var(--ui-text-floor, 0px), calc(10.5px * var(--ui-font-scale, 1)));
                line-height: 1.25;
                color: rgba(255, 255, 255, 0.82);
            }

            /* The stand-in for a ware with no sprite: an emote's own glyph,
               the Ground row's, or a "?". Centred in the same box the art
               would have filled. */
            .art.glyph {
                display: flex;
                align-items: center;
                justify-content: center;
                font-size: calc(16px * var(--ui-font-scale, 1));
                /* Its own box, not UI_FONT_LINE_HEIGHT: these are glyphs
                   Pokemon-MD does not have, so the fallback face renders them
                   and the game font's 0.625 box would collapse it. */
                line-height: 1;
            }

            /* The price rides the icon rather than taking a line: it is the
               one number a player reads off a shelf at a glance, and the
               name, the stock and the description are one focus away. */
            .tag {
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

            /* line-height 1 against its own size, not UI_FONT_LINE_HEIGHT:
               ✕ ⚠ 🔒 ✎ are glyphs Pokemon-MD does not have and the game
               font's 0.625 box would collapse the fallback face that renders
               them. */
            .mark {
                position: absolute;
                left: 0;
                top: 0;
                font-size: max(var(--ui-text-floor, 0px), calc(9px * var(--ui-font-scale, 1)));
                line-height: 1;
            }

            /* A card over the grid's lower edge, not a page that replaces
               it. Absolute, because a flow sibling would shrink the box the
               window was measured against and re-page the grid underneath
               every time the menu opened. */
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

            /* Top-right, out of the content's way, and a real named button:
               the glyph is aria-hidden and the name is the i18n one. */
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

            .panel-head {
                display: flex;
                align-items: center;
                gap: var(--ui-space-4);
            }

            .thumb.large {
                display: flex;
                align-items: center;
                justify-content: center;
                box-sizing: border-box;
                flex: 0 0 auto;
                width: calc(56px * var(--ui-font-scale, 1));
                height: calc(56px * var(--ui-font-scale, 1));
                border: 1px solid rgba(255, 255, 255, 0.25);
                border-radius: var(--ui-radius-sm);
                background: rgba(0, 0, 0, 0.25);
                font-size: calc(20px * var(--ui-font-scale, 1));
                line-height: 1;
                image-rendering: pixelated;
            }

            .panel-lines {
                min-width: 0;
            }

            .panel-title {
                margin: 0;
                font-size: calc(15px * var(--ui-font-scale, 1));
                line-height: 1.1;
            }

            .panel-sub {
                margin: var(--ui-space-1) 0 0;
                font-size: max(var(--ui-text-floor, 0px), calc(11px * var(--ui-font-scale, 1)));
                line-height: 1.3;
                opacity: 0.85;
            }

            .panel-desc {
                margin: 0;
                font-size: max(var(--ui-text-floor, 0px), calc(11px * var(--ui-font-scale, 1)));
                line-height: 1.35;
                opacity: 0.85;
            }

            .panel-actions {
                display: flex;
                flex-wrap: wrap;
                gap: var(--ui-space-3);
            }

            .action {
                font-size: max(var(--ui-text-floor, 0px), calc(11px * var(--ui-font-scale, 1)));
                /* Stated: screen space re-resolves AND re-rounds 'normal' at
                   every used font size, and a button whose box varies with
                   the pane zoom desynchronises the measured window. */
                line-height: 1;
                padding: var(--ui-space-3) var(--ui-space-5);
            }

            .footer {
                display: flex;
                flex-direction: column;
            }

            .foot-row {
                display: flex;
                align-items: center;
                /* Portrait moves the "info" pane out of this row; what is left
                   belongs at the end, where it always was. With the pane
                   present its "flex: 1 1 auto" fills the row and this has
                   nothing to do. */
                justify-content: flex-end;
                gap: var(--ui-space-4);
                /* No rule of its own above it: the frame's foot band draws
                   the divider and the padding (a second hr here doubled it). */
            }

            /* Two lines reserved, because a ware's preview is its whole
               description — and reserved rather than content-sized, since the
               text swaps as the cursor moves and a pane that sized to each
               description would resize the grid above it on every arrow
               press. A longer description clips; the same words are on the
               focused cell's own label and in the action menu. */
            .info {
                flex: 1 1 auto;
                min-width: 0;
                height: calc(2 * 1.35 * 11px * var(--ui-font-scale, 1));
                overflow: hidden;
                font-size: max(var(--ui-text-floor, 0px), calc(11px * var(--ui-font-scale, 1)));
                line-height: 1.35;
                color: var(--pmd-info);
            }

            /* Same pane, same two reserved lines, one row higher up: between
               the tabs and the shelf, so the words are beside the icons
               rather than a phone's-length away. "flex: 0 0 auto" keeps it
               out of the grid's measurement (doc 29 §6.1). */
            .info.info-top {
                flex: 0 0 auto;
                margin-bottom: var(--ui-space-2);
                padding-bottom: var(--ui-space-2);
                border-bottom: 1px solid rgba(255, 255, 255, 0.25);
            }

            .actions {
                display: flex;
                gap: var(--ui-space-2);
                flex: 0 0 auto;
            }

            .refresh {
                flex: 0 0 auto;
                padding: var(--ui-space-3) var(--ui-space-5);
                font-size: max(var(--ui-text-floor, 0px), calc(11px * var(--ui-font-scale, 1)));
            }

            .close {
                flex: 0 0 auto;
                padding: var(--ui-space-3) calc(14px * var(--ui-chrome, 1));
            }

            .notice {
                margin: var(--ui-space-4) 0 0;
                font-size: max(var(--ui-text-floor, 0px), calc(11px * var(--ui-font-scale, 1)));
                line-height: 1.2;
                color: var(--pmd-info);
            }
        `,
    ],
})
export class KecleonShopDialogComponent {
    private readonly save = inject(SaveService);
    private readonly grants = inject(ItemGrantService);
    private readonly sync = inject(SyncService);
    private readonly data = inject<KecleonShopDialogData | null>(DIALOG_DATA, { optional: true });
    private readonly progress = inject(ProgressService);
    private readonly records = inject(TownRecordsService);
    private readonly emotes = inject(EmoteService);
    private readonly wardrobe = inject(WardrobeOwnershipService);
    private readonly crafting = inject(CraftingService);
    private readonly terrains = inject(HomeTerrainService);
    private readonly dialogs = inject(DialogService);
    private readonly destroyRef = inject(DestroyRef);
    private readonly trans = inject(TranslateService);
    private readonly injector = inject(Injector);
    private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
    protected readonly shopRefresh = inject(ShopRefreshService);
    private readonly daily = inject(DailyCycleService);

    private readonly media = inject(PmdPointerMediaService);
    /**
     * Tall and narrow: the info pane moves out of the footer and sits above
     * the shelf instead. Not a second pane — the footer's goes in the same
     * breath (see the template).
     */
    protected readonly nearDetail = this.media.portraitDetail;
    /** A phone either way up: the Wares shelves scroll in one row there. */
    protected readonly phone = this.media.phone;

    protected readonly kind: ShopKind = this.data?.kind ?? 'items';
    /**
     * Who keeps this counter, by i18n key. The Wares are Sudowoodo's since the
     * owner moved the shop off the base and onto the square (2026-10-13);
     * every other counter is a Kecleon brother. Each line said across the
     * counter names its keeper through this (`say` passes it as `keeper`).
     */
    private readonly keeperKey =
        this.kind === 'wares' ? 'story.shop.keeper.sudowoodo' : 'story.shop.keeper.kecleon';
    protected readonly title =
        this.kind === 'tms'
            ? 'Kecleon TM Shop'
            : this.kind === 'megas'
              ? 'Mega Stones'
              : this.kind === 'wares'
                ? 'Sudowoodo Wares'
                : 'Kecleon Shop';

    /**
     * Which tabs this counter has. Three of them are Buy / Sell; the Wares
     * counter is the one that browses by SHELF (doc 31 §4 D1) — its "Buy" is
     * ten category tabs, and the old Swatches tab is two of them (Wallpaper
     * and Floor) because a swatch's section is a category like any other.
     *
     * A shelf with nothing on it today is still a tab, and still works: it
     * says so. Hiding it would make the strip a different shape every day,
     * and a strip whose tabs move is one nobody learns.
     */
    protected readonly tabs: readonly { key: ShopTab; label: string }[] =
        this.kind === 'wares'
            ? [...WARES_CATEGORIES, { key: 'sell' as const, label: 'Sell' }]
            : [
                  { key: 'buy' as const, label: 'Buy' },
                  { key: 'sell' as const, label: 'Sell' },
              ];

    /** Just the keys, for the loop that rebuilds the pane (see the template). */
    protected readonly tabKeys: readonly ShopTab[] = this.tabs.map(entry => entry.key);
    protected readonly tab = signal<ShopTab>(this.tabs[0].key);
    protected readonly money = signal(0);
    protected readonly stock = signal<ShopStockEntry[]>([]);
    protected readonly bag = signal<BagRow[]>([]);
    protected readonly notice = signal('');
    /**
     * Slots the whole bag fills and the rank's cap, for the header counter;
     * null until the first read. Read with the money in `refresh`, so every
     * trade and the make-room offer move it.
     */
    protected readonly bagCapacity = signal<{ used: number; max: number } | null>(null);
    protected readonly refreshCount = signal(0);
    protected readonly nextRefreshCost = signal(0);
    /**
     * The game day the shelf on screen was rolled for — `DailyCycleService`'s
     * key, so api-time's clock whenever it answers. A sale is booked against
     * THIS day and the refresh index below, not whatever the clock says by
     * the time the purchase lands.
     */
    private day = '';
    /** `day`, as a signal, for the one shelf that is rolled in a computed. */
    private readonly shelfDay = signal('');
    /**
     * False until the first roll lands. The day can take a round trip to
     * api-time, and an empty shelf meanwhile must not say "sold out".
     */
    private readonly stockLoaded = signal(false);

    /** Refreshes still available at this counter today. */
    protected readonly refreshesLeft = computed(() =>
        Math.max(0, BALANCE.shopRefresh.maxRefreshesPerDay - this.refreshCount()),
    );

    protected readonly refreshLabel = computed(() =>
        this.refreshesLeft() > 0
            ? this.t('story.shop.refresh.button', { cost: this.nextRefreshCost() })
            : this.t('story.shop.refresh.none'),
    );

    /** The whole button in words: cost AND how many are left today. */
    protected readonly refreshAria = computed(() =>
        this.refreshesLeft() > 0
            ? this.say('story.shop.refresh.aria', {
                  cost: this.nextRefreshCost(),
                  left: this.refreshesLeft(),
              })
            : this.say('story.shop.refresh.none-aria'),
    );

    /** The cell whose actions are open; null while the grid is showing. */
    protected readonly panelRow = signal<ShopRow | null>(null);
    protected readonly terrainPickerOpen = signal(false);
    private readonly hoverCard = viewChild(PmdHoverDetailDirective);
    /** Where the cursor was when the menu opened, so closing returns to it. */
    private panelIndex = 0;
    /** The cursor, mirrored out of the grid so the info line can read it. */
    private readonly cursor = signal(0);

    /** The one icon grid: what it points at is what the info line says. */
    private readonly grid = viewChild<PmdIconGridDirective<ShopRow>>('grid');

    /** The same grid's element: its box decides cells or tiles. */
    private readonly shelf = viewChild<ElementRef<HTMLElement>>('shelfGrid');
    private readonly shelfBox = signal<{ width: number; height: number } | null>(null);
    private shelfObserver: ResizeObserver | null = null;
    private observedShelf: HTMLElement | null = null;

    /**
     * Tiles when the whole shelf fits as tiles, else null and the icon grid
     * (shop-shelf-fit.ts, owner 2026-11-04). The box is the grid's own,
     * which the directive sizes from the pane (flex: 1 1 0) and not from
     * its cells, so switching to tiles cannot change the box it was chosen
     * from.
     */
    protected readonly tileFit = computed<WareTileFit | null>(() => {
        const box = this.shelfBox();
        return box ? wareTileFit(box, this.rows().length) : null;
    });

    /** Watch whichever shelf grid stands; a tab change builds a new one. */
    private readonly watchShelf = afterRenderEffect(() => {
        const element = this.shelf()?.nativeElement ?? null;
        untracked(() => {
            if (element === this.observedShelf) return;
            this.shelfObserver?.disconnect();
            this.observedShelf = element;
            if (!element) return;
            if (typeof ResizeObserver !== 'undefined') {
                this.shelfObserver ??= new ResizeObserver(() => this.readShelf());
                this.shelfObserver.observe(element);
            }
            this.readShelf();
        });
    });

    private readShelf(): void {
        const element = this.observedShelf;
        if (!element) return;
        const width = element.clientWidth;
        const height = element.clientHeight;
        const now = this.shelfBox();
        if (now && now.width === width && now.height === height) return;
        this.shelfBox.set(width > 0 && height > 0 ? { width, height } : null);
    }

    protected t(key: string, params?: Record<string, string | number>): string {
        return this.trans.instant(key, params) as string;
    }

    /** A line said across the counter: `t`, with the keeper's name as `keeper`. */
    private say(key: string, params?: Record<string, string | number>): string {
        return this.t(key, { ...params, keeper: this.keeper() });
    }

    /** The keeper's name, in the active language. */
    private keeper(): string {
        return this.t(this.keeperKey);
    }

    /**
     * The Wares counter's swatch shelf (doc 22 §5.3): never a daily roll,
     * always the whole catalogue this save has EARNED by clearing dungeons.
     */
    protected readonly swatches = computed(() =>
        this.kind === 'wares' ? swatchShelf(this.progress.clearedIds()) : [],
    );

    /**
     * The emote shelf (doc 23 §11.4): the whole catalogue minus what you
     * already own, never a daily roll. Reads the service's `owned` signal,
     * so a purchase takes its own row off the shelf without a refresh.
     */
    protected readonly emoteRows = computed(() =>
        this.kind === 'wares' ? emoteShelf(this.emotes.owned()) : [],
    );

    /**
     * The Wardrobe shelf (2026-10-04): the day's roll of accessories, less
     * what this player already owns. Off the ownership service's `owned`
     * signal, so a purchase takes its own row off with no refresh, and off
     * the refresh count, so a paid refresh re-rolls it with the furniture.
     */
    protected readonly wardrobeRows = computed(() =>
        this.kind === 'wares' && this.shelfDay()
            ? wardrobeShelf(this.shelfDay(), this.wardrobe.owned(), this.refreshCount())
            : [],
    );

    /** Haggler IQ (doc 16): 0.2 while the team leader has it unlocked. */
    private readonly hagglerDiscount = signal(0);
    /** Stock with the Haggler buy discount applied (what buy() charges). */
    protected readonly pricedStock = computed(() =>
        this.stock().map(e => ({
            ...e,
            buyPrice: Math.max(1, Math.round(e.buyPrice * (1 - this.hagglerDiscount()))),
        })),
    );
    /** Bag rows with the Haggler sell bonus applied (what sell() pays). */
    protected readonly pricedBag = computed(() =>
        this.bag().map(r => ({
            ...r,
            sellPrice: Math.round(r.sellPrice * (1 + this.hagglerDiscount())),
        })),
    );

    /**
     * The garden shelf (doc 31 §2.1, D4): the Watering Can until you own one,
     * plus the Wild variants the Garden Ledger has earned. Refreshed with the
     * bag, because owning the can is what takes it off the shelf.
     */
    protected readonly garden = signal<ShopStockEntry[]>([]);

    /** What the workshop's one-time rows ask of the save; null until first read. */
    private readonly workshopOwned = signal<{ stations: ReadonlySet<string>; tools: ReadonlySet<string> } | null>(null);

    /**
     * The workshop shelf (doc 53 §2.3): the stations and the basic tools
     * until you own them, the bulk materials, and the day's recipe
     * scrolls you do not know yet. Off the known set's signal, so a scroll
     * bought takes its own row off, and off the refresh count, so a paid
     * refresh re-rolls the scrolls with the furniture.
     */
    protected readonly workshop = computed<ShopStockEntry[]>(() => {
        const owned = this.workshopOwned();
        if (this.kind !== 'wares' || !this.shelfDay() || !owned) return [];
        return workshopShelf({
            dateUtc: this.shelfDay(),
            ownedStations: owned.stations,
            ownedTools: owned.tools,
            known: this.crafting.known(),
            refreshCount: this.refreshCount(),
        });
    });

    /**
     * The Ground shelf (doc 33 §3, W5a): one row, always in stock, no roll.
     * Wares only — the other three brothers do not sell land.
     */
    protected readonly ground = computed<ShopStockEntry[]>(() =>
        this.kind === 'wares' ? groundShelf() : [],
    );

    /**
     * Everything this counter will sell today, before the tab filter: the
     * daily roll plus — at the Wares counter — the swatch shelf, which is not
     * a roll at all. One list, so a tab is a FILTER rather than a third
     * source, and `act()` has one place to look a cell's id up.
     */
    protected readonly buyable = computed<ShopStockEntry[]>(() => [
        ...this.pricedStock(),
        ...this.swatches(),
        ...this.garden(),
        ...this.workshop(),
        ...this.wardrobeRows(),
        ...this.emoteRows(),
        ...this.ground(),
    ]);

    /** The current tab's cells, in the one shape the icon grid renders. */
    protected readonly rows = computed<ShopRow[]>(() => {
        if (this.tab() === 'sell') {
            return this.pricedBag().map(row => ({
                key: row.itemId,
                name: row.name,
                qty: row.qty,
                showQty: true,
                price: row.sellPrice,
                stickyQty: row.stickyQty,
                noArt: isPlaceholderFurniture(row.itemId),
                action: 'Sell',
                disabled: row.qty - row.stickyQty <= 0,
                actionAria: `Sell ${row.name} for ${row.sellPrice}`,
            }));
        }
        const tab = this.tab();
        const buyable = this.buyable().filter(
            entry => tab === 'buy' || waresCategory(entry.itemKey) === tab,
        );
        return buyable.map(entry => this.buyRow(entry));
    });

    private buyRow(entry: ShopStockEntry): ShopRow {
        // An emote's (or a Wardrobe piece's) cell carries its id; its NAME is
        // an i18n key, and the shelf is built by a pure config function that
        // cannot translate. This is the one place that can.
        // A bundle says how many in its NAME, where a single ware's count
        // would be stock: "Wood ×10" is what one press buys.
        const name = entry.bundle
            ? `${this.rowName(entry.itemKey)} ×${entry.bundle}`
            : this.rowName(entry.itemKey);
        return {
            key: entry.itemKey,
            name,
            qty: entry.qty,
            // A swatch is one-of-a-kind; "×1" on every cell is noise. The
            // ENTRY says so, not the tab: the Floor shelf mixes floor
            // swatches with the day's floor-decor rows (doc 31 §4 D1).
            showQty: !entry.unique,
            price: entry.buyPrice,
            stickyQty: 0,
            noArt: isPlaceholderFurniture(entry.itemKey),
            disabled: entry.qty === 0,
            // The Friend Areas row is a list of camps, each priced on its
            // own: its button opens the list rather than buying anything.
            ...(entry.itemKey === CAMP_WARE_ID
                ? { action: this.t('story.camp.ware.browse'), actionAria: this.t('story.camp.ware.browse_aria', { price: entry.buyPrice }) }
                : { action: 'Buy', actionAria: `Buy ${name} for ${entry.buyPrice}` }),
        };
    }

    /** The tab's own label, for the two places that name the list out loud. */
    private readonly tabLabel = computed(
        () => this.tabs.find(t => t.key === this.tab())?.label ?? 'Stock',
    );

    protected readonly listLabel = computed(() =>
        this.tab() === 'sell'
            ? 'Items you can sell'
            : this.kind === 'wares'
              ? `${this.tabLabel()} shelf`
              : `${this.title} stock`,
    );

    protected readonly emptyMessage = computed(() => {
        const tab = this.tab();
        if (tab === 'sell') return this.emptyBagMessage;
        if (!this.stockLoaded()) return this.say('story.shop.loading');
        // The swatch shelves say WHY they are empty — it is never the roll
        // (doc 22 §5.3), so neither line may say "today" or "tomorrow": a
        // refresh cannot put a swatch here. Either nothing is cleared yet,
        // or nothing cleared makes one; the second tells the player their
        // clears DID count, which is the question an empty shelf raises.
        if (tab === 'wallpaper' || tab === 'floor') {
            const cleared = this.progress.clearedIds().size > 0;
            if (tab === 'wallpaper') {
                return this.t(
                    cleared
                        ? 'story.shop.swatches.wallpaper.none-here'
                        : 'story.shop.swatches.wallpaper.none-cleared',
                );
            }
            return this.t(
                cleared
                    ? 'story.shop.swatches.floor.none-here'
                    : 'story.shop.swatches.floor.none-cleared',
            );
        }
        // The emote shelf is never a daily roll, so "come back tomorrow" would
        // be a lie: empty means you own every one of them.
        if (tab === 'emotes') {
            return `${this.keeper()}: “You’ve bought every emote I stock! Try the dojo, the pond or your garden for the rest.”`;
        }
        // A roll, but a roll you can own your way through: empty means every
        // piece on today's shelf is already yours.
        if (tab === 'wardrobe') return this.t('story.shop.wardrobe.empty');
        if (this.kind === 'wares') {
            return `${this.keeper()}: “No ${this.tabLabel().toLowerCase()} on that shelf today — come back tomorrow!”`;
        }
        return 'Sold out for today — come back tomorrow!';
    });

    /**
     * The cursor cell in words: name, what the icon's badge could not say,
     * and what the ware actually does. Driven by the grid's CURSOR rather
     * than by a `hovered` signal a mouse was the only thing that could move —
     * the pane a keyboard player never saw change was the defect doc 29 §7
     * filed, and an icon grid makes it worse, since an icon alone says less
     * than a row ever did.
     */
    protected readonly infoText = computed(() => {
        const rows = this.rows();
        if (rows.length === 0) return this.t('story.shop.grid.hint');
        const row = rows[Math.min(this.cursor(), rows.length - 1)];
        if (!row) return this.t('story.shop.grid.hint');
        return `${row.name} — ${this.cellDetail(row)} — ${this.describe(row.key)}`;
    });

    /**
     * The same ware, for the hover popout — off the SAME cursor as
     * `infoText` and the action menu, which is what makes "the popout says
     * what the pane says" true by construction rather than by review
     * (`PmdHoverDetailDirective`; the card's words are `aria-hidden`, so nothing here
     * is announced a second time).
     */
    protected readonly hoverDetail = computed<PmdHoverDetail | null>(() => {
        const rows = this.rows();
        const row = rows[Math.min(this.cursor(), rows.length - 1)];
        if (!row) return null;
        // The menu's one button, as a second door (owner, 2026-09-29): Buy on
        // the Buy side, Sell on the Sell side — `act`, the same call.
        const action: PmdHoverDetailAction = {
            label: row.action,
            ariaLabel: row.actionAria,
            disabled: row.disabled,
            primary: true,
            run: () => this.act(row),
        };
        return {
            title: row.name,
            subtitle: this.cellDetail(row),
            body: this.describe(row.key),
            iconItemId: this.hasIcon(row.key) ? row.key : undefined,
            actions: [action],
        };
    });

    constructor() {
        this.destroyRef.onDestroy(() => this.shelfObserver?.disconnect());
        // Stock quality/size scales with team rank tier (doc 08 §3)
        void this.save.getProfile().then(profile => {
            const tier = rankForRp(profile.rankPoints).tier;
            void this.reloadStock(tier);
        });
        // Haggler IQ (doc 16): the team leader's skill sets the counter's mood
        void this.save.getLeader().then(leader => {
            if (!leader) return;
            const eggGroups = getPMDSpecies(leader.species)?.eggGroups ?? [];
            if (hagglerActiveFor(leader.iq, leader.dexNo, eggGroups)) {
                this.hagglerDiscount.set(HAGGLER_DISCOUNT);
                this.notice.set(`${this.keeper()}: “A sharp-eyed haggler! Special prices, friend!”`);
            }
        });
        void this.refresh();
    }

    /**
     * The day's roll, less what this counter has already sold today.
     *
     * The roll alone is a pure function of the day, so re-rolling it on every
     * open handed back the full quantities: close the dialog, reopen it, and
     * the counter had restocked (owner playtest, 2026-09-27). The sales
     * ledger in the town records (`shop-sales.ts`) is what makes a purchase
     * stick, across a reopen, a refresh and a cloud restore alike.
     */
    private async reloadStock(rankTier: number): Promise<void> {
        const { dayKey } = await this.daily.resolve();
        let refreshRec = undefined;
        let salesRec = undefined;
        try {
            const townRec = await this.save.getTownRecords();
            refreshRec = townRec?.shopRefreshes;
            salesRec = shopSalesRecordOf(townRec?.shopSales);
        } catch {
            // getTownRecords might not be available in test context; use defaults
        }
        const count = this.shopRefresh.getRefreshCountToday(refreshRec, this.kind, dayKey);
        this.day = dayKey;
        this.shelfDay.set(dayKey);
        this.refreshCount.set(count);
        this.nextRefreshCost.set(this.shopRefresh.getCostForNextRefresh(count));
        this.stock.set(
            withSalesApplied(
                dailyShopStock(dayKey, rankTier, this.kind, count),
                soldThrough(salesRec, dayKey, this.kind, count),
            ),
        );
        this.stockLoaded.set(true);
    }

    // ─── the grid ───

    /**
     * Item ids with no art, so the cell draws a glyph instead of the
     * browser's broken-image mark. Two ways in, because there are two ways to
     * have no art: an id the item registry does not know (an emote, the
     * Ground row) has no icon to ask for at all, and an icon whose every
     * link the CDN 404s fails later, in `ItemIconComponent`. A grid is where this shows: a row
     * said the NAME and an icon says nothing.
     */
    private readonly brokenIcons = signal(new Set<string>());

    protected hasIcon(key: string): boolean {
        return hasItemIcon(key) && !this.brokenIcons().has(key);
    }

    protected iconFailed(key: string): void {
        this.brokenIcons.update(ids => new Set(ids).add(key));
    }

    /**
     * The stand-in for a shelf row that is not a bag item. An emote already
     * carries a glyph for exactly this reason (its own registry: "an emote is
     * never mute"), and the Ground row sells a camp, so it gets the one that
     * means "land". Everything else falls through to "?" — and says what it
     * is in the label, the info line and the menu.
     */
    /** A Wardrobe row draws its piece's own pixels; nothing else has a preview. */
    protected previewFor(key: string): AccessoryPreview | null {
        const def = wardrobeWareAccessory(key);
        return def ? accessoryPreview(def) : null;
    }

    protected glyphFor(key: string): string {
        if (key === TERRAIN_WARE_ID) return '⛰';
        if (key === CAMP_WARE_ID) return '🏕';
        if (scrollWareRecipe(key)) return '📜';
        return getEmoteDef(key)?.glyph ?? '?';
    }

    /**
     * The corner marker, at most one — a 44px cell has room for one and the
     * WORDS are all in the label and the info line, so which one wins is a
     * question of what a player most needs to see from across the grid.
     * Blocked first (there is no point pricing a sold-out row), then the
     * shortfall, then the two ledger marks.
     */
    protected markFor(row: ShopRow): string {
        if (row.disabled) return '✕';
        if (this.short(row)) return '⚠';
        if (row.stickyQty > 0) return '🔒';
        if (row.noArt) return '✎';
        return '';
    }

    /** Buy side only: the price is more Poké than the profile is carrying. */
    private short(row: ShopRow): boolean {
        return this.tab() !== 'sell' && row.price > this.money();
    }

    /**
     * Why the action is refused, or why it is about to be — in words, which
     * is the whole point: a disabled control with no stated reason is the
     * defect doc 29 §6c's info line exists to prevent, and "you can't afford
     * it" is a reason that must NOT disable anything (Kecleon says it
     * himself when you press Buy).
     */
    protected reasonFor(row: ShopRow): string {
        if (this.tab() === 'sell') {
            return row.disabled ? this.t('story.shop.grid.allStuck') : '';
        }
        if (row.disabled) return this.t('story.shop.grid.soldOut');
        return this.short(row) ? this.t('story.shop.grid.cantAfford') : '';
    }

    /** Everything the icon cannot show, for the label, the info line, the menu. */
    protected cellDetail(row: ShopRow): string {
        const parts = [this.t('story.shop.grid.price', { price: row.price })];
        if (row.showQty) {
            parts.push(
                this.t(this.tab() === 'sell' ? 'story.shop.grid.owned' : 'story.shop.grid.stock', {
                    count: row.qty,
                }),
            );
        }
        // Marker + word, never colour alone (WCAG 1.4.1).
        if (row.stickyQty > 0) parts.push(`${this.stickyMark()} ×${row.stickyQty}`);
        if (row.noArt) parts.push(this.noArtMark());
        const reason = this.reasonFor(row);
        if (reason) parts.push(reason);
        return parts.join(' · ');
    }

    /** The whole cell in words — what a screen reader hears on focus. */
    protected cellLabel(row: ShopRow): string {
        return `${row.name}, ${this.cellDetail(row)}`;
    }

    protected panelLabel(row: ShopRow): string {
        return this.t('story.shop.grid.actions-label', { item: row.name });
    }

    /**
     * What the ware does. An emote is not in ITEM_REGISTRY, so `describeItem`
     * has nothing to say about it — the pane says what KIND it is instead,
     * which is the thing a buyer is actually choosing between. Nor is the
     * Ground row: what it sells is the camp you are standing on, and the pane
     * names the one you are standing on now.
     */
    protected describe(key: string): string {
        const emote = getEmoteDef(key);
        if (emote) return this.t(`story.emote.kind.${emote.kind}`);
        const piece = wardrobeWareAccessory(key);
        if (piece) {
            return this.t('story.shop.wardrobe.info', { slot: this.t(wardrobeKey(piece.slot)) });
        }
        if (key === CAMP_WARE_ID) {
            return this.t('story.camp.ware.info', { price: BALANCE.camps.price.meadow });
        }
        if (key === TERRAIN_WARE_ID) {
            return this.t('story.home.terrain.ware.info', {
                ground: this.t(this.terrains.def().nameKey),
            });
        }
        if (scrollWareRecipe(key)) return this.t('story.shop.workshop.scroll.info');
        return describeItem(key);
    }

    /** Every way of reaching a cell ends here, so one cursor serves all three. */
    protected point(index: number): void {
        this.cursor.set(index);
        this.grid()?.pointTo(index);
    }

    /**
     * Mouse hover points the cursor (and with it the info line); a TAP does
     * neither (doc 29 §3.4). `pointerenter` fires for touch too, and a
     * phantom preview before the tap's own activation is exactly the
     * double-fire that gate exists to stop.
     */
    protected hoverCell(
        event: PointerEvent,
        grid: { hover(event: PointerEvent, index: number): void },
        index: number,
    ): void {
        if (event.pointerType !== 'mouse') return;
        grid.hover(event, index);
        this.cursor.set(index);
    }

    /**
     * Tabs share one grid, so the cursor has to come home with them: left
     * where it was it points into a shorter shelf, and the window is derived
     * from the cursor, so it would open on a page that is not there (§3.1
     * arrived at from the other end).
     */
    protected switchTab(tab: ShopTab): void {
        if (this.tab() === tab) return;
        this.tab.set(tab);
        this.panelRow.set(null);
        // The grid itself is rebuilt by the tab panel, so this only has to
        // bring the MIRROR home; the new grid starts at cell one and its
        // roving tabindex with it.
        this.cursor.set(0);
    }

    // ─── the action menu ───

    protected openPanel(row: ShopRow, index: number): void {
        this.panelIndex = index;
        this.cursor.set(index);
        this.panelRow.set(row);
        this.focusPanel();
    }

    /**
     * The menu takes focus on its first LIVE action — a card that opens with
     * nothing focused leaves the next Tab restarting at the top of the
     * dialog. Its × is the fallback, because a sold-out ware's only action is
     * disabled and a disabled control cannot hold focus: without it, opening
     * the menu on a sold-out cell would drop focus to `<body>`.
     */
    private focusPanel(): void {
        afterNextRender(
            () => {
                const root = this.host.nativeElement;
                (
                    root.querySelector<HTMLElement>('.panel-actions button:not([disabled])') ??
                    root.querySelector<HTMLElement>('.panel-close')
                )?.focus();
            },
            { injector: this.injector },
        );
    }

    /**
     * Back to the grid, with focus on the cell the menu was opened from —
     * not the first cell of the page (doc 29 §6b).
     */
    protected closePanel(): void {
        const index = this.panelIndex;
        this.panelRow.set(null);
        afterNextRender(() => {
            if (!this.terrainPickerOpen()) this.grid()?.restoreCursor(index);
        }, { injector: this.injector });
    }

    /**
     * Escape closes the MENU, not the dialog. Stopped rather than only
     * prevented: the CDK overlay listens for Escape on the document, and a
     * player closing a menu does not expect the counter to close too.
     */
    protected onPanelKeydown(event: KeyboardEvent): void {
        if (event.key !== 'Escape') return;
        event.preventDefault();
        event.stopPropagation();
        this.closePanel();
    }

    // ─── trading ───

    /**
     * One cell's action: which counter it is decides what the press means.
     * The menu closes FIRST — every branch below either refreshes the shelf
     * under it (so its numbers would be stale) or opens another dialog (so
     * it would sit behind one), and the outcome is announced in the footer's
     * notice either way.
     */
    protected async act(row: ShopRow): Promise<void> {
        // Only a menu that is open closes: from the hover card there is none,
        // and closing one would put focus back on the cell it LAST opened.
        if (this.panelRow()) this.closePanel();
        if (this.tab() === 'sell') {
            const bagRow = this.pricedBag().find(r => r.itemId === row.key);
            if (bagRow) await this.sell(bagRow);
            return;
        }
        const entry = this.buyable().find(e => e.itemKey === row.key);
        if (entry) await this.buy(entry);
    }

    protected async buy(entry: ShopStockEntry): Promise<void> {
        if (entry.qty <= 0) return;
        // An emote is NOT a bag item (doc 23 §11.4): it takes no slot, so
        // none of the bag-cap dance below applies to it, and what it grants
        // is a row in profile.settings rather than an inventory stack.
        if (getEmoteDef(entry.itemKey)) {
            await this.buyEmote(entry);
            return;
        }
        // Nor is a Wardrobe piece: it is worn, not carried, so it is owned
        // on the town records (`WardrobeOwnershipService`), never bagged.
        if (wardrobeWareAccessory(entry.itemKey)) {
            await this.buyAccessory(entry);
            return;
        }
        // Neither is the ground under your house (doc 33 §3, W5a). Handled
        // before the bag-cap dance below for the same reason: there is no
        // slot to make room in, and `canAddToBag` would refuse a row that
        // never touches the bag.
        if (entry.itemKey === TERRAIN_WARE_ID) {
            await this.buyGround();
            return;
        }
        // Nor are the Friend Areas (doc 65): the row opens the camp list,
        // where each camp is priced and bought on its own.
        if (entry.itemKey === CAMP_WARE_ID) {
            await this.openFriendAreas();
            return;
        }
        // Nor is a recipe scroll (doc 53 §3.3): what it grants is a recipe
        // in the known set, read straight off the counter.
        if (scrollWareRecipe(entry.itemKey)) {
            await this.buyScroll(entry);
            return;
        }
        // Throwable ammo sells by the handful (3–5), matching floor drops —
        // one rock per purchase made ammo pointless to buy. A workshop bundle
        // is a fixed count, so it is the one the bag has to fit.
        const bundle =
            entry.bundle ??
            (getItemDef(entry.itemKey)?.category === 'throwable' ? 3 + Math.floor(Math.random() * 3) : 1);
        const fits = entry.bundle ?? 1;
        // Rank bag cap applies to hub buys too (doc 04 DoD) — but a full
        // bag OFFERS the make-room panel rather than just saying no (owner,
        // 2026-09-12). Checked before any money moves, and re-checked after,
        // so a player who made no room is never charged.
        if (!(await this.save.canAddToBag(entry.itemKey, fits))) {
            const madeRoom = await this.grants.offerRoomFor(entry.itemKey, fits, 'shop');
            // The panel may have moved stacks out even when what is left
            // still does not fit, so the counter is re-read either way.
            await this.refresh();
            if (!madeRoom || !(await this.save.canAddToBag(entry.itemKey, fits))) {
                this.notice.set(this.say('story.shop.bagFull'));
                return;
            }
        }
        const paid = await this.save.spendMoney(entry.buyPrice);
        if (!paid) {
            this.notice.set(`${this.keeper()}: “You're a little short on Poké, friend!”`);
            return;
        }
        await this.save.addToBag(entry.itemKey, bundle);
        // Only the daily ROLL is ledgered. The garden, workshop, swatch,
        // emote and ground shelves are not rolls — each takes itself off the
        // shelf by what the player owns — so a sale there has nothing to book.
        if (this.stock().some(r => r.itemKey === entry.itemKey)) {
            await this.bookSale(entry.itemKey);
        }
        this.stock.update(rows =>
            rows.map(r => (r.itemKey === entry.itemKey ? { ...r, qty: r.qty - 1 } : r)),
        );
        this.notice.set(bundle > 1 ? `Bought ${entry.name} ×${bundle}!` : `Bought ${entry.name}!`);
        await this.refresh();
    }

    /**
     * One copy off the shelf, in the persisted ledger: the day and refresh
     * index are the ones the shelf on screen was rolled for.
     */
    private async bookSale(itemKey: string): Promise<void> {
        const day = this.day;
        const refreshIndex = this.refreshCount();
        await this.save.mutateTownRecords(current => ({
            patch: {
                shopSales: recordShopSale(
                    shopSalesRecordOf(current.shopSales),
                    day,
                    this.kind,
                    refreshIndex,
                    itemKey,
                ),
            },
            result: undefined,
        }));
    }

    /**
     * Buy an emote. Same wallet, different grant: `spendMoney` first (so a
     * player who is short is never granted), then `EmoteService` records it
     * and drops it on the first free wheel slot — a purchase that then needs
     * a second trip to an arranging panel before it does anything reads as
     * broken.
     */
    private async buyEmote(entry: ShopStockEntry): Promise<void> {
        if (this.emotes.isOwned(entry.itemKey)) return;
        const paid = await this.save.spendMoney(entry.buyPrice);
        if (!paid) {
            this.notice.set(`${this.keeper()}: “You're a little short on Poké, friend!”`);
            return;
        }
        await this.emotes.grantPurchase(entry.itemKey);
        this.notice.set(`Bought ${this.rowName(entry.itemKey)}!`);
        await this.refresh();
    }

    /**
     * Buy a Wardrobe piece: money first, then the grant, as `buyEmote` does —
     * a player who is short is never granted. The grant takes the row off
     * the shelf through `owned`; the notice says where to wear it.
     */
    private async buyAccessory(entry: ShopStockEntry): Promise<void> {
        const def = wardrobeWareAccessory(entry.itemKey);
        if (!def || this.wardrobe.owned().has(def.id)) return;
        const paid = await this.save.spendMoney(entry.buyPrice);
        if (!paid) {
            this.notice.set(`${this.keeper()}: “You're a little short on Poké, friend!”`);
            return;
        }
        await this.wardrobe.grant([def.id]);
        this.notice.set(this.t('story.shop.wardrobe.bought', { name: this.rowName(entry.itemKey) }));
        await this.refresh();
    }

    /**
     * Buy a recipe scroll (doc 53 §3.3): money first, then the recipe, as
     * `buyEmote` does — a player who is short is never taught. Learning it
     * is what takes the row off the shelf.
     */
    private async buyScroll(entry: ShopStockEntry): Promise<void> {
        const recipe = scrollWareRecipe(entry.itemKey);
        if (!recipe || this.crafting.known().has(recipe.id)) return;
        const paid = await this.save.spendMoney(entry.buyPrice);
        if (!paid) {
            this.notice.set(`${this.keeper()}: “You're a little short on Poké, friend!”`);
            return;
        }
        await this.crafting.learn([recipe.id]);
        this.notice.set(this.t('story.shop.workshop.scroll.bought', { name: this.rowName(entry.itemKey) }));
        await this.refresh();
    }

    /**
     * Move the base onto another camp (doc 33 §3, W5a).
     *
     * The PICKER charges, not this: the price has to be paid for the terrain
     * the player actually settles on, and a counter that took the money
     * before the dialog opened would charge for a browse. So the row hands
     * the price over and the dialog does money-then-ground in that order,
     * the same rule `HomeDeedsService.buy` states.
     */
    private async buyGround(): Promise<void> {
        if (this.terrainPickerOpen()) return;
        // The hover action awaits this picker: its top-layer card must leave
        // immediately and stay disabled while the nested dialog owns input.
        const returnIndex = this.cursor();
        this.terrainPickerOpen.set(true);
        this.hoverCard()?.dismiss();
        try {
            const before = this.terrains.terrain();
            const data: TerrainPickerData = { price: BALANCE.terrainRepickPrice };
            const ref = this.dialogs.open<TerrainPickerDialogComponent, unknown>(
                TerrainPickerDialogComponent,
                { data, backdropClass: 'cdk-overlay-transparent-backdrop' },
            );
            const removeCleanup = this.destroyRef.onDestroy(() => ref.close());
            try {
                await firstValueFrom(ref.closed);
            } finally {
                removeCleanup();
            }
            if (this.destroyRef.destroyed) return;
            const after = this.terrains.terrain();
            this.notice.set(
                after === before
                    ? this.t('story.home.terrain.ware.kept')
                    : this.t('story.home.terrain.ware.moved', {
                          ground: this.t(this.terrains.def().nameKey),
                      }),
            );
            await this.refresh();
        } finally {
            if (!this.destroyRef.destroyed) {
                this.terrainPickerOpen.set(false);
                afterNextRender(() => this.grid()?.restoreCursor(returnIndex), { injector: this.injector });
            }
        }
    }

    /**
     * The Friend Areas list (doc 65), nested over the counter the way the
     * ground picker is, and holding the same flag while it is open so the
     * hover card stays down and the cursor comes home after.
     */
    private async openFriendAreas(): Promise<void> {
        if (this.terrainPickerOpen()) return;
        const returnIndex = this.cursor();
        this.terrainPickerOpen.set(true);
        this.hoverCard()?.dismiss();
        try {
            const data: FriendAreasData = { mode: 'shop' };
            const ref = this.dialogs.open<FriendAreasDialogComponent, FriendAreasData>(FriendAreasDialogComponent, {
                data,
                backdropClass: 'cdk-overlay-transparent-backdrop',
            });
            const removeCleanup = this.destroyRef.onDestroy(() => ref.close());
            try {
                await firstValueFrom(ref.closed);
            } finally {
                removeCleanup();
            }
            if (this.destroyRef.destroyed) return;
            await this.refresh();
        } finally {
            if (!this.destroyRef.destroyed) {
                this.terrainPickerOpen.set(false);
                afterNextRender(() => this.grid()?.restoreCursor(returnIndex), { injector: this.injector });
            }
        }
    }

    /**
     * Refresh the shop's daily rotation, getting a new random roll for today.
     * Costs Poké and is limited to a daily cap
     * (`BALANCE.shopRefresh.maxRefreshesPerDay`). Cost escalates exponentially.
     *
     * The new roll is NOT a restock: `reloadStock` takes off everything this
     * counter sold today in any earlier roll too, so a ware bought out this
     * morning stays bought out if the refresh rolls it again.
     */
    protected async performRefresh(): Promise<void> {
        const count = this.refreshCount();
        const cost = this.nextRefreshCost();

        // Check if refresh is allowed
        if (!this.shopRefresh.canRefresh(count)) {
            this.notice.set(this.say('story.shop.refresh.spent'));
            return;
        }

        // Check if player has enough money
        const hasMoney = this.money() >= cost;
        if (!hasMoney) {
            this.notice.set(this.say('story.shop.refresh.short'));
            return;
        }

        // Spend the money
        const paid = await this.save.spendMoney(cost);
        if (!paid) {
            this.notice.set(this.say('story.shop.refresh.failed'));
            return;
        }

        // Record the refresh in town records, against the day on screen
        const day = this.day;
        await this.save.mutateTownRecords(current => {
            const refreshRec = this.shopRefresh.recordRefresh(
                current.shopRefreshes,
                this.kind,
                day,
            );
            return { patch: { shopRefreshes: refreshRec }, result: undefined };
        });

        // Reload the stock and refresh UI (`refresh` marks the save dirty)
        const tier = rankForRp((await this.save.getProfile()).rankPoints).tier;
        await this.reloadStock(tier);
        await this.refresh();
        this.notice.set(this.say('story.shop.refresh.done'));
    }

    /** Emote and Wardrobe cells carry an id; everything else already carries a name. */
    private rowName(itemKey: string): string {
        if (itemKey === TERRAIN_WARE_ID) {
            return this.t('story.home.terrain.ware.name');
        }
        if (itemKey === CAMP_WARE_ID) return this.t('story.camp.ware.name');
        const piece = wardrobeWareAccessory(itemKey);
        if (piece) return this.t(wardrobeKey(piece.id));
        const recipe = scrollWareRecipe(itemKey);
        if (recipe) {
            const output = recipe.output.kind === 'accessory'
                ? this.t(wardrobeKey(recipe.output.id))
                : (ITEM_CONFIGS[recipe.output.id]?.name ?? recipe.output.id);
            return this.t('story.shop.workshop.scroll.name', { item: output });
        }
        const emote = getEmoteDef(itemKey);
        return emote ? this.t(emote.nameKey) : (ITEM_CONFIGS[itemKey]?.name ?? itemKey);
    }

    protected readonly emptyBagMessage =
        this.kind === 'tms'
            ? 'You have no TMs to sell.'
            : this.kind === 'megas'
              ? 'You have no Mega Stones to sell.'
              : this.kind === 'wares'
                ? 'You have no furniture to sell.'
                : 'Your bag is empty.';

    /** Which counter buys a given item back. */
    private sellableHere(itemId: string): boolean {
        const item = ITEM_REGISTRY[itemId];
        if (this.kind === 'megas') return item?.megaStone === true;
        if (this.kind === 'tms') return item?.category === 'tm';
        if (this.kind === 'wares') return item?.category === 'furniture';
        // The green counter never buys back furniture — that is the cousin's
        // trade, and the split is what keeps each counter's list readable.
        // Crafting stock and tools sell here (doc 53 §1.3), except a row
        // worth nothing: the Watering Can is a one-time buy with
        // `sellPrice: 0`, and listing it only offered to take it for free.
        return (
            item?.category !== 'tm' &&
            item?.category !== 'furniture' &&
            !item?.megaStone &&
            item?.sellPrice !== 0
        );
    }

    /** One word for the sticky state, beside the 🔒 marker. */
    protected stickyMark(): string {
        return this.t('story.bag.sticky.marker');
    }

    /** One phrase for the placeholder state, beside the ✎ marker. */
    protected noArtMark(): string {
        return this.t('story.shop.noArt.marker');
    }

    protected async sell(row: BagRow): Promise<void> {
        // A stuck pile can't be sold either (doc 30 §1.4). `removeFromBag`
        // already refuses it — this is so the refusal is SAID, instead of
        // the Sell button appearing broken.
        if (row.qty - row.stickyQty <= 0) {
            this.notice.set(this.t('story.bag.sticky.cantDeposit'));
            return;
        }
        const removed = await this.save.removeFromBag(row.itemId, 1);
        if (!removed) return;
        await this.save.earnMoney(row.sellPrice);
        this.notice.set(`Sold ${row.name} for ${row.sellPrice} Poké.`);
        await this.refresh();
    }

    private async refresh(): Promise<void> {
        this.sync.markDirty(); // hub checkpoint (doc 09 §2)
        const profile = await this.save.getProfile();
        this.money.set(profile.money);
        const bag = await this.save.getBag();
        this.bagCapacity.set({
            used: rowSlotsUsed(bag),
            max: rankForRp(profile.rankPoints).bagSlots,
        });
        this.bag.set(
            bag
                // Each counter buys back only its own wares (TMs / mega
                // stones / everything else)
                .filter(entry => this.sellableHere(entry.itemId))
                .map(entry => ({
                    itemId: entry.itemId,
                    name: ITEM_CONFIGS[entry.itemId]?.name ?? entry.itemId,
                    qty: entry.qty,
                    sellPrice: SHOP_PRICING[entry.itemId]?.sellPrice ?? 10,
                    stickyQty: entry.stickyQty,
                })),
        );
        if (this.kind !== 'wares') return;
        // What the Wardrobe shelf leaves off. Read here rather than once at
        // open, so a piece granted elsewhere (a café milestone in another
        // tab, a cloud restore) is current after any trade.
        await this.wardrobe.load();
        // Owning the can is what takes it off the shelf, so this is read from
        // the bag AND the storeroom — a can put away in Kangaskhan's box is
        // still a can you own (doc 31 §2.1's "one-time buy").
        const stored = await this.save.getStorage();
        const ownsWateringCan =
            bag.some(entry => entry.itemId === WATERING_CAN_ID && entry.qty > 0) ||
            stored.some(entry => entry.itemId === WATERING_CAN_ID && entry.qty > 0);
        const record = await this.records.garden();
        this.garden.set(
            gardenShelf({ ownsWateringCan, wildRows: unlockedWildRows(record) }),
        );
        // The workshop's one-time rows read the same two places, and a
        // station a third: a placed station left the bag for the room, and
        // is still the player's (doc 53 §2.3).
        const [home] = await Promise.all([this.save.getHome(), this.crafting.load()]);
        const owned = (itemId: string) => ownedCopies(itemId, [...bag, ...stored]) > 0;
        this.workshopOwned.set({
            stations: new Set(WORKSHOP_STATIONS.filter(id => owned(id) || isFurniturePlaced(home.rooms, id))),
            tools: new Set(WORKSHOP_TOOLS.filter(owned)),
        });
    }
}
