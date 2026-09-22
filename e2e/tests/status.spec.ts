import { test, expect } from '@playwright/test';
import type { Page } from '@playwright/test';
import { APP_URL } from '../helpers/app-url';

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

test.describe('status conditions in a live dungeon', () => {
    test('poison shows the log line and the HUD status chip', async ({ page }) => {
        test.setTimeout(120_000); // real asset loads (tileset + sprites)
        await waitForTestApi(page);
        test.skip(!(await assetsReachable(page)), 'game asset CDN unreachable here');

        // Arrange: Charmander leader (Fire — not poison-immune), quiz skipped
        await page.evaluate(() => (window as any).__pmdTestApi.completeQuiz('Docile', 'Charmander'));

        // Main menu → hub → Tiny Woods, same path as dungeon-run.spec
        await page.getByRole('option', { name: /^play$/i }).click();
        const tinyWoods = page.getByRole('button', { name: /^\s*\d*\s*tiny woods\b/i });
        await expect(async () => {
            await page.keyboard.press('Enter');
            await expect(tinyWoods).toBeVisible({ timeout: 1000 });
        }).toPass({ timeout: 30_000 });
        await tinyWoods.click();

        // Party-confirmation panel (doc 08 §1): party + bag summary → Enter!
        await page.getByRole('button', { name: /enter!/i }).click();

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
