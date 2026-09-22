import { test, expect } from '@playwright/test';
import type { Page } from '@playwright/test';
import { APP_URL } from '../helpers/app-url';

/**
 * The west road still goes both ways (doc 22 §2, doc 32 §6 H1, doc 33 §3 W5a).
 *
 * H1 moved the plot's whole map layer onto `DistrictScene`; W5a moved the
 * ground itself onto one of PMD's friend-area camps, chosen by the player. In
 * both cases the promise is the same: the road home still works. The unit
 * specs cover the numbers; what they cannot cover is the handoff, because it
 * is a Phaser camera fade, a scene transition and a spawn point picked from
 * arrival data — and after W5a it is also a MAP chosen from a save read
 * between `preload` and the first `add.image`.
 *
 * So this walks it: down the road, across the camp, INTO its `hub` rect, and
 * checks the square catches the player at `spawn-west` rather than at the
 * square's middle. Deliberately a walk and not a hook — `openPlot()` is how
 * the player gets OUT here (the road itself is the hub's, already covered),
 * but coming home has to be the real trigger, since "walked into the rect
 * with intent" is exactly the rule a rebase could drop while every other
 * assertion stayed green.
 *
 * Canvas + CDN test, so it skips itself when the asset host is unreachable,
 * like the rest of the canvas suite.
 */

// NOTE: page.evaluate callbacks serialize into the browser — reference the
// hook via window inside each callback, never via Node-scope helpers.

/**
 * The square's `spawn-west` — the plot-arrival spawn point, in the middle of
 * the fence gap the west road runs out through (W1 moved it down from y 236,
 * which was beside the bush above the upper fence).
 */
const WEST_SPAWN = { x: 20, y: 306 };
/** The square's own centre spawn, for the "it was NOT a cold start" check. */
const CENTRE_SPAWN = { x: 300, y: 300 };

async function waitForTestApi(page: Page): Promise<void> {
    await page.goto(APP_URL);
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

test.describe('the plot round trip (doc 32 §6 H1)', () => {
    test('hub → plot → hub, and the square catches the player at spawn-west', async ({
        page,
    }) => {
        test.setTimeout(180_000); // quiz + hub staging + the plot scene
        await waitForTestApi(page);
        test.skip(!(await assetsReachable(page)), 'game asset CDN unreachable here');

        await page.evaluate(() =>
            (window as any).__pmdTestApi.completeQuiz('Docile', 'Charmander'),
        );
        await page.getByRole('option', { name: /^play$/i }).click();
        await page.waitForFunction(
            () => (window as any).__pmdTestApi.currentScene() === 'HubWorldScene',
            { timeout: 90_000 },
        );

        // Down the west road. The road's own gate is the hub's business and is
        // covered there; what matters here is that the plot comes up.
        await page.evaluate(() => (window as any).__pmdTestApi.openPlot());
        await page.waitForFunction(
            () => (window as any).__pmdTestApi.currentScene() === 'PlotScene',
            { timeout: 60_000 },
        );

        // The camp's own spawn point, off its "Stations" layer. Which camp
        // that is belongs to the save, so this reads the base rather than
        // carrying a copy of a coordinate that moves with the pick.
        const base = await page.evaluate(() => (window as any).__pmdTestApi.plotBase());
        expect(base.terrain).toBe('forest'); // a fresh save has never picked
        // Against the camp's DECLARED spawn, never a copy of it. This assertion
        // used to carry `{ x: 252, y: 440 }` and silently went stale the day the
        // reciprocal-arrivals change moved every camp — the unit specs moved
        // with it and this one did not, because fleet agent jobs skip e2e.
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
        // whole time, because fleet agent jobs skip e2e.
        // Read AFTER the spawn assertion above: `spawn` comes off the
        // descriptor and is there the moment the scene is, but the exit rects
        // are mounted with the map a beat later.
        const hub: { x: number; y: number; w: number; h: number } = await page.evaluate(
            () => (window as any).__pmdTestApi.plotBase().exits.hub,
        );
        expect(hub, 'the camp declares a way home').toBeTruthy();
        const toward = hub.x + hub.w / 2 > base.spawn.x ? 'ArrowRight' : 'ArrowLeft';
        const away = toward === 'ArrowRight' ? 'ArrowLeft' : 'ArrowRight';

        // Walking AWAY does not depart, and the walker is actually walking —
        // otherwise a scene that never transitions would pass the same way a
        // frozen one does.
        await walk(page, away, 500);
        const off = await playerPos(page);
        expect(Math.abs(off!.x - base.spawn.x)).toBeGreaterThan(8);
        expect(await currentScene(page)).toBe('PlotScene');

        // Now back, INTO the exit: the fade-out runs and the square takes
        // over. (The other half of the rule — standing IN the rect without
        // walking must not depart — cannot be staged from here: the rect is
        // the only way out, so every body that reaches it walked in. It is
        // the base class's `maybeDepart` intent check, and the plot's `[E]`
        // prompt spec is where the rest of that gate is covered.)
        await walk(page, toward, 2500);
        await page.waitForFunction(
            () => (window as any).__pmdTestApi.currentScene() === 'HubWorldScene',
            { timeout: 60_000 },
        );

        // The arrival spawn — the whole point of `{ from: 'plot' }` surviving
        // the rebase. Measured with a tolerance because the walker keeps its
        // last input for a step or two after the transition.
        const back = await playerPos(page);
        expect(back).not.toBeNull();
        expect(Math.abs(back!.x - WEST_SPAWN.x)).toBeLessThan(48);
        expect(Math.abs(back!.y - WEST_SPAWN.y)).toBeLessThan(48);
        // …and emphatically not the cold-start spawn in the middle of the square.
        expect(Math.hypot(back!.x - CENTRE_SPAWN.x, back!.y - CENTRE_SPAWN.y)).toBeGreaterThan(
            100,
        );
    });
});
