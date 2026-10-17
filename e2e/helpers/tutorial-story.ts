import { expect, type Locator, type Page } from '@playwright/test';
import { enterRoad } from './boot';
import { nextFrame, waitForPlayerControl, walkIntoExit } from './walk';

/**
 * Use the current Continue to finish its typewriter, then acknowledge that
 * same rendered line. Observe its replacement or the next typing generation.
 *
 * A prompt line's typing replaces Continue with its replies. A locator would
 * then wait for some later dialog's Continue, and Enter on a visible choice
 * picks its default reply. So the box, line and button are captured once, and
 * a choice, a retired box or a changed line returns without any input.
 */
export async function advanceReadyLine(page: Page): Promise<void> {
    const scene = await page.evaluate(() => (window as any).__pmdTestApi.currentScene());
    // The beach cutscene can close its story box while actors are staged. Wait
    // on the rendered owner or scene transition, yielding a frame each time;
    // the test's existing 90s case budget remains the outer bound.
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


export async function readStory(page: Page, journalRead: { value: boolean }): Promise<void> {
    const box = page.locator('app-story-text-dialog');
    for (let line = 0; line < 100; line++) {
        // A turn can queue a coach line before its asynchronous script opens
        // the dialog. Observe a real rendered frame and its actual input owner.
        await nextFrame(page);
        await expect.poll(async () => {
            if (await box.isVisible()) return true;
            return page.evaluate(() => {
                const api = (window as any).__pmdTestApi;
                const player = api.shopCheckoutDiagnostics()?.scene?.player;
                return !!player && !player.uiCaptured && api.playerPromptReady() &&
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
 * A save that woke on the beach but never answered the lost child's plea —
 * the old order's mid-intro save, which met the plea in the square — walked
 * into the square from the south road. The square sends it straight on to
 * the beach (`beachOwed`), where the plea plays alone, with no cold open.
 * Reads up to the plea's reply and no further: resolves with "Let's go."
 * showing (Enter on a visible choice would pick its default).
 */
export async function walkIntoBeachPlea(page: Page): Promise<Locator> {
    await enterRoad(page, 'south', 'DistrictSouthScene');
    // The scene key precedes the async walker and its keyboard controls.
    // A key pressed before those controls exist is never held by Phaser.
    await page.waitForFunction(() => !!(window as any).__pmdTestApi.playerPos());
    await waitForPlayerControl(page);
    await walkIntoExit(page, 'ArrowUp', 'HubWorldScene');
    await page.waitForFunction(() => (window as any).__pmdTestApi.currentScene() === 'BeachIntroScene');
    const go = page.getByRole('button', { name: "Let's go.", exact: true });
    for (let line = 0; line < 6 && !(await go.isVisible()); line++) await advanceReadyLine(page);
    await expect(go).toBeVisible();
    return go;
}
