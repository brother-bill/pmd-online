import { EventBus, AppEvents } from '../../../../shared/events';
import { tileToWorld } from '../../../../shared/config/dungeon-grid/dungeon.config';
import { chebyshev, deltaToDir, dirToDelta } from '../../../../shared/lib/grid/grid-util';
import { columnSource } from '../sheets/column-vfx';
import { BEAM_HOLD_MS, BEAM_WHIFF_TILES } from '../../config/beam-vfx.config';
import type { ShotEnd } from './combat-result';
import { resultImpactDelayMs, type CombatResult } from './combat-resolver';
import type { PMDBeamShape } from '../../../../shared/lib/pokemon-data';
import type { Direction8 } from '../../../../shared/types/grid';

/** The tile `tiles` steps from `from` along `dir`. */
function alongFrom(
    from: { x: number; y: number },
    dir: Direction8,
    tiles: number,
): { x: number; y: number } {
    const delta = dirToDelta(dir);
    return { x: from.x + delta.x * tiles, y: from.y + delta.y * tiles };
}

/** From the last tile a shot entered to the face of the wall that stopped it, in tiles. */
const WALL_FACE_TILES = 0.5;

/**
 * Where a move that reached nobody is drawn, in grid tiles: where the range
 * rule ended it (`ShotEnd`), or at the face of the wall that did. Only a hit
 * with no end is drawn `fallbackTiles` down the facing: a room move wearing
 * a shot's particle, or a teammate on a build from before `end`.
 */
function whiffPoint(
    hit: Pick<MoveVfxHit, 'attacker' | 'end'>,
    attackerDir: Direction8 | undefined,
    fallbackTiles: number,
): { x: number; y: number } | null {
    const { attacker, end } = hit;
    if (end) return end.wall && attackerDir ? alongFrom(end, attackerDir, WALL_FACE_TILES) : { x: end.x, y: end.y };
    return attacker && attackerDir ? alongFrom(attacker, attackerDir, fallbackTiles) : null;
}

/**
 * The way a hit's particle faces (`particle-orientation.ts`): along the line
 * from the attacker to its target when it has both, else the attacker's
 * facing, else none (the sheet plays as drawn). A `.Dir8` bite on the foe
 * to the left plays its left row, and a `.Dir1` jet is turned onto the
 * line (owner playtest 2026-11-29: Hydro Pump did not come "from the
 * pokemon its coming from"). Spread into a PLAY_PARTICLE payload.
 */
export function hitFacing(
    hit: Pick<MoveVfxHit, 'attacker' | 'target'>,
    attackerDir?: Direction8,
): { direction?: Direction8 } {
    const { attacker, target } = hit;
    if (attacker && target && (attacker.x !== target.x || attacker.y !== target.y)) {
        return { direction: deltaToDir(target.x - attacker.x, target.y - attacker.y) };
    }
    return attackerDir ? { direction: attackerDir } : {};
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
    /** Beam drawn along the hit line under the particle (doc 30 §3.3, A5). */
    beamKey?: string;
    /** Beam drawn in place of the type BURST when `particleKey` has no
     *  sheet. Rides the wire for the same per-client reason `fallbackKey`
     *  does — the manifest a peer holds is theirs, not ours. */
    beamFallbackKey?: string;
    /** `column` = a strike from above rather than a cast along the line. */
    beamShape?: PMDBeamShape;
    /** `user`: played once on the attacker, never on the target
     *  (`inferVfxAnchor` — Growl comes out of the one growling). Absent =
     *  the animation type's own anchor. */
    anchor?: 'user';
    attacker?: { x: number; y: number };
    target?: { x: number; y: number };
    /** No `target`: where the move ended (`CombatResult.shotEnd`). On the
     *  wire, so a teammate's screen ends the shot where ours did. */
    end?: ShotEnd;
}

