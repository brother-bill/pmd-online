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
