import { BALANCE } from '../../../config/balance.config';

/**
 * Faction predicates — the one place "which side is this entity on" is
 * spelled out. Six call sites used to re-derive `!isPlayer && !isAlly`.
 */

/** Faction and passive state used by shared AI targeting. */
export interface FactionFlags {
    isPlayer?: boolean;
    isAlly?: boolean;
    isPassive?: boolean;
}

/** Wild/boss mon: not the player, not on the player's team. */
export function isEnemy(e: FactionFlags): boolean {
    return !e.isPlayer && !e.isAlly;
}

/** Calm shopkeepers stay damageable, but are not combatants for AI decisions. */
export function isNeutralToAi(e: FactionFlags): boolean {
    return BALANCE.kecleonAggro.ignorePassiveTargets && e.isPassive === true;
}

/** Opposing sides: enemies target the player's team; allies target enemies. */
export function areHostile(a: FactionFlags, b: FactionFlags): boolean {
    return !isNeutralToAi(a) && !isNeutralToAi(b) && isEnemy(a) !== isEnemy(b);
}
