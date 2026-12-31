import { DOCUMENT, DestroyRef, Injector, afterNextRender, computed, inject, signal } from '@angular/core';
import { cropOf } from '../../../../../shared/config/crops.config';
import { packsOn } from '../../../../../shared/config/pack-assets';
import { TranslateService } from '@ngx-translate/core';
import { firstValueFrom } from 'rxjs';
import { SaveService } from '../../../../../core/services/save/save.service';
import { SyncService } from '../../../../../core/services/sync/sync.service';
import { ItemGrantService } from '../../../../../core/services/grant/item-grant.service';
import {
    SHOP_PRICING,
    TERRAIN_WARE_ID,
    CAMP_WARE_ID,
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
    waresStockShelves,
    workshopShelf,
} from '../../../../../shared/config/shops/shop.config';
import type { WaresStockShelves } from '../../../../../shared/config/shops/shop.config';
import type { WaresStockResponse } from '@singularity/pmd-contracts';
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
import type { ShopStockEntry } from '../../../../../shared/config/shops/shop.config';
import type { ShopKind } from '../../../../../shared/types/records/shop-sales';
import { manyQuestion } from '../../../../../core/services/dialog/many-question';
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
import { rowSlotsUsed, type SlotRow } from '../../../../../shared/lib/items/item-stacking';
import { bagRoomFor, pickerMax } from '../../../../../shared/lib/items/storage-quantity';
import { GARDEN_CAN_IDS, WATERING_CAN_ID, getItemDef } from '../../../../../shared/config/item-registry';
import { registryItemId } from '../../../../../shared/config/treasure-box.config';
import { unlockedWildRows } from '../../../../../shared/lib/garden/garden';
import { isWateringCan } from '../../../../../shared/lib/garden/garden-tend';
import { PlantingGuideService } from '../../../../home/services/planting-guide.service';
import { compareBySet } from '../../../../home/lib/furniture-sets';
import { FURNITURE_SETS } from '../../../../home/config/furniture-sets.config';
import { CrashReportService } from '../../../../../core/services/crash-report/crash-report.service';
import { TownRecordsService } from '../../../../../core/services/town-ledger/town-records.service';
import { ShopRefreshService } from '../../../services/shop-refresh.service';
import { WaresStockService } from '../../../services/wares-stock.service';
import type { WaresStock } from '../../../services/wares-stock.service';
import { recordShopSale, shopSalesRecordOf, soldThrough, withSalesApplied } from '../../../services/shop-sales';
import { DailyCycleService } from '../../../../../core/services/daily-cycle/daily-cycle.service';
import { foodRestockOf, foodRestockPriceFactor, withFoodRestockTold, withFoodSale } from '../../../../../shared/lib/records/food-restock';
import { buybackRows, shopBuybackOf, withBuyback, withSaleToShop } from '../../../../../shared/lib/records/shop-buyback';
import type { ShopBuybackRow } from '../../../../../shared/lib/records/shop-buyback';
import { HAGGLER_DISCOUNT, hagglerActiveFor } from '../../../../dungeon/lib/turn-system/iq-skills';
import { getPMDSpecies } from '../../../../../shared/lib/pokemon-data';
import { ProgressService } from '../../../../../core/services/progress/progress.service';
import { LibGamepadButton } from '@singularity/ngx-ui';
import { FLOWER_ROW_SEED_GENES, flowerColour, flowerSpeciesOf, isFlowerRow, type FlowerColour, type FlowerSpecies } from '../../../../../shared/config/flower-genetics';
import { pictureModelId } from '../../../../../shared/components/item-icon/model-picture.service';
import type { EmotePreviewSpeaker } from '../../../../multiplayer/ui/emote-preview/emote-preview-art.service';
import { InputDeviceService } from '../../../../../core/services/input/input-device.service';
import { ONLINE_FEATURES } from '../../../../../shared/lib/http/online-features';
import { SWATCH_FIT_TABLE } from '../../../../../shared/lib/home-layout/swatch-fit.token';
import { documentLocale } from '../../../../../shared/lib/util/intl-locale';

export interface BagRow {
    itemId: string;
    qty: number;
    sellPrice: number;
    /** Stuck copies (doc 30 §1.4) — Kecleon won't buy those. */
    stickyQty: number;
}

/** A throwing item is sold by the handful, as many as a pile of it on a dungeon floor. */
const HANDFUL = { least: 3, most: 5 } as const;

