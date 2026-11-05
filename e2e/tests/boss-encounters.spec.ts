import { test, expect } from '../helpers/fixtures';
import type { Page } from '@playwright/test';
import { enterBossFloor } from '../helpers/boot';
import { advanceReadyLine } from '../helpers/tutorial-story';

/** The scene owner must expose personal clears through isDungeonCleared. */
interface EncounterTestApi {
    markCleared(id: string): Promise<boolean>;
    setStoryFlag(flag: string, value?: boolean): Promise<void>;
    isDungeonCleared(id: string): boolean;
    bossEncounter(): { step: string | null } | null;
    dungeonState(): { phase: string; bossCount: number; endReason: string | null };
    currentScene(): string | null;
    arrange(work: () => Promise<void>): Promise<void>;
}

test.describe.configure({ mode: 'serial' });
test.describe('first-visit boss encounters', () => {
    test('Articuno leads the party out and clears Frosty Forest without a fight', async ({ game }) => {
        await game.skipWithoutAssets();
        const page = game.page;
        // The flag first: a Tiny Woods clear on the live square is what
        // starts Team Alakazam's walk-and-talk (39s, measured in
        // `pit-mode.spec.ts`), which is not this test's.
        // Written with Phaser's loop asleep (`arrange`): 4s on the standing square.
        await page.evaluate(async () => {
            const api = (window as unknown as { __pmdTestApi: EncounterTestApi }).__pmdTestApi;
            await api.arrange(async () => {
                await api.setStoryFlag('team-alakazam-intro');
                await api.markCleared('tiny-woods');
            });
        });
        await enterBossFloor(page, 'frosty-forest', 2960);

        // Each real key finishes typing or advances a line. The encounter
        // step ends the dialogue loop; no clock is used to advance the script.
        // Read through `advanceReadyLine` (2026-10-22): a press only ever goes
        // to a captured line, and the greeting ends on the step itself. It was
        // a `toPass` whose 100/250/500/1000ms backoff ran between presses,
        // ~12s of the test's ~39s on two pinned CPUs.
        for (let lines = 0; ; lines++) {
            expect(lines, "Articuno's greeting reached the lead within 12 lines").toBeLessThan(12);
            const read = await advanceReadyLine(page, { encounter: { step: 'articuno.leading' } });
            expect((await dungeonState(page)).bossCount, 'no boss spawned during the greeting').toBe(0);
            if (read === 'settled') break;
            expect(read, "Articuno's greeting offers no reply").not.toBe('choice');
        }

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

async function dungeonState(page: Page): Promise<{ phase: string; bossCount: number; endReason: string | null }> {
    return page.evaluate(() => (window as unknown as { __pmdTestApi: EncounterTestApi }).__pmdTestApi.dungeonState());
}

// Mew's quiz on the Buried Relic (three correct replies, a pass, no spawn)
// was a test here until 2026-11-05: both quiz branches, every question
// position and the pass are mew-encounter.spec.ts ("passes with one Reviver
// Seed only after all three correct answers", "registers the quiz on the
// Buried Relic first visit only"); a boss floor's pass ending in the run's
// real clear is Articuno's test above, and a real reply through the party
// ballot reaching the save is boss-arena-ambience.spec.ts's Moltres choice.

// Mt. Blaze's Moltres choice is played on boss-arena-ambience.spec.ts's mt-blaze
// entry, which already walks that boss intro to the fight.
