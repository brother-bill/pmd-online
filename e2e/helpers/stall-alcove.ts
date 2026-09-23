import { expect } from '@playwright/test';
import type { Page } from '@playwright/test';
import { leanInto, walkTo } from './walk';
import type { Point } from './walk';

/**
 * The alcove in front of the square's north-west stall, where both Kecleon
 * brothers keep shop — and the one way into it that does not depend on how
 * fast the box is.
 *
 * From `public/maps/square.json`'s obstacles: the counter's bottom edge is
 * y 264, the two side walls are x 264–272 and 312–328 from y 272 down to the
 * road at y 296. So a 16px feet box stands in it with its sprite at x 280–304
 * and y under 296, and the road below is the only way in.
 *
 * Those two numbers are why this cannot be a `walkTo` to a point inside it,
 * which is what `kecleon-brothers` and `large-sprite-reach` did until the
 * 2026-09-22 deploy. `walkTo` arrives "within one measured step", and a step
 * is one rendered frame of walking: 40px on a runner at 4fps. That band is
 * wider than the alcove, and the spec's own 24px tolerance already reached
 * the road at (293,296) — so the walk returned standing below the mouth, the
 * lean west slid off down the road, and the walker parked at (176,328), 138px
 * from Kecleon.
 *
 * What CAN place the walker is the walls, the way the lean onto each brother
 * already does. Arcade separates the axes, so holding Up+Left from the road
 * south-east of the mouth slides along the stall's bottom edge until the
 * body clears the east wall, goes up the alcove, and stops in its north-west
 * corner against the counter and the west wall. The walker gets there on a
 * 60fps box and on a 4fps one, from anywhere in the stretch of road below.
 */

/**
 * On the road, south-east of the mouth. Anywhere with the sprite at x 280–370
 * and y 296–328 funnels in; this is the middle of that, so a leg that lands
 * one 40px step off it still does.
 */
export const ALCOVE_APPROACH: Point = { x: 324, y: 312 };

/** Sprite x the feet box fits at inside the alcove, and the road's edge. */
export const ALCOVE_X = { min: 280, max: 304 } as const;
export const ALCOVE_MOUTH_Y = 296;

/**
 * Walk from wherever the walker is to the alcove's north-west corner, and
 * return where it parked. Throws — naming the lean — when the walls did not
 * take it in, rather than handing a spec a walker on the road.
 */
export async function enterStallAlcove(page: Page): Promise<Point> {
    await walkTo(page, ALCOVE_APPROACH, 'the road below the Kecleon stall', 24);
    const at = await leanInto(page, ['ArrowUp', 'ArrowLeft'], 'up into the Kecleon stall alcove');
    const inside =
        at.x >= ALCOVE_X.min && at.x <= ALCOVE_X.max && at.y < ALCOVE_MOUTH_Y;
    expect(inside, `the walker is inside the stall alcove — parked at (${at.x},${at.y})`).toBe(
        true,
    );
    return at;
}
