import { test, expect } from '@playwright/test';
import type { Page } from '@playwright/test';
import { APP_URL } from '../helpers/app-url';

/**
 * Floor-advance input regression (stairs bug): after the stairs teardown →
 * rebuild → re-init cycle, the new floor's turn engine must reach its
 * player phase and unlock input. Before the fix, TurnEngine.stop() (called
 * from cleanupTurnSystem) flipped the store's dungeonActive to false, the
 * next engine's run() loop exited immediately, and the player was stuck
 * turnLocked on floor 2 — no movement, no menus.
 *
 * Uses __pmdTestApi.advanceFloor(), which emits the same FLOOR_ADVANCED
 * the stairs tile handler fires, then proves input works by moving the
 * player with real arrow keys.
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

async function playerPosition(page: Page): Promise<{ x: number; y: number }> {
    return page.evaluate(() => {
        const player = (window as any).__pmdTestApi.dungeonState().player;
        return { x: player.position.x, y: player.position.y };
    });
}

/**
 * Prove input is live: try each arrow key until the player's grid position
 * changes (any single direction can be blocked by a wall). Throws if the
 * player is immovable — the stuck-turnLocked symptom.
 *
 * Cycles the keys until a deadline rather than one pass: on a slow CI
 * runner (software GL, ~2fps) a single 600ms hold can span one Phaser
 * frame and never commit a step, which reads as "input locked" when the
 * loop is merely starved (the known slow-CDN/slow-shard signature).
 */
async function expectPlayerCanMove(page: Page): Promise<void> {
    const keys = ['ArrowRight', 'ArrowDown', 'ArrowLeft', 'ArrowUp'];
    const start = await playerPosition(page);
    // Liveness, not speed: this asserts input still reaches the player, so
    // the budget must survive a slow round. Attackers animate sequentially by
    // design (~800ms a round in a fight), and the suite runs several browsers
    // against one dev server — 30s was not enough headroom for both at once.
    const deadline = Date.now() + 75_000;
    while (Date.now() < deadline) {
        for (const key of keys) {
            // Hold long enough for a full tile step (turn commit + walk tween)
            await page.keyboard.down(key);
            await page.waitForTimeout(600);
            await page.keyboard.up(key);
            await page.waitForTimeout(400);
            const pos = await playerPosition(page);
            if (pos.x !== start.x || pos.y !== start.y) return;
        }
    }
    throw new Error(
        `player never moved from (${start.x},${start.y}) — input appears locked`,
    );
}

test.describe('floor advance keeps player input alive', () => {
    test('stairs → floor 2: dungeon stays active and the player can move', async ({ page }) => {
        test.setTimeout(180_000); // real asset loads (tileset + sprites) ×2 floors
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

        // Floor 1 builds and the first entity sync lands in the store
        await page.waitForFunction(
            () => {
                const api = (window as any).__pmdTestApi;
                return api.dungeonState().dungeonActive && api.dungeonState().player !== null;
            },
            { timeout: 60_000 },
        );

        // Baseline: input works on floor 1
        await expectPlayerCanMove(page);

        // Take the stairs (same FLOOR_ADVANCED the tile handler emits)
        await page.evaluate(() => (window as any).__pmdTestApi.advanceFloor());

        // Floor 2 rebuilds: run must still be active with a live player
        await page.waitForFunction(
            () => {
                const api = (window as any).__pmdTestApi;
                const state = api.dungeonState();
                return state.floorNumber === 2 && state.dungeonActive && state.player !== null;
            },
            { timeout: 60_000 },
        );

        // THE regression: the new floor's engine must grant input again
        await expectPlayerCanMove(page);

        const state = await page.evaluate(() => (window as any).__pmdTestApi.dungeonState());
        expect(state.dungeonActive).toBe(true);
        expect(state.endReason).toBeNull();
        expect(state.floorNumber).toBe(2);
    });
});
