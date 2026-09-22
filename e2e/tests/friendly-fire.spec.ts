import { test, expect } from '@playwright/test';
import type { Page } from '@playwright/test';
import { APP_URL } from '../helpers/app-url';

/**
 * Friendly-fire warnings (doc 07 §3.5). Room-wide `target: 'all'` moves hit
 * teammates too — that's canon and stays — so the ground menu has to say so
 * before you fire one, and confirm when a teammate is actually in the blast.
 *
 * Requires the game asset CDN (tilesets/sprites); skips itself when the
 * assets are unreachable.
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

test.describe('room-wide moves warn before they catch the team', () => {
    test('the ground menu tags Surf and confirms when a teammate is in range', async ({ page }) => {
        test.setTimeout(180_000);
        await waitForTestApi(page);
        test.skip(!(await assetsReachable(page)), 'game asset CDN unreachable here');

        // Squirtle leader with a partner in tow, and Surf in slot 1
        await page.evaluate(async () => {
            const api = (window as any).__pmdTestApi;
            await api.completeQuiz('Docile', 'Squirtle');
            await api.recruitPartner('Charmander');
            const leader = (await api.getRoster()).find(
                (r: { partySlot: number }) => r.partySlot === 0,
            );
            await api.updateRosterEntry(leader.id, { moves: ['Surf', 'Tackle'] });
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
                const state = (window as any).__pmdTestApi.dungeonState();
                return state.dungeonActive && state.player !== null;
            },
            { timeout: 60_000 },
        );

        // The move-slot annotation is engine-computed (grid + room flood).
        await expect(async () => {
            const slot = await page.evaluate(() => {
                const player = (window as any).__pmdTestApi.dungeonState().player;
                return (player?.moveSlots ?? []).find((s: any) => s.name === 'Surf') ?? null;
            });
            expect(slot, 'Surf should be in the leader’s move slots').not.toBeNull();
            expect(slot.hitsAllies).toBe(true);
            // The partner spawns beside the leader, so it starts in the blast
            expect(slot.alliesInBlast).toBeGreaterThan(0);
        }).toPass({ timeout: 30_000 });

        // Open the ground menu → Moves and read the warning off the DOM
        await page.keyboard.press('Tab');
        await page.getByRole('button', { name: /^moves$/i }).click();
        const surfRow = page.getByRole('button', { name: /surf/i });
        await expect(surfRow).toContainText(/hits allies/i);

        // Picking it asks first — and cancelling spends no turn
        const turnBefore = await page.evaluate(
            () => (window as any).__pmdTestApi.dungeonState().turnNumber,
        );
        await surfRow.click();
        const confirmDialog = page.getByText(/would be caught in it/i);
        await expect(confirmDialog).toBeVisible({ timeout: 10_000 });
        await page.getByRole('button', { name: /cancel/i }).click();
        await expect(confirmDialog).toBeHidden();
        expect(
            await page.evaluate(() => (window as any).__pmdTestApi.dungeonState().turnNumber),
        ).toBe(turnBefore);
    });
});
