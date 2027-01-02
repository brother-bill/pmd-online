import type { TypeName } from '@pkmn/data';

import type { PMDSpriteInfo } from './pmd-types';
import { pmdGenerations as gens } from './pmd-generations';
import { BALANCE } from '../../config/balance.config';
import { hasSprite } from '../../config/sprite-coverage';
import { SPRITELESS_WILD, isSpritelessForm } from '../../config/substitute-art';
import { SUBSTITUTE_SPRITE_ID } from '../sprites/substitute-doll';

/** Max sprite ID available in local-assets/sprites/ */
const MAX_SPRITE_ID = 1025;

/**
 * The `sprites/<id>` directory that draws a dex number: its own, or the
 * Substitute doll's when the CDN has no sprite of it (`hasSprite`). THE
 * number → sprite answer, `getPMDSpriteInfo`'s for a name, for a body that
 * already knows its number: padding the number alone asks for a directory
 * that is not there, and a load that finds no manifest gives no body at all.
 * A form with no sprite (`isSpritelessForm`) shares its species' number: the
 * loaders tell it by its form (`spriteDirectoryOf`).
 */
export function drawnSpriteId(dexNo: number | string): string {
    const num = Number(dexNo);
    return num <= MAX_SPRITE_ID && hasSprite(num) ? String(num).padStart(4, '0') : SUBSTITUTE_SPRITE_ID;
}

/**
 * Resolve a Pokemon species name to its PMD sprite info.
 * Falls back to the Substitute doll (substitute-doll.ts) if no sprite exists.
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
    // Substitute doll while keeping its real stats/moves/abilities. So does a
    // form with no sprite of its own (Galarian Stunfisk).
    const spriteAvailable =
        dexNum > 0 && dexNum <= MAX_SPRITE_ID && hasSprite(dexNum) && !isSpritelessForm(species.name);

    return {
        spriteId: spriteAvailable ? drawnSpriteId(dexNum) : SUBSTITUTE_SPRITE_ID,
        name: species.name,
        isSubstitute: !spriteAvailable,
        hasSprite: spriteAvailable,
    };
}

/**
 * May a row of the spawn tables stand on a floor? A species with no sprite at
 * all is left out, so floors do not fill with dolls, but for the two of
 * `SPRITELESS_WILD`. They and a form with no sprite (`isSpritelessForm`) are
 * in their tables on purpose, and stand as the doll under their own name
 * (owner 2026-12-29 and 2026-12-31). The floor's pool, the Dungeon Gate's
 * wildlife and the wiki's spawn finder all ask here, so they agree.
 */
export function canLiveWild(speciesName: string): boolean {
    return isSpritelessForm(speciesName) || SPRITELESS_WILD.has(speciesName) || getPMDSpriteInfo(speciesName).hasSprite;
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

/**
 * The abilities a dungeon body of this species has, in slot order: one or
 * two, and BOTH work at once. That is Explorers of Sky's rule: a Pokémon
 * there carries every ability its species has (an Eevee is Run Away and
 * Adaptability together), where the main series picks one.
 *
 * The pair is slots 0 and 1 of today's dex, for every species (owner
 * 2026-12-19, #7033): a Pokémon from Explorers of Sky's dex takes the
 * regular abilities the main series gives it now, not the ones it had in
 * generation 4 (Gengar is Cursed Body, Pelipper Keen Eye and Drizzle).
 * Hidden abilities are never among them, and of the special ones (slot S)
 * only Zygarde's Power Construct is, in both of its formes, while
 * `BALANCE.zygardeComplete` is on (doc 114 §4). Unknown species: an empty list.
 */
export function eosAbilities(speciesName: string): readonly string[] {
    const today = gens.get(9).species.get(speciesName);
    if (!today) return [];
    const abilities = today.abilities;
    if (BALANCE.zygardeComplete.enabled && abilities.S === 'Power Construct') return [abilities[0], abilities.S];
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

