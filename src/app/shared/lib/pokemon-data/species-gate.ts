/**
 * Is a Pokémon of `species` one of `gate`? The species gate on a lookalike
 * item (doc 06 §3.12): the Gravelyrock's IQ for a Sudowoodo or a Bonsly,
 * the Mix Elixir's PP for a Linoone. Names as the dex writes them; a
 * regional forme counts as its species ('Linoone-Galar' is a Linoone).
 *
 * A file of its own, with no imports, so the bag's target picker
 * (`item-target.ts`) and the dungeon's executor can ask it without loading
 * the dex that `pmd-gummi.ts` reads.
 */
export function isOneOfSpecies(species: string, gate: readonly string[]): boolean {
    return gate.some(name => species === name || species.startsWith(`${name}-`));
}
