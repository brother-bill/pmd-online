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
    viewChild,
} from '@angular/core';
import { Grid, GridCell, GridCellWidget, GridRow } from '@angular/aria/grid';
import { TranslateService } from '@ngx-translate/core';
import { DialogService } from '../../../../../core/services/dialog/dialog.service';
import { SaveService } from '../../../../../core/services/save/save.service';
import { favoritesFirst } from '../../../../../core/services/save/favorite-items';
import { SyncService } from '../../../../../core/services/sync/sync.service';
import { PlotLoansService } from '../../../../home/services/plot-loans.service';
import { ItemGrantService } from '../../../../../core/services/grant/item-grant.service';
import { PmdDialogFrameComponent } from '../../../../../shared/components/dialog/pmd-dialog-frame/pmd-dialog-frame.component';
import { PmdTabStripComponent } from '../../../../../shared/components/dialog/pmd-tab-strip/pmd-tab-strip.component';
import type { PmdTab } from '../../../../../shared/components/dialog/pmd-tab-strip/pmd-tab-strip.component';
import { PmdCursorRailComponent } from '../../../../../shared/components/cursor-list/pmd-cursor-rail.component';
import { PmdIconGridDirective } from '../../../../../shared/components/cursor-list/pmd-icon-grid.directive';
import { PmdPagerDirective } from '../../../../../shared/components/cursor-list/pmd-pager.directive';
import { PmdHoverDetailDirective } from '../../../../../shared/components/hover-detail/pmd-hover-detail.directive';
import type {
    PmdHoverDetail,
    PmdHoverDetailAction,
} from '../../../../../shared/components/hover-detail/pmd-hover-detail.directive';
import { EGG_ITEM_ID, describeItem, getItemDef, isEggItem } from '../../../../../shared/config/item-registry';
import { rowSlotsUsed, slotsForQty } from '../../../../../shared/lib/items/item-stacking';
import { bagLimitNote, stackNote } from '../../../../../shared/lib/items/bag-limit-note';
import { hasItemIcon } from '../../../../../shared/lib/items/item-icon';
import { itemNameText } from '../../../../../shared/lib/items/item-name';
import { searchText } from '../../../../../shared/lib/util/search-text';
import { CRAFTING_TABLE_ID } from '../../../../../shared/config/furniture-registry';
import { PrizeHomeLoader } from '../../../../home/services/prize-home.lazy';
import { PAGE_LANGUAGE } from '../../../../../core/services/i18n/page-language';
import { EGG_ART } from '../../../../../shared/config/egg-art.config';
import { AssetService } from '../../../../../core/services/asset.service';
import { ItemIconComponent } from '../../../../../shared/components/item-icon/item-icon.component';
import { PmdItemTileComponent } from '../../../../../shared/components/item-icon/item-tile.component';
import { PmdItemTileFitDirective } from '../../../../../shared/components/item-icon/item-tile-fit.directive';
import { ITEM_TILE_GAP, ITEM_TILE_HEIGHT, ITEM_TILE_SHORT_HEIGHT } from '../../../../../shared/components/item-icon/item-tile-fit';
import { PmdItemShelfComponent } from '../../../../../shared/components/item-icon/item-shelf.component';
import type { ItemShelfDetail } from '../../../../../shared/components/item-icon/item-shelf.component';
import {
    bagRoomFor,
    clampQty,
    pickerMax,
    stepQty,
} from '../../../../../shared/lib/items/storage-quantity';
import { BALANCE } from '../../../../../shared/config/balance.config';
import {
    HOME_CHEST_POOLS,
    STORAGE_COUNTER_KEYS,
    STORAGE_POOLS,
    perPool,
    storageCost,
    storagePoolsForKind,
    type StorageKind,
    planPoolDeposit,
    storagePoolFor,
    storageRoomFor,
    type StorageCaps,
    type StoragePool,
    type StorageUsage,
} from '../../../../../shared/lib/items/storage-pools';
import { QUICK_SLOT_COUNT } from '../../../../../shared/lib/quick-slots/quick-slots';
import type { BagRefill } from '../../../../../shared/lib/quick-slots/bag-refill';
import { CrashReportService } from '../../../../../core/services/crash-report/crash-report.service';
import { LibGameButtonDirective, LibGameSearchComponent } from '@singularity/ngx-ui';
import { InputDeviceService } from '../../../../../core/services/input/input-device.service';
import { ChatKeyboardComponent } from '../../../../multiplayer/ui/chat/chat-keyboard.component';
import { filterStorageList, isSearching, storageEmptyReason } from '../../../lib/storage/storage-search';
import { NgTemplateOutlet } from '@angular/common';
import { PmdPointerMediaService } from '../../../../../shared/components/hover-detail/pmd-pointer-media.service';
import { STORAGE_DIALOG } from '../../../../../core/dialogs/storage.dialog';
import type { StorageScope } from '../../../../../core/dialogs/storage.dialog';
import { injectDialogData } from '../../../../../core/services/dialog/dialog-key';
import { firstValueFrom } from 'rxjs';
import { StoreRefillDialogComponent, type StoreRefillView } from '../store-refill-dialog/store-refill-dialog.component';
import { openTownItemUse } from '../town-item-use-dialog/town-item-use-dialog.component';
import { isTownGiveable, isTownUsable, type TownItemSource } from '../../../services/item-use/town-item-use';
import { EggService } from '../../../services/egg.service';
import { eggReady, eggStateLines } from '../../../lib/eggs/egg-state';
import { EggHatchDialogComponent } from '../egg-hatch-dialog/egg-hatch-dialog.component';
import type { EggHatchOutcome } from '../../../services/egg-hatch.service';
import { ServerClock } from '../../../../../core/services/clock/server-clock.service';
import type { PmdEgg } from '../../../../../shared/lib/records/egg-records';

/**
 * The dialog's tabs: the two lists it moves items between, and at
 * Kangaskhan's counter the Eggs tab (doc 91 §3.4, owner 2026-12-13), where a
 * waiting Egg is kept apart from the item list. The travelling Pokémon
 * (doc 46) were a third tab here until 2026-12-06; they are Pokémon, not
 * items, and moved to Chansey's Team Register (owner).
 */
type StorageSide = ItemSide | 'eggs';
/** The two item lists: the tabs with a shelf. */
type ItemSide = 'bag' | 'vault';


/**
 * The lines that say who minds the counter, per door. Written out rather
 * than built from the scope, for the same reason as `kindLabel`. A chest
 * does not speak in Kangaskhan's voice, and its limit grows with the house,
 * not the rank, so "rank up for more room" would be a lie there.
 */
const VOICE: Readonly<
    Record<
        StorageScope,
        Readonly<
            Record<
                | 'vaultFull'
                | 'bagFull'
                | 'stuck'
                | 'bagEmpty'
                | 'vaultEmpty'
                | 'packButton'
                | 'bulkButton'
                | 'bulkBody'
                | 'bulkBodyPartial'
                | 'bulkLeftover',
                string
            >
        >
    >
> = {
    kangaskhan: {
        vaultFull: 'story.storage.notice.vaultFull',
        bagFull: 'story.storage.notice.bagFull',
        stuck: 'story.bag.sticky.cantDeposit',
        bagEmpty: 'story.storage.bagEmpty',
        vaultEmpty: 'story.storage.vaultEmpty',
        packButton: 'story.storage.pack.button',
        bulkButton: 'story.storage.bulk.button',
        bulkBody: 'story.storage.bulk.body',
        bulkBodyPartial: 'story.storage.bulk.bodyPartial',
        bulkLeftover: 'story.storage.bulk.leftover',
    },
    home: {
        vaultFull: 'story.storage.home.full',
        bagFull: 'story.storage.home.bagFull',
        stuck: 'story.storage.home.stuck',
        bagEmpty: 'story.storage.home.bagEmpty',
        vaultEmpty: 'story.storage.home.vaultEmpty',
        packButton: 'story.storage.home.bulk.button',
        bulkButton: 'story.storage.home.bulk.button',
        bulkBody: 'story.storage.home.bulk.body',
        bulkBodyPartial: 'story.storage.home.bulk.bodyPartial',
        bulkLeftover: 'story.storage.home.bulk.leftover',
    },
};

/** The lines of a refill that has nothing to refill for, and of one with nothing missing. */
interface RefillWords {
    readonly none: string;
    readonly full: string;
}

/** How many items one refill sentence names. Every quick slot fits; a hundred stars do not. */
const REFILL_NAMES_MAX = QUICK_SLOT_COUNT;

/** The names in a row, the ones past `REFILL_NAMES_MAX` as a count: "Oran Berry, Apple +12". */
function namedItems(names: readonly string[]): string {
    const more = names.length - REFILL_NAMES_MAX;
    return names.slice(0, REFILL_NAMES_MAX).join(', ') + (more > 0 ? ` +${more}` : '');
}

/** One limit's counter in the vault header: what is shown, and what is read out. */
interface StorageCounter {
    pool: StoragePool;
    label: string;
    aria: string;
    /** Waiting copies over this limit; 0 shows no note. */
    locked: number;
    lockedNote: string;
    lockedAria: string;
}

/** A bag or vault cell: what it is, how much of it, and what is stuck. */
interface StorageCell {
    itemId: string;
    name: string;
    qty: number;
    stacks: number;
    /** Copies that cannot be deposited (sticky, doc 30 §1.4); bag side only. */
    stickyQty: number;
    /** Over-cap delivery, withdraw-only until vault space frees up. */
    locked: boolean;
}

/** One pile's identity: the vault holds an item twice when some is locked. */
function cellKey(cell: StorageCell): string {
    return `${cell.itemId}:${cell.locked ? 'locked' : 'free'}`;
}

/**
 * Kangaskhan Storage (doc 08 §4): move items bag ⇄ storage. Storage has three
 * limits over the same rows (doc 57): Kangaskhan's, from the team rank tier
 * (doc 04), home storage, from the house tier, for furniture and tools, and
 * the materials shelf, one flat high number, for crafting materials (§7).
 * The bag's slot cap applies on withdraw. Each tab counts the limits
 * it is held to. Over-cap deliveries (run loot banked past a limit) sit in a
 * locked bin — withdraw-only until space frees up.
 *
 * Pokémon management deliberately lives ONLY in the Chansey team dialog —
 * this used to duplicate the roster list (removed 2026-07-21). The Pokémon
 * half of "storage" is the register's own grid (doc 29 §6b) and the
 * residents dialog's (§6c); what is stored HERE is items.
 *
 * The travelling Pokémon (doc 46, brobot's and Minecraft's) were this
 * dialog's third tab until 2026-12-06, when the owner moved them to Chansey's
 * Team Register, where every other Pokémon is managed
 * (`TravellingPokemonPaneComponent` is that dialog's now).
 *
 * Bag and storage take turns filling the body through Angular Aria tabs.
 * Only the active panel instantiates its grid and pager. The locked bin
 * remains the tail of the vault grid, with withdraw-only cells.
 *
 * ## An icon grid, not a column of rows (doc 29 §6c), 2026-09-20
 *
 * The owner's words:
 *
 * > "same for pokemon and items in storage. instead of just being single row
 * > lists, they should be grid lists while still keeping pagination. grids
 * > with pokemon icons and hovering / selecting the icon shows the
 * > name/details."
 *
 * A row here was a name, a count and one button — one item per line of
 * dialog, six of them on a 1080p desktop. The same box holds eight icons a
 * row and four rows of them, which is the shape the bag actually had in the
 * games this imitates. Pagination is unchanged in kind: the grid still
 * renders a measured WINDOW with `app-pmd-cursor-rail` below it and nothing
 * scrolls (`scroll="none"`), it is simply two-dimensional now.
 *
 * The name and the description follow the CURSOR, not the pointer: every
 * cell's `aria-label` carries the name and the facts for AT, and the detail
 * pane beside the grid shows the cursor's pile (see below).
 *
 * The moves (one or a picked amount, and all of a pile) are in that pane,
 * never in a menu over the grid, and Y / F moves one copy straight from a
 * focused cell (owner, 2026-09-29: "its annoying to hover each then click
 * the item then move the cursor down to deposit/withdraw"), which the pane's
 * hint names.
 *
 * ## …of item tiles, the Kecleon counter's (owner, 2026-11-20)
 *
 * > "kangaskhan storage UI should be similar to the kecleon shop. having the
 * > name next to the icon and quantity is helpful without having to click on
 * > individual items. Also the icons are too large in current kangaskhan
 * > storage [...] we should make these types of lists consistent."
 *
 * The cells were bare icons that grew to share the row out, so a wide
 * dialog drew them several times the shop's size, with the name one press
 * away. A cell is now `PmdItemTileComponent`, the same tile as the shop's:
 * the art in a 32px box, the name beside it, the count as the badge on the
 * art and, under the name, what the count does not say (slots, locked,
 * stuck, on loan). `PmdItemTileFitDirective` sizes the tiles off the grid's
 * box, and the grid still pages them. Fewer piles fit on a page than bare
 * icons did; reading them without pressing each one is what the owner
 * traded that for.
 *
 * ## …in the Kecleon counter's layout (operator, 2026-11-21)
 *
 * The shared tile was not enough: at 2560x1440 the shop laid its tiles out
 * in three columns with its Buy panel on the right, while storage stretched
 * one tile across the whole dialog (a lone pile was one wide tile), put the
 * description in a footer line and opened a separate menu for Deposit and
 * Withdraw. Both item tabs are now `PmdItemShelfComponent`, the shop's own
 * shelf and detail pane: the same box, so the same columns and tile width
 * (`itemTileFit` no longer caps the columns at the item count), and the
 * pane on the right (under the shelf on a phone held upright) shows the
 * cursor's pile: the large icon, the name, the facts, the description, the
 * quantity picker and the moves with their key hint. A press on a cell puts
 * focus on the pane's first move; Escape or B comes back to the cell. The
 * footer's info line, the hover card and the menu over the grid are gone:
 * one place for an item's details, as at the counter (owner, 2026-11-13).
 *
 * ## The home chest (doc 58 §3.2)
 *
 * The same dialog, opened with `{ scope: 'home' }` from a chest at home. It
 * is a second door onto the same `pmdStorage` rows, not a container of its
 * own: All home, Materials, Crafting and Furniture & garden subsets, the
 * home limit's and the materials shelf's counters only, and a bag side that lists and deposits only what
 * is kept at home (`HOME_CHEST_POOLS`). Whatever else the bag holds gets one
 * line saying it goes to Kangaskhan.
 *
 * ## The search (owner, 2026-12-09)
 *
 * A search field beside the kind filter (ngx-ui's `lib-game-search`)
 * narrows both tabs by item name as the player types, accent- and
 * case-insensitive, WITHIN the chosen kind (`storage-search.ts` is the
 * model). Its clear button and Escape empty it, and Escape on an empty
 * field closes the dialog as before. The empty cell says nothing matches,
 * naming the kind when one is chosen. On a pad, A on the field brings up
 * Team Talk's on-screen keys under an input claim, so B puts the keys away
 * rather than closing the dialog (the team name's pattern).
 *
 * ## Favorites (owner, 2026-12-26)
 *
 * A star after the pane's moves marks the item a favorite, the dungeon
 * gate's star (`favorite-items.ts`, in the save). Both item tabs list the
 * starred items first, within the kind and the search, and the make-room
 * panel does not offer to throw them away.
 *
 * ## Store or refill (owner, 2026-12-29)
 *
 * Everything that moves many items at once is behind ONE button on the bag
 * tab, in `StoreRefillDialogComponent`: "Deposit whole bag" with its switch
 * "Keep starred items in the bag" (on until turned off, in the save), "Refill
 * quick slots" (owner, 2026-12-27) and "Refill starred items". Three buttons
 * and a switch in the row under the shelf cost a phone a row of tiles. This
 * dialog does the moves and hands the panel what to show; the home chest's
 * panel has no refills, which are Kangaskhan's.
 */
