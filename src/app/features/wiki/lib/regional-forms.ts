/**
 * Regional forms (Linoone-Galar, Vulpix-Alola) for the wiki (Discord #chat,
 * 2026-12-06: "Galarian Linoone" found nothing in the finder, and three
 * players asked where one lives): their names in each language, and the
 * main-series evolutions no Spring here offers.
 *
 * Which Pokémon is a regional form is the shared rule
 * (`shared/lib/pokemon-data/regional-form.ts`, the same one the dungeon's
 * regional Springs read): a forme named for Alola, Galar, Hisui or Paldea,
 * never a battle state, a Totem or the Alola cap Pikachu.
 *
 * Where one lives is the spawn index's (`spawn-index.ts`), never a list
 * here. Every regional form travels here from the Minecraft server as
 * itself (`catalogueToCobblemon` is `exact` for each), so each keeps a
 * `travel` source; one may also spawn in a dungeon or be evolved into at
 * its own region's Luminous Spring (`regional-springs.ts`).
 * `spawn-index.spec.ts` holds those rules to the live tables.
 */
import { pmdGenerations, regionalFormOf } from '../../../shared/lib/pokemon-data';
import type { EvolutionLine } from './evolution-line';
import type { FormRegion, RegionalForm } from './spawn-types';

/** `Galarian`, as a regional form is named in English. */
export const REGION_ADJECTIVES: Readonly<Record<FormRegion, string>> = {
    Alola: 'Alolan',
    Galar: 'Galarian',
    Hisui: 'Hisuian',
    Paldea: 'Paldean',
};

/** The region in Japanese, for the form's name there: `マッスグマ（ガラルのすがた）`. */
export const REGION_JA: Readonly<Record<FormRegion, string>> = {
    Alola: 'アローラ',
    Galar: 'ガラル',
    Hisui: 'ヒスイ',
    Paldea: 'パルデア',
};

const dex = () => pmdGenerations.get(9);

/** The regional form `name` is, with its English label, or null for any other Pokémon. */
export function regionalForm(name: string): RegionalForm | null {
    const form = regionalFormOf(name);
    if (!form) return null;
    // A form with more than one breed names it after the region: Tauros-Paldea-Combat.
    const rest = dex().species.get(name)?.forme?.split('-').slice(1) ?? [];
    const breed = rest.length > 0 ? ` (${rest.join(' ')} Breed)` : '';
    return { ...form, label: `${REGION_ADJECTIVES[form.region]} ${form.base}${breed}` };
}

/** Every regional form, in dex order, by the dex's name (`Linoone-Galar`). */
export function regionalFormNames(): string[] {
    return [...dex().species].filter(species => regionalForm(species.name)).map(species => species.name);
}

/**
 * The regional forms the main series evolves `name` into and no Luminous
 * Spring does, given its family (`evolutionLine`). None since the regional
 * Springs, whose steps are in every family; kept so a dex bump that adds a
 * form with no Spring shows on the row rather than vanishing. Another
 * forme the Spring lacks (Wormadam-Sandy) is the Pokémon it does offer, so
 * it is not counted.
 */
export function evolvesElsewhere(name: string, family: EvolutionLine | null): string[] {
    const evos = dex().species.get(name)?.evos ?? [];
    return evos.filter(evo => regionalForm(evo) && !family?.steps.some(step => step.from === name && step.to === evo));
}
