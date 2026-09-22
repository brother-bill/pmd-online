import { test, expect } from '@playwright/test';
import type { Page } from '@playwright/test';
import { APP_URL } from '../helpers/app-url';

/**
 * Canvas-driven dungeon run e2e (doc 11 §4): the REAL flow — main menu →
 * hub → dungeon gate → Tiny Woods — driven through the DOM menu, the CDK
 * dungeon-select dialog, and the Phaser scenes, asserted through
 * window.__pmdTestApi instead of pixels.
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

test.describe('dungeon run through the real scenes', () => {
    test('main menu → hub → Tiny Woods: the run goes live and quicksaves', async ({ page }) => {
        test.setTimeout(120_000); // real asset loads (tileset + sprites)
        await waitForTestApi(page);
        test.skip(!(await assetsReachable(page)), 'game asset CDN unreachable here');

        // Arrange: skip the quiz so Play routes straight to the hub
        await page.evaluate(() => (window as any).__pmdTestApi.completeQuiz('Docile', 'Charmander'));

        // Main menu is a DOM lib-game-menu — click Play
        await page.getByRole('option', { name: /^play$/i }).click();

        // The hub binds Enter → dungeon select; scene creation is async, so
        // keep knocking until the dialog answers
        const tinyWoods = page.getByRole('button', { name: /^\s*\d*\s*tiny woods\b/i });
        await expect(async () => {
            await page.keyboard.press('Enter');
            await expect(tinyWoods).toBeVisible({ timeout: 1000 });
        }).toPass({ timeout: 30_000 });
        await tinyWoods.click();

        // Party-confirmation panel (doc 08 §1): party + bag summary → Enter!
        await page.getByRole('button', { name: /enter!/i }).click();

        // The dungeon scene builds floor 1 and the turn engine's first
        // entity sync lands the player in the store snapshot
        await page.waitForFunction(
            () => {
                const api = (window as any).__pmdTestApi;
                return (
                    api.runState().dungeonId === 'tiny-woods' &&
                    api.dungeonState().dungeonActive &&
                    api.dungeonState().player !== null
                );
            },
            { timeout: 60_000 },
        );

        const dungeon = await page.evaluate(() => (window as any).__pmdTestApi.dungeonState());
        expect(dungeon.floorNumber).toBe(1);
        expect(dungeon.belly).toBe(100);
        expect(dungeon.player).not.toBeNull();
        expect(dungeon.player.stats.hp).toBeGreaterThan(0);
        expect(dungeon.player.speciesName).toBe('Charmander');

        const run = await page.evaluate(() => (window as any).__pmdTestApi.runState());
        expect(run.onBossFloor).toBe(false);
        expect(typeof run.runSeed).toBe('number');

        // The floor-boundary quicksave (doc 05 §4) went to IndexedDB.
        // (Poll with toPass — an async waitForFunction predicate returns a
        // truthy Promise immediately instead of waiting.)
        await expect(async () => {
            const s = await page.evaluate(() => (window as any).__pmdTestApi.getRunState());
            expect(s?.dungeonId).toBe('tiny-woods');
        }).toPass({ timeout: 15_000 });
        const quicksave = await page.evaluate(() => (window as any).__pmdTestApi.getRunState());
        expect(quicksave.floorNumber).toBe(1);
        expect(quicksave.runSeed).toBe(run.runSeed);
        expect(quicksave.status).toBe('active');
    });
});
