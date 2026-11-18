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
import { SaveService } from '../../../../../core/services/save/save.service';
import { SyncService } from '../../../../../core/services/sync/sync.service';
import { ItemGrantService } from '../../../../../core/services/grant/item-grant.service';
import { PmdDialogFrameComponent } from '../../../../../shared/components/dialog/pmd-dialog-frame/pmd-dialog-frame.component';
import { PmdTabStripComponent } from '../../../../../shared/components/dialog/pmd-tab-strip/pmd-tab-strip.component';
import { PmdCursorRailComponent } from '../../../../../shared/components/cursor-list/pmd-cursor-rail.component';
import { PmdIconGridDirective } from '../../../../../shared/components/cursor-list/pmd-icon-grid.directive';
import { PmdHoverDetailDirective } from '../../../../../shared/components/hover-detail/pmd-hover-detail.directive';
import { PmdScrollShellComponent } from '../../../../../shared/components/scrollbar/pmd-scroll-shell.component';
import { PmdDialogScrollDirective } from '../../../../../shared/components/dialog/pmd-dialog-frame/pmd-dialog-scroll.directive';
import { AutoScrollOverflowDirective } from '../../../../../shared/directives/auto-scroll-overflow.directive';
import type {
    PmdHoverDetail,
    PmdHoverDetailAction,
} from '../../../../../shared/components/hover-detail/pmd-hover-detail.directive';
import { PmdPointerMediaService } from '../../../../../shared/components/hover-detail/pmd-pointer-media.service';
import { InputDeviceService } from '../../../../../core/services/input/input-device.service';
import { INPUT_ACTIONS } from '../../../../../shared/config/input-bindings.config';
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
} from '../../../../../shared/config/shops/shop.config';
import { WardrobeOwnershipService } from '../../../../../core/services/wardrobe/wardrobe-ownership.service';
import { wardrobeKey } from '../../../../../shared/config/accessories.config';
import { accessoryPreview } from '../../../../../shared/lib/wardrobe/accessory-preview';
import type { AccessoryPreview } from '../../../../../shared/lib/wardrobe/accessory-preview';
import { BALANCE } from '../../../../../shared/config/balance.config';
import { FriendAreasDialogComponent } from '../friend-areas-dialog/friend-areas-dialog.component';
import type { FriendAreasData } from '../../../../../core/dialogs/friend-areas.dialog';
import { TerrainPickerDialogComponent } from '../../../../home/ui/dialog/terrain-picker-dialog/terrain-picker-dialog.component';
import type { TerrainPickerData } from '../../../../home/ui/dialog/terrain-picker-dialog/terrain-picker-dialog.component';
import { DialogService } from '../../../../../core/services/dialog/dialog.service';
import { HomeTerrainService } from '../../../../home/services/home-terrain.service';
import { getEmoteDef } from '../../../../../shared/config/emotes/emote-registry';
import { EmoteService } from '../../../../multiplayer/services/emote.service';
import type { ShopStockEntry, WaresCategory } from '../../../../../shared/config/shops/shop.config';
import type { ShopKind } from '../../../../../shared/types/records/shop-sales';
import { isPlaceholderFurniture } from '../../../../../shared/config/furniture-registry';
import { CraftingService } from '../../../../../core/services/craft-bench/crafting.service';
import { isFurniturePlaced, ownedCopies } from '../../../../../shared/lib/save-repair/transfer-recovery';
import { rankForRp } from '../../../../dungeon/lib/progression';
import { ITEM_CONFIGS } from '../../../../../shared/types/dungeon-item-types';
import { hasItemIcon } from '../../../../../shared/lib/items/item-icon';
import { rowSlotsUsed } from '../../../../../shared/lib/items/item-stacking';
import { ItemIconComponent } from '../../../../../shared/components/item-icon/item-icon.component';
import {
    ITEM_REGISTRY,
    WATERING_CAN_ID,
    describeItem,
    getItemDef,
} from '../../../../../shared/config/item-registry';
import { unlockedWildRows } from '../../../../../shared/lib/garden/garden';
import { TownRecordsService } from '../../../../../core/services/town-ledger/town-records.service';
import { ShopRefreshService } from '../../../services/shop-refresh.service';
import {
    recordShopSale,
    shopSalesRecordOf,
    soldThrough,
    withSalesApplied,
} from '../../../services/shop-sales';
import { DailyCycleService } from '../../../../../core/services/daily-cycle/daily-cycle.service';
import { HAGGLER_DISCOUNT, hagglerActiveFor } from '../../../../dungeon/lib/turn-system/iq-skills';
import { getPMDSpecies } from '../../../../../shared/lib/pokemon-data';
import { ProgressService } from '../../../../../core/services/progress/progress.service';
import { LibGameButtonDirective } from '@singularity/ngx-ui';
import { mintId } from '../../../../../shared/lib/util/mint-id';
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
 * with the list owning the cursor, those six handlers became one `(focus)`.
 * That consolidation is unchanged by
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
 * across three tabs are gone, and the Buy panel reads the LIST's cursor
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
 * quantity (a tile, when the whole shelf fits as tiles, adds the name and
 * the price in words: `shop-shelf-fit.ts`).
 *
 * ## One place for a ware's details: the Buy panel (owner, 2026-11-13)
 *
 * > "we shouldn't repeat the item details twice. we should keep the details
 * > in the Buy panel."
 *
 * A hovered ware used to be described four times at once: its tile's
 * description, a hover card, the footer's info line, and the action menu a
 * click opened over the grid. Now the panel beside the shelf (under it on a
 * tall, narrow screen) is the only one, and it shows the CURSOR's ware:
 *
 * - the arrows, the d-pad and Tab move the cursor through `(focus)`;
 * - a click, a tap, Enter or A selects the cell and moves focus onto the
 *   panel's button, so the next press buys; Escape or B comes back;
 * - F / Y on a focused cell buys without leaving it (the hover-detail
 *   directive's shortcut, with its card turned off);
 * - a mouse passing over a cell moves nothing, so the pointer can travel to
 *   the panel's button without the panel changing under it.
 *
 * Each cell's `aria-label` still says its name, price, stock and any reason,
 * because that is what a focused control announces; the description is the
 * panel's alone.
 *
 * **"You can't afford this" is a reason, never a silently dead button.**
 * Sold out and "every copy is stuck" disable the action — and the panel says
 * which, on the line above it. Being short of Poké does NOT: the Buy button
 * stays live, the shortfall is on the cell's label and in the panel, and
 * pressing it gets Kecleon's own refusal in the notice. A control that is
 * dead for a reason nobody stated is the defect doc 29 §6c set out to
 * prevent.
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
 * the cell plus the words in its label and in the Buy panel, marker + word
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
        PmdScrollShellComponent,
        PmdDialogScrollDirective,
        AutoScrollOverflowDirective,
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
            <!-- The shelf and its Buy panel side by side; on a tall, narrow
                 screen the panel goes under the shelf instead (stacked). -->
            <div
                class="pane"
                role="tabpanel"
                [class.stacked]="nearDetail()"
                [id]="strip.panelId(shelf)"
                [attr.aria-labelledby]="strip.tabId(shelf)">
                <div class="shelf">
                <!-- The F / Y shortcut is the hover-detail directive's, with
                     its card turned OFF (hoverDetailPreview): the Buy panel
                     beside the grid already shows the cursor's ware, and a
                     card over the grid would say it all a second time. -->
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
                    [appPmdIconGrid]="rows()"
                    [appPmdHoverDetail]="hoverDetail()"
                    [hoverDetailPreview]="false"
                    [hoverDetailDisabled]="terrainPickerOpen()"
                    [ariaLabel]="listLabel()">
                    @for (gridRow of grid.rows(); track gridRow.index) {
                    <li class="grid-row" ngGridRow [rowIndex]="gridRow.index">
                        @for (slot of gridRow.cells; track slot.item.key) {
                        @let item = slot.item;
                        <span class="cell" ngGridCell [colIndex]="slot.column">
                            <!-- No hover handler: the panel follows the
                                 cursor, which focus and a press move and a
                                 pointer passing over does not, so the Buy
                                 button is reachable by mouse without the
                                 panel changing on the way to it. -->
                            <button
                                type="button"
                                class="icon"
                                [class.pmd-cursor-active]="slot.active"
                                [class.blocked]="item.disabled"
                                ngGridCellWidget
                                [attr.aria-label]="cellLabel(item)"
                                (focus)="point(slot.index)"
                                (click)="openPanel(slot.index)">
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
                                <!-- Name and price only: what the ware
                                     does is the Buy panel's alone. Hidden
                                     from the accessibility tree, since the
                                     button's label already says both. -->
                                <span class="tile-text" aria-hidden="true">
                                    <span class="tile-name">{{ item.name }}</span>
                                    <span class="tile-price">{{ t('story.shop.grid.price', { price: item.price }) }}</span>
                                </span>
                                } @else {
                                <!-- The badge storage spends on a quantity: at
                                     a counter the one number you read off a
                                     shelf at a glance is the PRICE. -->
                                <span class="tag" aria-hidden="true">{{ item.price }}</span>
                                }
                                <!-- Marker AND the word: the word is in the
                                     label and the Buy panel; never colour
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
                </div>

                @if (selected(); as row) {
                <!-- The Buy panel: the ONE place a ware's details are shown
                     (owner playtest 2026-11-13). It always shows the cursor's
                     ware, so arrows, the d-pad, a click and a tap all fill it,
                     and pressing a cell moves focus onto its button. Not a
                     live region: the focused cell's label already says the
                     name, price and stock, and the panel is read by moving
                     into it. A long description on a short screen (a phone
                     held sideways) scrolls inside it: the one prose region a
                     windowed dialog may keep beside its list (doc 29 §8,
                     dialog-scroll-ownership.spec.ts), so it is the marked
                     auto-overflow region in a scroll shell, and the pad and
                     the keyboard reach its bar. -->
                <app-pmd-scroll-shell
                    class="panel"
                    thin
                    [class.compact]="shortScreen()"
                    (keydown)="onPanelKeydown($event)">
                    <!-- Named by reference: appPmdDialogScroll owns this
                         host's role and label (a region only while it
                         overflows) and reads its name from here. -->
                    <div
                        class="panel-body"
                        [attr.aria-labelledby]="panelLabelId"
                        appAutoScrollOverflow
                        autoScrollAxis="y"
                        appPmdDialogScroll>
                    <span class="sr-only" [id]="panelLabelId">{{ panelLabel(row) }}</span>
                    <div class="panel-head">
                        <span class="thumb large" aria-hidden="true">
                            @if (hasIcon(row.key)) {
                            <app-item-icon
                                class="art"
                                [itemId]="row.key"
                                (failed)="iconFailed(row.key)" />
                            } @else if (previewFor(row.key); as preview) {
                            <svg class="art accessory" aria-hidden="true" focusable="false"
                                shape-rendering="crispEdges"
                                [attr.viewBox]="'-2 -2 ' + (preview.w + 4) + ' ' + (preview.h + 4)">
                                @for (run of preview.runs; track $index) {
                                <rect [attr.x]="run.x" [attr.y]="run.y" [attr.width]="run.w" height="1"
                                    [attr.fill]="run.fill" />
                                }
                            </svg>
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
                        @if (shortcutHint(row); as hint) {
                        <span class="panel-hint" aria-hidden="true">{{ hint }}</span>
                        }
                    </div>
                    </div>
                </app-pmd-scroll-shell>
                }
            </div>
            } }

            <div class="footer" pmdDialogFooter>
                <!-- One ROW. Every authored pixel of chrome is a pixel of
                     grid, and at the desktop pane zoom of 3 the dialog only
                     has ~331 of them to spend (doc 29 §6c). No info line:
                     the Buy panel is where a ware's details are. -->
                <!-- Leaving is the frame's X (and B, and Escape). The Mega
                     counter has no Refresh, so it draws no empty row. -->
                @if (kind !== 'megas') {
                <div class="foot-row">
                    <!-- Never disabled and never removed: at the daily cap
                         it says so, and pressing it gets Kecleon's own
                         answer in the notice. A button that vanished
                         under the player's focus after the last refresh
                         would drop focus to the page, and a dead one
                         states no reason (doc 29 §6c). -->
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

            /* The shelf and the Buy panel, side by side. */
            .pane {
                display: flex;
                flex-direction: row;
                gap: var(--ui-space-4);
                flex: 1;
                min-height: 0;
            }

            /* Tall and narrow: the panel goes under the shelf, a thumb's
               reach from it, rather than squeezing it to one column. */
            .pane.stacked {
                flex-direction: column;
            }

            /* The grid's box: whatever the panel leaves. The grid inside
               takes it all (PmdIconGridDirective host-binds flex: 1 1 0),
               so the window is measured against this, never the cells. */
            .shelf {
                display: flex;
                flex-direction: column;
                flex: 1 1 0;
                min-width: 0;
                min-height: 0;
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
               Buy panel are the first two (WCAG 1.4.1). */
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

            /* Name over price, from the top; the art stays centred in its
               own box. */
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

            /* One line, then an ellipsis: the whole name is in the label
               and the Buy panel. */
            .tile-name {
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
                white-space: nowrap;
                color: var(--pmd-gold);
                font-size: calc(12px * var(--ui-font-scale, 1));
                line-height: 1.2;
                font-variant-numeric: tabular-nums;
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

            /* The Buy panel: a fixed share of the row beside the shelf, so
               moving the cursor changes its words and never its width (a
               panel sized to each description would re-measure the grid on
               every arrow press, doc 29 §6.1). It scrolls when a long
               description outgrows a short screen, through its scroll
               shell's bar (see the template). */
            .panel {
                /* The frame hands its padding to a scroll shell as bleed so
                   a body's bar sits on its border; this shell is inside the
                   pane, and bleeding would push its border off the dialog. */
                --pmd-scroll-shell-bleed: 0px;
                flex: 0 0 clamp(180px, 36%, 280px);
                min-height: 0;
                box-sizing: border-box;
                padding: var(--ui-space-4) calc(10px * var(--ui-chrome, 1));
                background: rgba(12, 18, 38, 0.98);
                border: 1px solid var(--pmd-gold, #d4af37);
                border-radius: calc(6px * var(--ui-chrome, 1));
            }

            /* The scroll region (its overflow is appAutoScrollOverflow's). */
            .panel-body {
                display: flex;
                flex-direction: column;
                gap: var(--ui-space-4);
                height: 100%;
                min-height: 0;
            }

            /* Under the shelf: its own height, with a floor that holds the
               usual description, so most cursor moves do not resize the
               shelf above it; a cap keeps the shelf a shelf. */
            .pane.stacked .panel {
                flex: 0 0 auto;
                min-height: 128px;
                max-height: 50%;
            }

            /* Short: name and button on one row, the description under them,
               and no thumbnail (the selected cell already shows the icon). */
            .panel.compact .panel-body {
                display: grid;
                grid-template-columns: minmax(0, 1fr) auto;
                grid-template-areas: 'head actions' 'desc desc';
                align-content: start;
                align-items: center;
                gap: var(--ui-space-2) var(--ui-space-4);
            }

            .panel.compact .panel-head {
                grid-area: head;
            }

            .panel.compact .panel-actions {
                grid-area: actions;
                margin-top: 0;
            }

            .panel.compact .panel-desc {
                grid-area: desc;
            }

            .panel.compact .thumb {
                display: none;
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
                width: calc(40px * var(--ui-font-scale, 1));
                height: calc(40px * var(--ui-font-scale, 1));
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
                overflow-wrap: anywhere;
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

            /* At the panel's foot when there is room for it. */
            .panel-actions {
                display: flex;
                flex-wrap: wrap;
                align-items: center;
                gap: var(--ui-space-3);
                margin-top: auto;
            }

            .panel-hint {
                font-size: max(var(--ui-text-floor, 0px), calc(10px * var(--ui-font-scale, 1)));
                line-height: 1.2;
                color: var(--pmd-info);
            }

            .action {
                font-size: max(var(--ui-text-floor, 0px), calc(11px * var(--ui-font-scale, 1)));
                /* Stated: screen space re-resolves AND re-rounds 'normal' at
                   every used font size. */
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
                /* Refresh belongs at the end, where it always was. */
                justify-content: flex-end;
                gap: var(--ui-space-4);
                /* No rule of its own above it: the frame's foot band draws
                   the divider and the padding (a second hr here doubled it). */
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
    private readonly inputDevice = inject(InputDeviceService);
    /**
     * Tall and narrow: the Buy panel goes under the shelf rather than
     * beside it (see the template).
     */
    protected readonly nearDetail = this.media.portraitDetail;
    /** A phone either way up: the Wares shelves scroll in one row there. */
    protected readonly phone = this.media.phone;
    /**
     * A short screen (a phone held sideways): the Buy panel drops its
     * thumbnail and puts the button beside the name, so the name, the price
     * and the button are all in view without scrolling the panel.
     */
    protected readonly shortScreen = this.media.shortScreen;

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

    /** A nested dialog (the ground picker, the Friend Areas) is up. */
    protected readonly terrainPickerOpen = signal(false);
    /** The cursor, mirrored out of the grid so the Buy panel can read it. */
    private readonly cursor = signal(0);
    /** An action is still landing: a second press waits for it. */
    private acting = false;
    /** The Buy panel's name, for its scroll region to read by reference. */
    protected readonly panelLabelId = `shop-panel-${mintId()}`;

    /** The one icon grid: what it points at is what the Buy panel shows. */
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
     * The ware the Buy panel shows: the CURSOR's, so the arrows, the d-pad,
     * Tab, a click and a tap all fill the same panel. One place for a ware's
     * details (owner playtest 2026-11-13):
     *
     * > "the item description appears and when hovering the option, the
     * > description also appears. [...] we shouldn't repeat the item details
     * > twice. we should keep the details in the Buy panel."
     *
     * Before that, one hovered ware was described four times at once: on
     * its tile, in a hover card, in the footer's info line and, once
     * clicked, in this panel. The tile, the card and the info line are gone;
     * a cell's label still says its name, price and stock to a screen
     * reader, since that is what a focused control has to announce.
     */
    protected readonly selected = computed<ShopRow | null>(() => {
        const rows = this.rows();
        return rows[Math.min(this.cursor(), rows.length - 1)] ?? null;
    });

    /**
     * The selected ware's one move for the F / Y shortcut (owner,
     * 2026-09-29), which the hover-detail directive runs from a focused
     * cell. Its card is off here (`hoverDetailPreview`), so these words are
     * never drawn: the Buy panel is the card.
     */
    protected readonly hoverDetail = computed<PmdHoverDetail | null>(() => {
        const row = this.selected();
        if (!row) return null;
        const action: PmdHoverDetailAction = {
            label: row.action,
            ariaLabel: row.actionAria,
            disabled: row.disabled,
            primary: true,
            run: () => this.act(row),
        };
        return { title: row.name, actions: [action] };
    });

    /**
     * "F on the shelf: Buy", in the current device's words; nothing on
     * touch, which has no shortcut to name. The hover card used to print
     * this, and without it nothing would say the shortcut exists.
     */
    protected shortcutHint(row: ShopRow): string {
        if (row.disabled) return '';
        const key = this.inputDevice.binding(INPUT_ACTIONS.DIALOG_DETAIL_PRIMARY);
        return key ? this.t('story.shop.grid.shortcut', { key, action: row.action }) : '';
    }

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
     * is in the label and the Buy panel.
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
     * WORDS are all in the label and the Buy panel, so which one wins is a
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
     * defect doc 29 §6c set out to prevent, and "you can't afford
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

    /** Everything the icon cannot show, for the label and the Buy panel. */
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
     * Tabs share one grid, so the cursor has to come home with them: left
     * where it was it points into a shorter shelf, and the window is derived
     * from the cursor, so it would open on a page that is not there (§3.1
     * arrived at from the other end).
     */
    protected switchTab(tab: ShopTab): void {
        if (this.tab() === tab) return;
        this.tab.set(tab);
        // The grid itself is rebuilt by the tab panel, so this only has to
        // bring the MIRROR home; the new grid starts at cell one and its
        // roving tabindex with it.
        this.cursor.set(0);
    }

    // ─── the Buy panel ───

    /**
     * A cell was pressed (a click, a tap, Enter, Space or the pad's A): select
     * it, and put focus on the panel's button so the next press buys. A ware
     * whose action is refused (sold out, every copy stuck) keeps focus on its
     * cell, because a disabled control cannot hold it; the panel says why.
     */
    protected openPanel(index: number): void {
        this.point(index);
        // The READ phase, the last of a render: ngGrid puts focus back on its
        // active cell in an afterRenderEffect of the same render a press
        // causes, and a hook that ran before it lost the focus to it (a mouse
        // click left focus on the cell, measured in Chromium 2026-11-13).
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

    /** Focus back on the selected cell: Escape from the panel, or after a trade. */
    protected returnToShelf(): void {
        const index = this.cursor();
        afterNextRender(() => {
            if (!this.terrainPickerOpen()) this.grid()?.restoreCursor(index);
        }, { injector: this.injector });
    }

    private panelHoldsFocus(): boolean {
        const active = this.host.nativeElement.ownerDocument.activeElement;
        return !!active && !!this.host.nativeElement.querySelector('.panel')?.contains(active);
    }

    /**
     * Escape (and the pad's B) in the panel goes back to the cell, not out of
     * the counter. Stopped rather than only prevented: the CDK overlay listens
     * for Escape on the document.
     */
    protected onPanelKeydown(event: KeyboardEvent): void {
        if (event.key !== 'Escape') return;
        event.preventDefault();
        event.stopPropagation();
        this.returnToShelf();
    }

    // ─── trading ───

    /**
     * One cell's action: which counter it is decides what the press means.
     * The outcome is announced in the footer's notice either way.
     *
     * Pressed from the panel, focus STAYS on its button while the same ware
     * is still there to press again (a second Apple is one more Enter). It
     * goes back to the shelf when the ware left it (an emote, a Wardrobe
     * piece, a scroll: the panel would now show the NEXT ware, and a second
     * Enter must not buy that) or when its button was disabled under focus
     * (the last copy sold).
     */
    protected async act(row: ShopRow): Promise<void> {
        if (this.acting) return;
        this.acting = true;
        const fromPanel = this.panelHoldsFocus();
        try {
            if (this.tab() === 'sell') {
                const bagRow = this.pricedBag().find(r => r.itemId === row.key);
                if (bagRow) await this.sell(bagRow);
                return;
            }
            const entry = this.buyable().find(e => e.itemKey === row.key);
            if (entry) await this.buy(entry);
        } finally {
            this.acting = false;
            if (fromPanel && !this.destroyRef.destroyed) {
                const now = this.selected();
                if (!now || now.key !== row.key || now.disabled) this.returnToShelf();
            }
        }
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
        // The F / Y shortcut awaits this picker, and stays disabled while
        // the nested dialog owns input.
        const returnIndex = this.cursor();
        this.terrainPickerOpen.set(true);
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
     * F / Y shortcut stands down and the cursor comes home after.
     */
    private async openFriendAreas(): Promise<void> {
        if (this.terrainPickerOpen()) return;
        const returnIndex = this.cursor();
        this.terrainPickerOpen.set(true);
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
