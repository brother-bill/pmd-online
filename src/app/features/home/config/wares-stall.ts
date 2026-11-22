import type { ColliderSpec, MapPoint, MapRect } from '../../../core/scenes/district-kit/district-map';
import { isCampId } from '../../../shared/config/terrain-registry';
import type { CampId, TerrainId } from '../../../shared/config/terrain-registry';

/**
 * Sudowoodo's Wares on the player's own base (owner playtest 2026-11-21:
 * "can we move sudowoodo from the plaza to the player's own base camp?
 * somewhere that has space outside the players base (the west road area).
 * a 3d stand and sudowoodo standing behind.").
 *
 * The shop is the one the square's `wareshop` row opened since 2026-10-13
 * (every shelf, the stock, the prices, Change of Ground, the Friend Areas),
 * so only WHERE it stands changes: off the square and onto each camp, on
 * the ground the west road arrives on, outside the yard.
 *
 * ## The stall's shape
 *
 * Every offset below is the square's stall as square v5's contract stood it
 * (`square-v5.json`, 2026-10-23): Sudowoodo at (856,454), the stall's back
 * sheet at (829,422) with its foot on 449, its counter at (831,448) with its
 * foot on 472, the collider [832,440,48,32] and the walk-up spot in front at
 * (856,480). Moved to the keeper's own point, so a camp row is one point.
 * The keeper stands INSIDE the collider, between the back and the counter,
 * and is served from the ground in front of it, as every counter keeper in
 * town is.
 *
 * ## Where it stands
 *
 * `WARES_STALLS` is one point per camp, picked against each map's shipped
 * collision (the `emit:map-obstacles` fixtures) by flooding from the arrival
 * spawn, with the house's foot box in (`campSolidBoxes`): the stall's box is
 * clear of the map's colliders, the house, the road home and the spawn, at
 * least one walk-up radius from every other walk-up (the door, the road
 * sign, the pond, the friend-plot signs, the ground pickups), the ground in
 * front of the counter is standable and offers the Wares, every other
 * walk-up is still reachable and offered for the roster's largest and
 * smallest walkers, and the way home stays open.
 * `wares-stall-reach.spec.ts` holds every row to those rules.
 *
 * Clear of every yard a base can have on five camps: each tier's own and
 * every bought yard upgrade up to the 15×15 (`YARD_PLOTS`, #4606). Two are
 * exceptions, both decided against the shipped maps on 2026-11-22:
 *
 * - **Spring**: its meadow IS its 13×13 and 15×15 yards (the pond's bank
 *   above, the trees either side, and the arrival strip above the meadow
 *   about 40 px deep and holding the road sign and the friend-plot signs).
 *   Its stall stands in the meadow's north-west corner, clear of the default
 *   7×7, the 9×9 and the 13×9 strip, and the yard's cells under it are
 *   refused to the editor at the sizes that reach it
 *   (`PlotScene.refreshYardGeometry`), as the camp's own campfire's are.
 * - **Garden**: its only ground outside every yard is the arrival clearing,
 *   which already holds the road sign and three friend-plot signs, so its
 *   stall stands 24 px or more from them rather than a whole walk-up radius;
 *   each of them is still offered from somewhere a walker stands.
 */
export const WARES_STALLS: Readonly<Record<CampId, MapPoint>> = {
    // South of the yard, left of the road sign, facing the clearing's mouth.
    forest: { x: 284, y: 404 },
    // On the grass below the cliff road, where it arrives, beside the way home.
    cliff: { x: 736, y: 248 },
    // On the stone ring east of the yard, above the arrival.
    cavestop: { x: 380, y: 264 },
    // Under the ice spires north of the arrival.
    snow: { x: 424, y: 136 },
    // On the grass above the sandy path west of the yard, facing it, by the river.
    canyon: { x: 700, y: 196 },
    // The meadow's north-west corner, under the arrival strip (see above:
    // inside its 13×13 and 15×15 yards only).
    spring: { x: 216, y: 360 },
    // In the arrival clearing, west of the spawn (see above: its signs crowd it).
    garden: { x: 184, y: 228 },
};

/** One sheet of the stall's art: where its top-left sits off the keeper's feet, and the row its own foot stands on. */
export interface WaresStallPiece {
    /** CDN-relative. */
    readonly image: string;
    readonly dx: number;
    readonly dy: number;
    /** The sheet's foot row, off the keeper's feet: what it sorts against a walker by. */
    readonly footDy: number;
}

/** The square's stall art: its awning and posts behind the keeper, its counter in front. */
export const WARES_STALL_ART = {
    back: { image: 'feature/hub-world/square-v5/objects/stall-back.png', dx: -27, dy: -32, footDy: -5 },
    counter: { image: 'feature/hub-world/square-v5/objects/stall-counter.png', dx: -25, dy: -6, footDy: 18 },
} as const satisfies Record<string, WaresStallPiece>;

/** The stall's solid box, off the keeper's feet: the keeper inside it, its bottom on the counter's foot row. */
export const WARES_STALL_BOX = { dx: -24, dy: -14, w: 48, h: 32 } as const;

/** The walk-up spot in front of the counter, this far below the keeper's feet. */
export const WARES_STALL_APPROACH_DY = 26;

/** The keeper: Sudowoodo, as the square's row named him (`npcId` 0185). */
export const WARES_KEEPER = { species: 'Sudowoodo', id: 'wares-keeper' } as const;

/**
 * The stand's model (`MODEL_REGISTRY`), generated by the operator (Tripo,
 * 2026-11-22): a low open counter with pots, seed sacks and saplings on top,
 * and two tall poles holding leaf pennants and a hanging leaf sign; no roof
 * and nothing behind the counter. Its front faces +Z, the camp's open front,
 * so Sudowoodo, standing directly behind it (north, -Z), faces the camera
 * over the counter as the 2D keeper does over his.
 */
export const WARES_STALL_MODEL = 'sudowoodo_stand';

/**
 * Where the model's middle stands, this many px below the keeper's feet: the
 * file is a quarter as deep as it is wide (13 px at its row's size), so its
 * back stands about 5 px in front of Sudowoodo's feet and its front on the
 * counter's foot row, where the 2D counter's is.
 */
export const WARES_STALL_MODEL_DY = 11;

/** Where a terrain's stall stands, or null: only a camp a base stands on carries one. */
export function waresStallFor(terrain: TerrainId): MapPoint | null {
    return isCampId(terrain) ? WARES_STALLS[terrain] : null;
}

/** The stall's solid box at `at`, in map px. */
export function waresStallBox(at: MapPoint): MapRect {
    return { x: at.x + WARES_STALL_BOX.dx, y: at.y + WARES_STALL_BOX.dy, w: WARES_STALL_BOX.w, h: WARES_STALL_BOX.h };
}

/** The stall's solid box at `at` as a map collider (the plot's static group, the floods). */
export function waresStallCollider(at: MapPoint): ColliderSpec & { kind: 'rect' } {
    return { kind: 'rect', ...waresStallBox(at) };
}

/** The walk-up spot in front of the counter at `at`, in map px. */
export function waresStallApproach(at: MapPoint): MapPoint {
    return { x: at.x, y: at.y + WARES_STALL_APPROACH_DY };
}
