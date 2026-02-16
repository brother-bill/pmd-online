import { Dex } from '@pkmn/dex';
import { Generations } from '@pkmn/data';
import type { TypeName } from '@pkmn/data';

import type { PMDSpriteInfo } from './pmd-types';

const gens = new Generations(Dex);

/** Substitute sprite ID used when a Pokemon has no PMD sprite */
const SUBSTITUTE_SPRITE_ID = '0000';

/** Max sprite ID available in local-assets/sprites/ */
const MAX_SPRITE_ID = 1025;

/**
 * Resolve a Pokemon species name to its PMD sprite info.
 * Falls back to Substitute (0000) if no sprite exists.
 *
 * @param speciesName - Pokemon species name (e.g. "Pikachu", "Charizard")
 * @param genNum - Generation number for data lookup (default: 9)
 */
export function getPMDSpriteInfo(speciesName: string, genNum = 9): PMDSpriteInfo {
    const gen = gens.get(genNum);
    const species = gen.species.get(speciesName);

    if (!species) {
        return {
            spriteId: SUBSTITUTE_SPRITE_ID,
            name: speciesName,
            isSubstitute: true,
            hasSprite: false,
        };
    }

    const dexNum = species.num;
    const hasSprite = dexNum > 0 && dexNum <= MAX_SPRITE_ID;

    return {
        spriteId: hasSprite ? dexNum.toString().padStart(4, '0') : SUBSTITUTE_SPRITE_ID,
        name: species.name,
        isSubstitute: !hasSprite,
        hasSprite,
    };
}

/**
 * Get the full species data for a Pokemon including types, abilities, base stats.
 *
 * @param speciesName - Pokemon species name
 * @param genNum - Generation number (default: 9)
 */
export function getPMDSpecies(speciesName: string, genNum = 9) {
    const gen = gens.get(genNum);
    const species = gen.species.get(speciesName);

    if (!species) {
        return null;
    }

    return {
        id: species.id,
        name: species.name,
        num: species.num,
        types: species.types as TypeName[],
        baseStats: species.baseStats,
        abilities: species.abilities,
        spriteInfo: getPMDSpriteInfo(speciesName, genNum),
    };
}

/**
 * Search for Pokemon by partial name match.
 * Useful for autocomplete / search UIs.
 *
 * @param query - Partial name to search for
 * @param genNum - Generation number (default: 9)
 * @param limit - Max results to return (default: 20)
 */
export function searchPMDSpecies(query: string, genNum = 9, limit = 20) {
    const gen = gens.get(genNum);
    const results: ReturnType<typeof getPMDSpecies>[] = [];
    const lowerQuery = query.toLowerCase();

    for (const species of gen.species) {
        if (results.length >= limit) break;
        if (species.name.toLowerCase().includes(lowerQuery)) {
            results.push(getPMDSpecies(species.name, genNum));
        }
    }

    return results.filter(Boolean);
}

/**
 * Get all Pokemon species available for a generation.
 * Includes sprite availability info.
 */
export function getAllPMDSpecies(genNum = 9) {
    const gen = gens.get(genNum);
    const species: ReturnType<typeof getPMDSpriteInfo>[] = [];

    for (const s of gen.species) {
        species.push(getPMDSpriteInfo(s.name, genNum));
    }

    return species;
}
