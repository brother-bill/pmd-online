import type { Tile } from '../../../../shared/lib/floor-generator';
import { manhattan } from '../../../../shared/lib/grid/grid-util';
import { randInt } from '../../../../shared/lib/util/rng';
import {
    isGroundTile,
    stairsGroundRegion,
    type GridPoint,
    type StairStart,
} from '../dungeon-generator/floor-reachability';

/** How many seeded draws a placement gets before it gives up. */
const MISSION_TILE_ATTEMPTS = 200;

/** Closer to the leader's spawn than this (Manhattan) is no place to stage a job. */
const MIN_SPAWN_DISTANCE = 8;

/** What already stands on a tile, as `DungeonStateManager.getTileStateAt` reads it. */
export interface MissionTileState {
    hasStairs?: unknown;
    hasItem?: unknown;
    hasTrap?: unknown;
    hasMissionClient?: unknown;
}

export interface MissionTileFloor {
    /** The generated floor, x-major (`dungeon_data.list_tiles`). */
    tiles: Tile[][];
    /** The leader's spawn (or the party's shared one): staging keeps its distance. */
    anchor: GridPoint;
    /** The floor's staircases, the flood's starts (`getStairLocations`). */
    stairs: readonly StairStart[];
    tileState: (x: number, y: number) => MissionTileState | undefined;
    /** Tiles already promised this pass (`x,y`), as the escorts pass them. */
    reserved?: ReadonlySet<string>;
}

/**
 * A tile to stage a floor's job on (doc 05 §1): a rescue's fallen Pokémon
 * (a board rescue or an SOS), an outlaw, a mission item, an escort or a
 * Kecleon of the posse. Random plain ground on the seeded gameplay stream,
 * away from the spawn and off every stair, item, trap and client.
 *
 * And only ground a walker can reach the stairs from (`stairsGroundRegion`;
 * Discord #chat 2026-12-05: a fallen Pokémon lay across a chasm that
 * nobody but a Ghost could cross). The generator guarantees the spawn
 * reaches the stairs, so that is ground the team can walk to, whatever
 * the leader can swim or fly over. A floor with no stairs keeps the old
 * rule: any plain ground.
 *
 * Every attempt spends two draws, picked or not, so every peer staging the
 * same floor spends the stream alike and lands on the same tile.
 */
export function pickMissionTile(floor: MissionTileFloor): GridPoint | null {
    const { tiles, anchor, reserved } = floor;
    if (tiles.length === 0) return null;
    const reachable = stairsGroundRegion(
        tiles.length,
        (x, y) => isGroundTile(tiles, x, y),
        floor.stairs,
    );
    for (let attempt = 0; attempt < MISSION_TILE_ATTEMPTS; attempt++) {
        const x = randInt(tiles.length);
        const y = randInt(tiles[0].length);
        if (!isGroundTile(tiles, x, y)) continue;
        if (reachable && !reachable.has(x, y)) continue;
        if (manhattan({ x, y }, anchor) < MIN_SPAWN_DISTANCE) continue;
        if (reserved?.has(`${x},${y}`)) continue;
        const state = floor.tileState(x, y);
        if (state?.hasStairs || state?.hasItem || state?.hasTrap || state?.hasMissionClient) continue;
        return { x, y };
    }
    return null;
}
