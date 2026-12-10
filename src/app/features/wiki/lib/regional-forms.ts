/**
 * Regional forms (Linoone-Galar, Vulpix-Alola) for the wiki (Discord #chat,
 * 2026-12-06: "Galarian Linoone" found nothing in the finder, and three
 * players asked where one lives).
 *
 * A regional form is a dex forme named for Alola, Galar, Hisui or Paldea
 * (`Galar`, `Paldea-Combat`), never a battle state (Darmanitan-Galar-Zen)
 * or a Totem (Raticate-Alola-Totem). No spawn table, boss, raid, Pit trial,
 * fishing pool or partner list names one, so there are two ways in: the
 * Luminous Spring in the form's own region (`regional-evolution.ts`, since
 * 2026-12-10) and the Minecraft server, from which each travels as itself.
 * `spawn-index.spec.ts` holds that to `catalogueToCobblemon` (an `exact`
 * match for every one) and to every source list, and holds the town's
 * Spring (`evolutionTargets`) to never offering one, so this file needs
 * neither table. `regionalForm` reads the same rule as the game's
 * `formRegionOf`.
 */
import { pmdGenerations } from '../../../shared/lib/pokemon-data';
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

const isFormRegion = (text: string): text is FormRegion => Object.hasOwn(REGION_ADJECTIVES, text);

const dex = () => pmdGenerations.get(9);

/** The regional form `name` is, or null for any other Pokémon. */
export function regionalForm(name: string): RegionalForm | null {
    const species = dex().species.get(name);
    if (!species?.forme || species.battleOnly || species.num <= 0) return null;
    const [region, ...rest] = species.forme.split('-');
    if (!isFormRegion(region) || rest.includes('Totem')) return null;
    const breed = rest.length > 0 ? ` (${rest.join(' ')} Breed)` : '';
    return { region, base: species.baseSpecies, label: `${REGION_ADJECTIVES[region]} ${species.baseSpecies}${breed}` };
}

/** Every regional form, in dex order, by the dex's name (`Linoone-Galar`). */
export function regionalFormNames(): string[] {
    return [...dex().species].filter(species => regionalForm(species.name)).map(species => species.name);
}

/**
 * The regional forms the main series evolves `name` into and no Luminous
 * Spring does (none since the regional Springs; kept so a dex bump that
 * adds a form with no Spring shows on the row rather than vanishing) (Vulpix-Alola into Ninetales-Alola, Cubone into
 * Marowak-Alola), given its family (`evolutionLine`). Another forme the
 * Spring lacks (Meowstic-F) is the Pokémon it does offer, so it is not counted.
 */
export function evolvesElsewhere(name: string, family: EvolutionLine | null): string[] {
    const evos = dex().species.get(name)?.evos ?? [];
    return evos.filter(evo => regionalForm(evo) && !family?.steps.some(step => step.from === name && step.to === evo));
}
