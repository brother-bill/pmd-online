import { exclusiveBlocksSeal } from '../exclusive/exclusive-mechanics';
import { pick } from '../../../../shared/lib/util/rng';
import type { AddMessage } from '../../../../shared/lib/log-line/log-line';
import type { DungeonEntity } from './entity-types';
import { who } from './log-ref';
import { statusUnaffectedMessage } from './status-engine';

/**
 * Seal one of `body`'s moves for the rest of the floor: Explorers of Sky's
 * `TrySealMove` (pret/pmd-sky, `src/move_orb_effects.c`), which its Seal Trap
 * and the exclusive items that seal an attacker's move both call. So Seal is
 * one thing here too: `EntityStats.sealedMoves`, which `canEntityUseMove`
 * refuses, and not a `StatusType`. Two callers: `TrapEffectHandler.seal` and
 * the bag's `counterStatus` (`exclusive-counter-status.ts`).
 *
 * A bag item that stops a seal (`exclusiveBlocksSeal`: Shadow Veil and its
 * kin) refuses it before the draw. Otherwise one draw picks among the moves
 * still open, and a body with none left draws nothing. Returns the move it
 * sealed, or null. The line is printed either way.
 */
export function sealOneMove(
    body: DungeonEntity,
    weather: string | null | undefined,
    addMessage: AddMessage,
): string | null {
    if (exclusiveBlocksSeal(body.stats, weather)) {
        addMessage(statusUnaffectedMessage(body));
        return null;
    }
    const sealed = body.stats.sealedMoves ?? [];
    const candidates = body.moves.filter(move => !sealed.includes(move));
    if (candidates.length === 0) {
        addMessage('dungeon.log.trap.nothing-to-seal', { name: who(body) });
        return null;
    }
    const move = pick(candidates);
    body.stats.sealedMoves = [...sealed, move];
    addMessage('dungeon.log.trap.sealed', { name: who(body), move });
    return move;
}
