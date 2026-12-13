/**
 * Move ranks on a body (doc 87 §3, §4): which rank a body fights a move
 * at, and what that adds to the move's max PP. The rules themselves (what a
 * rank adds, which moves rank) are `shared/lib/pokemon-data/move-ranks.ts`;
 * this file only answers "at which rank".
 *
 * Read by the strike (`strikeMoveAccuracy`, `strikeDamageContext`) and by
 * whoever sets up a body's PP (`PPTracker.initEntity`). Nothing here draws
 * from the gameplay RNG: a rank changes the numbers a strike reads, never
 * when or how many draws it makes.
 */
import { clampMoveRank, moveRankKey, moveRankStep } from '../../../../shared/lib/pokemon-data';
import type { MoveRank } from '../../../../shared/lib/pokemon-data';
import type { DungeonEntity } from './entity-types';

/** What `bodyMoveRank` reads off a body. */
export type MoveRankBody = Pick<
    DungeonEntity,
    'moveRanks' | 'isPlayer' | 'isAlly' | 'isRemotePeer' | 'isBoss' | 'isRaidBoss' | 'isDecoy'
>;

/**
 * The rank `body` fights `moveIdOrName` at: its `moveRanks` entry, held to
 * 1..5, or 1 when it has none. A body off the player's team (a wild body,
 * a shopkeeper, a decoy) and a boss are always rank 1 (doc 87 §4), so a
 * record that reached one by mistake changes nothing.
 */
export function bodyMoveRank(body: MoveRankBody, moveIdOrName: string): MoveRank {
    const ranks = body.moveRanks;
    if (!ranks) return 1;
    if (!(body.isPlayer || body.isAlly || body.isRemotePeer)) return 1;
    if (body.isBoss || body.isRaidBoss || body.isDecoy) return 1;
    return clampMoveRank(ranks[moveRankKey(moveIdOrName)]);
}

/**
 * The rank a strike reads for `attacker`'s move: `bodyMoveRank`, except a
 * move another move called (Metronome, Assist, Copycat, Mimic, Me First),
 * which is rank 1 (doc 87 §4).
 */
export function strikeMoveRank(
    attacker: MoveRankBody,
    moveIdOrName: string,
    use?: { readonly calledMove?: boolean },
): MoveRank {
    return use?.calledMove ? 1 : bodyMoveRank(attacker, moveIdOrName);
}

/** The max PP `body`'s rank in `moveName` adds (doc 87 §3.3): 0 for rank 1 or a move that does not rank. */
export function moveRankPpBonus(body: MoveRankBody, moveName: string): number {
    const rank = bodyMoveRank(body, moveName);
    return rank === 1 ? 0 : moveRankStep(moveName, rank).ppBonus;
}

/** `moveRankPpBonus` for each of `moves` (the body's own, by default), in slot order: `PPTracker.initEntity`'s per-slot bonus. */
export function moveRankPpBonuses(body: MoveRankBody & Pick<DungeonEntity, 'moves'>, moves: readonly string[] = body.moves): number[] {
    return moves.map(name => moveRankPpBonus(body, name));
}
