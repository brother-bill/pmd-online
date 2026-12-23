import { hashString, mulberry32 } from '@singularity/pmd-contracts';
import type { WaresStockResponse } from '@singularity/pmd-contracts';
import { ITEM_CONFIGS } from '../../types/dungeon-item-types';
import { GARDEN_CAN_IDS, ITEM_REGISTRY, WATERING_CAN_ID } from '../item-registry';
import type { ItemCategoryId } from '../item-registry';
import { BALANCE } from '../balance.config';
import { getSwatchDef, unlockedSwatches } from '../swatch-registry';
import { SWATCH_FIT, compareSwatchFit, swatchOffered, type SwatchFitTable } from '../swatch-fit.config';
import { emotePrice, getEmoteDef, shopEmotes } from '../emotes/emote-registry';
import type { EmoteDef } from '../emotes/emote-registry';
import { CRAFTING_TABLE_ID, getFurnitureDef } from '../furniture-registry';
import { CRAFT_RECIPES, getCraftRecipe, isCraftOffered } from '../craft-recipes.config';
import type { CraftRecipeDef } from '../craft-recipes.config';
import type { FurnitureCategory } from '../furniture-registry';
import { ACCESSORIES, WARDROBE_WARES, isEarnedAccessory } from '../accessories.config';
import type { AccessoryDefinition } from '../../lib/sprites/accessory-pose';
import { isFlowerRow } from '../flower-genetics';
import { FLOWER_SPECIES_ROWS } from '../flower-species.config';
import type { FlowerSpeciesRow } from '../flower-species.config';
import type { ShopKind } from '../../types/records/shop-sales';

/**
 * Kecleon shop economy (design doc 08 §3). Prices and shop weights for the
 * current item set; the doc 06 item-registry expansion will grow this table.
 * The three Kecleon counters' daily rotation is a pure seeded function, the
 * same stock for everyone. Sudowoodo's Wares are not rolled here at all:
 * api-time answers the day's stock (`WaresStockService`, #4598) and
 * `waresStockShelves` turns its rows into shelf entries.
 */
export interface ShopPricing {
    buyPrice: number;
    sellPrice: number;
    /** Relative chance of appearing in the daily rotation; 0 = never stocked. */
    shopWeight: number;
}

/** Derived from the item registry (doc 06) — prices tune there, not here. */
export const SHOP_PRICING: Record<string, ShopPricing> = Object.fromEntries(
    Object.values(ITEM_REGISTRY).map(item => [
        item.id,
        { buyPrice: item.buyPrice, sellPrice: item.sellPrice, shopWeight: item.shopWeight },
    ]),
);

export interface ShopStockEntry {
    itemKey: string;
    name: string;
    qty: number;
    buyPrice: number;
    sellPrice: number;
    /**
     * One-of-a-kind, so a "×1" beside its name is noise. True for swatches
     * (you own a wallpaper or you do not); the counter reads this rather than
     * asking which TAB it is on, which is what lets one tab mix a furniture
     * row from the day's stock with the swatch shelf (doc 31 §4 D1, the
     * Floor tab).
     */
    unique?: boolean;
    /**
     * Sold by the bundle (the workshop's bulk materials, doc 53 §2.3): one
     * buy adds this many to the bag, and `buyPrice` is the whole bundle's.
     */
    bundle?: number;
}

/**
 * The Wares counter's tab strip (doc 31 §4 D1 / §2.3).
 *
 * Nine of the ten come off the furniture row's own `category`; `wallpaper` is
 * the swatch registry's, which is why this union is wider than
 * `FurnitureCategory` rather than the same type reused.
 */
export type WaresCategory = FurnitureCategory | 'wallpaper' | 'emotes' | 'ground' | 'wardrobe';

/**
 * The Wares row that moves your whole base (design doc 33 §3, W5a).
 *
 * Not an item: nothing is added to a bag, nothing is sold back, and what it
 * grants is a different camp under your house. It is a SHELF here because
 * "the ground your base stands on" is a thing the Wares keeper sells, the
 * doc says it is a Wares row, and a shelf is what the counter already knows
 * how to render — the row's handler opens the same picker the cabin deed
 * opens, with a price on it.
 */
export const TERRAIN_WARE_ID = 'terrain-deed';

/**
 * The Friend Areas row (doc 65): the camps your Pokémon live in. Like the
 * ground row it is not an item — it opens the camp list, where each camp has
 * its own price. The cell shows the cheapest camp's price, and its info line
 * says "from".
 */
export const CAMP_WARE_ID = 'friend-areas';

/** The Ground shelf: Change of Ground at `BALANCE.terrainRepickPrice`, and Friend Areas. */
export function groundShelf(): ShopStockEntry[] {
    return [
        {
            itemKey: TERRAIN_WARE_ID,
            name: 'Change of Ground',
            qty: 1,
            buyPrice: BALANCE.terrainRepickPrice,
            // Nothing sells a camp back: the first pick was free and the
            // ground you are standing on is not stock.
            sellPrice: 0,
            unique: true,
        },
        {
            itemKey: CAMP_WARE_ID,
            name: 'Friend Areas',
            qty: 1,
            buyPrice: BALANCE.camps.price.meadow,
            sellPrice: 0,
            unique: true,
        },
    ];
}

