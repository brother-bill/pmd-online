import { test, expect } from '@playwright/test';
import type { Page } from '@playwright/test';
import {
    INPUT_STEP_PX,
    playerPos,
    waitForPlayerControl,
    walkIntoExit,
    walkRoute,
    walkTo,
} from '../helpers/walk';
import { APP_URL } from '../helpers/app-url';

/**
 * The north road goes both ways, and the dojo is up it (doc 32 §2–§4, H2).
 *
 * The unit specs cover the numbers — every Guild Grounds station is walkable
 * from `spawn-south`, none of them closer than 64px, the descriptor mounts the
 * right painting. What they cannot cover is the four things that only exist
 * while the game is running:
 *
 * 1. the square's north road actually fires (an `Exits` rect on a band of the
 *    painting that was decorative for two years, with a walked-INTO-it intent
 *    check that a rebase could quietly drop);
 * 2. the district comes up at all — a scene whose map, stations, 29 NPCs and
 *    48 decorations all load off the CDN;
 * 3. a station that MOVED still opens, gate and all. The dojo is the one with
 *    a Gate, so it is the one worth walking to;
 * 4. the way home lands at `spawn-north` rather than cold-starting the player
 *    in the middle of the square.
 *
 * Deliberately a WALK in both directions, not `openRoad()`. The hook exists
 * (and `plot-round-trip` uses it for the outbound leg, where the road itself
 * was already covered), but this road is new on both ends: "held up against
 * the rect with intent" is exactly the rule that passes every unit assertion
 * and still ships broken.
 *
 * Canvas + CDN test, so it skips itself when the asset host is unreachable,
 * like the rest of the canvas suite.
 *
 * Every leg goes through `helpers/walk.ts`, which is this spec's own `approach`
 * with the bounds job-608 had to add after the two Landing specs — same walk,
 * one copy, and a leg that cannot be walked now says so in twenty seconds with
 * the trail and the game clock rather than timing out at 240s three times.
 */

// NOTE: page.evaluate callbacks serialize into the browser — reference the
// hook via window inside each callback, never via Node-scope helpers.

/** Hub spawn, and the two legs to the north road's mouth (sprite x 488–520). */
const HUB_SPAWN = { x: 300, y: 300 };
/**
 * Middle of the north road's walkable mouth.
 *
 * The number that matters here is where the SPRITE may stand, not how wide
 * the gap in the painting is, and the two differ by the walker's body. The
 * square's shipped obstacle layer leaves the road mouth open across x 480–528,
 * but `HubWorldPlayer` carries a 16x16 Arcade body centred on (x, y + 8)
 * (`src/testing/station-reach.ts`), so a sprite at x occupies x-8 .. x+8 and
 * only x 488–520 actually fits through — the pinch is y 44–68, where the
 * fence on the east side comes in to x 528.
 *
 * This file used to say the band was 480–532, which is the gap with the body
 * forgotten on both sides. It admits eight pixels at each edge that a player
 * physically cannot occupy, and on 2026-09-20 the walk stopped at x=521 — one
 * pixel outside — so the north leg pressed into the fence for its whole budget
 * and the round trip failed with `never reached DistrictNorthScene`. It failed
 * the same way on CI, at a different x, for the same reason.
 *
 * `HUB_ROADS.north` triggers across x 472–540, which is wider than either
 * number and is not the constraint.
 */
const ROAD_MOUTH_X = 504;
/** The walkable mouth, as SPRITE centres — see `ROAD_MOUTH_X`. */
const MOUTH_MIN_X = 488;
const MOUTH_MAX_X = 520;
/**
 * Tolerance for the leg that lands in the mouth.
 *
 * 504 ± 12 is 492–516, inside 488–520 with four pixels to spare at each edge,
 * so a leg that stops a little early or late still lands somewhere the north
 * leg can leave from. The old 506 ± 16 spanned 490–522 and put its top end
 * outside the corridor.
 */
const MOUTH_TOLERANCE = 12;
/** `HUB_ROADS.north.returnSpawn` — where coming back down the road lands. */
const NORTH_RETURN = { x: 506, y: 96 };
/** The Guild Grounds' `spawn-south` point, in the carved south opening. */
const SPAWN_SOUTH = { x: 160, y: 672 };
/** The `dojo` anchor on north.json — the plaza medallion. */
const DOJO = { x: 404, y: 380 };
/**
 * The lane the walk uses across the grounds: x 160 is clear from the south
 * opening up to y 360, and y 360 is clear from x 112 to x 840 (flood over the
 * shipped obstacle layer — the same geometry `district-station-reach.spec.ts`
 * asserts against).
 */
