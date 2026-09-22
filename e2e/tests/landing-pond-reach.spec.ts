import { test, expect } from '@playwright/test';
import type { Page } from '@playwright/test';
import { requirePlayerPos, waitForPlayerControl, walkTo } from '../helpers/walk';
import { APP_URL } from '../helpers/app-url';

/**
 * Whiscash Pond is reachable ON FOOT (doc 08 / doc 27 / doc 32 §6 H3).
 *
 * The owner's playtest (2026-09-12) found the pond unreachable: the station
 * and its dialog both existed and both worked, because everything testing
 * them called `openHubStation('pond')`, which opens the dialog without the
 * walk. The station itself sat at (60,430), inside the square's fenced-off
 * south-west scenery, and no route reached it.
 *
 * So this probe never calls `openHubStation`. It presses arrow keys, watches
 * `playerPos()` move, and only counts the station as shipped when the walk-up
 * prompt the scene resolved says 'pond' and the E key opens the real dialog.
 *
 * Doc 32 §3 moved the pond onto the Landing, so that is where the walk
 * happens now — and the pier changed what "from every side" can mean. In the
 * square the acceptance bar was three approaches, because the bug class is
 * directional: a station can be reachable from the one side someone tested
 * and walled off from the rest. On a DOCK the sea is a collider and the only
 * side is the boards, so the bar is the other half of the same question —
 * walk on, the prompt names the pond; walk off, it clears; walk back, it
 * names it again, and E opens the real dialog. (Which octants have standable
 * ground is geometry, and `district-station-reach.spec.ts` proves that
 * offline against the map's own collider layer.)
 *
 * The road down is `landing-round-trip`'s subject; this one takes it with
 * `openRoad` and spends its time on the walk at the far end.
 *
 * Canvas + CDN test, so it skips itself when the asset host is unreachable,
 * like dungeon-run.spec.ts.
 */

// NOTE: page.evaluate callbacks serialize into the browser — reference the
// hook via window inside each callback, never via Node-scope helpers.

/** Walk-up interaction radius, mirroring HubWorldScene's STATION_RADIUS. */
const STATION_RADIUS = 56;

