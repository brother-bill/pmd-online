/**
 * What the Explorers of Sky moves with a condition ask of the two bodies
 * (doc 83 §3.18; which move asks what is `move-rules/conditional.ts`; what
 * fails before it aims is `cast-fails.ts`). The
 * resolver refuses a use with these, and the AIs ask the same questions
 * before they choose one, so nobody spends a turn on a move that would fail.
 * No draws; only `noteMoveUsed` writes.
 */
import {
    FACADE_STATUSES,
    chargeDefenseSteps,
    failsOnTarget,
    leavesOneHp,
    needsOppositeGender,
    needsSleepingTarget,
} from '../../../../shared/lib/pokemon-data';
import type { MoveDamageRule, PMDDamageContext, PMDStatStages } from '../../../../shared/lib/pokemon-data';
import { hasActiveAbility, withAbilitiesSuppressed } from './ability-engine';
import type { DungeonEntity } from './entity-types';
import { isOppositeGender } from './gender';
import { liveTypes } from './live-types';
import { countsAsAsleep, hasStatus } from './status-engine';
import { weightOf } from './strike-species';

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
 * Does `user`'s `moveName` fail on `target` (`failsOnTarget`: Poltergeist,
 * Synchronoise, Sky Drop)? The log says it failed, where a target
 * `targetSparedBy` names for another reason "is not affected". A Mold
 * Breaker's Sky Drop weighs a body without its Heavy Metal. A fighter of an
 * old Colosseum bout (`oldMoveTypes`) fails nothing: it hits for 1.
 */
export function moveFailsOn(moveName: string, user: DungeonEntity, target: DungeonEntity): boolean {
    if (user.oldMoveTypes) return false;
    return failsOnTarget(moveName, {
        userTypes: liveTypes(user),
        targetTypes: liveTypes(target),
        targetHoldsItem: !!target.heldItem,
        targetWeightKg: () => withAbilitiesSuppressed(user, target, () => weightOf(target), moveName),
    });
}

/**
 * Does `user`'s `moveName` do nothing at all to `target`: one it fails on
 * (`moveFailsOn`), Dream Eater on one
 * that is awake, Captivate on one that is not of the opposite gender or has
 * Oblivious (which a Mold Breaker's Captivate walks past)?
 */
export function targetSparedBy(moveName: string, user: DungeonEntity, target: DungeonEntity): boolean {
    if (moveFailsOn(moveName, user, target)) return true;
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
