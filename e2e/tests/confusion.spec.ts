import { test, expect } from '@playwright/test';
import type { Page } from '@playwright/test';
import { APP_URL } from '../helpers/app-url';

/**
 * Confusion movement e2e (doc 07 §1): a live dungeon run where the leader is
 * confused and then walked around. The redirect happens inside the input
 * layer — the leader's step animates straight off the keypress — so nothing
 * short of driving the real keyboard proves it works.
 *
 * Requires the game asset CDN (tilesets/sprites); the whole suite skips
 * itself when assets are unreachable (e.g. CI without the asset host).
 */

// NOTE: page.evaluate callbacks serialize into the browser — reference the
// hook via window inside each callback, never via Node-scope helpers.

const STEP_KEYS = ['ArrowRight', 'ArrowDown', 'ArrowLeft', 'ArrowUp'] as const;
type StepKey = (typeof STEP_KEYS)[number];

/** Tile delta a key asks for — what an unconfused step would produce. */
const KEY_DELTA: Record<StepKey, { dx: number; dy: number }> = {
    ArrowRight: { dx: 1, dy: 0 },
    ArrowDown: { dx: 0, dy: 1 },
    ArrowLeft: { dx: -1, dy: 0 },
    ArrowUp: { dx: 0, dy: -1 },
};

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

async function recentMessages(page: Page): Promise<string[]> {
    return page.evaluate(() => (window as any).__pmdTestApi.dungeonState().messages as string[]);
}

test.describe('confusion redirects the leader (doc 07 §1)', () => {
    test('a confused leader walks somewhere other than the pressed direction', async ({ page }) => {
        test.setTimeout(180_000); // real asset loads (tileset + sprites)
        await waitForTestApi(page);
        test.skip(!(await assetsReachable(page)), 'game asset CDN unreachable here');

        await page.evaluate(() => (window as any).__pmdTestApi.completeQuiz('Docile', 'Charmander'));

        // Main menu → hub → Tiny Woods, same path as status.spec
        await page.getByRole('option', { name: /^play$/i }).click();
        const tinyWoods = page.getByRole('button', { name: /^\s*\d*\s*tiny woods\b/i });
        await expect(async () => {
            await page.keyboard.press('Enter');
            await expect(tinyWoods).toBeVisible({ timeout: 1000 });
        }).toPass({ timeout: 30_000 });
        await tinyWoods.click();
        await page.getByRole('button', { name: /enter!/i }).click();

        await page.waitForFunction(
            () => {
                const state = (window as any).__pmdTestApi.dungeonState();
                return state.dungeonActive && state.player !== null;
            },
            { timeout: 60_000 },
        );

        // Act: walk 20 steps, re-confusing before each one (the status
        // naturally expires after 4–7 turns).
        let redirectedSteps = 0;
        let movedSteps = 0;
        const seenMessages = new Set<string>();

        for (let step = 0; step < 20; step++) {
            await page.evaluate(() =>
                (window as any).__pmdTestApi.applyStatusToPlayer('confusion'),
            );

            const key = STEP_KEYS[step % STEP_KEYS.length];
            const before = await playerPosition(page);

            await page.keyboard.down(key);
            await page.waitForTimeout(600);
            await page.keyboard.up(key);
            await page.waitForTimeout(400);

            const after = await playerPosition(page);
            for (const message of await recentMessages(page)) seenMessages.add(message);

            if (after.x === before.x && after.y === before.y) continue; // wall / spent turn
            movedSteps++;
            const { dx, dy } = KEY_DELTA[key];
            if (after.x !== before.x + dx || after.y !== before.y + dy) redirectedSteps++;
        }

        // Sanity: the run is actually walkable — otherwise "never stepped
        // where I asked" would pass for the wrong reason.
        expect(movedSteps, 'leader never moved at all — input looks locked').toBeGreaterThan(0);

        // 50% redirect chance per step (BALANCE.confusionRedirectChance), 7 of
        // 8 redirects land on a different tile: over 20 steps, seeing zero is
        // a ~1-in-10⁵ fluke, so this is a real assertion, not a coin flip.
        expect(
            redirectedSteps,
            'confused leader always stepped exactly where the key pointed',
        ).toBeGreaterThan(0);

        expect([...seenMessages].some(m => /is confused!/i.test(m))).toBe(true);
    });
});
