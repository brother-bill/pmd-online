import type { Direction8 } from '../../../../shared/types/grid';
import { DIRECTION_OFFSETS } from '../../../../shared/lib/grid/grid-util';
import { pick } from '../../../../shared/lib/util/rng';
import type { DungeonEntity } from './entity-types';
import type { GridPosition } from '../../../../shared/types/grid';
import { iqNontraitor } from './iq-skills';
import type { AddMessage } from '../../../../shared/lib/log-line/log-line';
import { who } from './log-ref';

/** What a confusion roll needs from whoever is asking. */
export interface ConfusionRollDeps {
    /** The status engine's redirect roll (`StatusEngine.confusionRoll`). */
    confusionRoll(entity: DungeonEntity): boolean;
    getEntityAt(pos: GridPosition): DungeonEntity | undefined;
    addMessage: AddMessage;
}

/**
 * Confusion roll (doc 07 §1): the committed action may flail in a random
 * direction. `null` = act as intended, a direction = flail that way, `'hold'`
 * = Nontraitor IQ boxed in by teammates, so the turn goes nowhere.
 *
 * The one implementation: the turn engine's leader and AI paths, and the
 * floor host resolving a teammate's strike on its own sub-stream (doc 55
 * §4.3). Draw order is part of the contract (the redirect roll, then at most
 * one `pick`), since the seeded stream must not fork between them.
 */
export function rollConfusedDirection(
    entity: DungeonEntity,
    kind: 'move' | 'attack',
    deps: ConfusionRollDeps,
): Direction8 | 'hold' | null {
    if (!deps.confusionRoll(entity)) return null;
    deps.addMessage('dungeon.log.status.confusion.flailed', { name: who(entity) });

    const dirs = Object.keys(DIRECTION_OFFSETS) as Direction8[];

    // Nontraitor IQ: a confused holder won't swing at its own side. Pick
    // only from directions with no living ally; if fully boxed in by
    // allies, hold rather than commit friendly fire.
    if (kind === 'attack' && iqNontraitor(entity)) {
        const entityIsTeam = entity.isPlayer || entity.isAlly;
        const safeDirs = dirs.filter(d => {
            const off = DIRECTION_OFFSETS[d];
            const occ = deps.getEntityAt({
                x: entity.position.x + off.x,
                y: entity.position.y + off.y,
            });
            return !occ || occ.stats.hp <= 0 || (occ.isPlayer || occ.isAlly) !== entityIsTeam;
        });
        if (safeDirs.length === 0) return 'hold';
        return pick(safeDirs);
    }

    return pick(dirs);
}