/**
 * The rows of tiles the shelf keeps on a short screen however little height
 * is left (ticket 5245: two at 844x300, a phone sideways with Safari's tab
 * bar), the floor of the body the frame fills the screen with.
 */
export const SHORT_SHELF_MIN_ROWS = 2;

/**
 * The foot row under the shelf on a short screen, in real px: a finger's
 * 44 for the store-or-refill button and the rail's arrows, and their 1.3 px of
 * border and ring clearance each side (measured 46.6 at 844x390, a phone's
 * 1.3 magnification), rounded up.
 */
export const SHORT_SHELF_FOOT_REAL_PX = 48;

@Component({
    selector: 'app-storage-dialog',
    standalone: true,
    changeDetection: ChangeDetectionStrategy.OnPush,
    // PageUp/PageDown on the pane's moves (onMovesKeydown). On the host
    // rather than the moves' wrapper, which is no control of its own; the
    // handler checks where the key was pressed.
    host: { '(keydown)': 'onMovesKeydown($event)' },
    imports: [LibGameButtonDirective,
        LibGameSearchComponent,
        ChatKeyboardComponent,
        NgTemplateOutlet,
        PmdDialogFrameComponent,
        PmdTabStripComponent,
        Grid,
        GridRow,
        GridCell,
        GridCellWidget,
        PmdIconGridDirective,
        PmdPagerDirective,
        PmdCursorRailComponent,
        PmdHoverDetailDirective,
        ItemIconComponent,
        PmdItemTileComponent,
        PmdItemTileFitDirective,
        PmdItemShelfComponent,
    ],
    template: `
        <app-pmd-dialog-frame
            [label]="title"
            size="full"
            scroll="none"
            fillBody="rest"
            [style.--pmd-frame-fill-body-min]="short() ? shortBodyMin : null"
            [class.short]="short()"
            [quietFooter]="short() && !notice()">
            <!-- On a short screen (a phone held sideways) the frame fills
                 the screen and pins the title beside its X, a row it keeps
                 either way, so the title stays on screen there too (it was
                 a reader's only, ticket 5245, before the fill mode). -->
            <h2 class="title" pmdDialogHeader>{{ title }}</h2>

            <!-- Tabs stay in chrome; the full-width filter and search live
                 in the body so the chrome height cap cannot clip them. On a
                 short screen they are beside the tabs instead, in their row. -->
            <div class="head-row" pmdDialogHeader>
            <app-pmd-tab-strip
                #strip="pmdTabStrip"
                class="tabs"
                [tabs]="tabs()"
                [selected]="side()"
                (selectedChange)="selectSide($event)"
                [ariaLabel]="t('story.storage.lists')" />
            @if (short()) {
            <ng-container [ngTemplateOutlet]="finders" />
            }
            </div>

            <!-- The kind filter and the name search, which work together:
                 the search narrows within the chosen kind (owner,
                 2026-12-09). Native select supports keyboard, pad and
                 touch; home subsets filter the same home-pool rows, never
                 Kangaskhan's rows. The search is ngx-ui's game field:
                 Escape clears what is typed (and only closes the dialog
                 once the field is empty), its clear button puts focus back
                 in the field, and a pad's A on it opens the on-screen keys
                 below (onSearchClick). -->
            <ng-template #finders>
            <!-- Not on the Eggs tab: one Egg at most, nothing to find. -->
            @if (side() !== 'eggs') {
            <div class="finders">
            @if (filterShown()) {
            <label class="filter">
                <span class="filter-label">{{ t('story.storage.filter.label') }}</span>
                <select
                    class="filter-input"
                    [value]="kind()"
                    (change)="selectKind($event)">
                    @for (option of kinds; track option) {
                    <option [value]="option">{{ kindLabel(option) }}</option>
                    }
                </select>
            </label>
            }
            <lib-game-search
                class="search"
                [value]="query()"
                (valueChange)="setQuery($event)"
                [label]="t('story.storage.search.label')"
                [placeholder]="t('story.storage.search.placeholder')"
                [clearLabel]="t('story.storage.search.clear')"
                [readonly]="keysOpen()"
                (fieldClick)="onSearchClick()" />
            </div>
            }
            </ng-template>
            @if (!short()) {
            <ng-container [ngTemplateOutlet]="finders" />
            }
            <!-- The pad's keys for the search, under an input claim so B
                 closes the keys rather than the dialog: the team name's
                 and the café sign's pattern. They type into the same query,
                 so the shelf narrows as the player picks letters. -->
            @if (keysOpen()) {
            <div #keys class="search-keys">
                <app-chat-keyboard
                    [text]="query()"
                    (textChange)="setQuery($event)"
                    [padNav]="false"
                    [sendLabel]="t('story.storage.search.done')"
                    (send)="closeKeys()" />
            </div>
            }
            <!-- How many piles the search left, said once the player has
                 typed (WCAG 4.1.3): the shelf changes under the field, and
                 a screen reader would not otherwise hear it. -->
            <p class="sr-only" role="status">{{ searchStatus() }}</p>

            <!-- One panel at a time, and REBUILT per side: the loop plus the
                 test is what destroys the old block and creates a new one,
                 where a bare @if on the side value would keep the same block
                 (and the same grid) alive. ngGrid owns its own active cell
                 and exposes no way to move it, so a grid that survived the
                 switch would keep its roving tabindex on the other side's
                 cell — the highlight would come home and the next Tab into
                 the grid would not. -->
            @for (tab of sides; track tab) { @if (side() === tab) {
            <div
                class="pane"
                role="tabpanel"
                [id]="strip.panelId(tab)"
                [attr.aria-labelledby]="strip.tabId(tab)">
                <!-- The limits this side is held to (doc 57). Each counter
                     shows its numbers and is READ as a sentence: the short
                     form is aria-hidden and the long one is screen-reader
                     only, so neither is announced twice. -->
                <ng-template #section>
                @if (tab === 'bag') {
                <h3 class="section">
                    <span class="usage">
                        <span aria-hidden="true">{{ t('capacity.bag', bagFill()) }}</span>
                        <span class="sr-only">{{ t('capacity.aria.bag', bagFill()) }}</span>
                    </span>
                </h3>
                } @else {
                <!-- Only the limits the filter is showing: crafting can
                     use every pool, materials the shelf, furniture home
                     storage, and "Everything" counts all three. -->
                <h3 class="section">
                    {{ t('story.storage.vault') }}
                    @for (counter of storageCounters(); track counter.pool) {
                    <span class="usage counter" [attr.data-pool]="counter.pool">
                        <span aria-hidden="true">{{ counter.label }}</span>
                        <span class="sr-only">{{ counter.aria }}</span>
                        @if (counter.locked > 0) {
                        <span class="locked-note" aria-hidden="true">· {{ counter.lockedNote }}</span>
                        <span class="sr-only">{{ counter.lockedAria }}</span>
                        }
                    </span>
                    }
                </h3>
                }
                </ng-template>
                <!-- Over the shelf; on a short screen in the shelf's foot
                     row instead, beside the page rail (below). -->
                @if (!short()) {
                <ng-container [ngTemplateOutlet]="section" />
                }
                <!-- The home chest lists only what it takes. Anything else
                     in the bag is not hidden without a word: one line says
                     where it goes instead. -->
                @if (tab === 'bag' && bagElsewhere()) {
                <p class="elsewhere" role="note">{{ t('story.storage.home.awayNote') }}</p>
                }
                <!-- The shelf and its detail pane: the ONE item-shelf layout
                     this counter shares with the Kecleon shop
                     (app-pmd-item-shelf; owner playtest 2026-11-20: storage
                     "should look like the Kecleon shop"). The pane is beside
                     the shelf, or under it on a tall, narrow screen, and it
                     always shows the cursor's pile: its name, its facts, its
                     description and its moves. Pressing a cell moves focus
                     onto the pane's first move; Escape or B comes back. -->
                <app-pmd-item-shelf
                    [detail]="panelDetail()"
                    [shortcutAction]="shortcutAction()"
                    (back)="returnToShelf()">
                <!-- The F / Y shortcut is the hover-detail directive's, with
                     its card turned OFF (hoverDetailPreview): the pane beside
                     the grid already shows the cursor's pile, and a card
                     over the grid would say it all a second time. -->
                <ul
                    class="grid"
                    [class.bag]="tab === 'bag'"
                    [class.vault]="tab === 'vault'"
                    ngGrid
                    focusMode="roving"
                    rowWrap="nowrap"
                    colWrap="continuous"
                    #grid="appPmdIconGrid"
                    [appPmdIconGrid]="cells()"
                    [appPmdItemTileFit]="cells().length"
                    [appPmdItemTileHeight]="short() ? shortTileHeight : tileHeight"
                    [appPmdHoverDetail]="hoverDetail()"
                    [hoverDetailPreview]="false"
                    [ariaLabel]="t(tab === 'bag' ? 'story.storage.bag' : 'story.storage.vault')">
                    @for (row of grid.rows(); track row.index) {
                    <li class="grid-row" ngGridRow [rowIndex]="row.index">
                        @for (slot of row.cells; track slot.item.itemId + slot.item.locked) {
                        @let item = slot.item;
                        <span class="cell" ngGridCell [colIndex]="slot.column">
                            <!-- The one item row every item list shares
                                 (appPmdItemTile, owner 2026-11-20: "similar
                                 to the kecleon shop"): the art at the shop's
                                 size, the name beside it, the count as the
                                 badge on the art and, under the name, what
                                 the count does not say (slots, locked,
                                 stuck, on loan). The lock marker and the
                                 word, in the label; never colour alone
                                 (WCAG 1.4.1). No hover handler: the pane
                                 follows the cursor, which focus and a press
                                 move and a pointer passing over does not,
                                 so a mouse reaches the pane's buttons
                                 without the pane changing on the way. -->
                            <button
                                type="button"
                                class="icon"
                                appPmdItemTile
                                [name]="item.name"
                                [iconId]="hasIcon(item.itemId) ? item.itemId : null"
                                [glyph]="hasIcon(item.itemId) ? null : '?'"
                                [qty]="item.qty"
                                [detail]="tileNote(item)"
                                [mark]="item.locked || item.stickyQty > 0 ? '🔒' : ''"
                                [favorite]="isFavorite(item.itemId)"
                                [tone]="item.locked ? 'locked' : 'plain'"
                                [active]="slot.active"
                                ngGridCellWidget
                                [attr.aria-label]="cellLabel(item)"
                                (iconFailed)="iconFailed($event)"
                                (focus)="point(slot.index)"
                                (click)="openPanel(slot.index)"></button>
                        </span>
                        }
                    </li>
                    } @empty {
                    <li class="grid-row" ngGridRow>
                        <span class="cell empty" ngGridCell>{{ emptyMessage() }}</span>
                    </li>
                    }
                </ul>
                <!-- The page rail. On a short screen (a phone held
                     sideways, ticket 5245) it shares ONE row with the
                     counters and the bag's button, which take a row
                     each above and below the shelf on a tall one: three
                     rows of chrome were the list's three rows of tiles.
                     Elsewhere this wrapper draws no box (display: contents). -->
                <div class="shelf-foot" [class.row]="short()">
                    @if (short()) {
                    <ng-container [ngTemplateOutlet]="section" />
                    }
                    <app-pmd-cursor-rail [list]="grid" />
                    @if (short() && tab === 'bag') {
                    <ng-container [ngTemplateOutlet]="packButton" />
                    }
                </div>

                <!-- The pane's large icon and its moves: projected, so the
                     slot elements stay outside every @if (a node in a
                     control-flow block cannot reach a named slot). -->
                <ng-container ngProjectAs="[pmdShelfArt]">
                    @if (selected(); as cell) {
                    @if (hasIcon(cell.itemId)) {
                    <app-item-icon
                        class="art"
                        [itemId]="cell.itemId"
                        (failed)="iconFailed(cell.itemId)" />
                    } @else { ? }
                    }
                </ng-container>
                <!-- The moves, and the quantity picker before them. A page
                     owner (appPmdPager): while focus is in here, the
                     triggers and PageUp/PageDown step the picker by ten and
                     never turn the grid behind it. -->
                <div
                    class="moves"
                    pmdShelfActions
                    appPmdPager
                    (pmdPageTurn)="nudge($event * bigStep)">
                    @if (selected(); as cell) {
                    <!-- How many (owner playtest 2026-09-27: "a lot of
                         button presses … especially multiples"). Only for a
                         pile with a choice in it. The number is a real
                         spinbutton — Up/Down by one, PageUp/PageDown and the
                         triggers by ten, Home/End to the ends, Enter moves
                         that many — and the minus and plus beside it are
                         for a pointer or a finger. Those two never go
                         disabled at an end: a disabled button drops the
                         focus it is holding, so they say aria-disabled and
                         do nothing instead. -->
                    @if (pickMax() > 1) {
                    <div class="qty-picker" role="group" [attr.aria-label]="t('story.storage.qty.label')">
                        <button
                            type="button"
                            libGameBtn variant="secondary" class="qty-step"
                            [attr.aria-label]="t('story.storage.qty.less')"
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
                            [attr.aria-label]="t('story.storage.qty.label')"
                            aria-valuemin="1"
                            [attr.aria-valuemax]="pickMax()"
                            [attr.aria-valuenow]="pickQty()"
                            [attr.aria-valuetext]="t('story.storage.qty.valuetext', { count: pickQty(), max: pickMax() })"
                            (keydown)="onQtyKeydown($event, cell)">
                            ×{{ pickQty() }}<span class="qty-max" aria-hidden="true">/{{ pickMax() }}</span>
                        </span>
                        <button
                            type="button"
                            libGameBtn variant="secondary" class="qty-step"
                            [attr.aria-label]="t('story.storage.qty.more')"
                            [attr.aria-disabled]="pickQty() >= pickMax()"
                            (click)="nudge(1)">
                            <span aria-hidden="true">+</span>
                        </button>
                    </div>
                    }
                    @for (move of actionsFor(cell); track move.kind) {
                    <button
                        type="button"
                        libGameBtn variant="secondary" class="action"
                        [disabled]="move.blocked"
                        [attr.aria-label]="move.aria"
                        (click)="act(cell, move.qty, move.kind)">
                        {{ move.label }}
                    </button>
                    }
                    <!-- A Gummi, a TM or a vitamin is used on a Pokémon from here too,
                         and a held item given to one, either side
                         (TownItemUseDialogComponent). After the moves,
                         which stay the pane's first button and the F / Y
                         shortcut. -->
                    @if (usable(cell)) {
                    <button
                        type="button"
                        libGameBtn variant="secondary" class="action use"
                        [disabled]="movableOf(cell) <= 0"
                        [attr.aria-label]="t(giveable(cell) ? 'story.town_use.give-aria' : 'story.town_use.use-aria', { item: cell.name })"
                        (click)="useOn(cell)">
                        {{ t(giveable(cell) ? 'story.town_use.give' : 'story.town_use.use') }}
                    </button>
                    }
                    <!-- The favorite star, the dungeon gate's: filled or
                         hollow, so the shape says it too (1.4.1); the name
                         never changes, aria-pressed does. Last, so the
                         first press on a pile still lands on a move. -->
                    @if (starrable(cell)) {
                    <button
                        type="button"
                        libGameBtn variant="ghost" class="star"
                        [attr.aria-pressed]="isFavorite(cell.itemId)"
                        [attr.aria-label]="t('set_out.row.favorite', { place: cell.name })"
                        [attr.aria-disabled]="favorites() ? null : 'true'"
                        (click)="toggleFavorite(cell)">
                        <span aria-hidden="true">{{ isFavorite(cell.itemId) ? '★' : '☆' }}</span>
                    </button>
                    }
                    }
                </div>
                </app-pmd-item-shelf>
            </div>
            } }

            <!-- Kangaskhan's Eggs tab (doc 91 §3.4, §9; owner 2026-12-13):
                 the waiting Egg, apart from the item list and its limits.
                 Its state is said in words, never a bar alone, and the one
                 move is Take along. The bag tab's Egg tile has the other,
                 Leave here. -->
            @if (side() === 'eggs') {
            <div
                class="pane eggs-pane"
                role="tabpanel"
                [id]="strip.panelId('eggs')"
                [attr.aria-labelledby]="strip.tabId('eggs')">
                @if (storedEgg()) {
                <div class="egg-row">
                    <span class="egg-art" aria-hidden="true">
                        @if (!eggTabArtFailed()) {
                        <img class="egg-tab-art" alt="" [src]="eggTabArt" (error)="eggTabArtFailed.set(true)" />
                        } @else if (hasIcon(eggItemId)) {
                        <app-item-icon [itemId]="eggItemId" (failed)="iconFailed(eggItemId)" />
                        } @else { ? }
                    </span>
                    <div class="egg-words">
                        <h3 class="egg-name" tabindex="-1" data-lib-focus-target>{{ eggName() }}</h3>
                        @for (line of eggLines(); track $index) {
                        <p class="egg-state">{{ line }}</p>
                        }
                        <p class="egg-note">{{ t('story.storage.eggs.note') }}</p>
                    </div>
                    @if (eggReadyNow()) {
                    <button
                        type="button"
                        libGameBtn class="egg-hatch"
                        [attr.aria-label]="t('story.storage.eggs.hatchAria')"
                        (click)="hatchEgg()">
                        {{ t('story.storage.eggs.hatch') }}
                    </button>
                    }
                    <button
                        type="button"
                        libGameBtn variant="secondary" class="egg-take"
                        [attr.aria-label]="t('story.storage.eggs.takeAlongAria')"
                        (click)="takeEggAlong()">
                        {{ t('story.storage.eggs.takeAlong') }}
                    </button>
                </div>
                } @else {
                <p class="egg-empty" tabindex="-1" data-lib-focus-target>{{ t('story.storage.eggs.empty') }}</p>
                @if (egg()) {
                <p class="egg-elsewhere">{{ t('story.storage.eggs.inBag') }}</p>
                }
                }
            </div>
            }

            <div class="footer" pmdDialogFooter>
                <!-- One ROW. Every authored pixel of chrome is a pixel of
                     grid. Close is the frame's X (#3392), and an item's
                     details are the pane's beside the shelf, so only the
                     bag's tab has a row here: its one button. -->
                @if (side() === 'bag' && !short()) {
                <div class="foot-row">
                    <ng-container [ngTemplateOutlet]="packButton" />
                </div>
                }
                <!-- Everything that moves many items at once: unpack the bag
                     (owner playtest 2026-09-27), the starred items' switch
                     and the refills. In the footer, because every row of
                     chrome above the grid is a row of tiles fewer; on a
                     short screen in the shelf's foot row, which has no
                     footer band to pay for. Never disabled: with nothing to
                     do, the panel says why. -->
                <ng-template #packButton>
                <button
                    type="button"
                    libGameBtn variant="secondary" class="bag-button pack-bag"
                    aria-haspopup="dialog"
                    (click)="openPack()">
                    {{ t(voice.packButton) }}
                </button>
                </ng-template>
                <!-- The panel says it while it is open, and only once. -->
                @if (!packing() && (notice() || tableNote()); as line) {
                <p class="notice" role="status">{{ line }}</p>
                }
            </div>
        </app-pmd-dialog-frame>
    `,
    styles: [
        `
            /* The gap between tiles, the one the tile fit counts with as
               its upper bound (item-tile-fit.ts). */
            app-pmd-dialog-frame {
                --pmd-icon-gap: var(--ui-space-2, 4px);
            }

            /* size="full", unconditionally: a grid of icons is a WORKSPACE
               in pmd-dialog-frame's sense — its content has a shape of its
               own and wants every pixel the viewport can spare — and that is
               not a nicety here, it is the difference between a grid and a
               strip. Measured at 1920x1080, where the pane zoom is 3 and a
               dialog therefore has only ~306 authored px of height to spend:
               a 440px frame left the body 127 of them, EIGHT icons in one
               row. Full gives it 96dvw x 92dvh and trims the frame padding,
               and the same body holds three rows of twelve.

               Unconditional, and NOT bound per state the way table-dialog
               binds it, because the detail pane is a fixed share beside
               the grid (app-pmd-item-shelf) rather than a second state of
               the dialog: the Kecleon counters are full for the same reason,
               and the two measure the same box.
               Nothing here sizes the frame itself, so there is no
               :not(.size-full) rule to keep in step with the modifier. */
            .title {
                margin: 0 0 var(--ui-space-4);
                font-size: calc(18px * var(--ui-font-scale, 1));
            }

            .head-row {
                display: flex;
                flex-wrap: wrap;
                align-items: center;
                gap: var(--ui-space-4);
                margin-bottom: var(--ui-space-3);
            }

            .tabs {
                flex: 1 1 auto;
                min-width: 0;
            }

            /* The tabpanel: the counters' line, then the item shelf, which
               takes the rest (app-pmd-item-shelf lays out the shelf and the
               detail pane). */
            .pane {
                display: flex;
                flex-direction: column;
                flex: 1;
                min-height: 0;
            }

            /* The filter and the search, one row that wraps the search
               under the filter when the dialog is narrow. */
            .finders {
                display: flex;
                flex-wrap: wrap;
                align-items: center;
                flex: 0 0 auto;
                gap: var(--ui-space-2) var(--ui-space-5);
                margin-bottom: var(--ui-space-3);
                min-width: 0;
            }

            .filter {
                display: flex;
                align-items: center;
                flex: 1 1 14em;
                min-width: 0;
                gap: var(--ui-space-3);
                font-size: max(var(--ui-text-floor, 0px), calc(11px * var(--ui-font-scale, 1)));
                line-height: 1;
            }

            .filter-input {
                flex: 1 1 auto;
                max-width: 100%;
                min-height: var(--ui-target-min, 24px);
                min-width: 0;
                background: rgba(255, 255, 255, 0.07);
                border: 1px solid rgba(255, 255, 255, 0.25);
                border-radius: var(--ui-radius-sm);
                color: inherit;
                font: inherit;
                font-size: max(var(--ui-text-floor, 0px), calc(11px * var(--ui-font-scale, 1)));
                line-height: 1;
            }

            /* ngx-ui's game search field (lib-game-search), at the filter's
               size. Its fill and edge are the team name field's: white at
               0.5 holds 4.6:1 against the frame's navy (WCAG 1.4.11). */
            .search {
                flex: 1 1 14em;
                min-width: 0;
                font-size: max(var(--ui-text-floor, 0px), calc(11px * var(--ui-font-scale, 1)));
                line-height: 1;
                --lib-game-search-bg: rgba(0, 0, 0, 0.35);
                --lib-game-search-border-color: rgba(255, 255, 255, 0.5);
            }

            /* The pad's keys under the search (onSearchClick). */
            .search-keys {
                flex: 0 0 auto;
                margin-bottom: var(--ui-space-3);
                font-size: max(var(--ui-text-floor, 0px), calc(11px * var(--ui-font-scale, 1)));
            }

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

            /* The grid's cell is only the tile's wrapper: the tile
               (appPmdItemTile) is a FIXED box the fit directive sizes, and
               the icon grid counts its columns off the drawn cell. So no
               min-width here, which the grid would read as a cell that
               fills (the old icons grew to fill the row, which is what made
               them too large beside the shop's, owner 2026-11-20). */
            .cell {
                display: block;
                flex: 0 0 auto;
                box-sizing: border-box;
                /* Stated, and it has to be: a gridcell carries tabindex="-1",
                   which styles.scss's zero-specificity ring-clearance floor
                   matches. The cell never takes the ring itself while it
                   holds a widget (it delegates its tab stop), so the
                   clearance belongs to the button inside it. */
                padding: 0;
            }

            /* …except the EMPTY cell, which holds no widget and therefore IS
               the focus target. It keeps the floor. */
            .cell.empty {
                flex: 1 1 auto;
                padding: var(--lib-game-ring-clearance);
                color: rgba(255, 255, 255, 0.75);
                font-size: max(var(--ui-text-floor, 0px), calc(11px * var(--ui-font-scale, 1)));
                line-height: 1.2;
            }

            /* The pane's large icon, projected into the shared shelf's
               thumbnail box: it fills that box. */
            .art {
                width: 100%;
                height: 100%;
            }

            .usage {
                font-size: max(var(--ui-text-floor, 0px), calc(11px * var(--ui-font-scale, 1)));
                line-height: 1;
                color: var(--pmd-info);
            }

            .locked-note {
                color: var(--pmd-gold-bright);
            }

            /* Up to three limits side by side in one header line. A narrow
               line wraps BETWEEN counters, never inside one, so a number
               is never split from its name. */
            .counter {
                display: inline-block;
                white-space: nowrap;
            }

            .counter + .counter {
                margin-left: var(--ui-space-4);
            }

            .sr-only {
                position: absolute;
                width: 1px;
                height: 1px;
                padding: 0;
                margin: -1px;
                overflow: hidden;
                clip: rect(0, 0, 0, 0);
                white-space: nowrap;
            }

            .section {
                margin: var(--ui-space-2) 0 var(--ui-space-1);
                font-size: calc(12px * var(--ui-font-scale, 1));
                line-height: 1;
                opacity: 0.8;
            }

            .elsewhere {
                margin: 0 0 var(--ui-space-2);
                font-size: max(var(--ui-text-floor, 0px), calc(11px * var(--ui-font-scale, 1)));
                line-height: 1.2;
                color: var(--pmd-info);
            }

            /* The pane's moves are projected through this wrapper (the page
               owner the picker needs); it draws no box of its own, so the
               picker and the buttons sit in the pane's action row, the hint
               after them. */
            .moves {
                display: contents;
            }

            .notice {
                margin: var(--ui-space-4) 0 0;
                font-size: max(var(--ui-text-floor, 0px), calc(11px * var(--ui-font-scale, 1)));
                line-height: 1.2;
                color: var(--pmd-info);
            }

            /* The pane's buttons, projected into the shared shelf's pane
               (so styled here, where they are written). */
            .action {
                font-size: max(var(--ui-text-floor, 0px), calc(11px * var(--ui-font-scale, 1)));
                /* Stated, because this is screen space: 'normal' is
                   re-resolved AND re-rounded to whole device pixels at every
                   used font size (ui-scale.config.ts). */
                line-height: 1;
                padding: var(--ui-space-3) var(--ui-space-5);
                /* A tap's way to the moves, stated against WCAG 2.2 AA's
                   24px target (2.5.8) rather than left to the padding to
                   add up to it. */
                min-height: var(--ui-target-min, 24px);
            }

            /* The favorite star, the dungeon gate's look (set-out-dialog):
               a square target, the glyph on a fallback face's line box. */
            .star {
                display: inline-flex;
                align-items: center;
                justify-content: center;
                box-sizing: border-box;
                min-width: max(var(--ui-target-min, 24px), calc(28px * var(--ui-chrome, 1)));
                min-height: var(--ui-target-min, 24px);
                padding: calc(5px * var(--ui-chrome, 1));
                font-size: calc(14px * var(--ui-font-scale, 1));
                line-height: 1;
                color: var(--pmd-gold-bright);
            }

            .footer {
                display: flex;
                flex-direction: column;
            }

            .foot-row {
                display: flex;
                flex-wrap: wrap;
                align-items: center;
                /* The bag button belongs at the end, under the X. */
                justify-content: flex-end;
                gap: var(--ui-space-4);
                /* No rule of its own above it: the frame's foot band draws
                   the divider and the padding (a second hr here doubled it). */
            }

            .bag-button {
                flex: 0 0 auto;
                padding: var(--ui-space-3) calc(14px * var(--ui-chrome, 1));
                font-size: max(var(--ui-text-floor, 0px), calc(11px * var(--ui-font-scale, 1)));
                line-height: 1;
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

            /* Wide enough for the biggest bound this counter shows, so the
               minus and plus do not shift as the number grows. */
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

            /* The page rail's wrapper: no box of its own, so on a tall screen
               the rail is the shelf's child exactly as before. */
            .shelf-foot {
                display: contents;
            }

            /* A short screen (a phone held sideways, ticket 5245). Measured
               at 844x390 on an iPhone 13 Pro's safe area: the title, the
               tabs, the filter, the counters, the rail and the footer band
               left the shelf 34 px, under one row of 60 px tiles. Folded
               into two rows (the tabs with the filter, the rail with the
               counters and the bag's button) the shelf holds three rows,
               and nothing of the frame moves outside the safe area (the
               dialog gutter, styles.scss, already keeps it there). */
            app-pmd-dialog-frame.short .head-row {
                flex-wrap: nowrap;
                margin-bottom: 0;
            }

            app-pmd-dialog-frame.short .head-row .finders {
                flex: 0 1 auto;
                flex-wrap: nowrap;
                margin-bottom: 0;
            }

            app-pmd-dialog-frame.short .head-row .filter,
            app-pmd-dialog-frame.short .head-row .search {
                flex: 0 1 auto;
            }

            app-pmd-dialog-frame.short .filter-input {
                width: auto;
                min-width: 8em;
            }

            app-pmd-dialog-frame.short .search {
                min-width: 8em;
            }

            .shelf-foot.row {
                display: flex;
                flex-wrap: wrap;
                align-items: center;
                justify-content: flex-end;
                gap: 0 var(--ui-space-4);
                flex: 0 0 auto;
                min-width: 0;
            }

            /* The counters take what the rail and the buttons leave, and
               wrap inside it rather than widen the row. Never narrower than
               a word: at the largest text, or in Japanese, the buttons go to
               a second row instead (measured at 844x390, 2026-12-27). */
            .shelf-foot.row .section {
                flex: 1 1 0;
                min-width: min-content;
                margin: 0;
                line-height: 1.2;
            }

            .shelf-foot.row app-pmd-cursor-rail {
                flex: 0 1 auto;
                min-width: 0;
            }

            /* The Eggs tab: one row, the Egg's art, its words and its move.
               Design-space px under the pane zoom, as the shelf's tiles. */
            .eggs-pane {
                gap: var(--ui-space-3);
            }

            .egg-row {
                display: flex;
                flex-wrap: wrap;
                align-items: center;
                gap: var(--ui-space-4);
            }

            .egg-art {
                display: inline-flex;
                align-items: center;
                justify-content: center;
                flex: 0 0 auto;
                width: 48px;
                height: 48px;
            }

            /* EG-8's Egg, 24 px drawn at 2x: whole pixels in its 48 px box.
               The item icon behind it needs the box given too: its host is
               a size container, so it has no size of its own. */
            .egg-tab-art,
            .egg-art app-item-icon {
                display: block;
                width: 48px;
                height: 48px;
                image-rendering: pixelated;
            }

            .egg-words {
                flex: 1 1 12em;
                min-width: 0;
            }

            .egg-name {
                margin: 0 0 var(--ui-space-2);
                font-size: calc(14px * var(--ui-font-scale, 1));
                line-height: 1.2;
            }

            .egg-state,
            .egg-note,
            .egg-empty,
            .egg-elsewhere {
                margin: 0 0 var(--ui-space-2);
                font-size: max(var(--ui-text-floor, 0px), calc(11px * var(--ui-font-scale, 1)));
                line-height: 1.3;
            }

            .egg-note,
            .egg-elsewhere {
                opacity: 0.85;
            }

            /* The quantity is a focus stop of its own (a spinbutton): on a
               touch screen a finger's 44 real px, as the lib's coarse-pointer
               floor makes the minus and plus beside it. */
            @media (hover: none) and (pointer: coarse) {
                .qty-value {
                    display: inline-flex;
                    align-items: center;
                    justify-content: center;
                    box-sizing: border-box;
                    min-height: calc(44 * var(--ui-real-px, 1px));
                    min-width: max(7ch, calc(44 * var(--ui-real-px, 1px)));
                }
            }
        `,
    ],
})
export class StorageDialogComponent {
    static readonly dialogKey = STORAGE_DIALOG;

