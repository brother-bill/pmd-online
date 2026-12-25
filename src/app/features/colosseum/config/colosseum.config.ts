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

/**
 * The pools were widened on 2026-10-27 (owner: "you cant use the same
 * pokemon in another bout"): a run's card fields each species in one bout
 * at most (`drawCard`), and a 30-fighter side fields many species, so the
 * card needs on the order of a hundred species. Each pool is every gen 1–4
 * species with a sprite and a damaging pit move at levels 15 and 35, by
 * base stat total (small < 340 ≤ mid < 470 ≤ giant), less the oddities
 * (Ditto, Smeargle, Unown, Shedinja, the babies, the cocoons).
 */

/** Small bodies: the horde. */
export const COLOSSEUM_SMALL = [
    'Bulbasaur', 'Charmander', 'Squirtle', 'Pidgey', 'Rattata', 'Spearow', 'Ekans', 'Pikachu',
    'Sandshrew', 'Nidoran-F', 'Nidoran-M', 'Clefairy', 'Vulpix', 'Jigglypuff', 'Zubat', 'Oddish',
    'Paras', 'Venonat', 'Diglett', 'Meowth', 'Psyduck', 'Mankey', 'Poliwag', 'Machop',
    'Bellsprout', 'Tentacool', 'Geodude', 'Slowpoke', 'Magnemite', 'Doduo', 'Seel', 'Grimer',
    'Shellder', 'Gastly', 'Drowzee', 'Krabby', 'Voltorb', 'Exeggcute', 'Cubone', 'Horsea',
    'Goldeen', 'Eevee', 'Dratini', 'Chikorita', 'Cyndaquil', 'Totodile', 'Sentret', 'Hoothoot',
    'Ledyba', 'Spinarak', 'Chinchou', 'Natu', 'Mareep', 'Marill', 'Hoppip', 'Sunkern',
    'Wooper', 'Pineco', 'Snubbull', 'Teddiursa', 'Slugma', 'Swinub', 'Remoraid', 'Delibird',
    'Houndour', 'Phanpy', 'Larvitar', 'Treecko', 'Torchic', 'Mudkip', 'Poochyena', 'Zigzagoon',
    'Lotad', 'Seedot', 'Taillow', 'Wingull', 'Ralts', 'Kirlia', 'Surskit', 'Shroomish',
    'Slakoth', 'Nincada', 'Whismur', 'Makuhita', 'Skitty', 'Aron', 'Meditite', 'Electrike',
    'Gulpin', 'Carvanha', 'Numel', 'Spoink', 'Trapinch', 'Cacnea', 'Swablu', 'Barboach',
    'Corphish', 'Baltoy', 'Shuppet', 'Duskull', 'Snorunt', 'Spheal', 'Luvdisc', 'Bagon',
    'Turtwig', 'Chimchar', 'Piplup', 'Starly', 'Bidoof', 'Shinx', 'Buizel', 'Cherubi',
    'Shellos', 'Glameow', 'Stunky', 'Bronzor', 'Gible', 'Hippopotas', 'Skorupi', 'Croagunk',
    'Finneon', 'Snover',
] as const;