/** Extract the replayable VFX geometry from resolved combat results. */
export function vfxHitsFromResults(results: CombatResult[]): MoveVfxHit[] {
    return results
        .filter(r => r.particleKey || r.beamKey)
        .map(r => ({
            particleKey: r.particleKey,
            fallbackKey: r.particleFallbackKey,
            animationType: r.animationType,
            beamKey: r.beamKey,
            beamFallbackKey: r.beamFallbackKey,
            beamShape: r.beamShape,
            ...(r.vfxAnchor === 'user' ? { anchor: 'user' as const } : {}),
            attacker: r.attackerPosition ? { ...r.attackerPosition } : undefined,
            target: r.targetPosition ? { ...r.targetPosition } : undefined,
            ...(r.shotEnd && !r.targetPosition ? { end: { ...r.shotEnd } } : {}),
        }));
}

/**
 * Where an enemy's strike ended, for the wire (`enemyActed.end`): the tile
 * of the one body it was resolved against, or where it stopped with nobody
 * reached. A strike at several bodies has no one end.
 */
export function strikeEndOf(results: readonly CombatResult[]): ShotEnd | undefined {
    if (results.length !== 1) return undefined;
    return results[0].shotEnd ?? results[0].targetPosition;
}

/**
 * The sound cues of one strike, off its resolved results — serializable so
 * an observer plays the attacker's hit/miss/crit at ITS hit frame instead of
 * only the `use` cue (doc 51 §2). Both screens go through `emitStrikeSfx`.
 */
export interface StrikeSfx {
    /** `hit`: a damaging hit landed. `miss`: it whiffed at a target. */
    outcome?: 'hit' | 'miss';
    /** Type effectiveness of the landed hit: 1.4 super, 0.7 not very (or little effect), else 1. */
    eff?: number;
    /** Hit frame → the landed hit's impact (projectile flight). */
    impactMs?: number;
    /** Hit frame → the critical hit's impact. Absent = no critical. */
    critMs?: number;
}

/** One outcome cue per strike: a landed damaging hit beats a whiff. */
export function strikeSfxFromResults(results: CombatResult[]): StrikeSfx {
    const sfx: StrikeSfx = {};
    const landed = results.find(r => r.hit && r.damage > 0);
    if (landed) {
        sfx.outcome = 'hit';
        // Keyed, not substring-sniffed: the sentence is in the language
        // packs now and a Spanish log would never have matched an English
        // substring (doc 30 §1.7).
        if (landed.messages.some(m => m.key === 'dungeon.log.combat.super-effective')) {
            sfx.eff = 1.4;
        } else if (landed.messages.some(m =>
            m.key === 'dungeon.log.combat.not-very-effective' || m.key === 'dungeon.log.combat.little-effect')) {
            sfx.eff = 0.7;
        }
        const impactMs = resultImpactDelayMs(landed);
        if (impactMs > 0) sfx.impactMs = impactMs;
    } else if (results.some(r => !r.hit && r.targetPosition)) {
        sfx.outcome = 'miss';
    }
    // The critical accent, once per strike and timed to its own impact
    const crit = results.find(r => r.hit && r.damage > 0 && r.isCritical);
    if (crit) sfx.critMs = resultImpactDelayMs(crit);
    return sfx;
}

/** The same cues for a strike whose shot flies `pace` times as fast. */
export function strikeSfxAtPace(sfx: StrikeSfx, pace: number): StrikeSfx {
    if (pace === 1) return sfx;
    return {
        ...sfx,
        ...(sfx.impactMs !== undefined ? { impactMs: sfx.impactMs / pace } : {}),
        ...(sfx.critMs !== undefined ? { critMs: sfx.critMs / pace } : {}),
    };
}

/**
 * Play one strike's sounds from its hit frame: the move's `use` cue now, the
 * hit (projectiles: at impact) or miss, and the critical accent. The one
 * implementation — the attacker's engine and a teammate's replay both call it.
 */
