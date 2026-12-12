/**
 * TM stalls (Discord, owner-approved 2026-12-10, epic #84): the "dungeons by
 * level" source of TMs. Explorers of Sky's dungeon Kecleon sold TMs; ours
 * did not (`kecleon-shop.config.ts` keeps TMs off the ordinary shelf), so
 * the only way to a disc was the purple brother's daily counter.
 *
 * On an expedition deep enough for tier 1 (`BALANCE.tmSupply`), a share of
 * the floor's Kecleon stalls are TM stalls instead: the same carpet, pay,
 * put back or steal, kept by the purple brother, with discs whose tier the
 * dungeon's level has reached. A TM's tier is its counter price (`tmTier`),
 * so a status disc can turn up from DL 10, a workhorse attack from DL 20
 * and a finisher from DL 40.
 *
 * Like the other stalls, everything here is a pure function of the floor
 * seed and the dungeon level: the shop is authority bucket 1 (doc 10 §2.1),
 * so every peer on the floor reads the same shelf at the same prices.
 */
import { mulberry32 } from '@singularity/pmd-contracts';
import { BALANCE } from '../balance.config';
import { ITEM_REGISTRY } from '../item-registry';
import type { ItemDef } from '../item-registry';
import { hash32, shuffleInPlace, unitHash } from '../../lib/util/rng';
import { dungeonBuyPrice, dungeonSellPrice } from './kecleon-shop.config';
import type { DungeonShopEntry } from './kecleon-shop.config';

/** A TM's tier: 1 status disc, 2 workhorse attack, 3 finisher. */
export type TmTier = 1 | 2 | 3;

/** Every TM tier, shallowest first. */
export const TM_TIERS: readonly TmTier[] = [1, 2, 3];

/** The tier a TM's counter price puts it in (`BALANCE.tmSupply.tierPrice`). */
export function tmTier(item: Pick<ItemDef, 'buyPrice'>): TmTier {
    const { tierPrice } = BALANCE.tmSupply;
    if (item.buyPrice >= tierPrice[3]) return 3;
    return item.buyPrice >= tierPrice[2] ? 2 : 1;
}

/** Every TM still sold (none `retired`), sorted by id: the order a stall's shuffle starts from. */
export function allTms(): ItemDef[] {
    return Object.values(ITEM_REGISTRY)
        .filter(item => item.category === 'tm' && !item.retired)
        .sort((a, b) => a.id.localeCompare(b.id));
}

/** The discs a TM stall at `dungeonLevel` can stock, sorted by id. Empty above every tier's floor. */
export function tmStallPool(dungeonLevel: number): string[] {
    const { minDungeonLevel } = BALANCE.tmSupply;
    return allTms()
        .filter(item => dungeonLevel >= minDungeonLevel[tmTier(item)])
        .map(item => item.id);
}

/**
 * Is this floor's Kecleon stall a TM stall? False for any run that is not
 * an expedition (no dungeon: a pit, a raid, the dojo, a story run), for a
 * dungeon shallower than tier 1's floor, and for the floors whose roll says
 * otherwise. A hash of the floor seed, salted apart from the ordinary
 * stall's stream, the purple-brother flip and the evolution stall's roll.
 */
export function isTmStall(dungeonId: string | null | undefined, floorSeed: number, dungeonLevel: number): boolean {
    if (!dungeonId) return false;
    if (dungeonLevel < BALANCE.tmSupply.minDungeonLevel[1]) return false;
    return unitHash(floorSeed, 0x7a51c0de) < BALANCE.tmSupply.stallShare;
}

/**
 * A TM stall's shelf: `stallStockSize` distinct discs from `tmStallPool`,
 * one of each, every disc equally likely, priced from its tier's
 * `stallBasePrice` with the depth markup every stall charges.
 *
 * @param floorSeed - `DungeonRunService.floorContentsSeed(floor)`
 * @param dungeonLevel - DL: which tiers are open, and the markup
 */
export function tmStallStock(floorSeed: number, dungeonLevel: number): DungeonShopEntry[] {
    const rng = mulberry32(hash32(floorSeed ^ 0x2d4f9b13));
    const { min, max } = BALANCE.tmSupply.stallStockSize;
    const size = min + Math.floor(rng() * (max - min + 1));
    return shuffleInPlace(tmStallPool(dungeonLevel), rng)
        .slice(0, size)
        .map(id => {
            const item = ITEM_REGISTRY[id];
            return {
                itemKey: id,
                name: item.name,
                count: 1,
                buyPrice: dungeonBuyPrice(BALANCE.tmSupply.stallBasePrice[tmTier(item)], dungeonLevel),
                sellPrice: dungeonSellPrice(item.sellPrice, dungeonLevel),
            };
        });
}
