import type { Page } from '@playwright/test';
import { test, expect } from '../helpers/fixtures';

/**
 * The browser closing the save under the tab, and the tab opening it again
 * in place (PMD-ONLINE-G, launch night 2026-12-01: nine reports in ten from
 * iPhones, where Safari closes a page's IndexedDB connections when the tab
 * goes to the background or the phone locks).
 *
 * The close is the one the browser makes: every IndexedDB connection the
 * save holds is closed under Dexie and gets IndexedDB's own `close` event
 * (`__pmdTestApi.closeSaveLikeTheBrowser`; a page's own `close()` never
 * fires that event, so it is dispatched). The tab is put in the background
 * first by the page's own visibility (`document.hidden`, `visibilityState`
 * and a `visibilitychange`), which is all the game and Phaser read.
 *
 * 1. Closed while hidden, back in view: no prompt, the game carries on, and
 *    the write the player made while it was away and one made after are both
 *    in the database (read over a connection of the test's own, not through
 *    the game).
 * 2. Closed while hidden, and the profile's document changed under it
 *    before the tab came back: the reopen finds the save is not what it
 *    left, writes nothing, and the Reload prompt goes up as it did before.
 *
 * It needs real IndexedDB connections and a real Dexie reopening them, which
 * no unit spec has (jsdom has no IndexedDB); `save-database-reopen.spec.ts`
 * holds the rest over RxDB's memory storage.
 */

test.describe.configure({ mode: 'serial' });

/** The profile document as it is in IndexedDB, read over a connection of the test's own. */
function storedProfile(page: Page): Promise<{ money: number; _rev: string } | string> {
    return page.evaluate(async () => {
        const profile = (await indexedDB.databases()).find(db => db.name?.endsWith('--pmdProfile'));
        if (!profile?.name) return 'no profile database';
        const name = profile.name;
        return new Promise<{ money: number; _rev: string } | string>(resolve => {
            // No version: opens what is there, and never upgrades it.
            const request = indexedDB.open(name);
            request.onerror = () => resolve(`error: ${request.error?.message}`);
            request.onsuccess = () => {
                const idb = request.result;
                const read = idb.transaction('docs', 'readonly').objectStore('docs').get('main');
                read.onsuccess = () => {
                    idb.close();
                    resolve(read.result ?? 'no main profile');
                };
                read.onerror = () => {
                    idb.close();
                    resolve(`error: ${read.error?.message}`);
                };
            };
        });
    });
}

/** What the game holds as its money, read through the game. */
function money(page: Page): Promise<number> {
    return page.evaluate(async () => (await (window as any).__pmdTestApi.getProfile()).money as number);
}

/** The tab in the background (`hidden`) or back in view, as the page sees it. */
function setHidden(page: Page, hidden: boolean): Promise<void> {
    return page.evaluate(value => {
        if (value) {
            Object.defineProperty(document, 'hidden', { configurable: true, get: () => true });
            Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => 'hidden' });
        } else {
            delete (document as any).hidden;
            delete (document as any).visibilityState;
        }
        document.dispatchEvent(new Event('visibilitychange'));
    }, hidden);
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

/** Start a write that the page keeps (`window.__pendingWrite`), and say whether it settled yet. */
function startWrite(page: Page, amount: number): Promise<void> {
    return page.evaluate(value => {
        const state = { settled: null as string | null };
        (window as any).__pendingWrite = state;
        (window as any).__pmdTestApi.earnMoney(value).then(
            () => (state.settled = 'written'),
            (error: Error) => (state.settled = error.message),
        );
    }, amount);
}

function pendingWrite(page: Page): Promise<string | null> {
    return page.evaluate(() => (window as any).__pendingWrite?.settled ?? null);
}

