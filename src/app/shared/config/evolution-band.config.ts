/**
 * Evolution-item rarity bands (owner ruling 2026-12-04, #5498, after a player
 * could not work out how to get a Water Stone on 2026-12-03).
 *
 * The owner wanted VARIANCE: some evolution items common, some worth
 * hunting for, and a few that stay valuable because they are rare. The three
 * bands are Explorers of Sky's own split (`docs/faq/evolution.txt` §4.3):
 *
 *  - `common`: what EoS's Common Evolution Shop sold (the five classic
 *    stones, Link Cable, King's Rock, Metal Coat).
 *  - `special`: what its Special Evolution Shop sold (the Sinnoh stones and
 *    rocks, the trade items), less Upgrade and Dubious Disc, which this game
 *    does not have.
 *  - `treasure`: Sun Ribbon, Lunar Ribbon and Beauty Scarf, which EoS never
 *    sold at all: only top-rank jobs and the Golden Chamber's Deluxe Boxes.
 *
 * The special band also holds one item that evolves nothing, the Mirror
 * Ribbon (doc 111), while `BALANCE.genderItem.dropsEnabled` is on.
 *
 * Which item is in which band is the `band` column of the evolution-item
 * table in `item-registry.ts` (`ItemDef.evolutionBand`), read as a list by
 * `evolutionItemsInBand` (`lib/items/evolution-bands.ts`). Where each band
 * comes from (doc 12, "Where evolution items come from"), with every number
 * in `BALANCE.evolutionItems`:
 *
 *  - an evolution stall on a dungeon floor: common and special, never
 *    treasure;
 *  - the three tier-2 deposit boxes, one band each (Pretty: common, Shiny:
 *    special, Deluxe: special and treasure, the one box that can hold a
 *    treasure-band item), with depth choosing which box a sealed chamber
 *    holds;
 *  - a rare extra on a 5-star daily board notice, treasure band only.
 *
 * There is no always-stocked town counter (owner: it flattens every item to
 * one price), and evolution items stay off the Post Vault.
 *
 * DATA ONLY and import-free, because `item-registry.ts` imports the type.
 */
export type EvolutionBand = 'common' | 'special' | 'treasure';

/** The three bands, commonest first. */
export const EVOLUTION_BANDS: readonly EvolutionBand[] = ['common', 'special', 'treasure'];