export function emitStrikeSfx(sfx: StrikeSfx, moveName?: string): void {
    const later = (delayMs: number | undefined, play: () => void) => {
        if (delayMs && delayMs > 0) setTimeout(play, delayMs);
        else play();
    };
    if (moveName) EventBus.emit(AppEvents.PLAY_BATTLE_SFX, { kind: 'use', moveName });
    if (sfx.outcome === 'hit') {
        const effectiveness = sfx.eff ?? 1;
        later(sfx.impactMs, () =>
            EventBus.emit(AppEvents.PLAY_BATTLE_SFX, { kind: 'hit', effectiveness }),
        );
    } else if (sfx.outcome === 'miss') {
        EventBus.emit(AppEvents.PLAY_BATTLE_SFX, { kind: 'miss' });
    }
    if (sfx.critMs !== undefined) {
        later(sfx.critMs, () => EventBus.emit(AppEvents.PLAY_BATTLE_SFX, { kind: 'critical' }));
    }
}

/**
 * Where a hit's beam is drawn, in grid tiles, or null when there is nothing
 * to aim at. A `column` shape ignores the attacker entirely — Thunder falls
 * on the victim from above — while a `line` runs attacker → impact. With
 * nobody hit, both land where the move ended (`whiffPoint`).
 */
export function beamGeometryFor(
    hit: Pick<MoveVfxHit, 'attacker' | 'target' | 'beamShape' | 'end'>,
    attackerDir?: Direction8,
): { from: { x: number; y: number }; to: { x: number; y: number }; column: boolean } | null {
    if (hit.beamShape === 'column') {
        const landing = hit.target ?? whiffPoint(hit, attackerDir, 1);
        if (!landing) return null;
        return { from: columnSource(landing), to: landing, column: true };
    }
    if (!hit.attacker) return null;
    const to = hit.target ?? whiffPoint(hit, attackerDir, BEAM_WHIFF_TILES);
    if (!to) return null;
    return { from: { ...hit.attacker }, to: { ...to }, column: false };
}

/** Fire one beam for a hit, if it declares one. */
function emitHitBeam(hit: MoveVfxHit, attackerDir?: Direction8): void {
    if (!hit.beamKey) return;
    const geometry = beamGeometryFor(hit, attackerDir);
    if (!geometry) return;
    EventBus.emit(AppEvents.PLAY_BEAM, { key: hit.beamKey, ...geometry, holdMs: BEAM_HOLD_MS });
}

/** The `beamFallback` rider for a hit's PLAY_PARTICLE, if it declares one. */
function beamFallbackFor(
    hit: MoveVfxHit,
    attackerDir?: Direction8,
): { key: string; from: { x: number; y: number }; to: { x: number; y: number }; column: boolean } | undefined {
    if (!hit.beamFallbackKey) return undefined;
    const geometry = beamGeometryFor(hit, attackerDir);
    return geometry ? { key: hit.beamFallbackKey, ...geometry } : undefined;
}

/**
 * The `beam` animation type (doc 30 §3.3, A5).
 *
 * One cast, however many targets: the shaft is drawn ONCE, from the attacker
 * to the FURTHEST tile the move reached — the far end of the range
 * resolver's hit line — and every nearer tile that was actually struck gets
 * its own Head held on it. Drawing a full beam per target instead would
 * stack three Bodies down the same corridor and read as three casts.
 *
 * The normal hit feedback still follows: each struck tile plays the move's
 * particle, so a move with both a sheet and a beam (Signal Beam, Flash
 * Cannon) shows the impact on top of the shot that carried it.
 */
