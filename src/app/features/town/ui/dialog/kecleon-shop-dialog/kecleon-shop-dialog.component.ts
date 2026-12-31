import { ChangeDetectionStrategy, Component, ElementRef, afterNextRender, computed, effect, inject, linkedSignal, signal, untracked, viewChild } from '@angular/core';
import { Grid, GridCell, GridCellWidget, GridRow } from '@angular/aria/grid';
import { PmdDialogFrameComponent } from '../../../../../shared/components/dialog/pmd-dialog-frame/pmd-dialog-frame.component';
import { PmdTabStripComponent } from '../../../../../shared/components/dialog/pmd-tab-strip/pmd-tab-strip.component';
import { PmdCursorRailComponent } from '../../../../../shared/components/cursor-list/pmd-cursor-rail.component';
import { PmdIconGridDirective } from '../../../../../shared/components/cursor-list/pmd-icon-grid.directive';
import { PmdHoverDetailDirective } from '../../../../../shared/components/hover-detail/pmd-hover-detail.directive';
import type { PmdHoverDetail, PmdHoverDetailAction } from '../../../../../shared/components/hover-detail/pmd-hover-detail.directive';
import { PmdPointerMediaService } from '../../../../../shared/components/hover-detail/pmd-pointer-media.service';
import { CAMP_WARE_ID, WARES_CATEGORIES, wareKindKey, waresCategory } from '../../../../../shared/config/shops/shop.config';
import type { WaresSeasonId, WaresStockResponse } from '@singularity/pmd-contracts';
import { BALANCE } from '../../../../../shared/config/balance.config';
import type { ShopStockEntry, WaresCategory } from '../../../../../shared/config/shops/shop.config';
import type { ShopKind } from '../../../../../shared/types/records/shop-sales';
import { SHOP_DIALOG } from '../../../../../core/dialogs/shop.dialog';
import type { ShopDialogData } from '../../../../../core/dialogs/shop.dialog';
import { rankForRp } from '../../../../dungeon/lib/progression';
import { bagLimitNote } from '../../../../../shared/lib/items/bag-limit-note';
import { ItemIconComponent } from '../../../../../shared/components/item-icon/item-icon.component';
import { describeItem } from '../../../../../shared/config/item-registry';
import { furnitureSetOf } from '../../../../home/lib/furniture-sets';
import { PortraitLoaderService } from '../../../../../shared/lib/portraits/portrait-loader.service';
import { loadSpeciesPortraitUrl, speciesPortrait } from '../../../../../shared/lib/portraits/species-portrait';
import { LibGameButtonDirective, LibToolTipDirective } from '@singularity/ngx-ui';
import { HudIconComponent } from '../../../../../shared/components/hud-icon/hud-icon.component';
import { EmotePreviewComponent } from '../../../../multiplayer/ui/emote-preview/emote-preview.component';
import { FurniturePictureComponent } from '../../../../../shared/components/item-icon/furniture-picture.component';
import { FlowerPictureComponent } from '../../../../../shared/components/item-icon/flower-picture.component';
import { WornPreviewComponent } from '../../worn-preview/worn-preview.component';
import { UiSettingsService } from '../../../../../core/services/ui-settings/ui-settings.service';
import { PmdItemTileComponent } from '../../../../../shared/components/item-icon/item-tile.component';
import { ITEM_TILE_HEIGHT, ITEM_TILE_MIN_WIDTH, ITEM_TILE_SHORT_HEIGHT } from '../../../../../shared/components/item-icon/item-tile-fit';
import { PmdItemTileFitDirective } from '../../../../../shared/components/item-icon/item-tile-fit.directive';
import { PmdQtyComponent } from '../../../../../shared/components/qty/pmd-qty.component';
import { clampQty } from '../../../../../shared/lib/items/storage-quantity';
import { PmdItemShelfComponent } from '../../../../../shared/components/item-icon/item-shelf.component';
import type { ItemShelfDetail } from '../../../../../shared/components/item-icon/item-shelf.component';
import { OnlineUnavailableComponent } from '../../../../../shared/components/online-unavailable/online-unavailable.component';
import { documentLocale } from '../../../../../shared/lib/util/intl-locale';
import type { PmdRosterEntry } from '../../../../../core/services/database/database.service';
import { tmLearners, tmLearnersCellPhrase, tmLearnersLine, tmMoveOf, type TmLearners } from '../../../lib/tm-learners';
import { ShopCounter, costOf } from './shop-counter';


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
    /** What each copy costs where they are not all one price: the next to trade first. */
    prices?: readonly number[];
    /** The most copies one press trades. Where it is 1, there is no number to choose. */
    most: number;
    /** Stuck copies (doc 30 §1.4), Sell side only. */
    stickyQty: number;
    /** Sold out, or a pile Kecleon will not take. */
    disabled: boolean;
    action: string;
    actionAria: string;
}

// ─── Sudowoodo's day, in words ───

/**
 * The Wares counter's day, in words (#4598): the three lines under the
 * dialog's title while the counter is open.
 *
 * - the server's weekday set ("Monday Items"), from the stock's `weekday`;
 * - the active season's line ("Halloween wares are in, until Oct 31"), only
 *   when the stock carries a season, its end from `season.endsDayKey`;
 * - when the stock changes ("New stock at Tue 2:00 AM"), from
 *   `nextRotationAt`, in the active language and the player's own zone.
 *
 * Pure: the translator, the language and the zone are arguments, so a spec
 * can pin all three. A closed counter has no stock and so no lines; the
 * dialog only asks while it holds one.
 */
export interface WaresDayLines {
    readonly weekday: string;
    /** Null on a day outside every seasonal window. */
    readonly season: string | null;
    readonly nextStock: string;
}

export type WaresTranslate = (key: string, params?: Record<string, string | number>) => string;

/** The key of a weekday set's heading (`story.shop.wares.weekday.monday` …). */
export function waresWeekdayKey(weekday: WaresStockResponse['weekday']): string {
    return `story.shop.wares.weekday.${weekday}`;
}

/** The shelves left beside the packs' own shop: nothing that furnishes a home. */
const BESIDE_PACKS: ReadonlySet<ShopTab> = new Set(['plants', 'workshop', 'ground', 'wardrobe', 'emotes']);

/** The key of a season's line, with an `until` param (`story.shop.wares.season.halloween` …). */
export function waresSeasonLineKey(season: WaresSeasonId): string {
    return `story.shop.wares.season.${season}`;
}

/** The key of a season's name, for a seasonal row (`story.shop.wares.season_name.halloween` …). */
export function waresSeasonNameKey(season: WaresSeasonId): string {
    return `story.shop.wares.season_name.${season}`;
}

export function waresDayLines(
    stock: Pick<WaresStockResponse, 'weekday' | 'season' | 'nextRotationAt'>,
    t: WaresTranslate,
    lang: string,
    timeZone?: string,
): WaresDayLines {
    return {
        weekday: t(waresWeekdayKey(stock.weekday)),
        season: stock.season
            ? t(waresSeasonLineKey(stock.season.id), { until: formatSeasonEnd(stock.season.endsDayKey, lang) })
            : null,
        nextStock: t('story.shop.wares.next_stock', { time: formatNextStock(stock.nextRotationAt, lang, timeZone) }),
    };
}

/**
 * A season's last day, `YYYY-MM-DD`, as a short month and day ("Oct 31").
 * A game day is a label, not an instant, so it is read and written in UTC:
 * the date never moves with the player's zone. A key that is not a date
 * comes back as it is.
 */
export function formatSeasonEnd(dayKey: string, lang: string): string {
    const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dayKey);
    if (!match) return dayKey;
    const date = new Date(Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3])));
    const options: Intl.DateTimeFormatOptions = { month: 'short', day: 'numeric', timeZone: 'UTC' };
    return withLang(lang, locale => new Intl.DateTimeFormat(locale, options).format(date));
}

/**
 * The next rotation as a short weekday and a time, in the player's zone
 * (`timeZone` left out) or the one given. The weekday is there because the
 * rollover is 02:00 in New York: for most players that is a time tomorrow,
 * and for some it is later today.
 */
