import { test, expect } from '../helpers/fixtures';
import type { JSHandle, Locator, Page } from '@playwright/test';
import { enterBossFloor } from '../helpers/boot';

/** The scene owner must expose personal clears through isDungeonCleared. */
interface EncounterTestApi {
    markCleared(id: string): Promise<boolean>;
    setStoryFlag(flag: string, value?: boolean): Promise<void>;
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
        // The flag first: a Tiny Woods clear on the live square is what
        // starts Team Alakazam's walk-and-talk (39s, measured in
        // `pit-mode.spec.ts`), which is not this test's.
        await page.evaluate(async () => {
            const api = (window as unknown as { __pmdTestApi: EncounterTestApi }).__pmdTestApi;
            await api.setStoryFlag('team-alakazam-intro');
            await api.markCleared('tiny-woods');
        });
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

/**
 * Input changes the box's signals at once, but the box re-renders at
 * Angular's next change detection, a frame or more later on a busy runner.
 * Every read in `readEncounter` is of the DOM, so after each press or pick
 * the next read waits for that render; read before it, the box is still the
 * one the input left. That failed twice in four runs at `taskset -c 0,1`
 * (2026-10-21): a crawl the press had finished still read as typing, so the
 * next "finish" press advanced the line, and the line that press left read as
 * ready, then changed under the watch; and a ballot just answered still read
 * as open (`ballot q3 opened while reading toward the outcome`).
 */
async function pressRendered(page: Page, owner: JSHandle<{
    box: Element | null; line: Element | null; text: string | null; button: HTMLButtonElement | null;
}>): Promise<void> {
    // Rendered: the line finished (Continue `ready`) or is gone (a new line,
    // a ballot, another box or none).
    await page.waitForFunction(({ box, line, text, button }) =>
        !box?.isConnected || document.querySelector('app-story-text-dialog') !== box ||
        !line?.isConnected || box.querySelector('.story-line-sizer') !== line ||
        line.getAttribute('data-text') !== text || !!box.querySelector('.choice-option') ||
        !button?.isConnected || box.querySelector('button.advance-hint') !== button ||
        button.classList.contains('ready'), owner, { polling: 'raf' });
}

/** Pick a reply, then wait for the box to render the pick (`pressRendered`). */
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
 * Read an encounter through each line's own Continue button, until the party
 * ballot `step` is open or, for `'outcome'`, until the scene has taken the
 * box away and settled on a fight or a pass.
 *
 * Each step is ONE read of the box, its line, its controls and the scene's
 * encounter state, and the press goes to the captured button. Separate reads
 * (a reply's visibility, then the hint's `ready` class, then the line, then a
 * re-resolved locator) each saw a different moment of a box that bobs, types
 * and is replaced between batches; an empty gap between two batches is not
 * the end of the dialogue, only the scene's outcome is. A choice is never
 * pressed here. A line still typing gets one press to finish its crawl
 * (2026-10-18: waiting the crawl out cost seconds a line in CI), and the next
 * read waits for that press to render (`pressRendered`). `maxLines`
 * counts the presses that advance a ready line.
 */
async function readEncounter(page: Page, until: { step: string } | 'outcome', maxLines: number): Promise<void> {
    const want = until === 'outcome' ? null : until.step;
    for (let lines = 0; ;) {
        const capture = () => page.evaluateHandle(step => {
            const state = (window as unknown as {
                __pmdTestApi: { bossEncounter(): EncounterProbe | null };
            }).__pmdTestApi.bossEncounter();
            const box = document.querySelector('app-story-text-dialog');
            const line = box?.querySelector('.story-line-sizer') ?? null;
            const text = line?.getAttribute('data-text') ?? null;
            const button = box?.querySelector<HTMLButtonElement>('button.advance-hint') ?? null;
            // An answered ballot keeps its replies, disabled, until the box closes.
            const reply = box?.querySelector('.choice-option:not(:disabled)') ?? null;
            const status = !box
                ? (state?.outcome ? 'ended' : 'wait')
                : reply
                    ? (state?.openChoice && state.step === step ? 'reached' : 'ballot')
                    : line && text !== null && button && !box.querySelector('.choice-option')
                        ? (button.classList.contains('ready') ? 'press' : 'typing') : 'wait';
            return { status, step: state?.step ?? null, box, line, text, button };
        }, want);
        let captured: Awaited<ReturnType<typeof capture>> | undefined;
        let status = 'wait';
        await expect.poll(async () => {
            const candidate = await capture();
            status = await candidate.evaluate(owner => owner.status);
            if (status === 'wait') { await candidate.dispose(); return false; }
            captured = candidate;
            return true;
        }, `the encounter shows a ready line, ${want ?? 'its outcome'} or the ballot`).toBe(true);
        const owner = captured!;
        try {
            if (status === 'reached') return;
            if (status === 'typing') {
                // The first press finishes the crawl (25ms a character on the
                // wall clock, seconds a line); the next capture reads it ready.
                // A crawl that finished first takes this press as the advance,
                // which the next capture reads as the following line.
                const finish = await owner.getProperty('button');
                try {
                    await finish.asElement()?.press('Enter');
                } catch (error) {
                    if (!(error instanceof Error && /element is not attached to the DOM/i.test(error.message))) throw error;
                } finally { await finish.dispose(); }
                await pressRendered(page, owner);
                continue;
            }
            if (status === 'ended') {
                expect(want, 'the encounter settled its outcome before the ballot opened').toBeNull();
                return;
            }
            if (status === 'ballot') {
                const step = await owner.evaluate(o => o.step);
                throw new Error(`ballot ${step} opened while reading toward ${want ?? 'the outcome'}`);
            }
            expect(lines, `the encounter reached ${want ?? 'its outcome'} within ${maxLines} lines`).toBeLessThan(maxLines);
            // Watch the captured button BEFORE pressing: the next line may be
            // identical, and reuse this button and this data-text.
            const watch = await owner.evaluateHandle(({ box, line, text, button }) => {
                let progressed = false;
                const inspect = (records: MutationRecord[]) => {
                    if (records.some(record => !record.oldValue?.split(/\s+/).includes('ready') ||
                        !button?.classList.contains('ready'))) progressed = true;
                };
                const observer = new MutationObserver(inspect);
                observer.observe(button!, { attributes: true, attributeFilter: ['class'], attributeOldValue: true });
                const owned = () => !!box?.isConnected && document.querySelector('app-story-text-dialog') === box &&
                    !!line?.isConnected && box.querySelector('.story-line-sizer') === line &&
                    line.getAttribute('data-text') === text && !!button?.isConnected &&
                    box.querySelector('button.advance-hint') === button;
                return {
                    owned: () => owned() && !!button?.classList.contains('ready'),
                    progressed: () => {
                        inspect(observer.takeRecords());
                        return progressed || !owned() || !button?.classList.contains('ready');
                    },
                    disconnect: () => observer.disconnect(),
                };
            });
            const input = await owner.getProperty('button');
            try {
                // Nothing advances a ready line but input, so the capture still owns it.
                expect(await watch.evaluate(w => w.owned())).toBe(true);
                await input.asElement()!.press('Enter');
                lines++;
                await expect.poll(() => watch.evaluate(w => w.progressed()), 'the pressed line advanced').toBe(true);
            } finally {
                await watch.evaluate(w => w.disconnect());
                await watch.dispose();
                await input.dispose();
            }
        } finally {
            await owner.dispose();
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