/**
 * In tab order, which is doc 31 §4 D1's order and not alphabetical: indoor
 * furnishings first (the shelves you browse), then the surfaces you cover —
 * rugs, wallpaper, floor — last, because those are the ones you pick once.
 */
export const WARES_CATEGORIES: readonly { key: WaresCategory; label: string }[] = [
    { key: 'seating', label: 'Seating' },
    { key: 'tables', label: 'Tables' },
    { key: 'storage', label: 'Storage' },
    { key: 'wall-art', label: 'Wall art' },
    { key: 'statues', label: 'Statues' },
    { key: 'plants', label: 'Plants' },
    { key: 'outdoor', label: 'Outdoor' },
    { key: 'rugs', label: 'Rugs' },
    { key: 'wallpaper', label: 'Wallpaper' },
    { key: 'floor', label: 'Floor' },
    // Crafting (doc 53 §2.3): the stations, the basic tools, bulk
    // materials and the day's recipe scrolls. After the furnishing shelves,
    // because most of it is what you MAKE furnishings with.
    { key: 'workshop', label: 'Workshop' },
    // The ground itself (doc 33 §3, W5a) — after the surfaces you cover,
    // because it is the surface under all of them.
    { key: 'ground', label: 'Ground' },
    // Last, the two shelves that are not a THING for the house (doc 23
    // §11.4) — a hat and an emote go on you, not in a room.
    { key: 'wardrobe', label: 'Wardrobe' },
    { key: 'emotes', label: 'Emotes' },
] as const;

/**
 * The shelves that hold ART — every tab except Emotes, Ground and Wardrobe.
 *
 * The distinction earns its keep in exactly one place: the placeholder-art
 * ledger (doc 31 §7) groups by shop shelf so "what is missing from Seating"
 * carries between the two surfaces, and it can only do that for shelves
 * whose rows are pieces someone has to draw. An emote's art is a
 * SpriteCollab animation, a CDN portrait or a text glyph, and an
 * accessory is pixel rows in `accessories.config.ts` — there is no
 * placeholder to track and no row for the audit to file.
 *
 * Derived, not re-listed, so a new art shelf lands in both by default and
 * only a deliberate non-art tab has to be named here.
 */
export const WARES_ART_CATEGORIES: readonly { key: WaresCategory; label: string }[] =
    WARES_CATEGORIES.filter(tab => tab.key !== 'emotes' && tab.key !== 'ground' && tab.key !== 'wardrobe');

/**
 * Which shelf an id belongs on, or undefined for anything that is not sold at
 * the Wares counter. A swatch answers from its SECTION (a wall swatch is a
 * wallpaper, a floor swatch is a floor); everything else from the furniture
 * row's `category`.
 */
export function waresCategory(itemKey: string): WaresCategory | undefined {
    // The ground row is not furniture, not a swatch and not an item — it is
    // the camp under all three (doc 33 §3, W5a).
    if (itemKey === TERRAIN_WARE_ID || itemKey === CAMP_WARE_ID) return 'ground';
    if (wardrobeWareAccessory(itemKey)) return 'wardrobe';
    const swatch = getSwatchDef(itemKey);
    if (swatch) return swatch.section === 'wall' ? 'wallpaper' : 'floor';
    // An emote is not in ITEM_REGISTRY at all (doc 23 §11.4) — it takes no
    // bag slot and cannot be sold back — so it answers from its own registry.
    if (getEmoteDef(itemKey)) return 'emotes';
    // The Watering Can is the one Wares row that is neither furniture nor a
    // swatch (doc 31 §2.1, D4): a tool you keep in the bag, sold on the shelf
    // it belongs to — next to the flowers it is for. Answered here rather
    // than by giving the item a furniture category, which would also have put
    // it in the editor's palette and the Wares furniture candidates
    // (`isWaresRollCandidate`). The better cans sit
    // beside it.
    if (itemKey === WATERING_CAN_ID || GARDEN_CAN_IDS.includes(itemKey)) return 'plants';
    // The workshop's rows that are not furniture (doc 53 §2.3): a scroll is
    // a recipe, not an item, and its tools and bulk materials are the
    // shelf's whole point. The Crafting Table answers from its own row.
    if (scrollWareRecipe(itemKey) || WORKSHOP_STOCK.has(itemKey)) return 'workshop';
    return getFurnitureDef(itemKey)?.category;
}

/**
 * What KIND of thing a counter's row is, as one of the i18n keys of
 * the shop's kind table in en.json (owner playtest 2026-11-21: the Wares shelf mixed
 * emotes, furniture and cosmetics with nothing saying which was which).
 * The Buy panel draws it over the name. Every row any counter can show has
 * one: `shop.config.spec.ts` sweeps the Wares shelves and the item registry.
 *
 * Ordered like `waresCategory`: the rows that are not bag items first (an
 * emote, a Wardrobe piece, a swatch, the ground, a recipe), then the
 * workshop and garden stock, then the item registry's own category.
 */