    private readonly data = injectDialogData(STORAGE_DIALOG);
    private readonly save = inject(SaveService);
    private readonly sync = inject(SyncService);
    private readonly grants = inject(ItemGrantService);
    private readonly crashReports = inject(CrashReportService);
    private readonly trans = inject(TranslateService);
    /** Read by `t`, so every name and line follows a language switch. */
    private readonly language = inject(PAGE_LANGUAGE);
    private readonly dialog = inject(DialogService);
    private readonly injector = inject(Injector);
    private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
    private readonly loans = inject(PlotLoansService);
    private readonly inputDevice = inject(InputDeviceService);
    private readonly eggs = inject(EggService);
    private readonly clock = inject(ServerClock);
    /**
     * The picker's big step. The triggers step by it too: the pane's moves
     * are a page owner (`appPmdPager`), and while focus is in them they are
     * the ACTIVE one, so a trigger there does not also turn the grid.
     */
    protected readonly bigStep = BALANCE.storageQtyBigStep;
    private readonly destroyRef = inject(DestroyRef);

    /** Which door this is; no data is Kangaskhan's counter (doc 58 §3.2). */
    protected readonly scope: StorageScope = this.data?.scope ?? 'kangaskhan';
    protected readonly voice = VOICE[this.scope];
    /** The counter's title: Kangaskhan's, or the home chest's. */
    protected readonly title = this.t(
        this.scope === 'home' ? 'story.storage.home.title' : 'story.storage.kangaskhan.title',
    );

