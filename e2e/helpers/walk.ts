import { expect } from '@playwright/test';
import type { Page } from '@playwright/test';

/**
 * Walking a map, for probes that must not call `openHubStation` (fleet/job-608).
 *
 * The reachability probes press arrow keys and watch `playerPos()` move,
 * because that is the bug class — a station whose dialog works perfectly and
 * which no route reaches. Both Landing specs grew their own copy of the walk;
 * this is the one copy, and the CI failure that forced it is in the rules
 * below.
 *
 * `singularity` run 34937103082 shard 3: both Landing specs red, the other
 * three shards green, and the shard took 24.5 minutes for 19 tests. The walk
 * itself was fine — the GAME was in slow motion (Phaser clamps its delta to
 * one 60fps frame while the window is unfocused, so a software renderer at
 * 7fps moved the walker 3px per 220ms burst instead of 35; fixed in
 * `shared/lib/time/game-clock.ts`). What made it cost twelve minutes rather
 * than one was here: an open-loop hold covers whatever it covers, and a walk
 * that is merely SLOW looks exactly like a walk that is working, so every leg
 * spent its full allowance and the test only died at a 240s timeout, twice
 * more on retry.
 *
 * So the rules a walk helper obeys:
 *
 * 1. Closed loop. Press, re-read the real position, aim the next burst at
 *    what is left — never "hold left for 750ms and hope".
 * 2. Bounded, in steps AND in wall time. A leg is 450px of beach; anything
 *    that has not covered it in `LEG_BUDGET_MS` is not going to.
 * 3. Fail FAST and fail LOUD: the trail, the clock, and who owns the input,
 *    in the error. "Stopped at (293,245)" alone cost this ticket a day.
 * 4. Confirmed waypoints only. `walkRoute` takes points a collider fixture
 *    has already proved standable (`district-station-reach.spec.ts` /
 *    `src/testing/station-reach.ts`) and asserts each one is REACHED before
 *    starting the next leg, so a failure names the leg that broke.
 * 5. A walk a spec then ASSERTS on ends inside an area, not near a point.
 *    `walkTo`'s arrival band grows with the box (rule below, `INPUT_STEP_PX`),
 *    so on a slow runner "arrived" can be a long way off — use `walkInside`,
 *    whose arrival test is the measured position against the area itself.
 */

// NOTE: page.evaluate callbacks serialize into the browser — reference the
// hook via window inside each callback, never via Node-scope helpers.

export interface Point {
    x: number;
    y: number;
}

/**
 * A rectangle of the map in sprite coordinates — what `playerPos()` reads, and
 * what a walk that is going to be asserted on has to end inside.
 *
 * Bounds are inclusive. The square's are in `src/testing/square-approaches.ts`,
 * where the unit suite pins them against the shipped collider layer.
 */
export interface Area {
    minX: number;
    maxX: number;
    minY: number;
    maxY: number;
}

/** Is the walker in `area`? Inclusive, like the area's own bounds. */
export function inside(area: Area, at: Point): boolean {
    return at.x >= area.minX && at.x <= area.maxX && at.y >= area.minY && at.y <= area.maxY;
}

/**
 * How long one leg may take before it is called stuck.
 *
 * The longest leg any Landing route walks is the beach, ~450px. At the walk
 * speed a software renderer actually manages (measured: 113px/s at 6fps, the
 * floor Phaser's own spike guard puts on the clock) that is 4s, and a leg is
 * a straight line — so 20s is five times the worst honest case and still
 * fails three times faster than one 60s scene wait.
 */
const LEG_BUDGET_MS = 20_000;

/** Bursts per leg, the same bound expressed in presses. */
const MAX_BURSTS = 40;

/** Bursts that may move under 1px before the route is called blocked. */
const STALL_BURSTS = 5;

/**
 * The shortest burst worth commanding. Not the shortest STEP — see
 * `INPUT_STEP_PX`.
 */
const MIN_BURST_MS = 20;

