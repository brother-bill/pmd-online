import type { Route } from '@playwright/test';
import { test, expect } from '../helpers/fixtures';

/**
 * The player counter (#3524): "1,234 rescue teams · 37 playing now" over
 * the title screen's legal line, and the square's "37 playing now" badge
 * (with its one-line hint on meeting others, owner 2026-12-02) under its
 * clock on arrival, which fades away after a few seconds (owner
 * 2026-11-03), from `GET /api/pmd/population` answered here by a stub. The
 * two stats in the Zosma row are asserted in `zosma-party.spec.ts`, the one
 * spec with a world to show them.
 *
 * What only a browser shows is the seam: the real fetch reaching the route,
 * the count landing in the title's canvas footer (a readable world label,
 * redrawn by `TitleScene.onUpdate` when the count arrives) and in the
 * square's DOM badge once the loading curtain lifts. The rules (which parts
 * show, the floor of three, plural and number format, the badge's timing and
 * its reduced-motion path, the poll and its visibility pause, the heartbeat
 * and the install id) are unit-pinned in `population.spec.ts`,
 * `hub-online-badge.component.spec.ts`, `population.service.spec.ts`,
 * `heartbeat-scheduler.spec.ts`, `presence-heartbeat.service.spec.ts` and
 * `install-id.service.spec.ts`.
 *
 * Not tagged @smoke: the tier is a fixed twelve, and a new smoke test
 * replaces one rather than joining them (CLAUDE.md, "Two tiers"). One test
 * on the shared page, no boot of its own: the title is brought up over the
 * square (`showTitleScreen`), Enter goes on to the menu, and Play walks back
 * into the square, where the fixture's next reset finds it.
 */

/** api-time's body (`PopulationResponseSchema`). */
const POPULATION = { online: 37, inTown: 12, totalPlayers: 900, totalTrainers: 1234, at: '2026-11-02T12:00:00.000Z' };

// NOTE: page.evaluate callbacks serialize into the browser — reference the
// hook via window inside each callback, never via a Node-scope helper.

test('the title footer shows rescue teams and players playing now, and the square flashes that count', async ({ game }) => {
    await game.skipWithoutAssets();
    const { page } = game;

    const answer = (route: Route) =>
        route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(POPULATION) });
    await page.route('**/api/pmd/population', answer);
    try {
        const started = await page.evaluate(() => (window as any).__pmdTestApi.showTitleScreen() as boolean);
        expect(started, 'no scene to start the title from').toBe(true);
        await page.waitForFunction(() => (window as any).__pmdTestApi.currentScene() === 'TitleScene');

        // The footer is canvas text: read it off the scene's world labels.
        await expect
            .poll(
                async () => {
                    const report = await page.evaluate(() => (window as any).__pmdTestApi.worldTextSizes());
                    const texts = (report?.texts ?? []) as { text: string; visible: boolean; readable: boolean }[];
                    return texts.find(t => t.text.includes('rescue teams')) ?? null;
                },
                { message: 'the title footer never drew the counter', timeout: 15_000 },
            )
            .toMatchObject({ visible: true, readable: true, text: expect.stringMatching(/^1,234 rescue teams · 37 playing now\n/) });

        await page.keyboard.press('Enter');
        await page.waitForFunction(() => (window as any).__pmdTestApi.currentScene() === 'MainMenuScene', undefined, {
            timeout: 30_000,
        });
        await page.getByRole('option', { name: /^play$/i }).click();
        await page.waitForFunction(() => (window as any).__pmdTestApi.currentScene() === 'HubWorldScene', undefined, {
            timeout: 30_000,
        });

        // The square shows the live count alone (its hint under it), under
        // the clock, then lets it go: the badge fades and leaves the DOM.
        const badge = page.getByTestId('hub-online');
        await expect(badge.getByTestId('hub-online-count')).toHaveText('37 playing now');
        await expect(badge).toBeVisible();
        await expect(badge).toBeHidden({ timeout: 15_000 });
    } finally {
        await page.unroute('**/api/pmd/population', answer);
    }
});
