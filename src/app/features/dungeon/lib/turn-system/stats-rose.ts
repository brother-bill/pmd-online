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
 * Anger Point, Belly Drum, Motor Drive's level, the item writers (stat
 * seeds, Quick Seed, All-Mach Orb) and the trap writer.
 *
 * A party member's own strike is resolved on the floor host
 * (`resolvePartyStrike`), which notes a raise on the mirror here and tells
 * the owner so in `PeerSelfEffect.statsRose`. The owner reads that flag,
 * never its `boosts` (`TurnEngine.applyOwnStrikeSelf`): a copy or a steal
 * moves stages up too.
 *
 * Left out on purpose (doc 83 §3.11): Psych Up, the stage swaps,
 * Topsy-Turvy and Haze SET stages rather than raise them (Mist and Clear
 * Body have no say either, and the main series does not count them).
 * Spectral Thief's stolen stages change hands the same way (§3.10).
 * Trick Room's level shuffle is a field effect, not a raise. Unburden and
 * Quick Feet change speed without a stage, as in the main series. Speed
 * Boost and Steadfast lay a level outside these writers: Speed Boost's
 * lands in the world phase, after every move of its turn, and Steadfast's
 * as a cringe lands, which costs the holder the rest of that turn.
 */
export function noteStageRaises(
    context: TurnEngineContext | undefined,
    target: DungeonEntity,
    landed: Readonly<Record<string, number>>,
): void {
    if (!context?.noteStatsRose) return;
    if (Object.values(landed).some(delta => delta > 0)) context.noteStatsRose(target);
}
