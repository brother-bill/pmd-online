/**
 * What the Explorers of Sky moves with a condition ask of the two bodies
 * (doc 83 §3.18; which move asks what is `move-rules/conditional.ts`). The
 * resolver refuses a use with these, and the AIs ask the same questions
 * before they choose one, so nobody spends a turn on a move that would fail.
 * Pure reads: no draw, nothing written.
 */
import {
    FACADE_STATUSES,
    answersAsleep,
    chargeDefenseSteps,
    leavesOneHp,
    moveDamageRule,
    needsSleepingTarget,
} from '../../../../shared/lib/pokemon-data';
import type { MoveDamageRule, PMDDamageContext, PMDStatStages } from '../../../../shared/lib/pokemon-data';
import type { DungeonEntity, TurnEngineContext } from './entity-types';
import { lacksTypeCost } from './live-types';
import { countsAsAsleep, hasStatus, isAsleep } from './status-engine';

/** `@pkmn/data`'s id rule: the damage rules are keyed by dex id. */
function toMoveId(moveName: string): string {
    return moveName.toLowerCase().replace(/[^a-z0-9]/g, '');
}

/**
 * How many of `user`'s moves other than `moveName` have no PP left (Last
 * Resort, EoS's `CountMovesOutOfPp` less the move itself). A teammate's
 * mirror answers with the PP its strike's sheet carried. A slot whose PP
 * nobody knows is not counted.
 */
export function emptyOtherMoves(user: DungeonEntity, moveName: string, context: TurnEngineContext): number {
    return user.moves.filter(name => name !== moveName && context.movePpFraction?.(user, name) === 0).length;
}

/**
 * Does `moveName` fail on its user before it aims, whoever stands in front?
 * Double Shock with no Electric type to spend, Last Resort with none of the
 * other moves out of PP, and Snore on a user that is awake. Snore strikes
 * out of turn (`TurnEngine.answerTraps`), so where nothing can (a party
 * floor, the Colosseum: `trapsSpring`) it stays the plain strike on its own
 * turn, as Shell Trap does there (doc 83 §3.15).
 */
export function castFails(user: DungeonEntity, moveName: string, context: TurnEngineContext | undefined): boolean {
    if (lacksTypeCost(user, moveName)) return true;
    if (!context) return false;
    if (moveDamageRule(toMoveId(moveName)) === 'empty-moves') return emptyOtherMoves(user, moveName, context) === 0;
    return answersAsleep(moveName) && context.trapsSpring?.() === true && !isAsleep(user);
}

/** Does `moveName` do nothing at all to `target`: Dream Eater on one that is awake? */
export function targetSparedBy(moveName: string, target: DungeonEntity): boolean {
    return needsSleepingTarget(moveName) && !countsAsAsleep(target);
}

/**
 * Is `moveName` a wasted turn against `target`, for an AI that is choosing?
 * What spares it outright, and a False Swipe on a body already at 1 HP.
 */
export function wastedOn(moveName: string, target: DungeonEntity): boolean {
    return targetSparedBy(moveName, target) || (leavesOneHp(moveName) && target.stats.hp <= 1);
}

type ConditionContext = Pick<
    PMDDamageContext,
    'attackerFacadeStatus' | 'defenderAsleep' | 'defenderParalyzed' | 'attackerEmptyMoves'
>;

/**
 * The damage context of a rule that reads a condition. Empty for every other
 * rule, so every other strike's context is what it always was.
 */
export function conditionContext(
    rule: MoveDamageRule | undefined,
    attacker: DungeonEntity,
    target: DungeonEntity,
    moveName: string,
    context: TurnEngineContext,
): Partial<ConditionContext> {
    switch (rule) {
        case 'statused-user':
            return { attackerFacadeStatus: FACADE_STATUSES.some(status => hasStatus(attacker, status)) };
        case 'sleeping-target':
            return { defenderAsleep: countsAsAsleep(target) };
        case 'paralyzed-target':
            return { defenderParalyzed: hasStatus(target, 'paralysis') };
        case 'empty-moves':
            return { attackerEmptyMoves: emptyOtherMoves(attacker, moveName, context) };
        default:
            return {};
    }
}

/**
 * `target`'s stages as a hit reads them: one more step of Defense while it
 * lowers its head for a Skull Bash (EoS), its own for any other body. Read
 * off the charge itself, which the combat sheet carries, so it needs no
 * state of its own and ends with the charge.
 */
export function chargingStages(target: DungeonEntity): PMDStatStages {
    const stages = target.stats.statStages;
    const steps = chargeDefenseSteps(target.stats.charging?.moveName);
    return steps === 0 ? stages : { ...stages, def: Math.min(20, stages.def + steps) };
}