export function wareKindKey(itemKey: string): string {
    if (getEmoteDef(itemKey)) return 'story.shop.kind.emote';
    if (wardrobeWareAccessory(itemKey)) return 'story.shop.kind.cosmetic';
    const swatch = getSwatchDef(itemKey);
    if (swatch) return swatch.section === 'wall' ? 'story.shop.kind.wallpaper' : 'story.shop.kind.flooring';
    if (itemKey === TERRAIN_WARE_ID) return 'story.shop.kind.land';
    if (itemKey === CAMP_WARE_ID) return 'story.shop.kind.camp';
    if (scrollWareRecipe(itemKey)) return 'story.shop.kind.recipe';
    if (itemKey === WATERING_CAN_ID || GARDEN_CAN_IDS.includes(itemKey)) return 'story.shop.kind.gardenTool';
    const furniture = getFurnitureDef(itemKey);
    if (furniture) {
        if (furniture.station) return 'story.shop.kind.station';
        return isFlowerRow(itemKey) ? 'story.shop.kind.flower' : 'story.shop.kind.furniture';
    }
    const item = ITEM_REGISTRY[itemKey];
    if (!item) return 'story.shop.kind.item';
    if (item.megaStone) return 'story.shop.kind.megaStone';
    return ITEM_KIND_KEYS[item.category];
}

/**
 * An item's kind by its registry category, spelled out key by key so the
 * story-key validator sees each one and `tsc` fails a category added to
 * `ItemCategoryId` without a row here.
 */
const ITEM_KIND_KEYS: Readonly<Record<ItemCategoryId, string>> = {
    food: 'story.shop.kind.food',
    berry: 'story.shop.kind.berry',
    seed: 'story.shop.kind.seed',
    orb: 'story.shop.kind.orb',
    drink: 'story.shop.kind.drink',
    held: 'story.shop.kind.held',
    tm: 'story.shop.kind.tm',
    throwable: 'story.shop.kind.throwable',
    key: 'story.shop.kind.key',
    box: 'story.shop.kind.box',
    furniture: 'story.shop.kind.furniture',
    material: 'story.shop.kind.material',
    tool: 'story.shop.kind.tool',
    egg: 'story.shop.kind.egg',
    exclusive: 'story.shop.kind.exclusive',
};

const MIN_STOCK = 6;
const MAX_STOCK = 10;

/** The TM counter (purple Kecleon) carries fewer, pricier entries. */
const TM_MIN_STOCK = 4;
const TM_MAX_STOCK = 6;

/**
 * What the green counter stocks EVERY day, before its roll. Each staple is
 * the day's first rows, `BALANCE.greenCounterStapleQty` copies each, inside
 * the counter's 6–10 rows; the roll fills the rest from everything else
 * (`rolledShopCandidates`). A staple is still one of the counter's
 * candidates (`dailyShopCandidates`), so the Spring's "where to find it"
 * names the counter for it.
 *
 * None today. The Apple was one from 2026-12-06 (players' request: "food is
 * never optional") to 2026-12-09, when the owner took it off (food supply
 * audit, `docs/audit/food-supply.md`): with Explorers of Sky's belly drain an
 * early run needs no food, and the staple was the largest share of the
 * Apples a player ended each dungeon with. The Apple is back in the day's
 * roll at its `shopWeight`, and every clear still delivers two
 * (`BALANCE.shopFoodRestock`).
 */
export const GREEN_COUNTER_STAPLES: readonly string[] = [];

/** The two rolled Kecleon counters (the mega counter carries its whole catalog). */
export type RolledShopKind = Exclude<KecleonShopKind, 'megas'>;

/**
 * Every stock size a rolled counter's day can have, one entry per value of
 * its size draw, so each entry is equally likely (a size the cap reaches
 * twice is listed twice). `rankTier` adds one entry per three tiers, held to
 * the counter's maximum (doc 04). `dailyShopStock` indexes this with its
 * first draw; `treasure-rates.ts` reads it for the odds.
 */
export function dailyShopStockSizes(kind: RolledShopKind, rankTier: number): number[] {
    const [minStock, maxStock, rankStep] =
        kind === 'tms' ? [TM_MIN_STOCK, TM_MAX_STOCK, 3] : [MIN_STOCK, MAX_STOCK, 3];
    const bonus = Math.floor(rankTier / rankStep);
    return Array.from({ length: maxStock - minStock + 1 }, (_, i) =>
        Math.min(maxStock, minStock + i + bonus),
    );
}

/**
 * Each rolled counter's candidates, built once. `SHOP_PRICING` and the
 * registry are fixed when their modules load, and past 1,020 rows V8 holds
 * each as a dictionary, where every `Object.entries` walk costs about ten
 * times what it did (doc 06 section 3.11's discs took both to 1,115).
 */
const SHOP_CANDIDATES = new Map<RolledShopKind, readonly [string, ShopPricing][]>();

/**
 * What a rolled counter draws from, with each row's weight, in the order the
 * draw walks them. Each counter carries exactly its own category: green
 * Kecleon consumables + ordinary held items, purple TMs. Furniture is
 * Sudowoodo's, from api-time's stock, never rolled here. Mega stones always
 * sit at their own counter (`dailyShopStock`'s `megas` branch). Crafting
 * materials and tools are never a daily roll: they are sold from a fixed
 * workshop shelf (doc 53 §2.3). `shopWeight: 0` already keeps them out; this
 * filter stops a later weight from putting a Saw in the rotation. Evolution
 * items are kept off by their `shopWeight: 0` alone (`treasure-rates.spec.ts`
 * holds that).
 */
