import { test, expect } from '../helpers/fixtures';
import type { Page } from '@playwright/test';
import { enterBossFloor } from '../helpers/boot';

/** The scene owner must expose personal clears through isDungeonCleared. */
interface EncounterTestApi {
    markCleared(id: string): Promise<boolean>;
    isDungeonCleared(id: string): boolean;
    bossEncounter(): { step: string | null } | null;
    dungeonState(): { phase: string; bossCount: number; endReason: string | null };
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

const CORRECT_OPTIONS: Readonly<Record<string, number>> = {
    awakening: 1, savings: 2, woods: 0, memory: 1,
    fire: 2, water: 0, electric: 1, ghost: 2,
};

// The active prompt follows the runtime's seeded question draw.
interface EncounterProbe {
    step: string | null;
    openChoice: boolean;
    promptKey: string | null;
}

async function encounter(page: Page): Promise<EncounterProbe | null> {
    return page.evaluate(() => (window as unknown as {
        __pmdTestApi: { bossEncounter(): EncounterProbe | null };
    }).__pmdTestApi.bossEncounter());
}

/** Real input advances text; choice buttons decide ballots. No clock sleeps. */
async function reachChoice(page: Page, step: string): Promise<EncounterProbe> {
    await expect(async () => {
        const state = await encounter(page);
        if (state?.step !== step || !state.openChoice) {
            const dialog = page.locator('app-story-text-dialog');
            if (await dialog.isVisible()) await page.keyboard.press('Enter');
        }
        expect((await encounter(page))?.step).toBe(step);
        await expect(page.locator('app-story-text-dialog .choice-option').first()).toBeVisible();
    }).toPass();
    return (await encounter(page))!;
}

async function finishDialogue(page: Page, outcome: 'clear' | 'fight'): Promise<void> {
    await expect(async () => {
        const state = await page.evaluate(() => (window as unknown as {
            __pmdTestApi: { dungeonState(): { bossCount: number; endReason: string | null } };
        }).__pmdTestApi.dungeonState());
        if (outcome === 'clear' ? state.endReason !== 'clear' : state.bossCount === 0) {
            if (await page.locator('app-story-text-dialog').isVisible()) await page.keyboard.press('Enter');
        }
        const next = await page.evaluate(() => (window as unknown as {
            __pmdTestApi: { dungeonState(): { bossCount: number; endReason: string | null } };
        }).__pmdTestApi.dungeonState());
        if (outcome === 'clear') {
            expect(next.endReason).toBe('clear');
            expect(next.bossCount).toBe(0);
        } else expect(next.bossCount).toBeGreaterThan(0);
    }).toPass();
}

test.describe('Mew first visit', () => {
    for (const wrong of [false, true]) {
        test(wrong ? 'a wrong quiz answer spawns Mew' : 'three correct answers clear without spawning Mew', async ({ game }) => {
            await game.skipWithoutAssets();
            const page = game.page;
            await enterBossFloor(page, 'buried-relic', 15142);
            await reachChoice(page, 'offer');
            await page.getByRole('button', { name: 'Take the quiz', exact: true }).click();
            for (let i = 1; i <= (wrong ? 1 : 3); i++) {
                const state = await reachChoice(page, `q${i}`);
                const id = state.promptKey?.match(/^story\.act1\.mew\.questions\.([a-z]+)\.prompt$/)?.[1];
                expect(id, 'active question exposed by bossEncounter()').toBeDefined();
                const correct = CORRECT_OPTIONS[id!];
                expect(correct).toBeDefined();
                const answer = wrong ? (correct + 1) % 3 : correct;
                await page.locator('app-story-text-dialog .choice-option').nth(answer).click();
            }
            await finishDialogue(page, wrong ? 'fight' : 'clear');
        });
    }
});

/** Continue bobs while ready. Native input uses the captured line's button,
 * never a global key or a locator that could retarget an emerging choice. */
async function advanceReadyEncounterLine(page: Page): Promise<void> {
    const box = page.locator('app-story-text-dialog');
    const line = await box.locator('.story-line-sizer').getAttribute('data-text');
    if (line === null) return;
    const button = await box.getByRole('button', { name: 'Continue', exact: true }).elementHandle();
    if (!button) return;
    try {
        const ownsLine = await button.evaluate((node, text) => {
            const dialog = node.closest('app-story-text-dialog');
            return node.isConnected && !!dialog && dialog === document.querySelector('app-story-text-dialog') &&
                dialog.querySelector('.story-line-sizer')?.getAttribute('data-text') === text &&
                node.classList.contains('ready') && !dialog.querySelector('.choice-option');
        }, line);
        if (!ownsLine) return;
        await button.press('Enter');
        await expect.poll(() => button.evaluate((node, text) =>
            !node.isConnected || !node.classList.contains('ready') ||
            node.closest('app-story-text-dialog')?.querySelector('.story-line-sizer')?.getAttribute('data-text') !== text,
        line)).toBe(true);
    } finally {
        await button.dispose();
    }
}

for (const side of ['Moltres', 'Zapdos'] as const) {
    test(`Mt. Blaze: siding with ${side} records the choice and spawns the boss`, async ({ game }) => {
        await game.skipWithoutAssets();
        const page = game.page;
        await enterBossFloor(page, 'mt-blaze', 2962);
        const box = page.locator('app-story-text-dialog');
        const option = box.getByRole('button', { name: new RegExp(`${side}$`) });
        // Wait for the current line to finish, then use its own Continue
        // button's native input. Capture its owner so the next key cannot
        // retarget an emerging reply; the ready button intentionally bobs.
        const advance = box.getByRole('button', { name: 'Continue', exact: true });
        for (let lines = 0; lines < 24; lines++) {
            await expect.poll(async () =>
                await option.isVisible() || await advance.evaluateAll(buttons =>
                    buttons.some(button => button.classList.contains('ready')),
                ),
            ).toBeTruthy();
            if (await option.isVisible()) break;
            await advanceReadyEncounterLine(page);
        }
        await expect(option).toBeVisible();
        await option.click();
        await expect.poll(async () => page.evaluate(async () =>
            (window as any).__pmdTestApi.getStoryRecord(),
        )).toMatchObject({ choices: { 'spine.mt-blaze-quarrel': side.toLowerCase() } });
        for (let lines = 0; lines < 16 && await box.isVisible(); lines++) {
            await expect.poll(async () =>
                !(await box.isVisible()) || await advance.evaluateAll(buttons =>
                    buttons.some(button => button.classList.contains('ready')),
                ),
            ).toBeTruthy();
            if (!(await box.isVisible())) break;
            await advanceReadyEncounterLine(page);
        }
        await expect(async () => {
            let state = await page.evaluate(() => (window as any).__pmdTestApi.dungeonState());
            if (state.phase !== 'player' || state.bossCount !== 1) {
                if (await box.isVisible()) await advanceReadyEncounterLine(page);
                state = await page.evaluate(() => (window as any).__pmdTestApi.dungeonState());
            }
            expect(state).toMatchObject({ phase: 'player', bossCount: 1 });
            await expect(box).toBeHidden();
        }).toPass({ timeout: 60_000 });
    });
}
