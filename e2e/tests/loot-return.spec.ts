import { test, expect } from '@playwright/test';
import type { Page } from '@playwright/test';
import { APP_URL } from '../helpers/app-url';

/**
 * Walking out alive brings the bag home AS a bag (doc 06 / 2026-07-28).
 *
 * Entering a dungeon MOVES the home bag into the run so parked runs can't
 * duplicate stacks — which meant a successful exit that banked everything to
 * storage emptied the player's bag, supplies included. Only a collapse
 * (or an awaiting-rescue freeze) withholds the haul.
 *
 * Requires the game asset CDN; skips itself when unreachable.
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

const bagOf = (page: Page) =>
    page.evaluate(() => (window as any).__pmdTestApi.getBag() as Promise<any[]>);

test.describe('expedition loot comes home to the bag', () => {
    test('items carried in are back in the bag after a live exit', async ({ page }) => {
        test.setTimeout(180_000);
        await waitForTestApi(page);
        test.skip(!(await assetsReachable(page)), 'game asset CDN unreachable here');

        await page.evaluate(async () => {
            const api = (window as any).__pmdTestApi;
            await api.completeQuiz('Docile', 'Charmander');
            await api.addToBag('oran_berry', 3);
            await api.addToBag('apple_red', 2);
        });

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
                const s = (window as any).__pmdTestApi.dungeonState();
                return s.dungeonActive && s.player !== null;
            },
            { timeout: 60_000 },
        );

        // The carry MOVES the bag into the run — nothing left at home
        expect(await bagOf(page)).toHaveLength(0);
        const runInventory = await page.evaluate(
            () => (window as any).__pmdTestApi.dungeonState().inventory,
        );
        expect(runInventory.map((e: any) => e.itemKey)).toEqual(
            expect.arrayContaining(['oran_berry', 'apple_red']),
        );

        // Walk out alive: an Escape Orb ends the run with endReason 'escape'
        await page.evaluate(() =>
            (window as any).__pmdTestApi.addToRunInventory('escape_orb', 1),
        );
        await page.keyboard.press('Tab');
        await page.getByRole('button', { name: /^items$/i }).click();
        await page.getByRole('button', { name: /escape orb/i }).click();
        await page.getByRole('button', { name: /^use$/i }).click();

        // Expedition results, then back to the hub
        const results = page.locator('app-expedition-results-dialog');
        await expect(results).toBeVisible({ timeout: 30_000 });
        await expect(results).toContainText(/brought home/i);
        await page.getByRole('button', { name: /return to town/i }).click();

        // The supplies are in the BAG, not swallowed by storage
        await expect(async () => {
            const bag = await bagOf(page);
            const byId = Object.fromEntries(bag.map((e: any) => [e.itemId, e.qty]));
            expect(byId['oran_berry']).toBe(3);
            expect(byId['apple_red']).toBe(2);
        }).toPass({ timeout: 20_000 });

        const storage = await page.evaluate(() =>
            (window as any).__pmdTestApi.getStorage?.() ?? [],
        );
        expect(
            (storage as any[]).filter(s => s.itemId === 'oran_berry' || s.itemId === 'apple_red'),
        ).toHaveLength(0);
    });
});