export function dailyShopCandidates(kind: RolledShopKind): [string, ShopPricing][] {
    let candidates = SHOP_CANDIDATES.get(kind);
    if (!candidates) {
        candidates = Object.entries(SHOP_PRICING).filter(([key, p]) => {
            const item = ITEM_REGISTRY[key];
            if (!item || p.shopWeight <= 0 || item.megaStone) return false;
            if (item.category === 'material' || item.category === 'tool') return false;
            if (item.category === 'furniture') return false;
            return (item.category === 'tm') === (kind === 'tms');
        });
        SHOP_CANDIDATES.set(kind, candidates);
    }
    return candidates.map(([key, p]) => [key, p]);
}

/** The staples a rolled counter lists every day: the green counter's, none at the TM counter. */
export function shopStaples(kind: RolledShopKind): readonly string[] {
    return kind === 'items' ? GREEN_COUNTER_STAPLES : [];
}

/**
 * What a rolled counter's draw walks once its staples are on the shelf: its
 * candidates less the staples, in the same order and weights.
 */
export function rolledShopCandidates(kind: RolledShopKind): [string, ShopPricing][] {
    const staples = new Set(shopStaples(kind));
    return dailyShopCandidates(kind).filter(([key]) => !staples.has(key));
}

/**
 * A Kecleon counter's day stock, seeded by hash(dateUtc + 'shop') so every
 * player sees the same rotation (doc 08 §3). `rankTier` grows only its SIZE,
 * never a price: one more row per three tiers (`floor(tier / 3)`), capped at
 * the counter's maximum, so Normal and Bronze get the green counter's 6–10
 * rows and Master and Guildmaster three more, up to 10 (the TM counter 4–6,
 * up to 6). The Mega counter ignores it. Sudowoodo's Wares are not one of
 * these counters: their day stock is api-time's (`WaresStockService`). The
 * green counter's first rows are its staples (`GREEN_COUNTER_STAPLES`, none
 * today), counted inside that size.
 *
 * Seeds from whatever key it is handed and reads no clock. Which day that is
 * belongs to the caller: the Kecleon shop passes `DailyCycleService`'s day,
 * the game day on `ServerClock` (02:00 America/New_York).
 *
 * @param dateUtc - a game day key, e.g. '2026-07-04'. The name predates the
 *   game day; the value is only a `YYYY-MM-DD` label.
 * @param rankTier - Team rank tier, 1–10 (`rankForRp(rp).tier`); higher tiers get bigger stock
 * @param kind - Which Kecleon counter (items/tms/megas)
 * @param refreshCount - How many times the shop was refreshed today (default 0)
 */
export function dailyShopStock(
    dateUtc: string,
    rankTier = 0,
    kind: KecleonShopKind = 'items',
    refreshCount = 0,
): ShopStockEntry[] {
    // Mega stones (2026-07-16): the whole catalog is ALWAYS in stock at the
    // mega counter — a gated mode-switch item you should be able to seek out,
    // not wait weeks for a daily roll. Sorted by name, one each.
    if (kind === 'megas') {
        return Object.values(ITEM_REGISTRY)
            .filter(item => item.megaStone)
            .sort((a, b) => a.name.localeCompare(b.name))
            .map(item => ({
                itemKey: item.id,
                name: item.name,
                qty: 1,
                buyPrice: item.buyPrice,
                sellPrice: item.sellPrice,
            }));
    }

    // No town counter sells evolution items (owner, 2026-12-04): one counter
    // price flattens a Water Stone and a Reaper Cloth to one value. Their
    // `shopWeight: 0` keeps them off this roll (`dailyShopCandidates`); they
    // come from a dungeon's evolution stall (`evolution-stall.config.ts`),
    // the tier-2 deposit boxes and 5-star notices.

    // Distinct seed per counter so the brothers rotate independently.
    // Refresh count is included so each refresh gives a different roll.
    const suffix = kind === 'tms' ? '-tm' : '';
    const seedSuffix = refreshCount > 0 ? `-refresh${refreshCount}` : '';
    const rng = mulberry32(hashString(`${dateUtc}shop${suffix}${seedSuffix}`));
    const sizes = dailyShopStockSizes(kind, rankTier);
    const size = sizes[Math.floor(rng() * sizes.length)];
    // The staples first, spending no draw, so the roll after them is the
    // same stream on every rank (a bigger stock still extends a smaller one).
    const stock: ShopStockEntry[] = shopStaples(kind).flatMap(key => {
        const pricing = SHOP_PRICING[key];
        if (!pricing) return [];
        return [{
            itemKey: key,
            name: ITEM_CONFIGS[key]?.name ?? key,
            qty: stockQty(key, BALANCE.greenCounterStapleQty),
            buyPrice: pricing.buyPrice,
            sellPrice: pricing.sellPrice,
        }];
    });
    const candidates = rolledShopCandidates(kind);
    const picked = new Set<string>();

    while (stock.length < size && picked.size < candidates.length) {
        const total = candidates
            .filter(([key]) => !picked.has(key))
            .reduce((sum, [, p]) => sum + p.shopWeight, 0);
        let roll = rng() * total;
        for (const [key, pricing] of candidates) {
            if (picked.has(key)) continue;
            roll -= pricing.shopWeight;
            if (roll <= 0) {
                picked.add(key);
                stock.push({
                    itemKey: key,
                    name: ITEM_CONFIGS[key]?.name ?? key,
                    qty: stockQty(key, 1 + Math.floor(rng() * 3)),
                    buyPrice: pricing.buyPrice,
                    sellPrice: pricing.sellPrice,
                });
                break;
            }
        }
    }

    return stock;
}

