import { sanitizeBaseTerrain, terrainFor } from '../../../shared/config/terrain-registry';
import type { TerrainDef } from '../../../shared/config/terrain-registry';
import type { HomeSnapshot } from '../../../shared/lib/home-snapshot/home-snapshot';

/**
 * WHOSE camp is on screen (doc 33 §3, W5a).
 *
 * A visitor stands on the HOST's ground, clamped to this build's registry
 * like every other field of their snapshot; at home it is our own pick. That
 * is what makes visiting a base mean anything now that a base is a place
 * rather than a layout.
 *
 * The host's ground is clamped again here, not only in the snapshot
 * sanitiser: this decides which MAP the plot loads, and a host whose save
 * still names a home zone (a base picked before 2026-11-05) must land on the
 * camp nearest it, never on the zone and never on nothing.
 */
export function visitGround(
    snapshot: Pick<HomeSnapshot, 'terrain'> | null,
    own: TerrainDef,
): TerrainDef {
    return snapshot ? terrainFor(sanitizeBaseTerrain(snapshot.terrain)) : own;
}

/**
 * What a request to put the right ground on screen should do.
 *
 * - `stay`: the camp on screen is already the one wanted, and the stage that
 *   drew it is still the visit's own.
 * - `restart`: queue ONE scene restart onto the wanted camp — or onto the
 *   same camp, when the stage on screen was retired mid-flight by the visit
 *   being begun or ended (`PlotScene.stageRetired`): nothing else will ever
 *   finish that stage.
 * - `leaving`: a restart (or a room handoff) is already queued. Do not
 *   queue another. Phaser runs `restart` as a queued stop and start, and the
 *   first start resets the scene's per-visit state. So a second stop in the
 *   same frame reads as leaving the plot, and `onShutdown` ends the visit:
 *   the scene comes back up on our OWN ground.
 * - `held`: a visit being begun or ended owns this move, and it restages
 *   after its own fade. A restart under that fade destroys the camera the
 *   visit is waiting on, and the visit never finishes.
 *
 * Everything but `stay` means the same thing to a caller: do not draw on the
 * ground on screen, because it is the wrong ground.
 */
export type GroundMove = 'stay' | 'restart' | 'leaving' | 'held';

export function groundMove(state: {
    /** The camp the scene staged. */
    onScreen: string;
    /** The camp `visitGround` says should be on screen. */
    wanted: string;
    /** A restart or a room handoff is already queued. */
    leaving: boolean;
    /** A visit transition is in flight and the caller is not that visit. */
    heldByVisit: boolean;
    /** The stage on screen was still in flight when its visit owner changed. */
    retired?: boolean;
}): GroundMove {
    if (state.leaving) return 'leaving';
    if (state.wanted === state.onScreen && !state.retired) return 'stay';
    return state.heldByVisit ? 'held' : 'restart';
}