    /**
     * The limits a deposit from this door may go to. Kangaskhan's counter
     * takes anything (each item to its own limit); the chest takes what is
     * kept at home, the home limit's and the materials shelf's
     * (`HOME_CHEST_POOLS`).
     */
    private readonly depositPools: readonly StoragePool[] | undefined =
        this.scope === 'home' ? HOME_CHEST_POOLS : undefined;

    /** The item tabs, which each build a shelf; the Eggs tab has its own pane. */
    protected readonly sides: readonly ItemSide[] = ['bag', 'vault'];
    protected readonly side = signal<StorageSide>('bag');

    /**
     * What a stored thing IS, which is not the same question as what
     * category it is in. Base furniture and garden stock follow different
     * rules from dungeon consumables (doc 22 §5.1) and there are enough of
     * them, wearing enough of the same placeholder art, to bury a bag — so
     * the filter splits by KIND and not by the ten registry categories.
     */
    protected readonly kinds: readonly StorageKind[] =
        this.scope === 'home'
            ? ['base', 'materials', 'crafting', 'furniture']
            : ['all', 'dungeon', 'held', 'materials', 'crafting', 'furniture'];
    protected readonly kind = signal<StorageKind>(this.kinds[0]);
    /** The kind filter: an item tab with more than one kind to pick. */
    protected readonly filterShown = computed(() => this.kinds.length > 1);
    /**
     * A short screen, a phone held sideways (`UI_SHORT_SCREEN_QUERY`; ticket
     * 5245, an iPhone 13 Pro at 844x390, about 844x300 with Safari's tab
     * bar): the chrome over and under the shelf folds into two rows, the
     * tabs with the filter and the page rail with the counters and the
     * bag's button, so the shelf keeps its rows of tiles. Live.
     */
    protected readonly short = inject(PmdPointerMediaService).shortScreen;
    /** The tiles' height, and on a short screen the one with no air (`ITEM_TILE_SHORT_HEIGHT`). */
    protected readonly tileHeight = ITEM_TILE_HEIGHT;
    protected readonly shortTileHeight = ITEM_TILE_SHORT_HEIGHT;
    /**
     * The body's floor where the frame fills a short screen (its
     * `fillBody="rest"`): `SHORT_SHELF_MIN_ROWS` rows of short tiles and
     * the gaps between them (`itemTileFit`'s count, and one px over it so
     * its floor never rounds a row away), and the foot row
     * under the shelf (that button's finger, the rail's and the
     * counters' line, `SHORT_SHELF_FOOT_REAL_PX`). Above it the shelf takes
     * what the screen has left and the whole dialog is one screen; below it
     * (a phone sideways under Safari's tab bar) the column scrolls the few
     * px left, as every fill column does.
     */
    protected readonly shortBodyMin =
        `calc(${SHORT_SHELF_MIN_ROWS * (ITEM_TILE_SHORT_HEIGHT + ITEM_TILE_GAP) - ITEM_TILE_GAP + 1}px` +
        ` + ${SHORT_SHELF_FOOT_REAL_PX} * var(--ui-real-px, 1px))`;