function emitBeamVolley(hits: MoveVfxHit[], attackerDir?: Direction8): void {
    const lead = hits[0];
    const attacker = hits.find(h => h.attacker)?.attacker;
    const struck = hits.map(h => h.target).filter((t): t is { x: number; y: number } => !!t);

    if (lead.beamKey && attacker) {
        // A whiffed beam has no struck tile at all — cast it to where it
        // ended rather than rendering nothing (the lesson melee and projectile
        // both had to learn separately).
        const furthest =
            struck.length > 0
                ? struck.reduce((far, tile) =>
                      chebyshev(attacker, tile) > chebyshev(attacker, far) ? tile : far,
                  )
                : null;
        const shaft = beamGeometryFor(
            { attacker, target: furthest ?? undefined, beamShape: lead.beamShape, end: lead.end },
            attackerDir,
        );
        if (shaft) {
            EventBus.emit(AppEvents.PLAY_BEAM, {
                key: lead.beamKey,
                ...shaft,
                holdMs: BEAM_HOLD_MS,
            });
        }
        // Every nearer victim keeps a Head on its tile. `from === to` gives
        // the layout a zero-length line: no Body, just the impact frame.
        for (const tile of struck) {
            if (furthest && tile.x === furthest.x && tile.y === furthest.y) continue;
            EventBus.emit(AppEvents.PLAY_BEAM, {
                key: lead.beamKey,
                from: { ...tile },
                to: { ...tile },
                holdMs: BEAM_HOLD_MS,
            });
        }
    }

    for (const hit of hits) {
        if (!hit.particleKey) continue;
        const pos = hit.target ?? hit.attacker;
        if (!pos) continue;
        EventBus.emit(AppEvents.PLAY_PARTICLE, {
            key: hit.particleKey,
            fallbackKey: hit.fallbackKey,
            beamFallback: beamFallbackFor(hit, attackerDir),
            ...hitFacing(hit, attackerDir),
            mode: 'once' as const,
            worldX: tileToWorld(pos.x),
            worldY: tileToWorld(pos.y),
        });
    }
}

/**
 * Emit PLAY_PARTICLE events for resolved move VFX. The ONE implementation
 * of the animation-type branching (melee at target / projectile travelling
 * attacker→target, or to where it ended / special cast once at the attacker
 * and played on every target / status at
 * target-or-attacker / beam down the hit line) — the local combat path and
 * the peer replay both go through here, so observers see the same class of
 * effect the attacker does, with real geometry and no dependency on ghost
 * sprites existing. `pace` is how many times its usual speed a shot flies
 * (`partner-pace.ts`); nothing waits for the other effects.
 */
