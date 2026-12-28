import { test, expect } from '../helpers/fixtures';
import type { Page } from '@playwright/test';
import { enterPlot } from '../helpers/boot';
import { playerPos, waitForPlayerControl, walkIntoExit } from '../helpers/walk';
import { advanceReadyLine } from '../helpers/tutorial-story';

/**
 * The west road still goes both ways (doc 22 §2, doc 32 §6 H1, doc 33 §3 W5a).
 *
 * H1 moved the plot's whole map layer onto `DistrictScene`; W5a moved the
 * ground itself onto one of PMD's friend-area camps, chosen by the player. In
 * both cases the promise is the same: the road home still works. The unit
 * specs cover the numbers — including, on every camp, that holding the road
 * home's own intent key from the arrival point carries the walker's body into
 * the `hub` rect (`terrain-station-reach.spec.ts`). What they cannot cover is
 * the handoff, because it is a Phaser camera fade, a scene transition and a
 * spawn point picked from arrival data — and after W5a it is also a MAP chosen
 * from a save read between `preload` and the first `add.image`.
 *
 * So this takes the road out with `openRoad` (the hub's side of the handoff
 * is `landing-round-trip`'s, which walks it), then holds the key INTO the
 * camp's `hub` rect and checks the square catches the player at `spawn-west`
 * rather than at the square's middle. Coming home has to be the real trigger,
 * since "walked into the rect with intent" is exactly the rule a rebase could
 * drop while every other assertion stayed green — and a scene that never
 * transitions cannot pass it the way a frozen one could, because
 * `maybeDepart` also wants a MOVING body.
 *
 * Canvas + CDN test, so it skips itself when the asset host is unreachable,
 * like the rest of the canvas suite.
 */

// NOTE: page.evaluate callbacks serialize into the browser — reference the
// hook via window inside each callback, never via Node-scope helpers.

/**
 * Square v5's `spawn-west` (every player's square since 2026-10-23): the
 * plot-arrival point, 24 px inside the west road's mouth, [0,292,12,44] on
 * the live contract (`v4ReturnSpawn`).
 */
const WEST_SPAWN = { x: 36, y: 314 };
/** v5's own centre spawn (`v4Spawn`: between the road mouths), for the "it was NOT a cold start" check. */
const CENTRE_SPAWN = { x: 504, y: 309 };

/** Which square is standing (`__pmdTestApi.squareV5`): 'v5' for every player, null on the shipped fallback. */
function squareLayout(page: Page): Promise<string | null> {
    return page.evaluate(() => (window as any).__pmdTestApi.squareV5()?.layout ?? null);
}

function currentScene(page: Page): Promise<string | null> {
    return page.evaluate(() => (window as any).__pmdTestApi.currentScene());
}

test.describe.configure({ mode: 'serial' });

