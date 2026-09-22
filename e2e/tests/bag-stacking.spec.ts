import { test, expect } from '@playwright/test';
import type { Page } from '@playwright/test';
import { APP_URL } from '../helpers/app-url';

/**
 * Bag stacking in a live run (doc 30 §1.4). Until this landed,
 * `addToInventory` merged by item id with no cap, so 120 Oran Berries sat
 * in ONE slot and the rank bag cap cost nothing. Here the real pickup path
 * takes all 120 and the bag comes back as two stacks — 99 + 21, two of the
 * sixteen slots — with the ground menu showing both rows.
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

test.describe('bag stacking (doc 30 §1.4)', () => {
    test('120 Oran Berries land as two stacks, and a stuck one refuses to be used', async ({
        page,
    }) => {
        test.setTimeout(120_000);
        await waitForTestApi(page);
        test.skip(!(await assetsReachable(page)), 'game asset CDN unreachable here');

        await page.evaluate(() => (window as any).__pmdTestApi.completeQuiz('Docile', 'Charmander'));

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

        // 120 berries through the REAL pickup path, in one grab
        const took = await page.evaluate(
            () => (window as any).__pmdTestApi.grantRunItems('oran_berry', 120),
        );
        expect(took).toBe(true);

        const bag = await page.evaluate(() => ({
            stacks: (window as any).__pmdTestApi.runBagStacks(),
            slots: (window as any).__pmdTestApi.runBagSlots(),
        }));

        const berries = bag.stacks.filter((s: { itemKey: string }) => s.itemKey === 'oran_berry');
        expect(berries).toHaveLength(2);
        expect(berries.map((s: { count: number }) => s.count)).toEqual([99, 21]);
        // Not a stack of 120 wearing two hats: the total is intact, and the
        // second stack COSTS a slot — that is the pressure this restores
        expect(berries.reduce((n: number, s: { count: number }) => n + s.count, 0)).toBe(120);
        expect(bag.slots.used).toBe(2);
        expect(bag.slots.cap).toBeGreaterThan(2);

        // Both stacks are rows in the bag, and each shows its own count
        await page.keyboard.press('Tab');
        await page.getByRole('button', { name: /^items/i }).click();
        const rows = page.getByRole('button', { name: /oran berry/i });
        await expect(rows).toHaveCount(2);
        await expect(rows.first()).toContainText('x99');
        await expect(rows.last()).toContainText('x21');
        await page.keyboard.press('Escape');

        // A Sticky Trap glues one pile down (G1 wires the trap; the flag is
        // here). The stuck row is marked in WORDS, not colour alone.
        await page.evaluate(() => (window as any).__pmdTestApi.stickRandomItem());
        const stuckCount = await page.evaluate(() => {
            const stacks = (window as any).__pmdTestApi.runBagStacks();
            return stacks.filter((s: { sticky: boolean }) => s.sticky).length;
        });
        expect(stuckCount).toBe(1);

        await page.keyboard.press('Tab');
        await page.getByRole('button', { name: /^items/i }).click();
        // Found by the accessible name, not by position: the trap picks a
        // pile at random, and either berry stack is a fair target
        const stuckRow = page.getByRole('button', { name: /oran berry.*stuck/i });
        await expect(stuckRow).toHaveCount(1);
        await expect(stuckRow).toContainText(/stuck/i);
        await expect(stuckRow).toHaveAttribute('aria-disabled', 'true');

        // Selecting it opens nothing and says WHY. `force` because
        // Playwright reads aria-disabled as "not enabled" — the row is
        // deliberately still focusable and still activatable (a `disabled`
        // button would drop out of keyboard order and explain nothing);
        // announcing it as disabled and answering on activation is the
        // accessible half of that bargain.
        await stuckRow.click({ force: true });
        await expect(page.getByRole('button', { name: /^use$/i })).toHaveCount(0);
        await page.waitForFunction(
            () =>
                (window as any).__pmdTestApi
                    .dungeonState()
                    .messages.some((m: string) => /stuck to your bag/i.test(m)),
            { timeout: 5_000 },
        );
    });
});
