/**
 * The Colosseum's content (doc 64 §2.1): the archetypes a bout is drawn
 * from and the species each one fields. Tuning numbers (the ladder, the
 * book, the kit) live in `BALANCE.colosseum`; this file is data, the way
 * `dojo.config.ts` holds the dojo's shapes.
 *
 * Every archetype is two sides: the ELITE side (fewer, stronger bodies) and
 * the HORDE side, whose head count is the generator's knob — "how many
 * Rattata does it take" is the title card. Pools name species with shipped
 * PMD sprites and at least one damaging move at the ladder's levels; the
 * bank builder still drops any fighter whose moveset has none.
 */

export type ColosseumArchetypeId = 'swarm' | 'evolution' | 'typeClash' | 'warband' | 'legend' | 'spectacle';

export interface ColosseumArchetype {
    id: ColosseumArchetypeId;
    /** Draw weight per bout (index = bout, `BALANCE.colosseum.ladder`). */
    weights: readonly number[];
    /** Elite share of the bout's head count, inclusive range. */
    eliteShare: readonly [number, number];
    /** Hard cap on the elite count (a legend is one to three bodies). */
    eliteMax?: number;
    /** Elite level above the horde's, inclusive range. */
    levelGap: readonly [number, number];
}

export const COLOSSEUM_ARCHETYPES: readonly ColosseumArchetype[] = [
    { id: 'swarm', weights: [4, 4, 3, 3, 2, 2, 2, 1, 0], eliteShare: [0.1, 0.3], levelGap: [6, 12] },
    { id: 'evolution', weights: [4, 4, 3, 3, 2, 2, 2, 2, 0], eliteShare: [0.15, 0.35], levelGap: [4, 10] },
    { id: 'typeClash', weights: [0, 0, 3, 3, 3, 3, 3, 3, 0], eliteShare: [0.4, 0.5], levelGap: [3, 8] },
    { id: 'warband', weights: [0, 1, 3, 3, 3, 3, 3, 3, 0], eliteShare: [0.35, 0.5], levelGap: [2, 6] },
    // Three legends and a full horde are 33 bodies: bouts 6–7, not the Finale.
    { id: 'legend', weights: [0, 0, 0, 0, 0, 1, 2, 1, 0], eliteShare: [0.02, 0.06], eliteMax: 3, levelGap: [8, 15] },
    // The Finale (owner, 2026-10-26: "the Finale must be the spectacle"):
    // two armies of many species, each led by legends and a mega, with
    // shinies in the ranks. The mirror archetype is gone: no bout fields the
    // same species on both sides (`proposeCandidate`).
    { id: 'spectacle', weights: [0, 0, 0, 0, 0, 0, 0, 0, 1], eliteShare: [0.47, 0.5], levelGap: [1, 4] },
];

/** Small bodies: the horde. */
export const COLOSSEUM_SMALL = [
    'Rattata', 'Pidgey', 'Spearow', 'Ekans', 'Sandshrew', 'Zubat', 'Diglett', 'Meowth', 'Mankey',
    'Geodude', 'Machop', 'Poliwag', 'Oddish', 'Bellsprout', 'Paras', 'Venonat', 'Gastly', 'Voltorb',
    'Koffing', 'Sentret', 'Zigzagoon', 'Wurmple', 'Shinx', 'Starly', 'Bidoof',
] as const;

/** Mid bodies: warbands and the mirror. */
export const COLOSSEUM_MID = [
    'Raticate', 'Pidgeotto', 'Arbok', 'Sandslash', 'Golbat', 'Primeape', 'Graveler', 'Machoke',
    'Poliwhirl', 'Gloom', 'Weepinbell', 'Haunter', 'Electrode', 'Growlithe', 'Ponyta', 'Eevee',
    'Pikachu', 'Psyduck', 'Nidorino', 'Nidorina', 'Kadabra', 'Furret', 'Linoone', 'Luxio', 'Staravia',
] as const;

/** Big bodies: the swarm's giants. */
export const COLOSSEUM_GIANTS = [
    'Charizard', 'Blastoise', 'Venusaur', 'Onix', 'Snorlax', 'Gyarados', 'Machamp', 'Golem',
    'Arcanine', 'Nidoking', 'Nidoqueen', 'Rhydon', 'Lapras', 'Gengar', 'Scizor', 'Heracross',
    'Ursaring', 'Steelix', 'Tyranitar', 'Aggron', 'Garchomp', 'Dragonite',
] as const;