function isThrown(itemKey: string): boolean {
    return getItemDef(itemKey)?.category === 'throwable';
}

/** What the first `count` of them cost together. */
export function costOf(prices: readonly number[], count: number): number {
    return prices.slice(0, count).reduce((sum, price) => sum + price, 0);
}

/** How many of them, in this order, `money` pays for. */
function affordable(prices: readonly number[], money: number): number {
    let left = money;
    const short = prices.findIndex(price => (left -= price) < 0);
    return short < 0 ? prices.length : short;
}

/** Whether a ware is the old furniture, or the recipe for a piece of it; a garden bed's recipe stays. */
function furnishesTheOldHome(itemKey: string): boolean {
    const made = scrollWareRecipe(itemKey)?.output;
    if (made) return made.kind === 'furniture' && !cropOf(made.id) && !isFlowerRow(made.id);
    return OLD_FURNISHING.has(wareKindKey(itemKey));
}
/** The kinds of ware the packs' shop takes the place of. */
const OLD_FURNISHING: ReadonlySet<string> = new Set(['story.shop.kind.furniture', 'story.shop.kind.wallpaper', 'story.shop.kind.flooring']);

/**
 * A shop counter with no look of its own: what it has for sale today, what
 * the player has, and every purchase and sale. `KecleonShopDialogComponent`
 * draws it as the four counters' window (its class doc has the rules), and
 * Sudowoodo's quick shop sells from the same one (`WaresCounter`), so a ware
 * is bought in one way wherever it is bought.
 */
export abstract class ShopCounter {
    protected readonly save = inject(SaveService);
    protected readonly grants = inject(ItemGrantService);
    protected readonly sync = inject(SyncService);

    protected readonly data = this.openedWith();
    protected readonly progress = inject(ProgressService);
    protected readonly swatchFit = inject(SWATCH_FIT_TABLE);
    protected readonly records = inject(TownRecordsService);
    protected readonly emotes = inject(EmoteService);
    protected readonly wardrobe = inject(WardrobeOwnershipService);
    protected readonly crafting = inject(CraftingService);
    private readonly prizeHome = inject(PrizeHomeLoader);
    protected readonly terrains = inject(HomeTerrainService);
    /** 2D-only mode (owner 2026-12-21): the camp is not customizable, so its ground is not for sale. */
    protected readonly view2d = inject(View2dOnlyService);
    protected readonly dialogs = inject(DialogService);
    protected readonly destroyRef = inject(DestroyRef);
    protected readonly trans = inject(TranslateService);
    /** Read by `t`, so every name and line follows a language switch. */
    protected readonly language = inject(PAGE_LANGUAGE);
    protected readonly injector = inject(Injector);
    protected readonly document = inject(DOCUMENT);
    protected readonly shopRefresh = inject(ShopRefreshService);
    protected readonly daily = inject(DailyCycleService);
    protected readonly waresStock = inject(WaresStockService);
    /** False in the community build: the Wares stall stays closed, and says why. */
    protected readonly online = inject(ONLINE_FEATURES);
    protected readonly plantingGuide = inject(PlantingGuideService);
    protected readonly crashReports = inject(CrashReportService);
    protected readonly inputDevice = inject(InputDeviceService);

    /**
     * Who emotes: the walker the town draws, the leader unless a Town look
     * is picked. The emote shelf sells and previews on THIS Pokémon, because a
     * portrait emote shows its own face and an animation its own body.
     * Null until the save answers (and on a save with no team yet).
     */
    protected readonly leader = signal<(EmotePreviewSpeaker & { name: string }) | null>(null);
    /** The save answered that nobody leads yet (Dev tools on the title screen). */
    protected readonly leaderless = signal(false);
    /** Who the previews are drawn on. Buying reads the leader itself, never the stand-in. */
    protected readonly shownOn = computed(() => this.leader() ?? (this.leaderless() ? { species: 'Pikachu', name: 'Pikachu' } : null));

    protected readonly kind: ShopKind = this.data?.kind ?? 'items';
    /**
     * Who keeps this counter, by i18n key. The Wares are Sudowoodo's since the
     * owner gave him the shop (2026-10-13; his stall is on the base since 2026-11-21);
     * every other counter is a Kecleon brother. Each line said across the
     * counter names its keeper through this (`say` passes it as `keeper`).
     */
    protected readonly keeperKey =
        this.kind === 'wares' ? 'story.shop.keeper.sudowoodo' : 'story.shop.keeper.kecleon';

