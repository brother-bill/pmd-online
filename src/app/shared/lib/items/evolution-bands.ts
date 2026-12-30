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
import { ITEM_REGISTRY, isHeldBackItem } from '../../config/item-registry';
import type { EvolutionBand } from '../../config/evolution-band.config';
import type { ItemDef } from '../../config/item-registry';

/**
 * The registry's rows as one list, walked once per registry. Past about a
 * thousand rows V8 keeps the registry as a dictionary, where every
 * `Object.values` is slow, and the item manifest asks for a pool hundreds of
 * times. Keyed on the registry object, so a spec's stand-in gets its own.
 */
const ROWS = new WeakMap<object, readonly ItemDef[]>();

export function registryRows(): readonly ItemDef[] {
    let rows = ROWS.get(ITEM_REGISTRY);
    if (!rows) ROWS.set(ITEM_REGISTRY, (rows = Object.freeze(Object.values(ITEM_REGISTRY))));
    return rows;
}

/**
 * The evolution items of one band, sorted by id: a draw indexes this order,
 * so it is the one every client agrees on (the same sort as
 * `depositBoxPrizes`).
 */
export function evolutionItemsInBand(band: EvolutionBand): string[] {
    return registryRows()
        .filter(item => item.evolutionItem && item.evolutionBand === band)
        .map(item => item.id)
        .sort((a, b) => a.localeCompare(b));
}

/**
 * All a band's stalls and boxes hand out, in the same order: its evolution
 * items, and in the special band the Mirror Ribbon (doc 111) once its switch
 * is on. Every pool is drawn from this list; `evolutionItemsInBand` is for
 * what is said about evolution items.
 */
export function itemsInBand(band: EvolutionBand): string[] {
    return registryRows()
        .filter(item => item.evolutionBand === band && !isHeldBackItem(item))
        .map(item => item.id)
        .sort((a, b) => a.localeCompare(b));
}
