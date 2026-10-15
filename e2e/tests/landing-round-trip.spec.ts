import { test, expect } from '../helpers/fixtures';
import type { Page } from '@playwright/test';
import type { Leg } from '../helpers/walk';
import { playerPos, waitForPlayerControl, walkIntoExit, walkRoute } from '../helpers/walk';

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
 *
 * Every leg of that walk goes through `helpers/walk.ts` (fleet/job-608). This
 * spec used to hold a key for a computed number of milliseconds and keep
 * whatever ground that covered; on a GitHub runner it covered a twelfth of it
 * (the game clock ran in slow motion — `shared/lib/time/game-clock.ts`), and
 * because no leg ever FAILED, the test died three times at a 240s timeout
 * instead of once in twenty seconds with the trail in the error.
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
 * Down the beach to the boards, around the plinth. Named legs, because the
 * bend is the interesting part: "around the plinth (312,360)" in a failure
 * says something "stopped at (293,245)" never did.
 */
const TO_THE_PIER: readonly Leg[] = [
    { point: { x: SPAWN_NORTH.x, y: DETOUR_ENTER_Y }, label: 'down the beach path' },
    { point: { x: PLINTH_DETOUR_X, y: DETOUR_ENTER_Y }, label: 'east of the spring plinth' },
    { point: { x: PLINTH_DETOUR_X, y: DETOUR_LEAVE_Y }, label: 'past the spring plinth' },
    { point: { x: SPAWN_NORTH.x, y: DETOUR_LEAVE_Y }, label: 'back onto the path' },
    // The station point itself, at a tolerance inside the 56px walk-up radius
    // — NOT a point 24px short of it at a tolerance of 12. The boards end at
    // y 472 (`south-obstacles.json`), so the walk is stopped by the map at
    // y ~456 whatever it was aiming at, and asking for ±12px of a spot the
    // geometry already decides is asking a real key press for a precision it
    // does not have (`INPUT_STEP_PX`).
    { point: FERRY, label: 'the end of the pier', tolerance: 40 },
];

/**
 * And home. Back onto the path BEFORE heading north: the detour lane is
 * inside the tree band above y 200 (the band leaves only x 200–304 open up
 * there), so a leg straight from the detour to the opening walks into the
 * trees and stalls against them.
 */
const TO_THE_OPENING: readonly Leg[] = [
    { point: { x: SPAWN_NORTH.x, y: DETOUR_LEAVE_Y }, label: 'off the boards' },
    { point: { x: PLINTH_DETOUR_X, y: DETOUR_LEAVE_Y }, label: 'east of the plinth again' },
    { point: { x: PLINTH_DETOUR_X, y: DETOUR_ENTER_Y }, label: 'north past the plinth' },
    { point: { x: SPAWN_NORTH.x, y: DETOUR_ENTER_Y }, label: 'back onto the path' },
    { point: { x: SPAWN_NORTH.x, y: 60 }, label: 'the north opening' },
];



