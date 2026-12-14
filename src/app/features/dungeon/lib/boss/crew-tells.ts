import type { CrewTell } from '../../../story/config/story-runs.config';
import type { CombatResult } from '../turn-system/combat-result';

/**
 * A story crew's tells in the fight (doc 68 §2.4, #6489): Team Rascal at the
 * end of the back lanes. Zangoose apologizes after every hit it lands,
 * Sableye brags after every one of his, and Nib never targets the Partner
 * (that last one is a target filter, `DungeonEntity.spares`, set by the boss
 * floor; nothing here).
 *
 * Pure: the boss floor hands it each enemy strike (`TurnEngine.onEnemyStruck`)
 * and prints what it answers. It draws nothing from the RNG: each member's
 * lines go in turn, so a replay of the fight says the same lines.
 *
 * In a party (doc 68 §3.2 item 5b) the floor host simulates the crew, and
 * every other client replays the host's strikes with the host's hits
 * (`TurnEngine.replayEnemyAttack`), which hands them to `onEnemyStruck` as
 * well. So every client says the lines, in the same order, from its own
 * `CrewTells` and with no message of their own on the wire. A member who
 * joins mid-fight starts each crew member's lines from the first.
 */
export class CrewTells {
    /** Spawn-slot body id → its `after-hit` keys. */
    private readonly lines = new Map<string, readonly string[]>();
    /** Body id → how many of its lines it has said. */
    private readonly said = new Map<string, number>();

    /**
     * @param tells each body id on the arena and its crew member's tell, if
     *   any. A rebuilt arena keeps the same ids, so a new `CrewTells` over
     *   it starts each member's lines from the first again.
     */
    constructor(tells: ReadonlyMap<string, CrewTell | undefined>) {
        for (const [id, tell] of tells) {
            if (tell?.kind === 'after-hit' && tell.keys.length > 0) this.lines.set(id, tell.keys);
        }
    }

    /** Does any body here say something after a hit? */
    get speaks(): boolean {
        return this.lines.size > 0;
    }

    /**
     * The line `attackerId` says after this strike, or null: it has no
     * `after-hit` tell, or the strike landed nothing on the team (a miss, a
     * guard, an immunity, a status move that did no damage, a hit on its own
     * side). `onTeam` says whether a target id is the player's side.
     */
    afterStrike(attackerId: string, results: readonly CombatResult[], onTeam: (targetId: string) => boolean): string | null {
        const keys = this.lines.get(attackerId);
        if (!keys) return null;
        const landed = results.some(result => result.hit && result.damage > 0 && !!result.targetId && onTeam(result.targetId));
        if (!landed) return null;
        const n = this.said.get(attackerId) ?? 0;
        this.said.set(attackerId, n + 1);
        return keys[n % keys.length];
    }
}

/**
 * The ids a crew member spares (`DungeonEntity.spares`): the Partner's, for
 * a `spares-partner` tell while a Partner is on the floor; nothing otherwise.
 */
export function crewSpares(tell: CrewTell | undefined, partnerId: string | null): ReadonlySet<string> | undefined {
    return tell?.kind === 'spares-partner' && partnerId ? new Set([partnerId]) : undefined;
}
