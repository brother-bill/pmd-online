import { ITEM_CONFIGS } from '../types/dungeon-item-types';
import { ITEM_REGISTRY } from './item-registry';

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
 */
export type ShopKind = 'items' | 'tms' | 'megas';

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
    const rng = mulberry32(hashString(`${dateUtc}shop${kind === 'tms' ? '-tm' : ''}`));
    const [minStock, maxStock] =
        kind === 'tms' ? [TM_MIN_STOCK, TM_MAX_STOCK] : [MIN_STOCK, MAX_STOCK];
    const size = Math.min(
        maxStock,
        minStock + Math.floor(rng() * (maxStock - minStock + 1)) + Math.floor(rankTier / 3),
    );

    // Green Kecleon carries consumables + ordinary held items — never TMs
    // (purple counter) and never mega stones (their own counter).
    const candidates = Object.entries(SHOP_PRICING).filter(([key, p]) => {
        const item = ITEM_REGISTRY[key];
        if (!item || p.shopWeight <= 0 || item.megaStone) return false;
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
