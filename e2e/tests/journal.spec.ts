import type { Locator } from '@playwright/test';
import { test, expect } from '../helpers/fixtures';
import { playerPos, waitForPlayerControl } from '../helpers/walk';
import { closeDialog } from '../helpers/close-dialog';


/**
 * Exact unscaled Wiki dialog/frame contracts, not an arbitrary readable-area
 * threshold. Off a phone: the centered panel, at most 1100px wide and 92% of
 * the window tall. On a phone's screen (`UI_DIALOG_FILL_QUERY`, the frame's
 * fill mode, #2094): the frame IS the safe area, and the reader takes the
 * whole screen under the pinned title, every pixel of it in view once the
 * column is scrolled to its end by a real wheel over the title.
 */
async function expectJournalBounds(journal: Locator): Promise<void> {
    const page = journal.page();
    const fill = await journal.locator('app-pmd-dialog-frame').evaluate(frame => frame.classList.contains('pmd-frame-fill'));
    const phone = await page.evaluate(() => innerWidth <= 500 || innerHeight <= 500);
    expect(fill, 'the frame fills the screen exactly on a phone').toBe(phone);
    if (fill) {
        // A real wheel over the pinned title scrolls the column (the edition
        // line goes under the title), never the reader inside it.
        const pin = await journal.locator('.frame-title').boundingBox();
        expect(pin, 'the pinned title has a box').not.toBeNull();
        await page.mouse.move(pin!.x + pin!.width / 2, pin!.y + pin!.height / 2);
        await page.mouse.wheel(0, 2000);
    }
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
        // The safe area as the page has it: the env() insets, read off a probe.
        const probe = document.createElement('div');
        probe.style.cssText = 'position:fixed;visibility:hidden;padding:env(safe-area-inset-top,0px) '
            + 'env(safe-area-inset-right,0px) env(safe-area-inset-bottom,0px) env(safe-area-inset-left,0px)';
        document.body.append(probe);
        const inset = getComputedStyle(probe);
        const safe = { left: number(inset.paddingLeft), top: number(inset.paddingTop),
            right: innerWidth - number(inset.paddingRight), bottom: innerHeight - number(inset.paddingBottom) };
        probe.remove();
        const inside = (rect: DOMRect): boolean => rect.left >= safe.left - 1 && rect.top >= safe.top - 1
            && rect.right <= safe.right + 1 && rect.bottom <= safe.bottom + 1;
        const fill = frame.classList.contains('pmd-frame-fill');
        let fullFrame: boolean;
        let bodyReadable: boolean;
        let regionReadable: boolean;
        let minimumBody: number;
        if (fill) {
            // The safe area, edge for edge.
            fullFrame = Math.abs(f.left - safe.left) <= 1 && Math.abs(f.top - safe.top) <= 1
                && Math.abs(f.right - safe.right) <= 1 && Math.abs(f.bottom - safe.bottom) <= 1;
            // The whole screen under the pinned title (its row and the gap
            // under it) down to the column's bottom padding, in view.
            const column = frame.querySelector<HTMLElement>(':scope > .frame-column-shell > .frame-column')!;
            const title = frame.querySelector<HTMLElement>('.frame-title')!;
            const t = title.getBoundingClientRect();
            const below = t.bottom + number(getComputedStyle(title).marginBottom);
            const columnCss = getComputedStyle(column);
            const end = column.getBoundingClientRect().bottom - number(columnCss.paddingBottom);
            minimumBody = end - below;
            const atEnd = column.scrollTop + column.clientHeight >= column.scrollHeight - 1;
            bodyReadable = atEnd && Math.abs(b.top - below) <= 1 && Math.abs(b.bottom - end) <= 1
                && b.width >= column.clientWidth - number(columnCss.paddingLeft) - number(columnCss.paddingRight) - 1;
            regionReadable = r.top >= below - 1 && r.bottom <= end + 1 && r.height >= minimumBody - 1 && r.width > 0;
        } else {
            const verticalBox = number(css.paddingTop) + number(css.paddingBottom)
                + number(css.borderTopWidth) + number(css.borderBottomWidth);
            const horizontalBox = number(css.paddingLeft) + number(css.paddingRight)
                + number(css.borderLeftWidth) + number(css.borderRightWidth);
            // Frame reserves at most 30dvh for each chrome region out of 92dvh.
            minimumBody = (0.92 - 0.30 - 0.30) * innerHeight - verticalBox - 2 * number(css.rowGap);
            fullFrame = Math.abs(f.width - Math.min(1100, innerWidth * 0.94)) <= 1
                && Math.abs(f.height - innerHeight * 0.92) <= 1;
            bodyReadable = b.height >= minimumBody - 1 && b.width >= f.width - horizontalBox - 1;
            regionReadable = r.height >= minimumBody - 1 && r.width > 0;
        }
        return {
            fullFrame, frameInside: inside(f), dialogInside: inside(d),
            dialogContainsFrame: d.width >= f.width - 1 && d.height >= f.height - 1,
            bodyReadable, regionReadable,
            measured: { fill, safe, frame: [f.left, f.top, f.width, f.height], dialog: [d.left, d.top, d.width, d.height],
                body: [b.top, b.width, b.height], region: [r.top, r.height], minimumBody,
                viewportWidth: innerWidth, viewportHeight: innerHeight },
        };
    })).toMatchObject({ fullFrame: true, frameInside: true, dialogInside: true,
        dialogContainsFrame: true, bodyReadable: true, regionReadable: true });
}

/** The scroll regions inside the journal, by class: who owns the scroll. */
async function scrollOwnership(journal: Locator) {
    return journal.evaluate(element => {
        const regions = [...element.querySelectorAll<HTMLElement>('[data-pmd-scroll-region]')].map(region =>
            ['frame-column', 'journal-scroll'].find(name => region.classList.contains(name)) ?? region.className);
        const wiki = element.querySelector<HTMLElement>('app-wiki')!;
        return { regions, wikiOwnsScroll: getComputedStyle(wiki).overflowY === 'auto', wikiLang: wiki.lang };
    });
}

test('Wiki chapters and Close retain the live game route and restore player control', async ({ game }) => {
    const { page } = game;
    await game.skipWithoutAssets();
    await waitForPlayerControl(page);
    const originalUrl = page.url();
    const position = await playerPos(page);
    await page.keyboard.press('Tab');
    await page.getByRole('button', { name: 'Wiki', exact: true }).click();
    const journal = page.locator('app-journal-dialog');
    await expect(journal).toBeVisible();
    await expectJournalBounds(journal);
    // Off a phone the reader is the one scroll region.
    expect(await scrollOwnership(journal)).toEqual({ regions: ['journal-scroll'], wikiOwnsScroll: false, wikiLang: 'en' });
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
    // Reopen at a phone width: the frame fills the screen, and its X stays
    // outside the scrolling handbook.
    await page.setViewportSize({ width: 390, height: 844 });
    await page.keyboard.press('Tab');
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
    // On a phone the frame's column is the dialog's scroller too (the edition
    // line goes under the pinned title), and the reader keeps its own.
    expect(await scrollOwnership(journal)).toEqual({ regions: ['frame-column', 'journal-scroll'], wikiOwnsScroll: false, wikiLang: 'en' });
    await closeDialog(journal);
    await waitForPlayerControl(page);
    expect(page.url()).toBe(originalUrl);
});
