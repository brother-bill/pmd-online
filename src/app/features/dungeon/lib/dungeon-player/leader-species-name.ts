/** The roster fields a leader's sprite name is read from (`PmdRosterEntry` fits). */
export interface LeaderSpeciesSource {
    species: string;
    dexNo: number;
}

/**
 * The species name a rebuilt leader's sprite loads under: the roster
 * leader's own, when `pokemonId` (the padded dex id being drawn) is its
 * number, else undefined (a debug species swap names its own).
 *
 * The loader reads a sprite FORM off the name when the coat names none
 * (`PokemonLoaderService.loadPokemon`, `speciesFormVariant`), so the name
 * has to be the Pokémon the player has, never a dex list's name for the
 * number: a leader switch to a plain Decidueye loaded under
 * 'Decidueye-Hisui' and drew the Hisuian sprite (Discord #bugs
 * 2026-12-08). The same number rule as the scene's `leaderSpriteVariant`.
 */
export function leaderSpeciesName(
    leader: LeaderSpeciesSource | null | undefined,
    pokemonId: string,
): string | undefined {
    if (!leader || typeof leader.species !== 'string' || leader.species === '') return undefined;
    return String(leader.dexNo).padStart(4, '0') === pokemonId ? leader.species : undefined;
}