async function waitForTestApi(page: Page): Promise<void> {
    await page.goto(APP_URL);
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

/** The Landing's live station points and the prompt it resolved this frame. */
function districtStations(page: Page): Promise<{
    stations: { key: string; x: number; y: number }[];
    prompt: string | null;
    promptReady: boolean;
}> {
    return page.evaluate(() => (window as any).__pmdTestApi.districtStations());
}

/** Enter the hub with the pond remembered and the entry cutscenes spent. */
async function enterHub(page: Page): Promise<void> {
    await page.evaluate(() => (window as any).__pmdTestApi.completeQuiz('Docile', 'Charmander'));
    // The pond's own unlock scene (doc 27 §1) plays on ARRIVAL at the Landing
    // now and A1-1 on hub entry; both own the input while they run, and this
    // probe is about the walk, so both are already spent when we get there.
    await page.evaluate(() => (window as any).__pmdTestApi.markStoryBeat('square.pond'));
    await page.evaluate(() => (window as any).__pmdTestApi.markStoryBeat('act1.awakening'));

    await page.getByRole('option', { name: /^play$/i }).click();
    await page.waitForFunction(
        () => (window as any).__pmdTestApi.currentScene() === 'HubWorldScene',
        { timeout: 60_000 },
    );
    // The player sprite is an async CDN load; the station table lands with it
    await page.waitForFunction(
        () =>
            !!(window as any).__pmdTestApi.playerPos() &&
            !!(window as any).__pmdTestApi.hubStations(),
        { timeout: 60_000 },
    );
}

/**
 * Down the south road to the Landing, and wait until the map can walk and
 * prompt at all.
 *
 * `openRoad` rather than the walk: holding a direction against the road mouth
 * is `landing-round-trip`'s subject, and doing it twice buys nothing. What
 * this waits for is the part that races — `createStations` awaits a CDN
 * sprite load per keeper and only then builds the prompt text object, and
 * `updatePrompt` returns early while that object is missing, so for the first
 * seconds on a district EVERY station reads as "no prompt". Without the gate
 * the probe would race the warm-up and report the pier unreachable when it is
 * merely early.
 *
 * That gate is `promptReady` — the scene saying the text object exists —
 * rather than a walk that happens to end near a station: the spring stroll
 * below still proves the prompt RESOLVES, but it no longer has to double as
 * the answer to "is the layer up at all", which is a question about staging
 * that a walk on a loaded box answers slowly and ambiguously.
 */
async function goToTheLanding(page: Page): Promise<void> {
    await page.evaluate(() => (window as any).__pmdTestApi.openRoad('south'));
    await page.waitForFunction(
        () => (window as any).__pmdTestApi.currentScene() === 'DistrictSouthScene',
        { timeout: 60_000 },
    );
    await page.waitForFunction(
        () =>
            !!(window as any).__pmdTestApi.playerPos() &&
            !!(window as any).__pmdTestApi.districtStations(),
        { timeout: 60_000 },
    );
    // The `[E]` layer itself, straight from the scene — see the header.
    await expect
        .poll(async () => (await districtStations(page)).promptReady, {
            message: 'the Landing never built its walk-up prompt',
            timeout: 30_000,
        })
        .toBe(true);
    // …and the arrow keys have to BE the player's. The pond's own unlock
    // scene plays on ARRIVAL here now (doc 27 §1) and Act 1's on hub entry;
    // `enterHub` spends both, and this is the guard for anything else the map
    // opens with — a probe pressing into a cutscene stands perfectly still and
    // reads exactly like a probe pressing into a wall (the pit spec, #606).
    await waitForPlayerControl(page, 30_000);
    // Then the fade-in: control can be the player's a frame before the scene
    // is taking presses.
    await expect(async () => {
        const before = await requirePlayerPos(page, 'the beach');
        await page.keyboard.down('ArrowDown');
        await page.waitForTimeout(150);
        await page.keyboard.up('ArrowDown');
        const after = await requirePlayerPos(page, 'the beach');
        expect(Math.abs(after.y - before.y)).toBeGreaterThan(0);
    }).toPass({ timeout: 15_000 });
    // The spring is the station on the way down, and the first one whose
    // keeper finishes loading — walking past it is how we learn the prompt
    // layer is live without touching the pier this test is about.
    const { stations } = await districtStations(page);
    const spring = stations.find(s => s.key === 'spring');
    expect(spring, 'no spring station to gate on').toBeDefined();
    // East of the plinth first (a 24² collider at 240,312 — `south-obstacles`),
    // then up against it. The second leg is what makes the prompt assertion
    // sound: it is the PLINTH that stops the walker, ~20px off the anchor,
    // rather than a tolerance trying to out-resolve a key press
    // (`INPUT_STEP_PX`) at a point 40px away from the station whose 56px
    // radius is being tested.
    await walkTo(page, { x: spring!.x + 40, y: spring!.y }, 'east of the spring plinth', 24);
    await walkTo(page, spring!, 'up to the spring', 40);
    await expect
        .poll(async () => (await districtStations(page)).prompt, { timeout: 20_000 })
        .toBe('spring');
}

test.describe('Whiscash Pond is walkable to (doc 27 / doc 32 §6 H3)', () => {
    test('the player walks out onto the pier, and the prompt follows', async ({ page }) => {
        // Two maps and their sprites off the CDN, on a runner that renders in
        // software. Not 240s: every walk in here is bounded and fails inside
        // 20s with its trail (`helpers/walk.ts`), so a timeout this size can
        // only ever be a staging wait — and three retries of one must still
        // fit in a shard's budget (job-608: this spec and its neighbour cost
        // shard 3 twelve of its 24.5 minutes).
        test.setTimeout(120_000);
        await waitForTestApi(page);
        test.skip(!(await assetsReachable(page)), 'game asset CDN unreachable here');
        await enterHub(page);
        await goToTheLanding(page);

        const { stations } = await districtStations(page);
        const pond = stations.find(s => s.key === 'pond');
        expect(pond, 'the Landing has no pond station').toBeDefined();
        const away = await requirePlayerPos(page, 'the pier');
        // The bug was a station nobody could get to, so the probe starting
        // point has to be a real walk away from it.
        expect(Math.hypot(away.x - pond!.x, away.y - pond!.y)).toBeGreaterThan(STATION_RADIUS);
        expect((await districtStations(page)).prompt).not.toBe('pond');

        // Out onto the boards, from the beach — the one side a dock has. The
        // deck ends at y 472, so the walking sprite parks ~20px short of the
        // point, well inside the walk-up radius.
        // At the station, not 24px short of it: the pier's own end collider
        // parks the walker ~20px off the anchor (see `goToTheLanding`).
        const onPier = await walkTo(page, pond!, 'the end of the pier', 40);
        expect(Math.hypot(onPier.x - pond!.x, onPier.y - pond!.y)).toBeLessThan(STATION_RADIUS);
        await expect
            .poll(async () => (await districtStations(page)).prompt, { timeout: 20_000 })
            .toBe('pond');

        // Back up the beach: the prompt CLEARS, so "it says pond" is not a
        // value that was never recomputed…
        await walkTo(page, { x: pond!.x, y: pond!.y - 120 }, 'back up the beach', 32);
        await expect
            .poll(async () => (await districtStations(page)).prompt, { timeout: 20_000 })
            .not.toBe('pond');

        // …and back out again, which is the walk a player actually makes.
        const again = await walkTo(page, pond!, 'the pier again', 40);
        expect(Math.hypot(again.x - pond!.x, again.y - pond!.y)).toBeLessThan(STATION_RADIUS);
        await expect
            .poll(async () => (await districtStations(page)).prompt, { timeout: 20_000 })
            .toBe('pond');

        // …and the walk-up actually opens Whiscash, by the key a player presses
        await page.keyboard.press('KeyE');
        await expect(page.getByRole('dialog', { name: 'Whiscash Pond' })).toBeVisible({
            timeout: 20_000,
        });
    });
});
