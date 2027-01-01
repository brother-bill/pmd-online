/**
 * The moves that fail on their user before they aim. The resolver refuses the
 * use, and every AI asks the same question before it chooses the move, so
 * nobody spends a turn on one that would fail. No draws, nothing written.
 */
import { answersAsleep, getPMDMove, liftsTarget, needsOthersUsed, needsTerrain } from '../../../../shared/lib/pokemon-data';
import { abilitySmotheredType } from './ability-engine';
import type { DungeonEntity, TurnEngineContext } from './entity-types';
import { activeTerrain } from './floor-conditions';
import { lacksTypeCost } from './live-types';
import { isAsleep } from './status-engine';
import { strikeMoveType } from './strike-inputs';

/** A type a strong sky puts out, and the sky (the store's weather token). */
export type SmotheredMove = NonNullable<ReturnType<typeof abilitySmotheredType>>;

/**
 * Primordial Sea and Desolate Land (doc 109 §5): the sky that puts out this
 * use of `moveName`, or undefined. A damaging Fire-type move fails while it
 * rains with Primordial Sea on the floor, and a Water-type one in the sun with
 * Desolate Land there, on both sides alike. The type is the one this use
 * carries (`strikeMoveType`: Weather Ball in sun is Fire), and the regular
 * attack has none.
 */
export function smotheredBySky(
    user: DungeonEntity,
    moveName: string,
    context: TurnEngineContext | undefined,
): SmotheredMove | undefined {
    const weather = context?.getWeather?.();
    if (!context || !weather) return undefined;
    const smothered = abilitySmotheredType(context.getFloorBodies?.() ?? [user], weather);
    if (!smothered) return undefined;
    const move = getPMDMove(moveName);
    if (move.category === 'Status') return undefined;
    return strikeMoveType(user, move, context).effectType === smothered.type ? smothered : undefined;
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
 * Does the floor stop `moveName`: Steel Roller with no terrain on it, Sky Drop
 * under Gravity? Not for a fighter of an old Colosseum bout, whose move hits
 * for 1 there (`DungeonEntity.oldMoveTypes`).
 */
function floorStops(user: DungeonEntity, moveName: string, context: TurnEngineContext | undefined): boolean {
    if (!context || user.oldMoveTypes) return false;
    const conditions = context.getFloorConditions?.() ?? [];
    if (needsTerrain(moveName)) return activeTerrain(conditions) === null;
    return liftsTarget(moveName) && conditions.includes('gravity');
}

/**
 * Does `moveName` fail on its user before it aims, whoever stands in front?
 * Double Shock with no Electric type to spend, Last Resort before each of the
 * other moves has been used on this floor, and Snore on a user that is awake. Snore strikes
 * out of turn (`TurnEngine.answerTraps`), so where nothing can (a party
 * floor, the Colosseum: `trapsSpring`) it stays the plain strike on its own
 * turn, as Shell Trap does there (doc 83 §3.15). A damaging Fire or Water
 * move fails too in the sky Primordial Sea or Desolate Land holds against it
 * (`smotheredBySky`), and so does one the floor stops (`floorStops`: Steel
 * Roller, Sky Drop).
 */
export function castFails(user: DungeonEntity, moveName: string, context: TurnEngineContext | undefined): boolean {
    if (lacksTypeCost(user, moveName)) return true;
    if (smotheredBySky(user, moveName, context) || floorStops(user, moveName, context)) return true;
    if (needsOthersUsed(moveName)) return !othersUsed(user, moveName);
    return answersAsleep(moveName) && context?.trapsSpring?.() === true && !isAsleep(user);
}
