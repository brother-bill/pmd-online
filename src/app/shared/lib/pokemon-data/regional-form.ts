/**
 * Which Pokémon are regional forms (Alolan Raichu, Galarian Linoone), read
 * once for the whole game: the dungeon's regional Springs
 * (`regional-evolution.ts`'s `formRegionOf`) and the wiki
 * (`regional-forms.ts`'s labels, the spawn index) both ask here. It lives in
 * shared code because the dungeon feature may not import the wiki
 * (`pmd/feature-order`).
 *
 * A regional form is a dex forme named for Alola, Galar, Hisui or Paldea
 * (`Galar`, `Paldea-Combat`), never:
 *  - a battle state (Darmanitan-Galar-Zen, which a Galarian Darmanitan
 *    takes in a fight and leaves after it);
 *  - a Totem (Raticate-Alola-Totem);
 *  - a costume named for a region (`NOT_REGIONAL`): Pikachu-Alola is the
 *    Pikachu in Ash's Alola cap, not an Alolan Pikachu.
 */
import { pmdGenerations } from './pmd-generations';

/** A main-series region a regional form is named for (`Linoone-Galar`, `Tauros-Paldea-Combat`). */
export type FormRegion = 'Alola' | 'Galar' | 'Hisui' | 'Paldea';

/** Every form region, in the order the main series reached them. */
export const FORM_REGIONS: readonly FormRegion[] = ['Alola', 'Galar', 'Hisui', 'Paldea'];

/** Formes named for a region that are a costume, not a regional form. */
const NOT_REGIONAL: ReadonlySet<string> = new Set(['Pikachu-Alola']);

/** A regional form: its region and the species it is a form of. */
export interface RegionalFormOf {
    readonly region: FormRegion;
    /** The base species, `Linoone`. */
    readonly base: string;
}

/** The dex fields a regional form is read from (a `@pkmn/data` species has them all). */
export interface RegionalFormFields {
    readonly name: string;
    readonly baseSpecies: string;
    readonly forme?: string;
    readonly battleOnly?: unknown;
    readonly num: number;
}

const isFormRegion = (text: string): text is FormRegion => (FORM_REGIONS as readonly string[]).includes(text);

/** The regional form `species` is, or null for any other Pokémon. */
export function regionalFormOfSpecies(species: RegionalFormFields): RegionalFormOf | null {
    if (!species.forme || species.battleOnly || species.num <= 0 || NOT_REGIONAL.has(species.name)) return null;
    const [region, ...rest] = species.forme.split('-');
    if (!isFormRegion(region) || rest.includes('Totem')) return null;
    return { region, base: species.baseSpecies };
}

/** The regional form the dex's `name` is (`Linoone-Galar` → Galar, Linoone), or null for any other Pokémon. */
export function regionalFormOf(name: string): RegionalFormOf | null {
    const species = pmdGenerations.get(9).species.get(name);
    return species ? regionalFormOfSpecies(species) : null;
}