export function formatNextStock(iso: string, lang: string, timeZone?: string): string {
    const at = new Date(iso);
    if (Number.isNaN(at.getTime())) return iso;
    const options: Intl.DateTimeFormatOptions = {
        weekday: 'short',
        hour: 'numeric',
        minute: '2-digit',
        ...(timeZone ? { timeZone } : {}),
    };
    return withLang(lang, locale => new Intl.DateTimeFormat(locale, options).format(at));
}

/** The active language, or English when the runtime does not know the tag. */
function withLang(lang: string, format: (locale: string) => string): string {
    try {
        return format(lang || 'en');
    } catch {
        return format('en');
    }
}

/** Which counter: green Kecleon's items (default), purple's TMs, the mega stones, or Sudowoodo's Wares (`SHOP_DIALOG`). */
export type KecleonShopDialogData = ShopDialogData;

/**
 * A tab on some counter: the three every counter has, plus the Wares shelves.
 * `'buy'` means "everything for sale here" and only the non-Wares counters
 * use it — the Wares counter's buy side is its ten shelves. `'buyback'` is
 * what the player sold this counter today, offered back at a markup
 * (`shop-buyback.ts`). `'closed'` is
 * the one tab that stands for the shelves the server stocks while Sudowoodo's
 * stall is closed (no stock from api-time): its panel says so, once, and
 * offers Try again. The emotes are never server stock, so they stay on sale.
 */
type ShopTab = 'buy' | 'sell' | 'buyback' | 'closed' | WaresCategory;

/** Each tab's label, as an i18n key (literal keys: `i18n-keys.spec.ts` reads them). */
const TAB_LABEL_KEYS: Readonly<Record<ShopTab, string>> = {
    buy: 'story.shop.tab.buy',
    sell: 'story.shop.tab.sell',
    buyback: 'story.shop.tab.buyback',
    closed: 'story.shop.wares.closed_state.tab',
    seating: 'story.shop.tab.seating',
    tables: 'story.shop.tab.tables',
    storage: 'story.shop.tab.storage',
    'wall-art': 'story.shop.tab.wall-art',
    statues: 'story.shop.tab.statues',
    plants: 'story.shop.tab.plants',
    outdoor: 'story.shop.tab.outdoor',
    rugs: 'story.shop.tab.rugs',
    wallpaper: 'story.shop.tab.wallpaper',
    floor: 'story.shop.tab.floor',
    workshop: 'story.shop.tab.workshop',
    ground: 'story.shop.tab.ground',
    wardrobe: 'story.shop.tab.wardrobe',
    emotes: 'story.shop.tab.emotes',
};

/** Each counter's title, as an i18n key. */
const TITLE_KEYS: Readonly<Record<ShopKind, string>> = {
    items: 'story.shop.title.items',
    tms: 'story.shop.title.tms',
    megas: 'story.shop.title.megas',
    wares: 'story.shop.title.wares',
};

/** What an empty Sell list says, per counter. */
const SELL_EMPTY_KEYS: Readonly<Record<ShopKind, string>> = {
    items: 'story.storage.bagEmpty',
    tms: 'story.shop.sell_empty.tms',
    megas: 'story.shop.sell_empty.megas',
    wares: 'story.shop.sell_empty.wares',
};

/** Sudowoodo, by species id: the closed stall's portrait. */
const WARES_KEEPER_SPECIES = 'sudowoodo';

/**
 * Kecleon Shop (doc 08 §3): seeded daily rotation — same stock for every
 * player — with buy/sell at registry prices against the profile's money.
 * The counter is split like the original game: green Kecleon trades in
 * items, his purple brother in TMs (each side buys back only its wares).
 * The fourth counter, the Wares, is the same component under a different
 * keeper: Sudowoodo (owner 2026-10-13), whose stall stands on the player's
 * own camp beside the west road since the owner's 2026-11-21 playtest; the
 * plot opens it by its key (`SHOP_DIALOG`).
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
 * ## Every cell is an item tile (owner, 2026-11-20)
 *
 * A cell is `PmdItemTileComponent`, the ONE item row this counter shares
 * with Kangaskhan Storage: the art in a 32px box, the name beside it, the
 * price in gold under the name, and the stock (or, on the Sell side, how
 * many you hold) as the badge on the art. Until 2026-11-20 tiles were drawn
 * only when the whole shelf fit on one page of them, and a shelf that would
 * page fell back to bare 44px icons with the price as their badge. The
 * owner asked for storage to read like this counter and for "these types of
 * lists" to be consistent, so both are tiles always, and a long shelf (a
 * full bag on the Sell tab) pages its tiles. `PmdItemTileFitDirective` sizes
 * them off the grid's box (`item-tile-fit.ts`).
 *
 * ## One place for a ware's details: the Buy panel (owner, 2026-11-13)
 *
 * > "we shouldn't repeat the item details twice. we should keep the details
 * > in the Buy panel."
 *
 * A hovered ware used to be described four times at once: its tile's
 * description, a hover card, the footer's info line, and the action menu a
 * click opened over the grid. Now the panel beside the shelf (under it on a
 * tall, narrow screen) is the only one, and it shows the CURSOR's ware. The
 * shelf and the panel are `PmdItemShelfComponent`, the layout Kangaskhan
 * Storage shares since 2026-11-21 (owner: storage "should look like the
 * Kecleon shop"), so the two lists measure the same box:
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
 * Wares used to badge a piece with no art (doc 31 §7, W4: a ✎ marker plus
 * words). Every furniture row has art since `floor_tiles` got its sheet on
 * 2026-11-18, so the badge went with the last placeholder row.
 *
 * ## The Wares' day stock is api-time's (#4598)
 *
 * The furniture rows, the Wardrobe pieces and the Workshop's recipe scrolls
 * come from `WaresStockService.load()`, the server's one list for every
 * player; nothing here rolls them. What the player owns, knows or bought
 * today comes off AFTER that roll (`waresStockShelves`, the sales ledger at
 * refresh index 0). The shelves built from the save (swatches, emotes, the
 * garden, the Workshop's stations, tools and materials, the Ground row) stay
 * the client's, but they are on sale only while the counter is open.
 *
 * - There is no Refresh at the Wares: a device cannot re-roll a list the
 *   server holds every purchase to. Reopening shows the same rows, less what
 *   was sold.
 * - No stock, no shelves: when `load()` comes back closed (offline, refused,
 *   or an answer this build cannot trust), the shelf tabs give way to ONE
 *   tab whose panel says the stall is closed, once, beside Sudowoodo's
 *   portrait, with a Try again that asks api-time afresh
 *   (`WaresStockService.reload`). Nothing is bought, and never from a list
 *   this device made up. The footer says nothing about it (operator
 *   screenshot 2026-11-22: the line was in the body AND the footer, under
 *   fifteen live tabs and a "Page 1 / 1").
 * - On a short screen (`UI_SHORT_SCREEN_QUERY`, a phone held sideways) the
 *   closed panel is one row, the line and Try again, with no portrait, and
 *   the frame body scrolls while it is up (`closedShort`). Stacked and
 *   centered, it was taller than the pane left under the tabs at 844x390,
 *   so it spilled over the strip and Try again was clipped off the bottom
 *   (the Trade Post's empty Market did the same, 2026-11-22). At every size
 *   it centers `safe`: too tall, it overflows downward, never over the tabs.
 * - Sell stays open at a closed stall. Selling reads only the bag and the
 *   registry's sell prices, and writes only the save: nothing about it
 *   needs the day's stock list or api-time. Buy back stays open for the
 *   same reason.
 * - Buy back (ticket #5802): each counter keeps the last five copies the
 *   player sold it that game day, until the next day's restock, and sells
 *   each back for twice what it paid (`shop-buyback.ts`). One cell per
 *   item; a press takes the newest copy back. A paid Refresh is not a
 *   restock and keeps the list.
 * - A row of the server's stock is checked (`check()`) before any Poké
 *   moves, and only an 'ok' grants and books it.
 */
