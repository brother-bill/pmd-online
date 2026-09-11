import { ITEM_CONFIGS } from '../types/dungeon-item-types';
import { ITEM_REGISTRY } from './item-registry';
import { BALANCE } from './balance.config';
import { unlockedSwatches } from './swatch-registry';

/**
 * Kecleon shop economy (design doc 08 §3). Prices and shop weights for the
 * current item set; the doc 06 item-registry expansion will grow this table.
 * The daily rotation is a pure seeded function — same stock for everyone.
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
}

const MIN_STOCK = 6;
const MAX_STOCK = 10;

/** The TM counter (purple Kecleon) carries fewer, pricier entries. */
const TM_MIN_STOCK = 4;
const TM_MAX_STOCK = 6;

/**
 * The shop brothers split the counter like the original game: green
 * Kecleon sells consumables/held items, purple Kecleon sells TMs.
 *
 * 'wares' (doc 22 §5.2) is the fourth counter — the cousin, who has
 * opinions about that — and sells home furniture. Its swatch catalogue is
 * NOT part of the daily roll; see `unlockedSwatches`.
 */
export type ShopKind = 'items' | 'tms' | 'megas' | 'wares';

function hashString(s: string): number {
    let h = 2166136261;
    for (let i = 0; i < s.length; i++) {
        h ^= s.charCodeAt(i);
        h = Math.imul(h, 16777619);
    }
    return h >>> 0;
}

function mulberry32(seed: number): () => number {
    let a = seed;
    return () => {
        a |= 0;
        a = (a + 0x6d2b79f5) | 0;
        let t = Math.imul(a ^ (a >>> 15), 1 | a);
        t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
}

/**
 * The day's shop stock, seeded by hash(dateUTC + 'shop') so every player
 * sees the same rotation (doc 08 §3). `rankTier` grows stock size later
 * (doc 04); tier 0 = 6–10 entries.
 *
 * @param dateUtc - e.g. '2026-07-04' (new Date().toISOString().slice(0, 10))
 */
export function dailyShopStock(
    dateUtc: string,
    rankTier = 0,
    kind: ShopKind = 'items',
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

    // Distinct seed per counter so the brothers rotate independently
    const suffix = kind === 'tms' ? '-tm' : kind === 'wares' ? '-wares' : '';
    const rng = mulberry32(hashString(`${dateUtc}shop${suffix}`));
    const [minStock, maxStock, rankStep] =
        kind === 'tms'
            ? [TM_MIN_STOCK, TM_MAX_STOCK, 3]
            : kind === 'wares'
              ? [BALANCE.wareStockSize.min, BALANCE.wareStockSize.max, BALANCE.wareStockSize.perRankTiers]
              : [MIN_STOCK, MAX_STOCK, 3];
    const size = Math.min(
        maxStock,
        minStock + Math.floor(rng() * (maxStock - minStock + 1)) + Math.floor(rankTier / rankStep),
    );

    // Each counter carries exactly its own category: green Kecleon
    // consumables + ordinary held items, purple TMs, the cousin furniture.
    // Mega stones always sit at their own counter (handled above).
    const candidates = Object.entries(SHOP_PRICING).filter(([key, p]) => {
        const item = ITEM_REGISTRY[key];
        if (!item || p.shopWeight <= 0 || item.megaStone) return false;
        if (kind === 'wares') return item.category === 'furniture';
        if (item.category === 'furniture') return false;
        return (item.category === 'tm') === (kind === 'tms');
    });
    const stock: ShopStockEntry[] = [];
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
                    qty: 1 + Math.floor(rng() * 3),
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
 * The swatch shelf at the Wares counter (doc 22 §5.3). Deliberately NOT a
 * daily roll: like the mega counter, the whole catalogue you have EARNED is
 * always there. What varies between players is which dungeons they cleared,
 * which is the fiction gating the list — "you can only decorate with a place
 * you remember" — not a dice roll they have to wait out.
 *
 * Sorted by id so two saves with the same clears render the same shelf.
 */
export function swatchShelf(cleared: ReadonlySet<string>): ShopStockEntry[] {
    return unlockedSwatches(cleared)
        .map(swatch => {
            const pricing = SHOP_PRICING[swatch.id];
            return {
                itemKey: swatch.id,
                name: ITEM_CONFIGS[swatch.id]?.name ?? swatch.id,
                qty: 1,
                buyPrice: pricing?.buyPrice ?? BALANCE.wallpaperPrice,
                sellPrice: pricing?.sellPrice ?? BALANCE.swatchSellPrice,
            };
        })
        .sort((a, b) => a.itemKey.localeCompare(b.itemKey));
}