    /**
     * The furniture is the art packs', sold in the shop the player walks
     * round: this counter keeps what is no furniture, and the old pieces are
     * sold nowhere (owner 2026-12-22).
     */
    protected readonly besidePacks = this.kind === 'wares' && packsOn();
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
    protected buybackDay = '';
    protected readonly notice = signal('');
    /**
     * Slots the whole bag fills and the rank's cap, for the header counter;
     * null until the first read. Read with the money in `refresh`, so every
     * trade and the make-room offer move it.
     */
    protected readonly bagCapacity = signal<{ used: number; max: number } | null>(null);
    /** The whole bag as it stacks, for how many more of a ware it takes. */
    private readonly carriedRows = signal<readonly SlotRow[]>([]);
    /** The items starred in storage: sold by hand, never several at once (`favorite-items.ts`). */
    protected readonly favorites = signal<ReadonlySet<string>>(new Set());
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
    protected freshRestock = 0;
    /** The delivery's price against the list price today (`foodRestockPriceFactor`). */
    protected readonly freshFactor = signal(1);
    /** How much over the list price the delivery is today, in whole percent. */
    protected markupPercent(): number {
        return Math.round((this.freshFactor() - 1) * 100);
    }
    /** The day's shelf and the delivery, one cell a ware (`shelfWithDelivery`). */
    protected readonly shelf = computed(() => shelfWithDelivery(this.stock(), this.freshStock()));
    /** The cells whose next copy is the delivery's, so it is booked in its ledger and its price explained. */
    protected readonly sellingDelivery = computed<ReadonlySet<string>>(
        () => new Set(this.shelf().filter(row => row.fromDelivery).map(row => row.itemKey)),
    );
    /**
     * The game day the shelf on screen is for: at a Kecleon counter
     * `DailyCycleService`'s key, so api-time's clock whenever it answers; at
     * the Wares the `dayKey` of api-time's stock. A sale is booked against
     * THIS day and the refresh index below, not whatever the clock says by
     * the time the purchase lands.
     */
    protected day = '';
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
    protected readonly serverStock = signal<WaresStockResponse | null>(null);

    /**
     * The ids of the day's seasonal rows, for the words that say a row is
     * the season's (its cell label and the Buy panel's sub line). Empty on
     * a day with no season.
     */
    protected readonly seasonalKeys = computed<ReadonlySet<string>>(() => {
        const stock = this.serverStock();
        if (!stock?.season) return new Set();
        return new Set(stock.rows.filter(row => row.seasonal).map(row => row.itemKey));
    });

    /**
     * False until the first roll lands. The day can take a round trip to
     * api-time, and an empty shelf meanwhile must not say "sold out".
     */
    protected readonly stockLoaded = signal(false);

    /** A nested dialog (the ground picker, the Friend Areas) is up. */
    protected readonly terrainPickerOpen = signal(false);
    /**
     * A watering can was just bought: once the press has put focus back
     * where it belongs, the planting guide may stack over the counter
     * (`PlantingGuideService.maybeShow`, #4607), and closing it returns there.
     */
    protected plantingGuideDue = false;

    protected t(key: string, params?: Record<string, string | number>): string {
        this.language();
        return this.trans.instant(key, params) as string;
    }

    /** A line said across the counter: `t`, with the keeper's name as `keeper`. */
    protected say(key: string, params?: Record<string, string | number>): string {
        return this.t(key, { ...params, keeper: this.keeper() });
    }

