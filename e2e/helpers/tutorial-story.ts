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

