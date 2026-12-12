import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import type { Locator, Page } from '@playwright/test';
import { test, expect } from '../helpers/fixtures';
import { openGateMap } from '../helpers/boot';
import { settledLayout } from '../helpers/settled-layout';
import { setOutLayoutFor, setOutShortFor } from '@pmd-app/features/dungeon/ui/dialog/set-out-dialog/set-out-layout';

/**
 * Set Out Exploring's event panel (owner playtest 2026-11-21): the weekly
 * raid and Jirachi's Week explain themselves in the gate's detail, with a
 * countdown on the server's clock written in the player's own time, and the
 * panel never pushes Enter off the screen.
 *
 * On the phone the frame fills the screen and scrolls as one column (#2094),
 * and the gate asks for the body to take only what the title and the footer
 * leave (`fillBody="rest"`), so Enter is on the FIRST screen there: in the
 * window with the column unscrolled, not merely reachable by a scroll.
 *
 * Browser-only because its subject is real layout at real viewports (the
 * footer's Enter inside the window at 1280×720 and on a 390×844 phone, the
 * phone's detail page) and the handbook opening over the gate. What the
 * panel SAYS, and every countdown, is `event-panel.spec.ts` and the dialog's
 * unit spec, on a pinned clock.
 *
 * Screenshots go into the report as attachments. With `PMD_REVIEW_DIR` set
 * they are also written there (the review folder under `records/review/`).
 */

test.describe.configure({ mode: 'serial' });

const VIEWPORTS = [
    { name: '2560x1440', width: 2560, height: 1440 },
    { name: '1280x720', width: 1280, height: 720 },
    { name: '390x844', width: 390, height: 844 },
] as const;

async function shot(page: Page, name: string): Promise<void> {
    const body = await page.screenshot();
    await test.info().attach(name, { body, contentType: 'image/png' });
    const dir = process.env['PMD_REVIEW_DIR'];
    if (dir) {
        mkdirSync(dir, { recursive: true });
        await page.screenshot({ path: join(dir, `${name}.png`) });
    }
}

/**
 * Enter is wholly inside the window: the panel scrolls in the detail, it never
 * grows the pane. On a phone, where the frame's column scrolls, that is with
 * the column where it opened (scrolled 0), so no scroll brought Enter there.
 * The shared page has no safe-area insets, so the window is the safe area.
 */
async function expectInWindow(page: Page, target: Locator): Promise<void> {
    const columnScroll = await target.evaluate(el => {
        const frame = el.closest('app-pmd-dialog-frame');
        if (!frame?.classList.contains('pmd-frame-fill')) return null;
        return frame.querySelector<HTMLElement>(':scope > .frame-column-shell > .frame-column')?.scrollTop ?? null;
    });
    const size = page.viewportSize()!;
    if (size.width <= 500 || size.height <= 500) {
        expect(columnScroll, 'on a phone Enter is on the first screen: the column has not scrolled').toBe(0);
    }
    const box = await target.boundingBox();
    expect(box, 'Enter has a box').not.toBeNull();
    expect(box!.y).toBeGreaterThanOrEqual(0);
    expect(box!.x).toBeGreaterThanOrEqual(0);
    expect(box!.y + box!.height).toBeLessThanOrEqual(size.height);
    expect(box!.x + box!.width).toBeLessThanOrEqual(size.width);
}

/**
 * After a resize, wait for the gate to be laid out for the new window before
 * anything is measured: the page has published the magnification model for
 * its new container (the pane's zoom), and the gate's own breakpoints
 * (`data-layout`, `data-short`, from ResizeObservers on its frame) agree with
 * the frame it has now. Build Site Images run 45897801567 measured Enter at
 * y 862.66 in a 720-high window: exactly the 2560x1440 layout (its zoom, its
 * footer not yet folded) read before either had followed the resize, on a
 * runner at four workers.
 */
async function resizeSettled(page: Page, gate: Locator, viewport: { width: number; height: number }): Promise<void> {
    await page.setViewportSize({ width: viewport.width, height: viewport.height });
    await settledLayout(page, viewport);
    await expect
        .poll(
            async () => {
                const seen = await gate.evaluate(host => {
                    const frame = host.querySelector('app-pmd-dialog-frame');
                    return {
                        width: frame?.clientWidth ?? 0,
                        height: frame?.clientHeight ?? 0,
                        layout: host.getAttribute('data-layout'),
                        short: host.hasAttribute('data-short'),
                    };
                });
                if (seen.width === 0 || seen.height === 0) return 'no frame yet';
                const layout = setOutLayoutFor(seen.width);
                const short = setOutShortFor(seen.height);
                return seen.layout === layout && seen.short === short
                    ? 'settled'
                    : `frame ${seen.width}x${seen.height} wants ${layout}${short ? ', short' : ''}; shows ${seen.layout}${seen.short ? ', short' : ''}`;
            },
            { message: 'the gate never laid itself out for the new window', timeout: 15_000 },
        )
        .toBe('settled');
}

/**
 * A phone's detail page has its one way back pinned at its top (#6365):
 * "‹ Events", named "Back to Events", wholly on screen, and a tap on it
 * lands on it rather than on something drawn over it.
 */
