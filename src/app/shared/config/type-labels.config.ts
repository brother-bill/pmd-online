import type { TypeName } from '@pkmn/data';
import type { ExclusiveType } from './exclusive-items/exclusive-effects';

/**
 * A Pokémon type's name in the player's language: the language pack key for
 * each `@pkmn/data` type. One table for every screen that names a type (the
 * wiki's damage calculator, the quiz's starter choice), so a type cannot be
 * called two things.
 *
 * The rows live with the wiki calculator's strings (the `type` group), where the calculator
 * first needed them; moving the strings would change every translation's
 * key for nothing.
 */
export const TYPE_LABEL_KEYS: Readonly<Record<TypeName, string>> = {
    Normal: 'story.wiki.calculator.type.normal',
    Fire: 'story.wiki.calculator.type.fire',
    Water: 'story.wiki.calculator.type.water',
    Electric: 'story.wiki.calculator.type.electric',
    Grass: 'story.wiki.calculator.type.grass',
    Ice: 'story.wiki.calculator.type.ice',
    Fighting: 'story.wiki.calculator.type.fighting',
    Poison: 'story.wiki.calculator.type.poison',
    Ground: 'story.wiki.calculator.type.ground',
    Flying: 'story.wiki.calculator.type.flying',
    Psychic: 'story.wiki.calculator.type.psychic',
    Bug: 'story.wiki.calculator.type.bug',
    Rock: 'story.wiki.calculator.type.rock',
    Ghost: 'story.wiki.calculator.type.ghost',
    Dragon: 'story.wiki.calculator.type.dragon',
    Dark: 'story.wiki.calculator.type.dark',
    Steel: 'story.wiki.calculator.type.steel',
    Fairy: 'story.wiki.calculator.type.fairy',
    Stellar: 'story.wiki.calculator.type.stellar',
    '???': 'story.wiki.calculator.type.unknown',
};

/** `value` as one of the 18 types a Pokémon can have, or undefined for anything else ('???' and Stellar included). */
export function pokemonType(value: unknown): ExclusiveType | undefined {
    if (typeof value !== 'string' || !Object.hasOwn(TYPE_LABEL_KEYS, value)) return undefined;
    return value === '???' || value === 'Stellar' ? undefined : (value as ExclusiveType);
}
