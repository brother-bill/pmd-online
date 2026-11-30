import type { Page } from '@playwright/test';
import { expect, test } from '../helpers/fixtures';
import { waitForPlayerControl } from '../helpers/walk';

/**
 * Auto's step-down notice and the chat (owner 2026-11-30: "This message box
 * appears covered by the chat UI in the bottom left, needs to be aware of
 * each other"). The line is the shell's one screen notice now
 * (`ScreenNoticeService`), placed every frame clear of everything that wears
 * `data-screen-notice-avoid`.
 *
 * What only a browser shows: the real chat panel, opened by its key over the
 * camp's real 3D view, in real layout, and the notice's real box beside it.
 * The rule at every screen shape (chat open, chat closed, phone upright and
 * on its side, insets) is `screen-notice-placement.spec.ts`; the live
 * region, the timer and every way it goes are `screen-notice.component.spec.ts`.
 *
 * The step down is forced through the camp's own handler
 * (`__pmdTestApi.camp3d.stepDown`) rather than by waiting out Auto's watch
 * on a slow GPU, which is a clock this suite never waits on.
 */

interface Box {
    x: number;
    y: number;
    width: number;
    height: number;
}

const intersects = (a: Box, b: Box): boolean =>
    a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;

/** The camp on the shared page, in 3D, drawing. */
async function arriveOnCamp3d(page: Page): Promise<void> {
    await page.evaluate(async () => {
        const api = (window as any).__pmdTestApi;
        // The fixture stores 2D; a device with nothing chosen arrives in 3D.
        api.campRendererPreference.clear();
        await api.setHomeTier(1);
        await api.openPlot();
    });
    await page.waitForFunction(() => (window as any).__pmdTestApi.currentScene() === 'PlotScene' && !!(window as any).__pmdTestApi.playerPos(), undefined, {
        timeout: 60_000,
    });
    await waitForPlayerControl(page);
    await page.waitForFunction(() => ((window as any).__pmdTestApi.camp3d?.state()?.frames ?? 0) > 1, undefined, { timeout: 30_000 });
}

/** The notice's box and every box it must avoid, as drawn. */
async function layout(page: Page): Promise<{ notice: Box; chat: Box; avoided: { what: string; box: Box }[] }> {
    // Two frames: the notice measures on one and is drawn where it measured on the next.
    await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
    return page.evaluate(() => {
        const box = (el: Element) => {
            const r = el.getBoundingClientRect();
            return { x: r.left, y: r.top, width: r.width, height: r.height };
        };
        const notice = document.querySelector('[data-screen-notice]')!;
        const chat = document.querySelector('.chat-panel:not(.resting)')!;
        const avoided = [...document.querySelectorAll('[data-screen-notice-avoid]')]
            .filter(el => el.getBoundingClientRect().width > 0 && el.getBoundingClientRect().height > 0)
            .map(el => ({ what: `${el.tagName.toLowerCase()}.${[...el.classList].join('.')}`, box: box(el) }));
        return { notice: box(notice), chat: box(chat), avoided };
    });
}

test('the step-down notice never sits under or over the open chat', async ({ game }, testInfo) => {
    const { page } = game;
    await game.skipWithoutAssets();
    await arriveOnCamp3d(page);

    // The chat, opened as a player opens it: T.
    await page.keyboard.press('t');
    const chat = page.locator('.chat-panel:not(.resting)');
    await expect(chat).toBeVisible();

    await page.evaluate(() => (window as any).__pmdTestApi.camp3d.stepDown('high'));
    const notice = page.locator('[data-screen-notice].placed');
    await expect(notice).toBeVisible();
    await expect(notice).toContainText('Auto lowered the video quality to High');
    // Said politely, from the region that was there before the line.
    await expect(page.locator('app-screen-notice [role="status"]')).toContainText('Auto lowered the video quality to High');

    const viewport = page.viewportSize()!;
    const check = async (label: string) => {
        const drawn = await layout(page);
        expect(intersects(drawn.notice, drawn.chat), `${label}: the notice and the open chat`).toBe(false);
        for (const { what, box } of drawn.avoided) {
            expect(intersects(drawn.notice, box), `${label}: the notice and ${what}`).toBe(false);
        }
        const size = page.viewportSize()!;
        expect(drawn.notice.x).toBeGreaterThanOrEqual(0);
        expect(drawn.notice.y).toBeGreaterThanOrEqual(0);
        expect(drawn.notice.x + drawn.notice.width).toBeLessThanOrEqual(size.width);
        expect(drawn.notice.y + drawn.notice.height).toBeLessThanOrEqual(size.height);
    };

    await check('desktop');
    await page.screenshot({ path: testInfo.outputPath('screen-notice-chat-desktop.png') });

    // A phone's width and height, on the same page: the chat takes the
    // whole width under its reading measure, and the notice moves off it.
    await page.setViewportSize({ width: 390, height: 844 });
    try {
        await expect(chat).toBeVisible();
        await check('phone-sized');
        await page.screenshot({ path: testInfo.outputPath('screen-notice-chat-phone.png') });
    } finally {
        await page.setViewportSize(viewport);
    }

    // Escape takes it down from anywhere outside a text field; the chat's
    // composer has focus, so its own Escape is first to close the chat.
    await page.keyboard.press('Escape');
    await expect(chat).toBeHidden();
    // Closing hands focus back to the game a task later; until then the
    // composer still has it, and Escape in a text field is the field's.
    await expect(page.locator('.talk-input')).not.toBeFocused();
    await page.keyboard.press('Escape');
    await expect(page.locator('[data-screen-notice]')).toHaveCount(0);
    await expect(page.locator('app-screen-notice [role="status"]')).toHaveText('');
});
