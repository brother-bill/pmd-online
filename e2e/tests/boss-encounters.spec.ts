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
    playerPromptReady(): boolean;
    defeatEnemies(): number;
    bossArenaAmbience(): { state: string; slug: string | null; visibleTiles: number; objects: { visible: boolean }[] } | null;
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

// Owner playtest 2026-11-29: after Zapdos fell, "Dungeon cleared!" opened over
// the arena's tile map (the "old map"), because the settlement retired the
// painting before it opened the results. Every arena, the collapse and a Rest
// are `boss-arena-exit.spec.ts`; this is the one real fall, by Dev tools'
// "Defeat every enemy" path (the test API's `defeatEnemies`), through the
// real outro to the real results.
test.describe('a boss arena after the fight', () => {
    test('Zapdos falls: the outro and "Dungeon cleared!" stay on the Mt. Thunder painting', async ({ game }) => {
        await game.skipWithoutAssets();
        const page = game.page;
        await enterBossFloor(page, 'mt-thunder', 3217);
        for (let lines = 0; ; lines++) {
            expect(lines, 'the Zapdos intro settled within 48 lines').toBeLessThan(48);
            const read = await advanceReadyLine(page, { encounter: 'outcome' });
            if (read === 'settled') break;
            if (read === 'choice') await page.locator('app-story-text-dialog .choice-option').first().press('Enter');
        }
        await page.waitForFunction(() => {
            const api = (window as unknown as { __pmdTestApi: EncounterTestApi }).__pmdTestApi;
            return api.dungeonState().phase === 'player' && api.playerPromptReady() &&
                !document.querySelector('app-story-text-dialog');
        });
        expect(await arena(page), 'the fight is on the painting').toMatchObject(PAINTED);
        expect(await page.evaluate(() =>
            (window as unknown as { __pmdTestApi: EncounterTestApi }).__pmdTestApi.defeatEnemies())).toBe(1);

        // The outro, read line by line: the painting under every one of them.
        for (let lines = 0; ; lines++) {
            expect(lines, 'the outro reached the results within 48 lines').toBeLessThan(48);
            const read = await advanceReadyLine(page, { opens: 'app-expedition-results-dialog' });
            if (read === 'settled' || read === 'scene') {
                if (await page.locator('app-expedition-results-dialog').count()) break;
                continue;
            }
            expect(await arena(page), `outro line ${lines} is on the painting`).toMatchObject(PAINTED);
            if (read === 'choice') await page.locator('app-story-text-dialog .choice-option').first().press('Enter');
        }
        const results = page.locator('app-expedition-results-dialog');
        await expect(results).toBeVisible();
        await expect(results).toContainText('Dungeon cleared!');
        expect(await arena(page), 'the results open over the painting, no tile drawn').toMatchObject(PAINTED);

        await results.getByRole('button', { name: /return to town/i }).click();
        await expect.poll(() => page.evaluate(() => (window as unknown as {
            __pmdTestApi: EncounterTestApi;
        }).__pmdTestApi.currentScene())).toBe('HubWorldScene');
    });
});

/** The Mt. Thunder painting standing, with every tile of the floor under it hidden. */
const PAINTED = { live: true, slug: 'mt-thunder', painting: true, visibleTiles: 0 };

async function arena(page: Page) {
    return page.evaluate(() => {
        const seen = (window as unknown as { __pmdTestApi: EncounterTestApi }).__pmdTestApi.bossArenaAmbience();
        return { live: !!seen && seen.state !== 'destroyed', slug: seen?.slug ?? null,
            painting: seen?.objects[0]?.visible ?? false, visibleTiles: seen?.visibleTiles ?? -1 };
    });
}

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
