import type { DungeonEntity, EntityAction } from './entity-types';
import type { Direction8 } from '../../../../shared/types/grid';
import { readParkedCharge } from '../../../../shared/lib/parked-charge/parked-charge';
import { getMoveMechanics, isStoringMove } from '../../../../shared/lib/pokemon-data';

/**
 * The aim of a two-turn move (owner 2026-12-30, doc 83 §3.8): from the turn
 * it charges until its release, the body keeps the way the move was charged.
 * The one rule for the leader, a partner, a wild Pokémon, a boss and a
 * guest's leader, and for Bide's wait, which is the same charge.
 *
 * Every range is worked out from the body's FACING (`RangeResolver`), so the
 * aim is held by holding the body: nothing turns it while it charges, and the
 * release puts it back on its aim before it strikes.
 */

type ChargingBody = Pick<DungeonEntity, 'stats' | 'direction'>;

/** The way a body in the middle of a charge has to face, or null for any other body. */
export function heldAim(body: Pick<DungeonEntity, 'stats'>): Direction8 | null {
    return body.stats.charging?.direction ?? null;
}

/** Put a charging body back on its aim. True when it was facing another way. */
export function faceHeldAim(body: ChargingBody): boolean {
    const aim = heldAim(body);
    if (!aim || body.direction === aim) return false;
    body.direction = aim;
    return true;
}

/**
 * The release of a stored charge, or null when the body holds none: the
 * charge is spent, the body faces its aim, and the action fires that way.
 * PP-free (paid on the charge turn).
 */
export function takeChargedRelease(body: ChargingBody): EntityAction | null {
    const { charging } = body.stats;
    if (!charging) return null;
    faceHeldAim(body);
    body.stats.charging = undefined;
    return {
        type: 'attack',
        moveName: charging.moveName,
        direction: charging.direction,
        chargedRelease: true,
    };
}

/**
 * A charge lost with nothing going off, and what a Bide had stored with it
 * (owner 2026-12-30, as in Explorers of Sky, doc 83 §3.8). The body is back in
 * reach at once: where it hides is read off the charge (`hiddenPlaceOf`).
 * False when it held none. The PP the charge cost stays spent.
 */
export function dropCharge(body: Pick<DungeonEntity, 'stats'>): boolean {
    const { stats } = body;
    if (!stats.charging) return false;
    stats.charging = undefined;
    if (stats.lastDamageTaken?.bide !== undefined) {
        const { bide: _stored, ...memory } = stats.lastDamageTaken;
        stats.lastDamageTaken = memory;
    }
    return true;
}

/**
 * A resumed run's member gets back the charge it was parked in the middle of
 * (`parkedCharge`), facing the way it was aimed. A saved move that no longer
 * charges is dropped.
 */
export function restoreCharge(body: ChargingBody, saved: unknown): void {
    const charge = readParkedCharge(saved);
    if (!charge || !(getMoveMechanics(charge.move).charge || isStoringMove(charge.move))) return;
    body.stats.charging = { moveName: charge.move, direction: charge.aim };
    faceHeldAim(body);
}
