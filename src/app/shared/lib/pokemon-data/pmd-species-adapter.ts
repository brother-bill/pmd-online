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

/**
 * The genders a species can have, from the same @pkmn data `rollGender`
 * reads: both for a ratio species (male first), one for a fixed gender, none
 * for a genderless one or a name @pkmn does not know. The quiz's starter
 * gender (`starterGender`) never gives one this lacks.
 */
export function speciesGenders(speciesName: string, genNum = 9): readonly ('M' | 'F')[] {
    const sp = gens.get(genNum).species.get(speciesName);
    if (!sp || sp.gender === 'N') return [];
    if (sp.gender === 'F' || sp.gender === 'M') return [sp.gender];
    const ratioM = sp.genderRatio?.M ?? 0.5;
    if (ratioM <= 0) return ['F'];
    if (ratioM >= 1) return ['M'];
    return ['M', 'F'];
}

/** The last dex number Explorers of Sky has: Arceus, generation 4's end. */
const EOS_LAST_DEX = 493;

/**
 * The abilities a dungeon body of this species has, in slot order: one or
 * two, and BOTH work at once. That is Explorers of Sky's rule: a Pokémon
 * there carries every ability its species has (an Eevee is Run Away and
 * Adaptability together), where the main series picks one. Hidden abilities
 * are not among them (generation 5 brought those, after Explorers of Sky).
 *
 * A species Explorers of Sky has (dex 1 to 493) takes generation 4's pair,
 * which is what that game read: thirteen species have changed since
 * (Gengar's Levitate became Cursed Body in generation 7, Pelipper gained
 * Drizzle in generation 5). A later species takes slots 0 and 1 of today's
 * dex. Unknown species: an empty list.
 */
export function eosAbilities(speciesName: string): readonly string[] {
    const today = gens.get(9).species.get(speciesName);
    if (!today) return [];
    const eos = today.num <= EOS_LAST_DEX ? gens.get(4).species.get(speciesName) : undefined;
    const abilities = (eos ?? today).abilities;
    return abilities[1] && abilities[1] !== abilities[0] ? [abilities[0], abilities[1]] : [abilities[0]];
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

