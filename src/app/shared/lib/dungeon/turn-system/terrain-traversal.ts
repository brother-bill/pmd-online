/**
 * PMD terrain traversal rules (pure, unit-testable):
 * - Water tiles: Water types, airborne (Flying type / Levitate), Ghost types
 * - Lava tiles: Fire types, airborne, Ghost types — but crossing lava
 *   without being Fire-type burns
 * - Walls: Ghost types phase through
 *
 * Tile types here are DmaType (dungeon-data-manager): 0 wall,
 * 1 secondary (water or lava — which one is a per-dungeon property),
 * 2 floor.
 */

export type SecondaryTerrainKind = 'water' | 'lava';

export interface TerrainTraversal {
    walls: boolean;
    water: boolean;
    lava: boolean;
    /** True when standing on lava should burn (non-Fire crossers). */
    burnsOnLava: boolean;
}

const GROUNDED: TerrainTraversal = {
    walls: false,
    water: false,
    lava: false,
    burnsOnLava: true,
};

/**
 * Off the ground — Flying type or Levitate. Water/lava crossing reads it, and
 * so do ground traps: a floater's foot never presses the plate (doc 30 §1.2).
 */
export function isAirborne(
    types: readonly string[] = [],
    abilities: readonly (string | undefined)[] = [],
): boolean {
    return types.includes('Flying') || abilities.includes('Levitate');
}

export function traversalFor(
    types: readonly string[],
    abilities: readonly (string | undefined)[] = [],
): TerrainTraversal {
    const airborne = isAirborne(types, abilities);
    const ghost = types.includes('Ghost');
    const fire = types.includes('Fire');
    return {
        walls: ghost,
        water: types.includes('Water') || airborne || ghost,
        lava: fire || airborne || ghost,
        burnsOnLava: !fire,
    };
}

/** Derive (and memoize onto stats) traversal for an entity's live stats — resumed
 *  snapshots predating the field self-heal here. Stats-less probe objects
 *  (AI lookahead stubs) get the grounded default instead of crashing. */
export function traversalOf(stats?: {
    types?: readonly string[];
    ability?: string;
    traversal?: TerrainTraversal;
}): TerrainTraversal {
    if (!stats || !Array.isArray(stats.types)) return GROUNDED;
    if (!stats.traversal) {
        (stats as { traversal?: TerrainTraversal }).traversal = traversalFor(stats.types, [
            stats.ability,
        ]);
    }
    return stats.traversal ?? GROUNDED;
}

/** Whether an entity with the given traversal may occupy a tile of this DmaType. */
export function canEnterTile(
    tileType: number,
    traversal: TerrainTraversal,
    secondary: SecondaryTerrainKind,
): boolean {
    if (tileType === 0) return traversal.walls;
    if (tileType === 1) return secondary === 'water' ? traversal.water : traversal.lava;
    return true;
}

/** Whether this tile is lava (secondary terrain in a lava-themed dungeon). */
export function isLavaTile(tileType: number, secondary: SecondaryTerrainKind): boolean {
    return tileType === 1 && secondary === 'lava';
}

/** True when landing on this tile should burn the entity (lava dungeons only). */
export function burnsOnTile(
    tileType: number,
    traversal: TerrainTraversal,
    secondary: SecondaryTerrainKind,
): boolean {
    return tileType === 1 && secondary === 'lava' && traversal.burnsOnLava;
}
