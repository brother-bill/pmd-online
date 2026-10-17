import { expect, type Page } from '@playwright/test';
import { nextFrame } from './walk';

/**
 * Use the current Continue to finish its typewriter, then acknowledge that
 * same rendered line. Observe its replacement or the next typing generation.
 *
 * A prompt line's typing replaces Continue with its replies. A locator would
 * then wait for some later dialog's Continue, and Enter on a visible choice
 * picks its default reply. So the box, line and button are captured once, and
 * a choice, a retired box or a changed line returns without any input.
 */
export async function advanceReadyLine(page: Page, settled?: () => Promise<boolean>): Promise<void> {
    const scene = await page.evaluate(() => (window as any).__pmdTestApi.currentScene());
    // The beach cutscene can close its story box while actors are staged. Wait
    // on the rendered owner or scene transition, yielding a frame each time;
    // the test's existing 90s case budget remains the outer bound. `settled`
    // is the caller's "the scene is over": with no box left to come back,
    // nothing else here would ever end the wait.
    while (true) {
        const state = await page.evaluate(previous => {
            if ((window as any).__pmdTestApi.currentScene() !== previous) return 'scene';
            const box = document.querySelector('app-story-text-dialog');
            if (!box) return 'waiting';
            if (box.querySelector('.choice-option')) return 'choice';
            return box.querySelector('button.advance-hint') ? 'input' : 'waiting';
        }, scene);
        if (state === 'scene' || state === 'choice') return;
        if (state === 'input') break;
        if (settled && await settled()) return;
        await nextFrame(page);
    }
    const owner = await page.evaluateHandle(() => {
        const box = document.querySelector('app-story-text-dialog');
        const line = box?.querySelector('.story-line-sizer') ?? null;
        return { box, line, before: line?.getAttribute('data-text') ?? null,
            button: box?.querySelector('button.advance-hint') ?? null };
    });
    const buttonHandle = await owner.getProperty('button');
    const button = buttonHandle.asElement();
    // progressed: this Continue no longer owns this line (choice, new line,
    // retired or idle box). ready: it owns it and the line finished typing.
    const state = () => owner.evaluate(({ box, line, before, button: input }) => {
        const progressed = !box?.isConnected || document.querySelector('app-story-text-dialog') !== box ||
            !line?.isConnected || box.querySelector('.story-line-sizer') !== line ||
            line.getAttribute('data-text') !== before || !!box.querySelector('.choice-option') ||
            !input?.isConnected || box.querySelector('button.advance-hint') !== input;
        return { progressed, ready: !progressed && input!.classList.contains('ready'), before };
    });
    try {
        expect((await state()).before).not.toBeNull();
        const pressOwned = async () => {
            try {
                // An ElementHandle never retargets a later Continue.
                await button!.press('Enter');
            } catch (error) {
                // A replacement can detach it during focus; that is progression.
                if (error instanceof Error && /not attached to the DOM/i.test(error.message) &&
                    (await state()).progressed) return;
                throw error;
            }
        };
        const first = await state();
        if (first.progressed) return;
        if (!first.ready) {
            // The product's first interaction completes the crawl. If typing
            // completed just before the key arrived, progression owns the result.
            await pressOwned();
            await expect.poll(async () => {
                const current = await state();
                return current.progressed || current.ready;
            }).toBe(true);
        }
        if ((await state()).progressed) return;
        expect((await state()).ready).toBe(true);
        await pressOwned();
        await expect.poll(async () => {
            const current = await state();
            // Consecutive identical lines can reuse every DOM node and text;
            // a ready line restarting its typewriter is a new generation too.
            return current.progressed || !current.ready;
        }).toBe(true);
    } finally {
        await buttonHandle.dispose();
        await owner.dispose();
    }
}

/**
 * Read a story scene line by line until it records `beat`.
 *
 * The beat is written AFTER the scene's last box closes (`markBeat` is a
 * queued profile write), so the box is gone while the beat still reads
 * unset. Checking the beat once and then asking `advanceReadyLine` for
 * another line waited for a box that never came back: on a loaded box
 * (load ~10, 2026-10-17) that hung `tutorial-skip` to its 90s timeout about
 * half the time. So the wait for the next line also ends on the beat.
 */
export async function readUntilBeat(page: Page, beat: string, maxLines = 8): Promise<void> {
    const recorded = () => page.evaluate(async id =>
        (await (window as any).__pmdTestApi.getStoryRecord())?.beats?.[`spine.${id}`] === true, beat);
    for (let line = 0; line < maxLines && !(await recorded()); line++) await advanceReadyLine(page, recorded);
    await expect.poll(recorded).toBe(true);
}

