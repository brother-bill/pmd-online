/**
 * The Secret Bazaar (design doc 30 §1.3.2) — who stands in it, what each of
 * them charges, and what Ursaring has laid out today.
 *
 * G2 shipped the hidden staircase and the treasure room and left the bazaar
 * open; the reason it was four features and not one is in
 * `secret-room-builder.ts`'s header. Three of those four are here:
 *
 *  - the stall cast, as data (`BAZAAR_STALLS`);
 *  - a price model per service, in Poké, marked up by depth with the SAME
 *    knob Kecleon's stall uses (`dungeonShopDepthMarkup`) so the two money
 *    sinks scale together rather than diverging by a rounding rule;
 *  - Ursaring's shelf, which is Kecleon's shelf function with a shorter
 *    stock count — a bazaar trader is a stall, and G3 already wrote what a
 *    stall in a dungeon is.
 *
 * The fourth — "a shop dialog that works from inside a dungeon" — is G3's
 * counter dialog, reused verbatim; nothing here is UI.
 *
 * Everything below is a PURE function of (floor seed, dungeon level), for
 * exactly the reason `kecleon-shop.config.ts` says: the bazaar is authority
 * bucket 1 (doc 10 §2.1), so every peer derives the same five keepers, the
 * same prices and the same shelf with no events exchanged and no peer ever
 * naming an item. It draws from its own mulberry32 stream for the same
 * reason too — a client that rebuilds the detour floor has not drawn the
 * same number of gameplay rolls.
 */
import { BALANCE } from '../../../shared/config/balance.config';
import { ITEM_REGISTRY, getItemDef } from '../../../shared/config/item-registry';
import { dungeonBuyPrice, dungeonSellPrice, dungeonShopStock } from '../../../shared/config/shops/kecleon-shop.config';
import type { DungeonShopEntry } from '../../../shared/config/shops/kecleon-shop.config';
import { hash32 } from '../../../shared/lib/util/rng';

/**
 * What a stall sells. One per EoS keeper, and the union is closed: the
 * dialog, the runtime and the i18n keys all enumerate it, and a sixth
 * service is a row here plus a branch in `secret-bazaar.ts`.
 */
export type BazaarServiceKind =
    /** Kirlia: the whole team back to full HP and every move to full PP. */
    | 'heal'
    /** Mime Jr.: the leader's Belly back to full. */
    | 'belly'
    /** Shedinja: out of the dungeon, keeping everything. */
    | 'escape'
    /** Ursaring: a short, seeded shelf of ordinary wares. */
    | 'wares'
    /** Swalot: swallows one of your items and brings up another. */
    | 'trade';

/**
 * Anyone in a hand-built room who opens a counter when walked up to: the
 * bazaar's five, and on a Pit rest floor the move tutor (doc 97 §3) and
 * Kangaskhan with a restock (doc 104 §6). Those two share the tile, prompt
 * and sprite and nothing else. They are no rows of `BAZAAR_STALLS`, so they
 * never stand in a bazaar.
 */
export type KeeperKind = BazaarServiceKind | 'tutor' | 'restock';

export interface BazaarStallDef {
    /** Stable key — the i18n suffix, the dialog's discriminator, the spec's id. */
    key: BazaarServiceKind;
    /** @pkmn species name; the sprite id is resolved through `getPMDSpriteInfo`. */
    species: string;
    /**
     * Where the keeper stands, as a share of the bazaar's interior width
     * (0 = just inside the west wall, 1 = just inside the east). The builder
     * turns these into tiles, so the LAYOUT is one number per keeper rather
     * than five hand-placed coordinates that a width change would strand.
     */
    at: number;
}

/**
 * The five of them, west to east along the walk (doc 30 §1.3.2).
 *
 * The order is the EoS reading order of the bazaar's own stalls and it is
 * deliberate rather than cosmetic: a party arrives from the west hurt, and
 * the two stalls that patch you up are the ones you meet first. Shedinja's
 * one-way door out is last, past everything you might still want to spend
 * on — nobody leaves by accident.
 */
