/**
 * PMD terrain traversal rules (pure, unit-testable):
 * - Water tiles: Water types, airborne (Flying type / Levitate), Ghost types
 * - Lava tiles: Fire types, airborne, Ghost types — but crossing lava
 *   without being Fire-type burns
 * - …and landing on water cures a burn, whoever lands there
 * - Chasm tiles: airborne and Ghost types (owner 2026-12-20, #7048 (c)).
 *   A chasm is a hole, not a liquid, so swimming and fire-walking do not
 *   help; flying over it does, and so does being intangible. That is
 *   Explorers of Sky's rule: a Ghost's species mobility is
 *   `MOBILITY_INTANGIBLE` (pmdsky-debug `enum mobility_type`;
 *   `CanMoveThroughWalls` is "the innate ability of Ghost types"), and
 *   overlay 29's secondary-terrain check, `CannotStandOnTileNoMonsterCheck`
 *   (pret/pmd-sky `asm/overlay_29_022FF958.s`, its jump table on the
 *   mobility), lets `MOBILITY_HOVERING` stand on any tile but a wall and
 *   `MOBILITY_INTANGIBLE` on any tile at all, `TERRAIN_CHASM` included.
 *   (Falling in is deliberately out of scope; a chasm is simply impassable
 *   to the rest.) Exposed (`statusTraversal`) takes away a Ghost's walls
 *   only, so an exposed Ghost still crosses a chasm.
 * - Walls: Ghost types phase through, except a protected wall
 *   (`isImpassableWall`, `lib/wall-break`: `f_impassable_wall` or the map
 *   border), the same rock an Absolute Mover cannot break. An Absolute Mover
 *   (`breaksWalls`) breaks a BREAKABLE wall instead (`canBreakWall`): the
 *   leader's step onto one turns it into ground before the move resolves.
 *
 * Tile types here are DmaType (dungeon-data-manager): 0 wall,
 * 1 secondary (water, lava or chasm — which one is a per-dungeon property,
 * see secondary-terrain.config.ts), 2 floor.
 */

export type SecondaryTerrainKind = 'water' | 'lava' | 'chasm';

export interface TerrainTraversal {
    walls: boolean;
    /**
     * Absolute Mover: a step onto a breakable wall breaks it (the turn
     * engine's `onWallBroken`). Optional because `stats.traversal` is
     * memoized and outlives a floor (a resumed snapshot from before the field
     * has none), and because spec literals build traversals without it.
     * Only roster members carry IQ skills, so no enemy ever has it. Phasing
     * (`walls`) wins: a Ghost with the skill still walks through.
     */
    breaksWalls?: boolean;
    water: boolean;
    lava: boolean;
    /** Airborne or Ghost — see the chasm note above. */
    chasm: boolean;
    /** True when standing on lava should burn (non-Fire crossers). */
    burnsOnLava: boolean;
}

/**
 * A walker with no way across anything: no Water, Fire, Flying or Ghost
 * type, no Levitate, no Absolute Mover. What `traversalOf` gives a body with
 * no stats, and the walker the floor's stairs guarantee is made for
 * (`isGroundTile`, `features/dungeon/lib/dungeon-generator/floor-reachability.ts`).
 */
export const GROUNDED_TRAVERSAL: Readonly<TerrainTraversal> = {
    walls: false,
    water: false,
    lava: false,
    chasm: false,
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
        chasm: airborne || ghost,
        burnsOnLava: !fire,
    };
}

/** Derive (and memoize onto stats) traversal for an entity's live stats — resumed
 *  snapshots predating the field self-heal here. Stats-less probe objects
 *  (AI lookahead stubs) get the grounded default instead of crashing. */
export function traversalOf(stats?: {
    types?: readonly string[];
    ability?: string;
    secondAbility?: string;
    traversal?: TerrainTraversal;
}): TerrainTraversal {
    if (!stats || !Array.isArray(stats.types)) return GROUNDED_TRAVERSAL;
    if (!stats.traversal) {
        (stats as { traversal?: TerrainTraversal }).traversal = traversalFor(stats.types, [
            stats.ability,
            stats.secondAbility,
        ]);
    }
    return stats.traversal ?? GROUNDED_TRAVERSAL;
}

/**
 * Whether an entity with the given traversal may occupy a tile of this
 * DmaType. `breakable` is the tile's own flag (`DungeonTileData.breakable`):
 * a wall breaker may enter a wall only when it is true. A caller that leaves
 * it out (the engine's planning, the AI, attack reach) treats every wall as
 * solid for a breaker, which is what makes it follow on foot. `impassable`
 * is the tile's `DungeonTileData.impassable`: a protected wall a phaser
 * does not enter either (a boss arena's ring, a secret room's shell).
 */
export function canEnterTile(
    tileType: number,
    traversal: TerrainTraversal,
    secondary: SecondaryTerrainKind,
    breakable = false,
    impassable = false,
): boolean {
    if (tileType === 0) {
        return (traversal.walls && !impassable) || (breakable && traversal.breaksWalls === true);
    }
    if (tileType === 1) return traversal[secondary];
    return true;
}

/**
 * Whether a step onto this tile breaks it: a breakable wall, under a breaker
 * that does not simply phase through it (a Ghost keeps phasing).
 */
export function breaksIntoTile(
    tileType: number,
    traversal: TerrainTraversal,
    breakable: boolean,
): boolean {
    return tileType === 0 && breakable && traversal.breaksWalls === true && !traversal.walls;
}

/** Whether this tile is lava (secondary terrain in a lava-themed dungeon). */
export function isLavaTile(tileType: number, secondary: SecondaryTerrainKind): boolean {
    return tileType === 1 && secondary === 'lava';
}

/** Whether this tile is water (secondary terrain in a dungeon whose tileset draws water). */
export function isWaterTile(tileType: number, secondary: SecondaryTerrainKind): boolean {
    return tileType === 1 && secondary === 'water';
}

/** True when landing on this tile should burn the entity (lava dungeons only). */
export function burnsOnTile(
    tileType: number,
    traversal: TerrainTraversal,
    secondary: SecondaryTerrainKind,
): boolean {
    return tileType === 1 && secondary === 'lava' && traversal.burnsOnLava;
}

/**
 * True when landing on this tile washes a burn off (owner 2026-12-20, #7048:
 * water cures a burn, as in Explorers of Sky). Every body is cured, airborne
 * or not, which is why it takes no traversal: EoS's `ActivateTerrainEffects`
 * (pret/pmd-sky `asm/overlay_29_022F9744.s` L527-L537, pmdsky-debug
 * `overlay29.yml` L3670 "healing a burn from water") reads the monster's
 * mobility only on its lava branch. Off lava, a secondary tile under a
 * burned monster (`statuses.burn`, monster offset 0xBF) ends the burn, with
 * no team or mobility check, so a floater over water is cured too.
 *
 * Water only, by the owner's call: the same EoS branch also covers a chasm
 * dungeon's secondary tiles, where only flyers stand, and that is left out.
 */
export function curesBurnOnTile(tileType: number, secondary: SecondaryTerrainKind): boolean {
    return isWaterTile(tileType, secondary);
}
