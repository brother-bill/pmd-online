import type { Page } from '@playwright/test';
import { test, expect } from '../helpers/fixtures';
import { openApp } from '../helpers/boot';

/**
 * Two pages of one browser context over one IndexedDB (PMD-ONLINE-G, the
 * "Save database closed under the tab" report: six of them on launch day,
 * 2026-12-01). Page A is the shared page, standing in the square with a
 * save; page B is a second tab of the same origin.
 *
 * 1. B opens the game. That is also what a deploy that changes no schema
 *    does: a newer build with the same schemas opens the same per-collection
 *    databases at the same IndexedDB version as this one
 *    (`save-database-closed.ts` says why). A keeps its save: no prompt, and a
 *    write A makes after B is up is in the database B reads.
 * 2. B upgrades one of A's databases to a higher IndexedDB version, which is
 *    what IndexedDB's `versionchange` is (Dexie's schema patch does exactly
 *    this; no build of the game does today). A gets the Reload prompt, the
 *    report carries the trigger and what the tab knew of it, a write after
 *    the close is refused rather than lost in silence, and after A's Reload
 *    everything A wrote up to that moment is there.
 *
 * Both need two pages over one IndexedDB, real Dexie connections and a real
 * reload, which no unit spec has (jsdom has no IndexedDB). B is a page of
 * the shared context, not a new context: a new context is a new IndexedDB.
 */

test.describe.configure({ mode: 'serial' });

/** The money A's profile holds, read through the game. */
function money(page: Page): Promise<number> {
    return page.evaluate(async () => (await (window as any).__pmdTestApi.getProfile()).money as number);
}

/** The save-closed prompt, by its title (`save_closed.title`). */
function closedPrompt(page: Page) {
    return page.getByRole('alertdialog', { name: 'Your save was closed' });
}

/** Every console line's arguments, as values, so a tags object can be read. */
function consoleArgs(page: Page): unknown[][] {
    const lines: unknown[][] = [];
    page.on('console', message => {
        void Promise.all(message.args().map(arg => arg.jsonValue().catch(() => null))).then(args => lines.push(args));
    });
    return lines;
}

test.describe('the save with a second tab open', () => {
    test('a second tab opening the game leaves the first tab its save', async ({ game }) => {
        await game.skipWithoutAssets();
        const a = game.page;
        const start = await money(a);
        await a.evaluate(() => (window as any).__pmdTestApi.earnMoney(111));

        const b = await a.context().newPage();
        try {
            await openApp(b);
            // B's save is open once its profile reads: `getProfile` awaits `ready`.
            expect(await money(b)).toBe(start + 111);

            await a.evaluate(() => (window as any).__pmdTestApi.earnMoney(222));
            expect(await money(a)).toBe(start + 333);
            // The write A made with B open reached the database both share.
            await expect.poll(() => money(b)).toBe(start + 333);
            await expect(closedPrompt(a)).toHaveCount(0);
            await expect(closedPrompt(b)).toHaveCount(0);
        } finally {
            await b.close();
        }
        await expect(closedPrompt(a)).toHaveCount(0);
        expect(await money(a)).toBe(start + 333);
    });

    test('a versionchange from another tab: the prompt, and what was written up to it is kept', async ({ game }) => {
        await game.skipWithoutAssets();
        const a = game.page;
        const logged = consoleArgs(a);
        await a.evaluate(() => (window as any).__pmdTestApi.earnMoney(333));
        const kept = await money(a);

        const b = await a.context().newPage();
        try {
            // Same origin, no game: B only upgrades the profile's database.
            await b.goto('/version.json');
            const upgraded = await b.evaluate(async () => {
                const profile = (await indexedDB.databases()).find(db => db.name?.endsWith('--pmdProfile'));
                if (!profile?.name || !profile.version) return `no profile database in ${JSON.stringify(await indexedDB.databases())}`;
                const { name, version } = profile;
                return new Promise<string>(resolve => {
                    const request = indexedDB.open(name, version + 1);
                    request.onupgradeneeded = () => undefined;
                    request.onblocked = () => resolve('blocked: the first tab did not let go');
                    request.onerror = () => resolve(`error: ${request.error?.message}`);
                    request.onsuccess = () => {
                        request.result.close();
                        resolve(`upgraded ${name} ${version} -> ${version + 1}`);
                    };
                });
            });
            expect(upgraded).toMatch(/^upgraded /);
        } finally {
            await b.close();
        }

        // A says so at once, with Reload as the one way out.
        await expect(closedPrompt(a)).toBeVisible();
        const reload = closedPrompt(a).getByRole('button', { name: 'Reload' });
        await expect(reload).toBeVisible();

        // Counted, not sent (2d61b500b): a versionchange is a newer build
        // retiring the database, so its report has its own message
        // (`SAVE_CLOSED_BY_VERSIONCHANGE_REPORT`) at `info`, which the budget
        // keeps as a breadcrumb and a count (`crash-report.service.spec.ts`).
        const message = 'Save database closed under the tab by a versionchange';
        await expect
            .poll(() => logged.find(args => args.at(-1) === message)?.[1] ?? null)
            .toMatchObject({ where: 'save/closed' });
        expect(logged.some(args => args.includes('Save database closed under the tab'))).toBe(false);

        // A write after the close is refused before it reaches the storage.
        const after = await a.evaluate(() =>
            (window as any).__pmdTestApi.earnMoney(1).then(
                () => 'written',
                (error: Error) => error.message,
            ),
        );
        expect(after).toContain('this write was not attempted');

        // Reload reopens the save as it was when it closed.
        await Promise.all([a.waitForEvent('load'), reload.click()]);
        await a.waitForFunction(() => !!(window as any).__pmdTestApi, undefined, { timeout: 60_000 });
        expect(await money(a)).toBe(kept);
        await expect(closedPrompt(a)).toHaveCount(0);
    });
});
