import type { Direction8 } from '../../../../shared/types/grid';
import { getPMDMove } from '../../../../shared/lib/pokemon-data';
import type { DungeonEntity, TurnEngineContext } from './entity-types';
import { isWalkingPartyAlly } from './entity-queries';
import { RangeResolver } from './range-resolver';

/**
 * Would `attacker` using `moveName` toward `direction` reach a shopkeeper
 * still minding his counter, and nobody else? Nothing can hit him (owner
 * 2026-12-29), so such an attack is wasted. An area move that catches a foe
 * as well goes ahead and passes him by.
 *
 * Asked only of a move aimed at `enemy` or `all`. It reads what the strike
 * would reach (not the AI's narrower aim), puts the facing back, draws no
 * RNG and writes nothing.
 */
export function aimedOnlyAtCalmShopkeeper(
    attacker: DungeonEntity,
    moveName: string,
    direction: Direction8,
    context: TurnEngineContext,
): boolean {
    let target;
    try {
        target = getPMDMove(moveName).target;
    } catch {
        return false;
    }
    if (target !== 'enemy' && target !== 'all') return false;

    const facing = attacker.direction;
    attacker.direction = direction;
    try {
        return RangeResolver.reachesOnlyCalmShopkeeper(attacker, moveName, context);
    } finally {
        attacker.direction = facing;
    }
}

/**
 * The same question for an ally this client walks (a recruit or a mission
 * escort): it holds the attack back. `EnemyAI` never aims one at him, so
 * this is for the casts that come after its choice: a later link of a chain,
 * an Encore, a two-turn release, a swing he walked into, a Dancer's copy, a
 * sprung Shell Trap and a called move.
 */
export function allyHoldsForShopkeeper(
    ally: DungeonEntity,
    moveName: string,
    direction: Direction8,
    context: TurnEngineContext,
): boolean {
    return isWalkingPartyAlly(ally) && aimedOnlyAtCalmShopkeeper(ally, moveName, direction, context);
}