    /** The keeper's name, in the active language. */
    protected keeper(): string {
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
    protected readonly serverShelves = computed<WaresStockShelves | null>(() => {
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
    protected readonly hagglerDiscount = signal(0);
    /** Stock with the Haggler buy discount applied (what buy() charges): rounded, at least 1 Poké. */
    protected readonly pricedStock = computed(() =>
        this.shelf().map(e => ({ ...e, buyPrice: this.haggled(e.buyPrice) })),
    );

    private haggled(price: number): number {
        return Math.max(1, Math.round(price * (1 - this.hagglerDiscount())));
    }

    /**
     * What each copy of a ware on the shelf costs, in the order they are
     * sold: the day's first, then the delivery's, which may be dearer.
     */
    protected copyPrices(entry: ShopStockEntry): readonly number[] {
        const fresh = this.freshStock().find(row => row.itemKey === entry.itemKey);
        const ofTheDay = entry.qty - Math.max(0, fresh?.qty ?? 0);
        return Array.from({ length: entry.qty }, (_, copy) => (copy < ofTheDay || !fresh ? entry.buyPrice : this.haggled(fresh.buyPrice)));
    }

    /**
     * The most one press can buy: what the shelf has, the purse pays for and
     * the bag takes. One wherever there is any at all, so the press is
     * answered in words (`buy`) by whatever stands in its way.
     */
    protected mostToBuy(entry: ShopStockEntry): number {
        const size = entry.bundle ?? (isThrown(entry.itemKey) ? HANDFUL.most : 1);
        return this.mostOf(entry.itemKey, this.copyPrices(entry), size);
    }

    /** The same for what was sold here today. */
    protected mostToBuyBack(row: ShopBuybackRow): number {
        return this.mostOf(row.itemId, row.prices, 1);
    }

    private mostOf(itemId: string, prices: readonly number[], size: number): number {
        const cap = this.bagCapacity()?.max ?? 0;
        const room = Math.floor(bagRoomFor(this.carriedRows(), itemId, cap) / size);
        return pickerMax(prices.length, Math.min(affordable(prices, this.money()), room));
    }

    /** The most one press can sell: every loose copy, and one of a starred item. */
    protected mostToSell(row: BagRow): number {
        const loose = Math.max(0, row.qty - row.stickyQty);
        return this.favorites().has(row.itemId) ? Math.min(1, loose) : loose;
    }
    /**
     * The day's cells as the Wares shelves them: grouped by furniture set,
     * in the sets table's order, then by name, with the pieces in no set
     * after (#4820 part 5). A tab filters this list, so every furniture
     * shelf comes out in that order. Only the day's roll is sorted: the
     * rows built from the save (swatches, the garden, the workshop) keep
     * their own order after it. The other counters keep the stock's.
     */
    protected readonly shelvedStock = computed(() => {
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
    protected readonly ownedSetPieces = signal<ReadonlySet<string>>(new Set());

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

    /** How many of each item are in the bag and the storeroom; read at the Wares only. */
    protected readonly held = signal<ReadonlyMap<string, number>>(new Map());

    /** The player's Crafting Table is at home and not out: the Workshop says where, as it has no row for it. */
    protected readonly tableWaits = signal(false);
    /** What the workshop's one-time rows ask of the save; null until first read. */
    protected readonly workshopOwned = signal<{ stations: ReadonlySet<string>; tools: ReadonlySet<string> } | null>(null);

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
    protected async reloadStock(rankTier: number): Promise<void> {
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
    protected loadFoodDelivery(refreshRec: unknown, dayKey: string): void {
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
    protected async reloadWares(given?: WaresStock): Promise<void> {
        const answer = given ?? (await this.waresStock.load());
        if (this.destroyRef.destroyed) return;
        if (answer.state === 'closed') {
            this.serverStock.set(null);
            this.stock.set([]);
            this.counter.set('closed');
            // The closed panel is the ONE place that says it, so the footer
            // drops any line from before.
            this.stallClosed();
            this.notice.set('');
            this.stockLoaded.set(true);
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
        this.stallOpened();
        this.stockLoaded.set(true);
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
    protected async serverAllows(entry: ShopStockEntry): Promise<boolean> {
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
    protected readonly brokenIcons = signal(new Set<string>());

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

    /** The counter's own words for a ware the item registry does not describe; null for a registry item. */
    protected describeOwn(key: string): string | null {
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

    /** "Pikachu's face" for a face emote, which is sold per Pokémon; nothing for any other ware. */
    protected faceOwner(key: string): string | undefined {
        const leader = this.leader();
        return leader && getEmoteDef(key)?.kind === 'portrait'
            ? this.t('story.shop.emote.face', { species: leader.name })
            : undefined;
    }

    /**
     * What an emote purchase IS, in words (owner playtest 2026-11-21): what
     * your Pokémon will show, then that it is kept and where it is used.
     * Says the same thing the stage preview shows, so a player who cannot
     * see the preview is told everything it says.
     */
    protected describeEmote(key: string): string {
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

    /**
     * The guide opens after the next render, behind `returnToShelf`'s focus
     * move, so the CDK remembers the shelf cell as the place to send focus
     * back to rather than a panel button the purchase just took away.
     */
    protected offerPlantingGuide(): void {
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

    /** Several at once ask first (`manyQuestion`), with No in focus; one never does. `title`: the question's heading, where its button had no words. */
    private async sure(way: 'sell' | 'buy', count: number, price: number, item: string, title?: string): Promise<boolean> {
        if (count < 2) return true;
        const question = manyQuestion((key, params) => this.t(key, params), { way, count, price, item });
        const yes = await this.dialogs.confirm(title ? { ...question, title } : question);
        return yes && !this.destroyRef.destroyed;
    }

    /** Buy `count` of a ware in one trade, all of it or none; false where nothing was bought, and `notice` says why. A row that opens a window (the ground, the Friend Areas) answers false too: what is bought there is that window's to say. */
    protected async buy(entry: ShopStockEntry, count = 1): Promise<boolean> {
        if (entry.qty < count) return false;
        // An emote is NOT a bag item (doc 23 §11.4): it takes no slot, so
        // none of the bag-cap dance below applies to it, and what it grants
        // is a row in profile.settings rather than an inventory stack.
        if (getEmoteDef(entry.itemKey)) {
            return this.buyEmote(entry);
        }
        // Nor is a Wardrobe piece: it is worn, not carried, so it is owned
        // on the town records (`WardrobeOwnershipService`), never bagged.
        if (wardrobeWareAccessory(entry.itemKey)) {
            return this.buyAccessory(entry);
        }
        // Neither is the ground under your house (doc 33 §3, W5a). Handled
        // before the bag-cap dance below for the same reason: there is no
        // slot to make room in, and `canAddToBag` would refuse a row that
        // never touches the bag.
        if (entry.itemKey === TERRAIN_WARE_ID) {
            if (!this.view2d.camp()) await this.buyGround();
            return false;
        }
        // Nor are the Friend Areas (doc 65): the row opens the camp list,
        // where each camp is priced and bought on its own.
        if (entry.itemKey === CAMP_WARE_ID) {
            await this.openFriendAreas();
            return false;
        }
        // Nor is a recipe scroll (doc 53 §3.3): what it grants is a recipe
        // in the known set, read straight off the counter.
        if (scrollWareRecipe(entry.itemKey)) {
            return this.buyScroll(entry);
        }
        // Nor is the Crafting Table where homes are of the packs' pieces: it
        // goes home, to the list the rooms and the yard are furnished from.
        if (entry.itemKey === CRAFTING_TABLE_ID && isConvertedFurniture(entry.itemKey)) {
            return this.buyTable(entry);
        }
        const price = costOf(this.copyPrices(entry), count);
        const item = this.rowName(entry.itemKey);
        if (!(await this.sure('buy', count, price, item))) return false;
        // Throwable ammo sells by the handful (3–5), matching floor drops —
        // one rock per purchase made ammo pointless to buy. A workshop bundle
        // is a fixed count, so it is the one the bag has to fit.
        const handful = () => HANDFUL.least + Math.floor(Math.random() * (HANDFUL.most - HANDFUL.least + 1));
        const copies = isThrown(entry.itemKey) && !entry.bundle
            ? Array.from({ length: count }, handful).reduce((sum, each) => sum + each, 0)
            : (entry.bundle ?? 1) * count;
        const fits = count > 1 ? copies : (entry.bundle ?? 1);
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
                return false;
            }
        }
        // A furniture row is the server's stock: asked before the till.
        if (!(await this.serverAllows(entry))) return false;
        const paid = await this.save.spendMoney(price);
        if (!paid) {
            this.notice.set(this.say('story.shop.refresh.short'));
            return false;
        }
        const sent = await this.handOver(entry.itemKey, copies);
        if (isWateringCan(entry.itemKey)) this.plantingGuideDue = true;
        // Only the day's STOCK is ledgered (a Kecleon roll, or the Wares'
        // furniture from api-time). The garden, workshop, swatch, emote and
        // ground shelves are not stock — each takes itself off the shelf by
        // what the player owns — so a sale there has nothing to book.
        // The delivery has a ledger of its own (`food-restock.ts`): it
        // follows clears, not the day. A ware on both shelves is one cell
        // that sells the day's copies first (`shelfWithDelivery`), so what
        // the day had of it says which ledger each copy belongs to.
        const day = this.stock().find(row => row.itemKey === entry.itemKey);
        const delivered = this.freshStock().some(row => row.itemKey === entry.itemKey);
        const ofTheDay = day ? Math.min(count, day.qty) : 0;
        const ofTheDelivery = delivered ? count - ofTheDay : 0;
        if (ofTheDay || ofTheDelivery) await this.bookSale(entry.itemKey, ofTheDay, ofTheDelivery);
        const less = (sold: number) => (rows: ShopStockEntry[]) =>
            rows.map(row => (row.itemKey === entry.itemKey ? { ...row, qty: row.qty - sold } : row));
        this.stock.update(less(ofTheDay));
        this.freshStock.update(less(ofTheDelivery));
        const bought = copies > 1
            ? this.t('story.shop.notice.bought_bundle', { item, count: copies })
            : this.t('story.shop.notice.bought', { item });
        this.notice.set(sent ? `${bought} ${sent}` : bought);
        await this.refresh();
        return true;
    }

    /**
     * What was paid for, to the player. A handful of a throwing item may be more
     * than a nearly full bag has room for: with bag limits on the rest goes to
     * storage, and the answer is the sentence that says so (doc 104 §7), or ''
     * when it is all in the bag.
     */
    protected async handOver(itemId: string, qty: number): Promise<string> {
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
     * What one trade took off the shelf, in the persisted ledgers and in one
     * write: the day's copies under the day and refresh index the shelf on
     * screen was rolled for, the food delivery's in its own.
     */
    protected async bookSale(itemKey: string, ofTheDay: number, ofTheDelivery: number): Promise<void> {
        const day = this.day;
        const refreshIndex = this.refreshCount();
        const restock = this.freshRestock;
        await this.save.mutateTownRecords(current => {
            const shopSales = ofTheDay
                ? { shopSales: recordShopSale(shopSalesRecordOf(current.shopSales), day, this.kind, refreshIndex, itemKey, ofTheDay) }
                : {};
            const before = foodRestockOf(current.shopRefreshes);
            const food = ofTheDelivery ? withFoodSale(before, restock, itemKey, ofTheDelivery) : before;
            const shopRefreshes = current.shopRefreshes && food && food !== before
                ? { shopRefreshes: { ...current.shopRefreshes, food } }
                : {};
            return { patch: { ...shopSales, ...shopRefreshes }, result: undefined };
        });
    }

    /**
     * Buy an emote. Same wallet, different grant: `spendMoney` first (so a
     * player who is short is never granted), then `EmoteService` records it
     * and drops it on the first free wheel slot — a purchase that then needs
     * a second trip to an arranging panel before it does anything reads as
     * broken.
     */
    protected async buyEmote(entry: ShopStockEntry): Promise<boolean> {
        // A face is for whoever is on the stage: held, so a slow wallet
        // cannot give it to someone else.
        const buyer = this.leader();
        if (this.emotes.ownedBy(buyer).has(entry.itemKey)) return false;
        const paid = await this.save.spendMoney(entry.buyPrice);
        if (!paid) {
            this.notice.set(this.say('story.shop.refresh.short'));
            return false;
        }
        await this.emotes.grantPurchase(entry.itemKey, buyer);
        this.notice.set(this.t('story.shop.notice.bought', { item: this.rowName(entry.itemKey) }));
        await this.refresh();
        return true;
    }

    /**
     * Buy a Wardrobe piece: money first, then the grant, as `buyEmote` does —
     * a player who is short is never granted. The grant takes the row off
     * the shelf through `owned`; the notice says where to wear it.
     */
    protected async buyAccessory(entry: ShopStockEntry): Promise<boolean> {
        const def = wardrobeWareAccessory(entry.itemKey);
        if (!def || this.wardrobe.owned().has(def.id)) return false;
        if (!(await this.serverAllows(entry))) return false;
        const paid = await this.save.spendMoney(entry.buyPrice);
        if (!paid) {
            this.notice.set(this.say('story.shop.refresh.short'));
            return false;
        }
        await this.wardrobe.grant([def.id]);
        this.notice.set(this.t('story.shop.wardrobe.bought', { name: this.rowName(entry.itemKey) }));
        await this.refresh();
        return true;
    }

    /**
     * Buy a recipe scroll (doc 53 §3.3): money first, then the recipe, as
     * `buyEmote` does — a player who is short is never taught. Learning it
     * is what takes the row off the shelf.
     */
    protected async buyScroll(entry: ShopStockEntry): Promise<boolean> {
        const recipe = scrollWareRecipe(entry.itemKey);
        if (!recipe || this.crafting.known().has(recipe.id)) return false;
        if (!(await this.serverAllows(entry))) return false;
        const paid = await this.save.spendMoney(entry.buyPrice);
        if (!paid) {
            this.notice.set(this.say('story.shop.refresh.short'));
            return false;
        }
        await this.crafting.learn([recipe.id]);
        this.notice.set(this.t('story.shop.workshop.scroll.bought', { name: this.rowName(entry.itemKey) }));
        await this.refresh();
        return true;
    }

    /** The Crafting Table, home at once. One that is owned already, in another tab say, is not sold again. */
    private async buyTable(entry: ShopStockEntry): Promise<boolean> {
        const item = this.rowName(entry.itemKey);
        if (await this.prizeHome.hasTable()) {
            await this.refresh();
            return false;
        }
        const done = await this.prizeHome.buyPiece(CRAFTING_TABLE_WARE, entry.buyPrice);
        if (done === 'short') {
            this.notice.set(this.say('story.shop.refresh.short'));
            return false;
        }
        if (done === 'full') {
            this.notice.set(this.t('packRooms.wares.whyNot.full', { most: PACK_HOME_MOST.wares.toLocaleString(documentLocale(this.document)) }));
            return false;
        }
        this.notice.set(this.t('story.shop.notice.bought_home', { item }));
        await this.refresh();
        return true;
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
    protected async buyGround(): Promise<void> {
        if (this.terrainPickerOpen()) return;
        const giveBack = this.holdPlace();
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
                giveBack();
            }
        }
    }

    /**
     * The Friend Areas list (doc 65), nested over the counter the way the
     * ground picker is, and holding the same flag while it is open so the
     * F / Y shortcut stands down and the cursor comes home after.
     */
    protected async openFriendAreas(): Promise<void> {
        if (this.terrainPickerOpen()) return;
        const giveBack = this.holdPlace();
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
                giveBack();
            }
        }
    }

    /**
     * A cell's name in the player's language, from its id: the shelves are
     * built by pure config that cannot translate, and the `name` on a stock
     * row is the registry's English one.
     */
    protected rowName(itemKey: string): string {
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

    protected itemName(itemId: string): string {
        return itemNameText(itemId, (key, params) => this.t(key, params));
    }

    /** Which counter buys a given item back. */
    protected sellableHere(itemId: string): boolean {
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

    /**
     * Sell `count` copies of one item. They leave the bag in one write, so
     * it is all of them or none; stuck ones stay.
     */
    protected async sell(row: BagRow, count = 1, title?: string): Promise<boolean> {
        // A stuck pile can't be sold either (doc 30 §1.4). `removeFromBag`
        // already refuses it — this is so the refusal is SAID, instead of
        // the Sell button appearing broken.
        if (row.qty - row.stickyQty <= 0) {
            this.notice.set(this.t('story.bag.sticky.cantDeposit'));
            return false;
        }
        const item = this.rowName(row.itemId);
        const price = row.sellPrice * count;
        if (!(await this.sure('sell', count, price, item, title))) return false;
        const removed = await this.save.removeFromBag(row.itemId, count);
        if (removed) {
            await this.save.earnMoney(price);
            await this.recordSaleToShop(row.itemId, row.sellPrice, count);
            this.notice.set(this.t('story.shop.notice.sold', { item: this.counted(item, count), price: this.total(price, count) }));
        }
        await this.refresh();
        return removed;
    }

    /** "Oran Berry ×3"; the bare name for one. */
    protected counted(item: string, count: number): string {
        return count > 1 ? `${item} ×${this.number(count)}` : item;
    }

    /** What a trade comes to: one copy's price as its tile has it, several as the question before them has it. */
    protected total(price: number, count: number): string | number {
        return count > 1 ? this.number(price) : price;
    }

    /** A number as the player's language writes it. */
    protected number(value: number): string {
        return value.toLocaleString(documentLocale());
    }

    /**
     * The copies just sold go on today's Buy back tab with what was paid for
     * each (the Haggler's bonus included), and buying one back costs twice
     * that (`buybackPrice`). Only the counter's last five sales are kept.
     */
    protected async recordSaleToShop(itemId: string, paid: number, copies = 1): Promise<void> {
        const { dayKey } = await this.daily.resolve();
        const kind = this.kind;
        await this.save.mutateTownRecords(current => {
            const before = shopBuybackOf(current.shopRefreshes);
            let buyback = before;
            for (let copy = 0; copy < Math.min(copies, BALANCE.shopBuyback.keep); copy++) buyback = withSaleToShop(buyback, dayKey, kind, itemId, paid);
            if (!buyback || buyback === before) return { patch: {}, result: undefined };
            const refreshes = current.shopRefreshes ?? { dateUtc: '', counts: {} };
            return { patch: { shopRefreshes: { ...refreshes, buyback } }, result: undefined };
        });
    }

    /**
     * Buy back the newest `count` kept of something sold here today, each at
     * twice what was paid for it (ticket #5802). The same till as a purchase: a
     * full bag offers the make-room panel first, short of Poké is the
     * keeper's refusal, and nothing is granted before the money moves. What
     * was bought then leaves the Buy back tab.
     */
    protected async buyBack(row: ShopBuybackRow, count = 1): Promise<boolean> {
        if (row.qty < count) return false;
        const name = this.rowName(row.itemId);
        const price = costOf(row.prices, count);
        if (!(await this.sure('buy', count, price, name))) return false;
        if (!(await this.save.canAddToBag(row.itemId, count))) {
            const madeRoom = await this.grants.offerRoomFor(row.itemId, count, 'shop');
            await this.refresh();
            if (!madeRoom || !(await this.save.canAddToBag(row.itemId, count))) {
                this.notice.set(this.say('story.shop.bagFull'));
                return false;
            }
        }
        const paid = await this.save.spendMoney(price);
        if (!paid) {
            this.notice.set(this.say('story.shop.refresh.short'));
            return false;
        }
        await this.handOver(row.itemId, count);
        const day = this.buybackDay;
        const kind = this.kind;
        await this.save.mutateTownRecords(current => {
            const before = shopBuybackOf(current.shopRefreshes);
            const buyback = withBuyback(before, day, kind, row.itemId, count);
            if (!current.shopRefreshes || !buyback || buyback === before) return { patch: {}, result: undefined };
            return { patch: { shopRefreshes: { ...current.shopRefreshes, buyback } }, result: undefined };
        });
        this.notice.set(this.say('story.shop.notice.bought_back', { item: this.counted(name, count), price: this.total(price, count) }));
        await this.refresh();
        return true;
    }

    /** Today's Buy back tab for this counter, off the town records. */
    protected async loadBuyback(): Promise<void> {
        const [{ dayKey }, town] = await Promise.all([this.daily.resolve(), this.save.getTownRecords()]);
        this.buybackDay = dayKey;
        this.buyback.set(
            buybackRows(shopBuybackOf(town?.shopRefreshes), dayKey, this.kind).filter(row =>
                this.sellableHere(row.itemId),
            ),
        );
    }

    protected async refresh(): Promise<void> {
        // Hub checkpoint (doc 09 §2), soon rather than at the end of the
        // window: a sale after a run is progress (`SyncService.markDirty`).
        // Opening the counter calls this too, and a visit that bought nothing
        // sends nothing.
        this.sync.markDirty({ soon: true });
        const profile = await this.save.getProfile();
        this.money.set(profile.money);
        const bag = await this.save.getBag();
        this.favorites.set(await this.save.getFavoriteItems());
        this.carriedRows.set(bag);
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
        const held = new Map<string, number>();
        for (const { itemId, qty } of [...bag, ...stored]) held.set(itemId, (held.get(itemId) ?? 0) + qty);
        this.held.set(held);
        // The table of the packs' homes is in none of these.
        const hasTable = isConvertedFurniture(CRAFTING_TABLE_ID) && await this.prizeHome.hasTable();
        this.tableWaits.set(await this.prizeHome.tableWaits());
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

    /** What it was opened for; a counter that is no window of its own says so itself. */
    protected openedWith(): ShopDialogData | null | undefined {
        return injectDialogData(SHOP_DIALOG);
    }

    /** Sudowoodo's stall has no stock to be had. */
    protected stallClosed(): void {}

    /** Its stock came. */
    protected stallOpened(): void {}

    /** Before a window opens over the counter; what it answers puts the player back where they were. */
    protected holdPlace(): () => void {
        return () => undefined;
    }

    /** Read the day's stock, the save and who the player's Pokémon is. */
    protected openCounter(): void {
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
                const { id, species, shiny, arrivedAs, forme, moves, gender } = look;
                const name = arrivedAs?.name ?? getPMDSpecies(species)?.name ?? species;
                // A Spinda previews its own spots (`spotSeedOf`).
                this.leader.set({ id, spotSeed: look.spotSeed ?? null, species, shiny, arrivedAs, forme, moves, gender, look: look.look, name });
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
}