@Component({
    selector: 'app-kecleon-shop-dialog',
    standalone: true,
    changeDetection: ChangeDetectionStrategy.OnPush,
    host: { '[class.beside]': 'beside' },
    imports: [LibToolTipDirective,
        HudIconComponent,
        OnlineUnavailableComponent,
        LibGameButtonDirective,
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
        PmdItemTileComponent,
        PmdItemTileFitDirective,
        PmdItemShelfComponent,
        PmdQtyComponent,
        EmotePreviewComponent,
        WornPreviewComponent,
        FurniturePictureComponent,
        FlowerPictureComponent,
    ],
    template: `
        <app-pmd-dialog-frame [class.many]="sellsMany" [label]="title" [size]="beside ? 'panel' : 'full'" fillBody="rest" [pinRoom]="sellsMany ? TRADE_ROOM : 0" [quietFooter]="beside && !notice()" [scroll]="closedShort() ? 'body' : 'none'">
            <h2 class="title" pmdDialogHeader>{{ title }}</h2>
            <!-- Sudowoodo's day (#4598): the server's weekday set, or
                 the season's line on a seasonal day, and when the stock next
                 changes. Only while the counter is open: a closed stall has
                 no stock to describe. The wrapper stays outside the @if,
                 since a node inside a control-flow block cannot reach the
                 header slot; it is not drawn while it holds nothing. -->
            <div class="wares-day" pmdDialogHeader [class.shown]="waresDay() !== null">
                @if (waresDay(); as day) {
                @if (day.season) {
                <p class="season">{{ day.season }}</p>
                } @else if (day.weekday) {
                <p class="weekday">{{ day.weekday }}</p>
                }
                <p class="next-stock">{{ day.nextStock }}</p>
                }
            </div>
            <p class="money" role="status" pmdDialogHeader>
                {{ t('common_units.money_poke', { amount: money() }) }}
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
                [class.single]="asked && tabs().length < 2"
                pmdDialogHeader
                [overflow]="kind === 'wares' && phone() ? 'scroll' : 'wrap'"
                [tabs]="tabs()"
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
            @for (shelf of tabKeys(); track shelf) { @if (tab() === shelf) {
            <div
                class="pane"
                role="tabpanel"
                [id]="strip.panelId(shelf)"
                [attr.aria-labelledby]="strip.tabId(shelf)">
                @if (shelf === 'closed') {
                <!-- Sudowoodo's stall with no stock to be had: the one
                     place that says so, and the one way to ask again. No
                     grid, so no pager under it. The portrait is
                     decoration (the line names him); with no CDN it is
                     simply left out. -->
                <div class="closed-state" [class.compact]="closedShort()">
                    @if (!closedShort()) { @if (keeperPortrait(); as url) {
                    <img class="closed-portrait" [src]="url" alt="" />
                    } }
                    <!-- The community build has no server to stock the stall:
                         it says so, and there is nothing to try again. -->
                    @if (!online) {
                    <app-online-unavailable class="closed-message" />
                    } @else {
                    <p class="closed-message" role="status">
                        {{ t(retrying() ? 'story.shop.wares.closed_state.retrying' : 'story.shop.wares.closed_state.message') }}
                    </p>
                    <button
                        type="button"
                        libGameBtn
                        class="closed-retry"
                        [attr.aria-busy]="retrying() || null"
                        (click)="retryWares()">
                        {{ t('story.shop.wares.closed_state.retry') }}
                    </button>
                    }
                </div>
                } @else {
                <!-- The shelf and its Buy panel: the ONE item-shelf layout
                     this counter shares with Kangaskhan Storage
                     (app-pmd-item-shelf). The panel is beside the shelf, or
                     under it on a tall, narrow screen, and it always shows
                     the cursor's ware: the one place a ware's details are
                     (owner playtest 2026-11-13). Pressing a cell moves focus
                     onto its button; Escape or B comes back (back). -->
                <app-pmd-item-shelf
                    [class.words-last]="sellsMany"
                    [under]="beside"
                    [detail]="panelDetail()"
                    [shortcutAction]="shortcutAction()"
                    [preview]="selectedHasStage()"
                    (back)="returnToShelf()">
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
                    [appPmdIconGrid]="rows()"
                    [appPmdItemTileFit]="rows().length"
                    [appPmdItemTileMinWidth]="beside ? TILE_BESIDE : TILE_MIN"
                    [appPmdItemTileHeight]="tileHeight"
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
                                 panel changing on the way to it.
                                 The tile is the one item row every item
                                 list shares (appPmdItemTile): the art, the
                                 name beside it and the price in gold under
                                 it, the stock (or how many you hold) as the
                                 badge on the art. What the ware DOES is the
                                 Buy panel's alone. -->
                            <button
                                type="button"
                                class="icon"
                                appPmdItemTile
                                [name]="item.name"
                                [iconId]="hasIcon(item.key) && !isPictured(item.key) ? item.key : null"
                                [glyph]="hasIcon(item.key) || previewFor(item.key) || isEmote(item.key) ? null : glyphFor(item.key)"
                                [qty]="item.showQty ? item.qty : null"
                                [detail]="t('story.shop.grid.price', { price: item.price })"
                                detailTone="price"
                                [mark]="markFor(item)"
                                [flag]="flagFor(item)"
                                [favorite]="starred(item)"
                                [tone]="item.disabled ? 'blocked' : 'plain'"
                                [active]="slot.active"
                                ngGridCellWidget
                                [attr.aria-label]="cellLabel(item)"
                                (iconFailed)="iconFailed($event)"
                                (focus)="point(slot.index)"
                                (click)="openPanel(slot.index)">
                                @if (isPictured(item.key)) {
                                <app-furniture-picture class="art" [itemId]="item.key" (failed)="iconFailed(item.key)" />
                                } @else if (!hasIcon(item.key)) { @if (previewFor(item.key); as preview) {
                                <!-- A Wardrobe piece is its own pixel rows, not a bag icon;
                                     the viewBox's 2px margin keeps an 11px hat off
                                     the art box's edge. -->
                                <svg class="art accessory" aria-hidden="true" focusable="false"
                                    shape-rendering="crispEdges"
                                    [attr.viewBox]="'-2 -2 ' + (preview.w + 4) + ' ' + (preview.h + 4)">
                                    @for (run of preview.runs; track $index) {
                                    <rect [attr.x]="run.x" [attr.y]="run.y" [attr.width]="run.w" height="1"
                                        [attr.fill]="run.fill" />
                                    }
                                </svg>
                                } @else if (isEmote(item.key)) {
                                <!-- An emote is drawn as it will look over
                                     your head (app-emote-preview): never
                                     its bare glyph, never a species
                                     portrait standing in for it. -->
                                <app-emote-preview class="art" [emoteId]="item.key" [speaker]="shownOn()" />
                                } }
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

                <!-- The panel's large icon and its button: projected, so
                     the slot elements stay outside every @if (a node in a
                     control-flow block cannot reach a named slot). -->
                <ng-container ngProjectAs="[pmdShelfArt]">
                    @if (selected(); as row) {
                    @if (hasIcon(row.key)) {
                    <app-item-icon
                        class="art"
                        [itemId]="row.key"
                        (failed)="iconFailed(row.key)" />
                    } @else {
                    {{ glyphFor(row.key) }}
                    }
                    }
                </ng-container>
                <!-- The ware on your own Pokémon: an emote playing the way
                     the square will show it, a wardrobe piece worn in all
                     eight facings. -->
                <ng-container ngProjectAs="[pmdShelfPreview]">
                    @if (selected(); as row) { @if (isEmote(row.key)) {
                    <app-emote-preview
                        class="stage-preview"
                        mode="stage"
                        [play]="playing() === row.key"
                        [emoteId]="row.key"
                        [speaker]="shownOn()" />
                    } @else if (flowerOf(row.key); as flower) {
                    <!-- A seed shows what it grows into. -->
                    <app-flower-picture class="stage-preview furniture" data-testid="seed-preview" [species]="flower.species" [colour]="flower.colour" />
                    } @else if (isPictured(row.key)) {
                    <app-furniture-picture class="stage-preview furniture" [itemId]="row.key" (failed)="iconFailed(row.key)" />
                    } @else if (pieceFor(row.key); as piece) {
                    <app-worn-preview
                        class="stage-preview"
                        [layout]="phone() || beside ? 'rows' : 'compass'"
                        [piece]="piece"
                        [wearer]="shownOn()">
                        @if (previewFor(row.key); as preview) {
                        <svg class="worn-fallback" focusable="false" shape-rendering="crispEdges"
                            [attr.viewBox]="'-2 -2 ' + (preview.w + 4) + ' ' + (preview.h + 4)">
                            @for (run of preview.runs; track $index) {
                            <rect [attr.x]="run.x" [attr.y]="run.y" [attr.width]="run.w" height="1"
                                [attr.fill]="run.fill" />
                            }
                        </svg>
                        }
                    </app-worn-preview>
                    } }
                </ng-container>
                <ng-container ngProjectAs="[pmdShelfActions]">
                    @if (selected(); as row) {
                    <!-- How many, before the button, as in storage and at
                         the Imports. Opening an item still puts focus on
                         the button, so one press is one copy. -->
                    @if (row.most > 1) {
                    <app-pmd-qty
                        stepOnly
                        class="amount"
                        [value]="qty()"
                        (valueChange)="picked.set($event)"
                        [max]="row.most"
                        (keydown)="onAmountKeydown($event)" />
                    }
                    <!-- The buttons go to the next row together. The first
                         keeps the width of its longest label, so a held
                         plus never moves them or the number. -->
                    <div class="trades">
                    <button
                        type="button"
                        libGameBtn variant="secondary" class="action"
                        [disabled]="row.disabled"
                        [attr.data-longest]="actionLabel(row, row.most)"
                        [attr.aria-label]="actionAria(row)"
                        (click)="act(row)">
                        {{ actionLabel(row) }}
                    </button>
                    @if (sellAllCount(row); as count) {
                    <!-- An icon (owner, 2026-12-31): its question says what it is. -->
                    @let sellAll = t('story.shop.action.sell_all_aria', { item: row.name, count, price: number(row.price * count) });
                    <button
                        type="button"
                        libGameBtn variant="secondary" class="action sell-all"
                        data-testid="sell-all"
                        [attr.aria-label]="sellAll"
                        [libTooltip]="sellAll"
                        libTooltipPosition="above"
                        (click)="act(row, true)">
                        <app-hud-icon name="sell-all" />
                    </button>
                    }
                    </div>
                    @if (reduceMotion() && isEmote(row.key)) {
                    <button
                        type="button"
                        libGameBtn variant="secondary" class="action"
                        data-testid="emote-play"
                        [attr.aria-label]="t(playing() === row.key ? 'story.shop.emote.stop_aria' : 'story.shop.emote.play_aria', { name: row.name })"
                        (click)="playing.set(playing() === row.key ? null : row.key)">
                        {{ t(playing() === row.key ? 'story.shop.emote.stop' : 'story.shop.emote.play') }}
                    </button>
                    }
                    }
                </ng-container>
                </app-pmd-item-shelf>
                }
            </div>
            } }

            <div class="footer" pmdDialogFooter>
                <!-- One ROW. Every authored pixel of chrome is a pixel of
                     grid, and at the desktop pane zoom of 3 the dialog only
                     has ~331 of them to spend (doc 29 §6c). No info line:
                     the Buy panel is where a ware's details are. -->
                <!-- Leaving is the frame's X (and B, and Escape). The Mega
                     counter has no Refresh, so it draws no empty row; nor
                     do Sudowoodo's Wares, whose stock is api-time's one list
                     for every player (#4598). -->
                @if (shopRefresh.refreshable(kind) && kind !== 'megas') {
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
                            [libTooltip]="refreshAria()">
                            {{ refreshLabel() }}
                        </button>
                    </div>
                </div>
                }
                @if (notice() || tableNote(); as line) {
                <p class="notice" role="status" data-pmd-foot-line>{{ line }}</p>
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

            /* A phone at the largest sizes: the number, the row of its two
               buttons and the words over them, with one row of tiles above,
               are taller than the screen has left. So the body is as high as they are
               and the column scrolls, rather than the pane's own foot
               covering the item's name. */
            app-pmd-dialog-frame.many {
                --shop-pane: 226px;
                --pmd-frame-fill-body-min: max(calc((100% - var(--pmd-frame-pin-h)) / 2), calc(var(--shop-pane) + 58px));
                --pmd-shelf-panel-max: max(50%, min(var(--shop-pane), calc(100% - 58px)));
            }

            /* A computer: the number and both buttons on one row. */
            @media (min-width: 701px) and (min-height: 501px) {
                app-pmd-dialog-frame.many {
                    --pmd-shelf-panel-w: clamp(180px, 42%, 322px);
                }
            }

            /* Held sideways the pane is beside the tiles. */
            @media (max-height: 500px) and (min-aspect-ratio: 1/1) {
                app-pmd-dialog-frame.many {
                    --pmd-frame-fill-body-min: 184px;
                }
            }

            /* In a panel (ShopDialogData.beside): no window, only what is in it. */
            :host(.beside) {
                display: flex;
                flex: 1 1 auto;
                min-width: 0;
                min-height: 0;
            }

            :host(.beside) .footer:empty {
                display: none;
            }

            /* The shelf and the picture share a panel: one more row of wares. */
            :host(.beside) .stage-preview {
                --stage-height: 96px;
                --worn-height: 96px;
            }

            /* A narrow panel (item-shelf's container): as high as the name and Buy beside it. */
            @container (max-width: 400px) {
                :host(.beside) .stage-preview {
                    --stage-height: 72px;
                    --worn-height: 72px;
                }
            }

            /* A phone held sideways: what the words and Buy leave of the pane. */
            @media (max-height: 500px) and (min-aspect-ratio: 1/1) {
                :host(.beside) .stage-preview {
                    --stage-height: 100%;
                    --worn-height: 100%;
                    height: 100%;
                    min-height: 0;
                }
            }

            :host(.beside) .money {
                flex: 1 1 auto;
            }

            :host(.beside) .tabs {
                flex: 1 0 100%;
            }

            :host(.beside) .title,
            .tabs.single {
                display: none;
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

            /* The day's three lines under the title. Screen space (a CDK
               pane), so real px and a stated unitless line-height: zoom
               re-resolves and re-rounds 'normal' at every used size. They
               wrap as one row, so a phone spends two lines on them at most
               and a desktop one. */
            .wares-day {
                display: none;
            }

            .wares-day.shown {
                display: flex;
                flex-wrap: wrap;
                align-items: baseline;
                column-gap: var(--ui-space-4, 8px);
                row-gap: var(--ui-space-1, 2px);
                margin: var(--ui-space-1, 2px) 0 0;
            }

            .wares-day p {
                margin: 0;
                font-size: max(var(--ui-text-floor, 0px), calc(11px * var(--ui-font-scale, 1)));
                line-height: 1.2;
            }

            .wares-day .weekday {
                color: var(--pmd-gold);
                font-size: calc(13px * var(--ui-font-scale, 1));
            }

            .wares-day .season {
                color: var(--pmd-ok);
            }

            .wares-day .next-stock {
                color: var(--pmd-info);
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

            /* The tabpanel: the item shelf below the strip takes the rest
               of the dialog (app-pmd-item-shelf lays out the shelf and the
               Buy panel). */
            .pane {
                display: flex;
                flex-direction: column;
                flex: 1;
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

            /* The grid's cell is only the tile's wrapper: the tile
               (appPmdItemTile) is a FIXED box the fit directive sizes, and
               the icon grid counts its columns off the drawn cell. So no
               min-width here, which the grid would read as a cell that
               fills. */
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

            /* A Wardrobe piece's pixel preview, projected into the tile's
               art box: it fills that box the way a bag icon does. */
            .art {
                width: 100%;
                height: 100%;
            }

            /* An emote's stage, projected under the Buy panel's name. */
            .stage-preview {
                flex: 1 1 auto;
                min-width: 0;
                --worn-height: 176px;
                --stage-height: 112px;
            }

            /* Two rows of four on a phone, and the shelf keeps its half. */
            @media (max-width: 700px), (max-height: 500px) {
                .stage-preview {
                    --worn-height: 104px;
                }
            }

            .stage-preview.furniture {
                box-sizing: border-box;
                height: var(--stage-height);
                padding: var(--ui-space-2, 4px);
                border: 1px solid rgba(255, 255, 255, 0.2);
                border-radius: var(--ui-radius-sm, 4px);
                background: rgba(255, 255, 255, 0.05);
            }

            .worn-fallback {
                height: 64px;
            }

            /* The Buy panel's button, projected into the shared shelf's
               panel (so styled here, where it is written). */
            .action {
                font-size: max(var(--ui-text-floor, 0px), calc(11px * var(--ui-font-scale, 1)));
                /* Stated: screen space re-resolves AND re-rounds 'normal' at
                   every used font size. */
                line-height: 1;
                padding: var(--ui-space-3) var(--ui-space-5);
            }

            /* What it does with every copy, on one line whatever the number. */
            .trades {
                display: flex;
                gap: var(--ui-space-3);
                min-width: 0;
            }

            .trades .action:not(.sell-all) {
                --lib-game-btn-display: inline-grid;
                gap: 0;
            }

            .trades .action[data-longest]::after {
                content: attr(data-longest);
                height: 0;
                overflow: hidden;
                visibility: hidden;
            }

            /* The game's red, for the one press that empties the pile. Its
               icon and its question say so too: never the color alone. */
            .action.sell-all {
                --hud-icon-size: max(1em, calc(20 * var(--ui-real-px, 1px)));
                flex: 0 0 auto;
                padding: var(--ui-space-3);
                border-color: var(--dhud-hp-low);
                background: color-mix(in srgb, var(--dhud-hp-low) 28%, rgb(12, 18, 38));
                color: var(--dhud-pp-out);
            }

            .amount {
                font-size: calc(13px * var(--ui-font-scale, 1));
                line-height: 1.2;
            }

            /* The closed stall: centered in the pane, the portrait over
               the line over Try again. Screen space (a CDK pane), so real
               px and stated line-heights. */
            .closed-state {
                flex: 1 1 auto;
                display: flex;
                flex-direction: column;
                align-items: center;
                /* Safe: a panel taller than the pane overflows downward
                   rather than up over the tab strip (844x390). */
                justify-content: safe center;
                gap: var(--ui-space-4, 8px);
                padding: var(--ui-space-4, 8px);
                text-align: center;
            }

            /* A short screen: one row, the line then Try again, no
               portrait; its own height, centered by auto margins that fall
               to 0 when there is no room. The frame body scrolls meanwhile
               (closedShort). */
            .closed-state.compact {
                flex: 0 0 auto;
                flex-direction: row;
                flex-wrap: wrap;
                justify-content: center;
                margin-block: auto;
                padding: var(--ui-space-3, 6px) 0;
                text-align: start;
            }

            .closed-state.compact .closed-message {
                flex: 1 1 14em;
            }

            .closed-portrait {
                width: 64px;
                height: 64px;
                image-rendering: pixelated;
                border-radius: 4px;
            }

            .closed-message {
                margin: 0;
                max-width: 32em;
                font-size: max(var(--ui-text-floor, 0px), calc(12px * var(--ui-font-scale, 1)));
                line-height: 1.3;
            }

            .closed-retry {
                font-size: max(var(--ui-text-floor, 0px), calc(12px * var(--ui-font-scale, 1)));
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
                margin: var(--ui-space-2) 0 0;
                font-size: max(var(--ui-text-floor, 0px), calc(11px * var(--ui-font-scale, 1)));
                line-height: 1.2;
                color: var(--pmd-info);
            }
        `,
    ],
})
export class KecleonShopDialogComponent extends ShopCounter {
    static readonly dialogKey = SHOP_DIALOG;
    private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
    private readonly portraits = inject(PortraitLoaderService);

