/**
 * The boss arenas that hide their boss (doc 71 §15 item 7, A4-3a): on the
 * first visit's Keeper floor the arena builds with nobody on it, a mask
 * peeks out of a bush, and the team follows it across the floor three
 * times. On the third peek the boss jumps out there, and its Keeper scene's
 * intro begins. `hiding-floor.ts` reads these rows; one per arena that has
 * it, keyed by registry dungeon id. Every other arena puts its boss on the
 * board as it always has.
 *
 * The floor plays for the Keeper row's own beat only (`bossStoryBeatOf`,
 * the scene the first visit plays). A revisit, the wild pair and free play
 * keep the ordinary floor. Each peek's words are the Keeper scene's
 * (`KeeperSceneSpec.peeks`), one block a peek; the reach distance and the
 * bush's timings are `BALANCE.hidingFloor`.
 */

import type { GridPosition } from '../../../shared/types/grid';

export interface HidingFloorRow {
    /**
     * The peek tiles, in the order the team follows them, on
     * `buildBossArena`'s 21x17 grid (the room is columns 4 to 16, rows 3 to
     * 13; the party comes in at 10,12). The LAST is the boss's own tile
     * (`bossCutsceneTile`), so the boss jumps out where the last peek was
     * and the intro starts from the floor it always starts from.
     */
    peeks: readonly GridPosition[];
}

export const HIDING_FLOORS: Readonly<Record<string, HidingFloorRow>> = {
    // Ogerpon, Uproar Forest (A4-3a): west, then east, then the north edge.
    'uproar-forest': {
        peeks: [
            { x: 5, y: 9 },
            { x: 15, y: 6 },
            { x: 10, y: 4 },
        ],
    },
};

/** The arena's row, or null: this boss waits on the board. */
export function hidingFloorFor(dungeonId: string | null | undefined): HidingFloorRow | null {
    return dungeonId ? (HIDING_FLOORS[dungeonId] ?? null) : null;
}
