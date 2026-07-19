/**
 * Faction predicates — the one place "which side is this entity on" is
 * spelled out. Six call sites used to re-derive `!isPlayer && !isAlly`.
 */

/** The two flags that define an entity's side (snapshots carry them too). */
export interface FactionFlags {
    isPlayer?: boolean;
    isAlly?: boolean;
}

/** Wild/boss mon: not the player, not on the player's team. */
export function isEnemy(e: FactionFlags): boolean {
    return !e.isPlayer && !e.isAlly;
}

/** Opposing sides: enemies target the player's team; allies target enemies. */
export function areHostile(a: FactionFlags, b: FactionFlags): boolean {
    return isEnemy(a) !== isEnemy(b);
}
