import { expect, test } from '../helpers/fixtures';
import type { Page } from '@playwright/test';
import { enterBossFloor } from '../helpers/boot';
const CORRECT_OPTIONS: Readonly<Record<string, number>> = {
    awakening: 1, savings: 2, woods: 0, memory: 1,
    fire: 2, water: 0, electric: 1, ghost: 2,
};

// Runtime follow-up: bossEncounter() must expose the active ballot's promptKey.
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

test.describe.configure({ mode: 'serial' });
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