    protected t(key: string, params?: Record<string, string | number>): string {
        this.language();
        return this.trans.instant(key, params) as string;
    }

    /**
     * Written out rather than built from the value. `validate:story-keys`
     * reads the SOURCE for the keys a component uses, and a key assembled by
     * concatenation is one it cannot check — which is the whole point of the
     * validator: a missing key renders as the key (doc 14 §3), so nothing
     * fails at runtime and the UI quietly says "story.storage.filter.base".
     */
    protected kindLabel(kind: StorageKind): string {
        switch (kind) {
            case 'dungeon':
                return this.t('story.storage.filter.dungeon');
            case 'held':
                return this.t('story.storage.filter.held');
            case 'base':
                return this.t('story.storage.filter.home_all');
            case 'crafting':
                return this.t('story.storage.filter.crafting');
            case 'materials':
                return this.t('story.storage.filter.materials');
            case 'furniture':
                return this.t('story.storage.filter.furniture');
            default:
                return this.t('story.storage.filter.all');
        }
    }

    protected selectKind(event: Event): void {
        const value = (event.target as HTMLSelectElement).value as StorageKind;
        if (!this.kinds.includes(value)) return;
        this.kind.set(value);
        this.restartList();
    }

    /**
     * What the search field holds (owner, 2026-12-09). One query for both
     * tabs, as the kind filter is one: a player who looked for berries in
     * the bag finds them in storage too.
     */
    protected readonly query = signal('');
    /** The pad's on-screen keys are up under the search. */
    protected readonly keysOpen = signal(false);
    private readonly keys = viewChild<ElementRef<HTMLElement>>('keys');
    private readonly search = viewChild(LibGameSearchComponent);
    private releaseKeysClaim: (() => void) | null = null;

    /** Typed, cleared, Escape, or the pad's keys: the list narrows as it changes. */
    protected setQuery(value: string): void {
        if (value === this.query()) return;
        this.query.set(value);
        this.restartList();
    }

    /**
     * The cursor indexes the FILTERED list, so a narrower list must not
     * leave it pointing at something that is no longer there: the kind
     * filter and the search both start it again at the first pile.
     */
    private restartList(): void {
        this.cursor.set(0);
        this.grid()?.pointTo(0);
        this.pick.set(null);
        this.notice.set('');
    }

    /**
     * A on the field (the pad's click) brings up the on-screen keys; a
     * mouse, a finger or a keyboard types as usual.
     */
    protected onSearchClick(): void {
        if (this.inputDevice.device() === 'gamepad') this.keysOpen.set(true);
    }

    /** The keys' Done, or B on them: put them away and focus back in the field. */
    protected closeKeys(): void {
        if (!this.keysOpen()) return;
        this.keysOpen.set(false);
        this.dropKeysClaim();
        queueMicrotask(() => this.search()?.focus());
    }

    private dropKeysClaim(): void {
        this.releaseKeysClaim?.();
        this.releaseKeysClaim = null;
    }

    /** The search's result count for a screen reader; nothing while not searching. */
    protected readonly searchStatus = computed(() =>
        isSearching(this.query()) && this.side() !== 'eggs'
            ? this.t('story.storage.search.count', { count: this.cells().length })
            : '',
    );

    /**
     * The tabs. Labels resolved once (the strip prints strings, not keys).
     * The Eggs tab is Kangaskhan's (doc 91 §3.4), so the home chest has none,
     * and it counts the Egg waiting in it, the reason to switch to it.
     */
    private readonly bagTab: PmdTab<StorageSide> = { key: 'bag', label: this.t('story.storage.bag') };
    private readonly vaultTab: PmdTab<StorageSide> = { key: 'vault', label: this.t('story.storage.vault') };
    private readonly eggsLabel = this.t('story.storage.eggs.tab');
    protected readonly tabs = computed<readonly PmdTab<StorageSide>[]>(() =>
        this.scope === 'kangaskhan'
            ? [this.bagTab, this.vaultTab, { key: 'eggs', label: this.eggsLabel, badge: this.storedEgg() ? 1 : undefined }]
            : [this.bagTab, this.vaultTab],
    );

    /** The waiting Egg (doc 91 §3.4), wherever it is, as last read; null with none. */
    protected readonly egg = signal<PmdEgg | null>(null);
    /** The waiting Egg when it is in the Eggs tab. */
    protected readonly storedEgg = computed(() => {
        const egg = this.egg();
        return egg?.place === 'storage' ? egg : null;
    });
    /** The server's trusted instant at the last read, or null: the Egg's day is never read off the device. */
    private readonly eggNow = signal<number | null>(null);
    protected readonly eggItemId = EGG_ITEM_ID;
    /**
     * The Eggs tab's own Egg (EG-8, `EGG_ART.tab`). If it fails to load,
     * the tab draws the Egg's item icon instead.
     */
    protected readonly eggTabArt = inject(AssetService).getAssetUrl(EGG_ART.tab);
    protected readonly eggTabArtFailed = signal(false);
    protected readonly eggName = computed(() => this.itemName(EGG_ITEM_ID));
    /** The waiting Egg's state in words (doc 91 §9), one string a line. */
    protected readonly eggLines = computed(() => {
        const egg = this.egg();
        if (!egg) return [];
        return eggStateLines(egg, BALANCE.eggs.hatchSteps, this.eggNow()).map(line => {
            switch (line.kind) {
                case 'steps':
                    return this.t('story.storage.eggs.state.steps', { steps: line.steps, goal: line.goal });
                case 'due':
                    return this.t('story.storage.eggs.state.due', { when: this.eggDue(line.due) });
                case 'time':
                    return this.t('story.storage.eggs.state.time');
                case 'ready':
                    return this.t('story.storage.eggs.state.ready');
            }
        });
    });

    /** Both halves of the hatch rule met on the trusted clock (doc 91 §2): the Egg's row gets Hatch. */
    protected readonly eggReadyNow = computed(() => {
        const egg = this.egg();
        return egg !== null && eggReady(egg, BALANCE.eggs.hatchSteps, this.eggNow());
    });

    /** "Tuesday, 8:00 AM": the due roll in the player's own time zone and language. */
    private eggDue(due: Date): string {
        const options: Intl.DateTimeFormatOptions = { weekday: 'long', hour: 'numeric', minute: '2-digit' };
        try {
            return new Intl.DateTimeFormat(this.trans.currentLang || undefined, options).format(due);
        } catch {
            return new Intl.DateTimeFormat('en', options).format(due);
        }
    }

    protected selectSide(value: StorageSide): void {
        this.side.set(value);
        this.pick.set(null);
        this.cursor.set(0);
    }

    /**
     * PageUp/PageDown step the picker by ten from anywhere among the pane's
     * moves, so a keyboard player can sit on the move button and dial the
     * amount without leaving it. Up is MORE, the spinbutton's own
     * convention (APG), not the list's "previous page". Escape is the shared
     * shelf's (`back`): it puts focus back on the cursor's cell.
     */
    protected onMovesKeydown(event: KeyboardEvent): void {
        if (event.key !== 'PageUp' && event.key !== 'PageDown') return;
        if (!(event.target instanceof Element) || !event.target.closest('.moves')) return;
        if (this.pickMax() > 1) {
            event.preventDefault();
            event.stopPropagation();
            this.nudge(event.key === 'PageUp' ? BALANCE.storageQtyBigStep : -BALANCE.storageQtyBigStep);
        }
    }

    /**
     * A cell is an item id; `stacks` is how many BAG SLOTS it costs under
     * the stacking rules (doc 30 §1.4) — 120 Oran Berries are two, three
     * Power Bands are three. Kept because the bag's cap is counted in slots,
     * so a "×120" alone no longer says what it is costing; it lives in the
     * cell's label, under the tile's name and in the detail pane.
     */
    protected readonly bag = signal<
        { itemId: string; qty: number; stacks: number; stickyQty: number }[]
    >([]);
    protected readonly storage = signal<
        { itemId: string; qty: number; stacks: number }[]
    >([]);
    protected readonly locked = signal<{ itemId: string; lockedQty: number }[]>([]);
    /** Every limit's use, cap and waiting copies (doc 57), as the vault header counts them. */
    private readonly usage = signal<StorageUsage>(perPool({ used: 0, cap: 0, locked: 0 }));
    /** Every limit (doc 57): a deposit is held to its own item's. */
    private readonly caps = computed<StorageCaps>(() => {
        const usage = this.usage();
        const caps = perPool(0);
        for (const pool of STORAGE_POOLS) caps[pool] = usage[pool].cap;
        return caps;
    });
    /** The items starred in this save; null until it has been read (a star pressed before then does nothing). */
    protected readonly favorites = signal<ReadonlySet<string> | null>(null);
    /** Whether the starred items stay when the whole bag is stored: the switch, kept in the save. */
    private readonly keepStarred = signal(true);
    protected readonly notice = signal('');
    /** The player's Crafting Table is at home and not out (`PrizeHomeLoader.tableWaits`). */
    private readonly tableWaits = signal(false);
    /** Where it is, to whoever looks for it in here: at the furniture or the crafting goods, or by its name. */
    protected readonly tableNote = computed(() => {
        if (!this.tableWaits()) return '';
        const words = searchText(this.query()).trim();
        const named = words.length > 2 && searchText(itemNameText(CRAFTING_TABLE_ID, (key, params) => this.t(key, params))).includes(words);
        if (!named && !['crafting', 'furniture'].includes(this.kind())) return '';
        return this.t('packRooms.stay.tableWaits', { act: this.t('packRooms.stay.setUpTable') });
    });
    /** The store-or-refill panel is open over this window. */
    protected readonly packing = signal(false);
    /** The bag's slot cap, which bounds how many a withdrawal can pick. */
    private readonly bagCap = signal(0);

    /**
     * The picker's amount and the pile it was picked for. A picked amount
     * belongs to ONE pile: moving the cursor to another starts it at one
     * again, the way opening a cell's menu used to.
     */
    private readonly pick = signal<{ key: string; qty: number } | null>(null);
    /** True while a move is in flight, so a repeated press cannot double it. */
    private moving = false;
    /** The cursor, mirrored out of the grid so the detail pane can read it. */
    private readonly cursor = signal(0);

    private readonly grid = viewChild<PmdIconGridDirective<StorageCell>>('grid');

    /**
     * The pile the detail pane shows: the CURSOR's, so the arrows, the
     * d-pad, Tab, a click and a tap all fill the same pane, as at the
     * Kecleon counter (owner playtest 2026-11-20: storage "should look like
     * the Kecleon shop"). Null for an empty list, which draws no pane.
     */
    protected readonly selected = computed<StorageCell | null>(() => {
        const cells = this.cells();
        return cells[Math.min(this.cursor(), cells.length - 1)] ?? null;
    });

    /**
     * The picker's ceiling for the selected pile: the copies that can move,
     * clamped to the room where they are going — the room left under the
     * item's own storage limit for a deposit (`storageRoomFor`: 22
     * Gravelerocks are one), the bag's free slots for a withdrawal. Zero with
     * nothing selected; see `pickerMax` for why no room still reads one.
     */
    protected readonly pickMax = computed(() => {
        const cell = this.selected();
        if (!cell) return 0;
        if (isEggItem(cell.itemId)) return 1;
        const room =
            this.side() === 'bag'
                ? storageRoomFor(this.storage(), cell.itemId, this.caps())
                : bagRoomFor(this.bag(), cell.itemId, this.bagCap());
        return pickerMax(this.movableOf(cell), room);
    });

    /** How many the picked move will move: one until the picker says otherwise. */
    protected readonly pickQty = computed(() => {
        const cell = this.selected();
        const pick = this.pick();
        if (!cell || !pick || pick.key !== cellKey(cell)) return 1;
        return Math.max(1, clampQty(pick.qty, this.pickMax()));
    });

    /** Whether this door takes an item: the chest only what is kept at home. */
    private accepts(itemId: string): boolean {
        return this.depositPools === undefined || this.depositPools.includes(storagePoolFor(itemId));
    }

    /**
     * The bag rows this door can take — every row at Kangaskhan's but the
     * Egg, which has its own tab and its own move (Leave here, doc 91 §3.4).
     */
    private readonly depositable = computed(() =>
        this.bag().filter(row => this.accepts(row.itemId) && !isEggItem(row.itemId)),
    );

    /**
     * Something in the bag this door does not take: the chest's one line.
     * The Egg is not counted: Kangaskhan's counter has a move for it, and
     * the chest takes it nowhere else either.
     */
    protected readonly bagElsewhere = computed(
        () => this.depositable().length < this.bag().filter(row => !isEggItem(row.itemId)).length,
    );

