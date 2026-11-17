import type { MapPoint } from '../../../../core/scenes/district-kit/district-map';
import { WALKER_BODY_PX } from '../../../../shared/class/walker-body';

/**
 * Trading places with a station keeper (owner, 2026-09-20: "You should be
 * able to switch spots with a kecleon shopkeeper").
 *
 * ## What this is NOT fixing
 *
 * It is not clearing a blocked path, because no keeper has ever blocked one.
 * Measured against the shipped collision layers: the only solid things on an
 * outdoor map are the map's own `obstacles` objects (`buildColliders`) and
 * the world bounds, and the only body in the scene is the walker's own 16×16
 * (`HubWorldPlayer`). A keeper is a sprite and a shadow — `createStation`
 * gives it no body — so walking into one has always succeeded, silently,
 * straight through them.
 *
 * The two Kecleon brothers cannot take part at all, and that is worth
 * writing down because it is the case that prompted this: their standing
 * points (280,237) and (304,237) are INSIDE the square's obstacle layer, 28px
 * behind a counter the player is served across. Their tile is wall. What
 * stops you walking "past" a Kecleon is the stall, and no swap can move a
 * player onto a spot the map does not let them stand on —
 * `hub-station-reach.spec.ts` refuses the flag on any keeper whose post is
 * not standable ground.
 *
 * ## What it IS fixing
 *
 * A keeper standing on ground the player walks over is something the player
 * walks THROUGH, which is its own bug. Pushing into one now trades the two
 * places instead: you end up where they stood, they end up where you came
 * from, both stepping past each other over `keeperSwapMs`.
 *
 * ## The invariant
 *
 * The exchange is a single swap of two DISTINCT positions, computed here and
 * applied in one statement by the caller before either sprite moves — so the
 * two are never on one spot, not even for a frame (the hub's answer to the
 * dungeon's one-entity-per-tile rule, which `EntityGrid` enforces where there
 * is a grid to enforce it on). `keeperSwapTargets` refuses a pair that is
 * already coincident rather than producing a no-op swap that would look like
 * one body absorbing the other.
 *
 * Free of Phaser and of Angular on purpose: `district.scene.spec.ts` drives
 * every rule below with plain numbers.
 */

/**
 * The walker's Arcade body: `WALKER_BODY_PX` square, wherever its frame size
 * puts it (`shared/class/walker-body.ts`). A keeper is measured with the same
 * footprint rather than its own sprite size, for the reason `WALKER_FEET_DY`
 * gives: PMD frame sizes differ per species AND per animation, so a measured
 * footprint would make "am I touching them" depend on which frame a keeper's
 * idle was showing.
 */
export const SWAP_BODY_PX = WALKER_BODY_PX;

/** One thing standing on an outdoor map, for the purposes of a swap. */
export interface SwapCandidate {
    /** Station key — what the caller re-anchors when the keeper moves. */
    key: string;
    /** The keeper's current standing point (a sprite position). */
    point: MapPoint;
}

/** Where the two go. Both fields are fresh objects; neither aliases an input. */
export interface KeeperSwap {
    key: string;
    /** The walker's destination — the keeper's post. */
    walkerTo: MapPoint;
    /** The keeper's destination — where the walker pushed in from. */
    keeperTo: MapPoint;
}

/** Do two 16×16 footprints centred on these sprite positions overlap? */
export function swapBodiesOverlap(a: MapPoint, b: MapPoint, size = SWAP_BODY_PX): boolean {
    return Math.abs(a.x - b.x) < size && Math.abs(a.y - b.y) < size;
}

/**
 * Is the walker PUSHING into this keeper, or merely passing by them?
 *
 * The test is the cosine between the walker's own velocity and the direction
 * to the keeper, which is the one formulation that works for all three input
 * devices at once: hub movement is analog (`padVector`), so a touch stick at
 * quarter tilt and an arrow key held flat have the same heading and different
 * speeds, and anything keyed off distance-per-frame would fire for one and
 * not the other.
 *
 * A walker standing still never swaps — you have to walk into somebody.
 */
export function pushingIntoKeeper(
    walker: MapPoint,
    velocity: { x: number; y: number },
    keeper: MapPoint,
    minDot: number,
): boolean {
    const speed = Math.hypot(velocity.x, velocity.y);
    if (speed === 0) return false;
    const dx = keeper.x - walker.x;
    const dy = keeper.y - walker.y;
    const reach = Math.hypot(dx, dy);
    // Already dead centre on them: there is no direction left to push in, and
    // a swap from here would be a teleport rather than a step past. The
    // overlap test below is what stops this being reachable in practice.
    if (reach === 0) return false;
    return (velocity.x * dx + velocity.y * dy) / (speed * reach) >= minDot;
}

/**
 * The exchange itself: two distinct positions, swapped.
 *
 * Null for a coincident pair — see this module's header. Returning a pair
 * rather than mutating is what lets the caller apply both in one statement.
 */
export function keeperSwapTargets(
    walker: MapPoint,
    keeper: MapPoint,
    key = '',
): KeeperSwap | null {
    if (walker.x === keeper.x && walker.y === keeper.y) return null;
    return {
        key,
        walkerTo: { x: keeper.x, y: keeper.y },
        keeperTo: { x: walker.x, y: walker.y },
    };
}

/**
 * Which keeper — if any — this frame's movement should trade places with.
 *
 * The NEAREST eligible one wins, for the same reason the walk-up prompt
 * picks the nearest station: the square's north-west stall stands two
 * keepers 24px apart, and "whichever was declared first" is not an answer a
 * player can predict from where they are standing.
 */
export function resolveKeeperSwap(
    walker: MapPoint,
    velocity: { x: number; y: number },
    candidates: readonly SwapCandidate[],
    minDot: number,
): KeeperSwap | null {
    let best: SwapCandidate | undefined;
    let bestDistance = Infinity;
    for (const candidate of candidates) {
        if (!swapBodiesOverlap(walker, candidate.point)) continue;
        if (!pushingIntoKeeper(walker, velocity, candidate.point, minDot)) continue;
        const distance = Math.hypot(candidate.point.x - walker.x, candidate.point.y - walker.y);
        if (distance < bestDistance) {
            bestDistance = distance;
            best = candidate;
        }
    }
    if (!best) return null;
    return keeperSwapTargets(walker, best.point, best.key);
}
