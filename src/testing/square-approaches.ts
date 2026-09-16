/**
 * The bits of Pokémon Square a WALK has to end inside, in sprite coordinates.
 *
 * An e2e probe cannot place the walker precisely — a burst is `keyboard.down`,
 * a wait, `keyboard.up`, and the key stays down across the CDP round trip, so
 * on a loaded runner the smallest possible step is 25–30px and at 3fps it is
 * more (`e2e/helpers/walk.ts`, `INPUT_STEP_PX`). What a probe CAN do is end a
 * walk somewhere the colliders bound, and then assert.
 *
 * So these are areas, not points, and each one is a place the map itself
 * closes: walk until `playerPos()` is measurably inside one (`walkInside`) and
 * the assertions that follow are about geometry rather than about how loaded
 * the box was. `hub-station-reach.spec.ts` pins every one of them against the
 * shipped collider layer (`fixtures/hub-obstacles.json`), so a re-cut map that
 * moves a wall fails there — in the unit suite, in seconds — instead of in the
 * deploy-time e2e leg that used to find it.
 *
 * Sprite coordinates, like `playerPos()`: the Arcade body is 16×16 centred at
 * (x, y + 8). Bounds are inclusive.
 */
export interface MapArea {
    minX: number;
    maxX: number;
    minY: number;
    maxY: number;
}

/**
 * The alcove in front of the Kecleon brothers' stall — the pocket the two
 * keepers are served across (doc 32 §3, owner playtest 2026-09-15).
 *
 * The standable floor of it is sprite x 280…303, y 264…295: brickwork at
 * x 264–272 to the west, x 312–328 to the east, the counter above, and the
 * south road its only mouth. This area is that floor with a few px of slack on
 * the three walled sides — slack costs nothing, because no OTHER standable
 * ground on the map lies inside it, which is what makes "inside this area" and
 * "in the alcove" the same statement (asserted).
 *
 * Two rows of the pocket are deliberately left out. `y` stops at 292 rather
 * than 295 because the west wall is 280 and the shop keeper stands at (280,
 * 237): a lean from row 293 parks the walker 56px away, which is the walk-up
 * radius itself. A walk that ends on those rows has reached the alcove and
 * still cannot prove anything about who is nearest, so it is not "arrived".
 */
export const KECLEON_ALCOVE: MapArea = { minX: 276, maxX: 307, minY: 256, maxY: 292 };

/**
 * The strip of road in front of Chansey's counter, inside her walk-up radius.
 *
 * Her register anchor is (773,260) and the counter she stands behind is a
 * collider spanning x 744–800 down to y 288 — so this is the ground on the
 * player's side of it, bounded above by the counter and cut to what is within
 * `BALANCE.walkUpPromptRadiusPx` of the anchor from every corner (asserted).
 */
export const REGISTER_FRONT: MapArea = { minX: 745, maxX: 795, minY: 284, maxY: 300 };
