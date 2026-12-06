/**
 * Whether a use of a move FAILED: what Stomping Tantrum reads (Rescue Team
 * DX, Bulbapedia: "Its damage is increased if the move the user last used
 * was unsuccessful"). `CombatResolver.strikes` records it on the user's
 * `EntityStats.lastMoveFailed` when the use is over.
 *
 * A use failed when none of its results did anything:
 *  - every result is `hit: false`: a miss on every target, nothing in range,
 *    a Protect or a Soundproof in the way, a one-hit KO refused, a move that
 *    failed before it aimed (Spit Up with no stocks, a caller with nothing to
 *    call);
 *  - or every result that landed did nothing and said so: no damage, heal,
 *    status, cure or stage moved, and one of the lines below in its messages
 *    (a Ghost a Normal move cannot touch, Recover at full HP, a stat already
 *    at its cap, Endeavor against a foe with less HP).
 *
 * A hit that changed nothing the result reports, and printed none of those
 * lines, counts as a success: the branches that are not a hit on a body
 * (weather, floor conditions, Protect, a decoy, Teleport) report nothing on
 * the result and still did what they do.
 */
import type { CombatResult } from './combat-result';
import type { DungeonEntity, EntityAction } from './entity-types';

/** The lines a landed result prints when it did nothing at all. */
const NOTHING_HAPPENED: ReadonlySet<string> = new Set([
    'dungeon.log.combat.failed',
    'dungeon.log.combat.no-effect',
    'dungeon.log.combat.hp-full',
    'dungeon.log.combat.nothing-to-cure',
    'dungeon.log.combat.move-inert',
    'dungeon.log.combat.speed-floor',
    'dungeon.log.combat.mist',
    'dungeon.log.stat.capped',
    'dungeon.log.stat.floored',
    'dungeon.log.ability.prevents-stat-loss',
    'story.dungeon.status.unaffected',
]);

/** True when `result` landed and changed something, or landed without saying it did nothing. */
function resultWorked(result: CombatResult): boolean {
    if (!result.hit) return false;
    if (result.damage > 0 || (result.healed ?? 0) > 0) return true;
    if ((result.statusApplied?.length ?? 0) > 0 || (result.cured?.length ?? 0) > 0) return true;
    if (Object.values(result.boostDeltas ?? {}).some(delta => delta !== 0)) return true;
    return !result.messages.some(line => NOTHING_HAPPENED.has(line.key));
}

/** True when no result of one use did anything (see the file's header). */
export function moveUseFailed(results: readonly CombatResult[]): boolean {
    return !results.some(resultWorked);
}

/**
 * Write the outcome of `attacker`'s use of `action` onto its stats. Two
 * kinds of turn are not a use and leave the record as it was: the regular
 * attack, which is not a move (the same rule as `lastMoveUsed`), and the
 * charge turn of a two-turn move, which only gets ready (its release is the
 * use that counts).
 *
 * The flag is written only when true, and taken off otherwise, so a body
 * that never failed carries no key at all.
 */
export function recordMoveOutcome(attacker: DungeonEntity, action: EntityAction, failed: boolean): void {
    if (!action.moveName) return;
    if (!action.chargedRelease && attacker.stats.charging?.moveName === action.moveName) return;
    if (failed) attacker.stats.lastMoveFailed = true;
    else if (attacker.stats.lastMoveFailed !== undefined) attacker.stats.lastMoveFailed = undefined;
}
