import { RT_FRIEND_AREA_BY_SPECIES, TYPE_FALLBACK_ZONE } from './friend-areas.config';
import { HOME_ZONE_IDS } from './terrain-registry';
import type { HomeZoneId } from './terrain-registry';
import { pmdGenerations } from '../lib/pokemon-data/pmd-generations';
import { getPMDSpecies } from '../lib/pokemon-data/pmd-species-adapter';

/**
 * The starter's tent (ticket #1583, part 4).
 *
 * Playtest: "from outside, the starter home should be a tent themed on the
 * player's starter." So the tier-0 campsite is not one tent but sixteen, one
 * per starter the personality quiz can hand out (`nature_to_pokemon` in the
 * quiz's `game-config.ts` — only the FIRST species of each pair is ever
 * given), and the one standing on the plot is picked by the hero's line.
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
 * The GROUND the starter home stands on (owner 2026-10-13): the partner's
 * own friend area. `starterHomeTheme()` above is the hero's TENT; the zone
 * under it follows the PARTNER, so a Charmander hero with a Pikachu partner
 * pitches the Charmander tent in Energetic Forest.
 *
 * The partner's own Rescue Team row first, then its own primary type's
 * fallback zone. Deliberately NOT `friendAreaFor()`: there is no ancestor
 * walk, because the partner the player picked is the species whose home
 * this is, not the one its line started from.
 *
 * Undefined for no partner, a name the dex does not know, or a zone with no
 * authored home map (an Ice partner's Frigid Cavern, today). Never a stand-in
 * ground: the caller then writes no terrain at all, and Persian's free deed
 * pick still asks, as it did before.
 */
export function starterTerrainFor(partnerSpecies: string | undefined): HomeZoneId | undefined {
    if (!partnerSpecies) return undefined;
    const found = pmdGenerations.get(9).species.get(partnerSpecies);
    if (!found || found.num <= 0) return undefined;
    const primaryType = getPMDSpecies(found.name)?.types[0];
    const zone = RT_FRIEND_AREA_BY_SPECIES[found.name] ?? (primaryType && TYPE_FALLBACK_ZONE[primaryType]);
    return HOME_ZONE_IDS.find(id => id === zone);
}
