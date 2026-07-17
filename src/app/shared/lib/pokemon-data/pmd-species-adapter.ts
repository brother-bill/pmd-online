import type { TypeName } from '@pkmn/data';

import type { PMDSpriteInfo } from './pmd-types';
import { pmdGenerations as gens } from './pmd-generations';
import { hasSprite } from '../../config/sprite-coverage';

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
    // Anything without a real CDN sprite (out of range OR in the missing
    // list — e.g. the six bosses 889/893/896/1001/1002/1014) renders as the
    // Substitute "?" Pokémon while keeping its real stats/moves/abilities.
    const spriteAvailable = dexNum > 0 && dexNum <= MAX_SPRITE_ID && hasSprite(dexNum);

    return {
        spriteId: spriteAvailable ? dexNum.toString().padStart(4, '0') : SUBSTITUTE_SPRITE_ID,
        name: species.name,
        isSubstitute: !spriteAvailable,
        hasSprite: spriteAvailable,
    };
}

/**
 * Get the full species data for a Pokemon including types, abilities, base stats.
 *
 * @param speciesName - Pokemon species name
 * @param genNum - Generation number (default: 9)
 */
export interface PMDSpeciesInfo {
    id: string;
    name: string;
    num: number;
    types: TypeName[];
    baseStats: Readonly<Record<'hp' | 'atk' | 'def' | 'spa' | 'spd' | 'spe', number>>;
    abilities: Readonly<{ 0: string; 1?: string; H?: string; S?: string }>;
    /** True when the species evolves from something (drives recruit-rate fallback). */
    hasPrevo: boolean;
    /** Breeding egg groups — drives the gen-5+ IQ-group derivation (doc 16). */
    eggGroups: readonly string[];
    spriteInfo: PMDSpriteInfo;
}

/**
 * Roll a gender for a species from its @pkmn gender ratio (doc 16): fixed
 * genders ('F'/'M') are returned as-is; genderless ('N') returns undefined;
 * ratio species roll off `rng` (default Math.random — gender is private roster
 * state, not seeded gameplay). Drives the gender-based evolutions.
 */
export function rollGender(
    speciesName: string,
    rng: () => number = Math.random,
    genNum = 9,
): 'M' | 'F' | undefined {
    const sp = gens.get(genNum).species.get(speciesName);
    if (!sp) return undefined;
    if (sp.gender === 'N') return undefined;
    if (sp.gender === 'F' || sp.gender === 'M') return sp.gender;
    const ratioM = sp.genderRatio?.M ?? 0.5;
    return rng() < ratioM ? 'M' : 'F';
}

export function getPMDSpecies(speciesName: string, genNum = 9): PMDSpeciesInfo | null {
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
        hasPrevo: !!species.prevo,
        eggGroups: species.eggGroups ?? [],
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
export function searchPMDSpecies(query: string, genNum = 9, limit = 20): PMDSpeciesInfo[] {
    const gen = gens.get(genNum);
    const results: (PMDSpeciesInfo | null)[] = [];
    const lowerQuery = query.toLowerCase();

    for (const species of gen.species) {
        if (results.length >= limit) break;
        if (species.name.toLowerCase().includes(lowerQuery)) {
            results.push(getPMDSpecies(species.name, genNum));
        }
    }

    return results.filter((r): r is PMDSpeciesInfo => r !== null);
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