/**
 * How precisely a real key press can place the walker: about 32px, and NO
 * CALLER MAY ASSERT TIGHTER (job-608).
 *
 * A burst is `keyboard.down`, a wait, `keyboard.up` — and the key stays down
 * across the CDP round trip of that last call, which is latency no burst
 * length can undercut. On a 2-core runner that round trip is ~150ms, and
 * 150ms at the walker's 160px/s is 24px; measured 25–30px per minimal burst
 * on two pinned cores, against 4–8px on a 24-core box.
 *
 * So a leg asked to land within 10px of a point cannot converge on a slow
 * box: every burst overshoots and the walk oscillates across its own target
 * until the budget runs out. That is not a slow walk, it is an impossible
 * one, and the guild-grounds spec's ±10px alignment assert was failing two
 * runs in three on two cores for exactly this reason while passing on 24.
 *
 * `walkTo` therefore treats "within one measured step" as arrived, and specs
 * that need a tight position assert something the GEOMETRY guarantees — that
 * the walker threaded a 32px gap, say — rather than a number the input layer
 * cannot deliver.
 *
 * The band that buys that is a trap for the caller AFTER the walk, though.
 * The Kecleon brothers spec walked to the stall alcove with `tolerance: 24`
 * and then asserted 56px to a keeper: at 3fps the measured step is bigger than
 * that tolerance, so "arrived at the alcove" can be satisfied out on the open
 * road, where there is no wall to lean on and the assertion is meaningless.
 *
 * (That is NOT what reddened the 2026-09-15 deploy — the walker was inside the
 * alcove and walked THROUGH its wall, which is `keepCollidersSolid` in
 * `core/scenes/district/district-plumbing.ts`. Measured while fixing it: with
 * the collisions solid and the walk still ending on a tolerance, the same spec
 * entered at y=290, five px from the pocket's mouth. The band was the next
 * failure, not this one, and it would have been just as silent.)
 *
 * `walkInside` is the arrival test for a walk something is asserted about: an
 * area, tested against the position actually read back, which no amount of
 * latency can widen.
 */
export const INPUT_STEP_PX = 32;

/** `HubWorldPlayer.WALK_SPEED` — what a burst's length converts to px. */
const WALK_SPEED_PX_PER_S = 160;

/**
 * How close counts as arrived.
 *
 * 20px, not 8: a burst cannot be shorter than the CDP `keyboard.up` round
 * trip, so on a loaded box the walker's smallest possible step is ~25px and a
 * tighter band is a target it steps over in both directions forever. Callers
 * assert on the 56px walk-up radius, and approach points sit 30px out — so
 * 30 + 20 still clears it.
 */
const ARRIVED_PX = 20;

/**
 * Where the walker is, or null while it does not exist yet — the leader's
 * sheet is a CDN fetch, so a scene's key flips before its player does.
 */
export function playerPos(page: Page): Promise<Point | null> {
    return page.evaluate(() => (window as unknown as TestApiWindow).__pmdTestApi.playerPos());
}

/** …and the same, for a walk (or an assertion) that needs one to exist. */
export async function requirePlayerPos(page: Page, label: string): Promise<Point> {
    const at = await playerPos(page);
    if (!at) {
        throw new Error(`no walker to walk to ${label} with — ${await diagnostics(page)}`);
    }
    return at;
}

/** Who owns the arrow keys — `__pmdTestApi.walkerInput()`. */
interface WalkerInput {
    inputLocked: boolean;
    cutsceneActive: boolean;
    dialogBusy: boolean;
    departing: boolean;
    uiOpen: boolean;
}

interface TestApiWindow {
    __pmdTestApi: {
        playerPos(): Point | null;
        currentScene(): string | null;
        frameStats(): Record<string, unknown> | null;
        walkerInput(): WalkerInput | null;
        districtStations(): {
            stations: { key: string; x: number; y: number }[];
            prompt: string | null;
            promptReady: boolean;
        } | null;
    };
}

/**
 * The state a stuck walk needs to name its own cause: the clock (slow motion
 * moves the walker without blocking it), and who owns the arrow keys (a
 * cutscene freezes it while looking identical to a wall).
 */
async function diagnostics(page: Page): Promise<string> {
    const [clock, input, scene] = await Promise.all([
        page.evaluate(() => (window as unknown as TestApiWindow).__pmdTestApi.frameStats()),
        page.evaluate(() => (window as unknown as TestApiWindow).__pmdTestApi.walkerInput()),
        page.evaluate(() => (window as unknown as TestApiWindow).__pmdTestApi.currentScene()),
    ]);
    return `scene ${scene} · clock ${JSON.stringify(clock)} · input ${JSON.stringify(input)}`;
}

/**
 * Wait until the arrow keys are the player's — no cutscene, no dialog, no
 * fade-out mid-departure.
 *
 * The pond's own unlock scene plays on ARRIVAL at the Landing now, and Act 1's
 * plays on hub entry; both own the input while they run, and a probe that
 * presses into one stands still for as long as the lines take. Specs should
 * ALSO spend the beats they do not want (`markStoryBeat`) — this is the guard
 * for the ones they cannot know about, and it is what the pit spec (#606) had
 * to learn the hard way.
 */