    /**
     * What "Deposit whole bag" would do now: each pile against its own limit,
     * the starred ones left out while the switch says so. The same plan the
     * save service runs, so the panel cannot promise more than moves.
     */
    private readonly unpack = computed(() => {
        const keep = this.keepStarred() ? (this.favorites() ?? undefined) : undefined;
        const { moves, leftover, kept } = planPoolDeposit(this.depositable(), this.storage(), this.caps(), keep);
        const room = moves.reduce((sum, move) => sum + move.qty, 0);
        return { room, loose: room + STORAGE_POOLS.reduce((sum, pool) => sum + leftover[pool], 0), kept };
    });

    /** That in words, before the press: how many go, what stays and why. */
    private readonly unpackLine = computed(() => {
        const { room, loose, kept } = this.unpack();
        if (loose <= 0) return this.t(kept > 0 ? 'story.storage.pack.onlyStarred' : 'story.storage.pack.nothing');
        if (room <= 0) return this.t(this.voice.vaultFull);
        const line =
            loose > room
                ? this.t(this.voice.bulkBodyPartial, { count: loose, room })
                : this.t(this.voice.bulkBody, { count: loose });
        return kept > 0 ? `${line} ${this.t('story.storage.pack.starredStay', { count: kept })}` : line;
    });

    /**
     * One list, stored items then the locked bin. The bin used to be its own
     * `<ul>` under its own heading; windowed, that would have cost a third
     * 44px rail for a list that is empty on most saves. It is a flag on the
     * cell instead, and the cell says "Locked" in its label.
     */
    protected readonly vaultCells = computed<StorageCell[]>(() => [
        ...this.storage().map(row => ({ ...row, name: this.itemName(row.itemId), stickyQty: 0, locked: false })),
        ...this.locked().map(row => ({
            itemId: row.itemId,
            name: this.itemName(row.itemId),
            qty: row.lockedQty,
            stacks: 1,
            stickyQty: 0,
            locked: true,
        })),
    ]);

    /** What the active tab's grid renders, after the kind filter and the search: the starred items first. */
    protected readonly cells = computed<StorageCell[]>(() => {
        if (this.side() === 'eggs') return [];
        const all =
            this.side() === 'bag'
                ? this.bag().map(row => ({ ...row, name: this.itemName(row.itemId), locked: false }))
                : this.vaultCells();
        // Searched by the name on the tile and by the English one, so a
        // player who learned "Oran" still finds the Baya Aranja.
        const listed = filterStorageList(
            all,
            { kind: this.kind(), query: this.query() },
            itemId => this.accepts(itemId),
            cell => `${cell.name} ${getItemDef(cell.itemId)?.name ?? ''}`,
        );
        return favoritesFirst(listed, this.favorites() ?? new Set());
    });

    /** The bag's slots in use against its cap, the `capacity.bag` numbers. */
    protected readonly bagFill = computed(() => ({
        used: rowSlotsUsed(this.bag()),
        max: this.bagCap(),
    }));

    /** The vault header's counters: the limits the filter shows, in counter order. */
    protected readonly storageCounters = computed<StorageCounter[]>(() => {
        const usage = this.usage();
        const pools = storagePoolsForKind(this.kind()).filter(
            pool => this.depositPools === undefined || this.depositPools.includes(pool),
        );
        return pools.map(pool => {
            const { used, cap, locked } = usage[pool];
            const params = { used, max: cap };
            return {
                pool,
                label: this.t(STORAGE_COUNTER_KEYS[pool].label, params),
                aria: this.t(STORAGE_COUNTER_KEYS[pool].aria, params),
                locked,
                lockedNote: this.t('story.storage.lockedNote', { n: locked }),
                lockedAria: this.t('capacity.locked', { n: locked }),
            };
        });
    });

    /**
     * The selected pile in the shared shelf's words: its name for a screen
     * reader, the name, the facts (count, slots, lock, stuck, loans) and
     * the description, said here and nowhere else in the dialog.
     */
    protected readonly panelDetail = computed<ItemShelfDetail | null>(() => {
        const cell = this.selected();
        if (!cell) return null;
        return {
            label: this.panelLabel(cell),
            title: cell.name,
            sub: this.cellDetail(cell),
            description: describeItem(cell.itemId),
            descriptionLang: 'en',
            itemId: cell.itemId,
        };
    });

    /**
     * The selected pile's one move for the F / Y shortcut, which the
     * hover-detail directive runs from a focused cell. Its card is off here
     * (`hoverDetailPreview`), so these words are never drawn: the detail
     * pane is the card.
     */
    protected readonly hoverDetail = computed<PmdHoverDetail | null>(() => {
        const cell = this.selected();
        if (!cell) return null;
        return { title: cell.name, actions: this.cardActions(cell) };
    });

    /** What F / Y does to the selected pile, for the pane's hint; nothing when refused. */
    protected readonly shortcutAction = computed(() => {
        const cell = this.selected();
        if (!cell) return '';
        const primary = this.cardActions(cell)[0];
        return primary.disabled ? '' : primary.label;
    });

    /**
     * The shortcut's moves: one copy (the primary, Y / F from the cell),
     * then all of a pile. The same `act` the pane's buttons call, and the
     * same words; only the picked amount is missing, because the picker is
     * the pane's.
     */
    private cardActions(cell: StorageCell): PmdHoverDetailAction[] {
        if (isEggItem(cell.itemId)) {
            return this.actionsFor(cell).map((move, index) => ({
                label: move.label,
                ariaLabel: move.aria,
                disabled: move.blocked,
                ...(index === 0 ? { primary: true } : {}),
                run: () => this.act(cell, 1, move.kind),
            }));
        }
        const movable = this.movableOf(cell);
        const keys = this.moveKeys();
        const one: PmdHoverDetailAction = {
            // "×1" beside "all ×40", so the two cannot be misread; a lone
            // copy is plain "Withdraw", as in the pane.
            label: movable > 1 ? this.t(keys.some, { count: 1 }) : this.t(keys.one),
            ariaLabel: this.t(keys.oneAria, { item: cell.name }),
            // A pile that is all stuck: shown, refused, and the pane's
            // facts already say why (the sticky marker).
            disabled: movable <= 0,
            primary: true,
            run: () => this.act(cell, 1),
        };
        if (movable <= 1) return [one];
        return [
            one,
            {
                label: this.t(keys.all, { count: movable }),
                ariaLabel: this.t(keys.allAria, { count: movable, item: cell.name }),
                run: () => this.act(cell, movable),
            },
        ];
    }

    constructor() {
        void inject(PrizeHomeLoader).tableWaits().then(waits => this.tableWaits.set(waits));
        void this.refresh();
        // B closes the on-screen keys, not the dialog; the pad's walk stays on them.
        effect(() => {
            const keys = this.keys()?.nativeElement;
            if (keys && !this.releaseKeysClaim) {
                this.releaseKeysClaim = this.dialog.claimInput({ element: keys, cancel: () => this.closeKeys() });
            } else if (!keys && this.releaseKeysClaim) {
                this.dropKeysClaim();
            }
        });
        this.destroyRef.onDestroy(() => this.dropKeysClaim());
    }

    /**
     * The empty cell's words: that nothing matches the search (within the
     * kind, when one is chosen), that the kind has nothing, or that the side
     * is empty.
     */
    protected emptyMessage(): string {
        const filter = { kind: this.kind(), query: this.query() };
        const query = this.query().trim();
        switch (storageEmptyReason(filter)) {
            case 'search':
                return this.t('story.storage.search.empty', { query });
            case 'search-kind':
                return this.t('story.storage.search.emptyKind', { query, kind: this.kindLabel(this.kind()) });
            case 'kind':
                return this.t('story.storage.filter.empty', { kind: this.kindLabel(this.kind()) });
            case 'side':
                return this.t(this.side() === 'bag' ? this.voice.bagEmpty : this.voice.vaultEmpty);
        }
    }

    /**
     * Item ids that have no art, so the cell draws a "?" instead of the
     * browser's broken-image glyph. Two ways in, because there are two ways
     * to have no art: an id the registry does not know (a save from a build
     * that had it, a debug grant) has no icon to ask for at all, and an icon
     * whose every link the CDN 404s fails later, in `ItemIconComponent`. A grid is where this
     * shows: a row said the NAME and an icon says nothing.
     */
    private readonly brokenIcons = signal(new Set<string>());

    protected hasIcon(itemId: string): boolean {
        return hasItemIcon(itemId) && !this.brokenIcons().has(itemId);
    }

    protected iconFailed(itemId: string): void {
        this.brokenIcons.update(ids => new Set(ids).add(itemId));
    }

    protected describe(itemId: string): string {
        return describeItem(itemId);
    }

    /**
     * Everything the icon cannot show, for the label and the panel. It ends
     * on whether the item stacks, because the bag and every storage limit
     * count a stack of up to 99 as one and each copy of anything else as one
     * (doc 57 §1), and nothing else on screen says which is which: a Power
     * Band looks like an Apple until it costs a space apiece (Discord,
     * 2026-12-06). A vitamin says it stacks in storage alone (owner
     * 2026-12-27). Not on the tile: it would say it on every one.
     *
     * With bag limits on, a bag pile says its own number instead (doc 104 §8):
     * 99 is storage's.
     */
    protected cellDetail(cell: StorageCell): string {
        const starred = this.isFavorite(cell.itemId) ? [this.t('story.register.cell.favorite')] : [];
        return [`×${cell.qty}`, ...starred, ...this.cellNotes(cell), this.limitNote(cell) || this.stackNote(cell.itemId)].join(' · ');
    }

    /** "10 a stack" on the bag's side; '' in storage and for an item that does not stack. */
    private limitNote(cell: StorageCell): string {
        const note = this.side() === 'bag' ? bagLimitNote(cell.itemId) : null;
        return note ? this.t(note.key, note.params) : '';
    }

    /** "Stacks up to 99", "Stacks only in storage, up to 99" or "Does not stack", in the player's language. */
    private stackNote(itemId: string): string {
        const note = stackNote(itemId);
        return this.t(note.key, note.params);
    }

    /**
     * The tile's line under the name: what its count badge does not say.
     * Empty for a plain pile in storage, which is most of them; in the bag it
     * leads with how many go to a stack.
     */
    protected tileNote(cell: StorageCell): string {
        return [this.limitNote(cell), ...this.cellNotes(cell)].filter(Boolean).join(' · ');
    }

    /** The slot cost, the lock, the stuck copies and the loans, in words. */
    private cellNotes(cell: StorageCell): string[] {
        // The Egg's state in words (doc 91 §9), its tile's line and its facts.
        if (isEggItem(cell.itemId)) return this.egg()?.place === 'bag' ? this.eggLines() : [];
        const parts: string[] = [];
        if (cell.stacks > 1) parts.push(this.t('story.storage.slots', { count: cell.stacks }));
        if (cell.locked) parts.push(this.t('story.storage.locked'));
        if (cell.stickyQty > 0) {
            parts.push(
                `${this.t('story.bag.sticky.marker')} ×${cell.stickyQty}`,
            );
        }
        // The furniture loan (doc 22 §6.4): a piece standing on a friend's
        // plot never left this pile, so the count above includes it — and
        // the line says where it is, rather than letting it look free.
        if (!cell.locked) {
            for (const loan of this.loans.hostsFor(cell.itemId)) {
                parts.push(this.t('story.storage.on-loan', { count: loan.count, team: loan.name }));
            }
        }
        return parts;
    }

    /** The whole cell in words — what a screen reader hears on focus. */
    protected cellLabel(cell: StorageCell): string {
        return `${cell.name}, ${this.cellDetail(cell)}`;
    }

    protected panelLabel(cell: StorageCell): string {
        return this.t('story.storage.actions-label', { item: cell.name });
    }

    /** Every way of reaching a cell ends here, so one cursor serves all three. */
    protected point(index: number): void {
        this.cursor.set(index);
        this.grid()?.pointTo(index);
    }

    /**
     * A cell was pressed (a click, a tap, Enter, Space or the pad's A):
     * select it, and put focus on the pane's first move so the next press
     * moves. A pile whose moves are all refused (every copy stuck) puts it
     * on the favorite star, the one thing left to press; the pane says why.
     * With no star either, focus stays on the cell.
     */
    protected openPanel(index: number): void {
        this.point(index);
        // The READ phase, the last of a render: ngGrid puts focus back on its
        // active cell in an afterRenderEffect of the same render a press
        // causes, and a hook that ran before it lost the focus to it (a mouse
        // click left focus on the cell, measured in Chromium 2026-11-13).
        afterNextRender({ read: () => this.focusMoves() }, { injector: this.injector });
    }

    /** Focus on the pane's first enabled move, or on the star when it has none. */
    private focusMoves(): void {
        const el = this.host.nativeElement;
        const move = el.querySelector<HTMLElement>('.panel-actions button.action:not([disabled])');
        (move ?? this.starButton())?.focus();
    }

    private starButton(): HTMLElement | null {
        return this.host.nativeElement.querySelector<HTMLElement>('.panel-actions button.star');
    }

    protected isFavorite(itemId: string): boolean {
        return this.favorites()?.has(itemId) ?? false;
    }

    /** Every pile has a star but the Egg: there is one at most, and it has a tab of its own. */
    protected starrable(cell: StorageCell): boolean {
        return !isEggItem(cell.itemId);
    }