/** Actual canvas/camera geometry, plus a retained screenshot for visual review. */
async function expectSouthViewportFit(page: Page, label: string): Promise<void> {
    const frameBefore = await page.evaluate(() => (window as any).__pmdTestApi.phaserLoop()?.frame);
    expect(frameBefore).toBeDefined();
    let rendered: Buffer | undefined;
    await expect(async () => {
        expect(await currentScene(page)).toBe('DistrictSouthScene');
        const camera = await page.evaluate(() => (window as any).__pmdTestApi.cameraBounds());
        const zoom = await page.evaluate(() => (window as any).__pmdTestApi.cameraZoom());
        expect(camera.width).toBe(504);
        const effects = await page.evaluate(() => (window as any).__pmdTestApi.cameraEffects());
        expect(effects.fading).toBe(false);
        // Input can be free while staging still holds camera alpha at zero.
        expect(effects.alpha).toBe(1);
        expect(await page.evaluate(() => (window as any).__pmdTestApi.phaserLoop()?.frame)).toBeGreaterThan(frameBefore!);
        expect(zoom).toBe(Math.max(3, Math.ceil(camera.viewWidth / camera.width)));
        expect(camera.width * zoom).toBeGreaterThanOrEqual(camera.viewWidth);
        const canvas = await page.locator('#game-container > canvas').boundingBox();
        const container = await page.locator('#game-container').boundingBox();
        expect(canvas).not.toBeNull(); expect(container).not.toBeNull();
        expect(canvas!.width).toBeCloseTo(container!.width, 0);
        expect(canvas!.height).toBeCloseTo(container!.height, 0);
        // Read actual compositor pixels, not a WebGL canvas between draws.
        // Decode the screenshot into a detached scratch canvas: no product
        // state, renderer tick or scene readiness is changed by this probe.
        const shot = await page.locator('#game-container > canvas').screenshot();
        const pixels = await page.evaluate(async encoded => {
            const bytes = Uint8Array.from(atob(encoded), value => value.charCodeAt(0));
            const bitmap = await createImageBitmap(new Blob([bytes], { type: 'image/png' }));
            try {
                const sample = document.createElement('canvas');
                sample.width = bitmap.width; sample.height = bitmap.height;
                const context = sample.getContext('2d');
                if (!context) throw new Error('Screenshot pixel reader unavailable');
                context.drawImage(bitmap, 0, 0);
                const data = context.getImageData(0, 0, sample.width, sample.height).data;
                let painted = 0;
                for (let offset = 0; offset < data.length; offset += 4) {
                    if (data[offset + 3] && Math.max(data[offset], data[offset + 1], data[offset + 2]) > 32) painted++;
                }
                return { painted, total: sample.width * sample.height };
            } finally { bitmap.close(); }
        }, shot.toString('base64'));
        // A visible native map occupies substantial canvas area; a black
        // first frame, dark cleared canvas or stray sprite cannot satisfy it.
        expect(pixels.painted).toBeGreaterThan(pixels.total / 4);
        rendered = shot;
    }).toPass({ timeout: 15_000 });
    if (!rendered) throw new Error('No verified Landing frame captured');
    await test.info().attach(`South rendered canvas ${label}`, { body: rendered, contentType: 'image/png' });
    await test.info().attach(`South viewport ${label}`, { body: await page.screenshot(), contentType: 'image/png' });
}

function currentScene(page: Page): Promise<string | null> {
    return page.evaluate(() => (window as any).__pmdTestApi.currentScene());
}