test.describe('the save the browser closed under the tab', () => {
    test.afterEach(async ({ game }) => {
        await setHidden(game.page, false).catch(() => undefined);
    });

    test('is opened again when the tab comes back, and what was written meanwhile is kept', async ({ game }) => {
        await game.skipWithoutAssets();
        const page = game.page;
        const logged = consoleArgs(page);
        await page.evaluate(() => (window as any).__pmdTestApi.earnMoney(100));
        const kept = await money(page);
        const scene = await page.evaluate(() => (window as any).__pmdTestApi.currentScene() as string);

        await setHidden(page, true);
        const closed = await page.evaluate(() => (window as any).__pmdTestApi.closeSaveLikeTheBrowser() as number);
        // Every collection's database and RxDB's own: some twenty connections.
        expect(closed).toBeGreaterThan(10);
        expect(await page.evaluate(() => (window as any).__pmdTestApi.saveConnectionState())).toBe('reopening');

        // A write while it is away waits instead of failing; nothing reaches the database yet.
        await startWrite(page, 5);
        await page.waitForFunction(() => (window as any).__pmdTestApi.saveConnectionState() === 'reopening');
        expect(await pendingWrite(page)).toBeNull();
        expect(await storedProfile(page)).toMatchObject({ money: kept });
        await expect(closedPrompt(page)).toHaveCount(0);

        // Back in view: the save reopens and the held write lands. Waited
        // for as the reopen ENDING, then asserted open: a reopen that gave
        // up ('closed') never turns 'open', and waiting for that ran out the
        // test's 90s, whose teardown then reported the wait as "Target page,
        // context or browser has been closed" (nightly 47478114769).
        await setHidden(page, false);
        await page.waitForFunction(() => (window as any).__pmdTestApi.saveConnectionState() !== 'reopening');
        expect(await page.evaluate(() => (window as any).__pmdTestApi.saveConnectionState())).toBe('open');
        await page.waitForFunction(() => (window as any).__pendingWrite?.settled !== null);
        expect(await pendingWrite(page)).toBe('written');
        await expect.poll(() => storedProfile(page)).toMatchObject({ money: kept + 5 });

        // The game carries on: the same scene, its loop running, no prompt,
        // and a write made now goes straight to the database.
        await page.evaluate(() => (window as any).__pmdTestApi.earnMoney(7));
        expect(await storedProfile(page)).toMatchObject({ money: kept + 12 });
        expect(await money(page)).toBe(kept + 12);
        expect(await page.evaluate(() => (window as any).__pmdTestApi.currentScene())).toBe(scene);
        const frame = (await page.evaluate(() => (window as any).__pmdTestApi.phaserLoop()))?.frame as number;
        await page.waitForFunction(seen => (window as any).__pmdTestApi.phaserLoop()?.frame > seen, frame);
        await expect(closedPrompt(page)).toHaveCount(0);

        // Reported as information, with how the reopen went.
        await expect
            .poll(() => logged.find(args => args.includes('Save database reopened after the browser closed it'))?.at(-1) ?? null)
            .toMatchObject({ via: 'close', reopen: 'ok', where: 'save/reopened', visibility: 'visible' });
        expect(logged.some(args => args.includes('Save database closed under the tab'))).toBe(false);
    });

    test('a save that changed while it was closed is not written into: the Reload prompt, as before', async ({ game }) => {
        await game.skipWithoutAssets();
        const page = game.page;
        const logged = consoleArgs(page);
        await page.evaluate(() => (window as any).__pmdTestApi.earnMoney(100));
        const kept = await money(page);

        await setHidden(page, true);
        expect(await page.evaluate(() => (window as any).__pmdTestApi.closeSaveLikeTheBrowser() as number)).toBeGreaterThan(10);
        await startWrite(page, 5);

        // The profile at a revision the tab never wrote: what another
        // writer, or storage that is not what the tab left, looks like.
        const changed = await page.evaluate(async () => {
            const profile = (await indexedDB.databases()).find(db => db.name?.endsWith('--pmdProfile'));
            if (!profile?.name) return 'no profile database';
            const name = profile.name;
            return new Promise<string>(resolve => {
                const request = indexedDB.open(name);
                request.onerror = () => resolve(`error: ${request.error?.message}`);
                request.onsuccess = () => {
                    const idb = request.result;
                    const tx = idb.transaction('docs', 'readwrite');
                    const store = tx.objectStore('docs');
                    const read = store.get('main');
                    read.onsuccess = () => store.put({ ...read.result, _rev: '999-changedunderthetab' });
                    tx.oncomplete = () => {
                        idb.close();
                        resolve('changed');
                    };
                    tx.onerror = () => resolve(`error: ${tx.error?.message}`);
                };
            });
        });
        expect(changed).toBe('changed');

        await setHidden(page, false);
        await expect(closedPrompt(page)).toBeVisible();
        expect(await page.evaluate(() => (window as any).__pmdTestApi.saveConnectionState())).toBe('closed');
        // The write held while it was away was refused, and never reached the database.
        await page.waitForFunction(() => (window as any).__pendingWrite?.settled !== null);
        expect(await pendingWrite(page)).toContain('this write was not attempted');
        expect(await storedProfile(page)).toMatchObject({ money: kept, _rev: '999-changedunderthetab' });
        await expect
            .poll(() => logged.find(args => args.includes('Save database closed under the tab'))?.at(-1) ?? null)
            .toMatchObject({ via: 'close', reopen: 'changed:pmdProfile', where: 'save/closed' });

        // Reload reopens the save as it is on disk.
        const reload = closedPrompt(page).getByRole('button', { name: 'Reload' });
        await Promise.all([page.waitForEvent('load'), reload.click()]);
        await page.waitForFunction(() => !!(window as any).__pmdTestApi, undefined, { timeout: 60_000 });
        expect(await money(page)).toBe(kept);
        await expect(closedPrompt(page)).toHaveCount(0);
    });
});
