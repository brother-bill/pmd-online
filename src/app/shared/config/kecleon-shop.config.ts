/**
 * In-dungeon Kecleon shop (design doc 30 §1.3, ticket G3) — the stock table
 * and the price model for the stall the generator has been marking since the
 * first floor was ever built (`f_in_kecleon_shop`).
 *
 * Everything here is a PURE function of (floor seed, dungeon level): the
 * shop is authority bucket 1 (doc 10 §2.1), so every peer on the floor
 * derives the same wares at the same prices with no events exchanged and no
 * peer ever naming an item (doc 19 §1 / PR #36 — a peer can never mint one).
 * That is also why this module draws from its OWN mulberry32 stream rather
 * than the seeded gameplay stream: a client that joins mid-floor, or rebuilds
 * the floor after a leader swap, must still read the same shelf, and neither
 * of those has drawn the same number of gameplay rolls.
 *
 * Prices come from the hub tables (`shop.config.ts` → the item registry) and
 * are marked up by depth; magnitudes are BALANCE knobs, as always.
 */
import { mulberry32 } from '@singularity/pmd-contracts';
import { BALANCE } from './balance.config';
import { ITEM_REGISTRY } from './item-registry';
import { SHOP_PRICING } from './shop.config';

/** One priced ware on the carpet. */
export interface DungeonShopEntry {
    itemKey: string;
    name: string;
    count: number;
    /** What Kecleon charges for the whole tile stack (depth-scaled). */
    buyPrice: number;
    /** What he pays for one unit of the same item (depth-scaled). */
    sellPrice: number;
}

/** The shopkeeper's sprite (Kecleon, dex 352). */
export const KECLEON_SPRITE_ID = '0352';
export const KECLEON_SPECIES = 'Kecleon';
export const KECLEON_SHOPKEEPER_ID = 'kecleon-shopkeeper';

/** The keeper and posse share combat tuning; ordinary/recruited Kecleon do not. */
export function isKecleonShopEnemy(id: string): boolean {
    return id === KECLEON_SHOPKEEPER_ID || id.startsWith('kecleon-thief-hunter-');
}

/**
 * The purple brother is the sprite's second coat — the same variant slot a
 * shiny uses (`0001`), which is how `PokemonLoaderService.loadPokemon`
 * reaches an alternate colour (`{ shiny: true }`).
 */
export const KECLEON_PURPLE_VARIANT = '0001';

/** `objects/Tile_Shop.None.png` — the carpet marker tile, also its texture key. */
export const SHOP_CARPET_TEXTURE = 'Tile_Shop.None';

/**
 * Carpet wash drawn UNDER the marker tiles, so the room reads as a shop even
 * before the (CDN) tile art resolves — and on the tiles the marker cannot
 * take because something else is already drawn there.
 */
export const SHOP_CARPET_TINT = 0xffcc33;

function hash32(n: number): number {
    let h = (n ^ 0x9e3779b9) >>> 0;
    h = Math.imul(h ^ (h >>> 16), 2246822507) >>> 0;
    h = Math.imul(h ^ (h >>> 13), 3266489909) >>> 0;
    return (h ^ (h >>> 16)) >>> 0;
}

/**
 * Depth markup: the same Oran Berry costs more sixty floors down than it
 * does at the guild counter, because carrying it there is the service being
 * sold. Linear in DL so a deep dungeon's shop is a real decision.
 */
export function dungeonBuyPrice(basePrice: number, dungeonLevel: number): number {
    const scaled = basePrice * (1 + Math.max(0, dungeonLevel) * BALANCE.dungeonShopDepthMarkup);
    return Math.max(1, Math.round(scaled));
}

/** What he pays for YOUR item — a share of what he would charge for it. */
export function dungeonSellPrice(basePrice: number, dungeonLevel: number): number {
    return Math.max(1, Math.round(dungeonBuyPrice(basePrice, dungeonLevel) * BALANCE.dungeonShopSellShare));
}

/**
 * Which items a stall may carry: exactly the green counter's catalogue
 * (consumables and ordinary held items). TMs are the purple brother's hub
 * trade and furniture the cousin's — neither belongs on a dungeon floor, and
 * a mega stone is a gated mode switch, never a dungeon drop.
 */
function shopCandidates(): { key: string; weight: number }[] {
    return Object.entries(SHOP_PRICING)
        .filter(([key, pricing]) => {
            const item = ITEM_REGISTRY[key];
            if (!item || pricing.shopWeight <= 0) return false;
            if (item.megaStone || item.evolutionItem) return false;
            // Crafting stock and tools are for a station at home, never for
            // a dungeon floor (doc 53 §1.3). Their `shopWeight: 0` already
            // keeps them out; this keeps them out after a weight changes.
            if (item.category === 'material' || item.category === 'tool') return false;
            return item.category !== 'tm' && item.category !== 'furniture';
        })
        .map(([key, pricing]) => ({ key, weight: pricing.shopWeight }));
}

/**
 * This floor's shelf: 4–8 distinct wares, weighted by the registry's own
 * `shopWeight` so a stall stocks what a shop would stock.
 *
 * @param floorSeed - `DungeonRunService.floorSeed(floor)` (the layout seed)
 * @param dungeonLevel - DL, the depth axis the markup rides
 */
export function dungeonShopStock(floorSeed: number, dungeonLevel: number): DungeonShopEntry[] {
    const rng = mulberry32(hash32(floorSeed));
    const { min, max } = BALANCE.dungeonShopStockSize;
    const size = min + Math.floor(rng() * (max - min + 1));

    const candidates = shopCandidates();
    const picked = new Set<string>();
    const stock: DungeonShopEntry[] = [];

    while (stock.length < size && picked.size < candidates.length) {
        const pool = candidates.filter(c => !picked.has(c.key));
        const total = pool.reduce((sum, c) => sum + c.weight, 0);
        let roll = rng() * total;
        for (const candidate of pool) {
            roll -= candidate.weight;
            if (roll > 0) continue;
            picked.add(candidate.key);
            const item = ITEM_REGISTRY[candidate.key];
            const count = item.category === 'throwable' ? 3 + Math.floor(rng() * 3) : 1;
            stock.push({
                itemKey: item.id,
                name: item.name,
                count,
                buyPrice: dungeonBuyPrice(item.buyPrice * count, dungeonLevel),
                sellPrice: dungeonSellPrice(item.sellPrice, dungeonLevel),
            });
            break;
        }
    }

    return stock;
}

/**
 * Which tiles of the carpet the wares sit on, and in what order — a pure
 * function of the seed for the same reason the stock is. Tiles arrive
 * sorted by the caller (dungeon-state), so the shuffle is the only thing
 * that decides placement.
 */
export function dungeonShopPlacement<T>(tiles: readonly T[], floorSeed: number, count: number): T[] {
    const rng = mulberry32(hash32(floorSeed ^ 0x5bf03635));
    const shuffled = [...tiles];
    for (let i = shuffled.length - 1; i > 0; i--) {
        const j = Math.floor(rng() * (i + 1));
        [shuffled[i], shuffled[j]] = [shuffled[j], shuffled[i]];
    }
    return shuffled.slice(0, Math.min(count, shuffled.length));
}

/** True when this floor's stall is the purple brother's (seeded coin flip). */
export function isPurpleStall(floorSeed: number): boolean {
    return (hash32(floorSeed ^ 0x632be5ab) & 1) === 1;
}
