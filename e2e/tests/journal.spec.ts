import type { Locator } from '@playwright/test';
import { test, expect } from '../helpers/fixtures';
import { playerPos, waitForPlayerControl } from '../helpers/walk';
import { closeDialog } from '../helpers/close-dialog';


/** Exact unscaled Wiki dialog/frame contracts, not an arbitrary readable-area threshold. */
async function expectJournalBounds(journal: Locator): Promise<void> {
    await expect.poll(() => journal.evaluate(element => {
        const frame = element.querySelector<HTMLElement>('app-pmd-dialog-frame')!;
        const body = frame.querySelector<HTMLElement>('.frame-body')!;
        const region = element.querySelector<HTMLElement>('.journal-scroll')!;
        const dialog = element.closest<HTMLElement>('[role="dialog"]')!;
        const f = frame.getBoundingClientRect();
        const b = body.getBoundingClientRect();
        const r = region.getBoundingClientRect();
        const d = dialog.getBoundingClientRect();
        const css = getComputedStyle(frame);
        const number = (value: string): number => Number.parseFloat(value) || 0;
        const verticalBox = number(css.paddingTop) + number(css.paddingBottom)
            + number(css.borderTopWidth) + number(css.borderBottomWidth);
        const horizontalBox = number(css.paddingLeft) + number(css.paddingRight)
            + number(css.borderLeftWidth) + number(css.borderRightWidth);
        // Frame reserves at most 30dvh for each chrome region out of 92dvh.
        const minimumBody = (0.92 - 0.30 - 0.30) * innerHeight - verticalBox - 2 * number(css.rowGap);
        const inside = (rect: DOMRect): boolean => rect.left >= -1 && rect.top >= -1
            && rect.right <= innerWidth + 1 && rect.bottom <= innerHeight + 1;
        return {
            fullFrame: Math.abs(f.width - Math.min(1100, innerWidth * 0.94)) <= 1
                && Math.abs(f.height - innerHeight * 0.92) <= 1,
            frameInside: inside(f), dialogInside: inside(d),
            dialogContainsFrame: d.width >= f.width - 1 && d.height >= f.height - 1,
            bodyReadable: b.height >= minimumBody - 1 && b.width >= f.width - horizontalBox - 1,
            regionReadable: r.height >= minimumBody - 1 && r.width > 0,
            measured: { frameWidth: f.width, frameHeight: f.height, bodyWidth: b.width, bodyHeight: b.height,
                regionHeight: r.height, minimumBody, viewportWidth: innerWidth, viewportHeight: innerHeight },
        };
    })).toMatchObject({ fullFrame: true, frameInside: true, dialogInside: true,
        dialogContainsFrame: true, bodyReadable: true, regionReadable: true });
}

test('Wiki chapters and Close retain the live game route and restore player control', async ({ game }) => {
    const { page } = game;
    await game.skipWithoutAssets();
    await waitForPlayerControl(page);
    const originalUrl = page.url();
    const position = await playerPos(page);
    await page.keyboard.press('Escape');
    await page.getByRole('button', { name: 'Wiki', exact: true }).click();
    const journal = page.locator('app-journal-dialog');
    await expect(journal).toBeVisible();
    await expectJournalBounds(journal);
    await journal.screenshot({ path: test.info().outputPath('journal-desktop.png') });
    await journal.locator('nav a[href="/wiki#multiplayer"]').click();
    await expect(journal.locator('#multiplayer')).toBeInViewport();
    await expect(journal.getByRole('heading', { name: 'Co-op turns', exact: true })).toBeAttached();
    expect(page.url()).toBe(originalUrl);
    expect(await playerPos(page)).toEqual(position);
    await page.keyboard.press('Escape');
    await expect(journal).toBeHidden();
    await waitForPlayerControl(page);
    expect(page.url()).toBe(originalUrl);
    // Reopen at a phone width: the frame's X stays outside the scrolling handbook.
    await page.setViewportSize({ width: 390, height: 844 });
    await page.keyboard.press('Escape');
    await page.getByRole('button', { name: 'Wiki', exact: true }).click();
    await expect(journal).toBeVisible();
    const close = journal.locator('[data-pmd-frame-close]');
    await expect(close).toBeInViewport();
    await expectJournalBounds(journal);
    await journal.screenshot({ path: test.info().outputPath('journal-phone.png') });
    await page.setViewportSize({ width: 844, height: 390 });
    await expect(close).toBeInViewport();
    await expectJournalBounds(journal);
    await journal.screenshot({ path: test.info().outputPath('journal-landscape.png') });
    const ownership = await journal.evaluate(element => {
        const regions = [...element.querySelectorAll<HTMLElement>('[data-pmd-scroll-region]')];
        const wiki = element.querySelector<HTMLElement>('app-wiki')!;
        return { regions: regions.length, wikiOwnsScroll: getComputedStyle(wiki).overflowY === 'auto', wikiLang: wiki.lang };
    });
    expect(ownership).toEqual({ regions: 1, wikiOwnsScroll: false, wikiLang: 'en' });
    await closeDialog(journal);
    await waitForPlayerControl(page);
    expect(page.url()).toBe(originalUrl);
});
