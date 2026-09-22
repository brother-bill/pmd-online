import { test, expect } from '../helpers/fixtures';
import { enterDungeon } from '../helpers/boot';

/**
 * Friendly-fire warnings (doc 07 §3.5). Room-wide `target: 'all'` moves hit
 * teammates too — that's canon and stays — so the ground menu has to say so
 * before you fire one, and confirm when a teammate is actually in the blast.
 *
 * Requires the game asset CDN (tilesets/sprites); skips itself when the
 * assets are unreachable.
 */



test.describe('room-wide moves warn before they catch the team', () => {
    test('the ground menu tags Surf and confirms when a teammate is in range', async ({ game }) => {
        const { page } = game;
        await game.skipWithoutAssets();

        // Squirtle leader with a partner in tow, and Surf in slot 1
        await game.reset({ starter: { nature: 'Docile', species: 'Squirtle' } });
        await page.evaluate(async () => {
            const api = (window as any).__pmdTestApi;
            await api.recruitPartner('Charmander');
            const leader = (await api.getRoster()).find(
                (r: { partySlot: number }) => r.partySlot === 0,
            );
            await api.updateRosterEntry(leader.id, { moves: ['Surf', 'Tackle'] });
        });

        await enterDungeon(page);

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
