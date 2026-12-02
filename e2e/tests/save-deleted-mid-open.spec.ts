import { test, expect } from '../helpers/fixtures';

/**
 * The browser deletes the save while the game is opening it (PMD-ONLINE-14
 * and -15, launch night 2026-12-02: "UnknownError: Database deleted by
 * request of the user", the player's own site-data clear, a privacy setting
 * or a cleaner, landing during the open).
 *
 * How it is reproduced: an init script, armed for ONE load through
 * sessionStorage, waits for the first transaction the open makes on the
 * quiz answers database, keeps that transaction alive, and asks the test to
 * clear the origin's IndexedDB over CDP (`Storage.clearDataForOrigin`, what
 * the browser's own "clear site data" does). Every connection is then force
 * closed and the transactions in flight abort, so the open fails. Measured
 * on 2026-12-02 against the build before the fix: three raw Dexie
 * `AbortError`s reached the reporter as `unhandled` (PMD-ONLINE-14's shape)
 * and the open failure was sent as an error (-15's shape).
 *
 * What the player must get: the save-failed-to-open dialog, saying the
 * browser deleted the save, with a working way on: Reload opens a fresh
 * save and the game starts. What the tracker must get: ONE degradation
 * tagged as a deletion, no `unhandled` report and no exception.
 *
 * `{ game }`, not a cold context: a reload is not a cold boot (CLAUDE.md),
 * and the fixture's next reset re-stamps the save this test deleted.
 */

const ARM_KEY = 'pmd-e2e:delete-save-mid-open';
const BINDING = '__pmdE2eClearSiteData';

test('the save deleted mid-open: the dialog says so, one degradation, Reload starts a fresh save', async ({ game }) => {
    await game.skipWithoutAssets();
    const page = game.page;
    const origin = new URL(page.url()).origin;
    const cdp = await page.context().newCDPSession(page);
    try {
        await page.exposeBinding(BINDING, async () => {
            await cdp.send('Storage.clearDataForOrigin', { origin, storageTypes: 'indexeddb' });
        });
    } catch {
        // Already exposed on this shared page by an earlier run of this test.
    }
    await page.addInitScript(
        ({ armKey, binding }) => {
            if (sessionStorage.getItem(armKey) !== '1') return;
            sessionStorage.removeItem(armKey);
            const w = window as unknown as Record<string, () => Promise<void>>;
            const original = IDBDatabase.prototype.transaction;
            let fired = false;
            IDBDatabase.prototype.transaction = function (this: IDBDatabase, ...args: unknown[]) {
                const tx = (original as (...a: unknown[]) => IDBTransaction).apply(this, args);
                if (!fired && this.name.endsWith('--quizAnswers')) {
                    fired = true;
                    // Keep the open's own transaction in flight until the
                    // clear has landed, so the clear aborts it.
                    const store = tx.objectStore(tx.objectStoreNames[0]);
                    let done = false;
                    const spin = () => {
                        if (done) return;
                        const request = store.count();
                        request.onsuccess = spin;
                        request.onerror = () => undefined;
                    };
                    spin();
                    void w[binding]().then(() => (done = true));
                }
                return tx;
            };
        },
        { armKey: ARM_KEY, binding: BINDING },
    );

    const reports: string[] = [];
    page.on('console', message => {
        if (message.text().includes('[crash-report]')) reports.push(`${message.type()} ${message.text()}`);
    });

    await page.evaluate(key => sessionStorage.setItem(key, '1'), ARM_KEY);
    await page.goto('/', { waitUntil: 'load' });

    const dialog = page.getByRole('alertdialog', { name: "Your save couldn't be opened" });
    await expect(dialog).toBeVisible({ timeout: 60_000 });
    await expect(dialog).toContainText('deleted');

    // One report, a degradation tagged as the deletion; nothing unhandled.
    await expect.poll(() => reports.filter(line => line.includes('Save database deleted while opening'))).toHaveLength(1);
    expect(reports.filter(line => line.includes('unhandled') && !line.includes('not reported'))).toEqual([]);
    expect(reports.filter(line => line.includes('SaveDatabaseOpenError'))).toEqual([]);

    // Reload opens a fresh save and the game starts.
    await Promise.all([page.waitForEvent('load'), dialog.getByRole('button', { name: 'Reload' }).click()]);
    await page.waitForFunction(() => !!(window as any).__pmdTestApi, undefined, { timeout: 60_000 });
    const fresh = await page.evaluate(async () => {
        const api = (window as any).__pmdTestApi;
        return { quizCompleted: await api.isQuizCompleted(), roster: (await api.getRoster()).length };
    });
    expect(fresh).toEqual({ quizCompleted: false, roster: 0 });
    await expect(dialog).toHaveCount(0);
});
