import { test, expect } from '../helpers/fixtures';
import type { Page } from '@playwright/test';
import { enterDungeon } from '../helpers/boot';
import { takeTurn } from '../helpers/dungeon-turn';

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
 * It used to cycle the keys against a 75-second deadline, on the reasoning
 * that a slow CI runner (software GL, ~2fps) can span a 600ms hold in one
 * Phaser frame and never commit a step. True, and the deadline was the wrong
 * answer to it: `takeTurn` waits for the ENGINE's turn counter, so a frame
 * that takes a second costs a second and a press that buys nothing is
 * detected on its own terms.
 */
async function expectPlayerCanMove(page: Page): Promise<void> {
    const keys = ['ArrowRight', 'ArrowDown', 'ArrowLeft', 'ArrowUp'];
    const start = await playerPosition(page);
    // Liveness, not speed, and now bounded by TURNS rather than by a 75-second
    // deadline. The deadline was there because attackers animate sequentially
    // (~800ms a round in a fight) and several browsers share one server — but
    // a wall clock on a shared machine measures the machine
    // (`apps/pmd-online/CLAUDE.md`), and what this test wants to know is
    // whether a press still buys a turn. `takeTurn` waits on the engine's own
    // counter, so a slow round costs time and a DEAD input costs three turns.
    //
    // Three passes over four directions: one to find a direction that is not
    // a wall, and two more because a confused or pushed leader can spend a
    // turn without moving.
    for (let pass = 0; pass < 3; pass++) {
        for (const key of keys) {
            await takeTurn(page, async () => {
                await page.keyboard.press(key);
            });
            const pos = await playerPosition(page);
            if (pos.x !== start.x || pos.y !== start.y) return;
        }
    }
    throw new Error(
        `player never moved from (${start.x},${start.y}) — input appears locked`,
    );
}

test.describe('floor advance keeps player input alive', () => {
    test('stairs → floor 2: dungeon stays active and the player can move', async ({ game }) => {
        const { page } = game;
        await game.skipWithoutAssets();


        await enterDungeon(page);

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
