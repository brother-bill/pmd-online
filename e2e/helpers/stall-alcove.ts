import { appendFileSync } from 'node:fs';
import { expect, test } from '@playwright/test';
import type { Page } from '@playwright/test';
import { leanInto, requirePlayerPos, walkTo } from './walk';
import type { Point } from './walk';

/**
 * The alcove in front of the square's north-west stall, where both Kecleon
 * brothers keep shop — and the one way into it that does not depend on how
 * fast the box is.
 *
 * On square v5 (every player's square since 2026-10-23; the live contract's
 * colliders): the counter's bottom edge is y 264, the two posts either side
 * of the mouth are x 264–272 and 312–320 from y 272, and the fences carry
 * them down to the road at y 296 (x 120–272 west, 312–336 east). So a 16px
 * feet box stands in it with its sprite at x 280–304 and y under 296, and
 * the road below is the only way in. (5327.png's alcove, the fallback
 * square's, had the same mouth: x 280–304, y 296.)
 *
 * Those two numbers are why this cannot be a `walkTo` to a point inside it,
 * which is what `kecleon-brothers` and `large-sprite-reach` did until the
 * 2026-09-22 deploy. `walkTo` arrives "within one measured step", and a step
 * is one rendered frame of walking: 40px on a runner at 4fps. That band is
 * wider than the alcove, so the walk could return standing below the mouth,
 * the lean west slide off down the road, and the walker park far from Kecleon.
 *
 * What CAN place the walker is the walls, the way the lean onto each brother
 * already does. Arcade separates the axes, so holding Up+Left from the road
 * south-east of the mouth slides along the east fence's bottom edge until
 * the body clears it, goes up the alcove, and stops in its north-west
 * corner against the counter and the west post. The walker gets there on a
 * 60fps box and on a 4fps one, from anywhere on the stretch of road below.
 */

/**
 * The stretch of road the Up+Left lean funnels in from: below the mouth and
 * the fences (they end at y 296, and the road is clear to y 344, so the
 * sprite is at y 296–328) and no further east than the east fence's end
 * (x 336 — past it, the lean goes up beside the mailbox instead).
 */
const FUNNEL = { xMin: 280, xMax: 336, yMin: 296, yMax: 328 } as const;

/**
 * The middle of `FUNNEL`, for a walker that starts outside it — so a leg
 * that lands one 40px step off it still funnels in.
 */
export const ALCOVE_APPROACH: Point = { x: 308, y: 312 };

/** Sprite x the feet box fits at inside the alcove, and the road's edge. */
export const ALCOVE_X = { min: 280, max: 304 } as const;
export const ALCOVE_MOUTH_Y = 296;

/**
 * Walk from wherever the walker is to the alcove's north-west corner, and
 * return where it parked. Throws — naming the lean — when the walls did not
 * take it in, rather than handing a spec a walker on the road.
 */
export async function enterStallAlcove(page: Page): Promise<Point> {
    // Only walked when it is needed. A short `walkTo` leg is the one shape of
    // walk a 4fps box cannot do: its bursts are shorter than a frame, and a
    // key that goes down and up between two frames is never seen as down.
    await page.evaluate(() => (window as any).__pmdTestApi.traceWalkerStart());
    const start = await requirePlayerPos(page, 'the Kecleon stall alcove');
    const onFunnel =
        start.x >= FUNNEL.xMin &&
        start.x <= FUNNEL.xMax &&
        start.y >= FUNNEL.yMin &&
        start.y <= FUNNEL.yMax;
    if (!onFunnel) await walkTo(page, ALCOVE_APPROACH, 'the road below the Kecleon stall', 24);
    const at = await leanInto(page, ['ArrowUp', 'ArrowLeft'], 'up into the Kecleon stall alcove');
    const trace: WalkerTraceRow[] = await page.evaluate(() => (window as any).__pmdTestApi.traceWalkerStop());
    const inside =
        at.x >= ALCOVE_X.min && at.x <= ALCOVE_X.max && at.y < ALCOVE_MOUTH_Y;
    if (!inside || process.env['PMD_E2E_WALKER_TRACE']) {
        await test.info().attach('walker-trace.json', { body: JSON.stringify(trace), contentType: 'application/json' });
        const line = `[stall-alcove] ${inside ? 'inside' : 'OUTSIDE'} ${traceSummary(trace)}`;
        console.log(line);
        // A path collects every run's line, passing ones too, which the line
        // reporter only prints for a failure: a measuring loop reads it.
        const traceTo = process.env['PMD_E2E_WALKER_TRACE'];
        if (traceTo?.includes('/')) appendFileSync(traceTo, `${line}\n`);
    }
    // Said in the failure, with the walk's per-step trace attached
    // (`walker-trace.json`, and a summary on the console), because the walk
    // the sprite shows is only its two ends. The nightly of 2026-11-26 (run
    // 45897384232) parked the walker at (8,0), the world's corner: the trace
    // showed the body under its sprite throughout and the collider attached,
    // and the walker sliding 55px a frame along the fences' bottom edge,
    // straight past the alcove's 24px mouth, because Arcade zeroed its
    // upward velocity at the first of a slow frame's many steps
    // (`HubWorldPlayer.restoreWalledVelocity` is the fix).
    const collision = inside
        ? null
        : await page.evaluate(() => (window as any).__pmdTestApi.walkerCollision());
    expect(
        inside,
        `the walker is inside the stall alcove — parked at (${at.x},${at.y}), ` +
            `from (${start.x},${start.y}), collision ${JSON.stringify(collision)}`,
    ).toBe(
        true,
    );
    return at;
}

/** A row of `__pmdTestApi.traceWalkerStop()` (`walker-trace-hooks.ts`). */
interface WalkerTraceRow {
    k: 's' | 'p';
    f: number;
    sx: number;
    sy: number;
    bx: number;
    by: number;
    fw: number;
    dox: number;
    ox: number;
    anim: string;
    blk: string;
}

/**
 * The trace in one line: how many steps, and the first row whose body is
 * not under its sprite (`bx = sx - 8`, `by = sy` on every frame size) —
 * the evidence for or against a body that met the walls somewhere else.
 */
function traceSummary(trace: readonly WalkerTraceRow[]): string {
    // Postupdate rows only: a step row is read before Arcade writes the body
    // back to the sprite, so it is off by that step's own motion.
    const off = trace.find(r => r.k === 'p' && (Math.abs(r.bx - (r.sx - 8)) > 0.5 || Math.abs(r.by - r.sy) > 0.5));
    const show = (r: WalkerTraceRow | undefined) => (r ? JSON.stringify(r) : 'none');
    // The most physics steps one frame took: the regime the walk ran in. A
    // wall zeroing an axis at the first of many steps is what slid the walker
    // past the mouth, so a run is only evidence about that if this is high.
    let steps = 0;
    let maxSteps = 0;
    for (const r of trace) {
        if (r.k === 's') maxSteps = Math.max(maxSteps, ++steps);
        else steps = 0;
    }
    return `rows ${trace.length} · max steps in a frame ${maxSteps} · first ${show(trace[0])} · ` +
        `first body off its sprite ${show(off)} · last ${show(trace.at(-1))}`;
}
