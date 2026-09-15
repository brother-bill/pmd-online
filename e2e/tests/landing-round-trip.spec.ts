import { test, expect } from '@playwright/test';
import type { Page } from '@playwright/test';

/**
 * The south road goes both ways, and the pier is down it (doc 32 §2–§4, H3).
 *
 * The unit specs cover the numbers — every Landing station is walkable from
 * the road down, the pier deck patches the hole the painting has, the sea's
 * ten frames land on the band they replace. What they cannot cover is the
 * four things that only exist while the game is running:
 *
 * 1. the square's south road fires (the other band of painting that has been
 *    decorative for two years, with the same walked-INTO-it intent check);
 * 2. the district comes up — map, three stations, nine NPCs, 19 decorations
 *    and a 504×1440 sheet, all off the CDN;
 * 3. the pond still WORKS after moving districts: walked up to at the end of
 *    the pier, the prompt naming it, the dialog opening, a line in the water;
 * 4. the way home lands at `spawn-south` rather than cold-starting the player
 *    in the middle of the square.
 *
 * Deliberately a WALK in both directions, not `openRoad()` — "held up against
 * the rect with intent" is the rule that passes every offline assertion and
 * still ships broken. Canvas + CDN test, so it skips itself when the asset
 * host is unreachable, like the rest of the canvas suite.
 */

// NOTE: page.evaluate callbacks serialize into the browser — reference the
// hook via window inside each callback, never via Node-scope helpers.

/** Hub spawn, and the two legs to the south road's mouth. */
const HUB_SPAWN = { x: 300, y: 300 };
/**
 * Middle of the south road's walkable mouth. The sand runs from the
 * crossroads to the bottom edge between the rails at x 490–504 and x 544–560
 * (a flood over the square's shipped obstacle layer), and `HUB_ROADS.south`
 * triggers across x 504–544.
 */
const ROAD_MOUTH_X = 524;
/** `HUB_ROADS.south.returnSpawn` — where coming back up the road lands. */
const SOUTH_RETURN = { x: 524, y: 656 };
/** The Landing's `entrance_north` marker, at the top of the beach path. */
const SPAWN_NORTH = { x: 252, y: 12 };
/** The `ferry` anchor on south.json — the end of the pier. */
const FERRY = { x: 252, y: 476 };
/**
 * The lane down the beach, and why it bends. The path itself is clear at
 * x 252 from the tree band to the water EXCEPT for the centre plinth, a 24²
 * collider at (240,312) that Manaphy's spring stands on — so the walk steps
 * out to x 312 around it and comes back. (Flood over the shipped obstacle
 * layer, the same geometry `district-station-reach.spec.ts` asserts against.)
 */
const PLINTH_DETOUR_X = 312;
const DETOUR_ENTER_Y = 280;
const DETOUR_LEAVE_Y = 360;
/**
 * As far down the pier as a 16px body fits: the boards end at y 472, so the
 * walking sprite parks at y 456 — 20px off the `ferry` point, well inside the
 * 56px walk-up radius.
 */
const PIER_END = { x: 252, y: 452 };

async function waitForTestApi(page: Page): Promise<void> {
    await page.goto('/');
    await page.waitForSelector('app-root');
    await page.waitForFunction(() => !!(window as any).__pmdTestApi, { timeout: 15000 });
}

