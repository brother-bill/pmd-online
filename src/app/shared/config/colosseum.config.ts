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

export type ColosseumArchetypeId = 'swarm' | 'evolution' | 'typeClash' | 'warband' | 'mirror' | 'legend';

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
    { id: 'swarm', weights: [4, 4, 3, 3, 2, 2, 2, 1, 1], eliteShare: [0.1, 0.3], levelGap: [6, 12] },
    { id: 'evolution', weights: [4, 4, 3, 3, 2, 2, 2, 2, 1], eliteShare: [0.15, 0.35], levelGap: [4, 10] },
    { id: 'typeClash', weights: [0, 0, 3, 3, 3, 3, 3, 3, 3], eliteShare: [0.4, 0.5], levelGap: [3, 8] },
    { id: 'warband', weights: [0, 1, 3, 3, 3, 3, 3, 3, 4], eliteShare: [0.35, 0.5], levelGap: [2, 6] },
    { id: 'mirror', weights: [0, 0, 0, 0, 2, 2, 2, 2, 3], eliteShare: [0.4, 0.5], levelGap: [1, 4] },
    // Three legends and a full horde are 33 bodies: bouts 6–7, not the Finale.
    { id: 'legend', weights: [0, 0, 0, 0, 0, 1, 2, 0, 0], eliteShare: [0.02, 0.06], eliteMax: 3, levelGap: [8, 15] },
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

/** Legends: one to three of them against a horde. */
export const COLOSSEUM_LEGENDS = [
    'Zapdos', 'Moltres', 'Articuno', 'Entei', 'Raikou', 'Suicune', 'Regirock', 'Registeel', 'Regice',
] as const;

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