/**
 * One delivery after a dungeon clear (`shared/lib/records/food-restock.ts`):
 * `BALANCE.shopFoodRestock.rows`, the same every time (owner, 2026-12-06:
 * 2 Apples, 2 Oran Berries and 1 Elixir), each at the counter's price times
 * `priceFactor` (`foodRestockPriceFactor`: dearer for each further delivery
 * that day), rounded, never under the list price.
 */
export function foodRestockStock(priceFactor = 1): ShopStockEntry[] {
    const factor = Math.max(1, priceFactor);
    return BALANCE.shopFoodRestock.rows.flatMap(({ itemKey, qty }) => {
        const pricing = SHOP_PRICING[itemKey];
        if (!pricing) return [];
        return [{
            itemKey,
            name: ITEM_CONFIGS[itemKey]?.name ?? itemKey,
            qty,
            buyPrice: Math.round(pricing.buyPrice * factor),
            sellPrice: pricing.sellPrice,
        }];
    });
}

/**
 * The green counter's shelf with the delivery on it: ONE cell per ware, so
 * an Apple from the day's roll and an Apple from the delivery are one
 * Apple cell. The day's copies sell first, at the day's price; once they are
 * gone the cell sells the delivery's, at its price. A delivered ware the day
 * does not list comes after the day's rows, in the delivery's order.
 * `fromDelivery` says which source the cell's next copy comes from.
 */
export function shelfWithDelivery(
    day: readonly ShopStockEntry[],
    delivery: readonly ShopStockEntry[],
): (ShopStockEntry & { fromDelivery: boolean })[] {
    const delivered = new Map(delivery.map(row => [row.itemKey, row]));
    const onShelf = new Set(day.map(row => row.itemKey));
    const shelved = day.map(row => {
        const extra = delivered.get(row.itemKey);
        if (!extra || extra.qty <= 0) return { ...row, fromDelivery: false };
        if (row.qty > 0) return { ...row, qty: row.qty + extra.qty, fromDelivery: false };
        return { ...extra, fromDelivery: true };
    });
    const added = delivery.filter(row => !onShelf.has(row.itemKey)).map(row => ({ ...row, fromDelivery: true }));
    return [...shelved, ...added];
}

/**
 * How many copies of `itemKey` one stock lists: the roll, held to the row's
 * `maxPerStock` (owner playtest 2026-11-29: three Farsight Specs on one
 * counter). The caller spends its draw before asking, so a cap trims this
 * row and never moves the rest of the stock. A Kecleon counter and a
 * dungeon stall both ask here.
 */
export function stockQty(itemKey: string, rolled: number): number {
    const cap = ITEM_REGISTRY[itemKey]?.maxPerStock;
    return cap === undefined ? rolled : Math.max(1, Math.min(rolled, cap));
}

/** A Kecleon counter: the three `dailyShopStock` rolls. Sudowoodo's Wares are api-time's. */
export type KecleonShopKind = Exclude<ShopKind, 'wares'>;

/**
 * Whether an item is a furniture candidate for the Wares counter's day stock:
 * a furniture row with a shop weight, never a mega stone, and never a piece a
 * recipe makes (`isCraftGated`, doc 53 §13 Q2). `scripts/generate-market-items.ts`
 * emits exactly these rows into pmd-contracts' `WARES_CATALOG`, which
 * api-time rolls the day's stock from (#4598).
 */
export function isWaresRollCandidate(itemId: string): boolean {
    const item = ITEM_REGISTRY[itemId];
    if (!item) return false;
    return (
        item.category === 'furniture' &&
        item.shopWeight > 0 &&
        item.megaStone !== true &&
        !isCraftGated('furniture', itemId)
    );
}

/**
 * The swatch shelf at the Wares counter (doc 22 §5.3). Deliberately NOT a
 * daily roll: like the mega counter, the whole catalogue you have EARNED is
 * always there. What varies between players is which dungeons they cleared,
 * which is the fiction gating the list — "you can only decorate with a place
 * you remember" — not a dice roll they have to wait out.
 *
 * The fit table (#4727) then decides what of that is OFFERED: an
 * `unsuited` theme is left off (it still sells back, through the bag), and
 * the rest sort `best` first, then by id, so two saves with the same clears
 * render the same shelf.
 */
export function swatchShelf(
    cleared: ReadonlySet<string>,
    fit: SwatchFitTable = SWATCH_FIT,
): ShopStockEntry[] {
    return unlockedSwatches(cleared)
        .filter(swatch => swatchOffered(swatch, fit))
        .sort((a, b) => compareSwatchFit(a, b, fit))
        .map(swatch => {
            const pricing = SHOP_PRICING[swatch.id];
            return {
                itemKey: swatch.id,
                name: ITEM_CONFIGS[swatch.id]?.name ?? swatch.id,
                qty: 1,
                buyPrice: pricing?.buyPrice ?? BALANCE.wallpaperPrice,
                sellPrice: pricing?.sellPrice ?? BALANCE.swatchSellPrice,
                unique: true,
            };
        });
}

