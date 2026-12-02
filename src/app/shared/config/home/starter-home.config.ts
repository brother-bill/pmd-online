import { RT_FRIEND_AREA_BY_SPECIES, TYPE_FALLBACK_ZONE } from '../zones/friend-areas.config';
import { nearestCamp } from '../terrain-registry';
import type { BaseTerrainId } from '../terrain-registry';
import { pmdGenerations } from '../../lib/pokemon-data/pmd-generations';
import { getPMDSpecies } from '../../lib/pokemon-data/pmd-species-adapter';

/**
 * The starter's tent (ticket #1583, part 4).
 *
 * Playtest: "from outside, the starter home should be a tent themed on the
 * player's starter." So the tier-0 campsite is not one tent but sixteen, one
 * per species in the first column of the quiz's `nature_to_pokemon`
 * (`game-config.ts`), which was every starter the quiz gave until the player
 * chose between both of a nature's pair (owner 2026-12-02). The second column
 * adds three species no line here holds (Eevee, Skitty and Vulpix): their
 * heroes get the plain tent and house until they have art of their own
 * (`STARTER_HOMES_AWAITING_ART`). The one standing on the plot is picked by
 * the hero's line.
 *
 * Keyed by evolution LINE, not by species, because the hero is the quiz
 * starter's roster entry and that entry evolves: a Charizard hero still
 * lives in the Charmander tent. Each family lists every species on the line
 * from its base (a baby counts — Pichu is Pikachu's), and
 * `starter-home.config.spec.ts` holds every list to `evolutionTargets()`, so
 * a line this table forgets a stage of is a red spec rather than a hero who
 * evolves into the plain tent.
 *
 * Names are the dex's English species names, the same strings a roster
 * entry's `species` carries and `evolutionTargets()` takes.
 */
export const STARTER_HOME_FAMILIES = {
    bulbasaur: ['Bulbasaur', 'Ivysaur', 'Venusaur'],
    charmander: ['Charmander', 'Charmeleon', 'Charizard'],
    squirtle: ['Squirtle', 'Wartortle', 'Blastoise'],
    pikachu: ['Pichu', 'Pikachu', 'Raichu'],
    chikorita: ['Chikorita', 'Bayleef', 'Meganium'],
    cyndaquil: ['Cyndaquil', 'Quilava', 'Typhlosion'],
    totodile: ['Totodile', 'Croconaw', 'Feraligatr'],
    treecko: ['Treecko', 'Grovyle', 'Sceptile'],
    torchic: ['Torchic', 'Combusken', 'Blaziken'],
    mudkip: ['Mudkip', 'Marshtomp', 'Swampert'],
    turtwig: ['Turtwig', 'Grotle', 'Torterra'],
    chimchar: ['Chimchar', 'Monferno', 'Infernape'],
    piplup: ['Piplup', 'Prinplup', 'Empoleon'],
    shinx: ['Shinx', 'Luxio', 'Luxray'],
    riolu: ['Riolu', 'Lucario'],
    phanpy: ['Phanpy', 'Donphan'],
} as const satisfies Record<string, readonly string[]>;

/**
 * The quiz heroes with no themed tent or house yet (checked against the live
 * `objects/manifest.json` on 2026-12-02: no `Tent_*` and no `House_Hero_*`
 * sheet for any of the three). Their heroes stand the plain tent and, from
 * the deed, the plain house. No placeholder is shipped for them: a line joins
 * `STARTER_HOME_FAMILIES` (and `HERO_HOUSE_CODES`, `house-registry.ts`) only
 * once its sheets are on the CDN, the art `awaitedStarterHomeSheets` names.
 * `starter-home.config.spec.ts` fails a quiz hero that is in neither list.
 *
 * When the art lands, each line lists every stage from its base, as the
 * others do: Eevee and its eight evolutions, Skitty and Delcatty, Vulpix and
 * Ninetales.
 */
export const STARTER_HOMES_AWAITING_ART = ['Eevee', 'Skitty', 'Vulpix'] as const;

/**
 * The `objects/` sheets a starter line's tent and tier-1 house are drawn
 * from: exactly the keys `house-registry.ts` builds for a themed line
 * (`starterTent`, `heroHouse`), so the art the operator makes for a waiting
 * line is these, in the existing sets' geometry (tent: one 120² frame, drawn
 * at 80²; house: the 448×336 sheet of 112² cells, rows closed / ajar / open,
 * four night-flicker columns, a day sheet and its night twin).
 */
export function awaitedStarterHomeSheets(species: string): string[] {
    return [`Tent_${species}.None`, `House_Hero_${species}_V1.None`, `House_Hero_${species}_V1.Night`];
}

/** One themed tent per starter line, named for the starter itself. */
export type StarterHomeTheme = keyof typeof STARTER_HOME_FAMILIES;

/** Every theme, in the table's own order (the quiz's starter order). */
export const STARTER_HOME_THEMES = Object.keys(STARTER_HOME_FAMILIES) as StarterHomeTheme[];

/**
 * Whose line `species` is on, or undefined for a species no starter line
 * holds — a debug recruit standing in as hero, a save from before the quiz.
 * Those get the plain tent, which is what every camp had before this.
 */
export function starterHomeTheme(species: string | undefined): StarterHomeTheme | undefined {
    if (!species) return undefined;
    return STARTER_HOME_THEMES.find(theme =>
        (STARTER_HOME_FAMILIES[theme] as readonly string[]).includes(species),
    );
}

/**
 * The GROUND the starter home stands on (owner 2026-10-13): the camp nearest
 * the partner's own friend area. `starterHomeTheme()` above is the hero's
 * TENT; the ground under it follows the PARTNER, so a Charmander hero
 * with a Pikachu partner pitches the Charmander tent in the Forest Clearing,
 * the camp nearest Energetic Forest.
 *
 * The partner's own Rescue Team row first, then its own primary type's
 * fallback zone. Deliberately NOT `friendAreaFor()`: there is no ancestor
 * walk, because the partner the player picked is the species whose home
 * this is, not the one its line started from.
 *
 * A camp, not the friend area itself (owner 2026-11-05): a base stands only
 * on the seven camps, the ground the 3D camp view is built for. The friend
 * area is still the partner's, as a Friend Area (doc 65); this picks the camp
 * of the same kind (`nearestCamp`, by the zone's habitat).
 *
 * Undefined for no partner, a name the dex does not know, or a zone the
 * registry does not hold. Never a stand-in ground: the caller then writes no
 * terrain at all, and Persian's free deed pick still asks, as it did before.
 */
export function starterTerrainFor(partnerSpecies: string | undefined): BaseTerrainId | undefined {
    if (!partnerSpecies) return undefined;
    const found = pmdGenerations.get(9).species.get(partnerSpecies);
    if (!found || found.num <= 0) return undefined;
    const primaryType = getPMDSpecies(found.name)?.types[0];
    const zone = RT_FRIEND_AREA_BY_SPECIES[found.name] ?? (primaryType && TYPE_FALLBACK_ZONE[primaryType]);
    return zone ? nearestCamp(zone) : undefined;
}