/** Evolution lines, base first. */
export const COLOSSEUM_LINES: readonly (readonly [string, string])[] = [
    ['Charmander', 'Charizard'], ['Squirtle', 'Blastoise'], ['Bulbasaur', 'Venusaur'],
    ['Machop', 'Machamp'], ['Geodude', 'Golem'], ['Gastly', 'Gengar'], ['Larvitar', 'Tyranitar'],
    ['Dratini', 'Dragonite'], ['Aron', 'Aggron'], ['Gible', 'Garchomp'], ['Rhyhorn', 'Rhydon'],
    ['Shinx', 'Luxray'], ['Cyndaquil', 'Typhlosion'], ['Totodile', 'Feraligatr'],
    ['Chikorita', 'Meganium'], ['Treecko', 'Sceptile'], ['Torchic', 'Blaziken'], ['Mudkip', 'Swampert'],
];

/** Legends: one to three of them against a horde, and the Finale's leaders. */
export const COLOSSEUM_LEGENDS = [
    'Zapdos', 'Moltres', 'Articuno', 'Entei', 'Raikou', 'Suicune', 'Regirock', 'Registeel', 'Regice',
    'Latias', 'Latios', 'Heatran', 'Cresselia',
] as const;

/**
 * Megas the Finale may field: a dex mega forme (its stats and types) whose
 * CDN sheet carries the mega coat with a full animation set (checked
 * against `sprites/<id>/manifest.json`, 2026-10-26). Charizard's CDN mega is
 * X only; there is no Mega Charizard Y art. Legendary megas (Mewtwo,
 * Latias, Latios, Rayquaza) are left out: one would decide a 30v30 alone.
 */
export const COLOSSEUM_MEGAS: readonly (readonly [species: string, forme: string])[] = [
    ['Charizard', 'Mega-X'], ['Gengar', 'Mega'], ['Aerodactyl', 'Mega'], ['Lucario', 'Mega'],
    ['Tyranitar', 'Mega'], ['Steelix', 'Mega'], ['Houndoom', 'Mega'], ['Absol', 'Mega'],
    ['Manectric', 'Mega'], ['Gardevoir', 'Mega'], ['Gallade', 'Mega'], ['Kangaskhan', 'Mega'],
    ['Alakazam', 'Mega'], ['Banette', 'Mega'], ['Altaria', 'Mega'], ['Glalie', 'Mega'],
    ['Lopunny', 'Mega'], ['Sableye', 'Mega'], ['Mawile', 'Mega'], ['Medicham', 'Mega'], ['Camerupt', 'Mega'],
];

/**
 * Moves the pit's AI never picks, measured over the whole bank (a probe of
 * every strike, 2026-10-26), on top of the rule `EnemyAI.mayChoose` states
 * (a self-cast status move outside its setup tables). A frozen moveset
 * skips them for the next move the species learns, so no fighter walks in
 * with a dead slot.
 */
export const COLOSSEUM_IDLE_MOVES: ReadonlySet<string> = new Set(['Foresight', 'Odor Sleuth', 'Miracle Eye']);

/**
 * Type clash (doc 64 §2.1): the side with the type ADVANTAGE is the horde,
 * so levels and counts fight types. `[elite pool, horde pool]` per clash.
 */
export const COLOSSEUM_TYPE_CLASHES: readonly (readonly [readonly string[], readonly string[]])[] = [
    [['Arcanine', 'Rapidash', 'Ninetales', 'Magmar'], ['Squirtle', 'Poliwag', 'Psyduck', 'Totodile']],
    [['Venusaur', 'Victreebel', 'Vileplume', 'Exeggutor'], ['Charmander', 'Vulpix', 'Growlithe', 'Ponyta']],
    [['Blastoise', 'Golduck', 'Poliwrath', 'Seaking'], ['Oddish', 'Bellsprout', 'Chikorita', 'Treecko']],
    [['Gyarados', 'Starmie', 'Kingler', 'Feraligatr'], ['Pikachu', 'Voltorb', 'Magnemite', 'Shinx']],
    [['Raichu', 'Electabuzz', 'Jolteon', 'Luxray'], ['Diglett', 'Sandshrew', 'Geodude', 'Phanpy']],
    [['Snorlax', 'Ursaring', 'Kangaskhan', 'Tauros'], ['Machop', 'Mankey', 'Makuhita', 'Meditite']],
    [['Machamp', 'Hitmonlee', 'Hitmonchan', 'Primeape'], ['Abra', 'Drowzee', 'Natu', 'Ralts']],
    [['Pidgeot', 'Fearow', 'Dodrio', 'Staraptor'], ['Geodude', 'Onix', 'Larvitar', 'Aron']],
];