export function emitMoveVfx(hits: MoveVfxHit[], attackerDir?: Direction8, pace = 1): void {
    // A beam is ONE cast across every target it reached, so its hits are
    // handled as a group rather than one at a time (emitBeamVolley).
    const beamHits = hits.filter(hit => hit.animationType === 'beam');
    if (beamHits.length > 0) emitBeamVolley(beamHits, attackerDir);
    /** The area and user-anchored casts already played on their attacker's tile this call. */
    const casts = new Set<string>();

    for (const hit of hits) {
        if (hit.animationType === 'beam') continue;
        // A beam can ride any animation type — Thunder is a projectile that
        // also drops a bolt on its victim (doc 30 §3.3).
        emitHitBeam(hit, attackerDir);
        if (!hit.particleKey) continue;
        const atkPos = hit.attacker;
        const tgtPos = hit.target;
        const beamFallback = beamFallbackFor(hit, attackerDir);
        const facing = hitFacing(hit, attackerDir);

        if (hit.anchor === 'user' && atkPos) {
            // A user-anchored move (Growl, Leer, Sweet Scent, a weather):
            // ONE play on the user however many it reached, and none on the
            // victims — their stat/status badge is their feedback (owner
            // 2026-11-03: Growl played over the Pokémon it lowered).
            const cast = `${atkPos.x},${atkPos.y}|${hit.particleKey}`;
            if (casts.has(cast)) continue;
            casts.add(cast);
            EventBus.emit(AppEvents.PLAY_PARTICLE, {
                key: hit.particleKey,
                fallbackKey: hit.fallbackKey,
                beamFallback,
                // Out of the user the way it faces (a `.Dir8` Growl).
                ...(attackerDir ? { direction: attackerDir } : {}),
                mode: 'once' as const,
                worldX: tileToWorld(atkPos.x),
                worldY: tileToWorld(atkPos.y),
            });
            continue;
        }

        switch (hit.animationType) {
            case 'melee': {
                // Land the swing on the target; on a whiff (nothing in range)
                // burst where the swing ended, so a missed Tackle still
                // reads as an attack. Projectiles already had this fallback —
                // melee silently rendered nothing at all, which is why a whiffed
                // basic attack looked like the game had ignored the input.
                const pos = tgtPos ?? whiffPoint(hit, attackerDir, 1);
                if (!pos) break;
                EventBus.emit(AppEvents.PLAY_PARTICLE, {
                    key: hit.particleKey,
                    fallbackKey: hit.fallbackKey,
                    beamFallback,
                    ...facing,
                    mode: 'once' as const,
                    worldX: tileToWorld(pos.x),
                    worldY: tileToWorld(pos.y),
                });
                break;
            }

            case 'projectile': {
                if (!atkPos) break;
                // A shot at nobody flies to where the rule ended it: the
                // wall's face, the partner in the way, its last tile.
                const landing = tgtPos ?? (hit.end ? whiffPoint(hit, attackerDir, 0) : null);
                if (!landing) {
                    // No end known (`whiffPoint`): it still flies out along
                    // the facing and fizzles (it used to silently not render,
                    // so a missed Ember looked like nothing happened)
                    if (!attackerDir) break;
                    EventBus.emit(AppEvents.PLAY_PARTICLE, {
                        key: hit.particleKey,
                        fallbackKey: hit.fallbackKey,
                        beamFallback,
                        mode: 'to' as const,
                        ...(pace !== 1 ? { pace } : {}),
                        worldX: tileToWorld(atkPos.x),
                        worldY: tileToWorld(atkPos.y),
                        direction: attackerDir,
                        distanceTiles: 3,
                    });
                    break;
                }
                if (!tgtPos && landing.x === atkPos.x && landing.y === atkPos.y) {
                    // It failed before it was aimed (an empty Spit Up): a
                    // fizzle on its user, not a flight of no length.
                    EventBus.emit(AppEvents.PLAY_PARTICLE, {
                        key: hit.particleKey,
                        fallbackKey: hit.fallbackKey,
                        beamFallback,
                        ...facing,
                        mode: 'once' as const,
                        worldX: tileToWorld(atkPos.x),
                        worldY: tileToWorld(atkPos.y),
                    });
                    break;
                }
                // Travel from attacker to target, facing the line it flies
                EventBus.emit(AppEvents.PLAY_PARTICLE, {
                    key: hit.particleKey,
                    fallbackKey: hit.fallbackKey,
                    beamFallback,
                    ...facing,
                    mode: 'to' as const,
                    ...(pace !== 1 ? { pace } : {}),
                    worldX: tileToWorld(atkPos.x),
                    worldY: tileToWorld(atkPos.y),
                    targetWorldX: tileToWorld(landing.x),
                    targetWorldY: tileToWorld(landing.y),
                });
                break;
            }

            case 'special': {
                // An area move (Powder Snow, Earthquake, Discharge: every
                // `special` is an around- or room-range one). The cast plays
                // ONCE on the attacker, however many it reached (it used to
                // play once per target, stacked on one tile)…
                if (!atkPos) break;
                const cast = `${atkPos.x},${atkPos.y}|${hit.particleKey}`;
                if (!casts.has(cast)) {
                    casts.add(cast);
                    EventBus.emit(AppEvents.PLAY_PARTICLE, {
                        key: hit.particleKey,
                        fallbackKey: hit.fallbackKey,
                        beamFallback,
                        // The cast faces the way its user does (Cut's `.Dir8` arc).
                        ...(attackerDir ? { direction: attackerDir } : {}),
                        mode: 'once' as const,
                        worldX: tileToWorld(atkPos.x),
                        worldY: tileToWorld(atkPos.y),
                    });
                }
                // …and the move plays on every body it reached, so a hit
                // across the room is seen landing (owner 2026-10-30:
                // Articuno's Powder Snow hit the whole team with nothing
                // drawn on any of them).
                if (!tgtPos || (tgtPos.x === atkPos.x && tgtPos.y === atkPos.y)) break;
                EventBus.emit(AppEvents.PLAY_PARTICLE, {
                    key: hit.particleKey,
                    fallbackKey: hit.fallbackKey,
                    beamFallback,
                    ...facing,
                    mode: 'once' as const,
                    worldX: tileToWorld(tgtPos.x),
                    worldY: tileToWorld(tgtPos.y),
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
                    beamFallback,
                    ...facing,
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
                    beamFallback,
                    ...facing,
                    mode: 'once' as const,
                    worldX: tileToWorld(pos.x),
                    worldY: tileToWorld(pos.y),
                });
                break;
            }
        }
    }
}
