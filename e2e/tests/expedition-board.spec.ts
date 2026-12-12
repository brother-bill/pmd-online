import { test, expect } from '../helpers/fixtures';
import type { Page } from '@playwright/test';
import { enterDungeon, openGateMap } from '../helpers/boot';

/**
 * Expedition board (doc 05 §4 extension): Rest parks a run; several runs
 * can wait at once (story + pit); the hub board lists them all with
 * resume/abandon, and its frame X keeps them all parked; a resumed pit
 * brings its level-5 copies back at their parked floor.
 */



async function waitForDungeonLive(page: Page): Promise<void> {
    await page.waitForFunction(
        () => {
            const api = (window as any).__pmdTestApi;
            // The store exposes a player before the engine finishes building.
            // Advancing then can be lost during floor initialization.
            return api.currentScene() === 'DungeonScene' &&
                api.dungeonState().dungeonActive && api.playerPromptReady();
        },
        undefined,
        { timeout: 60_000 },
    );
}

async function restToHub(page: Page): Promise<void> {
    await page.keyboard.press('Escape');
    // The ground menu is a lib-game-menu listbox (#1261): its rows are
    // options, so a button lookup waits out the test's 90s.
    await page.getByRole('option', { name: /rest \(save & leave\)/i }).click();
    // Since 99e85caf7 Rest asks first (this floor's gains stay behind).
    await page.getByRole('button', { name: /^save & leave$/i }).click();
    await page.waitForFunction(
        () => (window as any).__pmdTestApi.currentScene() === 'HubWorldScene',
        undefined,
        { timeout: 30_000 },
    );
}

test.describe('expedition board (multi-run parking)', () => {
    test('two parked runs list on the board; the pit resumes where it rested', async ({ game }) => {
        const { page } = game;
        await game.skipWithoutAssets();

        // Written with Phaser's loop asleep (`arrange`): 4s on the standing square.
        await page.evaluate(() => {
            const api = (window as any).__pmdTestApi;
            return api.arrange(async () => {
                await api.markCleared('tiny-woods');
                await api.setStoryFlag('team-alakazam-intro');
            });
        });

        await enterDungeon(page);
        await waitForDungeonLive(page);
        await restToHub(page);

        // The board opens on hub entry with the parked run — keep it parked
        // with the frame's X, the board's one Close (#6130: no Later button,
        // and Escape, B and an outside click do nothing).
        // 60s, not 15s: currentScene() flips at scene START, but the board
        // only opens after the hub's CDN preload + create() finish — on a
        // slow-CDN CI runner that gap alone has blown a 15s expect.
        const board = page.locator('app-expedition-board-dialog');
        await expect(board).toBeVisible({ timeout: 60_000 });
        await expect(board.getByText(/tiny woods/i)).toBeVisible();
        await board.locator('[data-pmd-frame-close]').click();
        await expect(board).toBeHidden();

        // Run 2: enter the pit, descend to floor 2, then Rest there too
        // (The Pit is a node on the gate's Map view. The node opens its row
        // on the Events tab; selecting the row, then Enter!, enters.)
        const map = await openGateMap(page);
        await map.getByRole('button', { name: /pit of \d+ trials/i }).click();
        const gate = page.locator('app-set-out-dialog');
        await gate.locator('.place-list button.place[data-kind="pit"]').click();
        await gate.locator('[data-set-out-enter]').click();
        // Since 04d0d1cc1 the square asks first about the parked Tiny Woods
        // run; setting out for the Pit keeps that one on the board.
        await page.getByRole('button', { name: /^set out for pit of \d+ trials$/i }).click();
        await waitForDungeonLive(page);
        await page.evaluate(() => (window as any).__pmdTestApi.advanceFloor());
        await page.waitForFunction(
            () => (window as any).__pmdTestApi.dungeonState().floorNumber === 2,
            undefined,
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