/** Mid bodies: warbands and the mirror. */
export const COLOSSEUM_MID = [
    'Ivysaur', 'Charmeleon', 'Wartortle', 'Butterfree', 'Beedrill', 'Pidgeotto', 'Raticate', 'Fearow',
    'Arbok', 'Sandslash', 'Nidorina', 'Nidorino', 'Wigglytuff', 'Golbat', 'Gloom', 'Parasect',
    'Venomoth', 'Dugtrio', 'Persian', 'Primeape', 'Growlithe', 'Poliwhirl', 'Kadabra', 'Machoke',
    'Weepinbell', 'Graveler', 'Ponyta', 'Magneton', 'Farfetch’d', 'Haunter', 'Onix', 'Marowak',
    'Hitmonlee', 'Hitmonchan', 'Lickitung', 'Koffing', 'Rhyhorn', 'Chansey', 'Tangela', 'Seadra',
    'Seaking', 'Staryu', 'Mr. Mime', 'Jynx', 'Porygon', 'Omanyte', 'Kabuto', 'Dragonair',
    'Bayleef', 'Quilava', 'Croconaw', 'Furret', 'Noctowl', 'Ledian', 'Ariados', 'Lanturn',
    'Togetic', 'Flaaffy', 'Azumarill', 'Sudowoodo', 'Skiploom', 'Jumpluff', 'Aipom', 'Sunflora',
    'Yanma', 'Quagsire', 'Murkrow', 'Misdreavus', 'Girafarig', 'Forretress', 'Dunsparce', 'Gligar',
    'Granbull', 'Qwilfish', 'Sneasel', 'Magcargo', 'Piloswine', 'Corsola', 'Skarmory', 'Stantler',
    'Hitmontop', 'Pupitar', 'Grovyle', 'Combusken', 'Marshtomp', 'Mightyena', 'Linoone', 'Beautifly',
    'Dustox', 'Lombre', 'Nuzleaf', 'Swellow', 'Pelipper', 'Masquerain', 'Breloom', 'Vigoroth',
    'Ninjask', 'Loudred', 'Nosepass', 'Delcatty', 'Sableye', 'Mawile', 'Lairon', 'Medicham',
    'Plusle', 'Minun', 'Volbeat', 'Illumise', 'Roselia', 'Swalot', 'Sharpedo', 'Wailmer',
    'Camerupt', 'Vibrava', 'Zangoose', 'Seviper', 'Lunatone', 'Solrock', 'Whiscash', 'Crawdaunt',
    'Lileep', 'Anorith', 'Banette', 'Dusclops', 'Tropius', 'Chimecho', 'Absol', 'Sealeo',
    'Clamperl', 'Shelgon', 'Metang', 'Grotle', 'Monferno', 'Prinplup', 'Staravia', 'Bibarel',
    'Kricketune', 'Luxio', 'Cranidos', 'Shieldon', 'Wormadam', 'Mothim', 'Pachirisu', 'Cherrim',
    'Drifloon', 'Buneary', 'Purugly', 'Chatot', 'Gabite', 'Carnivine', 'Lumineon',
] as const;

/** Big bodies: the swarm's giants. */
export const COLOSSEUM_GIANTS = [
    'Venusaur', 'Charizard', 'Blastoise', 'Pidgeot', 'Raichu', 'Nidoqueen', 'Nidoking', 'Clefable',
    'Ninetales', 'Vileplume', 'Golduck', 'Arcanine', 'Poliwrath', 'Alakazam', 'Machamp', 'Victreebel',
    'Tentacruel', 'Golem', 'Rapidash', 'Slowbro', 'Dodrio', 'Dewgong', 'Muk', 'Cloyster',
    'Gengar', 'Hypno', 'Kingler', 'Electrode', 'Exeggutor', 'Weezing', 'Rhydon', 'Kangaskhan',
    'Starmie', 'Scyther', 'Electabuzz', 'Magmar', 'Pinsir', 'Tauros', 'Gyarados', 'Lapras',
    'Vaporeon', 'Jolteon', 'Flareon', 'Omastar', 'Kabutops', 'Aerodactyl', 'Snorlax', 'Dragonite',
    'Meganium', 'Typhlosion', 'Feraligatr', 'Crobat', 'Xatu', 'Ampharos', 'Bellossom', 'Politoed',
    'Espeon', 'Umbreon', 'Slowking', 'Steelix', 'Scizor', 'Shuckle', 'Heracross', 'Ursaring',
    'Octillery', 'Mantine', 'Houndoom', 'Kingdra', 'Donphan', 'Porygon2', 'Miltank', 'Blissey',
    'Tyranitar', 'Sceptile', 'Blaziken', 'Swampert', 'Ludicolo', 'Shiftry', 'Gardevoir', 'Slaking',
    'Exploud', 'Hariyama', 'Aggron', 'Manectric', 'Wailord', 'Torkoal', 'Grumpig', 'Flygon',
    'Cacturne', 'Altaria', 'Claydol', 'Cradily', 'Armaldo', 'Milotic', 'Glalie', 'Walrein',
    'Huntail', 'Gorebyss', 'Relicanth', 'Salamence', 'Metagross', 'Torterra', 'Infernape', 'Empoleon',
    'Staraptor', 'Luxray', 'Roserade', 'Rampardos', 'Bastiodon', 'Vespiquen', 'Floatzel', 'Gastrodon',
    'Ambipom', 'Drifblim', 'Lopunny', 'Mismagius', 'Honchkrow', 'Skuntank', 'Bronzong', 'Spiritomb',
    'Garchomp', 'Lucario', 'Hippowdon', 'Drapion', 'Toxicroak', 'Abomasnow', 'Weavile', 'Magnezone',
    'Lickilicky', 'Rhyperior', 'Tangrowth', 'Electivire', 'Magmortar', 'Togekiss', 'Yanmega', 'Leafeon',
    'Glaceon', 'Gliscor', 'Mamoswine', 'Porygon-Z', 'Gallade', 'Probopass', 'Dusknoir', 'Froslass',
] as const;

