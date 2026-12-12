import { pmdGenerations } from './pmd-generations';

/**
 * The dex tags that make a species legendary here: legendaries of every
 * kind and the mythicals. The same four the spawn and fishing generators
 * leave out of their pools (`scripts/generate-spawn-tables.ts`,
 * `scripts/generate-fishing-pools.ts`); Ultra Beasts and Paradox Pokémon
 * are not legendary.
 */
export const LEGENDARY_TAGS: readonly string[] = ['Legendary', 'Restricted Legendary', 'Sub-Legendary', 'Mythical'];

/**
 * Whether a species is a legendary or a mythical, by its dex tags. A forme
 * carries its species' tags (Deoxys-Attack is Mythical). An unknown name is
 * not legendary.
 *
 * Owner, 2026-12-12: a legendary rolls shiny at `BALANCE.legendaryShinyChance`
 * in a regular dungeon, wild or as a story boss (`rollShiny` in
 * `enemy-spawner.ts`, `storyBossShinyChance` in `boss-variant.ts`); the Pit
 * trials and the weekly raid always field a shiny one.
 */
export function isLegendarySpecies(speciesName: string): boolean {
    const tags = pmdGenerations.get(9).species.get(speciesName)?.tags ?? [];
    return tags.some(tag => LEGENDARY_TAGS.includes(tag));
}
