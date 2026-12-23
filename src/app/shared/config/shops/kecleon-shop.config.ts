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
import { BALANCE } from '../balance.config';
import { ITEM_REGISTRY } from '../item-registry';
import { SHOP_PRICING, stockQty } from './shop.config';
import { hash32, shuffleInPlace } from '../../lib/util/rng';
import type { SpriteVariant } from '../../lib/sprites/sprite-variant';

/** One priced ware on the carpet. */
export interface DungeonShopEntry {
    itemKey: string;
    name: string;
    count: number;
    /** What Kecleon charges for the whole tile stack (depth-scaled). */
    buyPrice: number;
    /** What he pays for one unit of the same item (`dungeonSellPrice` of its sell price). */
    sellPrice: number;
}

/** The shopkeeper's sprite (Kecleon, dex 352). */
export const KECLEON_SPRITE_ID = '0352';
export const KECLEON_SPECIES = 'Kecleon';
export const KECLEON_SHOPKEEPER_ID = 'kecleon-shopkeeper';

/**
 * The purple brother behind the square's TM counter: Kecleon's manifest
 * variant '0001', for his sprite (`square-stations.ts` `npcVariant`) and his
 * portrait alike (`pickPortraitFace` reads the same folder). The green
 * brother at the provisions counter is the base coat.
 *
 * Owner #5072 R36: both brothers spoke with the green face, because the
 * cutscene cast tables named the TM brother by species alone. Every place
 * he appears takes his coat from here.
 */
export const TM_KECLEON_VARIANT_ID = '0001';
export const TM_KECLEON_COAT = { variantId: TM_KECLEON_VARIANT_ID } as const satisfies SpriteVariant;

/**
 * The TM brother as a scene's own speaker (`SceneCastMember` in
 * `story-staging.ts`): every cast table's `tmshop` row is this, so his lines
 * show the purple portrait. `kecleon-brothers-coat.spec.ts` fails a `tmshop`
 * row without it.
 */
export const TM_KECLEON_CAST = { species: KECLEON_SPECIES, dexNo: 352, variant: TM_KECLEON_COAT } as const;

/** The keeper and posse share combat tuning; ordinary/recruited Kecleon do not. */
export function isKecleonShopEnemy(id: string): boolean {
    return id === KECLEON_SHOPKEEPER_ID || id.startsWith('kecleon-thief-hunter-');
}

/** `objects/Tile_Shop.None.png` — the carpet marker tile, also its texture key. */
export const SHOP_CARPET_TEXTURE = 'Tile_Shop.None';

/**
 * Carpet wash drawn UNDER the marker tiles, so the room reads as a shop even
 * before the (CDN) tile art resolves — and on the tiles the marker cannot
 * take because something else is already drawn there.
 */
export const SHOP_CARPET_TINT = 0xffcc33;

/**
 * Depth markup: the same Oran Berry costs more sixty floors down than it
 * does at the guild counter, because carrying it there is the service being
 * sold. Linear in DL so a deep dungeon's shop is a real decision.
 */
export function dungeonBuyPrice(basePrice: number, dungeonLevel: number): number {
    const scaled = basePrice * (1 + Math.max(0, dungeonLevel) * BALANCE.dungeonShopDepthMarkup);
    return Math.max(1, Math.round(scaled));
}

/**
 * What he pays for YOUR item: `dungeonShopSellShare` of the depth-scaled
 * price passed in. Every caller passes the item's SELL price, so a stall pays
 * that share of the sell price marked up by depth, not a share of his own
 * asking price (an Oran Berry at DL 30: asks 95, pays 10).
 */
export function dungeonSellPrice(basePrice: number, dungeonLevel: number): number {
    return Math.max(1, Math.round(dungeonBuyPrice(basePrice, dungeonLevel) * BALANCE.dungeonShopSellShare));
}

