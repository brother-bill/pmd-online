import { test, expect } from '@playwright/test';
import { openApp } from '../helpers/boot';

/**
 * Mission board e2e (doc 11 §4 hub flow, board slice).
 *
 * COLD BOOT (opts out of the shared page in `helpers/fixtures.ts`): "an
 * accepted mission survives a reload" is a claim about reloads.
 *
 * The board itself (8–12 missions, the same ids for the same date) is a pure
 * function of the date, and `pmd-contracts.spec.ts` pins it — generator,
 * determinism and golden — without a browser.
 */

 
// NOTE: page.evaluate callbacks serialize into the browser — reference the
// hook via window inside each callback, never via Node-scope helpers.


test.describe('daily mission board', () => {
    test('accepting a mission persists it and rejects duplicates', async ({ page }) => {
        await openApp(page);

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

        await openApp(page);
        const missions = await page.evaluate(() => (window as any).__pmdTestApi.getMissions());
        expect(
            missions.some(
                (m: { id: string; status: string }) =>
                    m.id === result.missionId && m.status === 'accepted',
            ),
        ).toBe(true);
    });
});