/** Evolution lines, base first. */
export const COLOSSEUM_LINES: readonly (readonly [string, string])[] = [
    ['Bulbasaur', 'Ivysaur'], ['Ivysaur', 'Venusaur'], ['Charmander', 'Charmeleon'], ['Charmeleon', 'Charizard'],
    ['Squirtle', 'Wartortle'], ['Wartortle', 'Blastoise'], ['Pidgey', 'Pidgeotto'], ['Pidgeotto', 'Pidgeot'],
    ['Rattata', 'Raticate'], ['Spearow', 'Fearow'], ['Ekans', 'Arbok'], ['Pikachu', 'Raichu'],
    ['Sandshrew', 'Sandslash'], ['Nidoran-F', 'Nidorina'], ['Nidorina', 'Nidoqueen'], ['Nidoran-M', 'Nidorino'],
    ['Nidorino', 'Nidoking'], ['Clefairy', 'Clefable'], ['Vulpix', 'Ninetales'], ['Jigglypuff', 'Wigglytuff'],
    ['Zubat', 'Golbat'], ['Golbat', 'Crobat'], ['Oddish', 'Gloom'], ['Gloom', 'Vileplume'],
    ['Gloom', 'Bellossom'], ['Paras', 'Parasect'], ['Venonat', 'Venomoth'], ['Diglett', 'Dugtrio'],
    ['Meowth', 'Persian'], ['Psyduck', 'Golduck'], ['Mankey', 'Primeape'], ['Growlithe', 'Arcanine'],
    ['Poliwag', 'Poliwhirl'], ['Poliwhirl', 'Poliwrath'], ['Poliwhirl', 'Politoed'], ['Kadabra', 'Alakazam'],
    ['Machop', 'Machoke'], ['Machoke', 'Machamp'], ['Bellsprout', 'Weepinbell'], ['Weepinbell', 'Victreebel'],
    ['Tentacool', 'Tentacruel'], ['Geodude', 'Graveler'], ['Graveler', 'Golem'], ['Ponyta', 'Rapidash'],
    ['Slowpoke', 'Slowbro'], ['Slowpoke', 'Slowking'], ['Magnemite', 'Magneton'], ['Magneton', 'Magnezone'],
    ['Doduo', 'Dodrio'], ['Seel', 'Dewgong'], ['Grimer', 'Muk'], ['Shellder', 'Cloyster'],
    ['Gastly', 'Haunter'], ['Haunter', 'Gengar'], ['Onix', 'Steelix'], ['Drowzee', 'Hypno'],
    ['Krabby', 'Kingler'], ['Voltorb', 'Electrode'], ['Exeggcute', 'Exeggutor'], ['Cubone', 'Marowak'],
    ['Lickitung', 'Lickilicky'], ['Koffing', 'Weezing'], ['Rhyhorn', 'Rhydon'], ['Rhydon', 'Rhyperior'],
    ['Chansey', 'Blissey'], ['Tangela', 'Tangrowth'], ['Horsea', 'Seadra'], ['Seadra', 'Kingdra'],
    ['Goldeen', 'Seaking'], ['Staryu', 'Starmie'], ['Scyther', 'Scizor'], ['Electabuzz', 'Electivire'],
    ['Magmar', 'Magmortar'], ['Eevee', 'Vaporeon'], ['Eevee', 'Jolteon'], ['Eevee', 'Flareon'],
    ['Eevee', 'Leafeon'], ['Eevee', 'Glaceon'], ['Eevee', 'Espeon'], ['Eevee', 'Umbreon'],
    ['Porygon', 'Porygon2'], ['Omanyte', 'Omastar'], ['Kabuto', 'Kabutops'], ['Dratini', 'Dragonair'],
    ['Dragonair', 'Dragonite'], ['Chikorita', 'Bayleef'], ['Bayleef', 'Meganium'], ['Cyndaquil', 'Quilava'],
    ['Quilava', 'Typhlosion'], ['Totodile', 'Croconaw'], ['Croconaw', 'Feraligatr'], ['Sentret', 'Furret'],
    ['Hoothoot', 'Noctowl'], ['Ledyba', 'Ledian'], ['Spinarak', 'Ariados'], ['Chinchou', 'Lanturn'],
    ['Togetic', 'Togekiss'], ['Natu', 'Xatu'], ['Mareep', 'Flaaffy'], ['Flaaffy', 'Ampharos'],
    ['Marill', 'Azumarill'], ['Hoppip', 'Skiploom'], ['Skiploom', 'Jumpluff'], ['Aipom', 'Ambipom'],
    ['Sunkern', 'Sunflora'], ['Yanma', 'Yanmega'], ['Wooper', 'Quagsire'], ['Murkrow', 'Honchkrow'],
    ['Misdreavus', 'Mismagius'], ['Pineco', 'Forretress'], ['Gligar', 'Gliscor'], ['Snubbull', 'Granbull'],
    ['Sneasel', 'Weavile'], ['Teddiursa', 'Ursaring'], ['Slugma', 'Magcargo'], ['Swinub', 'Piloswine'],
    ['Piloswine', 'Mamoswine'], ['Remoraid', 'Octillery'], ['Houndour', 'Houndoom'], ['Phanpy', 'Donphan'],
    ['Porygon2', 'Porygon-Z'], ['Larvitar', 'Pupitar'], ['Pupitar', 'Tyranitar'], ['Treecko', 'Grovyle'],
    ['Grovyle', 'Sceptile'], ['Torchic', 'Combusken'], ['Combusken', 'Blaziken'], ['Mudkip', 'Marshtomp'],
    ['Marshtomp', 'Swampert'], ['Poochyena', 'Mightyena'], ['Zigzagoon', 'Linoone'], ['Lotad', 'Lombre'],
    ['Lombre', 'Ludicolo'], ['Seedot', 'Nuzleaf'], ['Nuzleaf', 'Shiftry'], ['Taillow', 'Swellow'],
    ['Wingull', 'Pelipper'], ['Ralts', 'Kirlia'], ['Kirlia', 'Gardevoir'], ['Kirlia', 'Gallade'],
    ['Surskit', 'Masquerain'], ['Shroomish', 'Breloom'], ['Slakoth', 'Vigoroth'], ['Vigoroth', 'Slaking'],
    ['Nincada', 'Ninjask'], ['Whismur', 'Loudred'], ['Loudred', 'Exploud'], ['Makuhita', 'Hariyama'],
    ['Nosepass', 'Probopass'], ['Skitty', 'Delcatty'], ['Aron', 'Lairon'], ['Lairon', 'Aggron'],
    ['Meditite', 'Medicham'], ['Electrike', 'Manectric'], ['Roselia', 'Roserade'], ['Gulpin', 'Swalot'],
    ['Carvanha', 'Sharpedo'], ['Wailmer', 'Wailord'], ['Numel', 'Camerupt'], ['Spoink', 'Grumpig'],
    ['Trapinch', 'Vibrava'], ['Vibrava', 'Flygon'], ['Cacnea', 'Cacturne'], ['Swablu', 'Altaria'],
    ['Barboach', 'Whiscash'], ['Corphish', 'Crawdaunt'], ['Baltoy', 'Claydol'], ['Lileep', 'Cradily'],
    ['Anorith', 'Armaldo'], ['Shuppet', 'Banette'], ['Duskull', 'Dusclops'], ['Dusclops', 'Dusknoir'],
    ['Snorunt', 'Glalie'], ['Snorunt', 'Froslass'], ['Spheal', 'Sealeo'], ['Sealeo', 'Walrein'],
    ['Clamperl', 'Huntail'], ['Clamperl', 'Gorebyss'], ['Bagon', 'Shelgon'], ['Shelgon', 'Salamence'],
    ['Metang', 'Metagross'], ['Turtwig', 'Grotle'], ['Grotle', 'Torterra'], ['Chimchar', 'Monferno'],
    ['Monferno', 'Infernape'], ['Piplup', 'Prinplup'], ['Prinplup', 'Empoleon'], ['Starly', 'Staravia'],
    ['Staravia', 'Staraptor'], ['Bidoof', 'Bibarel'], ['Shinx', 'Luxio'], ['Luxio', 'Luxray'],
    ['Cranidos', 'Rampardos'], ['Shieldon', 'Bastiodon'], ['Buizel', 'Floatzel'], ['Cherubi', 'Cherrim'],
    ['Shellos', 'Gastrodon'], ['Drifloon', 'Drifblim'], ['Buneary', 'Lopunny'], ['Glameow', 'Purugly'],
    ['Stunky', 'Skuntank'], ['Bronzor', 'Bronzong'], ['Gible', 'Gabite'], ['Gabite', 'Garchomp'],
    ['Hippopotas', 'Hippowdon'], ['Skorupi', 'Drapion'], ['Croagunk', 'Toxicroak'], ['Finneon', 'Lumineon'],
    ['Snover', 'Abomasnow'],
];