test.describe('the plot round trip (doc 32 §6 H1)', () => {
    test('hub → plot → hub, and the square catches the player at spawn-west', { tag: '@smoke' }, async ({ game }) => {
        const { page } = game;
        await game.skipWithoutAssets();

        // The square every player stands in is v5, off the CDN, with no
        // flag, `?dev` or pin: the deploy tier's check that the default
        // square loads (owner 2026-10-23).
        await expect.poll(() => squareLayout(page), { timeout: 30_000 }).toBe('v5');

        // Down the west road. The road's own gate is the hub's business and is
        // covered there; what matters here is that the plot comes up.
        await enterPlot(page);

        // The camp's own spawn point, off its "Stations" layer. Which camp
        // that is belongs to the save, so this reads the base rather than
        // carrying a copy of a coordinate that moves with the pick.
        const base = await page.evaluate(() => (window as any).__pmdTestApi.plotBase());
        expect(base.terrain).toBe('forest'); // a fresh save has never picked
        // Against the camp's DECLARED spawn, never a copy of it. This assertion
        // used to carry `{ x: 252, y: 440 }` and silently went stale the day the
        // reciprocal-arrivals change moved every camp — the unit specs moved
        // with it and this one did not, because automated agent jobs skip e2e.
        await expect(async () => {
            expect(await playerPos(page)).toEqual(base.spawn);
        }).toPass({ timeout: 30_000 });
        // The painted districts' framing (doc 32 §2), not the 16px maps' 4.
        expect(await page.evaluate(() => (window as any).__pmdTestApi.cameraZoom())).toBe(3);

        // Which way the road home lies is the CAMP's business, read off its
        // own map rather than assumed. This walk used to head south on a
        // hard-coded ArrowDown; the forest camp's `hub` rect has been on its
        // EAST side since the camps were re-cut, so the walker spent its whole
        // budget pressed against the southern tree line — green unit specs the
        // whole time, because automated agent jobs skip e2e.
        // Read AFTER the spawn assertion above: `spawn` comes off the
        // descriptor and is there the moment the scene is, but the exit rects
        // are mounted with the map a beat later.
        const hub: { x: number; y: number; w: number; h: number } = await page.evaluate(
            () => (window as any).__pmdTestApi.plotBase().exits.hub,
        );
        expect(hub, 'the camp declares a way home').toBeTruthy();
        const toward = hub.x + hub.w / 2 > base.spawn.x ? 'ArrowRight' : 'ArrowLeft';
        expect(await currentScene(page)).toBe('PlotScene');

        // INTO the exit: the fade-out runs and the square takes over. Held
        // until the scene changes, and bounded — never a timed hold. (The
        // other half of the rule — standing IN the rect without walking must
        // not depart — cannot be staged from here: the rect is the only way
        // out, so every body that reaches it walked in. It is the base
        // class's `maybeDepart` intent check, which `guild-grounds-round-trip`
        // holds to: its arrival point is inside the road home.)
        await waitForPlayerControl(page, 30_000);
        await walkIntoExit(page, toward, 'HubWorldScene');

        // The arrival spawn — the whole point of `{ from: 'plot' }` surviving
        // the rebase. Measured with a tolerance because the walker keeps its
        // last input for a step or two after the transition.
        // Polled: the scene key flips before the walker exists (the leader's
        // sheet is a CDN fetch), so `playerPos()` is null for a beat.
        await expect(async () => {
            const back = await playerPos(page);
            expect(back).not.toBeNull();
            expect(Math.abs(back!.x - WEST_SPAWN.x)).toBeLessThan(48);
            expect(Math.abs(back!.y - WEST_SPAWN.y)).toBeLessThan(48);
            // …and emphatically not the cold-start spawn in the middle of the square.
            expect(
                Math.hypot(back!.x - CENTRE_SPAWN.x, back!.y - CENTRE_SPAWN.y),
            ).toBeGreaterThan(100);
        }).toPass({ timeout: 30_000 });
        // …on v5 again: the session learned nothing that sends it back to the old square.
        expect(await squareLayout(page)).toBe('v5');
    });

    /**
     * A road out never ends on a black screen with no way out (owner prod
     * 2026-11-28: the camp faded to black walking toward the plaza and
     * stayed there, the yard's Decorate still drawn). Whatever the road
     * waits on can fail or never answer, so `__pmdTestApi.breakNextHandoff`
     * makes the camp's next handoff do each: `'reject'` answers an error, as
     * a request that came back 504 does, and `'hang'` never answers, which
     * the road's own time limit (`BALANCE.sceneLoading.roadOutLimitMs`)
     * ends. Each time the camp must come back faded in, with its walker, its
     * Decorate and one line saying the road did not open; walking in again
     * is the retry, and it goes.
     *
     * The first walk starts the moment the walker is free, which is before
     * the camp's arrival curtain has lifted, and the road home is a step from
     * the spawn: a refused road is often given back under that curtain. The
     * line then waits for it to lift (`DistrictScene.sayRoadStalled`). Until
     * 2026-12-01 it was dropped instead, and this test failed on every run
     * on a box whose curtain lifted a little later than the refusal landed.
     */
    test('a road out that fails or never answers gives the camp back, and walking in again goes', async ({ game }) => {
        const { page } = game;
        await game.skipWithoutAssets();
        await enterPlot(page);
        await waitForPlayerControl(page, 30_000);
        const base = await page.evaluate(() => (window as any).__pmdTestApi.plotBase());
        const hub: { x: number; w: number } = base.exits.hub;
        const toward = hub.x + hub.w / 2 > base.spawn.x ? 'ArrowRight' : 'ArrowLeft';
        const decorate = page.locator('app-hud-dock, app-view-3d-camera-tools').getByRole('button', { name: /Decorate$/ });
        await expect(decorate).toBeVisible();
        const cover = () => page.evaluate(() => (window as any).__pmdTestApi.cameraEffects()?.cover ?? null);

        for (const mode of ['reject', 'hang'] as const) {
            expect(await page.evaluate(how => (window as any).__pmdTestApi.breakNextHandoff(how), mode)).toBe(true);
            // Held only until the road takes the walker, so the line below is
            // the road's answer and not a second walk in.
            await page.keyboard.down(toward);
            try {
                await page.waitForFunction(() => (window as any).__pmdTestApi.walkerInput()?.inputLocked === true);
            } finally {
                await page.keyboard.up(toward);
            }
            // The yard's Decorate goes with the camp at the start of the fade
            // (seen while the road hangs; a rejected one is back in a blink).
            if (mode === 'hang') await expect(decorate).toBeHidden();
            await advanceReadyLine(page, { shows: 'The road didn\'t open' });
            expect(await currentScene(page), `${mode}: still on the camp`).toBe('PlotScene');
            await waitForPlayerControl(page);
            await expect.poll(cover, { message: `${mode}: the camp faded back in` }).toBe(0);
            await expect(decorate).toBeVisible();
        }

        // The retry is the road itself.
        await walkIntoExit(page, toward, 'HubWorldScene');
    });
});
