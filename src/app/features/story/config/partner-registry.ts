/**
 * Curated partner candidates (doc 13 §2 — the Partner is the story's
 * emotional center). Every playable starter/partner from the mystery
 * dungeon series entries: Rescue Team (RB/DX), Explorers (T/D/S), Gates
 * to Infinity, and Super Mystery Dungeon. The one-time post-quiz pick
 * offers this list minus the species the quiz already assigned.
 */
export const PARTNER_CANDIDATES: readonly string[] = [
    // Kanto
    'Bulbasaur',
    'Charmander',
    'Squirtle',
    'Pikachu',
    'Vulpix',
    'Meowth',
    'Psyduck',
    'Machop',
    'Cubone',
    'Eevee',
    // Johto
    'Chikorita',
    'Cyndaquil',
    'Totodile',
    // Hoenn
    'Treecko',
    'Torchic',
    'Mudkip',
    'Skitty',
    // Sinnoh
    'Turtwig',
    'Chimchar',
    'Piplup',
    'Munchlax',
    'Riolu',
    'Shinx',
    'Phanpy',
    // Unova (Gates to Infinity)
    'Snivy',
    'Tepig',
    'Oshawott',
    'Axew',
    // Kalos (Super Mystery Dungeon)
    'Chespin',
    'Fennekin',
    'Froakie',
] as const;