    /**
     * Star the pane's item, or take its star off: drawn at once and written
     * behind it. A write that fails, or a list with no room for another star,
     * puts it back as it was.
     */
    protected async toggleFavorite(cell: StorageCell): Promise<void> {
        const favorites = this.favorites();
        if (!favorites) return;
        const on = !favorites.has(cell.itemId);
        this.notice.set('');
        this.showFavorite(cell.itemId, on);
        try {
            if (await this.save.setFavoriteItem(cell.itemId, on)) {
                this.sync.markDirty();
                return;
            }
            this.notice.set(this.t('story.storage.favorite.full'));
        } catch (error) {
            this.crashReports.reportRejection('storage/favorite')(error);
        }
        this.showFavorite(cell.itemId, !on);
    }

    /**
     * The list sorts again, so the cursor goes where its pile went: the pane
     * keeps showing the same item, and focus stays on its star.
     */
    private showFavorite(itemId: string, on: boolean): void {
        const shown = this.selected();
        const starHeldFocus = this.starButton() === this.host.nativeElement.ownerDocument.activeElement;
        const next = new Set(this.favorites());
        if (on) next.add(itemId);
        else next.delete(itemId);
        this.favorites.set(next);
        if (!shown) return;
        this.keepPointing(shown);
        // The read phase, for the reason `openPanel` gives.
        if (starHeldFocus) afterNextRender({ read: () => this.starButton()?.focus() }, { injector: this.injector });
    }

    /** The list changed under the cursor: put it back on the pile it was on. */
    private keepPointing(shown: StorageCell | null): void {
        const index = shown ? this.cells().findIndex(cell => cellKey(cell) === cellKey(shown)) : -1;
        if (index >= 0) this.point(index);
    }

    /**
     * Focus back on the cursor's cell — not the first cell of the page
     * (doc 29 §6b): Escape or B from the pane, or a move that emptied it.
     */
    protected returnToShelf(): void {
        const index = this.cursor();
        afterNextRender(() => this.grid()?.restoreCursor(index), { injector: this.injector });
    }

    private paneHoldsFocus(): boolean {
        const active = this.host.nativeElement.ownerDocument.activeElement;
        return !!active && !!this.host.nativeElement.querySelector('.panel')?.contains(active);
    }

    /**
     * The pane's moves: the PICKED quantity and all-of-it. "All" is the
     * shortcut that stays one press however deep the pile; the picked move
     * is one copy until the picker says otherwise, so pressing a cell and
     * then A still moves exactly one, as it always did.
     * `depositToStorage`/`withdrawFromStorage` are all-or-nothing on a
     * quantity, so a refusal refuses the whole move and says why rather than
     * half-succeeding.
     *
     * Both moves are tracked by KIND, not quantity: the picked button stays
     * the same element as its number changes (and when it reaches the whole
     * pile), so the focus on it survives every step of the picker.
     */
    protected actionsFor(cell: StorageCell): readonly {
        kind: 'pick' | 'all' | 'hatch';
        qty: number;
        label: string;
        aria: string;
        blocked: boolean;
    }[] {
        // The bag's Egg has one move, Leave here (doc 91 §3.4): into the Eggs
        // tab, never the item list. Only at Kangaskhan's, and only for an Egg
        // the record has waiting (a stray `egg` item is nothing to leave).
        if (isEggItem(cell.itemId)) {
            const blocked = this.scope !== 'kangaskhan' || this.egg()?.place !== 'bag';
            return [
                // Hatch first, once both halves are met (doc 91 §2.3): the
                // move the player came for, and the pane's F / Y shortcut.
                ...(!blocked && this.eggReadyNow()
                    ? [{
                          kind: 'hatch' as const,
                          qty: 1,
                          label: this.t('story.storage.eggs.hatch'),
                          aria: this.t('story.storage.eggs.hatchAria'),
                          blocked: false,
                      }]
                    : []),
                {
                    kind: 'pick',
                    qty: 1,
                    label: this.t('story.storage.eggs.leaveHere'),
                    aria: this.t('story.storage.eggs.leaveHereAria'),
                    blocked,
                },
            ];
        }
        const movable = this.movableOf(cell);
        const keys = this.moveKeys();
        if (movable <= 1) {
            return [
                {
                    kind: 'pick',
                    qty: 1,
                    label: this.t(keys.one),
                    aria: this.t(keys.oneAria, { item: cell.name }),
                    // Stuck copies can't be handed over (doc 30 §1.4). Disabled
                    // here rather than aria-disabled: the pane states the
                    // reason in its facts, so the control is not the only
                    // place to learn it.
                    blocked: movable <= 0,
                },
            ];
        }
        const qty = Math.max(1, this.pickQty());
        return [
            {
                kind: 'pick',
                qty,
                label: this.t(keys.some, { count: qty }),
                aria: this.t(keys.someAria, { count: qty, item: cell.name }),
                blocked: false,
            },
            {
                kind: 'all',
                qty: movable,
                label: this.t(keys.all, { count: movable }),
                aria: this.t(keys.allAria, { count: movable, item: cell.name }),
                blocked: false,
            },
        ];
    }

    /**
     * The words for this side's move — Deposit from the bag, Withdraw from
     * the vault. Literal keys, not `story.storage.${verb}`: see `kindLabel`.
     */
    private moveKeys(): Record<'one' | 'oneAria' | 'some' | 'someAria' | 'all' | 'allAria', string> {
        return this.side() === 'bag'
            ? {
                  one: 'story.storage.deposit',
                  oneAria: 'story.storage.deposit-one',
                  some: 'story.storage.deposit-some',
                  someAria: 'story.storage.deposit-some-aria',
                  all: 'story.storage.deposit-all',
                  allAria: 'story.storage.deposit-all-aria',
              }
            : {
                  one: 'story.storage.withdraw',
                  oneAria: 'story.storage.withdraw-one',
                  some: 'story.storage.withdraw-some',
                  someAria: 'story.storage.withdraw-some-aria',
                  all: 'story.storage.withdraw-all',
                  allAria: 'story.storage.withdraw-all-aria',
              };
    }

    /** Is this pile a Gummi, a TM, a vitamin or a held item, which can be used on (or given to) a Pokémon here? */
    protected usable(cell: StorageCell): boolean {
        return isTownUsable(cell.itemId);
    }

    /** A held item: the pane's button says Give rather than Use. */
    protected giveable(cell: StorageCell): boolean {
        return isTownGiveable(cell.itemId);
    }

    /**
     * Use one of this pile on a Pokémon (`TownItemUseDialogComponent`), from
     * the side it is on: the bag, storage, or storage's locked bin. Read
     * again when it closes, however many were used.
     */
    protected async useOn(cell: StorageCell): Promise<void> {
        if (this.moving) return;
        const source: TownItemSource =
            this.side() === 'bag' ? 'bag' : cell.locked ? 'storageLocked' : 'storage';
        const ref = openTownItemUse(this.dialog, { itemId: cell.itemId, source });
        await firstValueFrom(ref.closed);
        if (this.destroyRef.destroyed) return;
        await this.refresh();
        this.settlePane(cell);
    }

    /** Copies of a cell this counter can move: stuck ones stay in the bag. */
    protected movableOf(cell: StorageCell): number {
        return this.side() === 'bag' ? cell.qty - cell.stickyQty : cell.qty;
    }

    /** Step the picker; the −/+ buttons, the triggers and PageUp/PageDown. */
    protected nudge(delta: number): void {
        if (this.pickMax() <= 1) return;
        this.setPick(stepQty(this.pickQty(), delta, this.pickMax()));
    }

    /** Pick an amount for the selected pile. */
    private setPick(qty: number): void {
        const cell = this.selected();
        if (cell) this.pick.set({ key: cellKey(cell), qty });
    }

    /**
     * The spinbutton's own keys (APG): Up/Down by one, Home/End to the ends,
     * Enter moves the picked amount. PageUp/PageDown (and the pad's
     * triggers, RT for more) are the MOVES' — they bubble to
     * `onMovesKeydown`, so they work from the move buttons too.
     *
     * Left/Right are handed back to the dialog's roving walk: this is an
     * arrow owner (so the d-pad's Up/Down arrive here as keydowns rather
     * than moving focus), and without the hand-back a controller could not
     * leave the number sideways to the minus, the plus or the move itself.
     */
    protected onQtyKeydown(event: KeyboardEvent, cell: StorageCell): void {
        switch (event.key) {
            case 'ArrowUp':
                this.nudge(1);
                break;
            case 'ArrowDown':
                this.nudge(-1);
                break;
            case 'Home':
                this.setPick(clampQty(1, this.pickMax()));
                break;
            case 'End':
                this.setPick(this.pickMax());
                break;
            case 'ArrowLeft':
            case 'ArrowRight':
                this.dialog.walkFocus(event.key === 'ArrowRight' ? 1 : -1);
                break;
            case 'Enter':
                void this.act(cell, this.pickQty());
                break;
            default:
                return;
        }
        event.preventDefault();
        event.stopPropagation();
    }

    protected async act(cell: StorageCell, qty: number, kind: 'pick' | 'all' | 'hatch' = 'pick'): Promise<void> {
        if (kind === 'hatch') return this.hatchEgg();
        // A move is several awaits long, and the panel now stays open under
        // the button that started it: a second press inside that window
        // would move the same copies twice from a stale cell.
        if (this.moving) return;
        this.moving = true;
        const fromPane = this.paneHoldsFocus();
        try {
            if (isEggItem(cell.itemId)) await this.leaveEggHere();
            else if (this.side() === 'bag') await this.deposit(cell, qty);
            else if (cell.locked) await this.withdrawLocked(cell, qty);
            else await this.withdraw(cell, qty);
        } finally {
            this.moving = false;
            if (fromPane && !this.destroyRef.destroyed) this.settlePane(cell);
        }
    }

    protected async deposit(cell: StorageCell, qty = 1): Promise<void> {
        // Stuck copies can't be handed over (doc 30 §1.4). Said in
        // Kangaskhan's own voice rather than with the vault-full line, which
        // would be a lie.
        if (cell.qty - cell.stickyQty <= 0) {
            this.notice.set(this.t(this.voice.stuck));
            return;
        }
        // The chest's bag side never lists a dungeon item, so this is the
        // backstop rather than the gate: nothing reaches Kangaskhan's limit
        // through a door at home.
        if (!this.accepts(cell.itemId)) {
            this.notice.set(this.t('story.storage.home.awayNote'));
            return;
        }
        const moved = await this.save.depositToStorage(cell.itemId, qty);
        this.notice.set(
            moved
                ? this.t('story.storage.notice.stored', { count: qty, item: cell.name })
                : this.t(this.voice.vaultFull),
        );
        if (moved) await this.moved();
        await this.refresh();
    }

    protected async withdraw(cell: StorageCell, qty = 1): Promise<void> {
        await this.withdrawing(
            cell,
            qty,
            () => this.save.withdrawFromStorage(cell.itemId, qty),
            this.t('story.storage.notice.took', { count: qty, item: cell.name }),
        );
    }

    protected async withdrawLocked(cell: StorageCell, qty = 1): Promise<void> {
        await this.withdrawing(
            cell,
            qty,
            () => this.save.withdrawLockedFromStorage(cell.itemId, qty),
            this.t('story.storage.notice.claimed', { count: qty, item: cell.name }),
        );
    }

    /**
     * A withdrawal the bag has no slot for OFFERS the make-room panel
     * instead of refusing (owner, 2026-09-12): "your bag is full" was a
     * dead end at the one counter whose whole job is moving items about,
     * and the locked bin in particular could only be emptied through here.
     * One retry after the panel — if they made no room, the refusal stands
     * and says so.
     */
    private async withdrawing(
        cell: StorageCell,
        qty: number,
        take: () => Promise<boolean>,
        success: string,
    ): Promise<void> {
        let moved = await take();
        if (!moved && (await this.grants.offerRoomFor(cell.itemId, qty, 'storage'))) {
            moved = await take();
        }
        this.notice.set(moved ? success : this.t(this.voice.bagFull));
        if (moved) await this.moved();
        await this.refresh();
    }

    /**
     * The panel for everything that moves many items at once (owner
     * 2026-12-29). It stays open after a move, with the answer in it, so
     * storing the bag and refilling it are one visit. A prompt, so a press
     * still held from this button cannot store the bag.
     */
    protected openPack(): void {
        if (this.moving || this.packing()) return;
        this.notice.set('');
        const view: StoreRefillView = {
            title: this.t(this.voice.packButton),
            storeLabel: this.t(this.voice.bulkButton),
            refills: this.scope === 'kangaskhan',
            storeLine: this.unpackLine,
            canStore: computed(() => this.unpack().room > 0),
            keepStarred: this.keepStarred.asReadonly(),
            notice: this.notice.asReadonly(),
            setKeepStarred: keep => this.setKeepStarred(keep),
            store: () => void this.depositWholeBag(),
            refillQuickSlots: () => void this.refillQuickSlots(),
            refillStarred: () => void this.refillStarred(),
        };
        this.packing.set(true);
        this.dialog
            .open<StoreRefillDialogComponent, StoreRefillView, void>(StoreRefillDialogComponent, { data: view }, { prompt: true })
            .closed.subscribe(() => this.packing.set(false));
    }