    private readonly media = inject(PmdPointerMediaService);
    /**
     * A phone either way up: the Wares shelves scroll in one row there.
     * Where the Buy panel goes on a phone (under the shelf when it is held
     * upright, compact when it is held sideways) is the shared item shelf's
     * (`PmdItemShelfComponent`).
     */
    protected readonly phone = this.media.phone;
    /**
     * The closed stall on a short screen (a phone held sideways): its panel
     * is one row with no portrait, and the frame body scrolls.
     */
    protected readonly closedShort = computed(
        () => this.media.shortScreen() && this.tab() === 'closed',
    );
    /** The shelves it was opened for; undefined for all of them. */
    protected readonly asked: readonly ShopTab[] | undefined = this.data?.beside ?? this.data?.only;
    /** A window with one shelf in it goes by the shelf's name. */
    protected readonly title = this.t(this.data?.only?.length === 1 ? TAB_LABEL_KEYS[this.data.only[0]] : TITLE_KEYS[this.kind]);

    /** Its shelves are in a panel of the walk-in shop. */
    protected readonly beside = !!this.data?.beside;
    /** On the Workshop's shelf, for a player whose Crafting Table is not out. */
    protected readonly tableNote = computed(() => (this.tab() === 'workshop' && this.tableWaits() ? this.t('packRooms.stay.tableWaits', { act: this.t('packRooms.stay.setUpTable') }) : ''));
    protected readonly reduceMotion = inject(UiSettingsService).reduceMotion;
    /** The emote the player asked to see move, where nothing moves by itself. */
    protected readonly playing = signal<string | null>(null);
    /** An item's name, its number and its two buttons, one under the other: what a phone's fixed footer must leave. */
    protected readonly TRADE_ROOM = 140;
    protected readonly TILE_MIN = ITEM_TILE_MIN_WIDTH;
    protected readonly TILE_BESIDE = 106;
    protected readonly tileHeight = this.beside ? ITEM_TILE_SHORT_HEIGHT : ITEM_TILE_HEIGHT;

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
    private readonly openTabs: readonly { key: ShopTab; label: string }[] =
        this.kind === 'wares'
            ? [...WARES_CATEGORIES.filter(({ key }) => !this.besidePacks || BESIDE_PACKS.has(key)), { key: 'sell' as const }, { key: 'buyback' as const }].filter(({ key }) => this.shows(key)).map(({ key }) => ({
                  key,
                  label: this.t(TAB_LABEL_KEYS[key]),
              }))
            : [
                  { key: 'buy' as const, label: this.t(TAB_LABEL_KEYS.buy) },
                  { key: 'sell' as const, label: this.t(TAB_LABEL_KEYS.sell) },
                  { key: 'buyback' as const, label: this.t(TAB_LABEL_KEYS.buyback) },
              ];

