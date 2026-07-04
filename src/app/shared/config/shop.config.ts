import { ITEM_CONFIGS } from '../types/dungeon-item-types';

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

export const SHOP_PRICING: Record<string, ShopPricing> = {
    oran_berry: { buyPrice: 50, sellPrice: 15, shopWeight: 10 },
    sitrus_berry: { buyPrice: 150, sellPrice: 45, shopWeight: 5 },
    apple_red: { buyPrice: 40, sellPrice: 10, shopWeight: 10 },
    elixir: { buyPrice: 120, sellPrice: 35, shopWeight: 6 },
    max_elixir: { buyPrice: 350, sellPrice: 100, shopWeight: 2 },
    blast_seed: { buyPrice: 90, sellPrice: 25, shopWeight: 6 },
    sleep_seed: { buyPrice: 80, sellPrice: 25, shopWeight: 6 },
    reviver_seed: { buyPrice: 500, sellPrice: 150, shopWeight: 3 },
    petrify_orb: { buyPrice: 200, sellPrice: 60, shopWeight: 4 },
    escape_orb: { buyPrice: 150, sellPrice: 45, shopWeight: 5 },
    wonder_orb: { buyPrice: 250, sellPrice: 75, shopWeight: 3 },
};

export interface ShopStockEntry {
    itemKey: string;
    name: string;
    qty: number;
    buyPrice: number;
    sellPrice: number;
}

const MIN_STOCK = 6;
const MAX_STOCK = 10;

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
export function dailyShopStock(dateUtc: string, rankTier = 0): ShopStockEntry[] {
    const rng = mulberry32(hashString(`${dateUtc}shop`));
    const size = Math.min(
        MAX_STOCK,
        MIN_STOCK + Math.floor(rng() * (MAX_STOCK - MIN_STOCK + 1)) + Math.floor(rankTier / 3),
    );

    const candidates = Object.entries(SHOP_PRICING).filter(([, p]) => p.shopWeight > 0);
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