    /** Turn the switch: drawn at once and written behind it, and back as it was if that fails. */
    private async setKeepStarred(keep: boolean): Promise<void> {
        this.notice.set('');
        this.keepStarred.set(keep);
        try {
            await this.save.setKeepFavorites(keep);
            this.sync.markDirty();
        } catch (error) {
            this.crashReports.reportRejection('storage/keep-starred')(error);
            this.keepStarred.set(!keep);
        }
    }

    /**
     * "Deposit whole bag" (owner playtest 2026-09-27: "a deposit-all-items
     * button to unpack our bag"). The panel already says what goes, whether
     * it all fits and what stays (`unpackLine`), so the press asks nothing
     * more. With nothing to move it does nothing: that line says why.
     */
    private async depositWholeBag(): Promise<void> {
        if (this.moving || this.unpack().room <= 0) return;
        this.moving = true;
        try {
            const result = await this.save.depositBagToStorage(this.depositPools, { keepFavorites: this.keepStarred() });
            const stored = result.moves.reduce((sum, move) => sum + move.qty, 0);
            const parts = [
                stored > 0
                    ? this.t('story.storage.bulk.stored', { count: stored })
                    : this.t(this.voice.vaultFull),
            ];
            const leftover = STORAGE_POOLS.reduce((sum, pool) => sum + result.leftover[pool], 0);
            if (stored > 0 && leftover > 0) {
                parts.push(this.t(this.voice.bulkLeftover, { count: leftover }));
            }
            if (result.kept > 0) {
                parts.push(this.t('story.storage.bulk.starred', { count: result.kept }));
            }
            if (result.sticky > 0) {
                parts.push(this.t('story.storage.bulk.stuck', { count: result.sticky }));
            }
            this.notice.set(parts.join(' '));
            if (stored > 0) await this.moved();
            this.cursor.set(0);
            this.pick.set(null);
            await this.refresh();
        } finally {
            this.moving = false;
            if (!this.destroyRef.destroyed) this.recoverFocus();
        }
    }

    /** "Refill quick slots" (owner 2026-12-27). */
    private refillQuickSlots(): Promise<void> {
        return this.refill(() => this.save.refillQuickSlots(), {
            none: 'story.storage.refill.unset',
            full: 'story.storage.refill.full',
        });
    }

    /** "Refill starred items" (owner 2026-12-29). */
    private refillStarred(): Promise<void> {
        return this.refill(() => this.save.refillFavorites(), {
            none: 'story.storage.refill.starredNone',
            full: 'story.storage.refill.starredFull',
        });
    }

    /**
     * One press, one save, and one line that says what came and what is still
     * short, or why nothing did. The save reads the bag and storage again, so
     * it moves only what is missing now.
     */
    private async refill(run: () => Promise<BagRefill | null>, words: RefillWords): Promise<void> {
        if (this.moving) return;
        this.moving = true;
        const shown = this.selected();
        try {
            const refill = await run();
            if (refill) this.notice.set(this.refillLine(refill, words));
            if (refill?.filled.length) await this.moved();
        } catch (error) {
            this.crashReports.reportRejection('storage/refill')(error);
            this.notice.set(this.t('story.storage.refill.failed'));
        }
        try {
            await this.refresh();
            this.keepPointing(shown);
        } finally {
            this.moving = false;
        }
    }

    /** What a refill did, in one line: what came, then what is short and why. */
    private refillLine({ wanted, filled, noStorage, noRoom }: BagRefill, words: RefillWords): string {
        if (wanted === 0) return this.t(words.none);
        const parts: string[] = [];
        if (filled.length > 0) {
            const items = namedItems(filled.map(({ itemId, qty }) => `${this.itemName(itemId)} ×${qty}`));
            parts.push(this.t('story.storage.refill.filled', { items }));
        }
        const names = (ids: readonly string[]) => namedItems(ids.map(id => this.itemName(id)));
        if (noStorage.length > 0) parts.push(this.t('story.storage.refill.noStorage', { items: names(noStorage) }));
        if (noRoom.length > 0) parts.push(this.t('story.storage.refill.noRoom', { items: names(noRoom) }));
        return parts.join(' ') || this.t(words.full);
    }

    /**
     * After a move pressed in the pane: focus STAYS on the button that was
     * pressed while the same pile still has copies to move (the owner's "a
     * lot of button presses": moving six of twelve used to cost reopening
     * the cell six times), and the picked amount is held to the new bound
     * by `pickQty`. It goes back to the cell when the pile left the list
     * (the pane would now show the NEXT pile, and a second Enter must not
     * move that) or has nothing left to move.
     *
     * The one case that loses focus while the pile stays is a pile falling
     * to a single movable copy, which takes the picker (and the −/+ that may
     * have held focus) away, so focus is put back on the pane's move
     * whenever it was lost with them.
     *
     * A player who stepped out of the pane while the move was being saved
     * (B or Escape, a tab, the search) keeps the focus where they put it:
     * pulled back into the pane, their next B stepped out of it again
     * instead of closing the window (nightly 2026-12-28).
     */
    private settlePane(before: StorageCell): void {
        const now = this.selected();
        const toShelf = !now || cellKey(now) !== cellKey(before) || this.movableOf(now) <= 0;
        const index = this.cursor();
        afterNextRender(
            () => {
                if (this.focusLeftPane()) return;
                if (toShelf) this.grid()?.restoreCursor(index);
                else if (!this.paneHoldsFocus()) this.focusMoves();
            },
            { injector: this.injector },
        );
    }

    /**
     * An emptied bag disables the button that emptied it, and a disabled
     * button drops the focus it holds: the next key or d-pad press would
     * start from nowhere, with no ring on screen. The shelf takes it, on its
     * first tile or its "empty" line. Focus anywhere else stays there.
     */
    private recoverFocus(): void {
        afterNextRender(
            () => {
                const doc = this.host.nativeElement.ownerDocument;
                const active = doc.activeElement;
                const held = active && active !== doc.body && !active.matches(':disabled');
                if (!held) this.grid()?.restoreCursor(this.cursor());
            },
            { injector: this.injector },
        );
    }

    /** Focus is on another control of this window: not in the pane, and not lost with a control that went. */
    private focusLeftPane(): boolean {
        const active = this.host.nativeElement.ownerDocument.activeElement;
        return !!active && this.host.nativeElement.contains(active) && !this.paneHoldsFocus();
    }

    /**
     * The bookkeeping every successful move shares: deliver what was owed,
     * then ONE checkpoint for the whole action — the move and any delivery
     * it made room for — however many copies it carried.
     */
    private async moved(): Promise<void> {
        await this.deliverOwed();
        // Soon, not at the end of the window (`SyncService.markDirty`).
        this.sync.markDirty({ soon: true });
    }

    /**
     * A move just freed a bag slot (deposit) or vault room (withdraw), which
     * is exactly what an OWED grant has been waiting for — a catch Whiscash
     * is holding, loot a full bag could not take home. Deliver it here,
     * silently placed but not silently announced, so making room at this
     * counter is enough and the player does not have to walk back to the
     * pond or the hub for it to arrive (owner, 2026-09-23). The checkpoint
     * is the caller's (`moved`), shared with the move itself.
     */
    private async deliverOwed(): Promise<void> {
        try {
            const delivered = await this.grants.drain();
            if (delivered.length === 0) return;
            const items = delivered
                .map(d => (d.qty > 1 ? `${this.itemName(d.itemId)} ×${d.qty}` : this.itemName(d.itemId)))
                .join(', ');
            this.notice.set(`${this.notice()} ${this.t('story.grant.arrived', { items })}`.trim());
        } catch (error) {
            this.crashReports.reportRejection('storage/owed-grants')(error);
        }
    }

    private itemName(itemId: string): string {
        return itemNameText(itemId, (key, params) => this.t(key, params));
    }

    private async refresh(): Promise<void> {
        // Rebalance the locked bin first: pre-v1 over-cap saves demote their
        // excess, and freed vault space promotes waiting deliveries.
        await this.save.normalizeStorageOverflow();
        // Once, before the lists, so they do not re-sort under the cursor.
        if (!this.favorites()) await this.loadFavorites();
        const toRow = (entry: { itemId: string; qty: number }) => ({
            itemId: entry.itemId,
            qty: entry.qty,
            stacks: storageCost(entry.itemId, entry.qty),
        });
        this.bag.set(
            (await this.save.getBag()).map(entry => ({
                ...toRow(entry),
                // Sticky and clean copies never share a stack, so the slot
                // cost is the two halves added, not the whole
                stacks:
                    slotsForQty(entry.itemId, entry.qty - entry.stickyQty) +
                    slotsForQty(entry.itemId, entry.stickyQty),
                stickyQty: entry.stickyQty,
            })),
        );
        const stored = await this.save.getStorage();
        this.storage.set(stored.filter(s => s.qty > 0).map(toRow));
        this.locked.set(
            stored
                .filter(s => s.lockedQty > 0)
                .map(s => ({
                    itemId: s.itemId,
                    lockedQty: s.lockedQty,
                })),
        );
        this.usage.set(await this.save.getStorageUsage());
        this.bagCap.set(await this.save.getBagCap());
        await this.refreshEgg();
    }

    /** The stars and their switch. A failed read leaves the stars unread, and the lists come up without them. */
    private async loadFavorites(): Promise<void> {
        try {
            this.keepStarred.set(await this.save.getKeepFavorites());
            this.favorites.set(await this.save.getFavoriteItems());
        } catch (error) {
            this.crashReports.reportRejection('storage/favorites')(error);
        }
    }

    /**
     * The waiting Egg, its arrival stamped first if it has none and the
     * clock is now trusted (doc 91 §2.1), and the trusted instant its day is
     * read against. A failed read leaves the Egg as last read.
     */
    private async refreshEgg(): Promise<void> {
        try {
            await this.eggs.stampArrival();
            this.egg.set(await this.eggs.waiting());
            this.eggNow.set(this.clock.trusted() ? this.clock.now().getTime() : null);
        } catch (error) {
            this.crashReports.reportRejection('storage/egg')(error);
        }
    }

    /**
     * Leave here (doc 91 §3.4): the bag's Egg into the Eggs tab. Only the
     * Egg service moves it, in the order its record needs.
     */
    private async leaveEggHere(): Promise<void> {
        if (this.scope !== 'kangaskhan') return;
        const left = await this.eggs.leaveHere();
        this.notice.set(this.t(left ? 'story.storage.eggs.left' : 'story.storage.eggs.stayed'));
        if (left) this.sync.markDirty({ soon: true });
        await this.refresh();
    }

    /**
     * Hatch (doc 91 §2.3, §4): the hatch dialog hatches the waiting Egg and
     * says what came of it. Then the storage is read again, since the Egg
     * (and its bag row) went, and focus goes to the Eggs tab's words or the
     * bag's grid, which is where the Egg was.
     */
    protected async hatchEgg(): Promise<void> {
        if (this.moving || this.scope !== 'kangaskhan') return;
        this.moving = true;
        try {
            const ref = this.dialog.open<EggHatchDialogComponent, void, EggHatchOutcome | undefined>(
                EggHatchDialogComponent,
                {},
                { prompt: true },
            );
            const outcome = await firstValueFrom(ref.closed, { defaultValue: undefined });
            if (outcome?.kind === 'hatched') this.sync.markDirty({ soon: true });
            await this.refresh();
        } finally {
            this.moving = false;
        }
        if (this.destroyRef.destroyed) return;
        afterNextRender(
            () => this.host.nativeElement.querySelector<HTMLElement>('.eggs-pane [data-lib-focus-target], .eggs-pane .egg-hatch')?.focus(),
            { injector: this.injector },
        );
    }

    /**
     * Take along (doc 91 §3.4): the Eggs tab's Egg into the bag. A bag with
     * no slot offers the make-room panel once, as a withdrawal does. Focus
     * then goes to the tab's words, since the button went with the Egg.
     */
    protected async takeEggAlong(): Promise<void> {
        if (this.moving) return;
        this.moving = true;
        try {
            let taken = await this.eggs.takeAlong();
            if (taken === 'full' && (await this.grants.offerRoomFor(EGG_ITEM_ID, 1, 'storage'))) {
                taken = await this.eggs.takeAlong();
            }
            this.notice.set(
                this.t(taken === 'bag' ? 'story.storage.eggs.took' : taken === 'full' ? this.voice.bagFull : 'story.storage.eggs.empty'),
            );
            if (taken === 'bag') this.sync.markDirty({ soon: true });
            await this.refresh();
        } finally {
            this.moving = false;
        }
        if (this.destroyRef.destroyed) return;
        afterNextRender(
            () => this.host.nativeElement.querySelector<HTMLElement>('.eggs-pane [data-lib-focus-target], .eggs-pane .egg-take')?.focus(),
            { injector: this.injector },
        );
    }
}
