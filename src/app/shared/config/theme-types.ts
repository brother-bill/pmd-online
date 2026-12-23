/**
 * The Pokémon types each dungeon theme tag stands for (doc 02 §5 rule 1).
 *
 * Two generators read it: `scripts/generate-spawn-tables.ts` for a dungeon's
 * wild pool, and `scripts/generate-fishing-pools.ts` for what a cast into its
 * water can land (doc 27 §2.3). Editing a row changes what both write, so
 * regenerate both.
 *
 * Free of Angular and Phaser, so a node script can import it.
 */
import type { ThemeTag } from './dungeon-registry';

export const TAG_TYPES: Record<ThemeTag, string[]> = {
    forest: ['Bug', 'Grass', 'Normal', 'Flying'],
    meadow: ['Normal', 'Fairy', 'Grass', 'Flying'],
    jungle: ['Grass', 'Bug', 'Poison', 'Fighting'],
    grass: ['Grass', 'Normal', 'Bug'],
    ice: ['Ice'],
    electric: ['Electric'],
    fire: ['Fire'],
    water: ['Water'],
    cave: ['Rock', 'Ground', 'Poison', 'Dark'],
    rock: ['Rock', 'Ground'],
    crystal: ['Rock', 'Psychic', 'Fairy'],
    mountain: ['Rock', 'Fighting', 'Flying', 'Ground'],
    desert: ['Ground', 'Rock', 'Dark'],
    steel: ['Steel', 'Rock'],
    ruin: ['Ghost', 'Psychic', 'Rock', 'Steel'],
    sky: ['Flying', 'Dragon'],
    spooky: ['Ghost', 'Dark'],
    space: ['Psychic', 'Dragon', 'Steel'],
    poison: ['Poison', 'Bug'],
};
