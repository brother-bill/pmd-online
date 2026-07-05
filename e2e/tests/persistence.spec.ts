import { test, expect } from '@playwright/test';
import type { Page } from '@playwright/test';

/**
 * Persistence e2e (doc 11 §4 quiz/persistence flows): the real app in a
 * real browser with real IndexedDB. Uses the dev-only window.__pmdTestApi
 * hook (doc 11 §1) to assert game state instead of pixel-guessing.
 */

/* eslint-disable @typescript-eslint/no-explicit-any */
// NOTE: page.evaluate callbacks serialize into the browser — reference the
// hook via window inside each callback, never via Node-scope helpers.

async function waitForTestApi(page: Page): Promise<void> {
    await page.goto('/');
    await page.waitForSelector('app-root');
    await page.waitForFunction(() => !!(window as any).__pmdTestApi, { timeout: 15000 });
}

test.describe('save persistence (RxDB through a real browser)', () => {
    test('quiz completion creates the starter leader and survives reload', async ({ page }) => {
        await waitForTestApi(page);

        // Fresh profile: quiz pending
        expect(await page.evaluate(() => (window as any).__pmdTestApi.isQuizCompleted())).toBe(false);

        // Shortcut the quiz (doc 09 §4 rules are unit-tested; e2e covers persistence)
        await page.evaluate(() => (window as any).__pmdTestApi.completeQuiz('Docile', 'Charmander'));
        expect(await page.evaluate(() => (window as any).__pmdTestApi.isQuizCompleted())).toBe(true);

        const roster = await page.evaluate(() => (window as any).__pmdTestApi.getRoster());
        expect(roster).toHaveLength(1);
        expect(roster[0].species).toBe('Charmander');
        expect(roster[0].partySlot).toBe(0); // starter is the leader

        // Reload: IndexedDB persistence carries everything across sessions
        await waitForTestApi(page);
        expect(await page.evaluate(() => (window as any).__pmdTestApi.isQuizCompleted())).toBe(true);
        const rosterAfter = await page.evaluate(() => (window as any).__pmdTestApi.getRoster());
        expect(rosterAfter[0].species).toBe('Charmander');
    });

    test('money and bag persist across reloads', async ({ page }) => {
        await waitForTestApi(page);
        await page.evaluate(() => (window as any).__pmdTestApi.earnMoney(1234));
        await page.evaluate(() => (window as any).__pmdTestApi.addToBag('oran_berry', 3));

        await waitForTestApi(page);
        const profile = await page.evaluate(() => (window as any).__pmdTestApi.getProfile());
        expect(profile.money).toBeGreaterThanOrEqual(1234);
        const bag = await page.evaluate(() => (window as any).__pmdTestApi.getBag());
        expect(bag.find((e: { itemId: string }) => e.itemId === 'oran_berry')?.qty).toBe(3);
    });
});
