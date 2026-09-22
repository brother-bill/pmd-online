import { test, expect } from '@playwright/test';
import type { Page } from '@playwright/test';
import { APP_URL } from '../helpers/app-url';

/**
 * In-dungeon held-item equip (doc 06 §3.5): the ground menu's bag now has
 * a per-item Use / Give / Throw submenu; Give equips a party member and
 * applies the held stat bonus. Driven through the real menu → action
 * service → turn engine chain, asserted via the store snapshot.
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

test.describe('giving held items in a dungeon', () => {
    test('bag → Give → (you) equips the Power Band and buffs attack', async ({ page }) => {
        test.setTimeout(120_000);
        await waitForTestApi(page);
        test.skip(!(await assetsReachable(page)), 'game asset CDN unreachable here');

        // Arrange: quiz done + a Power Band in the persisted bag
        await page.evaluate(() => (window as any).__pmdTestApi.completeQuiz('Docile', 'Charmander'));
        await page.evaluate(() => (window as any).__pmdTestApi.addToBag('power_band', 1));

        // Enter Tiny Woods through the real flow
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
                const api = (window as any).__pmdTestApi;
                return api.dungeonState().dungeonActive && api.dungeonState().player !== null;
            },
            { timeout: 60_000 },
        );
        const atkBefore = await page.evaluate(
            () => (window as any).__pmdTestApi.dungeonState().player.stats.atk,
        );

        // Tab → Items → Power Band → Give → (you)
        await page.keyboard.press('Tab');
        await page.getByRole('button', { name: /^items/i }).click();
        await page.getByRole('button', { name: /power band/i }).click();
        await page.getByRole('button', { name: /^give/i }).click();
        await page.getByRole('button', { name: /\(you\)/i }).click();

        // The engine commits the equip on the player's turn
        await page.waitForFunction(
            () => (window as any).__pmdTestApi.dungeonState().player.heldItem === 'power_band',
            { timeout: 15_000 },
        );

        const after = await page.evaluate(() => {
            const state = (window as any).__pmdTestApi.dungeonState();
            return {
                atk: state.player.stats.atk,
                inBag: state.inventory.some(
                    (i: { itemKey: string }) => i.itemKey === 'power_band',
                ),
            };
        });
        expect(after.atk).toBe(atkBefore + 10); // Power Band held bonus
        expect(after.inBag).toBe(false); // moved from bag to held slot
    });
});
