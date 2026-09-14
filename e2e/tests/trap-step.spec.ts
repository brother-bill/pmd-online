import { test, expect } from '@playwright/test';
import type { Page } from '@playwright/test';

/**
 * Trap e2e (doc 30 §1.2): lay a known trap next to the leader, walk onto it
 * for real, and check both halves of what a trap is supposed to do — the log
 * says what sprang, and a sprite appears on the tile.
 *
 * Driven through the keyboard rather than the engine: the trap fires from
 * the tile handler on a committed step, and the step comes from the input
 * layer, so a synthetic call would skip the part that used to be broken.
 *
 * Requires the game asset CDN (tilesets/sprites); skips itself when the
 * assets are unreachable, like the rest of the suite.
 */

// NOTE: page.evaluate callbacks serialize into the browser — reference the
// hook via window inside each callback, never via Node-scope helpers.

const STEPS = [
    { key: 'ArrowRight', dx: 1, dy: 0 },
    { key: 'ArrowDown', dx: 0, dy: 1 },
    { key: 'ArrowLeft', dx: -1, dy: 0 },
    { key: 'ArrowUp', dx: 0, dy: -1 },
] as const;

async function waitForTestApi(page: Page): Promise<void> {
    await page.goto('/');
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

test.describe('a trap underfoot (doc 30 §1.2)', () => {
    test('stepping onto a laid trap springs it and draws its sprite', async ({ page }) => {
        test.setTimeout(180_000); // real asset loads (tileset + sprites)
        await waitForTestApi(page);
        test.skip(!(await assetsReachable(page)), 'game asset CDN unreachable here');

        await page.evaluate(() => (window as any).__pmdTestApi.completeQuiz('Docile', 'Charmander'));

        // Main menu → hub → Tiny Woods, same path as confusion.spec
        await page.getByRole('option', { name: /^play/i }).click();
        const tinyWoods = page.getByRole('button', { name: /tiny woods/i });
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

        // Lay a Mud Trap on each neighbouring tile in turn and try to walk
        // onto it — whichever direction is not a wall is the one that counts.
        let sprung: { x: number; y: number } | null = null;
        for (const step of STEPS) {
            const before = await playerPosition(page);
            const at = await page.evaluate(
                ([dx, dy]) => (window as any).__pmdTestApi.placeTrap('Mud', dx, dy),
                [step.dx, step.dy],
            );
            expect(at, 'placeTrap found no leader').not.toBeNull();

            await page.keyboard.down(step.key);
            await page.waitForTimeout(600);
            await page.keyboard.up(step.key);
            await page.waitForTimeout(600);

            const after = await playerPosition(page);
            if (after.x === before.x + step.dx && after.y === before.y + step.dy) {
                sprung = after;
                break;
            }
        }

        expect(sprung, 'leader could not step onto any neighbouring tile').not.toBeNull();

        const messages: string[] = await page.evaluate(
            () => (window as any).__pmdTestApi.dungeonState().messages,
        );
        expect(
            messages.some(m => /Mud Trap/i.test(m)),
            `no trap line in the log: ${messages.join(' | ')}`,
        ).toBe(true);

        const drawn = await page.evaluate(
            ([x, y]) => (window as any).__pmdTestApi.trapSpriteAt(x, y),
            [sprung!.x, sprung!.y],
        );
        expect(drawn, 'trap sprang but nothing was drawn on the tile').toBe(true);
    });
});
