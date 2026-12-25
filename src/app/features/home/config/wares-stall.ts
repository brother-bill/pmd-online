import type { ColliderSpec, MapPoint, MapRect } from '../../../core/scenes/district-kit/district-map';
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
 * front of the counter is standable and offers the Wares (never the road
 * home's prompt, which names the nearest way out), every other
 * walk-up is still reachable and offered for the roster's largest and
 * smallest walkers, and the way home stays open.
 * `wares-stall-reach.spec.ts` holds every row to those rules.
 *
 * Clear of every yard a base can have on four camps: each tier's own and
 * every bought yard upgrade the camp sells (`YARD_PLOTS` up to its own
 * limit, `campYardLimit`, #4606 and #6142: 19×19 on Forest, Snow, Cliff,
 * Canyon and Cave Stop, 17×17 on the Spring, 15×15 on the Garden). Canyon's
 * stall moved 16 px west for its 19×19, and Cave Stop's from the west wall
 * to below the yard's south-east corner (2026-12-13); the Forest's already
 * stood below its 19×19. Three are exceptions, decided against the shipped
 * maps on 2026-11-22, Cave Stop when the hut took the stall's place
 * (2026-12-25; it is 12 px deeper, and no spot there is clear of the 19×19):
 *
 * - **Spring**: its meadow IS its 13×13, 15×15 and 17×17 yards (the pool's
 *   wall above, the trees either side; since the 17×17, 2026-12-13, only the
 *   band under the wall, with the arrival point, the road home and the two
 *   pickups, stays off the yard, and the road sign stands past the wall).
 *   Its stall stands in the meadow's north-west corner, clear of the default
 *   7×7, the 9×9 and the 13×9 strip, and the yard's cells under it are
 *   refused to the editor at the sizes that reach it
 *   (`PlotScene.refreshYardGeometry`), as the camp's own campfire's are.
 * - **Garden**: its arrival clearing holds the road sign and three
 *   friend-plot signs, and the one spot there that keeps the walk-ups
 *   offered stands its corner on the road sign; below the yard the lawn's
 *   path is too narrow for a stall past the 15×15. So it stands on the path
 *   at the foot of the lawn, its top edge in the 15×15 yard's last row of
 *   cells (refused there, as on Spring), clear of every smaller yard.
 */
export const WARES_STALLS: Readonly<Record<CampId, MapPoint>> = {
    // South of the yard, left of the road sign, facing the clearing's mouth.
    forest: { x: 284, y: 404 },
    // On the grass below the cliff road, where it arrives, beside the way home.
    cliff: { x: 728, y: 240 },
    // On the stone ring below the yard's south-east corner, its back in the
    // 19×19 yard's last row only: the east side, between the yard and the
    // wall, is the road home's own ground, whose prompt would name the way
    // out at the door, and further south the door's front is in the wall.
    cavestop: { x: 344, y: 406 },
    // Under the ice spires north of the arrival.
    snow: { x: 424, y: 152 },
    // On the grass above the sandy path west of the yard, facing it, by the river:
    // its box's east edge on the 19×19 yard's west edge (#6142).
    canyon: { x: 684, y: 204 },
    // The meadow's north-west corner, under the arrival strip (see above:
    // inside its 13×13, 15×15 and 17×17 yards only).
    spring: { x: 216, y: 360 },
    // On the path at the foot of the lawn, just below the yard (see above:
    // its top edge is in the 15×15 yard's last row only).
    garden: { x: 214, y: 516 },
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

/**
 * The shop's solid box, off the keeper's feet: the keeper inside it, its
 * bottom on the counter's foot row. As deep as the packs' beach hut (owner
 * 2026-12-24, the small hut with a closed door): 46 px wide and 43 deep, its
 * door where the counter's front was. The old stall is shallower, and stands
 * inside the same box.
 */
export const WARES_STALL_BOX = { dx: -24, dy: -26, w: 48, h: 44 } as const;

/** The walk-up spot in front of the counter, this far below the keeper's feet. */
export const WARES_STALL_APPROACH_DY = 26;

/** The keeper: Sudowoodo, as the square's row named him (`npcId` 0185). */
export const WARES_KEEPER = { species: 'Sudowoodo', id: 'wares-keeper' } as const;

/**
 * Where the stand's model (`WARES_STALL_MODEL`, `camp-model-ids.ts`) stands,
 * its middle this many px below the keeper's feet: the
 * file is a quarter as deep as it is wide (13 px at its row's size), so its
 * back stands about 5 px in front of Sudowoodo's feet and its front on the
 * counter's foot row, where the 2D counter's is.
 */
export const WARES_STALL_MODEL_DY = 11;

/**
 * Half the stand model's depth, front to back, in map px at its row's size:
 * the file's counter runs the whole depth (z ±0.1257 of a 1.0-wide file,
 * measured off the CDN's desktop tier on 2026-11-23), times the row's 1.6,
 * is ±0.201 world units, ±6.4 px (`CAMP_3D.worldPerPx`), rounded up. So the
 * counter's back edge is `WARES_STALL_MODEL_DY - WARES_STALL_MODEL_HALF_DEPTH`
 * (4.5) px below the keeper's 2D point, and its front 17.5 px below.
 */
export const WARES_STALL_MODEL_HALF_DEPTH = 6.5;

/**
 * Where Sudowoodo stands in the 3D camp, this many px off his 2D point
 * (owner 2026-11-23: "sudowodoo needs to be further back, he is clipping
 * into his stall"): 12 px back (north, away from the camera).
 *
 * A billboard sorts as one upright plane through its feet nudged
 * `PMD_BILLBOARD_DEPTH_NUDGE` (0.35 world units, 11.2 px) towards the
 * camera. At his 2D point that plane stood 6.7 px INSIDE the counter, so
 * the counter's back half drew behind him and its front half over him: the
 * counter top cut through his body. Here his feet are 16.5 px behind the
 * counter's back edge, so the plane stands 5.3 px behind it at the most it
 * can reach, at every camera turn, and the whole counter draws over him.
 * Still inside the stall's solid box, so no walker
 * stands there. `wares-stall-3d.spec.ts` holds it.
 *
 * The 2D keeper keeps his point: the square's sheets were drawn around it.
 * With the packs on he is inside their hut, behind its door, and the camp
 * draws nobody outside.
 */
export const WARES_KEEPER_3D_OFFSET = { dx: 0, dy: -12 } as const;

/** The shop's prompt hangs over the packs' hut in 3D, world units over the ground: clear of its roof. */
export const WARES_PROMPT_LIFT_WORLD = 2.1;

/** Where a terrain's stall stands, or null: only a camp a base stands on carries one. */
export function waresStallFor(terrain: TerrainId): MapPoint | null {
    // By the table itself, not the terrain registry: this module stays
    // types-only, so the camp's 3D chunk (which reads the model id and its
    // offset) carries none of the registry (`camp-3d-chunk.spec.ts`).
    return terrain in WARES_STALLS ? WARES_STALLS[terrain] : null;
}

/** The stall's solid box at `at`, in map px. */
export function waresStallBox(at: MapPoint): MapRect {
    return { x: at.x + WARES_STALL_BOX.dx, y: at.y + WARES_STALL_BOX.dy, w: WARES_STALL_BOX.w, h: WARES_STALL_BOX.h };
}

/** The stall's solid box at `at` as a map collider (the plot's static group, the floods). */
export function waresStallCollider(at: MapPoint): ColliderSpec & { kind: 'rect' } {
    return { kind: 'rect', ...waresStallBox(at) };
}

/** Where the stand's model stands for a keeper at `at` (`PlotFacts.wares`), in map px. */
export function waresStandPoint(at: MapPoint): MapPoint {
    return { x: at.x, y: at.y + WARES_STALL_MODEL_DY };
}

/** Where Sudowoodo stands in the 3D camp for a keeper whose 2D point is `at`, in map px (`WARES_KEEPER_3D_OFFSET`). */
export function waresKeeper3dPoint(at: MapPoint): MapPoint {
    return { x: at.x + WARES_KEEPER_3D_OFFSET.dx, y: at.y + WARES_KEEPER_3D_OFFSET.dy };
}

/** The walk-up spot in front of the counter at `at`, in map px. */
export function waresStallApproach(at: MapPoint): MapPoint {
    return { x: at.x, y: at.y + WARES_STALL_APPROACH_DY };
}
