import { test, expect } from '../helpers/fixtures';
import { enterBossFloor } from '../helpers/boot';

/** The scene owner must expose personal clears through isDungeonCleared. */
interface EncounterTestApi {
    markCleared(id: string): Promise<boolean>;
    isDungeonCleared(id: string): boolean;
    bossEncounter(): { step: string | null } | null;
    dungeonState(): { bossCount: number; endReason: string | null };
    currentScene(): string | null;
}

test.describe.configure({ mode: 'serial' });
test.describe('first-visit boss encounters', () => {
    test('Articuno leads the party out and clears Frosty Forest without a fight', async ({ game }) => {
        await game.skipWithoutAssets();
        const page = game.page;
        await page.evaluate(() => (window as unknown as { __pmdTestApi: EncounterTestApi })
            .__pmdTestApi.markCleared('tiny-woods'));
        await enterBossFloor(page, 'frosty-forest', 2960);
        const dialog = page.locator('app-story-text-dialog');

        // Each real key finishes typing or advances a line. The encounter
        // step ends the dialogue loop; no clock is used to advance the script.
        await expect(async () => {
            const state = await page.evaluate(() => {
                const api = (window as unknown as { __pmdTestApi: EncounterTestApi }).__pmdTestApi;
                return { encounter: api.bossEncounter(), dungeon: api.dungeonState() };
            });
            expect(state.dungeon.bossCount).toBe(0);
            if (state.encounter?.step === 'articuno.greeting' && await dialog.isVisible()) {
                await page.keyboard.press('Enter');
            }
            expect(state.encounter?.step).toBe('articuno.leading');
        }).toPass({ timeout: 60_000 });

        await expect.poll(() => page.evaluate(() => {
            const api = (window as unknown as { __pmdTestApi: EncounterTestApi }).__pmdTestApi;
            const dungeon = api.dungeonState();
            return { bossCount: dungeon.bossCount, endReason: dungeon.endReason };
        }), { timeout: 60_000 }).toEqual({ bossCount: 0, endReason: 'clear' });
        // The normal expedition-results dialog is still part of a clear.
        await page.getByRole('button', { name: /return to town/i }).click();
        await expect.poll(() => page.evaluate(() => (window as unknown as {
            __pmdTestApi: EncounterTestApi;
        }).__pmdTestApi.currentScene())).toBe('HubWorldScene');
        await expect.poll(() => page.evaluate(() => (window as unknown as {
            __pmdTestApi: EncounterTestApi;
        }).__pmdTestApi.isDungeonCleared('frosty-forest'))).toBe(true);
    });
});
