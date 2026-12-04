/**
 * Evolution items by rarity band (owner ruling 2026-12-04, #5498).
 *
 * The bands are data (`config/evolution-band.config.ts`, and the `band`
 * column of `item-registry.ts`'s evolution-item table); this reads them back
 * out of the registry as lists. It lives here and not in the config for the
 * same reason `deposit-box.ts` does: it reads the item registry, which
 * imports the band type, so the config cannot read it back.
 *
 * The evolution stall, the tier-2 deposit box and the 5-star notice
 * treasure all draw from these lists, so none of them depends on another.
 */
import { ITEM_REGISTRY } from '../../config/item-registry';
import type { EvolutionBand } from '../../config/evolution-band.config';

/**
 * The evolution items of one band, sorted by id: a draw indexes this order,
 * so it is the one every client agrees on (the same sort as
 * `depositBoxPrizes`).
 */
export function evolutionItemsInBand(band: EvolutionBand): string[] {
    return Object.values(ITEM_REGISTRY)
        .filter(item => item.evolutionItem && item.evolutionBand === band)
        .map(item => item.id)
        .sort((a, b) => a.localeCompare(b));
}
