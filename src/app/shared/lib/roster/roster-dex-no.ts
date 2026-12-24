import { findSpecies } from '@singularity/pmd-contracts';

/**
 * A stored Pokémon's own National Dex number.
 *
 * Until 2026-12-24 a recruit's `dexNo` was read off its SPRITE id, which is
 * '0000' for every species the CDN had no sprite of that day
 * (`MISSING_SPRITE_DEX_NOS`, a list that has shrunk since), so rows of those
 * species were saved with 0. The species names the number; a stored 0 is
 * only ever that mistake, and any other stored number is kept.
 *
 * Read from the contract's catalog and not the dex (`getPMDSpecies`): the
 * save opens, and a cloud copy is restored, before the dex chunk is loaded.
 * 0 is still the answer for a name neither knows.
 */
export function ownDexNo(row: { readonly species: string; readonly dexNo: number }): number {
    return row.dexNo === 0 ? (findSpecies(row.species)?.dexNo ?? 0) : row.dexNo;
}