export async function waitForPlayerControl(page: Page, timeout = 60_000): Promise<void> {
    await expect
        .poll(
            async () => {
                const input = await page.evaluate(() =>
                    (window as unknown as TestApiWindow).__pmdTestApi.walkerInput(),
                );
                return !!input && !input.inputLocked && !input.cutsceneActive && !input.uiOpen;
            },
            { message: 'the walker never got its input back (cutscene or dialog)', timeout },
        )
        .toBe(true);
}

/** What one walk is aiming at, and what counts as having got there. */
interface WalkPlan {
    /** Where the bursts are aimed. */
    target: Point;
    /**
     * Has the walk arrived? `stepPx` is the shortest step this box managed,
     * measured — an arrival test may use it (`walkTo`) or refuse to
     * (`walkInside`).
     */
    done(at: Point, stepPx: number): boolean;
    /** The walk's name, and what it was reaching for, both for the error. */
    label: string;
    goal: string;
}

/**
 * Walk to a point, in closed-loop bursts, and return where it got to.
 *
 * "Got to" is within `tolerance` OR within one measured step, whichever is
 * larger — see `INPUT_STEP_PX` for why it cannot be otherwise, and use
 * `walkInside` when what follows the walk is an assertion about where the
 * walker ended up.
 *
 * Throws with the trail, the clock and the input owner the moment the walk
 * stalls or runs out of budget — never silently returns short, because "it
 * returned somewhere" is what turns a broken route into a 60s scene wait.
 */
export async function walkTo(
    page: Page,
    target: Point,
    label: string,
    tolerance = ARRIVED_PX,
): Promise<Point> {
    return walkBursts(page, {
        target,
        done: (at, stepPx) =>
            Math.hypot(target.x - at.x, target.y - at.y) <= Math.max(tolerance, stepPx),
        label,
        goal: `${target.x},${target.y}`,
    });
}

/**
 * Walk until the walker is measurably INSIDE `area`, and return where it is.
 *
 * The difference from `walkTo` is the arrival test and nothing else: this one
 * is the position that was read back, tested against the area, so it cannot be
 * widened by a slow box the way a tolerance is (`INPUT_STEP_PX`). A spec that
 * is about to assert a tight position — which brother is nearest, that a
 * counter is in reach — walks with this one and asserts afterwards.
 *
 * The area has to be one a walk cannot overshoot, for the same reason the
 * tolerance has a floor: either the colliders close it (the Kecleon stall's
 * alcove, where the walls stop the walker wherever the burst was aimed) or it
 * is comfortably wider than a step. Aim this at a 12px circle of open ground
 * and it will oscillate until the budget runs out — which is still the right
 * failure, because the walk really did not get there.
 */
export async function walkInside(page: Page, area: Area, label: string): Promise<Point> {
    return walkBursts(page, {
        target: { x: (area.minX + area.maxX) / 2, y: (area.minY + area.maxY) / 2 },
        done: at => inside(area, at),
        label,
        goal: `x ${area.minX}…${area.maxX}, y ${area.minY}…${area.maxY}`,
    });
}

