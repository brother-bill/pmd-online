import { test, expect } from '../helpers/fixtures';
import { enterDungeon } from '../helpers/boot';

/**
 * In-dungeon held-item equip (doc 06 §3.5): the ground menu's bag now has
 * a per-item Use / Give / Throw submenu; Give equips a party member and
 * applies the held stat bonus. Driven through the real menu → action
 * service → turn engine chain, asserted via the store snapshot.
 */



test.describe('giving held items in a dungeon', () => {
    test('bag → Give → (you) equips the Power Band and buffs attack', async ({ game }) => {
        const { page } = game;
        await game.skipWithoutAssets();

        await page.evaluate(() => (window as any).__pmdTestApi.addToBag('power_band', 1));

        await enterDungeon(page);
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
