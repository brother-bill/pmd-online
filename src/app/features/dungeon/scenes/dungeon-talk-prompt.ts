import { BALANCE } from '../../../shared/config/balance.config';
import { tileToWorld, worldToTile } from '../../../shared/config/dungeon-grid/dungeon.config';
import { dirToDelta } from '../../../shared/lib/grid/grid-util';
import type { WalkUpReach, WalkUpSpot } from '../../../shared/lib/walk-up-prompt/walk-up-prompt';
import type { Direction8, GridPosition } from '../../../shared/types/grid';

/**
 * The dungeon's half of the walk-up prompt (owner 2026-12-02,
 * `shared/lib/walk-up-prompt`): who on a floor you can talk to, from how
 * far, and what Talk does there.
 *
 * Two kinds of somebody wait on a floor to be walked up to: a mission client
 * (rescue or deliver, doc 05) and a Secret Bazaar keeper (doc 30 §1.3.2).
 * Both are tile state, never entities, and both already speak when the
 * leader steps beside them. What a player could not tell was that: nothing
 * on screen said they were there to talk to. So each gets a `!` from
 * `BALANCE.dungeonTalkMarkerTiles` (once its tile has been seen, so a marker
 * never gives away an unexplored corner) and the prompt from
 * `BALANCE.dungeonTalkPromptTiles`, and Talk (E, a press on the prompt, or
 * Ⓐ facing them):
 * - from beside them asks again what the step up asked (`TurnEngine.talkTo`),
 *   so a "no" to Give is not final until the leader walks off;
 * - from farther walks the last step (`DungeonPointerWalk.walkBeside`), and
 *   the step up beside them starts the talk as it always has.
 *
 * Story actors on a floor (Darkrai, Chimecho, the bound mini-bosses) are not
 * here: their scenes start by themselves as the leader reaches their room
 * (`floor-encounter.ts`), and so do the tutorial's child, the bosses and the
 * story guests.
 */

/** Somebody on a floor who talks when walked up to. */
export interface DungeonTalkTarget {
    /** `client:<missionId>` or `bazaar:<kind>`. */
    readonly key: string;
    readonly at: GridPosition;
    /** Display species, for "Talk to …". */
    readonly species: string;
}

/** Chebyshev distance in tiles. */
function tiles(a: GridPosition, b: GridPosition): number {
    return Math.max(Math.abs(a.x - b.x), Math.abs(a.y - b.y));
}

/** A target as a walk-up spot (world px, the label already in words). */
export function talkSpot(target: DungeonTalkTarget, label: string): WalkUpSpot {
    return { key: target.key, x: tileToWorld(target.at.x), y: tileToWorld(target.at.y), label };
}

/** The dungeon's reach, in tiles: the prompt from two, the marker from seven once its tile is known. */
export function dungeonTalkReach(known: (at: GridPosition) => boolean): WalkUpReach {
    const asTile = (point: { x: number; y: number }): GridPosition => ({ x: worldToTile(point.x), y: worldToTile(point.y) });
    return {
        prompt: (spot, leader) => tiles(asTile(spot), asTile(leader)) <= BALANCE.dungeonTalkPromptTiles,
        marker: (spot, leader) => {
            const at = asTile(spot);
            return tiles(at, asTile(leader)) <= BALANCE.dungeonTalkMarkerTiles && known(at);
        },
    };
}

/** What Talk does with the leader on `leader` and the target on `at`. */
export type TalkMove = 'talk' | 'walk';

export function talkMove(leader: GridPosition, at: GridPosition): TalkMove {
    return tiles(leader, at) <= 1 ? 'talk' : 'walk';
}

/** The target on the tile the leader faces from `leader`, if any (Ⓐ facing them). */
export function facedTarget(
    leader: GridPosition,
    facing: Direction8,
    targets: readonly DungeonTalkTarget[],
): DungeonTalkTarget | null {
    const delta = dirToDelta(facing);
    const x = leader.x + delta.x;
    const y = leader.y + delta.y;
    return targets.find(target => target.at.x === x && target.at.y === y) ?? null;
}