const CROSS_LANE_Y = 360;
/**
 * …and the lane back down to the carved opening. Not `SPAWN_SOUTH.x`: south
 * of y 504 the walkable gap is only 48px wide — the mission board's hut ends
 * at x 128 and the market's west wall starts at x 176 — so the 16px body has
 * to thread x 136–168, and 152 is the middle of it.
 */
const SOUTH_LANE_X = 152;
/**
 * Below the huts and above the carved opening (`north-obstacles.json`: the
 * gap's walls run to y 568, the opening's own rect is x 112–208 at y 680).
 *
 * This is where the walk down is ASSERTED, and the assertion is that the
 * walker is here at all: y 640 with the huts behind it is only reachable
 * through the 48px gap, so arriving proves the thread. The spec used to prove
 * it by demanding ±10px of alignment at the top of the lane instead — a
 * precision no key press has on a slow box (`INPUT_STEP_PX`), which is why
 * this leg failed two runs in three on two pinned cores.
 */
const BELOW_THE_HUTS = { x: SOUTH_LANE_X, y: 640 };

async function waitForTestApi(page: Page): Promise<void> {
    await page.goto(APP_URL);
    await page.waitForSelector('app-root');
    await page.waitForFunction(() => !!(window as any).__pmdTestApi, { timeout: 15000 });
}

async function assetsReachable(page: Page): Promise<boolean> {
    return page.evaluate(async () => {
        try {
            const url = (window as any).__pmdTestApi.assetUrl('feature/district/north.png');
            const res = await fetch(url, { method: 'HEAD' });
            return res.ok;
        } catch {
            return false;
        }
    });
}

function currentScene(page: Page): Promise<string | null> {
    return page.evaluate(() => (window as any).__pmdTestApi.currentScene());
}

