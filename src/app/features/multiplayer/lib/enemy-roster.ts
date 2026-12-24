import type { EnemyLiveState } from './floor-state';

/**
 * Scene roster repair (doc 51 §3, ticket 5): what a non-host has to do to
 * its own enemy BODIES so they match the shared roster it holds.
 *
 * The state hash and the snapshot heal the REDUCER. Until this existed
 * nothing carried that back to the scene: a follower adopted the host's
 * roster, its next hash agreed, and it went on fighting a Pokémon nobody
 * else could see — or missing one everybody else was fighting. The drift
 * back-stop (`reconcileReplicatedEnemies`) only ever MOVED an enemy it
 * already had.
 *
 * Pure, so the rules are pinned without a Phaser scene:
 *
 * - an id the shared roster has and the scene does not is SPAWNED,
 * - a living local enemy the shared roster lacks is REMOVED,
 * - a local enemy whose species or shininess disagrees is RE-SPECIED
 *   (replaced by the shared one, under the same id),
 * - an id the shared roster has at 0 HP is left to its defeat,
 * - and the host plans nothing, because its scene is where the shared
 *   roster comes from.
 *
 * Level is not compared: a Joy or Doom Seed moves a body's level on one
 * screen without an event, so the local level is not evidence of a split.
 * The shared spawn level is still what a spawn or a re-species is built at.
 */

/** One living enemy body in the local scene. */
export interface LocalEnemy {
    id: string;
    species: string;
    shiny: boolean;
}

/** The shared half: the reducer's roster and who we are on this floor. */
export interface SharedEnemyRoster {
    /** Are WE the floor host? Then the scene IS the roster. */
    hosting: boolean;
    enemies: Readonly<Record<string, EnemyLiveState>>;
    /**
     * Ids the floor has killed. Their bodies belong to the defeat path,
     * which pays the EXP and plays the faint, so the repair never touches
     * one — not even a local body the shared map no longer lists.
     */
    defeated: readonly string[];
}

/** An enemy the shared roster has, as the scene needs it to build a body. */
export interface SharedEnemy extends EnemyLiveState {
    enemyId: string;
}

export interface EnemyRosterRepair {
    spawn: SharedEnemy[];
    remove: string[];
    respecies: SharedEnemy[];
}

export function planEnemyRosterRepair(
    local: readonly LocalEnemy[],
    shared: SharedEnemyRoster,
): EnemyRosterRepair {
    const plan: EnemyRosterRepair = { spawn: [], remove: [], respecies: [] };
    if (shared.hosting) return plan;
    const defeated = new Set(shared.defeated);
    const byId = new Map(local.map(enemy => [enemy.id, enemy]));
    // Sorted, so two clients repairing the same split do it in one order.
    for (const enemyId of Object.keys(shared.enemies).sort()) {
        if (defeated.has(enemyId)) continue;
        const live = shared.enemies[enemyId];
        // An identity nobody has told us yet names nothing we could build;
        // the next snapshot fills it.
        if (live.species === '') continue;
        // At 0 HP its defeat is ordered right behind that HP. The scene lists
        // only the living, so it reads as missing here while its body still
        // stands: a second one built now would outlive the defeat, which
        // takes one body off the board.
        if (live.hp === 0) continue;
        const mine = byId.get(enemyId);
        if (!mine) {
            // …and neither does a tile nobody has told us: (-1, -1) is the
            // "no position yet" sentinel, not a square to stand a body on.
            if (live.pos.x < 0) continue;
            plan.spawn.push({ ...live, pos: { ...live.pos }, enemyId });
        } else if (mine.species !== live.species || mine.shiny !== live.shiny) {
            plan.respecies.push({ ...live, pos: { ...live.pos }, enemyId });
        }
    }
    for (const enemy of local) {
        if (defeated.has(enemy.id)) continue;
        if (shared.enemies[enemy.id] === undefined) plan.remove.push(enemy.id);
    }
    plan.remove.sort();
    return plan;
}

/** Does the plan ask for anything at all? */
export function isEmptyRepair(plan: EnemyRosterRepair): boolean {
    return plan.spawn.length === 0 && plan.remove.length === 0 && plan.respecies.length === 0;
}