async function expectBackBar(gate: Locator): Promise<void> {
    const bar = gate.locator('[data-set-out-page-back]');
    await expect(bar).toBeVisible();
    await expect(bar).toHaveAccessibleName('Back to Events');
    await expect(bar).toContainText('Events');
    await expectInWindow(gate.page(), bar);
    const hit = await bar.evaluate(el => {
        const r = el.getBoundingClientRect();
        const top = document.elementFromPoint((r.left + r.right) / 2, (r.top + r.bottom) / 2);
        return !!top && el.contains(top);
    });
    expect(hit, 'a tap on the back bar lands on it').toBe(true);
}

/** Opens the gate on its list, on the Events tab. */
async function openEvents(page: Page): Promise<Locator> {
    await openGateMap(page);
    const gate = page.locator('app-set-out-dialog');
    await gate.locator('[data-set-out-view="list"]').click();
    await gate.getByRole('tab', { name: /events/i }).click();
    return gate;
}

test.describe('the gate explains its events', () => {
    test('the raid: its week, a countdown to Monday 02:00 New York, the next boss, at three sizes', async ({ game }) => {
        const { page } = game;
        await game.skipWithoutAssets();
        // The raid opens after Tiny Woods; the Team Alakazam beat first, as
        // `pit-mode` explains (`markCleared` would start it on the square).
        await page.evaluate(() => {
            const api = (window as any).__pmdTestApi;
            return api.arrange(async () => {
                await api.setStoryFlag('team-alakazam-intro');
                await api.markCleared('tiny-woods');
            });
        });
        const original = page.viewportSize();
        try {
            const gate = await openEvents(page);
            await gate.locator('.place-list button.place[data-kind="raid"]').click();
            const panel = gate.locator('[data-set-out-event="raid"]');
            await expect(panel).toBeVisible();
            await expect(panel.locator('[data-set-out-event-status]')).toContainText(/This week: .+ Raid/);
            await expect(panel.locator('[data-set-out-event-next]')).toContainText(/Next week: .+ Raid/);

            // The rotation instant is a Monday at 02:00 in New York, whatever the box's zone.
            const iso = await panel.locator('[data-set-out-timer="raid-rotates"] time').getAttribute('datetime');
            const newYork = new Intl.DateTimeFormat('en-US', {
                timeZone: 'America/New_York',
                weekday: 'short',
                hour: 'numeric',
                minute: '2-digit',
            }).format(new Date(iso!));
            expect(newYork).toBe('Mon 2:00 AM');
            await expect(panel.locator('.event-countdown')).toHaveText(/\d+(d|h|m)/);

            for (const viewport of VIEWPORTS) {
                // The layout follows the pane's own size (a ResizeObserver): wait for it.
                await resizeSettled(page, gate, viewport);
                const narrow = viewport.width < 600;
                await expect(gate).toHaveAttribute('data-layout', narrow ? 'narrow' : 'wide');
                if (narrow) {
                    // Side by side a press selects and keeps nothing (#6365): on a
                    // phone the detail is its own page, reached by choosing the row.
                    await gate.locator('.place-list button.place[data-kind="raid"]').click();
                    await expectBackBar(gate);
                }
                await expect(panel).toBeVisible();
                await expectInWindow(page, gate.locator('[data-set-out-enter]'));
                await shot(page, `raid-${viewport.name}`);
            }
        } finally {
            if (original) await page.setViewportSize(original);
        }
    });

    test('Jirachi’s Week on Wish Cave, and Read more opens the handbook over the gate', async ({ game }) => {
        const { page } = game;
        await game.skipWithoutAssets();
        // Days 1 to 3 played: the week is on, and day 4 (the Landing's) is the
        // next, which the square only nudges, so nothing plays over the gate.
        await page.evaluate(() => {
            const api = (window as any).__pmdTestApi;
            return api.arrange(async () => {
                await api.setStoryFlag('team-alakazam-intro');
                await api.markCleared('tiny-woods');
                for (const day of [1, 2, 3]) await api.markStoryBeat(`act2.jirachi-day-${day}`);
            });
        });
        const original = page.viewportSize();
        try {
            const gate = await openEvents(page);
            const row = gate.locator('.place-list button.place[data-kicker="event"]').first();
            await row.focus();
            const panel = gate.locator('[data-set-out-event="jirachi-week"]');
            await expect(panel).toBeVisible();
            await expect(panel.locator('[data-set-out-event-status]')).toContainText('Day 3 of 7');
            await expect(panel).toContainText('Wish Cave');

            for (const viewport of VIEWPORTS) {
                await resizeSettled(page, gate, viewport);
                await expect(gate).toHaveAttribute('data-layout', viewport.width < 600 ? 'narrow' : 'wide');
                if (viewport.width < 600) {
                    // On a phone the detail is its own page, reached by choosing the row.
                    await row.click();
                    await expectBackBar(gate);
                }
                await expect(panel).toBeVisible();
                await expectInWindow(page, gate.locator('[data-set-out-enter]'));
                await shot(page, `jirachi-${viewport.name}`);
            }

            await panel.locator('[data-set-out-event-wiki]').click();
            const journal = page.locator('app-journal-dialog');
            await expect(journal).toBeVisible();
            await expect(journal.locator('#events')).toBeAttached();
            await page.keyboard.press('Escape');
            await expect(journal).toBeHidden();
            // The gate is still there under it.
            await expect(gate).toBeVisible();
        } finally {
            if (original) await page.setViewportSize(original);
        }
    });
});