async function assetsReachable(page: Page): Promise<boolean> {
    return page.evaluate(async () => {
        try {
            const url = (window as any).__pmdTestApi.assetUrl('feature/district/south.png');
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
 * reached. (Same shape as `guild-grounds-round-trip`'s; both roads end in a
 * mouth narrower than one burst's travel.)
 *
 * The burst length is aimed at the rate the walker MEASURABLY moves at, not
 * at its nominal 160px/s: a burst is `keyboard.down`, a wait, `keyboard.up`,
 * and the key stays down across that last CDP round trip — on a loaded box
 * another ~200ms of walking, so a burst commanded for 30px travels 60 and the
 * walk oscillates across its own target until it runs out of bursts. Dividing
 * by what the last burst actually achieved folds the latency in and the steps
 * shrink as they should (the same correction `landing-pond-reach`'s `walkTo`
 * carries, for the same reason).
 *
 * Returns where it got to; callers assert on that rather than assuming.
 */
async function approach(
    page: Page,
    target: { x: number; y: number },
    radius: number,
    bursts = 30,
): Promise<{ x: number; y: number }> {
    let pos = (await playerPos(page))!;
    /** Measured px per commanded ms — starts at the walker's nominal speed. */
    let pxPerMs = WALK_SPEED_PX_PER_S / 1000;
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
        const ms = Math.max(60, Math.min(400, Math.round(Math.abs(delta) / pxPerMs)));
        await walk(page, key, ms);
        const next = (await playerPos(page))!;
        const moved = Math.hypot(next.x - pos.x, next.y - pos.y);
        // Only learn from a burst that actually moved: a burst spent against
        // a collider would teach the walk that it is infinitely slow.
        if (moved > 4) pxPerMs = moved / ms;
        pos = next;
    }
    return pos;
}

test.describe('the Landing round trip (doc 32 §6 H3)', () => {
    test('square → south road → the pier → a cast → back up to spawn-south', async ({ page }) => {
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

        // Open the pond before we get there (doc 27 §1). Otherwise the elder
        // is asleep in the mud and the walk-up is his closed line — also
        // correct, but it proves less: we want the rod in the water.
        await page.evaluate(() => (window as any).__pmdTestApi.markStoryBeat('square.pond'));

        // ── down the south road ────────────────────────────────────────────
        await expect(async () => {
            expect(await playerPos(page)).not.toBeNull();
        }).toPass({ timeout: 30_000 });
        // East to the road's lane FIRST, then down it. In that order, and not
        // as one diagonal `approach`: from the spawn the vertical distance is
        // the larger one, so a single call walks south into the hedge row at
        // y 545 and wedges there. The lane itself is clear — x 525 runs from
        // the crossroads to the bottom edge (a flood over the square's
        // shipped obstacle layer says so, and that is the only route).
        await approach(page, { x: ROAD_MOUTH_X, y: HUB_SPAWN.y }, 16);
        // `approach`, not a single leg: the mouth is 40px of walkable road and
        // a burst long enough to survive a slow frame covers 48px.
        const atRoad = await approach(page, { x: ROAD_MOUTH_X, y: 620 }, 16);
        expect(atRoad.y).toBeGreaterThan(HUB_SPAWN.y);
        expect(atRoad.x).toBeGreaterThan(504);
        expect(atRoad.x).toBeLessThan(544);
        expect(await currentScene(page)).toBe('HubWorldScene');

        await page.keyboard.down('ArrowDown');
        await page.waitForFunction(
            () => (window as any).__pmdTestApi.currentScene() === 'DistrictSouthScene',
            { timeout: 60_000 },
        );
        await page.keyboard.up('ArrowDown');

        // ── the Landing ────────────────────────────────────────────────────
        // Arrived at the top of the beach path, not at the descriptor's
        // fallback: `{ from: 'south' }` → `spawns.hub` → `entrance_north`.
        await expect(async () => {
            const pos = await playerPos(page);
            expect(pos).not.toBeNull();
            expect(Math.abs(pos!.x - SPAWN_NORTH.x)).toBeLessThan(48);
            expect(Math.abs(pos!.y - SPAWN_NORTH.y)).toBeLessThan(48);
        }).toPass({ timeout: 30_000 });
        // Districts render at zoom 3 (doc 32 §2).
        expect(await page.evaluate(() => (window as any).__pmdTestApi.cameraZoom())).toBe(3);

        // The map's own anchors reached the scene — station points off
        // `south.json`, not the table's fallbacks.
        const stations = await page.evaluate(() =>
            (window as any).__pmdTestApi.districtStations(),
        );
        expect(stations.stations.map((s: { key: string }) => s.key).sort()).toEqual([
            'pond',
            'post',
            'spring',
        ]);

        // …and the walk-up layer is LIVE before the walk starts. The station
        // table lands with the map, but the `[E]` text object is built only
        // after `onDistrictCreate` has awaited a CDN sprite per keeper, and
        // `updatePrompt` returns early while it is missing — so every station
        // reads as "no prompt" for the first seconds on a district. Walking
        // down the beach inside that window and then polling for 15s is how
        // this spec reported the pier unreachable under `--workers=4` while
        // passing alone: the walk was fine, the prompt layer was not up yet.
        await expect
            .poll(
                async () =>
                    page.evaluate(
                        () => (window as any).__pmdTestApi.districtStations()?.promptReady,
                    ),
                { message: 'the Landing never built its walk-up prompt', timeout: 60_000 },
            )
            .toBe(true);

        // ── down the beach to the end of the pier ──────────────────────────
        await approach(page, { x: SPAWN_NORTH.x, y: DETOUR_ENTER_Y }, 12);
        // Around the centre plinth: east, down past it, back west.
        await approach(page, { x: PLINTH_DETOUR_X, y: DETOUR_ENTER_Y }, 12);
        await approach(page, { x: PLINTH_DETOUR_X, y: DETOUR_LEAVE_Y }, 12);
        await approach(page, { x: SPAWN_NORTH.x, y: DETOUR_LEAVE_Y }, 12);
        const atPier = await approach(page, PIER_END, 12);

        // Standing on the boards, inside the walk-up radius, with the prompt
        // resolved to the pond — the walk this whole ticket is about.
        expect(Math.hypot(atPier.x - FERRY.x, atPier.y - FERRY.y)).toBeLessThan(56);
        await expect(async () => {
            const live = await page.evaluate(() =>
                (window as any).__pmdTestApi.districtStations(),
            );
            expect(live.prompt).toBe('pond');
        }).toPass({ timeout: 15_000 });

        // ── cast once ──────────────────────────────────────────────────────
        await page.keyboard.press('KeyE');
        await expect(page.locator('app-pond-dialog')).toBeVisible({ timeout: 30_000 });
        // The minigame through its own hooks (doc 27): the rod resolves off
        // live progress, so a line in the water proves the Gate the station
        // reads and the one the service reads agree.
        await page.evaluate(() => (window as any).__pmdTestApi.startFishing());
        await expect(async () => {
            const state = await page.evaluate(() =>
                (window as any).__pmdTestApi.fishingState(),
            );
            expect(state.active).toBe(true);
            expect(state.rod).not.toBeNull();
        }).toPass({ timeout: 15_000 });
        await page.evaluate(() => (window as any).__pmdTestApi.endFishing());
        await page.keyboard.press('Escape');
        await expect(page.locator('app-pond-dialog')).toBeHidden({ timeout: 15_000 });

        // ── and back up the beach path ─────────────────────────────────────
        await approach(page, { x: SPAWN_NORTH.x, y: DETOUR_LEAVE_Y }, 12);
        await approach(page, { x: PLINTH_DETOUR_X, y: DETOUR_LEAVE_Y }, 12);
        await approach(page, { x: PLINTH_DETOUR_X, y: DETOUR_ENTER_Y }, 12);
        // Back onto the path BEFORE heading north: the detour lane is inside
        // the tree band above y 200 (the band leaves only x 200–304 open up
        // there), so an `approach` straight from the detour to the opening
        // walks north into the trees and oscillates against them.
        await approach(page, { x: SPAWN_NORTH.x, y: DETOUR_ENTER_Y }, 12);
        const atOpening = await approach(page, { x: SPAWN_NORTH.x, y: 60 }, 16);
        expect(Math.abs(atOpening.x - SPAWN_NORTH.x)).toBeLessThan(20);
        await page.keyboard.down('ArrowUp');
        await page.waitForFunction(
            () => (window as any).__pmdTestApi.currentScene() === 'HubWorldScene',
            { timeout: 60_000 },
        );
        await page.keyboard.up('ArrowUp');

        // The square catches the player above its south road — `spawn-south`,
        // the whole point of `{ from: 'south' }` reaching the hub's arrival
        // table — and emphatically not at the cold-start centre. Polled: the
        // scene key flips before the walker exists (the leader's sheet is a
        // CDN fetch).
        await expect(async () => {
            const home = await playerPos(page);
            expect(home).not.toBeNull();
            expect(Math.abs(home!.x - SOUTH_RETURN.x)).toBeLessThan(64);
            expect(Math.abs(home!.y - SOUTH_RETURN.y)).toBeLessThan(64);
            expect(Math.hypot(home!.x - HUB_SPAWN.x, home!.y - HUB_SPAWN.y)).toBeGreaterThan(
                100,
            );
        }).toPass({ timeout: 30_000 });
    });
});
