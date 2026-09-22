import { test, expect } from '@playwright/test';
import type { Page } from '@playwright/test';
import { APP_URL } from '../helpers/app-url';

/**
 * Expedition board (doc 05 §4 extension): Rest parks a run; several runs
 * can wait at once (story + pit); the hub board lists them all with
 * resume/abandon/later; a resumed pit brings its level-5 copies back at
 * their parked floor.
 */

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

async function waitForDungeonLive(page: Page): Promise<void> {
    await page.waitForFunction(
        () => {
            const api = (window as any).__pmdTestApi;
            return api.dungeonState().dungeonActive && api.dungeonState().player !== null;
        },
        { timeout: 60_000 },
    );
}

async function restToHub(page: Page): Promise<void> {
    await page.keyboard.press('Tab');
    await page.getByRole('button', { name: /rest \(save & leave\)/i }).click();
    await page.waitForFunction(
        () => (window as any).__pmdTestApi.currentScene() === 'HubWorldScene',
        { timeout: 30_000 },
    );
}

test.describe('expedition board (multi-run parking)', () => {
    test('two parked runs list on the board; the pit resumes where it rested', async ({
        page,
    }) => {
        test.setTimeout(240_000);
        await waitForTestApi(page);
        test.skip(!(await assetsReachable(page)), 'game asset CDN unreachable here');

        // Arrange: quiz done, pit unlocked, story cutscene already seen
        await page.evaluate(() => (window as any).__pmdTestApi.completeQuiz('Docile', 'Charmander'));
        await page.evaluate(() => (window as any).__pmdTestApi.markCleared('tiny-woods'));
        await page.evaluate(() => (window as any).__pmdTestApi.setStoryFlag('team-alakazam-intro'));

        // Run 1: enter Tiny Woods and Rest on floor 1
        await page.getByRole('option', { name: /^play$/i }).click();
        const tinyWoods = page.getByRole('button', { name: /^\s*\d*\s*tiny woods\b/i });
        await expect(async () => {
            await page.keyboard.press('Enter');
            await expect(tinyWoods).toBeVisible({ timeout: 1000 });
        }).toPass({ timeout: 30_000 });
        await tinyWoods.click();
        await page.getByRole('button', { name: /enter!/i }).click();
        await waitForDungeonLive(page);
        await restToHub(page);

        // The board opens on hub entry with the parked run — keep it parked.
        // 60s, not 15s: currentScene() flips at scene START, but the board
        // only opens after the hub's CDN preload + create() finish — on a
        // slow-CDN CI runner that gap alone has blown a 15s expect.
        const board = page.locator('app-expedition-board-dialog');
        await expect(board).toBeVisible({ timeout: 60_000 });
        await expect(board.getByText(/tiny woods/i)).toBeVisible();
        await board.getByRole('button', { name: /^later/i }).click();

        // Run 2: enter the pit, descend to floor 2, then Rest there too
        const pitRow = page.getByRole('button', { name: /pit of \d+ trials/i });
        await expect(async () => {
            await page.keyboard.press('Enter');
            await expect(pitRow).toBeVisible({ timeout: 1000 });
        }).toPass({ timeout: 30_000 });
        await pitRow.click();
        await waitForDungeonLive(page);
        await page.evaluate(() => (window as any).__pmdTestApi.advanceFloor());
        await page.waitForFunction(
            () => (window as any).__pmdTestApi.dungeonState().floorNumber === 2,
            { timeout: 60_000 },
        );
        await restToHub(page);

        // Both expeditions wait on the board now (60s: same CDN-bound hub
        // re-entry as above)
        await expect(board).toBeVisible({ timeout: 60_000 });
        await expect(board.getByText(/tiny woods/i)).toBeVisible();
        await expect(board.getByText(/pit of \d+ trials/i)).toBeVisible();

        // Resume the pit: back to B2F with the level-5 copies intact
        await board.getByRole('button', { name: /resume pit of \d+ trials/i }).click();
        await waitForDungeonLive(page);
        const resumed = await page.evaluate(() => {
            const api = (window as any).__pmdTestApi;
            return {
                isPit: api.runState().isPit,
                floor: api.dungeonState().floorNumber,
                level: api.dungeonState().player.stats.level,
            };
        });
        expect(resumed.isPit).toBe(true);
        expect(resumed.floor).toBe(2);
        expect(resumed.level).toBeGreaterThanOrEqual(5); // parked copy, not roster

        // The tiny-woods run is STILL parked (only the pit save was consumed)
        const parked = await page.evaluate(() =>
            (window as any).__pmdTestApi.getRunState('tiny-woods'),
        );
        expect(parked).not.toBeNull();
        expect(parked.dungeonId).toBe('tiny-woods');
    });
});