export async function readStory(page: Page, journalRead: { value: boolean }): Promise<void> {
    const box = page.locator('app-story-text-dialog');
    for (let line = 0; line < 100; line++) {
        // A turn can queue a coach line before its asynchronous script opens
        // the dialog. Observe a real rendered frame and its actual input owner.
        // Quiet means the leader's prompt is OPEN with input free: a coach
        // tip claims input as its player phase begins, before that prompt
        // opens, so an open, uncaptured prompt has no tip still to come this
        // turn. `playerPromptReady()` is not that: it stays true between
        // prompts and through the leader's own action, and a read that
        // passed there let the next turn's tip open under the caller's
        // following press (2026-10-17: the stairs step went into the Journal
        // tip and the spec waited on a floor that never came).
        await nextFrame(page);
        await expect.poll(async () => {
            if (await box.isVisible()) return true;
            return page.evaluate(() => {
                const api = (window as any).__pmdTestApi;
                const player = api.shopCheckoutDiagnostics()?.scene?.player;
                return !!player && !player.uiCaptured && api.playerPromptOpen() &&
                    api.dungeonState().phase === 'player';
            });
        }).toBe(true);
        if (!(await box.isVisible())) {
            await expect(box).toBeHidden();
            return;
        }
        const read = box.getByRole('button', { name: 'Read Journal', exact: true });
        const advance = box.getByRole('button', { name: 'Continue', exact: true });
        // Continue is already usable during the crawl: its first real Enter
        // finishes typing. advanceReadyLine retains the captured owner and
        // returns if that reveals choices instead of advancing another line.
        await expect.poll(async () => await read.isVisible() || await advance.isVisible()).toBe(true);
        if (await read.isVisible()) {
            await expect(box.getByRole('button', { name: 'Keep going', exact: true })).toBeVisible();
            if (journalRead.value) {
                await box.getByRole('button', { name: 'Keep going', exact: true }).click();
            } else {
                const originalUrl = page.url();
                await read.click();
                await expect(box).toBeHidden();
                const journal = page.locator('app-journal-dialog');
                await expect(journal).toBeVisible();
                await expect(journal.locator('#recruitment')).toBeInViewport();
                await expect(journal.getByRole('heading', { name: 'Recruitment & IQ', exact: true })).toBeVisible();
                expect(page.url()).toBe(originalUrl);
                expect(await page.evaluate(() => (window as any).__pmdTestApi.currentScene())).toBe('DungeonScene');
                await journal.getByRole('button', { name: 'Close Journal', exact: true }).click();
                await expect(journal).toBeHidden();
                journalRead.value = true;
            }
        } else await advanceReadyLine(page);
    }
    await expect(box).toBeHidden();
}

/**
 * Press the step from the tile beside the stairs onto them, and say what the
 * floor did with it.
 *
 * Not `takeTurn`: the stairs halt this floor's turn loop before its round
 * ends, and the rebuilt floor restarts the count, so no turn counter ever
 * says the step landed. The floor number does. The press can also spend
 * some other turn (a confused stumble) or never be taken, and both used to
 * leave the spec waiting on floor two with no bound while the coach's next
 * tip (the Journal's reply group) sat open over a floor that would never
 * advance (2026-10-17). So this answers rather than waits:
 *  - 'floor': the stairs took the leader and floor two is being built;
 *  - 'turn': this floor spent a turn or opened a story box, which the walk
 *    reads (`readStory`) before it routes again;
 *  - 'dropped': the prompt never took the press, or took it back.
 * `readStory` has the leader at an open, uncaptured prompt before this runs.
 */
export async function stepOntoStairs(page: Page, key: string): Promise<'floor' | 'turn' | 'dropped'> {
    const before: number = await page.evaluate(() => (window as any).__pmdTestApi.dungeonState().turnNumber);
    await page.keyboard.press(key);
    // The open prompt takes a press within a frame or two, so one still open
    // after this retry bound (takeTurn's landed bound) never took it.
    const taken = await page.waitForFunction(turn => {
        const api = (window as any).__pmdTestApi;
        return api.tutorialState()?.floor === 2 || !!document.querySelector('app-story-text-dialog') ||
            api.dungeonState().turnNumber !== turn || !api.playerPromptOpen();
    }, before, { timeout: 3_000 }).then(() => true, () => false);
    if (!taken) return 'dropped';
    // The action resolves into one of: floor two built, this floor's round
    // ended (or a box opened), the same prompt back (a refused step), or the
    // run over (the walk's next read fails on it).
    await page.waitForFunction(turn => {
        const api = (window as any).__pmdTestApi;
        const state = api.dungeonState();
        return api.tutorialState()?.floor === 2 || !!document.querySelector('app-story-text-dialog') ||
            state.turnNumber !== turn || !state.dungeonActive || api.playerPromptOpen();
    }, before);
    return page.evaluate(turn => {
        const api = (window as any).__pmdTestApi;
        if (api.tutorialState()?.floor === 2) return 'floor' as const;
        const state = api.dungeonState();
        return document.querySelector('app-story-text-dialog') || state.turnNumber !== turn || !state.dungeonActive
            ? 'turn' as const : 'dropped' as const;
    }, before);
}
