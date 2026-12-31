import type { PMDBeamShape, PMDVfxAnchor } from '../../../../shared/lib/pokemon-data';
import type { ExclusiveType } from '../../../../shared/config/exclusive-items/exclusive-effects';
import type { LogLine } from '../../../../shared/lib/log-line/log-line';

/**
 * Where a move that reached nobody ended, as the range rule resolved it
 * (`RangeResolver.findStrikeReach`): the tile of the body in its way, or the
 * last tile it covered. The drawing ends here (`emitMoveVfx`), on every
 * screen, and never works out an end of its own.
 */
export interface ShotEnd {
    x: number;
    y: number;
    /** A wall, or a wall's corner, let it go no further: it is drawn up to that wall's face. */
    wall?: true;
}

/**
 * What one strike did to one target. Its own file, apart from the resolver
 * that builds it, so the engine's context type (`entity-types.ts`) can name
 * it without importing the resolver.
 */
export interface CombatResult {
    hit: boolean;
    damage: number;
    /** i18n log lines (doc 30 §1.7), never finished sentences. */
    messages: LogLine[];
    targetDefeated: boolean;
    targetId?: string;
    particleKey?: string;
    /** Played when `particleKey` has no sheet (doc 30 §1.7) — the move's
     *  TYPE burst, so a move the manifest never shipped still reads as an
     *  attack of the right element instead of rendering nothing. */
    particleFallbackKey?: string;
    animationType?: string;
    /** Beam drawn along the hit line under the particle (doc 30 §3.3). */
    beamKey?: string;
    /** Beam drawn in place of the type burst when `particleKey` has no sheet. */
    beamFallbackKey?: string;
    /** `column` = a strike from above rather than a cast along the line. */
    beamShape?: PMDBeamShape;
    /** `user`: the particle plays on the attacker, not here (`inferVfxAnchor`). */
    vfxAnchor?: PMDVfxAnchor;
    attackerPosition?: { x: number; y: number };
    targetPosition?: { x: number; y: number };
    /** Nobody was reached: where the move ended. Absent for a room or a floor move, which has no line to end. */
    shotEnd?: ShotEnd;
    /** Multiplayer replication (doc 10 §2): what this resolution actually
     *  applied, so the host can broadcast identical numbers to puppets. */
    isCritical?: boolean;
    typeEffectiveness?: number;
    statusApplied?: string[];
    /** PMD stat-stage deltas applied to the TARGET (post-clamp), by key. */
    boostDeltas?: Record<string, number>;
    /**
     * The forme the TARGET's own ability left it in on this hit (#6486,
     * part 19): Disguise's 'Mimikyu-Busted', Ice Face's 'Eiscue-Noice',
     * Gulp Missile's 'Cramorant' once it spat. Rides `ReplicatedHit.
     * formeAfter`, so the body's owner and every copy of it read the same
     * shield (`applyAbilityFormeAfter`).
     */
    abilityForme?: string;
    healed?: number;
    /**
     * The bag item that sends the TARGET away once this strike is over (doc
     * 88 §8 EX-6c, `lowHpWarp`), by name. The resolver warps a body this game
     * moves; a teammate's mirror is only marked, and `ReplicatedHit.warp`
     * tells its owner. A shared Teleport (EX-6h) marks one with its own name.
     */
    warpedBy?: string;
    /**
     * The type the TARGET's own bag item turned it into on this hit (doc 88
     * §8 EX-6g, `typeShiftResist`). The body here has it already;
     * `ReplicatedHit.typeShift` tells a player's other copies.
     */
    typeShift?: ExclusiveType;
    /**
     * Statuses this resolution took OFF the target (a Heal Bell, Refresh,
     * Healing Wish): `ReplicatedHit.cured` on the wire, removed on every copy
     * before `statusApplied` lands.
     */
    cured?: string[];
    /** The TARGET's stocks once this landed, when it stored one (Stockpile). */
    stockpile?: number;
    /** This gave the TARGET a Grudge for the floor (the move Grudge). */
    grudge?: true;
    /**
     * This target's place in its strike's order, 0-based (doc 07 §3.5): an
     * area move resolves its targets one at a time, and playback staggers
     * each hit by `aoeHitStaggerMs(hitIndex)`. Absent on a result that is
     * not one of a strike's targets (a charge turn, a whiff at nothing, the
     * moves `resolveStrike` branches by name).
     */
    hitIndex?: number;
}

/**
 * Did this result LAND on its target: damage, a status that took, or a
 * stage that moved? A miss, a guard, a no-effect hit, an absorbed one, a
 * status that did not take all did not (the regular-only EXP ledger,
 * `regular-only-exp.ts`).
 */
export function landedOnTarget(result: CombatResult): boolean {
    if (!result.hit) return false;
    if (result.damage > 0) return true;
    if ((result.statusApplied?.length ?? 0) > 0) return true;
    return Object.values(result.boostDeltas ?? {}).some(delta => delta !== 0);
}