/**
 * The emote shelf at the Wares counter (doc 23 §11.4).
 *
 * Not a daily roll, for the swatch shelf's reasons: the catalogue is the
 * same for everyone, what varies is what you have bought, and a cosmetic you
 * might have to wait a week for is a cosmetic you stop looking for.
 *
 * An OWNED row leaves the shelf, as the Watering Can does — there is no
 * second copy of an emote to want, and a row you cannot buy is a row that
 * reads as broken. Prices come from the registry's tier, so an animation
 * costs more than a glyph without this table knowing why.
 *
 * Faces come first (owner, 2026-12-21), then the rest in registry order.
 * `owned` is one Pokémon's (`EmoteService.ownedBy`): a face is sold per
 * Pokémon.
 *
 * `sellPrice` is 0 and every row is `unique`: emotes have no sell side
 * (they never enter the bag), which the counter states rather than
 * offering a Sell button that refuses.
 */
export function emoteShelf(owned: ReadonlySet<string>): ShopStockEntry[] {
    const faceFirst = (def: EmoteDef) => (def.kind === 'portrait' ? 0 : 1);
    return shopEmotes()
        .filter(def => !owned.has(def.id))
        .sort((a, b) => faceFirst(a) - faceFirst(b))
        .map(def => ({
            itemKey: def.id,
            name: def.id,
            qty: 1,
            buyPrice: emotePrice(def),
            sellPrice: 0,
            unique: true,
        }));
}

/**
 * The garden shelf at the Wares counter (doc 31 §2.1, D4) — a Watering Can
 * and whichever Wild variants the Garden Ledger has earned.
 *
 * Not a daily roll, for the two reasons the swatch shelf is not one. The can
 * is a TOOL the whole feature is gated on ("one-time buy"), and a tool you
 * might have to wait a week for is a feature you might have to wait a week
 * for. The Wild rows are a REWARD — what varies between players is what they
 * have bred, which is the fiction gating the list, not a dice roll they have
 * to sit out.
 *
 * The cans are a ladder (doc 31 v2): the plain can, then Copper, then Gold
 * (`GARDEN_CAN_IDS`). The shelf offers the one can above the best the player
 * owns, so a new player sees the plain can, its owner the Copper can, and an
 * owner of the Gold can none. Owning is what makes "one-time" true: a can
 * you hold is never offered again. Sorted by id, so two saves with the same
 * ledger render the same shelf.
 */
export function gardenShelf(options: {
    /** The bag/storage already holds a Watering Can. */
    ownsWateringCan: boolean;
    /** The better cans (`GARDEN_CAN_IDS`) the bag/storage already holds. */
    ownedCans?: readonly string[];
    /** Wild furniture ids unlocked (`unlockedWildRows` off the ledger). */
    wildRows: readonly string[];
}): ShopStockEntry[] {
    const entries: ShopStockEntry[] = [];
    const ladder = [WATERING_CAN_ID, ...GARDEN_CAN_IDS];
    const owned = new Set(options.ownedCans ?? []);
    if (options.ownsWateringCan) owned.add(WATERING_CAN_ID);
    const best = ladder.reduce((top, id, index) => (owned.has(id) ? index : top), -1);
    const next = ladder[best + 1];
    const can = next ? ITEM_REGISTRY[next] : undefined;
    if (next && can) {
        entries.push({
            itemKey: next,
            name: ITEM_CONFIGS[next]?.name ?? can.name,
            qty: 1,
            buyPrice: can.buyPrice,
            sellPrice: can.sellPrice,
            unique: true,
        });
    }
    for (const rowId of options.wildRows) {
        const pricing = SHOP_PRICING[rowId];
        const def = getFurnitureDef(rowId);
        if (!pricing || !def) continue;
        entries.push({
            itemKey: rowId,
            name: ITEM_CONFIGS[rowId]?.name ?? def.label,
            qty: 1,
            buyPrice: pricing.buyPrice,
            sellPrice: pricing.sellPrice,
            // Unlike the can, a Wild bed is something you plant a bed OF —
            // the shelf keeps stocking it, so it is not one-of-a-kind and
            // shows its count like any other flower row.
        });
    }
    return entries.sort((a, b) => a.itemKey.localeCompare(b.itemKey));
}

const ROTATING_BREEDS: readonly FlowerSpeciesRow[] = Object.values<FlowerSpeciesRow>(FLOWER_SPECIES_ROWS)
    .filter(row => row.firstSeed.kind === 'rotation' && !row.retired);

/**
 * The breeds nothing else hands out, taking turns on the garden shelf (the
 * owner, 2026-12-22): `BALANCE.gardenV2.seedBreedsPerDay` of them a day, both
 * stock beds of each, because a breed's colors come from crossing the two.
 *
 * A fixed round, not a roll: everyone sees the same breeds on a day, and
 * nobody waits longer than one round for the flower they want.
 *
 * @param dayKey - the game day, `YYYY-MM-DD`. Anything else is an empty shelf.
 */
