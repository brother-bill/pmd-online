import type { Direction8 } from '../../../../shared/types/grid';
import { getPMDMove } from '../../../../shared/lib/pokemon-data';
import type { DungeonEntity, TurnEngineContext } from './entity-types';
import { isCalmShopkeeper, isWalkingPartyAlly } from './entity-queries';
import { RangeResolver } from './range-resolver';

/**
 * Would `ally` using `moveName` toward `direction` catch a shopkeeper still
 * minding his counter? One hit on him turns the whole shop hostile, so an
 * ally holds the move back, while the leader's own moves still can hit him
 * (owner 2026-12-21).
 *
 * `EnemyAI.wouldHitOwnSide` already keeps such a move out of the AI's
 * choice. This is the same question for the casts that come after it: a
 * later link of a chain, an Encore, a two-turn release, a swing the keeper
 * walked into, a Dancer's copy, a sprung Shell Trap and a called move.
 *
 * Asked only of an ally this client walks (a recruit or a mission escort),
 * and only of a move aimed at `enemy` or `all`, the set the AI refuses. It
 * reads what the strike would hit (not the AI's narrower aim), puts the
 * ally's facing back, draws no RNG and writes nothing.
 */
export function wouldHitCalmShopkeeper(
    ally: DungeonEntity,
    moveName: string,
    direction: Direction8,
    context: TurnEngineContext,
): boolean {
    if (!isWalkingPartyAlly(ally)) return false;
    let target;
    try {
        target = getPMDMove(moveName).target;
    } catch {
        return false;
    }
    if (target !== 'enemy' && target !== 'all') return false;

    const facing = ally.direction;
    ally.direction = direction;
    try {
        return RangeResolver.findTargetsInRange(ally, moveName, context).some(
            body => body.stats.hp > 0 && isCalmShopkeeper(body),
        );
    } finally {
        ally.direction = facing;
    }
}