export const BAZAAR_STALLS: readonly BazaarStallDef[] = [
    { key: 'heal', species: 'Kirlia', at: 0 },
    { key: 'belly', species: 'Mime Jr.', at: 0.25 },
    { key: 'wares', species: 'Ursaring', at: 0.5 },
    { key: 'trade', species: 'Swalot', at: 0.75 },
    { key: 'escape', species: 'Shedinja', at: 1 },
];

export function bazaarStall(key: string): BazaarStallDef | undefined {
    return BAZAAR_STALLS.find(stall => stall.key === key);
}

/**
 * What the three fixed-price services cost at this depth.
 *
 * `wares` and `trade` have no single price — the shelf prices itself and a
 * trade costs an item — so they are absent from the table and this returns
 * 0 for them. Callers that need a number for those two ask the shelf.
 */
export function bazaarServicePrice(kind: BazaarServiceKind, dungeonLevel: number): number {
    const base = (BALANCE.secretBazaarPrices as Record<string, number | undefined>)[kind];
    if (base === undefined) return 0;
    return dungeonBuyPrice(base, dungeonLevel);
}

/**
 * Ursaring's shelf: Kecleon's own stock function, capped to
 * `secretBazaarWares`. Same weights, same depth markup, same prices — he is
 * a trader in a dungeon and G3 already decided what one of those stocks.
 *
 * The seed is xored so a floor whose detour is a bazaar does not lay out the
 * identical shelf its Kecleon stall would have had.
 */
export function bazaarWares(floorSeed: number, dungeonLevel: number): DungeonShopEntry[] {
    return dungeonShopStock(floorSeed ^ 0x8a2be2, dungeonLevel).slice(
        0,
        Math.max(1, BALANCE.secretBazaarWares),
    );
}

/**
 * What Swalot brings back up for the item you fed him.
 *
 * A lottery with a floor, not a valuation: the return is drawn from
 * everything that can be found on a dungeon floor whose SELL value is within
 * reach of `secretBazaarTradeShare × what you gave him`, and the pick is a
 * pure function of (floor seed, item, how many of them) so two peers watching
 * the same trade see the same thing come back.
 *
 * Returns null when nothing in the registry qualifies: an item id the
 * registry has never heard of, or an item worth 0 Poké (the Watering Can),
 * whose budget reaches nothing. The item given is never in the pool, so the
 * cheapest floor items are within reach only of each other (Grimy Food and
 * the Geo Pebble share the lowest sell price). The share is a CEILING over a
 * uniform pick among everything cheaper, so even at 1.1 he trades down on
 * average.
 */
export function bazaarTradeReturn(
    floorSeed: number,
    itemKey: string,
    count: number,
): string | null {
    const given = getItemDef(itemKey);
    if (!given) return null;
    const budget = Math.max(1, given.sellPrice * Math.max(1, count)) * BALANCE.secretBazaarTradeShare;
    const pool = Object.values(ITEM_REGISTRY)
        .filter(item => item.floorLoot && item.id !== itemKey && item.sellPrice > 0)
        .filter(item => item.sellPrice <= budget)
        // Sorted so the pick is an index into one agreed order on every peer
        .sort((a, b) => a.id.localeCompare(b.id));
    if (pool.length === 0) return null;
    const roll = hash32(floorSeed ^ hash32(stringHash(itemKey) + count));
    return pool[roll % pool.length].id;
}

function stringHash(text: string): number {
    let h = 0;
    for (let i = 0; i < text.length; i++) h = (Math.imul(h, 31) + text.charCodeAt(i)) | 0;
    return h >>> 0;
}

/**
 * What Swalot's counter says your item is WORTH, if you would rather have
 * the Poké — the same share of the asking price Kecleon pays, because it is
 * the same trade and inventing a second sell curve for one stall would only
 * be a second thing to balance.
 */
export function bazaarSellPrice(itemKey: string, count: number, dungeonLevel: number): number {
    const def = getItemDef(itemKey);
    if (!def) return 0;
    return dungeonSellPrice(def.sellPrice * Math.max(1, count), dungeonLevel);
}
