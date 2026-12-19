import type { DungeonEntity, TurnEngineContext } from './entity-types';

/**
 * Alluring Voice and Burning Jealousy (doc 83 §3.11, #7114): their status
 * lands only on a target whose stats rose this turn, so every writer that
 * RAISES a stage tells the turn engine here (`noteStatsRose`).
 *
 * `landed` is what actually moved, keyed by stage key (`speed` is a travel
 * level step), as the stage writers return it: a raise clamped at the top
 * moved nothing and is no raise, and a raise Contrary turned round is a
 * drop. One positive entry is enough. No draws.
 *
 * Called by `applyStageSteps` (moves, Defiant and its kin, Opportunist's
 * copy, abilities through `applyStatStages`), `applyStatStageDeltas` when it
 * has a context (a replicated hit, Retaliate, an enemy's replicated stages),
 * Anger Point, and the item and trap writers. Psych Up, the stage swaps,
 * Topsy-Turvy and Haze SET stages rather than raise them (Mist and Clear
 * Body have no say either), and are left out on purpose.
 */
export function noteStageRaises(
    context: TurnEngineContext | undefined,
    target: DungeonEntity,
    landed: Readonly<Record<string, number>>,
): void {
    if (!context?.noteStatsRose) return;
    if (Object.values(landed).some(delta => delta > 0)) context.noteStatsRose(target);
}
