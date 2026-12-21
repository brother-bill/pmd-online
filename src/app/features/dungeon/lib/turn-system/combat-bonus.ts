import type { EntityStats } from './entity-types';

/**
 * Track a flat combat-stat bonus so the damage calc can see it. A leaf of
 * its own (re-exported by `entity-stats-factory.ts`), so a module the turn
 * engine imports can use it without joining the engine's import cycle (the
 * bag hook's `exclusive-grant.ts`).
 */
export function addCombatBonus(
    stats: EntityStats,
    key: 'atk' | 'def' | 'spAtk' | 'spDef',
    amount: number,
): void {
    if (!amount) return;
    stats.combatBonuses = {
        ...stats.combatBonuses,
        [key]: (stats.combatBonuses?.[key] ?? 0) + amount,
    };
}