export function flowerSeedShelf(dayKey: string): ShopStockEntry[] {
    const day = Date.parse(`${dayKey}T00:00:00Z`) / 86_400_000;
    if (!Number.isInteger(day) || !ROTATING_BREEDS.length) return [];
    const count = Math.min(BALANCE.gardenV2.seedBreedsPerDay, ROTATING_BREEDS.length);
    return Array.from({ length: count }, (_, i) => ROTATING_BREEDS[(day * count + i) % ROTATING_BREEDS.length])
        .flatMap(row => Object.keys(row.beds).filter(id => id !== row.wildRow))
        .flatMap(id => {
            const pricing = SHOP_PRICING[id];
            if (!pricing) return [];
            return [{
                itemKey: id,
                name: ITEM_CONFIGS[id]?.name ?? id,
                qty: 1,
                buyPrice: pricing.buyPrice,
                sellPrice: pricing.sellPrice,
            }];
        });
}

/**
 * A Wardrobe shelf row's id: the accessory id behind a prefix, because the
 * accessory catalogue and the item registry are separate namespaces and a
 * `crown` or a `medal` is one rename away from meaning both.
 */
const WARDROBE_WARE_PREFIX = 'wardrobe:';

export function wardrobeWareId(accessoryId: string): string {
    return `${WARDROBE_WARE_PREFIX}${accessoryId}`;
}

/** The Wares accessory a shelf row sells, or undefined for any other row. */
export function wardrobeWareAccessory(itemKey: string): AccessoryDefinition | undefined {
    if (!itemKey.startsWith(WARDROBE_WARE_PREFIX)) return undefined;
    const id = itemKey.slice(WARDROBE_WARE_PREFIX.length);
    return ACCESSORIES.find(def => def.id === id && isEarnedAccessory(def) && def.earnedBy === WARDROBE_WARES);
}

/** What a Wares accessory costs — its tier's `BALANCE.wardrobePrice`. */
export function wardrobePrice(def: AccessoryDefinition): number {
    return BALANCE.wardrobePrice[def.waresTier ?? 'plain'];
}

/**
 * A recipe scroll's shelf id: the recipe id behind a prefix, because a
 * scroll is not an item (doc 53 §3.3) and a recipe id is usually its
 * output's item id — `plank` the scroll and `plank` the board must never be
 * the same cell.
 */
const SCROLL_WARE_PREFIX = 'scroll:';

export function scrollWareId(recipeId: string): string {
    return `${SCROLL_WARE_PREFIX}${recipeId}`;
}

/** The recipe a scroll row teaches, or undefined for any other row. */
export function scrollWareRecipe(itemKey: string): CraftRecipeDef | undefined {
    if (!itemKey.startsWith(SCROLL_WARE_PREFIX)) return undefined;
    const recipe = getCraftRecipe(itemKey.slice(SCROLL_WARE_PREFIX.length));
    return recipe?.learn === 'scroll' ? recipe : undefined;
}

/**
 * Whether a recipe's output is crafted rather than bought (the owner,
 * 2026-10-05, reversing doc 53 §13 Q2): "You can sell them, but not buy
 * them typically." THE one rule every shelf that sells a piece asks — the
 * Wares furniture candidates and the Wardrobe catalogue that
 * `scripts/generate-market-items.ts` emits into `WARES_CATALOG` for
 * api-time's roll — so a recipe added to `CRAFT_RECIPES` takes its piece off
 * the counter with no row edited.
 *
 * Furniture and wardrobe pieces only. A tool or a refined material is crafting
 * STOCK, and the workshop's own rows decide which of those it sells.
 *
 * Selling is untouched: an owned piece sells back at its band's price, as it
 * always did.
 */
export function isCraftGated(kind: 'furniture' | 'accessory', id: string): boolean {
    return (kind === 'furniture' ? CRAFT_GATED_FURNITURE : CRAFT_GATED_ACCESSORIES).has(id);
}

const CRAFT_GATED_FURNITURE: ReadonlySet<string> = new Set(
    CRAFT_RECIPES.filter(recipe => recipe.output.kind === 'furniture').map(recipe => recipe.output.id),
);

const CRAFT_GATED_ACCESSORIES: ReadonlySet<string> = new Set(
    CRAFT_RECIPES.filter(recipe => recipe.output.kind === 'accessory').map(recipe => recipe.output.id),
);

/**
 * The stations the workshop shelf sells: the Crafting Table, and nothing
 * else since it took over the other five (the owner, 2026-12-22). Upgrading
 * it opens their trades (`CRAFT_TABLE_UPGRADES`).
 */
export const WORKSHOP_STATIONS: readonly string[] = [CRAFTING_TABLE_ID];

/**
 * The basic tools the workshop sells (doc 53 §2.3): what the starter recipes
 * and the first ingot need. The Hammer is made bare-handed and the Saw with
 * it, but a first craft should not wait on a first craft; the Tongs are the
 * one tool between a new table and its first nails (plank → ingot → nails).
 * Every other tool is a recipe.
 */
export const WORKSHOP_TOOLS: readonly string[] = ['hammer', 'saw', 'tongs'];

/**
 * The bulk materials (doc 53 §2.3): what the starter recipes are made of,
 * plus Leather, which no dungeon hauls.
 */