    /**
     * The strip as drawn: `openTabs`, except at a closed Wares stall, where
     * the shelves have nothing to show and are ONE tab whose panel says so
     * (and the emotes, Sell and Buy back, which need no stock).
     */
    protected readonly tabs = computed<readonly { key: ShopTab; label: string }[]>(() =>
        this.counter() === 'closed'
            ? [
                  { key: 'closed', label: this.t(TAB_LABEL_KEYS.closed) },
                  { key: 'emotes', label: this.t(TAB_LABEL_KEYS.emotes) },
                  { key: 'sell', label: this.t(TAB_LABEL_KEYS.sell) },
                  { key: 'buyback', label: this.t(TAB_LABEL_KEYS.buyback) },
              ].filter((entry): entry is { key: ShopTab; label: string } => this.closedShows(entry.key as ShopTab))
            : this.openTabs,
    );

    /** Whether a shelf is one of those this counter was opened for; all of them are, but where only some were asked for. */
    private shows(key: ShopTab): boolean {
        return !this.asked || this.asked.includes(key);
    }

    /** At a closed stall: "closed" stands for the shelves that need its stock, where one of those was asked for. */
    private closedShows(key: ShopTab): boolean {
        return key === 'closed' ? !this.asked || this.openTabs.some(({ key: open }) => open !== 'emotes' && open !== 'sell' && open !== 'buyback') : this.shows(key);
    }

