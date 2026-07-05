import { test, expect } from '@playwright/test';
import type { Page } from '@playwright/test';

/**
 * Run-state quicksave e2e (doc 05 §4): the RxDB doc that powers
 * refresh-resume and the awaiting-rescue lifecycle, through a real browser
 * and real IndexedDB.
 */

/* eslint-disable @typescript-eslint/no-explicit-any */
// NOTE: page.evaluate callbacks serialize into the browser — reference the
// hook via window inside each callback, never via Node-scope helpers.

async function waitForTestApi(page: Page): Promise<void> {
    await page.goto('/');
    await page.waitForSelector('app-root');
    await page.waitForFunction(() => !!(window as any).__pmdTestApi, { timeout: 15000 });
}

test.describe('run-state quicksave (doc 05 §4)', () => {
    test('a quicksave survives a reload and clears on demand', async ({ page }) => {
        await waitForTestApi(page);

        // Fresh install: no frozen run
        expect(await page.evaluate(() => (window as any).__pmdTestApi.getRunState())).toBeNull();

        // Simulate the floor-boundary snapshot the dungeon scene writes
        await page.evaluate(() =>
            (window as any).__pmdTestApi.saveRunState({
                dungeonId: 'frosty-forest',
                runSeed: 987654321,
                floorNumber: 3,
                belly: 72,
                inventory: [{ itemKey: 'oran_berry', count: 2 }],
                status: 'active',
                rescueJobId: null,
            }),
        );

        // Reload — the "mid-run refresh" scenario the quicksave exists for
        await waitForTestApi(page);
        const restored = await page.evaluate(() => (window as any).__pmdTestApi.getRunState());
        expect(restored).not.toBeNull();
        expect(restored.dungeonId).toBe('frosty-forest');
        expect(restored.runSeed).toBe(987654321); // same seed → same floors
        expect(restored.floorNumber).toBe(3);
        expect(restored.belly).toBe(72);
        expect(restored.inventory).toEqual([{ itemKey: 'oran_berry', count: 2 }]);
        expect(restored.status).toBe('active');

        // Resolution clears the doc
        await page.evaluate(() => (window as any).__pmdTestApi.clearRunState());
        await waitForTestApi(page);
        expect(await page.evaluate(() => (window as any).__pmdTestApi.getRunState())).toBeNull();
    });

    test('the awaiting-rescue freeze round-trips with its job id', async ({ page }) => {
        await waitForTestApi(page);

        await page.evaluate(() =>
            (window as any).__pmdTestApi.saveRunState({
                dungeonId: 'miracle-sea',
                runSeed: 42,
                floorNumber: 4,
                belly: 15,
                inventory: [],
                status: 'awaiting-rescue',
                rescueJobId: 1337,
            }),
        );

        await waitForTestApi(page);
        const frozen = await page.evaluate(() => (window as any).__pmdTestApi.getRunState());
        expect(frozen.status).toBe('awaiting-rescue');
        expect(frozen.rescueJobId).toBe(1337);

        // A later quicksave upserts the same singleton doc
        await page.evaluate(() =>
            (window as any).__pmdTestApi.saveRunState({
                dungeonId: 'miracle-sea',
                runSeed: 42,
                floorNumber: 4,
                belly: 15,
                inventory: [],
                status: 'active',
                rescueJobId: null,
            }),
        );
        const thawed = await page.evaluate(() => (window as any).__pmdTestApi.getRunState());
        expect(thawed.status).toBe('active');
        expect(thawed.rescueJobId).toBeNull();

        await page.evaluate(() => (window as any).__pmdTestApi.clearRunState());
    });
});
