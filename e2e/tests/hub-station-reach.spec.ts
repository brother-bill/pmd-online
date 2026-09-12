import { test, expect } from '@playwright/test';
import type { Page } from '@playwright/test';

/**
 * Whiscash Pond is reachable ON FOOT (doc 08 / doc 27).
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
 * It walks in from THREE sides — north off the bridge road, east across the
 * square, and south from below — because the bug class is directional: a
 * station can be perfectly reachable from the one side someone tested and
 * walled off from the rest. (Whether every octant has standable ground is
 * geometry, and `hub-station-reach.spec.ts` proves that offline against the
 * map's own collider layer for all 24 stations. This proves the walk.)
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
            const url = (window as any).__pmdTestApi.assetUrl('feature/hub-world/5327.png');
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

function hubStations(page: Page): Promise<{
    stations: { key: string; x: number; y: number }[];
    prompt: string | null;
}> {
    return page.evaluate(() => (window as any).__pmdTestApi.hubStations());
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
): Promise<{ x: number; y: number }> {
    const tolerance = 8;
    const trail: string[] = [];
    let last = await playerPos(page);
    let stalled = 0;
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
        // Walk speed is 160px/s; aim the burst at the remaining distance so
        // the last few steps are small rather than overshooting forever.
        const burst = Math.min(220, Math.max(30, (Math.hypot(dx, dy) / 160) * 1000));
        for (const key of keys) await page.keyboard.down(key);
        await page.waitForTimeout(burst);
        for (const key of keys) await page.keyboard.up(key);
        await page.waitForTimeout(50);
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
    // The pond's own unlock scene (doc 27 §1) and A1-1 both play on hub
    // ENTRY and both own the input while they run — this probe is about the
    // walk, not about them, so both are already spent when we arrive.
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
    // …and the fade-in has to finish before a keypress is the player's
    await expect(async () => {
        const before = await playerPos(page);
        await page.keyboard.down('ArrowRight');
        await page.waitForTimeout(150);
        await page.keyboard.up('ArrowRight');
        const after = await playerPos(page);
        expect(Math.abs(after.x - before.x)).toBeGreaterThan(0);
    }).toPass({ timeout: 30_000 });
}

/**
 * Wait until the square can prompt AT ALL, by walking to the station next to
 * the spawn and watching for its name.
 *
 * `createStations` awaits a CDN sprite load for each of the fourteen station
 * NPCs and only then builds the prompt text object — and `updateStationPrompt`
 * returns early while that object is missing, so for the first seconds in the
 * hub EVERY station reads as "no prompt". Without this gate the probe races
 * that warm-up and reports the pond unreachable when it is merely early.
 * Doubles as a second reachability check on a second station.
 */
async function waitForPromptsToWork(page: Page): Promise<void> {
    const { stations } = await hubStations(page);
    const rps = stations.find(s => s.key === 'rps');
    expect(rps, 'no rps station to gate on').toBeDefined();
    await walkTo(page, { x: rps!.x, y: rps!.y }, "Munchlax's hand game by the spawn");
    await expect
        .poll(async () => (await hubStations(page)).prompt, { timeout: 60_000 })
        .toBe('rps');
}

test.describe('Whiscash Pond is walkable to (doc 27)', () => {
    test('the player walks to the pond from three sides and it opens', async ({ page }) => {
        test.setTimeout(180_000); // real asset loads (tileset + sprites)
        await waitForTestApi(page);
        test.skip(!(await assetsReachable(page)), 'game asset CDN unreachable here');
        await enterHub(page);
        const spawn = await playerPos(page);
        await waitForPromptsToWork(page);

        const { stations } = await hubStations(page);
        const pond = stations.find(s => s.key === 'pond');
        expect(pond, 'the hub has no pond station — is BALANCE.fishingEnabled off?').toBeDefined();
        // The bug was a station nobody could get to, so the probe starting
        // point has to be a real walk away from it.
        expect(Math.hypot(spawn.x - pond!.x, spawn.y - pond!.y)).toBeGreaterThan(STATION_RADIUS);

        // Approach 1 — from the NORTH, stepping off the bridge road.
        const north = await walkTo(page, { x: pond!.x, y: pond!.y - 40 }, 'the pond from the north');
        expect(Math.hypot(north.x - pond!.x, north.y - pond!.y)).toBeLessThan(STATION_RADIUS);
        expect((await hubStations(page)).prompt).toBe('pond');

        // Approach 2 — from the EAST, in across the open grass. Going the
        // long way round first proves the prompt CLEARS, so "it says pond"
        // is not just a value that was never recomputed.
        await walkTo(page, { x: pond!.x + 140, y: pond!.y }, 'a clear spot east of the pond');
        expect((await hubStations(page)).prompt).not.toBe('pond');
        const east = await walkTo(page, { x: pond!.x + 40, y: pond!.y }, 'the pond from the east');
        expect(Math.hypot(east.x - pond!.x, east.y - pond!.y)).toBeLessThan(STATION_RADIUS);
        expect((await hubStations(page)).prompt).toBe('pond');

        // Approach 3 — from the SOUTH, up the river bank.
        const south = await walkTo(page, { x: pond!.x, y: pond!.y + 40 }, 'the pond from the south');
        expect(Math.hypot(south.x - pond!.x, south.y - pond!.y)).toBeLessThan(STATION_RADIUS);
        expect((await hubStations(page)).prompt).toBe('pond');

        // …and the walk-up actually opens Whiscash, by the key a player presses
        await page.keyboard.press('KeyE');
        await expect(page.getByRole('dialog', { name: 'Whiscash Pond' })).toBeVisible({
            timeout: 20_000,
        });
    });
});
