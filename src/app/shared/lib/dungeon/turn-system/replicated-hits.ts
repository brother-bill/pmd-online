import type { ReplicatedHit } from '../../multiplayer/protocol';
import type { CombatResult } from './combat-resolver';
import type { DungeonEntity } from './entity-types';

/** How a hit's target is named on the wire, from this client's grid. */
export interface ReplicatedHitLookup {
    /** The local entity a result's `targetId` names, if it is still on the grid. */
    entityById(id: string): DungeonEntity | undefined;
    /** This client's own peer id, for a hit that landed on its leader. */
    localPeerId?: string;
}

/**
 * Serialize resolved combat outcomes for the wire (doc 10 §2). Target
 * identity crosses clients as a peer id (player-side) or an enemy id; entity
 * ids for remote mirrors are `peer-<peerId>` local conventions, so this maps
 * through the entity flags instead.
 *
 * `withOutcome` adds each hit's `hpAfter` and `fainted` (doc 55 §4.2): a
 * host-resolved strike carries the target's HP once it landed, read when
 * this is called, so call it right after the swing it describes.
 */
export function replicatedHitsFromResults(
    results: CombatResult[],
    lookup: ReplicatedHitLookup,
    withOutcome = false,
): ReplicatedHit[] {
    const hits: ReplicatedHit[] = [];
    for (const result of results) {
        if (!result.targetId) continue; // whiff into empty air
        const target = lookup.entityById(result.targetId);
        // Struggle removes a KO'd target before returning its result, so
        // its stable escort id is the only remaining way to serialize it.
        if (!target && !result.targetId.startsWith('escort-')) continue;
        const hit: ReplicatedHit = {
            miss: !result.hit,
            damage: result.damage,
            crit: result.isCritical === true,
            eff: result.typeEffectiveness,
            status: result.statusApplied?.length ? result.statusApplied : undefined,
            boosts:
                result.boostDeltas && Object.keys(result.boostDeltas).length > 0
                    ? result.boostDeltas
                    : undefined,
            heal: result.healed && result.healed > 0 ? result.healed : undefined,
        };
        if (!target) {
            hit.targetEscortId = result.targetId;
        } else if (target.isRemotePeer) {
            hit.targetPeerId = (target as { peerId?: string }).peerId;
        } else if (target.isPlayer) {
            hit.targetPeerId = lookup.localPeerId;
        } else if (!target.isAlly) {
            hit.targetEnemyId = target.id;
        } else if (target.id.startsWith('escort-')) {
            hit.targetEscortId = target.id;
        } else {
            continue; // roster allies are local-only; shared escorts use their explicit target above
        }
        if (withOutcome) {
            if (target) hit.hpAfter = Math.max(0, target.stats.hp);
            if (result.targetDefeated) hit.fainted = true;
        }
        if (hit.targetPeerId || hit.targetEnemyId || hit.targetEscortId) hits.push(hit);
    }
    return hits;
}
