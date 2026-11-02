import type { Route } from '@playwright/test';
import { test, expect } from '../helpers/fixtures';

/**
 * The player counter (#3524): "1,234 trainers · 37 online" over the title
 * screen's legal line, and the same with "· 12 in town" under the square's
 * clock, from `GET /api/pmd/population` answered here by a stub.
 *
 * What only a browser shows is the seam: the real fetch reaching the route,
 * the count landing in the title's canvas footer (a readable world label,
 * redrawn by `TitleScene.onUpdate` when the count arrives) and in the
 * square's DOM corner. The rules (which parts show, the floor of three,
 * plural and number format, the poll and its visibility pause, the
 * heartbeat and the install id) are unit-pinned in `population.spec.ts`,
 * `population.service.spec.ts`, `heartbeat-scheduler.spec.ts`,
 * `presence-heartbeat.service.spec.ts` and `install-id.service.spec.ts`.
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

test('the title footer and the square corner show the trainer and online counts', async ({ game }) => {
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
                    return texts.find(t => t.text.includes('trainers')) ?? null;
                },
                { message: 'the title footer never drew the counter', timeout: 15_000 },
            )
            .toMatchObject({ visible: true, readable: true, text: expect.stringMatching(/^1,234 trainers · 37 online\n/) });

        await page.keyboard.press('Enter');
        await page.waitForFunction(() => (window as any).__pmdTestApi.currentScene() === 'MainMenuScene', undefined, {
            timeout: 30_000,
        });
        await page.getByRole('option', { name: /^play$/i }).click();
        await page.waitForFunction(() => (window as any).__pmdTestApi.currentScene() === 'HubWorldScene', undefined, {
            timeout: 30_000,
        });

        // The square adds the town count, under the clock.
        const corner = page.getByTestId('hub-population');
        await expect(corner).toHaveText('1,234 trainers · 37 online · 12 in town');
        await expect(corner).toBeVisible();
    } finally {
        await page.unroute('**/api/pmd/population', answer);
    }
});
