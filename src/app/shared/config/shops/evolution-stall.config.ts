/**
 * Evolution stalls (owner ruling 2026-12-04): Explorers of Sky's Kecleon
 * Evolution Shops, the dependable source of evolution items.
 *
 * On the dungeons listed below, a floor's Kecleon stall is sometimes an
 * evolution stall instead (`BALANCE.evolutionItems.stallShare`): the same
 * carpet, the same shopkeeper, the same pay, put back or steal, but its wares
 * are evolution items from the dungeon's band. A mid-game dungeon sells the
 * common band and a late one the special band. The treasure band (Sun
 * Ribbon, Lunar Ribbon, Beauty Scarf) is never sold, as in EoS.
 *
 * That keeps the variance the owner asked for: which floor has the stall,
 * and which items it stocks, are both a roll, so a hunt for one stone can
 * take more than one trip. What makes it dependable is that the player can
 * learn WHERE to hunt (the wiki reads this table).
 *
 * Like the ordinary stall (`kecleon-shop.config.ts`), everything here is a
 * pure function of the floor seed, the dungeon and its level: the shop is
 * authority bucket 1 (doc 10 §2.1), so every peer on the floor reads the same
 * shelf at the same prices and no peer ever names an item.
 */
import { mulberry32 } from '@singularity/pmd-contracts';
import { BALANCE } from '../balance.config';
import type { EvolutionBand } from '../evolution-band.config';
import { ITEM_REGISTRY } from '../item-registry';
import { evolutionItemsInBand } from '../../lib/items/evolution-bands';
import { hash32, shuffleInPlace, unitHash } from '../../lib/util/rng';
import { dungeonBuyPrice, dungeonSellPrice, dungeonShopStock } from './kecleon-shop.config';
import type { DungeonShopEntry } from './kecleon-shop.config';
import { isTmStall, tmStallStock } from './tm-stall.config';

/** The bands a stall can sell. Treasure is never on a shelf. */
export type StallBand = Exclude<EvolutionBand, 'treasure'>;

/**
 * Which dungeons have evolution stalls, and which band each sells. EoS put
 * its three common shops and four special ones in dungeons that do not
 * exist here, so each row is a dungeon of this game in the same spirit and
 * at the right point in the quest (index in parentheses, of 104):
 *
 *  - common, mid game: Crystal Crossing (25, a lake like Lake Afar),
 *    Mystifying Forest (48, EoS's own), Moonlit Courtyard (63, for Midnight
 *    Forest);
 *  - special, late game: Hidden Highland (68, for Happy Outlook), Mt.
 *    Travail (84, for Mt. Mistral), Desert Region (95, for Lost
 *    Wilderness), Crystal Cave Depths (103, for Shimmer Hill).
 *
 * `evolution-stall.config.spec.ts` holds every id to a registry dungeon and
 * the common rows to an earlier point in the quest than the special ones.
 */
export const EVOLUTION_STALL_DUNGEONS: Readonly<Record<string, StallBand>> = {
    'crystal-crossing': 'common',
    'mystifying-forest': 'common',
    'moonlit-courtyard': 'common',
    'hidden-highland': 'special',
    'mt-travail': 'special',
    'desert-region': 'special',
    'crystal-cave-depths': 'special',
};

/**
 * Is this floor's Kecleon stall an evolution stall, and of which band?
 * Null for a dungeon that has none (or no dungeon at all: a pit, a raid, a
 * debug floor), and for the floors whose roll says ordinary stall.
 *
 * A hash of the floor seed, salted apart from the ordinary stall's stream
 * and its purple-brother flip, so this roll is independent of both.
 */
export function evolutionStallBand(dungeonId: string | null | undefined, floorSeed: number): StallBand | null {
    if (!dungeonId) return null;
    const band = EVOLUTION_STALL_DUNGEONS[dungeonId];
    if (!band) return null;
    return unitHash(floorSeed, 0x3e70c4a1) < BALANCE.evolutionItems.stallShare ? band : null;
}

/**
 * An evolution stall's shelf: `stallStockSize` distinct items of its band,
 * one of each, every item equally likely (EoS: 1/9 each in a common shop,
 * 1/18 in a special one). Priced from the band's base price
 * (`stallBasePrice`) with the depth markup every stall charges.
 *
 * @param floorSeed - `DungeonRunService.floorSeed(floor)` (the layout seed)
 * @param dungeonLevel - DL, the depth axis the markup rides
 * @param band - from `evolutionStallBand`
 */
export function evolutionStallStock(floorSeed: number, dungeonLevel: number, band: StallBand): DungeonShopEntry[] {
    const rng = mulberry32(hash32(floorSeed ^ 0x6b1d5e07));
    const { min, max } = BALANCE.evolutionItems.stallStockSize;
    const size = min + Math.floor(rng() * (max - min + 1));
    const basePrice = BALANCE.evolutionItems.stallBasePrice[band];
    return shuffleInPlace(evolutionItemsInBand(band), rng)
        .slice(0, size)
        .map(id => {
            const item = ITEM_REGISTRY[id];
            return {
                itemKey: id,
                name: item.name,
                count: 1,
                buyPrice: dungeonBuyPrice(basePrice, dungeonLevel),
                sellPrice: dungeonSellPrice(item.sellPrice, dungeonLevel),
            };
        });
}

/**
 * The shelf a floor's Kecleon stall lays out, whichever kind it is: the
 * evolution stall's when `evolutionStallBand` says so, else the TM stall's
 * when `isTmStall` does (`tm-stall.config.ts`), and the ordinary
 * `dungeonShopStock` otherwise. `band` is null for anything but an
 * evolution stall, and `tm` is true for a TM stall only. The evolution roll
 * comes first, so a dungeon with evolution stalls keeps every one of them.
 *
 * @param dungeonId - the registry dungeon of an expedition, or null for any
 *   run that is not one (a pit, a raid, the dojo, a story run, free roam)
 */
export function floorStallStock(
    floorSeed: number,
    dungeonLevel: number,
    dungeonId: string | null,
): { band: StallBand | null; tm: boolean; stock: DungeonShopEntry[] } {
    const band = evolutionStallBand(dungeonId, floorSeed);
    if (band) return { band, tm: false, stock: evolutionStallStock(floorSeed, dungeonLevel, band) };
    if (isTmStall(dungeonId, floorSeed, dungeonLevel)) {
        return { band: null, tm: true, stock: tmStallStock(floorSeed, dungeonLevel) };
    }
    return { band: null, tm: false, stock: dungeonShopStock(floorSeed, dungeonLevel) };
}