/** One row a stall may carry, with its weight in the roll. */
export interface DungeonStallCandidate {
    readonly key: string;
    readonly weight: number;
}

/**
 * `stallCatalogue`'s rows, built once: the registry is fixed when its
 * module loads, and walking all of it was 94% of a roll of the shelf
 * (1.4 of 1.5 ms on a busy machine, 2026-12-23). Same reason as
 * `tm-stall.config.ts`'s `tmsSold`.
 */
let stallRows: readonly DungeonStallCandidate[] | undefined;

/** Every row a stall may carry at some depth, in registry order (the order the roll walks). */
function stallCatalogue(): readonly DungeonStallCandidate[] {
    stallRows ??= Object.entries(SHOP_PRICING)
        .filter(([key]) => {
            const item = ITEM_REGISTRY[key];
            if (!item) return false;
            if (item.megaStone || item.evolutionItem) return false;
            // Crafting stock and tools are for a station at home, never for
            // a dungeon floor (doc 53 §1.3). Their `shopWeight: 0` already
            // keeps them out; this keeps them out after a weight changes.
            if (item.category === 'material' || item.category === 'tool') return false;
            return item.category !== 'tm' && item.category !== 'furniture';
        })
        // `stallWeight` when the row has one: a permanent upgrade is far
        // rarer on a floor than at the square (Farsight Specs, owner
        // playtest 2026-11-29), and a stall-only ware has a weight only here
        // (the Y-Ray Specs). A row weighted 0 here never reaches a floor, so
        // a counter row at `shopWeight: 0` with no `stallWeight` stays off.
        .map(([key, pricing]) => ({ key, weight: ITEM_REGISTRY[key].stallWeight ?? pricing.shopWeight }))
        .filter(candidate => candidate.weight > 0);
    return stallRows;
}

/**
 * Which items a stall at `dungeonLevel` may carry: the green counter's
 * catalogue (consumables and ordinary held items), plus a row the counter
 * never sells that has a stall weight of its own (the Y-Ray Specs, #6643),
 * each from its `BALANCE.stallMinDungeonLevel` where it has one. TMs are the
 * purple brother's hub trade and furniture the cousin's — neither belongs on
 * a dungeon floor, and a mega stone is a gated mode switch, never a dungeon
 * drop. Evolution items have a stall of their own on the dungeons that sell
 * them (`evolution-stall.config.ts`), never a place on this one's shelf.
 */
export function dungeonStallCandidates(dungeonLevel: number): DungeonStallCandidate[] {
    const minLevels = BALANCE.stallMinDungeonLevel;
    return stallCatalogue().filter(({ key }) => dungeonLevel >= (minLevels[key] ?? 0));
}

/**
 * This floor's shelf: 4–8 distinct wares, weighted by the registry's own
 * `shopWeight` so a stall stocks what a shop would stock, or by its
 * `stallWeight` where a row is meant to be rarer on a floor, and never more
 * of one ware than its `maxPerStock`.
 *
 * @param floorSeed - `DungeonRunService.floorSeed(floor)` (the layout seed)
 * @param dungeonLevel - DL, the depth axis the markup rides
 */
export function dungeonShopStock(floorSeed: number, dungeonLevel: number): DungeonShopEntry[] {
    const rng = mulberry32(hash32(floorSeed));
    const { min, max } = BALANCE.dungeonShopStockSize;
    const size = min + Math.floor(rng() * (max - min + 1));

    const candidates = dungeonStallCandidates(dungeonLevel);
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
            const count = stockQty(item.id, item.category === 'throwable' ? 3 + Math.floor(rng() * 3) : 1);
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
    const shuffled = shuffleInPlace([...tiles], rng);
    return shuffled.slice(0, Math.min(count, shuffled.length));
}

/** True when this floor's stall is the purple brother's (seeded coin flip). */
export function isPurpleStall(floorSeed: number): boolean {
    return (hash32(floorSeed ^ 0x632be5ab) & 1) === 1;
}
