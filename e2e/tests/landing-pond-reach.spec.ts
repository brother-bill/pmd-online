import { test, expect } from '@playwright/test';
import type { Page } from '@playwright/test';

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

function playerPos(page: Page): Promise<{ x: number; y: number }> {
    return page.evaluate(() => (window as any).__pmdTestApi.playerPos());
}

/** The Landing's live station points and the prompt it resolved this frame. */
function districtStations(page: Page): Promise<{
    stations: { key: string; x: number; y: number }[];
    prompt: string | null;
    promptReady: boolean;
}> {
    return page.evaluate(() => (window as any).__pmdTestApi.districtStations());
}

/**
 * Closed-loop walk: press toward the target in short bursts and re-read the
 * real position between them, instead of open-loop "hold left for 750ms".
 * A held key that a collider is eating looks identical to one that is
 * working, which is the whole failure mode under test.
 */
async function walkTo(
    page: Page,
    target: { x: number; y: number },
    label: string,
    /**
     * How close counts as arrived.
     *
     * 20px, not 8: a burst cannot be shorter than the CDP `keyboard.up` round
     * trip, so on a loaded box the walker's smallest possible step is ~25px
     * and a tighter band is a target it steps over in both directions
     * forever. What each caller actually asserts is that the walk ended
     * within the 56px walk-up radius, and the approach points below are 30px
     * out — so 30 + 20 still clears it. Looser again for a staging waypoint
     * nothing is asserted about.
     */
    tolerance = 20,
): Promise<{ x: number; y: number }> {
    const trail: string[] = [];
    let last = await playerPos(page);
    let stalled = 0;
    /** Measured px per commanded ms — starts at the walker's nominal speed. */
    let pxPerMs = 160 / 1000;
    for (let step = 0; step < 80; step++) {
        const at = await playerPos(page);
        trail.push(`(${at.x},${at.y})`);
        const dx = target.x - at.x;
        const dy = target.y - at.y;
        if (Math.hypot(dx, dy) <= tolerance) return at;
        // Not moving at all for several bursts means something is in the way
        stalled = Math.hypot(at.x - last.x, at.y - last.y) < 1 ? stalled + 1 : 0;
        expect(
            stalled,
            `walking to ${label} (${target.x},${target.y}) stalled at (${at.x},${at.y}) — ` +
                `trail ${trail.slice(-12).join(' → ')}`,
        ).toBeLessThan(6);
        last = at;

        // Per-axis dead zone well under the radial tolerance: at 4px each
        // axis can still be inside its own dead zone while the diagonal is
        // outside `tolerance`, and then no key gets pressed and the walk
        // "stalls" on open ground.
        const keys: string[] = [];
        if (Math.abs(dx) > 3) keys.push(dx > 0 ? 'ArrowRight' : 'ArrowLeft');
        if (Math.abs(dy) > 3) keys.push(dy > 0 ? 'ArrowDown' : 'ArrowUp');
        // Aim the burst at the remaining distance — but at the rate the
        // walker MEASURABLY moves at, not at its nominal 160px/s.
        //
        // A burst is `keyboard.down`, a wait, `keyboard.up`, and the key stays
        // down across the CDP round trip on that last call: on a loaded box
        // that is another ~200ms of walking, so a burst commanded for 30px
        // travels 60 and the walk oscillates across its own target forever
        // instead of converging. Dividing by what the last burst actually
        // achieved folds that latency in and the steps shrink as they should.
        const burst = Math.min(220, Math.max(20, Math.hypot(dx, dy) / pxPerMs));
        const from = at;
        for (const key of keys) await page.keyboard.down(key);
        await page.waitForTimeout(burst);
        for (const key of keys) await page.keyboard.up(key);
        await page.waitForTimeout(50);
        const to = await playerPos(page);
        const moved = Math.hypot(to.x - from.x, to.y - from.y);
        // Only learn from a burst that actually moved: a burst spent against
        // a collider would teach the walk that it is infinitely slow.
        if (moved > 4) pxPerMs = moved / burst;
    }
    const at = await playerPos(page);
    throw new Error(
        `never reached ${label} (${target.x},${target.y}); stopped at (${at.x},${at.y}) — ` +
            `trail ${trail.slice(-12).join(' → ')}`,
    );
}