test.describe('the Landing round trip (doc 32 §6 H3)', () => {
    test('square → south road → the pier → a cast → back up to spawn-south', async ({ game }) => {
        // The quiz, two scene stagings and a painted map, off the CDN, on a
        // runner that renders in software.
        //
        // Generous, and deliberately so — the same trade `turn-pacing-probe`
        // makes. Every walk below is bounded by PROGRESS rather than by
        // seconds (`helpers/walk.ts`, rule 2), so a contended host makes this
        // spec slower rather than redder, and a blocked route still fails in
        // a second or two with its trail. What the budget has to cover is
        // therefore the honest worst case: a runner measured at
        // `simSecondsPerSecond: 0.19` walks the same beach five times over,
        // which is more than the 90s every other test now lives inside.
        test.slow();
        const { page } = game;
        await game.skipWithoutAssets(['feature/district/south.png']);

        // Act 1's opening beat owns the input on hub entry, and the pond's own
        // unlock scene (doc 27 §1) plays on ARRIVAL at the Landing. Both are
        // spent up front: a walk probe pressing into a cutscene stands still
        // and looks exactly like one pressing into a wall. The pond one is
        // also what this spec WANTS spent — with the elder still asleep in the
        // mud the walk-up is his closed line, which is correct and proves
        // less; we want the rod in the water.
        await page.evaluate(() => (window as any).__pmdTestApi.markStoryBeat('act1.awakening'));
        await page.evaluate(() => (window as any).__pmdTestApi.markStoryBeat('square.pond'));

        // ── down the south road ────────────────────────────────────────────
        await expect(async () => {
            expect(await playerPos(page)).not.toBeNull();
        }).toPass({ timeout: 30_000 });
        await waitForPlayerControl(page, 30_000);
        // East to the road's lane FIRST, then down it — in that order, and not
        // as one diagonal leg: from the spawn the vertical distance is the
        // larger one, so a single call walks south into the hedge row at y 545
        // and wedges there. The lane itself is clear — x 525 runs from the
        // crossroads to the bottom edge (a flood over the square's shipped
        // obstacle layer says so, and that is the only route).
        const atRoad = await walkRoute(page, [
            { point: { x: ROAD_MOUTH_X, y: HUB_SPAWN.y }, label: 'the road lane' },
            { point: { x: ROAD_MOUTH_X, y: 620 }, label: 'the mouth of the south road' },
        ]);
        expect(atRoad.y).toBeGreaterThan(HUB_SPAWN.y);
        expect(atRoad.x).toBeGreaterThan(504);
        expect(atRoad.x).toBeLessThan(544);
        expect(await currentScene(page)).toBe('HubWorldScene');

        // Held INTO the rect, which is the rule under test — `maybeDepart`
        // wants input intent and a moving body, not a player standing in it.
        await walkIntoExit(page, 'ArrowDown', 'DistrictSouthScene');

        // ── the Landing ────────────────────────────────────────────────────
        // Arrived at the top of the beach path, not at the descriptor's
        // fallback: `{ from: 'south' }` → `spawns.hub` → `entrance_north`.
        await expect(async () => {
            const pos = await playerPos(page);
            expect(pos).not.toBeNull();
            expect(Math.abs(pos!.x - SPAWN_NORTH.x)).toBeLessThan(48);
            expect(Math.abs(pos!.y - SPAWN_NORTH.y)).toBeLessThan(48);
        }).toPass({ timeout: 30_000 });
        await waitForPlayerControl(page, 30_000);
        const originalViewport = page.viewportSize();
        await expectSouthViewportFit(page, 'entry');
        const beforeResize = await playerPos(page);
        for (const viewport of [{ width: 1280, height: 800 }, { width: 390, height: 844 }, { width: 844, height: 390 }]) {
            await page.setViewportSize(viewport);
            await expectSouthViewportFit(page, `${viewport.width}x${viewport.height}`);
            expect(await playerPos(page)).toEqual(beforeResize);
        }
        if (originalViewport) await page.setViewportSize(originalViewport);
        await expectSouthViewportFit(page, 'restored');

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
                { message: 'the Landing never built its walk-up prompt', timeout: 30_000 },
            )
            .toBe(true);
        // Not offered from the top of the beach, so "it says pond" at the end
        // of the walk is a prompt the scene RECOMPUTED on the way, not one
        // that was never cleared. (Where on the beach each of the three is
        // offered is geometry: `district-station-reach.spec.ts` and the
        // pier walk in `district-lane-reach.spec.ts`, which took over from
        // `landing-pond-reach.spec.ts`.)
        expect(
            await page.evaluate(() => (window as any).__pmdTestApi.districtStations()?.prompt),
        ).not.toBe('pond');
        await waitForPlayerControl(page, 30_000);

        // ── down the beach to the end of the pier ──────────────────────────
        const atPier = await walkRoute(page, TO_THE_PIER);

        // Standing on the boards, inside the walk-up radius, with the prompt
        // resolved to the pond — the walk this whole ticket is about.
        expect(Math.hypot(atPier.x - FERRY.x, atPier.y - FERRY.y)).toBeLessThan(56);
        await expect(async () => {
            const live = await page.evaluate(() =>
                (window as any).__pmdTestApi.districtStations(),
            );
            expect(live.prompt).toBe('pond');
        }).toPass({ timeout: 15_000 });

        await expectSouthViewportFit(page, 'Whiscash pier');

        // ── cast once ──────────────────────────────────────────────────────
        await page.keyboard.press('KeyE');
        await expect(page.locator('app-pond-overlay')).toBeVisible({ timeout: 30_000 });
        // …by its accessible name, which is what a screen reader announces.
        await expect(page.getByRole('dialog', { name: 'Whiscash Pond' })).toBeVisible();
        // The pond opens at rest (owner playtest 2026-09-27); the player's
        // Cast puts a line in the water, which proves the station and the
        // fishing service read the same Gate.
        await page.evaluate(() => (window as any).__pmdTestApi.castFishing());
        await expect(async () => {
            const state = await page.evaluate(() =>
                (window as any).__pmdTestApi.fishingState(),
            );
            expect(state.active).toBe(true);
            expect(state.rod).not.toBeNull();
        }).toPass({ timeout: 15_000 });
        await page.evaluate(() => (window as any).__pmdTestApi.endFishing());
        await page.keyboard.press('Escape');
        await expect(page.locator('app-pond-overlay')).toBeHidden({ timeout: 15_000 });

        // ── and back up the beach path ─────────────────────────────────────
        await waitForPlayerControl(page, 30_000);
        const atOpening = await walkRoute(page, TO_THE_OPENING);
        expect(Math.abs(atOpening.x - SPAWN_NORTH.x)).toBeLessThan(20);
        await walkIntoExit(page, 'ArrowUp', 'HubWorldScene');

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
        await waitForPlayerControl(page, 30_000);
        expect(await page.evaluate(() => (window as any).__pmdTestApi.cameraZoom())).toBe(3);
    });
});