test.describe('the Guild Grounds round trip (doc 32 §6 H2)', () => {
    test('square → north road → the dojo → back down to spawn-north', async ({ page }) => {
        // Quiz, two scene stagings and a painted map off the CDN, on a runner
        // that renders in software — and still inside the suite's 90s
        // default, because every walk below is bounded and fails inside 20s
        // with its trail (`helpers/walk.ts`). What is left to wait for is
        // staging.
        await waitForTestApi(page);
        test.skip(!(await assetsReachable(page)), 'game asset CDN unreachable here');

        await page.evaluate(() =>
            (window as any).__pmdTestApi.completeQuiz('Docile', 'Charmander'),
        );
        // Act 1's opening beat owns the input on hub entry, and a probe
        // pressing into a cutscene stands still exactly like one pressing into
        // a wall (the pit spec, #606).
        await page.evaluate(() => (window as any).__pmdTestApi.markStoryBeat('act1.awakening'));
        await page.getByRole('option', { name: /^play$/i }).click();
        await page.waitForFunction(
            () => (window as any).__pmdTestApi.currentScene() === 'HubWorldScene',
            { timeout: 60_000 },
        );

        // Open the dojo's Gate before we get there (doc 19 §3.1 row 5 — Act 1,
        // or Silver rank). Otherwise the walk-up is the closed line, which is
        // also correct behaviour but proves less: we want the mat list.
        await page.evaluate(() => (window as any).__pmdTestApi.markStoryBeat('act1.lugia'));

        // ── up the north road ──────────────────────────────────────────────
        // Two clear legs off the square's spawn: 206px east, then straight
        // north up the road the painting has always had.
        await expect(async () => {
            expect(await playerPos(page)).not.toBeNull();
        }).toPass({ timeout: 30_000 });
        await waitForPlayerControl(page, 30_000);
        // A closed-loop leg, not a single hold: the mouth is 52px of walkable
        // road and a burst long enough to survive a slow frame covers 48px, so
        // a "walk right until past 490" lands outside it about half the time.
        const atRoad = await walkTo(
            page,
            { x: ROAD_MOUTH_X, y: HUB_SPAWN.y },
            'the road mouth',
            MOUTH_TOLERANCE,
        );
        expect(atRoad.x).toBeGreaterThan(HUB_SPAWN.x);
        // Inside the band the walker's BODY fits through, or the north leg
        // walks into the fence and the test fails for the wrong reason. These
        // are sprite centres, not the gap in the painting — see ROAD_MOUTH_X.
        expect(atRoad.x).toBeGreaterThanOrEqual(MOUTH_MIN_X);
        expect(atRoad.x).toBeLessThanOrEqual(MOUTH_MAX_X);
        expect(await currentScene(page)).toBe('HubWorldScene');

        await walkIntoExit(page, 'ArrowUp', 'DistrictNorthScene');

        // ── the Guild Grounds ──────────────────────────────────────────────
        // Arrived at the carved south opening, not at the descriptor's
        // fallback: `{ from: 'hub' }` → `spawns.hub` → the `spawn-south` point.
        await expect(async () => {
            const pos = await playerPos(page);
            expect(pos).not.toBeNull();
            expect(Math.abs(pos!.x - SPAWN_SOUTH.x)).toBeLessThan(48);
            expect(Math.abs(pos!.y - SPAWN_SOUTH.y)).toBeLessThan(48);
        }).toPass({ timeout: 30_000 });
        // Districts render at zoom 3 (doc 32 §2) — the square's 4 would mean
        // the descriptor never reached the camera.
        expect(await page.evaluate(() => (window as any).__pmdTestApi.cameraZoom())).toBe(3);

        // ── walk to the dojo, on the plaza ─────────────────────────────────
        // North up the lane to the cross lane FIRST, and land on it: the pine
        // tree fills x 272–336 / y 248–320, so an overshoot of 40px turns the
        // eastward leg into a walk into a tree.
        await waitForPlayerControl(page, 30_000);
        const crossing = await walkRoute(page, [
            { point: { x: SOUTH_LANE_X, y: 560 }, label: 'up the south lane' },
            { point: { x: SOUTH_LANE_X, y: CROSS_LANE_Y }, label: 'the cross lane' },
        ]);
        expect(crossing.y).toBeLessThan(SPAWN_SOUTH.y);
        expect(Math.abs(crossing.y - CROSS_LANE_Y)).toBeLessThanOrEqual(INPUT_STEP_PX);
        // …then east along it and onto the plaza.
        const atDojo = await walkTo(page, DOJO, 'the dojo', 40);

        // Within the walk-up radius, with Marowak's name under the `[E]`.
        expect(Math.hypot(atDojo.x - DOJO.x, atDojo.y - DOJO.y)).toBeLessThan(56);
        expect(await currentScene(page)).toBe('DistrictNorthScene');

        // Press E: Marowak says his line, then the mat list opens. Both are
        // the handler that moved out of `hub-world.scene.ts` verbatim.
        await page.keyboard.press('KeyE');
        const story = page.locator('app-story-text-dialog');
        await expect(story).toBeVisible({ timeout: 30_000 });
        // He is sweeping a wall of empty name-plates — the FIRST-visit line,
        // which is the dojo's "open" branch talking (the closed branch says
        // so and stops). Advance until he is done, the way the other story
        // e2e do: a line can wrap to more than one box.
        await expect(async () => {
            if (await story.isVisible()) {
                await page.keyboard.press('Enter');
                await page.waitForTimeout(250);
            }
            expect(await story.isVisible()).toBe(false);
        }).toPass({ timeout: 30_000 });
        await expect(page.locator('app-dojo-dialog')).toBeVisible({ timeout: 30_000 });

        // Out of the dojo the way a player backs out of it.
        await page.keyboard.press('Escape');
        await expect(page.locator('app-dojo-dialog')).toBeHidden({ timeout: 15_000 });

        // ── and back down the south opening ────────────────────────────────
        // The same three legs in reverse, and in THAT order: the hedge row at
        // x 216–336 / y 384–408 sits between the plaza and the west lane, so
        // a straight walk west off the dojo walks into it. Up to the cross
        // lane first, then west, then down the carved opening.
        await waitForPlayerControl(page, 30_000);
        const atOpening = await walkRoute(page, [
            { point: { x: DOJO.x, y: CROSS_LANE_Y }, label: 'north off the plaza' },
            { point: { x: SOUTH_LANE_X, y: CROSS_LANE_Y }, label: 'the west end of the cross lane' },
            { point: BELOW_THE_HUTS, label: 'down the south lane, through the gap' },
        ]);
        // Through the gap, by geometry rather than by alignment: only the 48px
        // thread between the mission hut and the market's west wall reaches
        // this row, and the carved opening is the 96px band below it.
        expect(atOpening.y).toBeGreaterThan(600);
        expect(atOpening.x).toBeGreaterThan(112);
        expect(atOpening.x).toBeLessThan(208);
        await walkIntoExit(page, 'ArrowDown', 'HubWorldScene');

        // The square catches the player below its north road — `spawn-north`,
        // the whole point of `{ from: 'north' }` reaching the hub's arrival
        // table — and emphatically not at the cold-start centre.
        //
        // Polled: the scene key flips before the walker exists (the leader's
        // sheet is a CDN fetch), so `playerPos()` is null for a beat after the
        // handoff. Tolerances are generous because the walker keeps its last
        // input for a step or two after the transition.
        await expect(async () => {
            const home = await playerPos(page);
            expect(home).not.toBeNull();
            expect(Math.abs(home!.x - NORTH_RETURN.x)).toBeLessThan(64);
            expect(Math.abs(home!.y - NORTH_RETURN.y)).toBeLessThan(64);
            expect(Math.hypot(home!.x - HUB_SPAWN.x, home!.y - HUB_SPAWN.y)).toBeGreaterThan(
                100,
            );
        }).toPass({ timeout: 30_000 });
    });
});