/** Enter the hub with the pond remembered and the entry cutscenes spent. */
async function enterHub(page: Page): Promise<void> {
    await page.evaluate(() => (window as any).__pmdTestApi.completeQuiz('Docile', 'Charmander'));
    // The pond's own unlock scene (doc 27 §1) plays on ARRIVAL at the Landing
    // now and A1-1 on hub entry; both own the input while they run, and this
    // probe is about the walk, so both are already spent when we get there.
    await page.evaluate(() => (window as any).__pmdTestApi.markStoryBeat('square.pond'));
    await page.evaluate(() => (window as any).__pmdTestApi.markStoryBeat('act1.awakening'));

    await page.getByRole('option', { name: /^play/i }).click();
    await page.waitForFunction(
        () => (window as any).__pmdTestApi.currentScene() === 'HubWorldScene',
        { timeout: 90_000 },
    );
    // The player sprite is an async CDN load; the station table lands with it
    await page.waitForFunction(
        () =>
            !!(window as any).__pmdTestApi.playerPos() &&
            !!(window as any).__pmdTestApi.hubStations(),
        { timeout: 90_000 },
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
        { timeout: 90_000 },
    );
    await page.waitForFunction(
        () =>
            !!(window as any).__pmdTestApi.playerPos() &&
            !!(window as any).__pmdTestApi.districtStations(),
        { timeout: 90_000 },
    );
    // The `[E]` layer itself, straight from the scene — see the header.
    await expect
        .poll(async () => (await districtStations(page)).promptReady, {
            message: 'the Landing never built its walk-up prompt',
            timeout: 60_000,
        })
        .toBe(true);
    // …and the fade-in has to finish before a keypress is the player's
    await expect(async () => {
        const before = await playerPos(page);
        await page.keyboard.down('ArrowDown');
        await page.waitForTimeout(150);
        await page.keyboard.up('ArrowDown');
        const after = await playerPos(page);
        expect(Math.abs(after.y - before.y)).toBeGreaterThan(0);
    }).toPass({ timeout: 30_000 });
    // The spring is the station on the way down, and the first one whose
    // keeper finishes loading — walking past it is how we learn the prompt
    // layer is live without touching the pier this test is about.
    const { stations } = await districtStations(page);
    const spring = stations.find(s => s.key === 'spring');
    expect(spring, 'no spring station to gate on').toBeDefined();
    await walkTo(page, { x: spring!.x + 40, y: spring!.y }, 'past the spring plinth', 24);
    await expect
        .poll(async () => (await districtStations(page)).prompt, { timeout: 60_000 })
        .toBe('spring');
}

test.describe('Whiscash Pond is walkable to (doc 27 / doc 32 §6 H3)', () => {
    test('the player walks out onto the pier, and the prompt follows', async ({ page }) => {
        test.setTimeout(180_000); // real asset loads (two maps + sprites)
        await waitForTestApi(page);
        test.skip(!(await assetsReachable(page)), 'game asset CDN unreachable here');
        await enterHub(page);
        await goToTheLanding(page);

        const { stations } = await districtStations(page);
        const pond = stations.find(s => s.key === 'pond');
        expect(pond, 'the Landing has no pond station').toBeDefined();
        const away = await playerPos(page);
        // The bug was a station nobody could get to, so the probe starting
        // point has to be a real walk away from it.
        expect(Math.hypot(away.x - pond!.x, away.y - pond!.y)).toBeGreaterThan(STATION_RADIUS);
        expect((await districtStations(page)).prompt).not.toBe('pond');

        // Out onto the boards, from the beach — the one side a dock has. The
        // deck ends at y 472, so the walking sprite parks ~20px short of the
        // point, well inside the walk-up radius.
        const onPier = await walkTo(page, { x: pond!.x, y: pond!.y - 24 }, 'the end of the pier');
        expect(Math.hypot(onPier.x - pond!.x, onPier.y - pond!.y)).toBeLessThan(STATION_RADIUS);
        await expect
            .poll(async () => (await districtStations(page)).prompt, { timeout: 30_000 })
            .toBe('pond');

        // Back up the beach: the prompt CLEARS, so "it says pond" is not a
        // value that was never recomputed…
        await walkTo(page, { x: pond!.x, y: pond!.y - 120 }, 'back up the beach', 32);
        await expect
            .poll(async () => (await districtStations(page)).prompt, { timeout: 30_000 })
            .not.toBe('pond');

        // …and back out again, which is the walk a player actually makes.
        const again = await walkTo(page, { x: pond!.x, y: pond!.y - 24 }, 'the pier again');
        expect(Math.hypot(again.x - pond!.x, again.y - pond!.y)).toBeLessThan(STATION_RADIUS);
        await expect
            .poll(async () => (await districtStations(page)).prompt, { timeout: 30_000 })
            .toBe('pond');

        // …and the walk-up actually opens Whiscash, by the key a player presses
        await page.keyboard.press('KeyE');
        await expect(page.getByRole('dialog', { name: 'Whiscash Pond' })).toBeVisible({
            timeout: 20_000,
        });
    });
});
