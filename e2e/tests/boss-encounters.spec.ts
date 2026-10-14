import { test, expect } from '../helpers/fixtures';
import { enterBossFloor } from '../helpers/boot';

// Activation depends on binding moltresEncounter to the scene's story state.
// This exercises real story-box input once that wiring lands in the batch.
test.describe.configure({ mode: 'serial' });

for (const side of ['Moltres', 'Zapdos'] as const) {
    test(`Mt. Blaze: siding with ${side} records the choice and spawns the boss`, async ({ game }) => {
        await game.skipWithoutAssets();
        const page = game.page;
        await enterBossFloor(page, 'mt-blaze', 2962);
        const box = page.locator('app-story-text-dialog');
        const option = box.getByRole('button', { name: new RegExp(`${side}$`) });
        // A press finishes typing or advances one line. The box's own state
        // acknowledges it; there is no clock-based pause between inputs.
        for (let presses = 0; presses < 24 && !(await option.isVisible()); presses++) {
            const before = await box.textContent();
            await page.keyboard.press('Enter');
            await expect.poll(async () =>
                await option.isVisible() || (await box.textContent()) !== before,
            ).toBeTruthy();
        }
        await expect(option).toBeVisible();
        await option.click();
        await expect.poll(async () => page.evaluate(async () =>
            (window as any).__pmdTestApi.getStoryRecord(),
        )).toMatchObject({ choices: { 'spine.mt-blaze-quarrel': side.toLowerCase() } });
        for (let presses = 0; presses < 16 && await box.isVisible(); presses++) {
            const before = await box.textContent();
            await page.keyboard.press('Enter');
            await expect.poll(async () =>
                !(await box.isVisible()) || (await box.textContent()) !== before,
            ).toBeTruthy();
        }
        await expect(box).toBeHidden();
        await page.waitForFunction(() => {
            const state = (window as any).__pmdTestApi.dungeonState();
            return state.phase === 'player' && state.bossCount === 1;
        });
    });
}
