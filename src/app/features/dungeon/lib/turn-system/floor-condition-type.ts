/**
 * The floor conditions (dungeon moves 2/2): what `FLOOR_CONDITION_MOVES` in
 * move-support.ts lays and `floor-conditions.ts` reads, and the tables only
 * those rules read. Its own file, with no imports, so the entity types, the
 * store and the rules can name them without a cycle through the move
 * tables (move-support.ts re-exports them).
 */
export type FloorConditionType =
    | 'mudSport'
    | 'waterSport'
    | 'gravity'
    | 'magicRoom'
    | 'wonderRoom'
    | 'electricTerrain'
    | 'grassyTerrain'
    | 'mistyTerrain'
    | 'psychicTerrain'
    | 'ionDeluge';

/** The terrains, which replace one another (Super Mystery Dungeon). */
export const TERRAINS: ReadonlySet<FloorConditionType> = new Set<FloorConditionType>([
    'electricTerrain',
    'grassyTerrain',
    'mistyTerrain',
    'psychicTerrain',
]);

/** The move type each terrain powers up. */
export const TERRAIN_TYPES: Readonly<Partial<Record<FloorConditionType, string>>> = {
    electricTerrain: 'Electric',
    grassyTerrain: 'Grass',
    psychicTerrain: 'Psychic',
};

/**
 * Terrain Pulse's type on each terrain (main series; no Mystery Dungeon
 * game has the move). Misty Terrain powers up no type, but it still turns
 * Terrain Pulse Fairy.
 */
export const TERRAIN_PULSE_TYPES: Readonly<Partial<Record<FloorConditionType, string>>> = {
    electricTerrain: 'Electric',
    grassyTerrain: 'Grass',
    mistyTerrain: 'Fairy',
    psychicTerrain: 'Psychic',
};

/** The moves the terrain changes by name (`floor-conditions.ts`), and the ones that end it. */
export const TERRAIN_PULSE_MOVE = 'Terrain Pulse';
export const EXPANDING_FORCE_MOVE = 'Expanding Force';
export const GRASSY_GLIDE_MOVE = 'Grassy Glide';
export const TERRAIN_ENDING_MOVES: ReadonlySet<string> = new Set(['Ice Spinner', 'Steel Roller']);

/** Grassy Terrain's halved quakes (Super Mystery Dungeon). */
export const GRASSY_HALVED_MOVES: ReadonlySet<string> = new Set(['Earthquake', 'Bulldoze', 'Magnitude']);