    /** Just the keys, for the loop that rebuilds the pane (see the template). */
    protected readonly tabKeys = computed<readonly ShopTab[]>(() => this.tabs().map(entry => entry.key));
    protected readonly tab = signal<ShopTab>(this.openTabs[0].key);
    /** Try again is asking api-time; a second press joins it. */
    protected readonly retrying = signal(false);
    /** Sudowoodo's face for the closed stall; null until (or unless) the CDN answers. */
    protected readonly keeperPortrait = signal<string | null>(null);
    /** The delivery's item ids with copies left, for the words that say a cell came with it. */
    private readonly freshKeys = computed<ReadonlySet<string>>(
        () => new Set(this.freshStock().filter(row => row.qty > 0).map(row => row.itemKey)),
    );
    /**
     * The Wares counter's day in words: the weekday set, the season's line
     * and when the stock next changes (`waresDayLines` above). Null at a Kecleon
     * counter, while loading and while closed, so none of the three lines
     * is drawn then. The language is the page's (`<html lang>`, which
     * follows the active pack), the zone the player's own.
     */
    protected readonly waresDay = computed<WaresDayLines | null>(() => {
        const stock = this.serverStock();
        if (!stock) return null;
        const lines = waresDayLines(stock, (key, params) => this.t(key, params), documentLocale(this.document));
        // The weekday's set and the season's wares are furniture, which the packs' shop sells.
        return this.besidePacks ? { ...lines, weekday: '', season: null } : lines;
    });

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
    /** The cursor, mirrored out of the grid so the Buy panel can read it. */
    private readonly cursor = signal(0);
    /**
     * How many of the chosen item a press trades (owner 2026-12-31). Another
     * item, another tab and a trade made all put it back to 1.
     */
    protected readonly picked = linkedSignal({ source: () => `${this.tab()} ${this.selected()?.key}`, computation: () => 1 });
    /** The same within what can be traded, which a trade or a sale elsewhere lowers. */
    protected readonly qty = computed(() => clampQty(this.picked(), this.selected()?.most ?? 0));
    /**
     * Kecleon's counters: several at once, and the price on the button.
     * Sudowoodo's shelves sell one at a time here, and many in his quick shop.
     */
    protected readonly sellsMany = this.kind !== 'wares';
    /** An action is still landing: a second press waits for it. */
    private acting = false;

    /** The one icon grid: what it points at is what the Buy panel shows. */
    private readonly grid = viewChild<PmdIconGridDirective<ShopRow>>('grid');

    /**
     * Who of the player's Pokémon can learn each TM on show, by move
     * (`tm-learners.ts`; Discord 12-11, owner-approved 2026-12-19): the
     * tile's ✓, the label's words and the Buy panel's list of names. A move
     * not in the map yet is still being read, and says so.
     */
    protected readonly tmLearners = signal<ReadonlyMap<string, TmLearners>>(new Map());
    /** The roster, read once, on the first TM row: nothing a counter sells changes it. */
    private tmRoster: Promise<readonly PmdRosterEntry[] | null> | null = null;
    /** Species answers already read, so a refreshed shelf reads nothing twice. */
    private readonly learnsetCache = new Map<string, Promise<boolean>>();
    /** Moves whose learners are being read or have been. */
    private readonly tmLearnersAsked = new Set<string>();

    /** The current tab's cells, in the one shape the icon grid renders. */
    protected readonly rows = computed<ShopRow[]>(() => {
        // Nothing is on any tab until the Wares' stock answers. A closed
        // stall still buys back (Sell needs no stock list) and still sells
        // emotes; its other shelves are the one 'closed' tab, with no grid.
        if (this.counter() === 'loading') return [];
        if (this.tab() === 'buyback') {
            return this.buyback().map(row => {
                const name = this.rowName(row.itemId);
                return {
                    key: row.itemId,
                    name,
                    qty: row.qty,
                    showQty: true,
                    price: row.price,
                    prices: row.prices,
                    most: this.sellsMany ? this.mostToBuyBack(row) : 1,
                    stickyQty: 0,
                    action: this.t('story.shop.action.buyback'),
                    disabled: false,
                    actionAria: this.t('story.shop.action.buyback_aria', { item: name, price: row.price }),
                };
            });
        }
        if (this.tab() === 'sell') {
            return this.pricedBag().map(row => {
                const name = this.rowName(row.itemId);
                return {
                    key: row.itemId,
                    name,
                    qty: row.qty,
                    showQty: true,
                    price: row.sellPrice,
                    most: this.sellsMany ? this.mostToSell(row) : 1,
                    stickyQty: row.stickyQty,
                    action: this.t('story.market.action.sell'),
                    disabled: row.qty - row.stickyQty <= 0,
                    actionAria: this.t('story.shop.action.sell_aria', { item: name, price: row.sellPrice }),
                };
            });
        }
        const tab = this.tab();
        if (tab === 'closed' || (this.counter() === 'closed' && tab !== 'emotes')) return [];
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
            prices: this.copyPrices(entry),
            most: this.sellsMany ? this.mostToBuy(entry) : 1,
            stickyQty: 0,
            disabled: entry.qty === 0,
            // The Friend Areas row is a list of camps, each priced on its
            // own: its button opens the list rather than buying anything.
            ...(entry.itemKey === CAMP_WARE_ID
                ? { action: this.t('story.camp.ware.browse'), actionAria: this.t('story.camp.ware.browse_aria', { price: entry.buyPrice }) }
                : {
                      action: this.t('story.market.action.buy'),
                      actionAria: this.t('story.shop.action.buy_aria', { item: name, price: entry.buyPrice }),
                  }),
        };
    }

    /** The tab's own label, for the two places that name the list out loud. */
    private readonly tabLabel = computed(
        () => this.tabs().find(t => t.key === this.tab())?.label ?? this.t('story.shop.tab.stock'),
    );

    protected readonly listLabel = computed(() =>
        this.tab() === 'sell'
            ? this.t('story.shop.list.sell')
            : this.tab() === 'buyback'
              ? this.t('story.shop.list.buyback')
              : this.kind === 'wares'
              ? this.t('story.shop.list.shelf', { shelf: this.tabLabel() })
              : this.t('story.shop.list.stock', { shop: this.title }),
    );

