import { test, expect } from '../helpers/fixtures';
import type { Locator, Page } from '@playwright/test';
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

const CORRECT_OPTIONS: Readonly<Record<string, number>> = {
    awakening: 1, savings: 2, woods: 0, memory: 1,
    fire: 2, water: 0, electric: 1, ghost: 2,
};

// The active prompt follows the runtime's seeded question draw.
interface EncounterProbe {
    step: string | null;
    openChoice: boolean;
    promptKey: string | null;
    outcome: 'fight' | 'pass' | null;
}

async function encounter(page: Page): Promise<EncounterProbe | null> {
    return page.evaluate(() => (window as unknown as {
        __pmdTestApi: { bossEncounter(): EncounterProbe | null };
    }).__pmdTestApi.bossEncounter());
}

async function dungeonState(page: Page): Promise<{ phase: string; bossCount: number; endReason: string | null }> {
    return page.evaluate(() => (window as unknown as { __pmdTestApi: EncounterTestApi }).__pmdTestApi.dungeonState());
}

/** Pick a reply, then wait for the box to render the pick. */
async function answer(page: Page, reply: Locator): Promise<void> {
    const option = await reply.elementHandle();
    const before = await page.evaluate(() => document.querySelector('app-story-text-dialog .story-line-sizer')
        ?.getAttribute('data-text') ?? null);
    try {
        await option!.click();
        // A party ballot disables its replies; a solo pick moves to the next
        // line, which may reuse this very button.
        await page.waitForFunction(({ option, before }) =>
            !option.isConnected || (option as HTMLButtonElement).disabled ||
            document.querySelector('app-story-text-dialog .story-line-sizer')?.getAttribute('data-text') !== before,
        { option: option!, before }, { polling: 'raf' });
    } finally {
        await option?.dispose();
    }
}

/**
 * Read an encounter line by line, until the party ballot `step` is open or,
 * for `'outcome'`, until the scene has taken the box away and settled on a
 * fight or a pass. A choice is never pressed here.
 *
 * Each line is `advanceReadyLine` (2026-10-22): one in-page wait that
 * captures the line and focuses its Continue, the keyboard's press (one to
 * finish a crawl, one to acknowledge), and one in-page answer each, which
 * waits for the box to render the press. An empty gap between two batches is
 * not the end of the dialogue, only the scene's outcome is (`encounter:
 * 'outcome'`). It was a handle capture, three evaluates, an
 * `ElementHandle.press` (~0.8s) and two polls a line. `maxLines` counts the
 * lines read.
 */
async function readEncounter(page: Page, until: { step: string } | 'outcome', maxLines: number): Promise<void> {
    const want = until === 'outcome' ? null : until.step;
    for (let lines = 0; ;) {
        const read = await advanceReadyLine(page, { encounter: 'outcome' });
        if (read === 'settled') {
            expect(want, 'the encounter settled its outcome before the ballot opened').toBeNull();
            return;
        }
        if (read === 'choice') {
            // An answered ballot keeps its replies, disabled, until the box closes.
            const ballot = await page.evaluate(() => {
                const state = (window as unknown as {
                    __pmdTestApi: { bossEncounter(): EncounterProbe | null };
                }).__pmdTestApi.bossEncounter();
                return { open: !!document.querySelector('app-story-text-dialog .choice-option:not(:disabled)'),
                    step: state?.step ?? null, openChoice: !!state?.openChoice };
            });
            if (!ballot.open) {
                await page.waitForFunction(() => !document.querySelector('app-story-text-dialog .choice-option') ||
                    !!document.querySelector('app-story-text-dialog .choice-option:not(:disabled)'), undefined, { polling: 'raf' });
                continue;
            }
            if (want !== null && ballot.openChoice && ballot.step === want) return;
            throw new Error(`ballot ${ballot.step} opened while reading toward ${want ?? 'the outcome'}`);
        }
        if (read === 'read') {
            lines++;
            expect(lines, `the encounter reached ${want ?? 'its outcome'} within ${maxLines} lines`).toBeLessThanOrEqual(maxLines);
        }
    }
}

// Both quiz branches, and every question position, are mew-encounter.spec.ts.
// The browser keeps the branch nothing else walks end to end: three real
// replies, a pass and a gift, then the run's real clear.
test.describe('Mew first visit', () => {
    test('three correct answers clear without spawning Mew', async ({ game }) => {
        await game.skipWithoutAssets();
        const page = game.page;
        await enterBossFloor(page, 'buried-relic', 15142);
        await readEncounter(page, { step: 'offer' }, 24);
        await answer(page, page.getByRole('button', { name: 'Take the quiz', exact: true }));
        for (let i = 1; i <= 3; i++) {
            await readEncounter(page, { step: `q${i}` }, 24);
            const state = await encounter(page);
            const id = state?.promptKey?.match(/^story\.act1\.mew\.questions\.([a-z]+)\.prompt$/)?.[1];
            expect(id, 'active question exposed by bossEncounter()').toBeDefined();
            const correct = CORRECT_OPTIONS[id!];
            expect(correct).toBeDefined();
            await answer(page, page.locator('app-story-text-dialog .choice-option').nth(correct));
        }
        await readEncounter(page, 'outcome', 16);
        expect((await encounter(page))?.outcome).toBe('pass');
        await expect.poll(async () => {
            const { endReason, bossCount } = await dungeonState(page);
            return { endReason, bossCount };
        }, { timeout: 60_000 }).toEqual({ endReason: 'clear', bossCount: 0 });
    });
});

// Mt. Blaze's Moltres choice is played on boss-arena-ambience.spec.ts's mt-blaze
// entry, which already walks that boss intro to the fight.
