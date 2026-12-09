import { EnemyAI } from './enemy-ai';
import type { DungeonEntity, TurnEngineContext } from './entity-types';

/**
 * Who a shared mission escort follows on a co-op floor
 * (`TurnEngineContext.followTargetFor`, owner 2026-12-09).
 *
 * Only the floor host simulates an escort; the guests replay its
 * `escortMoved` steps. It used to follow the host's own leader alone, so on
 * a guest's screen it ignored them and walked off after the host. Now it
 * follows a teammate, the host's leader or a peer's mirror, and:
 *
 * - it keeps the one it follows for as long as that teammate is alive, on
 *   the floor and in its sight (`EnemyAI.seesTeammate`), so it does not
 *   switch to whoever happens to be a tile nearer each turn;
 * - when that teammate faints, leaves the floor or leaves its sight, it picks
 *   again: the living teammate nearest by path (`EnemyAI.teammatePathLength`,
 *   the leash's own floor-sized search). A tie, or nobody reachable at all,
 *   goes to the host's leader.
 *
 * The host stays authoritative: this runs on the host's engine only, and
 * what the guests see is the steps it announces, as before.
 *
 * One per engine, and an engine is built per floor, so a new floor starts
 * with no picks.
 */
export class EscortFollowTargets {
    /** Escort id → the id of the teammate it follows. */
    private readonly held = new Map<string, string>();

    /**
     * The teammate `escort` follows this turn. `leader` is the host's own
     * leader; `mates` are the co-op teammates' mirrors on the floor.
     */
    targetFor(
        escort: DungeonEntity,
        context: TurnEngineContext,
        leader: DungeonEntity,
        mates: readonly DungeonEntity[],
    ): DungeonEntity {
        const living = [leader, ...mates].filter(mate => mate.stats.hp > 0);
        const heldId = this.held.get(escort.id);
        const kept = heldId === undefined ? undefined : living.find(mate => mate.id === heldId);
        if (kept && EnemyAI.seesTeammate(escort, kept, context)) return kept;

        // The host's leader first, so a strict `<` gives him every tie.
        let pick = leader;
        let best = leader.stats.hp > 0 ? EnemyAI.teammatePathLength(escort, leader, context) : Infinity;
        for (const mate of living) {
            if (mate === leader) continue;
            const steps = EnemyAI.teammatePathLength(escort, mate, context);
            if (steps < best) {
                best = steps;
                pick = mate;
            }
        }
        this.held.set(escort.id, pick.id);
        return pick;
    }
}
