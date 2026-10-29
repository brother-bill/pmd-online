import { test, expect } from '../helpers/fixtures';
import { assetsReachable, openApp, playFromMenu } from '../helpers/boot';
import { waitForPlayerControl } from '../helpers/walk';

/**
 * The square still builds when the leader's sheet is slow off the CDN.
 *
 * `DistrictScene.waitForPlayerInitialization` polled the walker's sprite for
 * five seconds and then threw. The sprite is a manifest, an AnimData file and
 * an atlas fetched from the asset host, so a connection that took longer
 * than that lost the race: `onCreate` rejected with the camera still at
 * alpha 0 and the player was left on a black square, with the walker arriving
 * a moment later into a map nobody finished building. It is what failed the
 * deploy build of 2026-10-13 (run 38332223295) on a cold worker boot, where
 * the load took 5.06s.
 *
 * So this holds every one of the leader's sprite files back for longer than
 * that old bound, and asserts the square is BUILT: the walk-up prompt layer
 * exists, which `onCreate` only makes after the walker, and nothing was
 * reported as a crash. The delay is a command to the network, not a wait:
 * nothing below sleeps, and the assertions wait on the game's own state.
 *
 * COLD BOOT: the subject is the square's FIRST build with an empty HTTP
 * cache. The shared `{ game }` page has already fetched the leader's sheet.
 */

/** Longer than the five seconds the scene used to allow. */
const SHEET_DELAY_MS = 6_000;

test('the square builds its walker when the leader sheet takes longer than 5s', async ({ page }) => {
    const crashes: string[] = [];
    page.on('pageerror', error => crashes.push(String(error)));
    page.on('console', message => {
        if (message.type() === 'error' && message.text().includes('[crash-report]')) {
            crashes.push(message.text());
        }
    });

    // Charmander is the default starter, dex 0004.
    await page.route(/\/sprites\/0004\//, async route => {
        await new Promise(resolve => setTimeout(resolve, SHEET_DELAY_MS));
        await route.continue();
    });

    await openApp(page);
    test.skip(!(await assetsReachable(page)), 'game asset CDN unreachable here');
    await playFromMenu(page, { control: false });
    await expect
        .poll(() => page.evaluate(() => (window as any).__pmdTestApi.hubStations()?.promptReady ?? false), {
            message: 'the square never finished building behind a slow leader sheet',
            timeout: 60_000,
        })
        .toBe(true);
    await waitForPlayerControl(page, 30_000);
    expect(await page.evaluate(() => (window as any).__pmdTestApi.playerPos())).toBeTruthy();
    expect(crashes, 'the square reported a crash while it waited').toEqual([]);
});
