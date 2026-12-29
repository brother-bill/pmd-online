import {
    ChangeDetectionStrategy,
    Component,
    DOCUMENT,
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
import { cropOf } from '../../../../../shared/config/crops.config';
import { packsOn } from '../../../../../shared/config/pack-assets';
import { Grid, GridCell, GridCellWidget, GridRow } from '@angular/aria/grid';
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
import type {
    PmdHoverDetail,
    PmdHoverDetailAction,
} from '../../../../../shared/components/hover-detail/pmd-hover-detail.directive';
import { PmdPointerMediaService } from '../../../../../shared/components/hover-detail/pmd-pointer-media.service';
import {
    SHOP_PRICING,
    TERRAIN_WARE_ID,
    CAMP_WARE_ID,
    WARES_CATEGORIES,
    dailyShopStock,
    emoteShelf,
    foodRestockStock,
    flowerSeedShelf,
    gardenShelf,
    shelfWithDelivery,
    groundShelf,
    WORKSHOP_STATIONS,
    WORKSHOP_TOOLS,
    scrollWareRecipe,
    swatchShelf,
    wardrobeWareAccessory,
    wareKindKey,
    waresCategory,
    waresStockShelves,
    workshopShelf,
} from '../../../../../shared/config/shops/shop.config';
import type { WaresStockShelves } from '../../../../../shared/config/shops/shop.config';
import type { WaresSeasonId, WaresStockResponse } from '@singularity/pmd-contracts';
import { WardrobeOwnershipService } from '../../../../../core/services/wardrobe/wardrobe-ownership.service';
import { wardrobeKey } from '../../../../../shared/config/accessories.config';
import { accessoryPreview } from '../../../../../shared/lib/wardrobe/accessory-preview';
import type { AccessoryPreview } from '../../../../../shared/lib/wardrobe/accessory-preview';
import { BALANCE } from '../../../../../shared/config/balance.config';
import { FriendAreasDialogComponent } from '../friend-areas-dialog/friend-areas-dialog.component';
import type { FriendAreasData } from '../../../../../core/dialogs/friend-areas.dialog';
import { TerrainPickerDialogComponent } from '../../../../home/ui/dialog/terrain-picker-dialog/terrain-picker-dialog.component';
import { View2dOnlyService } from '../../../../home/services/view-2d-only.service';
import { PrizeHomeLoader } from '../../../../home/services/prize-home.lazy';
import { PACK_HOME_MOST } from '../../../../home/view-3d/rooms/pack-home';
import { CRAFTING_TABLE_WARE } from '../../../../../shared/config/crafting-table-piece';
import { CRAFTING_TABLE_ID } from '../../../../../shared/config/furniture-registry';
import { isConvertedFurniture } from '../../../../../shared/config/furniture-old.config';
import type { TerrainPickerData } from '../../../../home/ui/dialog/terrain-picker-dialog/terrain-picker-dialog.component';
import { DialogService } from '../../../../../core/services/dialog/dialog.service';
import { HomeTerrainService } from '../../../../home/services/home-terrain.service';
import { getEmoteDef } from '../../../../../shared/config/emotes/emote-registry';
import { EmoteService } from '../../../../multiplayer/services/emote.service';
import type { ShopStockEntry, WaresCategory } from '../../../../../shared/config/shops/shop.config';
import type { ShopKind } from '../../../../../shared/types/records/shop-sales';
import { SHOP_DIALOG } from '../../../../../core/dialogs/shop.dialog';
import type { ShopDialogData } from '../../../../../core/dialogs/shop.dialog';
import { injectDialogData } from '../../../../../core/services/dialog/dialog-key';
import { CraftingService } from '../../../../../core/services/craft-bench/crafting.service';
import { isFurniturePlaced, ownedCopies } from '../../../../../shared/lib/save-repair/transfer-recovery';
import { rankForRp } from '../../../../dungeon/lib/progression';
import { hasItemIcon } from '../../../../../shared/lib/items/item-icon';
import { craftOutputName } from '../../../../../shared/lib/craft-resolver/craft-output-name';
import { itemNameText } from '../../../../../shared/lib/items/item-name';
import { PAGE_LANGUAGE } from '../../../../../core/services/i18n/page-language';
import { bagLimitNote } from '../../../../../shared/lib/items/bag-limit-note';
import { rowSlotsUsed } from '../../../../../shared/lib/items/item-stacking';
import { ItemIconComponent } from '../../../../../shared/components/item-icon/item-icon.component';
import {
    GARDEN_CAN_IDS,
    WATERING_CAN_ID,
    describeItem,
    getItemDef,
} from '../../../../../shared/config/item-registry';
import { registryItemId } from '../../../../../shared/config/treasure-box.config';
import { unlockedWildRows } from '../../../../../shared/lib/garden/garden';
import { isWateringCan } from '../../../../../shared/lib/garden/garden-tend';
import { PlantingGuideService } from '../../../../home/services/planting-guide.service';
import { compareBySet, furnitureSetOf } from '../../../../home/lib/furniture-sets';
import { FURNITURE_SETS } from '../../../../home/config/furniture-sets.config';
import { CrashReportService } from '../../../../../core/services/crash-report/crash-report.service';
import { TownRecordsService } from '../../../../../core/services/town-ledger/town-records.service';
import { ShopRefreshService } from '../../../services/shop-refresh.service';
import { WaresStockService } from '../../../services/wares-stock.service';
import type { WaresStock } from '../../../services/wares-stock.service';
import {
    recordShopSale,
    shopSalesRecordOf,
    soldThrough,
    withSalesApplied,
} from '../../../services/shop-sales';
import { DailyCycleService } from '../../../../../core/services/daily-cycle/daily-cycle.service';
import {
    foodRestockOf,
    foodRestockPriceFactor,
    withFoodRestockTold,
    withFoodSale,
} from '../../../../../shared/lib/records/food-restock';
import { buybackRows, shopBuybackOf, withBuyback, withSaleToShop } from '../../../../../shared/lib/records/shop-buyback';
import type { ShopBuybackRow } from '../../../../../shared/lib/records/shop-buyback';
import { HAGGLER_DISCOUNT, hagglerActiveFor } from '../../../../dungeon/lib/turn-system/iq-skills';
import { getPMDSpecies } from '../../../../../shared/lib/pokemon-data';
import { ProgressService } from '../../../../../core/services/progress/progress.service';
import { PortraitLoaderService } from '../../../../../shared/lib/portraits/portrait-loader.service';
import { loadSpeciesPortraitUrl, speciesPortrait } from '../../../../../shared/lib/portraits/species-portrait';
import { LibGameButtonDirective, LibGamepadButton, LibToolTipDirective } from '@singularity/ngx-ui';
import { EmotePreviewComponent } from '../../../../multiplayer/ui/emote-preview/emote-preview.component';
import { FurniturePictureComponent } from '../../../../../shared/components/item-icon/furniture-picture.component';
import { FlowerPictureComponent } from '../../../../../shared/components/item-icon/flower-picture.component';
import { FLOWER_ROW_SEED_GENES, flowerColour, flowerSpeciesOf, isFlowerRow, type FlowerColour, type FlowerSpecies } from '../../../../../shared/config/flower-genetics';
import { pictureModelId } from '../../../../../shared/components/item-icon/model-picture.service';
import { WornPreviewComponent } from '../../worn-preview/worn-preview.component';
import type { EmotePreviewSpeaker } from '../../../../multiplayer/ui/emote-preview/emote-preview-art.service';
import { UiSettingsService } from '../../../../../core/services/ui-settings/ui-settings.service';
import { InputDeviceService } from '../../../../../core/services/input/input-device.service';
import { PmdItemTileComponent } from '../../../../../shared/components/item-icon/item-tile.component';
import { ITEM_TILE_HEIGHT, ITEM_TILE_MIN_WIDTH, ITEM_TILE_SHORT_HEIGHT } from '../../../../../shared/components/item-icon/item-tile-fit';
import { PmdItemTileFitDirective } from '../../../../../shared/components/item-icon/item-tile-fit.directive';
import { PmdItemShelfComponent } from '../../../../../shared/components/item-icon/item-shelf.component';
import type { ItemShelfDetail } from '../../../../../shared/components/item-icon/item-shelf.component';
import { OnlineUnavailableComponent } from '../../../../../shared/components/online-unavailable/online-unavailable.component';
import { ONLINE_FEATURES } from '../../../../../shared/lib/http/online-features';
import { SWATCH_FIT_TABLE } from '../../../../../shared/lib/home-layout/swatch-fit.token';
import { documentLocale } from '../../../../../shared/lib/util/intl-locale';
import type { PmdRosterEntry } from '../../../../../core/services/database/database.service';
import {
    tmLearners,
    tmLearnersCellPhrase,
    tmLearnersLine,
    tmMoveOf,
    type TmLearners,
} from '../../../lib/tm-learners';

interface BagRow {
    itemId: string;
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
/** Whether a ware is the old furniture, or the recipe for a piece of it; a garden bed's recipe stays. */
function furnishesTheOldHome(itemKey: string): boolean {
    const made = scrollWareRecipe(itemKey)?.output;
    if (made) return made.kind === 'furniture' && !cropOf(made.id) && !isFlowerRow(made.id);
    return OLD_FURNISHING.has(wareKindKey(itemKey));
}
/** The kinds of ware the packs' shop takes the place of. */
const OLD_FURNISHING: ReadonlySet<string> = new Set(['story.shop.kind.furniture', 'story.shop.kind.wallpaper', 'story.shop.kind.flooring']);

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
        EmotePreviewComponent,
        WornPreviewComponent,
        FurniturePictureComponent,
        FlowerPictureComponent,
    ],
    template: `
        <app-pmd-dialog-frame [label]="title" [size]="beside ? 'panel' : 'full'" fillBody="rest" [quietFooter]="beside && !notice()" [scroll]="closedShort() ? 'body' : 'none'">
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
                [class.single]="beside && tabs().length < 2"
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
                    <button
                        type="button"
                        libGameBtn variant="secondary" class="action"
                        [disabled]="row.disabled"
                        [attr.aria-label]="row.actionAria"
                        (click)="act(row)">
                        {{ row.action }}
                    </button>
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
                @if (notice()) {
                <p class="notice" role="status">{{ notice() }}</p>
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
            :host(.beside) .tabs.single {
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
    static readonly dialogKey = SHOP_DIALOG;

    private readonly data = injectDialogData(SHOP_DIALOG);
    private readonly progress = inject(ProgressService);
    private readonly swatchFit = inject(SWATCH_FIT_TABLE);
    private readonly records = inject(TownRecordsService);
    private readonly emotes = inject(EmoteService);
    private readonly wardrobe = inject(WardrobeOwnershipService);
    private readonly crafting = inject(CraftingService);
    private readonly prizeHome = inject(PrizeHomeLoader);
    private readonly terrains = inject(HomeTerrainService);
    /** 2D-only mode (owner 2026-12-21): the camp is not customizable, so its ground is not for sale. */
    private readonly view2d = inject(View2dOnlyService);
    private readonly dialogs = inject(DialogService);
    private readonly destroyRef = inject(DestroyRef);
    private readonly trans = inject(TranslateService);
    /** Read by `t`, so every name and line follows a language switch. */
    private readonly language = inject(PAGE_LANGUAGE);
    private readonly injector = inject(Injector);
    private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
    private readonly document = inject(DOCUMENT);
    protected readonly shopRefresh = inject(ShopRefreshService);
    private readonly daily = inject(DailyCycleService);
    private readonly waresStock = inject(WaresStockService);
    /** False in the community build: the Wares stall stays closed, and says why. */
    protected readonly online = inject(ONLINE_FEATURES);
    private readonly plantingGuide = inject(PlantingGuideService);
    private readonly crashReports = inject(CrashReportService);
    private readonly portraits = inject(PortraitLoaderService);

    private readonly media = inject(PmdPointerMediaService);
    private readonly inputDevice = inject(InputDeviceService);

    /**
     * Who emotes: the walker the town draws, the leader unless a Town look
     * is picked. The emote shelf sells and previews on THIS Pokémon, because a
     * portrait emote shows its own face and an animation its own body.
     * Null until the save answers (and on a save with no team yet).
     */
    protected readonly leader = signal<(EmotePreviewSpeaker & { name: string }) | null>(null);
    /** The save answered that nobody leads yet (Dev tools on the title screen). */
    private readonly leaderless = signal(false);
    /** Who the previews are drawn on. Buying reads the leader itself, never the stand-in. */
    protected readonly shownOn = computed(() => this.leader() ?? (this.leaderless() ? { species: 'Pikachu', name: 'Pikachu' } : null));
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

    protected readonly kind: ShopKind = this.data?.kind ?? 'items';
    /**
     * Who keeps this counter, by i18n key. The Wares are Sudowoodo's since the
     * owner gave him the shop (2026-10-13; his stall is on the base since 2026-11-21);
     * every other counter is a Kecleon brother. Each line said across the
     * counter names its keeper through this (`say` passes it as `keeper`).
     */
    private readonly keeperKey =
        this.kind === 'wares' ? 'story.shop.keeper.sudowoodo' : 'story.shop.keeper.kecleon';
    protected readonly title = this.t(TITLE_KEYS[this.kind]);

    /** Its shelves are in a panel of the walk-in shop. */
    protected readonly beside = !!this.data?.beside;
    protected readonly reduceMotion = inject(UiSettingsService).reduceMotion;
    /** The emote the player asked to see move, where nothing moves by itself. */
    protected readonly playing = signal<string | null>(null);
    protected readonly TILE_MIN = ITEM_TILE_MIN_WIDTH;
    protected readonly TILE_BESIDE = 106;
    protected readonly tileHeight = this.beside ? ITEM_TILE_SHORT_HEIGHT : ITEM_TILE_HEIGHT;

    /**
     * The furniture is the art packs', sold in the shop the player walks
     * round: this counter keeps what is no furniture, and the old pieces are
     * sold nowhere (owner 2026-12-22).
     */
    private readonly besidePacks = this.kind === 'wares' && packsOn();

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

    /** Whether a shelf is one of those this counter was opened for; all of them are, but in a panel. */
    private shows(key: ShopTab): boolean {
        const { beside } = this.data ?? {};
        return !beside || (beside as readonly ShopTab[]).includes(key);
    }

    /** At a closed stall: "closed" stands for the shelves that need its stock, where one of those was asked for. */
    private closedShows(key: ShopTab): boolean {
        return key === 'closed' ? !this.beside || this.openTabs.some(({ key: open }) => open !== 'emotes' && open !== 'sell' && open !== 'buyback') : this.shows(key);
    }

    /** Just the keys, for the loop that rebuilds the pane (see the template). */
    protected readonly tabKeys = computed<readonly ShopTab[]>(() => this.tabs().map(entry => entry.key));
    protected readonly tab = signal<ShopTab>(this.openTabs[0].key);
    /** Try again is asking api-time; a second press joins it. */
    protected readonly retrying = signal(false);
    /** Sudowoodo's face for the closed stall; null until (or unless) the CDN answers. */
    protected readonly keeperPortrait = signal<string | null>(null);
    protected readonly money = signal(0);
    protected readonly stock = signal<ShopStockEntry[]>([]);
    protected readonly bag = signal<BagRow[]>([]);
    /**
     * The last copies the player sold this counter today, one cell per item,
     * at twice what he paid (`shop-buyback.ts`, ticket #5802). Read with the
     * bag in `refresh`.
     */
    protected readonly buyback = signal<ShopBuybackRow[]>([]);
    /**
     * The game day the Buy back tab is for: `DailyCycleService`'s key at
     * every counter, the Wares included (their stock's day is api-time's,
     * but a sale to the counter is the player's day like any other).
     */
    private buybackDay = '';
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
     * The green counter's delivery after the last dungeon clear
     * (`food-restock.ts`, owner 2026-12-04 and 2026-12-06), less what was
     * bought from it, at its price for today. A ware the day's shelf also
     * carries shares that ware's cell (`shelfWithDelivery`), so one item is
     * never two cells. Empty at every other counter and before the first
     * clear.
     */
    protected readonly freshStock = signal<ShopStockEntry[]>([]);
    /** Which delivery `freshStock` is, so a sale is booked against the shelf on screen. */
    private freshRestock = 0;
    /** The delivery's price against the list price today (`foodRestockPriceFactor`). */
    private readonly freshFactor = signal(1);
    /** The delivery's item ids with copies left, for the words that say a cell came with it. */
    private readonly freshKeys = computed<ReadonlySet<string>>(
        () => new Set(this.freshStock().filter(row => row.qty > 0).map(row => row.itemKey)),
    );
    /** How much over the list price the delivery is today, in whole percent. */
    private markupPercent(): number {
        return Math.round((this.freshFactor() - 1) * 100);
    }
    /** The day's shelf and the delivery, one cell a ware (`shelfWithDelivery`). */
    private readonly shelf = computed(() => shelfWithDelivery(this.stock(), this.freshStock()));
    /** The cells whose next copy is the delivery's, so it is booked in its ledger and its price explained. */
    private readonly sellingDelivery = computed<ReadonlySet<string>>(
        () => new Set(this.shelf().filter(row => row.fromDelivery).map(row => row.itemKey)),
    );
    /**
     * The game day the shelf on screen is for: at a Kecleon counter
     * `DailyCycleService`'s key, so api-time's clock whenever it answers; at
     * the Wares the `dayKey` of api-time's stock. A sale is booked against
     * THIS day and the refresh index below, not whatever the clock says by
     * the time the purchase lands.
     */
    private day = '';
    /**
     * Whether the counter trades. A Kecleon counter always does. The Wares
     * are `'loading'` until api-time's stock answers, then `'open'` with it
     * or `'closed'` without it. Closed means nothing is bought, and the
     * shelves are one tab saying so; Sell still works (see the class doc).
     */
    protected readonly counter = signal<'loading' | 'open' | 'closed'>(
        this.kind === 'wares' ? 'loading' : 'open',
    );
    /** Today's Wares stock as api-time answered it; null at a Kecleon counter or while closed. */
    private readonly serverStock = signal<WaresStockResponse | null>(null);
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

    /**
     * The ids of the day's seasonal rows, for the words that say a row is
     * the season's (its cell label and the Buy panel's sub line). Empty on
     * a day with no season.
     */
    private readonly seasonalKeys = computed<ReadonlySet<string>>(() => {
        const stock = this.serverStock();
        if (!stock?.season) return new Set();
        return new Set(stock.rows.filter(row => row.seasonal).map(row => row.itemKey));
    });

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
    /**
     * A watering can was just bought: once the press has put focus back
     * where it belongs, the planting guide may stack over the counter
     * (`PlantingGuideService.maybeShow`, #4607), and closing it returns there.
     */
    private plantingGuideDue = false;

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

    protected t(key: string, params?: Record<string, string | number>): string {
        this.language();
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
     * always the whole catalogue this save has EARNED by clearing dungeons,
     * less what the fit table does not offer (#4727). An owned swatch the
     * table hides still sells back here: the Sell list reads the bag.
     */
    protected readonly swatches = computed(() =>
        this.kind === 'wares' ? swatchShelf(this.progress.clearedIds(), this.swatchFit) : [],
    );

    /**
     * The emote shelf (doc 23 §11.4): the whole catalogue minus what you
     * already own, never a daily roll. Reads the service's `owned` signal,
     * so a purchase takes its own row off the shelf without a refresh.
     */
    protected readonly emoteRows = computed(() =>
        this.kind === 'wares' ? emoteShelf(this.emotes.ownedBy(this.leader())) : [],
    );

    /**
     * api-time's stock as shelf entries, less the Wardrobe pieces this player
     * owns and the recipes they know. Off the ownership service's `owned` and
     * the crafting service's `known` signals, so a purchase takes its own row
     * off with no reload. Null until the stock answers (and while closed).
     */
    private readonly serverShelves = computed<WaresStockShelves | null>(() => {
        const stock = this.serverStock();
        if (!stock) return null;
        return waresStockShelves(stock.rows, {
            ownedAccessories: this.wardrobe.owned(),
            knownRecipes: this.crafting.known(),
        });
    });

    /** The Wardrobe shelf (2026-10-04): the server's pieces for today, less what this player owns. */
    protected readonly wardrobeRows = computed(() => this.serverShelves()?.wardrobe ?? []);

    /**
     * Haggler IQ (doc 16): `HAGGLER_DISCOUNT` (0.2) while the team leader
     * has it unlocked. It reaches the day's STOCK (a Kecleon counter's roll,
     * the Mega counter, the Wares furniture from api-time) and the Sell tab,
     * here at the square only: the rows built from the save (swatches, the
     * garden, the workshop, the Wardrobe, emotes, the ground) keep their
     * list price, and a dungeon Kecleon stall has no Haggler term at all
     * (`kecleon-shop.config.ts`). `economy-claims.spec.ts` pins both.
     */
    private readonly hagglerDiscount = signal(0);
    /** Stock with the Haggler buy discount applied (what buy() charges): rounded, at least 1 Poké. */
    protected readonly pricedStock = computed(() =>
        this.shelf().map(e => ({
            ...e,
            buyPrice: Math.max(1, Math.round(e.buyPrice * (1 - this.hagglerDiscount()))),
        })),
    );
    /**
     * The day's cells as the Wares shelves them: grouped by furniture set,
     * in the sets table's order, then by name, with the pieces in no set
     * after (#4820 part 5). A tab filters this list, so every furniture
     * shelf comes out in that order. Only the day's roll is sorted: the
     * rows built from the save (swatches, the garden, the workshop) keep
     * their own order after it. The other counters keep the stock's.
     */
    private readonly shelvedStock = computed(() => {
        const stock = this.pricedStock();
        if (this.kind !== 'wares') return stock;
        const lang = documentLocale(this.document);
        return [...stock].sort(
            (a, b) =>
                compareBySet(a.itemKey, b.itemKey) ||
                this.rowName(a.itemKey).localeCompare(this.rowName(b.itemKey), lang),
        );
    });

    /**
     * The set members this player owns, one copy or more: in the bag, in
     * the storeroom or placed at home (a placed piece is still theirs).
     * Read with the bag in `refresh`, so a purchase moves the count.
     */
    private readonly ownedSetPieces = signal<ReadonlySet<string>>(new Set());

    /** Bag rows with the Haggler sell bonus applied (what sell() pays): the registry's sell price × 1.2, rounded. */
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
     * until you own them and the bulk materials, all built from the save,
     * then the server's recipe scrolls for today that you do not know yet
     * (`serverShelves`, so a scroll bought takes its own row off).
     */
    protected readonly workshop = computed<ShopStockEntry[]>(() => {
        const owned = this.workshopOwned();
        const server = this.serverShelves();
        if (this.kind !== 'wares' || !owned || !server) return [];
        return [
            ...workshopShelf({ ownedStations: owned.stations, ownedTools: owned.tools }),
            ...server.scrolls,
        ];
    });

    /**
     * The Ground shelf (doc 33 §3, W5a): one row, always in stock, no roll.
     * Wares only — the other three brothers do not sell land.
     */
    protected readonly ground = computed<ShopStockEntry[]>(() =>
        this.kind !== 'wares' ? []
            // No Change of Ground in 2D-only mode: that camp is always the default one.
            : this.view2d.camp() ? groundShelf().filter(entry => entry.itemKey !== TERRAIN_WARE_ID)
                : groundShelf(),
    );

    /**
     * Everything this counter will sell today, before the tab filter: the
     * day's stock plus — at the Wares counter — the shelves built from the
     * save, the swatch shelf among them, which are not a roll at all. One
     * list, so a tab is a FILTER rather than a third source, and `act()` has
     * one place to look a cell's id up.
     */
    protected readonly buyable = computed<ShopStockEntry[]>(() => [
        ...this.shelvedStock(),
        ...this.swatches(),
        ...this.garden(),
        ...flowerSeedShelf(this.serverStock()?.dayKey ?? ''),
        ...this.workshop(),
        ...this.wardrobeRows(),
        ...this.emoteRows(),
        ...this.ground(),
    ].filter(({ itemKey }) => !this.besidePacks || !furnishesTheOldHome(itemKey)));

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
        return row && !row.disabled ? row.action : '';
    });

    constructor() {
        // Whichever tab is showing, a TM on it gets its learners read.
        effect(() => {
            const moves = this.rows().flatMap(row => tmMoveOf(row.key) ?? []);
            untracked(() => this.readTmLearners(moves));
        });
        if (this.kind === 'wares') {
            // api-time's day stock: no rank term, one list for everyone.
            void this.reloadWares();
        } else {
            // Stock SIZE scales with team rank tier (doc 08 §3), never its prices
            this.save
                .getProfile()
                .then(profile => this.reloadStock(rankForRp(profile.rankPoints).tier))
                .catch(this.crashReports.reportRejection('KecleonShop.stock'));
        }
        // Haggler IQ (doc 16): the team leader's skill sets the counter's mood
        this.save.getTownLook().then(({ leader, look }) => {
            if (look) {
                const { id, species, shiny, arrivedAs, forme, moves } = look;
                const name = arrivedAs?.name ?? getPMDSpecies(species)?.name ?? species;
                // A Spinda previews its own spots (`spotSeedOf`).
                this.leader.set({ id, spotSeed: look.spotSeed ?? null, species, shiny, arrivedAs, forme, moves, look: look.look, name });
            }
            this.leaderless.set(!look);
            if (!leader) return;
            const eggGroups = getPMDSpecies(leader.species)?.eggGroups ?? [];
            // Switched off at the team desk, it haggles no more than in a dungeon.
            if (hagglerActiveFor(leader.iq, leader.dexNo, eggGroups, leader.iqSkillsOff)) {
                this.hagglerDiscount.set(HAGGLER_DISCOUNT);
                // A closed stall's line stays the one the notice says.
                if (this.counter() !== 'closed') {
                    this.notice.set(this.say('story.shop.haggler'));
                }
            }
        }).catch(this.crashReports.reportRejection('KecleonShop.leader'));
        void this.refresh();
    }

    /**
     * A Kecleon counter's day roll, less what this counter has already sold
     * today.
     *
     * The roll alone is a pure function of the day, so re-rolling it on every
     * open handed back the full quantities: close the dialog, reopen it, and
     * the counter had restocked (owner playtest, 2026-09-27). The sales
     * ledger in the town records (`shop-sales.ts`) is what makes a purchase
     * stick, across a reopen, a refresh and a cloud restore alike.
     */
    private async reloadStock(rankTier: number): Promise<void> {
        const kind = this.kind;
        if (kind === 'wares') return this.reloadWares();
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
        const count = this.shopRefresh.getRefreshCountToday(refreshRec, kind, dayKey);
        this.day = dayKey;
        this.refreshCount.set(count);
        this.nextRefreshCost.set(this.shopRefresh.getCostForNextRefresh(count));
        const dayStock = dailyShopStock(dayKey, rankTier, kind, count);
        this.stock.set(withSalesApplied(dayStock, soldThrough(salesRec, dayKey, kind, count)));
        if (kind === 'items') this.loadFoodDelivery(refreshRec, dayKey);
        this.stockLoaded.set(true);
    }

    /**
     * The delivery after the last clear, on the green counter's shelf beside
     * the day's roll. The first time the counter shows a delivery, Kecleon
     * says what it brought, and that it costs more when it is not the day's
     * first, and the record remembers he said it.
     */
    private loadFoodDelivery(refreshRec: unknown, dayKey: string): void {
        const food = foodRestockOf(refreshRec);
        if (!food) {
            this.freshRestock = 0;
            this.freshFactor.set(1);
            this.freshStock.set([]);
            return;
        }
        const factor = foodRestockPriceFactor(food, dayKey, BALANCE.shopFoodRestock.priceStep);
        const delivered = foodRestockStock(factor);
        this.freshRestock = food.restock;
        this.freshFactor.set(factor);
        this.freshStock.set(withSalesApplied(delivered, food.sold));
        if (food.told || delivered.length === 0) return;
        const items = new Intl.ListFormat(documentLocale(this.document), {
            type: 'conjunction',
        }).format(delivered.map(row => this.rowName(row.itemKey)));
        this.notice.set(
            factor > 1
                ? this.say('story.shop.food.deliveredMarkup', { items, percent: this.markupPercent() })
                : this.say('story.shop.food.delivered', { items }),
        );
        const restock = food.restock;
        this.save
            .mutateTownRecords(current => {
                const before = foodRestockOf(current.shopRefreshes);
                const told = withFoodRestockTold(before, restock);
                if (!current.shopRefreshes || !told || told === before) return { patch: {}, result: undefined };
                return { patch: { shopRefreshes: { ...current.shopRefreshes, food: told } }, result: undefined };
            })
            .catch(this.crashReports.reportRejection('KecleonShop.foodTold'));
    }

    /**
     * Sudowoodo's day: api-time's stock, less what this counter sold on that
     * stock's day (always refresh index 0: the Wares never refresh), or the
     * whole counter closed when there is no stock to be had. Never rolled
     * here, and never a list from before when `load()` says closed.
     */
    private async reloadWares(given?: WaresStock): Promise<void> {
        const answer = given ?? (await this.waresStock.load());
        if (this.destroyRef.destroyed) return;
        if (answer.state === 'closed') {
            this.serverStock.set(null);
            this.stock.set([]);
            this.counter.set('closed');
            // The shelves are one tab now; Sell or the emotes, if that is
            // where the player stands, stay. The closed panel is the ONE place that says it,
            // so the footer drops any line from before.
            if (this.tab() !== 'sell' && this.tab() !== 'emotes') this.switchTab('closed');
            this.notice.set('');
            this.stockLoaded.set(true);
            void this.loadKeeperPortrait();
            return;
        }
        const { stock } = answer;
        let salesRec = undefined;
        try {
            salesRec = shopSalesRecordOf((await this.save.getTownRecords())?.shopSales);
        } catch {
            // getTownRecords might not be available in test context; use defaults
        }
        if (this.destroyRef.destroyed) return;
        const { furniture } = waresStockShelves(stock.rows, {
            ownedAccessories: new Set(),
            knownRecipes: new Set(),
        });
        this.day = stock.dayKey;
        this.refreshCount.set(0);
        this.stock.set(withSalesApplied(furniture, soldThrough(salesRec, stock.dayKey, 'wares', 0)));
        this.serverStock.set(stock);
        this.counter.set('open');
        // Back from closed: the shelves return, starting at the first.
        if (this.tab() === 'closed') this.switchTab(this.openTabs[0].key);
        this.stockLoaded.set(true);
    }

    /**
     * Try again at a closed stall: ask api-time afresh, past the cached
     * failure (`WaresStockService.reload`). On an answer the shelves come
     * back and focus goes to the first shelf's tab, since the button it was
     * on is gone; on none the panel stays, and says so again.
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
        afterNextRender(
            {
                read: () => {
                    this.host.nativeElement.querySelector<HTMLElement>('.tab[aria-selected="true"]')?.focus();
                },
            },
            { injector: this.injector },
        );
    }

    /** Best-effort: with no portrait the closed panel is the line and the button. */
    private async loadKeeperPortrait(): Promise<void> {
        if (this.keeperPortrait()) return;
        const url = await loadSpeciesPortraitUrl(this.portraits, speciesPortrait(WARES_KEEPER_SPECIES));
        if (!this.destroyRef.destroyed && url) this.keeperPortrait.set(url);
    }

    /**
     * Whether api-time still sells this row of its stock at its list price
     * (`WaresStockService.check`), asked before any Poké moves. Only `'ok'`
     * sells. A row the save built (a swatch, an emote, a station) is not the
     * server's and needs no check. Says why on every refusal:
     *
     * - `'stale-day'`: the stock rotated under the open dialog, so it is
     *   reloaded and the notice says it changed;
     * - `'unreachable'`: the closed stall's line;
     * - any other code: a line naming it.
     */
    private async serverAllows(entry: ShopStockEntry): Promise<boolean> {
        const stock = this.serverStock();
        const row = stock?.rows.find(candidate => candidate.itemKey === entry.itemKey);
        if (!stock || !row) return true;
        // Short of Poké is the keeper's own refusal, and asks nothing of api-time.
        if (entry.buyPrice > this.money()) {
            this.notice.set(this.say('story.shop.refresh.short'));
            return false;
        }
        const verdict = await this.waresStock.check({
            dayKey: stock.dayKey,
            itemKey: row.itemKey,
            qty: 1,
            // The list price, before any Haggler discount (the contract's rule).
            buyPrice: row.buyPrice,
        });
        if (verdict === 'ok') return true;
        if (this.destroyRef.destroyed) return false;
        if (verdict === 'stale-day') {
            await this.reloadWares();
            if (this.counter() === 'open') this.notice.set(this.t('story.shop.wares.changed'));
            return false;
        }
        this.notice.set(
            verdict === 'unreachable'
                ? this.t('story.shop.wares.closed')
                : this.t('story.shop.wares.refused', { code: verdict }),
        );
        return false;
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
        const def = this.pieceFor(key);
        return def ? accessoryPreview(def) : null;
    }

    protected pieceFor(key: string) {
        return wardrobeWareAccessory(key);
    }

    protected glyphFor(key: string): string {
        if (key === TERRAIN_WARE_ID) return '⛰';
        if (key === CAMP_WARE_ID) return '🏕';
        if (scrollWareRecipe(key)) return '📜';
        return getEmoteDef(key)?.glyph ?? '?';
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

    /** The counter's own words for a ware the item registry does not describe; null for a registry item. */
    private describeOwn(key: string): string | null {
        if (getEmoteDef(key)) return this.describeEmote(key);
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
        return scrollWareRecipe(key) ? this.t('story.shop.workshop.scroll.info') : null;
    }

    /**
     * Whether a disc's description ends by pointing at Electivire (#6397):
     * the purple counter shows 4 to 6 of the 258 discs a day, so a player
     * after one move would read its absence as "it does not exist". Only on
     * the stock tab (the line is about finding a move, not selling one), and
     * only while his TM page is open. It rides on the description, above the
     * learners' note (#7058), so the panel's two lines never share one.
     */
    private pointsToTutor(key: string): boolean {
        return (
            BALANCE.tmSupply.tutorEnabled && this.kind === 'tms' && this.tab() === 'buy' && tmMoveOf(key) !== null
        );
    }

    protected isEmote(key: string): boolean {
        return !!getEmoteDef(key);
    }

    /** Sudowoodo's furniture is shown as it stands in the 3D home, never its 2D sprite (owner, 2026-12-21). */
    protected isPictured(key: string): boolean {
        return this.kind === 'wares' && !this.brokenIcons().has(key) && pictureModelId(key) !== null;
    }

    /** The flower a bed of seeds grows into, in the color it blooms (owner, 2026-12-24); null for any other ware. */
    protected flowerOf(key: string): { readonly species: FlowerSpecies; readonly colour: FlowerColour } | null {
        const species = flowerSpeciesOf(key), genes = FLOWER_ROW_SEED_GENES[key];
        return species && genes ? { species, colour: flowerColour(species, genes) } : null;
    }

    /** The cursor is on a ware the Buy panel shows large: on your Pokémon, or as its model (`[pmdShelfPreview]`). */
    protected readonly selectedHasStage = computed(() => {
        const row = this.selected();
        return !!row && (this.isEmote(row.key) || !!this.pieceFor(row.key) || !!this.flowerOf(row.key) || this.isPictured(row.key));
    });

    /** "Pikachu's face" for a face emote, which is sold per Pokémon; nothing for any other ware. */
    private faceOwner(key: string): string | undefined {
        const leader = this.leader();
        return leader && getEmoteDef(key)?.kind === 'portrait'
            ? this.t('story.shop.emote.face', { species: leader.name })
            : undefined;
    }

    /** A Wares row whose picture does not say what it does: a tool, a station, a recipe, land. */
    private needsWords(key: string): boolean {
        const tab = waresCategory(key);
        return tab === 'workshop' || tab === 'ground' || wareKindKey(key) === 'story.shop.kind.gardenTool';
    }

    /**
     * What an emote purchase IS, in words (owner playtest 2026-11-21): what
     * your Pokémon will show, then that it is kept and where it is used.
     * Says the same thing the stage preview shows, so a player who cannot
     * see the preview is told everything it says.
     */
    private describeEmote(key: string): string {
        const def = getEmoteDef(key)!;
        const leader = this.leader();
        const who = leader
            ? this.t('story.shop.emote.who', { species: leader.name })
            : this.t('story.shop.emote.whoAny');
        const params = { who, emote: this.t(def.nameKey), glyph: def.glyph };
        const what =
            def.kind === 'portrait'
                ? this.t('story.shop.emote.portrait', params)
                : def.kind === 'anim'
                  ? this.t('story.shop.emote.anim', params)
                  : this.t(def.sheet ? 'story.shop.emote.emojiMark' : 'story.shop.emote.emoji', params);
        // The wheel opens on V or a held LB (the touch deck's L pill is the
        // same LB action), whatever the bindings: it is the wheel's own key.
        const lb = this.inputDevice.padGlyph(LibGamepadButton.LB);
        const keyName = this.inputDevice.choose('V', lb, lb);
        return `${what} ${this.t('story.shop.emote.use', { key: keyName })}`;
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
        // Nothing trades before the stock answers, and nothing is bought at
        // a closed stall but an emote, whichever route the press took.
        // Selling and buying back need no stock list either, so they go on.
        if (this.counter() === 'loading') return;
        if (this.counter() === 'closed' && !this.tabs().some(({ key }) => key === this.tab())) return;
        this.acting = true;
        const fromPanel = this.panelHoldsFocus();
        try {
            if (this.tab() === 'sell') {
                const bagRow = this.pricedBag().find(r => r.itemId === row.key);
                if (bagRow) await this.sell(bagRow);
                return;
            }
            if (this.tab() === 'buyback') {
                const lot = this.buyback().find(r => r.itemId === row.key);
                if (lot) await this.buyBack(lot);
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
            if (this.plantingGuideDue) this.offerPlantingGuide();
        }
    }

    /**
     * The guide opens after the next render, behind `returnToShelf`'s focus
     * move, so the CDK remembers the shelf cell as the place to send focus
     * back to rather than a panel button the purchase just took away.
     */
    private offerPlantingGuide(): void {
        this.plantingGuideDue = false;
        if (this.destroyRef.destroyed) return;
        afterNextRender(
            () => {
                if (this.destroyRef.destroyed) return;
                this.plantingGuide.maybeShow().catch(this.crashReports.reportRejection('KecleonShop.plantingGuide'));
            },
            { injector: this.injector },
        );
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
            if (!this.view2d.camp()) await this.buyGround();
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
        // Nor is the Crafting Table where homes are of the packs' pieces: it
        // goes home, to the list the rooms and the yard are furnished from.
        if (entry.itemKey === CRAFTING_TABLE_ID && isConvertedFurniture(entry.itemKey)) {
            await this.buyTable(entry);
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
        // A furniture row is the server's stock: asked before the till.
        if (!(await this.serverAllows(entry))) return;
        const paid = await this.save.spendMoney(entry.buyPrice);
        if (!paid) {
            this.notice.set(this.say('story.shop.refresh.short'));
            return;
        }
        const sent = await this.handOver(entry.itemKey, bundle);
        if (isWateringCan(entry.itemKey)) this.plantingGuideDue = true;
        // Only the day's STOCK is ledgered (a Kecleon roll, or the Wares'
        // furniture from api-time). The garden, workshop, swatch, emote and
        // ground shelves are not stock — each takes itself off the shelf by
        // what the player owns — so a sale there has nothing to book.
        // The delivery has a ledger of its own (`food-restock.ts`): it
        // follows clears, not the day. A ware on both shelves is one cell
        // that sells the day's copies first (`shelfWithDelivery`), so the
        // cell says which ledger this copy belongs to.
        if (this.sellingDelivery().has(entry.itemKey)) {
            await this.bookFoodSale(entry.itemKey);
            this.freshStock.update(rows =>
                rows.map(r => (r.itemKey === entry.itemKey ? { ...r, qty: r.qty - 1 } : r)),
            );
        } else {
            if (this.stock().some(r => r.itemKey === entry.itemKey)) {
                await this.bookSale(entry.itemKey);
            }
            this.stock.update(rows =>
                rows.map(r => (r.itemKey === entry.itemKey ? { ...r, qty: r.qty - 1 } : r)),
            );
        }
        const item = this.rowName(entry.itemKey);
        const bought = bundle > 1
            ? this.t('story.shop.notice.bought_bundle', { item, count: bundle })
            : this.t('story.shop.notice.bought', { item });
        this.notice.set(sent ? `${bought} ${sent}` : bought);
        await this.refresh();
    }

    /** The Crafting Table, home at once. One that is owned already, in another tab say, is not sold again. */
    private async buyTable(entry: ShopStockEntry): Promise<void> {
        const item = this.rowName(entry.itemKey);
        if (await this.prizeHome.hasTable()) {
            await this.refresh();
            return;
        }
        const done = await this.prizeHome.buyPiece(CRAFTING_TABLE_WARE, entry.buyPrice);
        if (done === 'short') this.notice.set(this.say('story.shop.refresh.short'));
        else if (done === 'full') this.notice.set(this.t('packRooms.wares.whyNot.full', { most: PACK_HOME_MOST.wares.toLocaleString(documentLocale(this.document)) }));
        else {
            this.notice.set(this.t('story.shop.notice.bought_home', { item }));
            await this.refresh();
        }
    }

    /**
     * What was paid for, to the player. A handful of a throwing item may be more
     * than a nearly full bag has room for: with bag limits on the rest goes to
     * storage, and the answer is the sentence that says so (doc 104 §7), or ''
     * when it is all in the bag.
     */
    private async handOver(itemId: string, qty: number): Promise<string> {
        if (!BALANCE.bagLimits.enabled) {
            await this.save.addToBag(itemId, qty);
            return '';
        }
        const { toStorage, locked } = await this.save.deliverToBag(itemId, qty);
        if (toStorage === 0) return '';
        const sent = this.t('story.shop.notice.to_storage', { count: toStorage });
        return locked > 0 ? `${sent} ${this.t('story.bag.limit.locked', { count: locked })}` : sent;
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

    /** One copy out of the food delivery on screen, in its own ledger. */
    private async bookFoodSale(itemKey: string): Promise<void> {
        const restock = this.freshRestock;
        await this.save.mutateTownRecords(current => {
            const before = foodRestockOf(current.shopRefreshes);
            const food = withFoodSale(before, restock, itemKey);
            if (!current.shopRefreshes || !food || food === before) return { patch: {}, result: undefined };
            return { patch: { shopRefreshes: { ...current.shopRefreshes, food } }, result: undefined };
        });
    }

    /**
     * Buy an emote. Same wallet, different grant: `spendMoney` first (so a
     * player who is short is never granted), then `EmoteService` records it
     * and drops it on the first free wheel slot — a purchase that then needs
     * a second trip to an arranging panel before it does anything reads as
     * broken.
     */
    private async buyEmote(entry: ShopStockEntry): Promise<void> {
        // A face is for whoever is on the stage: held, so a slow wallet
        // cannot give it to someone else.
        const buyer = this.leader();
        if (this.emotes.ownedBy(buyer).has(entry.itemKey)) return;
        const paid = await this.save.spendMoney(entry.buyPrice);
        if (!paid) {
            this.notice.set(this.say('story.shop.refresh.short'));
            return;
        }
        await this.emotes.grantPurchase(entry.itemKey, buyer);
        this.notice.set(this.t('story.shop.notice.bought', { item: this.rowName(entry.itemKey) }));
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
        if (!(await this.serverAllows(entry))) return;
        const paid = await this.save.spendMoney(entry.buyPrice);
        if (!paid) {
            this.notice.set(this.say('story.shop.refresh.short'));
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
        if (!(await this.serverAllows(entry))) return;
        const paid = await this.save.spendMoney(entry.buyPrice);
        if (!paid) {
            this.notice.set(this.say('story.shop.refresh.short'));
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
            // A player who closed the camp window without a pick still has the free one.
            const data: TerrainPickerData = await this.terrains.pickOwed()
                ? { welcome: 'again' }
                : { price: BALANCE.terrainRepickPrice };
            if (this.destroyRef.destroyed) return;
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

    /**
     * A cell's name in the player's language, from its id: the shelves are
     * built by pure config that cannot translate, and the `name` on a stock
     * row is the registry's English one.
     */
    private rowName(itemKey: string): string {
        if (itemKey === TERRAIN_WARE_ID) {
            return this.t('story.home.terrain.ware.name');
        }
        if (itemKey === CAMP_WARE_ID) return this.t('story.camp.ware.name');
        const piece = wardrobeWareAccessory(itemKey);
        if (piece) return this.t(wardrobeKey(piece.id));
        const recipe = scrollWareRecipe(itemKey);
        if (recipe) {
            const output = craftOutputName(recipe.id, (key, params) => this.t(key, params));
            return this.t('story.shop.workshop.scroll.name', { item: output });
        }
        const emote = getEmoteDef(itemKey);
        return emote ? this.t(emote.nameKey) : this.itemName(itemKey);
    }

    private itemName(itemId: string): string {
        return itemNameText(itemId, (key, params) => this.t(key, params));
    }

    protected readonly emptyBagMessage = this.t(SELL_EMPTY_KEYS[this.kind]);

    /** Which counter buys a given item back. */
    private sellableHere(itemId: string): boolean {
        const item = getItemDef(itemId);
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
        await this.recordSaleToShop(row.itemId, row.sellPrice);
        this.notice.set(this.t('story.shop.notice.sold', { item: this.rowName(row.itemId), price: row.sellPrice }));
        await this.refresh();
    }

    /**
     * The copy just sold goes on today's Buy back tab with what was paid for
     * it (the Haggler's bonus included), and buying it back costs twice that
     * (`buybackPrice`). Only the counter's last five sales are kept.
     */
    private async recordSaleToShop(itemId: string, paid: number): Promise<void> {
        const { dayKey } = await this.daily.resolve();
        const kind = this.kind;
        await this.save.mutateTownRecords(current => {
            const before = shopBuybackOf(current.shopRefreshes);
            const buyback = withSaleToShop(before, dayKey, kind, itemId, paid);
            if (!buyback || buyback === before) return { patch: {}, result: undefined };
            const refreshes = current.shopRefreshes ?? { dateUtc: '', counts: {} };
            return { patch: { shopRefreshes: { ...refreshes, buyback } }, result: undefined };
        });
    }

    /**
     * Buy back the newest kept copy of something sold here today, at twice
     * what was paid for it (ticket #5802). The same till as a purchase: a
     * full bag offers the make-room panel first, short of Poké is the
     * keeper's refusal, and nothing is granted before the money moves. The
     * copy then leaves the Buy back tab.
     */
    protected async buyBack(row: ShopBuybackRow): Promise<void> {
        const name = this.rowName(row.itemId);
        if (!(await this.save.canAddToBag(row.itemId, 1))) {
            const madeRoom = await this.grants.offerRoomFor(row.itemId, 1, 'shop');
            await this.refresh();
            if (!madeRoom || !(await this.save.canAddToBag(row.itemId, 1))) {
                this.notice.set(this.say('story.shop.bagFull'));
                return;
            }
        }
        const paid = await this.save.spendMoney(row.price);
        if (!paid) {
            this.notice.set(this.say('story.shop.refresh.short'));
            return;
        }
        await this.handOver(row.itemId, 1);
        const day = this.buybackDay;
        const kind = this.kind;
        await this.save.mutateTownRecords(current => {
            const before = shopBuybackOf(current.shopRefreshes);
            const buyback = withBuyback(before, day, kind, row.itemId);
            if (!current.shopRefreshes || !buyback || buyback === before) return { patch: {}, result: undefined };
            return { patch: { shopRefreshes: { ...current.shopRefreshes, buyback } }, result: undefined };
        });
        this.notice.set(this.say('story.shop.notice.bought_back', { item: name, price: row.price }));
        await this.refresh();
    }

    /** Today's Buy back tab for this counter, off the town records. */
    private async loadBuyback(): Promise<void> {
        const [{ dayKey }, town] = await Promise.all([this.daily.resolve(), this.save.getTownRecords()]);
        this.buybackDay = dayKey;
        this.buyback.set(
            buybackRows(shopBuybackOf(town?.shopRefreshes), dayKey, this.kind).filter(row =>
                this.sellableHere(row.itemId),
            ),
        );
    }

    private async refresh(): Promise<void> {
        // Hub checkpoint (doc 09 §2), soon rather than at the end of the
        // window: a sale after a run is progress (`SyncService.markDirty`).
        // Opening the counter calls this too, and a visit that bought nothing
        // sends nothing.
        this.sync.markDirty({ soon: true });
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
                    qty: entry.qty,
                    sellPrice: SHOP_PRICING[registryItemId(entry.itemId)]?.sellPrice ?? 10,
                    stickyQty: entry.stickyQty,
                })),
        );
        await this.loadBuyback();
        if (this.kind !== 'wares') return;
        // What the Wardrobe shelf leaves off. Read here rather than once at
        // open, so a piece granted elsewhere (a café milestone in another
        // tab, a cloud restore) is current after any trade.
        await this.wardrobe.load();
        // Owning a can is what takes it off the shelf (and puts the next one
        // up on it), so this is read from the bag AND the storeroom — a can
        // put away in Kangaskhan's box is still a can you own (doc 31 §2.1's
        // "one-time buy").
        const stored = await this.save.getStorage();
        const holds = (itemId: string) =>
            bag.some(entry => entry.itemId === itemId && entry.qty > 0) ||
            stored.some(entry => entry.itemId === itemId && entry.qty > 0);
        const ownsWateringCan = holds(WATERING_CAN_ID);
        const ownedCans = GARDEN_CAN_IDS.filter(holds);
        const record = await this.records.garden();
        this.garden.set(
            gardenShelf({ ownsWateringCan, ownedCans, wildRows: unlockedWildRows(record) }),
        );
        // The workshop's one-time rows read the same two places, and a
        // station a third: a placed station left the bag for the room, and
        // is still the player's (doc 53 §2.3).
        const [home] = await Promise.all([this.save.getHome(), this.crafting.load()]);
        const owned = (itemId: string) => ownedCopies(itemId, [...bag, ...stored]) > 0;
        // The table of the packs' homes is in none of these.
        const hasTable = isConvertedFurniture(CRAFTING_TABLE_ID) && await this.prizeHome.hasTable();
        this.workshopOwned.set({
            stations: new Set(WORKSHOP_STATIONS.filter(id => (isConvertedFurniture(id) ? hasTable : owned(id) || isFurniturePlaced(home.rooms, id)))),
            tools: new Set(WORKSHOP_TOOLS.filter(owned)),
        });
        this.ownedSetPieces.set(
            new Set(
                FURNITURE_SETS.flatMap(set => set.members).filter(
                    id => owned(id) || isFurniturePlaced(home.rooms, id),
                ),
            ),
        );
    }
}
