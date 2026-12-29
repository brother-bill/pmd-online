/**
 * What the Explorers of Sky moves with a condition ask of the two bodies
 * (doc 83 §3.18; which move asks what is `move-rules/conditional.ts`). The
 * resolver refuses a use with these, and the AIs ask the same questions
 * before they choose one, so nobody spends a turn on a move that would fail.
 * No draws; only `noteMoveUsed` writes.
 */
import {
    FACADE_STATUSES,
    answersAsleep,
    chargeDefenseSteps,
    leavesOneHp,
    needsOppositeGender,
    needsOthersUsed,
    needsSleepingTarget,
} from '../../../../shared/lib/pokemon-data';
import type { MoveDamageRule, PMDDamageContext, PMDStatStages } from '../../../../shared/lib/pokemon-data';
import { hasActiveAbility, withAbilitiesSuppressed } from './ability-engine';
import type { DungeonEntity, TurnEngineContext } from './entity-types';
import { isOppositeGender } from './gender';
import { lacksTypeCost } from './live-types';
import { countsAsAsleep, hasStatus, isAsleep } from './status-engine';

/**
 * Note that `body` cast `moveName` on this floor (`EntityStats.movesUsed`,
 * Last Resort's record). A cast counts whatever came of it: a miss, a
 * failure, a charge turn. The regular attack is not a move, and a move
 * another one called (Metronome, a Dancer's copy) is not a cast of its own.
 */
export function noteMoveUsed(body: DungeonEntity, moveName: string): void {
    const used = body.stats.movesUsed ?? [];
    if (!used.includes(moveName)) body.stats.movesUsed = [...used, moveName];
}

/**
 * Has `user` cast each of its other moves on this floor (the main series'
 * Last Resort)? It must know `moveName` and at least one other, so a called
 * Last Resort fails on a user without it.
 */
function othersUsed(user: DungeonEntity, moveName: string): boolean {
    const others = user.moves.filter(name => name !== moveName);
    if (others.length === 0 || others.length === user.moves.length) return false;
    return others.every(name => user.stats.movesUsed?.includes(name) === true);
}

/**
 * Does `moveName` fail on its user before it aims, whoever stands in front?
 * Double Shock with no Electric type to spend, Last Resort before each of the
 * other moves has been used on this floor, and Snore on a user that is awake. Snore strikes
 * out of turn (`TurnEngine.answerTraps`), so where nothing can (a party
 * floor, the Colosseum: `trapsSpring`) it stays the plain strike on its own
 * turn, as Shell Trap does there (doc 83 §3.15).
 */
export function castFails(user: DungeonEntity, moveName: string, context: TurnEngineContext | undefined): boolean {
    if (lacksTypeCost(user, moveName)) return true;
    if (needsOthersUsed(moveName)) return !othersUsed(user, moveName);
    return answersAsleep(moveName) && context?.trapsSpring?.() === true && !isAsleep(user);
}

/**
 * Does `user`'s `moveName` do nothing at all to `target`: Dream Eater on one
 * that is awake, Captivate on one that is not of the opposite gender or has
 * Oblivious (which a Mold Breaker's Captivate walks past)?
 */
export function targetSparedBy(moveName: string, user: DungeonEntity, target: DungeonEntity): boolean {
    if (needsSleepingTarget(moveName)) return !countsAsAsleep(target);
    if (!needsOppositeGender(moveName)) return false;
    return (
        !isOppositeGender(user, target) ||
        withAbilitiesSuppressed(user, target, () => hasActiveAbility(target, 'Oblivious'), moveName)
    );
}

/**
 * Is `moveName` a wasted turn for `user` against `target`, for an AI that is choosing?
 * What spares it outright, and a False Swipe on a body already at 1 HP.
 */
export function wastedOn(moveName: string, user: DungeonEntity, target: DungeonEntity): boolean {
    return targetSparedBy(moveName, user, target) || (leavesOneHp(moveName) && target.stats.hp <= 1);
}

type ConditionContext = Pick<
    PMDDamageContext,
    'attackerFacadeStatus' | 'defenderAsleep' | 'defenderParalyzed'
>;

/**
 * The damage context of a rule that reads a condition. Empty for every other
 * rule, so every other strike's context is what it always was.
 */
export function conditionContext(
    rule: MoveDamageRule | undefined,
    attacker: DungeonEntity,
    target: DungeonEntity,
): Partial<ConditionContext> {
    switch (rule) {
        case 'statused-user':
            return { attackerFacadeStatus: FACADE_STATUSES.some(status => hasStatus(attacker, status)) };
        case 'sleeping-target':
            return { defenderAsleep: countsAsAsleep(target) };
        case 'paralyzed-target':
            return { defenderParalyzed: hasStatus(target, 'paralysis') };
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