/** The closed loop both walks run: press, re-read, re-aim, bounded. */
async function walkBursts(page: Page, plan: WalkPlan): Promise<Point> {
    const { target, label } = plan;
    const trail: string[] = [];
    const deadline = Date.now() + LEG_BUDGET_MS;
    let last = await requirePlayerPos(page, label);
    let stalled = 0;
    /** Measured px per commanded ms — starts at the walker's nominal speed. */
    let pxPerMs = WALK_SPEED_PX_PER_S / 1000;
    /**
     * …and how far the SHORTEST possible burst actually moved, measured on
     * this box rather than assumed (see `INPUT_STEP_PX`). A leg cannot land
     * closer to its target than this, so it is the floor under `tolerance`.
     */
    let stepPx = 0;

    const give = async (why: string, at: Point) => {
        throw new Error(
            `${why} walking to ${label} (${plan.goal}); at (${at.x},${at.y}) — ` +
                `trail ${trail.slice(-12).join(' → ')} — ${await diagnostics(page)}`,
        );
    };

    for (let step = 0; step < MAX_BURSTS; step++) {
        const at = await requirePlayerPos(page, label);
        trail.push(`(${at.x},${at.y})`);
        const dx = target.x - at.x;
        const dy = target.y - at.y;
        // Arrived — for `walkTo` that means within one key press of the point,
        // because asking for better than the input layer's own granularity is
        // asking the walk to oscillate until it times out; for `walkInside` it
        // means inside the area, measured.
        if (plan.done(at, stepPx)) return at;
        if (Date.now() > deadline) await give('out of time', at);

        // Not moving at all for several bursts means something is in the way.
        stalled = Math.hypot(at.x - last.x, at.y - last.y) < 1 ? stalled + 1 : 0;
        if (stalled >= STALL_BURSTS) await give('stalled', at);
        last = at;

        // Per-axis dead zone well under the radial tolerance: at 4px each axis
        // can still be inside its own dead zone while the diagonal is outside
        // `tolerance`, and then no key gets pressed and the walk "stalls" on
        // open ground.
        const keys: string[] = [];
        if (Math.abs(dx) > 3) keys.push(dx > 0 ? 'ArrowRight' : 'ArrowLeft');
        if (Math.abs(dy) > 3) keys.push(dy > 0 ? 'ArrowDown' : 'ArrowUp');

        // Aim the burst at the remaining distance — but at the rate the walker
        // MEASURABLY moves at, not at its nominal 160px/s. A burst is
        // `keyboard.down`, a wait, `keyboard.up`, and the key stays down across
        // the CDP round trip on that last call: on a loaded box that is another
        // ~200ms of walking, so a burst commanded for 30px travels 60 and the
        // walk oscillates across its own target instead of converging.
        // Dividing by what the last burst actually achieved folds the latency
        // in and the steps shrink as they should.
        const burst = Math.min(220, Math.max(MIN_BURST_MS, Math.hypot(dx, dy) / pxPerMs));
        const from = at;
        try {
            for (const key of keys) await page.keyboard.down(key);
            await page.waitForTimeout(burst);
        } finally {
            // A leg that throws must not leave a key held into the next one.
            for (const key of keys) await page.keyboard.up(key);
        }
        await page.waitForTimeout(50);
        const to = await requirePlayerPos(page, label);
        const moved = Math.hypot(to.x - from.x, to.y - from.y);
        // Only learn from a burst that actually moved: a burst spent against a
        // collider would teach the walk that it is infinitely slow.
        if (moved > 4) pxPerMs = moved / burst;
        // The floor is learned only from bursts commanded AT the floor: those
        // are the ones whose distance is all latency, which is the quantity
        // `tolerance` cannot go under. A burst cut short by a collider is not
        // evidence about latency, and letting it in here would teach the walk
        // that it can place the player within 2px of anything.
        if (burst <= MIN_BURST_MS + 5 && moved > 1) {
            stepPx = stepPx ? Math.min(stepPx, moved) : moved;
        }
    }
    await give('never arrived', await requirePlayerPos(page, label));
    throw new Error('unreachable'); // `give` always throws; this is for TS
}

/** A leg of a route: a point a collider fixture says is standable, and its name. */
export interface Leg {
    point: Point;
    label: string;
    /** Looser for a staging waypoint nothing is asserted about. */
    tolerance?: number;
}

/**
 * Walk a route of confirmed waypoints, asserting each is reached before the
 * next leg starts. Returns where the last leg ended.
 *
 * Legs rather than one call per target so a failure names the leg: "around the
 * plinth" reads very differently from "the end of the pier", and the bend in
 * the beach path exists precisely because the straight line is blocked.
 */
export async function walkRoute(page: Page, legs: readonly Leg[]): Promise<Point> {
    let at = await requirePlayerPos(page, legs[0]?.label ?? 'nowhere');
    for (const leg of legs) {
        at = await walkTo(page, leg.point, leg.label, leg.tolerance ?? ARRIVED_PX);
    }
    return at;
}

/**
 * Hold a direction until the scene changes — the walked-INTO-it road handoff.
 *
 * `maybeDepart` wants input INTENT plus a moving body, so the key has to stay
 * down across the transition; what it must NOT do is stay down for 60s while
 * nothing happens. Bounded, and it reports the clock and the last position on
 * the way out.
 */
export async function walkIntoExit(
    page: Page,
    key: string,
    sceneKey: string,
    timeout = 30_000,
): Promise<void> {
    await page.keyboard.down(key);
    try {
        await page.waitForFunction(
            expected => (window as unknown as TestApiWindow).__pmdTestApi.currentScene() === expected,
            sceneKey,
            { timeout },
        );
    } catch {
        const at = await playerPos(page).catch(() => null);
        throw new Error(
            `holding ${key} never reached ${sceneKey}; last at ` +
                `(${at?.x},${at?.y}) — ${await diagnostics(page)}`,
        );
    } finally {
        await page.keyboard.up(key);
    }
}