    protected readonly emptyMessage = computed(() => {
        const tab = this.tab();
        if (this.counter() === 'loading') return this.say('story.shop.loading');
        if (tab === 'sell') return this.emptyBagMessage;
        if (tab === 'buyback') return this.say('story.shop.buyback.empty');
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
            return this.say('story.shop.emotes.empty');
        }
        // A roll, but a roll you can own your way through: empty means every
        // piece on today's shelf is already yours.
        if (tab === 'wardrobe') return this.t('story.shop.wardrobe.empty');
        if (this.kind === 'wares') {
            return this.say('story.shop.wares.shelf_empty', { shelf: this.tabLabel().toLocaleLowerCase() });
        }
        return this.t('story.shop.sold_out_today');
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
     * The Buy panel's words for the selected ware, in the shared item
     * shelf's shape: its name for a screen reader, the name, the facts and
     * the description.
     */
    protected readonly panelDetail = computed<ItemShelfDetail | null>(() => {
        const row = this.selected();
        if (!row) return null;
        const detail = { label: this.panelLabel(row), title: row.name };
        if (this.kind !== 'wares' || !this.onShelf()) {
            return {
                ...detail,
                sub: this.cellDetail(row),
                ...this.describe(row.key),
                itemId: row.key,
                kind: this.t(wareKindKey(row.key)),
                note: this.learnerNote(row.key),
            };
        }
        // Sudowoodo's shelves say the name, the price and any reason (owner,
        // 2026-12-21: "too much words describing everything"). The tab has
        // said the kind; only whose face it is, or which set a piece is in and
        // how much of it is owned, needs a line of its own. What
        // a ware does is read out, and drawn only where nothing shows it.
        const reason = this.reasonFor(row);
        const price = this.t('story.shop.grid.price', { price: row.price });
        return {
            ...detail,
            sub: reason ? `${price} · ${reason}` : price,
            ...this.describe(row.key),
            itemId: row.key,
            quiet: !this.needsWords(row.key),
            kind: this.faceOwner(row.key) || this.setOf(row),
            note: this.learnerNote(row.key),
        };
    });

    /**
     * What F / Y does to the selected ware, for the panel's "F on the shelf:
     * Buy" hint; nothing when the action is refused. The hover card used to
     * print this, and without it nothing would say the shortcut exists.
     */
    protected readonly shortcutAction = computed(() => {
        const row = this.selected();
        return row && !row.disabled ? this.counted(row.action, this.qty()) : '';
    });

    constructor() {
        super();
        // Whichever tab is showing, a TM on it gets its learners read.
        effect(() => {
            const moves = this.rows().flatMap(row => tmMoveOf(row.key) ?? []);
            untracked(() => this.readTmLearners(moves));
        });
        if (this.data?.only) this.startOnTheShelf();
        this.openCounter();
    }

    /**
     * A window of some shelves only has no tab to start on when it is one
     * shelf: the keys go to its first ware once it is there, or to Try again.
     */
    private startOnTheShelf(): void {
        const starting = effect(() => {
            const closed = this.counter() === 'closed';
            if (!closed && !this.rows().length) return;
            untracked(() => {
                starting.destroy();
                if (!closed) this.returnToShelf();
                else afterNextRender(() => this.host.nativeElement.querySelector<HTMLElement>('.closed-retry')?.focus(), { injector: this.injector });
            });
        });
    }

    /**
     * Try again at a closed stall: ask api-time afresh, past the cached
     * failure (`WaresStockService.reload`). On an answer the shelves come
     * back and focus goes to the first shelf's tab (its first ware, where
     * there is only one shelf), since the button it was on is gone; on none the panel stays, and says so again.
     */
    protected async retryWares(): Promise<void> {
        if (this.retrying() || this.counter() !== 'closed') return;
        this.retrying.set(true);
        try {
            const answer = await this.waresStock.reload();
            if (this.destroyRef.destroyed) return;
            if (answer.state === 'closed') return;
            await this.reloadWares(answer);
        } finally {
            this.retrying.set(false);
        }
        if (this.destroyRef.destroyed || this.counter() !== 'open') return;
        // The strip of a single shelf is not on show, so its tab cannot have the focus.
        if (this.asked && this.tabs().length < 2) {
            this.returnToShelf();
            return;
        }
        afterNextRender(
            {
                read: () => {
                    this.host.nativeElement.querySelector<HTMLElement>('.tab[aria-selected="true"]')?.focus();
                },
            },
            { injector: this.injector },
        );
    }

    /** The shelves are one tab now; Sell or the emotes, if that is where the player stands, stay. */
    protected override stallClosed(): void {
        if (this.tab() !== 'sell' && this.tab() !== 'emotes') this.switchTab('closed');
        void this.loadKeeperPortrait();
    }

    /** Back from closed: the shelves return, starting at the first. */
    protected override stallOpened(): void {
        if (this.tab() === 'closed') this.switchTab(this.openTabs[0].key);
    }

    /**
     * The F / Y shortcut awaits the window that opens, and stays disabled
     * while it owns input.
     */
    protected override holdPlace(): () => void {
        const returnIndex = this.cursor();
        return () => afterNextRender(() => this.grid()?.restoreCursor(returnIndex), { injector: this.injector });
    }

    /** Best-effort: with no portrait the closed panel is the line and the button. */
    private async loadKeeperPortrait(): Promise<void> {
        if (this.keeperPortrait()) return;
        const url = await loadSpeciesPortraitUrl(this.portraits, speciesPortrait(WARES_KEEPER_SPECIES));
        if (!this.destroyRef.destroyed && url) this.keeperPortrait.set(url);
    }

    /**
     * The corner marker, at most one — a tile's art box has room for one and the
     * WORDS are all in the label and the Buy panel, so which one wins is a
     * question of what a player most needs to see from across the grid.
     * Blocked first (there is no point pricing a sold-out row), then the
     * shortfall, then the sticky mark.
     */
    protected markFor(row: ShopRow): string {
        if (row.disabled) return '✕';
        if (this.short(row)) return '⚠';
        if (row.stickyQty > 0) return '🔒';
        return '';
    }

    /** Buy and Buy back only: the price is more Poké than the profile is carrying. */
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

    /**
     * The tab shows the counter's own wares: not Sell (the bag) and not Buy
     * back (what the player sold today), which say nothing about the day's
     * stock, its season, a delivery or a furniture set.
     */
    private onShelf(): boolean {
        const tab = this.tab();
        return tab !== 'sell' && tab !== 'buyback';
    }

    /** What a cell's count means on this tab: held, kept to buy back, or in stock. */
    private qtyKey(): string {
        const tab = this.tab();
        if (tab === 'sell') return 'story.shop.grid.owned';
        if (tab === 'buyback') return 'story.shop.grid.buyback_qty';
        return 'story.shop.grid.stock';
    }

    /** A starred item of the bag's: it sells one at a time (`favorite-items.ts`). */
    protected starred(row: ShopRow): boolean {
        return this.tab() === 'sell' && this.favorites().has(row.key);
    }

    /** Everything the icon cannot show, for the label and the Buy panel. */
    protected cellDetail(row: ShopRow): string {
        const parts = [this.t('story.shop.grid.price', { price: row.price })];
        if (row.showQty) {
            parts.push(
                this.t(this.qtyKey(), {
                    count: row.qty,
                }),
            );
        }
        // The Sell tab's piles are the bag's, and say how many go to a stack (doc 104 §8).
        const limit = this.tab() === 'sell' ? bagLimitNote(row.key) : null;
        if (limit) parts.push(this.t(limit.key, limit.params));
        // Marker + word, never colour alone (WCAG 1.4.1).
        if (this.starred(row)) parts.push(this.t('story.register.cell.favorite'));
        if (row.stickyQty > 0) parts.push(`${this.stickyMark()} ×${row.stickyQty}`);
        if (this.onShelf() && this.freshKeys().has(row.key)) {
            parts.push(this.t('story.shop.food.row'));
            if (this.sellingDelivery().has(row.key) && this.freshFactor() > 1) {
                parts.push(this.t('story.shop.food.markup', { percent: this.markupPercent() }));
            }
        }
        const season = this.seasonOf(row);
        if (season) parts.push(season);
        const set = this.setOf(row);
        if (set) parts.push(set);
        const reason = this.reasonFor(row);
        if (reason) parts.push(reason);
        return parts.join(' · ');
    }

    /**
     * Which season a Buy-side row belongs to, in words ("Seasonal:
     * Halloween"), or '' for an everyday row. The Sell side never says it:
     * a ware in the bag is the player's, whatever day it was bought on.
     */
    private seasonOf(row: ShopRow): string {
        if (!this.onShelf() || !this.seasonalKeys().has(row.key)) return '';
        const season = this.serverStock()?.season;
        if (!season) return '';
        return this.t('story.shop.wares.seasonal_row', { season: this.t(waresSeasonNameKey(season.id)) });
    }

    /**
     * The furniture set a Buy-side row belongs to and how much of it the
     * player owns ("Woodland Cottage set, 3 of 6 owned"), or '' for a piece
     * in no set (#4820 part 5). In words, in the label and the Buy panel,
     * never a tint. The Sell side does not say it, as with the season.
     */
    private setOf(row: ShopRow): string {
        if (!this.onShelf()) return '';
        const set = furnitureSetOf(row.key);
        if (!set) return '';
        const owned = this.ownedSetPieces();
        return this.t('story.shop.wares.set_progress', {
            set: this.t(set.nameKey),
            owned: set.members.filter(id => owned.has(id)).length,
            total: set.members.length,
        });
    }

    /** The whole cell in words — what a screen reader hears on focus. */
    protected cellLabel(row: ShopRow): string {
        const learners = this.learnerPhrase(row);
        return `${row.name}, ${this.cellDetail(row)}${learners ? `, ${learners}` : ''}`;
    }

    /** A TM's "2 of your Pokémon can learn it" for its cell's label; empty otherwise. */
    private learnerPhrase(row: ShopRow): string {
        const move = tmMoveOf(row.key);
        return move ? tmLearnersCellPhrase(this.tmLearners().get(move), (k, p) => this.t(k, p)) : '';
    }

    /** The tile's ✓: a TM one of your Pokémon can learn and does not know yet. */
    protected flagFor(row: ShopRow): string {
        const move = tmMoveOf(row.key);
        return move && (this.tmLearners().get(move)?.can.length ?? 0) > 0 ? '✓' : '';
    }

    /** The Buy panel's line naming who can learn a TM; undefined for anything else. */
    private learnerNote(key: string): string | undefined {
        const move = tmMoveOf(key);
        return move ? tmLearnersLine(this.tmLearners().get(move), (k, p) => this.t(k, p)) : undefined;
    }

    /**
     * Read who can learn each of `moves` not read yet. The roster is read
     * once; a save that cannot answer leaves the moves "checking" rather
     * than claiming nobody can learn them.
     */
    private readTmLearners(moves: readonly string[]): void {
        const fresh = moves.filter(move => !this.tmLearnersAsked.has(move));
        if (fresh.length === 0) return;
        for (const move of fresh) this.tmLearnersAsked.add(move);
        this.tmRoster ??= this.loadRoster();
        this.tmRoster.then(async roster => {
            if (!roster) return;
            const answers = await Promise.all(
                fresh.map(async move => [move, await tmLearners(move, roster, undefined, this.learnsetCache)] as const),
            );
            const next = new Map(this.tmLearners());
            for (const [move, learners] of answers) next.set(move, learners);
            this.tmLearners.set(next);
        }).catch(this.crashReports.reportRejection('KecleonShop.tmLearners'));
    }

    private async loadRoster(): Promise<readonly PmdRosterEntry[] | null> {
        try {
            return await this.save.getRoster();
        } catch (error) {
            this.crashReports.reportRejection('KecleonShop.tmLearners')(error);
            return null;
        }
    }

    protected panelLabel(row: ShopRow): string {
        return this.t('story.shop.grid.actions-label', { item: row.name });
    }

    /**
     * What the ware does. An emote is not in ITEM_REGISTRY, so `describeItem`
     * has nothing to say about it — the pane says what KIND it is instead,
     * which is the thing a buyer is actually choosing between. Nor is the
     * Ground row: what it sells is the camp you are standing on, and the pane
     * names the one you are standing on now. Only a registry description is
     * English on every page, so only it says so.
     */
    private describe(key: string): Pick<ItemShelfDetail, 'description' | 'descriptionLang' | 'descriptionEnd'> {
        const own = this.describeOwn(key);
        if (own !== null) return { description: own };
        return {
            description: describeItem(key),
            descriptionLang: 'en',
            descriptionEnd: this.pointsToTutor(key) ? this.t('story.shop.tm-tutor.info') : undefined,
        };
    }

    /**
     * Whether a disc's description ends by pointing at Electivire (#6397):
     * the purple counter shows 4 to 6 of the 258 discs a day, so a player
     * after one move would read its absence as "it does not exist". Only on
     * the stock tab (the line is about finding a move, not selling one), and
     * only while his TM page is open. It is the pane's last line, under what
     * the disc's move does and the learners' note (owner 2026-12-29), so it
     * never pushes either out of sight.
     */
    private pointsToTutor(key: string): boolean {
        return (
            BALANCE.tmSupply.tutorEnabled && this.kind === 'tms' && this.tab() === 'buy' && tmMoveOf(key) !== null
        );
    }

    /** The cursor is on a ware the Buy panel shows large: on your Pokémon, or as its model (`[pmdShelfPreview]`). */
    protected readonly selectedHasStage = computed(() => {
        const row = this.selected();
        return !!row && (this.isEmote(row.key) || !!this.pieceFor(row.key) || !!this.flowerOf(row.key) || this.isPictured(row.key));
    });

    /** A Wares row whose picture does not say what it does: a tool, a station, a recipe, land. */
    private needsWords(key: string): boolean {
        const tab = waresCategory(key);
        return tab === 'workshop' || tab === 'ground' || wareKindKey(key) === 'story.shop.kind.gardenTool';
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
                    const action = this.actionButton();
                    if (!action || !this.sellsMany || !this.media.phone()) return action?.focus();
                    // Where the column scrolls, the whole pane comes into
                    // view, its item's name first, and not only the button.
                    action.focus({ preventScroll: true });
                    action.closest('.panel')?.scrollIntoView({ block: 'start' });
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
     *
     * One press is one trade: a held Enter or A does not go on selling, or
     * paying, copy after copy (owner 2026-12-31). It trades as many as How
     * many says; `all` is the Sell tab's other button, every loose copy at
     * once. Two or more ask first (`ShopCounter`), and No keeps the number.
     */
    protected async act(row: ShopRow, all = false): Promise<void> {
        this.dialogs.ignoreHeldConfirm();
        if (this.acting) return;
        // Nothing trades before the stock answers, and nothing is bought at
        // a closed stall but an emote, whichever route the press took.
        // Selling and buying back need no stock list either, so they go on.
        if (this.counter() === 'loading') return;
        if (this.counter() === 'closed' && !this.tabs().some(({ key }) => key === this.tab())) return;
        this.acting = true;
        const fromPanel = this.panelHoldsFocus();
        const count = all ? this.sellAllCount(row) : Math.max(1, this.qty());
        try {
            if (await this.trade(row, count, all)) this.picked.set(1);
        } finally {
            this.acting = false;
            if (fromPanel && !this.destroyRef.destroyed) {
                const now = this.selected();
                if (!now || now.key !== row.key || now.disabled) this.returnToShelf();
                else this.keepPanelFocus();
            }
            if (this.plantingGuideDue) this.offerPlantingGuide();
        }
    }

    /** True when it was made: all `count` of them, or none. */
    private async trade(row: ShopRow, count: number, all: boolean): Promise<boolean> {
        if (this.tab() === 'sell') {
            const bagRow = this.pricedBag().find(r => r.itemId === row.key);
            // Sell all is an icon: its question is headed with its words.
            return !!bagRow && this.sell(bagRow, count, all ? this.t('story.shop.action.sell_all', { count }) : undefined);
        }
        if (this.tab() === 'buyback') {
            const lot = this.buyback().find(r => r.itemId === row.key);
            return !!lot && this.buyBack(lot, count);
        }
        const entry = this.buyable().find(e => e.itemKey === row.key);
        return !!entry && this.buy(entry, count);
    }

    /** Sell all goes with the last pair of an item, and the focus on it to the page: it moves on to the button beside it. */
    private keepPanelFocus(): void {
        afterNextRender({
            read: () => {
                const active = this.document.activeElement;
                if (!active || active === this.document.body) this.actionButton()?.focus();
            },
        }, { injector: this.injector });
    }

    private actionButton(): HTMLElement | null {
        return this.host.nativeElement.querySelector<HTMLElement>('.panel-actions button.action:not([disabled])');
    }

    /** Enter on the number goes on to the button that trades them, as at the Imports. */
    protected onAmountKeydown(event: KeyboardEvent): void {
        if (event.key !== 'Enter' || !(event.target instanceof Element) || event.target.getAttribute('role') !== 'spinbutton') return;
        event.preventDefault();
        this.actionButton()?.focus();
    }

    /** What the press does: "Sell ×3 · 180 Poké". */
    protected actionLabel(row: ShopRow, count = this.qty()): string {
        if (!this.sellsMany || row.disabled) return row.action;
        const price = row.prices ? costOf(row.prices, count) : row.price * count;
        return `${this.counted(row.action, count)} · ${this.t('story.shop.grid.price', { price: this.total(price, count) })}`;
    }

    /** The same words, and what of. */
    protected actionAria(row: ShopRow): string {
        return !this.sellsMany || row.disabled ? row.actionAria : `${this.actionLabel(row)}, ${row.name}`;
    }

    /**
     * Refresh a Kecleon counter's daily rotation, getting a new random roll
     * for today. Costs Poké and is limited to a daily cap
     * (`BALANCE.shopRefresh.maxRefreshesPerDay`). Cost escalates exponentially.
     * The Wares have no Refresh (no button, and `ShopRefreshService` refuses
     * them): their stock is api-time's.
     *
     * The new roll is NOT a restock: `reloadStock` takes off everything this
     * counter sold today in any earlier roll too, so a ware bought out this
     * morning stays bought out if the refresh rolls it again.
     */
    protected async performRefresh(): Promise<void> {
        const count = this.refreshCount();
        const cost = this.nextRefreshCost();

        // Check if refresh is allowed
        if (!this.shopRefresh.canRefresh(this.kind, count)) {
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

    protected readonly emptyBagMessage = this.t(SELL_EMPTY_KEYS[this.kind]);

    /** How many copies Sell all sells: the loose ones, and 0 where Sell already sells the only one, or the item is starred. */
    protected sellAllCount(row: ShopRow): number {
        const loose = row.qty - row.stickyQty;
        return this.tab() === 'sell' && loose > 1 && !this.starred(row) ? loose : 0;
    }

    /** One word for the sticky state, beside the 🔒 marker. */
    protected stickyMark(): string {
        return this.t('story.bag.sticky.marker');
    }
}
