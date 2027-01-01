import { getPMDSpecies } from './pmd-species-adapter';

const totals = new Map<string, number>();

/** A species' six base stats added up (Bulbasaur's are 318): how strong a species it is (doc 112). 0 for one the dex lacks. */
export function baseStatTotal(species: string): number {
    let total = totals.get(species);
    if (total === undefined) {
        total = Object.values(getPMDSpecies(species)?.baseStats ?? {}).reduce((sum, value) => sum + value, 0);
        totals.set(species, total);
    }
    return total;
}
