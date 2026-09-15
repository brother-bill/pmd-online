import { test, expect } from '@playwright/test';
import type { Page } from '@playwright/test';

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
 */

// NOTE: page.evaluate callbacks serialize into the browser — reference the
// hook via window inside each callback, never via Node-scope helpers.

/** Hub spawn, and the two legs to the north road's mouth (x 480–532). */
const HUB_SPAWN = { x: 300, y: 300 };
/**
 * Middle of the north road's walkable mouth. The band is x 480–532 (a flood
 * over the square's shipped obstacle layer), and `HUB_ROADS.north` triggers
 * across x 472–540.
 */
const ROAD_MOUTH_X = 506;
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

async function waitForTestApi(page: Page): Promise<void> {
    await page.goto('/');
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

function playerPos(page: Page): Promise<{ x: number; y: number } | null> {
    return page.evaluate(() => (window as any).__pmdTestApi.playerPos());
}

/** Hold a direction for a while, letting the scene's own update loop run. */
async function walk(page: Page, key: string, ms: number): Promise<void> {
    await page.keyboard.down(key);
    await page.waitForTimeout(ms);
    await page.keyboard.up(key);
}

/** `HubWorldPlayer.WALK_SPEED` — what a burst's length converts to px. */
const WALK_SPEED_PX_PER_S = 160;

/**
 * Close the last stretch to a point: burst along whichever axis is further
 * out, for roughly the distance still to cover, until the target radius is
 * reached.
 *
 * A single straight leg cannot do this. A leg that stops at "past the target"
 * lands anywhere inside one burst's travel, and both places this is used care
 * about landing precisely: the north road's mouth is 52px of walkable road,
 * and the lane down to the carved south opening is 48px between the mission
 * board's hut and the market wall. Timing each burst to what is left is what
 * makes the last few pixels reachable instead of oscillated over.
 */
async function approach(
    page: Page,
    target: { x: number; y: number },
    radius: number,
    bursts = 30,
): Promise<{ x: number; y: number }> {
    let pos = (await playerPos(page))!;
    for (let i = 0; i < bursts; i++) {
        const dx = target.x - pos.x;
        const dy = target.y - pos.y;
        if (Math.hypot(dx, dy) < radius) break;
        const horizontal = Math.abs(dx) > Math.abs(dy);
        const delta = horizontal ? dx : dy;
        const key = horizontal
            ? delta > 0
                ? 'ArrowRight'
                : 'ArrowLeft'
            : delta > 0
              ? 'ArrowDown'
              : 'ArrowUp';
        // Floor of 60ms so a slow frame still moves; ceiling so one burst
        // cannot cross the whole map and start the next one from a wall.
        const ms = Math.max(
            60,
            Math.min(400, Math.round((Math.abs(delta) / WALK_SPEED_PX_PER_S) * 1000)),
        );
        await walk(page, key, ms);
        pos = (await playerPos(page))!;
    }
    return pos;
}

test.describe('the Guild Grounds round trip (doc 32 §6 H2)', () => {
    test('square → north road → the dojo → back down to spawn-north', async ({ page }) => {
        test.setTimeout(240_000); // quiz + two scene stagings + a painted map
        await waitForTestApi(page);
        test.skip(!(await assetsReachable(page)), 'game asset CDN unreachable here');

        await page.evaluate(() =>
            (window as any).__pmdTestApi.completeQuiz('Docile', 'Charmander'),
        );
        await page.getByRole('option', { name: /^play/i }).click();
        await page.waitForFunction(
            () => (window as any).__pmdTestApi.currentScene() === 'HubWorldScene',
            { timeout: 90_000 },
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
        // `approach`, not a single leg: the mouth is 52px of walkable road
        // and a burst long enough to survive a slow frame covers 48px, so a
        // "walk right until past 490" lands outside it about half the time.
        const atRoad = await approach(page, { x: ROAD_MOUTH_X, y: HUB_SPAWN.y }, 16);
        expect(atRoad.x).toBeGreaterThan(HUB_SPAWN.x);
        // Inside the road mouth's walkable band, or the north leg walks into
        // a wall and the test would fail for the wrong reason.
        expect(atRoad.x).toBeGreaterThan(480);
        expect(atRoad.x).toBeLessThan(532);
        expect(await currentScene(page)).toBe('HubWorldScene');

        await page.keyboard.down('ArrowUp');
        await page.waitForFunction(
            () => (window as any).__pmdTestApi.currentScene() === 'DistrictNorthScene',
            { timeout: 60_000 },
        );
        await page.keyboard.up('ArrowUp');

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
        const crossing = await approach(page, { x: SOUTH_LANE_X, y: CROSS_LANE_Y }, 12);
        expect(crossing.y).toBeLessThan(SPAWN_SOUTH.y);
        expect(Math.abs(crossing.y - CROSS_LANE_Y)).toBeLessThan(12);
        // …then east along it and onto the plaza.
        const atDojo = await approach(page, DOJO, 40);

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
        await approach(page, { x: DOJO.x, y: CROSS_LANE_Y }, 8);
        const atOpening = await approach(page, { x: SOUTH_LANE_X, y: CROSS_LANE_Y }, 10);
        expect(Math.abs(atOpening.x - SOUTH_LANE_X)).toBeLessThan(10);
        await page.keyboard.down('ArrowDown');
        await page.waitForFunction(
            () => (window as any).__pmdTestApi.currentScene() === 'HubWorldScene',
            { timeout: 60_000 },
        );
        await page.keyboard.up('ArrowDown');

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
