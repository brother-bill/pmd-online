import { test, expect } from '../helpers/fixtures';
import { enterDungeon } from '../helpers/boot';

/**
 * Status conditions e2e (doc 11 §4): a live dungeon encounter where the
 * player gets poisoned — through the real StatusEngine (doc 07) via the
 * dev-only test api — asserting the message-log line and the HUD status
 * chip, plus the store snapshot.
 *
 * Requires the game asset CDN (tilesets/sprites); the whole suite skips
 * itself when assets are unreachable (e.g. CI without the asset host).
 */

// NOTE: page.evaluate callbacks serialize into the browser — reference the
// hook via window inside each callback, never via Node-scope helpers.



test.describe('status conditions in a live dungeon', () => {
    test('poison shows the log line and the HUD status chip', async ({ game }) => {
        const { page } = game;
        await game.skipWithoutAssets();


        await enterDungeon(page);

        // The dungeon scene builds floor 1 and starts the turn engine
        await page.waitForFunction(
            () => {
                const api = (window as any).__pmdTestApi;
                const state = api.dungeonState();
                return state.dungeonActive && state.player !== null;
            },
            { timeout: 60_000 },
        );

        // Act: apply poison through the real StatusEngine (immunity matrix,
        // one-major rule, HUD sync all exercised — doc 07)
        const applied = await page.evaluate(() =>
            (window as any).__pmdTestApi.applyStatusToPlayer('poison'),
        );
        expect(applied).toBe(true);

        // The message log types out the StatusEngine's apply message
        await expect(
            page.locator(
                'app-chat-widget .message[aria-label="Charmander was poisoned!"]',
            ),
        ).toBeVisible({ timeout: 30_000 });

        // The HUD status panel shows the poison chip
        await expect(
            page.locator('app-dungeon-status-panel .status-badge', { hasText: 'Poison' }),
        ).toBeVisible();

        // And the store snapshot agrees (statuses + message history)
        const state = await page.evaluate(() => (window as any).__pmdTestApi.dungeonState());
        expect(
            state.player.statuses?.some((s: { type: string }) => s.type === 'poison'),
        ).toBe(true);
        expect(state.messages).toContain('Charmander was poisoned!');

        // A second major status is rejected while poison holds (PMD rule)
        expect(
            await page.evaluate(() => (window as any).__pmdTestApi.applyStatusToPlayer('burn')),
        ).toBe(false);
    });
});
