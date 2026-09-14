import { EventBus, AppEvents } from '../../../events';
import { tileToWorld } from '../../../config/dungeon.config';
import { dirToDelta } from '../grid-util';
import type { CombatResult } from './combat-resolver';
import type { Direction8 } from '../dungeon-player/pmd-animation-driver';

/** The tile one step from `from` along `dir`. */
function aheadOf(from: { x: number; y: number }, dir: Direction8): { x: number; y: number } {
    const delta = dirToDelta(dir);
    return { x: from.x + delta.x, y: from.y + delta.y };
}

/**
 * One resolved hit's worth of VFX geometry — the minimal, serializable
 * shape needed to replay a move's particles ANYWHERE: locally right after
 * combat resolution, and on every other client via the `peerActed` event.
 * Positions are grid tiles (compact on the wire); rendering converts.
 */
export interface MoveVfxHit {
    particleKey?: string;
    /** The move's TYPE burst, played if `particleKey` has no sheet
     *  (doc 30 §1.7). On the wire for the same reason the key is: a peer
     *  resolves the miss against ITS manifest, so the decision cannot be
     *  made once on the attacker's client. */
    fallbackKey?: string;
    animationType?: string;
    attacker?: { x: number; y: number };
    target?: { x: number; y: number };
}

/** Extract the replayable VFX geometry from resolved combat results. */
export function vfxHitsFromResults(results: CombatResult[]): MoveVfxHit[] {
    return results
        .filter(r => r.particleKey)
        .map(r => ({
            particleKey: r.particleKey,
            fallbackKey: r.particleFallbackKey,
            animationType: r.animationType,
            attacker: r.attackerPosition ? { ...r.attackerPosition } : undefined,
            target: r.targetPosition ? { ...r.targetPosition } : undefined,
        }));
}

/**
 * Emit PLAY_PARTICLE events for resolved move VFX. The ONE implementation
 * of the animation-type branching (melee at target / projectile travelling
 * attacker→target with a 3-tile whiff / special at attacker / status at
 * target-or-attacker) — the local combat path and the peer replay both go
 * through here, so observers see the same class of effect the attacker
 * does, with real geometry and no dependency on ghost sprites existing.
 */
export function emitMoveVfx(hits: MoveVfxHit[], attackerDir?: Direction8): void {
    for (const hit of hits) {
        if (!hit.particleKey) continue;
        const atkPos = hit.attacker;
        const tgtPos = hit.target;

        switch (hit.animationType) {
            case 'melee': {
                // Land the swing on the target; on a whiff (nothing in range)
                // burst on the tile we swung AT, so a missed Tackle still
                // reads as an attack. Projectiles already had this fallback —
                // melee silently rendered nothing at all, which is why a whiffed
                // basic attack looked like the game had ignored the input.
                const pos = tgtPos ?? (atkPos && attackerDir ? aheadOf(atkPos, attackerDir) : null);
                if (!pos) break;
                EventBus.emit(AppEvents.PLAY_PARTICLE, {
                    key: hit.particleKey,
                    fallbackKey: hit.fallbackKey,
                    mode: 'once' as const,
                    worldX: tileToWorld(pos.x),
                    worldY: tileToWorld(pos.y),
                });
                break;
            }

            case 'projectile': {
                if (!atkPos) break;
                if (!tgtPos) {
                    // Whiff: the shot still flies out along the facing
                    // and fizzles (it used to silently not render, so a
                    // missed Ember looked like nothing happened)
                    if (!attackerDir) break;
                    EventBus.emit(AppEvents.PLAY_PARTICLE, {
                        key: hit.particleKey,
                        fallbackKey: hit.fallbackKey,
                        mode: 'to' as const,
                        worldX: tileToWorld(atkPos.x),
                        worldY: tileToWorld(atkPos.y),
                        direction: attackerDir,
                        distanceTiles: 3,
                    });
                    break;
                }
                // Travel from attacker to target
                EventBus.emit(AppEvents.PLAY_PARTICLE, {
                    key: hit.particleKey,
                    fallbackKey: hit.fallbackKey,
                    mode: 'to' as const,
                    worldX: tileToWorld(atkPos.x),
                    worldY: tileToWorld(atkPos.y),
                    targetWorldX: tileToWorld(tgtPos.x),
                    targetWorldY: tileToWorld(tgtPos.y),
                });
                break;
            }

            case 'special': {
                // Play once at attacker position
                if (!atkPos) break;
                EventBus.emit(AppEvents.PLAY_PARTICLE, {
                    key: hit.particleKey,
                    fallbackKey: hit.fallbackKey,
                    mode: 'once' as const,
                    worldX: tileToWorld(atkPos.x),
                    worldY: tileToWorld(atkPos.y),
                });
                break;
            }

            case 'status': {
                // Play once at target (if exists) or attacker position
                const pos = tgtPos ?? atkPos;
                if (!pos) break;
                EventBus.emit(AppEvents.PLAY_PARTICLE, {
                    key: hit.particleKey,
                    fallbackKey: hit.fallbackKey,
                    mode: 'once' as const,
                    worldX: tileToWorld(pos.x),
                    worldY: tileToWorld(pos.y),
                });
                break;
            }

            default: {
                // Unknown/missing animationType must never mean an INVISIBLE
                // move (2026-07-23) — fall back to a one-shot at the target
                // (or attacker), the same shape as 'status'.
                const pos = tgtPos ?? atkPos;
                if (!pos) break;
                EventBus.emit(AppEvents.PLAY_PARTICLE, {
                    key: hit.particleKey,
                    fallbackKey: hit.fallbackKey,
                    mode: 'once' as const,
                    worldX: tileToWorld(pos.x),
                    worldY: tileToWorld(pos.y),
                });
                break;
            }
        }
    }
}