/** Legends: one to three of them against a horde, and the Finale's leaders. */
export const COLOSSEUM_LEGENDS = [
    'Zapdos', 'Moltres', 'Articuno', 'Entei', 'Raikou', 'Suicune', 'Regirock', 'Registeel', 'Regice',
    'Latias', 'Latios', 'Heatran', 'Cresselia', 'Uxie', 'Mesprit', 'Azelf', 'Celebi', 'Jirachi', 'Mew',
    'Shaymin', 'Phione', 'Manaphy',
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
 * with a dead slot. Knock Off and Strength joined on 2026-12-25, when they
 * became the moves Explorers of Sky has: the pit has no floor for an item to
 * land on, and nowhere to throw a body.
 */
export const COLOSSEUM_IDLE_MOVES: ReadonlySet<string> = new Set(['Foresight', 'Odor Sleuth', 'Miracle Eye', 'Knock Off', 'Strength']);

/**
 * Type clash (doc 64 §2.1): the side with the type ADVANTAGE is the horde,
 * so levels and counts fight types. `[elite type, horde type]` per clash;
 * the generator draws the elite from the mid and giant pools of that type
 * and the horde from the small and mid pools of the other.
 */
export const COLOSSEUM_TYPE_CLASHES: readonly (readonly [elite: string, horde: string])[] = [
    ['Fire', 'Water'], ['Grass', 'Fire'], ['Water', 'Grass'], ['Water', 'Electric'], ['Electric', 'Ground'],
    ['Normal', 'Fighting'], ['Fighting', 'Psychic'], ['Flying', 'Rock'], ['Ice', 'Fire'], ['Ground', 'Water'],
    ['Rock', 'Water'], ['Psychic', 'Dark'], ['Psychic', 'Bug'], ['Dragon', 'Ice'], ['Ghost', 'Dark'],
    ['Poison', 'Ground'], ['Bug', 'Fire'], ['Steel', 'Fire'], ['Ice', 'Fighting'], ['Grass', 'Flying'],
];

// ─── v2: the army's pools (doc 64 v2 §1.2, §1.3) ───────────────────────────

/**
 * The draft pool: the small bodies plus the base stage of every line pair
 * (so a few mid stages, Ivysaur and the like, can open a run). Legends and
 * megas are never drafted. The run core narrows it further to species the
 * bank holds a moveset for and leaves out the run's opponents (§7 V2).
 */
export const COLOSSEUM_DRAFT_POOL: readonly string[] = [...new Set<string>([...COLOSSEUM_SMALL, ...COLOSSEUM_LINES.map(([base]) => base)])];

/** The recruit tiers, smallest first: which pool a recruit offer draws from (`BALANCE.colosseum.recruitTierFrom`). */
export type ColosseumRecruitTier = 'small' | 'mid' | 'giants';

export const COLOSSEUM_RECRUIT_POOLS: Readonly<Record<ColosseumRecruitTier, readonly string[]>> = {
    small: COLOSSEUM_SMALL,
    mid: COLOSSEUM_MID,
    giants: COLOSSEUM_GIANTS,
};
