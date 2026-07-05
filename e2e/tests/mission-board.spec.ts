import { test, expect } from '@playwright/test';
import type { Page } from '@playwright/test';

/** Mission board e2e (doc 11 §4 hub flow, board slice). */

/* eslint-disable @typescript-eslint/no-explicit-any */
// NOTE: page.evaluate callbacks serialize into the browser — reference the
// hook via window inside each callback, never via Node-scope helpers.

async function waitForTestApi(page: Page): Promise<void> {
    await page.goto('/');
    await page.waitForSelector('app-root');
    await page.waitForFunction(() => !!(window as any).__pmdTestApi, { timeout: 15000 });
}

test.describe('daily mission board', () => {
    test('the board is deterministic across reloads (shared seeded gen)', async ({ page }) => {
        await waitForTestApi(page);
        const first = await page.evaluate(() => (window as any).__pmdTestApi.todaysBoard());
        expect(first.length).toBeGreaterThanOrEqual(8);
        expect(first.length).toBeLessThanOrEqual(12);

        await waitForTestApi(page);
        const second = await page.evaluate(() => (window as any).__pmdTestApi.todaysBoard());
        expect(second.map((m: { id: string }) => m.id)).toEqual(
            first.map((m: { id: string }) => m.id),
        );
    });

    test('accepting a mission persists it and rejects duplicates', async ({ page }) => {
        await waitForTestApi(page);

        const result = await page.evaluate(() => {
            const board = (window as any).__pmdTestApi.todaysBoard();
            return (window as any).__pmdTestApi
                .acceptMission(board[0])
                .then((first: string) =>
                    (window as any).__pmdTestApi
                        .acceptMission(board[0])
                        .then((second: string) => ({ first, second, missionId: board[0].id })),
                );
        });
        expect(result.first).toBe('accepted');
        expect(result.second).toBe('duplicate');

        await waitForTestApi(page);
        const missions = await page.evaluate(() => (window as any).__pmdTestApi.getMissions());
        expect(
            missions.some(
                (m: { id: string; status: string }) =>
                    m.id === result.missionId && m.status === 'accepted',
            ),
        ).toBe(true);
    });
});