export const WORKSHOP_MATERIALS: readonly string[] = ['wood', 'plant_fiber', 'leather'];

const WORKSHOP_STOCK: ReadonlySet<string> = new Set([...WORKSHOP_TOOLS, ...WORKSHOP_MATERIALS]);

/**
 * The workshop shelf at the Wares counter (doc 53 §2.3), on the
 * `gardenShelf` pattern: fixed rows, never part of the day's stock.
 *
 * - The Crafting Table until you own one (bag, storage or placed), and each
 *   basic tool until you own it (bag or storage). The Watering Can's one-time rule: a row you
 *   own leaves the shelf.
 * - The bulk materials, always, `BALANCE.crafting.workshopBundle` at a time.
 *
 * The day's recipe scrolls are on the same shelf, but they are not built
 * here: they are rows of api-time's day stock (`waresStockShelves`).
 *
 * Nothing here is ledgered as a sale: owning is what takes a row off, and
 * the bulk rows never run out.
 */
export function workshopShelf(options: {
    /** The `WORKSHOP_STATIONS` ids in the bag, in storage, or placed on the plot. */
    ownedStations: ReadonlySet<string>;
    /** Tool ids held in the bag or storage. */
    ownedTools: ReadonlySet<string>;
}): ShopStockEntry[] {
    const entries: ShopStockEntry[] = [];
    const itemRow = (itemKey: string): ShopStockEntry | undefined => {
        const item = ITEM_REGISTRY[itemKey];
        if (!item) return undefined;
        return {
            itemKey,
            name: ITEM_CONFIGS[itemKey]?.name ?? item.name,
            qty: 1,
            buyPrice: item.buyPrice,
            sellPrice: item.sellPrice,
            unique: true,
        };
    };
    for (const stationId of WORKSHOP_STATIONS) {
        if (options.ownedStations.has(stationId)) continue;
        const station = itemRow(stationId);
        if (station) entries.push(station);
    }
    for (const toolId of WORKSHOP_TOOLS) {
        if (options.ownedTools.has(toolId)) continue;
        const tool = itemRow(toolId);
        if (tool) entries.push(tool);
    }
    const bundle = BALANCE.crafting.workshopBundle;
    for (const materialId of WORKSHOP_MATERIALS) {
        const material = itemRow(materialId);
        if (!material) continue;
        entries.push({ ...material, buyPrice: material.buyPrice * bundle, bundle });
    }
    return entries;
}

/** Today's Wares rows, split the way the counter shelves them. */
export interface WaresStockShelves {
    /** The furniture rows: bag items, ledgered as sales (`shop-sales.ts`). */
    furniture: ShopStockEntry[];
    /** The Wardrobe pieces this player does not own yet. */
    wardrobe: ShopStockEntry[];
    /** The Workshop's recipe scrolls this player does not know yet. */
    scrolls: ShopStockEntry[];
}

/**
 * api-time's day stock for Sudowoodo Wares (`GET /pmd/wares`, #4598) as
 * shelf entries. The server rolled the list; this only turns each row into
 * what the counter renders, at the server's list price and quantity.
 *
 * What the player already owns (a Wardrobe piece) or knows (a recipe) is
 * dropped AFTER the server's roll, so it never changes what anyone else is
 * offered. A row this build cannot name (an id from a newer catalogue, which
 * this client could neither draw nor grant) is left off rather than shown as
 * a bare id, and so is a retired one: older builds still sell it.
 */
export function waresStockShelves(
    rows: WaresStockResponse['rows'],
    have: {
        /** Accessory ids this player owns (`WardrobeOwnershipService.owned`). */
        ownedAccessories: ReadonlySet<string>;
        /** Recipe ids this player knows (`CraftingService.known`). */
        knownRecipes: ReadonlySet<string>;
    },
): WaresStockShelves {
    const shelves: WaresStockShelves = { furniture: [], wardrobe: [], scrolls: [] };
    for (const row of rows) {
        const piece = wardrobeWareAccessory(row.itemKey);
        if (piece) {
            if (have.ownedAccessories.has(piece.id)) continue;
            shelves.wardrobe.push({
                itemKey: row.itemKey,
                name: piece.id,
                qty: 1,
                buyPrice: row.buyPrice,
                sellPrice: 0,
                unique: true,
            });
            continue;
        }
        const recipe = scrollWareRecipe(row.itemKey);
        if (recipe) {
            if (have.knownRecipes.has(recipe.id) || !isCraftOffered(recipe)) continue;
            shelves.scrolls.push({
                itemKey: row.itemKey,
                name: recipe.id,
                qty: 1,
                buyPrice: row.buyPrice,
                // Never a bag item, so nothing to sell back (doc 53 §3.3).
                sellPrice: 0,
                unique: true,
            });
            continue;
        }
        const item = ITEM_REGISTRY[row.itemKey];
        if (item?.category !== 'furniture' || item.retired) continue;
        shelves.furniture.push({
            itemKey: row.itemKey,
            name: ITEM_CONFIGS[row.itemKey]?.name ?? item.name,
            qty: row.qty,
            buyPrice: row.buyPrice,
            sellPrice: item.sellPrice,
        });
    }
    return shelves;
}
