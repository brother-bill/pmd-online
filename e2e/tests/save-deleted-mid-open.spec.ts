import type { ConsoleMessage, Locator, Page } from '@playwright/test';
import { test, expect } from '../helpers/fixtures';
import { answerSaveQuestion } from '../helpers/save-question';

/**
 * The browser deletes the save while the game is opening it (PMD-ONLINE-14
 * and -15, launch night 2026-12-02: "UnknownError: Database deleted by
 * request of the user", the player's own site-data clear, a privacy setting
 * or a cleaner, landing during the open).
 *
 * How it is reproduced: an init script, armed for ONE load through
 * sessionStorage, asks the test to clear the origin's IndexedDB over CDP
 * (`Storage.clearDataForOrigin`, what the browser's own "clear site data"
 * does). Every connection the tab holds is then force closed and the
 * transactions in flight abort. Where the clear lands decides what the
 * player gets, so each test pins it, on the open's own events rather than
 * a clock:
 *
 * - `during`: at the open's first transaction on the local-only rows'
 *   database (`pmdLocal`, which holds the quiz answers since doc 74),
 *   which the script keeps in flight so the clear aborts it (the raw
 *   `AbortError`s of -14). The open's Web Lock (`openLockName`) hands its
 *   result back only once the clear has landed IN THE PAGE: CDP has answered
 *   and every connection open when it was asked for has had its forced
 *   `close` (or been closed by the page), so the open cannot finish first.
 *   The save-failed-to-open dialog says the browser deleted the
 *   site's data, and ONE degradation is sent, `Save database deleted while
 *   opening` with `cause: storage-deleted`.
 * - `after`: the moment the open's lock is let go, while the game is still
 *   booting on the save it just opened. That is the save closed under the
 *   tab (#3123): the Reload prompt, ONE degradation, `Save database closed
 *   under the tab` with `via: close`, and a write after it refused before
 *   it reaches the storage.
 *
 * Why they are pinned (PR 2117, 2026-12-02): the first version cleared at
 * the quiz answers transaction and expected the failed-open dialog. That
 * transaction is a READ, and Dexie hands a read's result back as soon as
 * the request succeeds, so holding the transaction open did not hold the
 * open. Whether the rest of the open beat the clear's round trip through
 * Playwright was the box's timing: on the operator's run at two workers the
 * open won in round 2, the game put up the Reload prompt instead (the
 * `after` outcome, which is right), and the test waited 60s for the other
 * dialog.
 *
 * Why the lock waits for the `close` events (nightly 47502985958,
 * 2026-12-05): it used to wait for CDP's answer alone, and Chromium sends
 * that answer and the forced `close` events to the page separately, in
 * either order. When the answer came first and the open had just finished,
 * the open handed back a save with no deletion heard, the game took it,
 * and the closes then arrived on an open save: the Reload prompt again,
 * which is right for a deletion the page hears after the open, and 60s of
 * waiting for the other dialog. Reproduced by delaying the clear 250ms
 * after the quiz answers transaction (the open settled 5ms after the clear
 * was asked for, and its closes reached the game only after it had taken
 * the save); not a regression from #2339, whose reopen only runs on a save
 * that is already open.
 *
 * The third test is the same clear under a save that is open and playing.
 *
 * Either way no raw IndexedDB error is sent (-14 was the raw one sent
 * beside -15), and Reload opens a fresh save that the game starts on.
 * Measured before the fix: three raw Dexie `AbortError`s sent as
 * `unhandled`, and the failed open sent as an exception.
 *
 * `{ game }`, not a cold context: a reload is not a cold boot (CLAUDE.md).
 * The load goes to the suite's own URL (`?title=0`, as `openApp`), so the
 * Reload lands on the main menu, from where the fixture's next reset walks
 * home. A bare `/` stopped on the title screen, and the NEXT test's reset
 * ran out its 90s there (2026-12-02).
 */

const ARM_KEY = 'pmd-e2e:delete-save-mid-open';
const BINDING = '__pmdE2eClearSiteData';
/** On an `after` load: the IndexedDB write transactions asked for since the clear landed. */
const WRITES = '__pmdE2eWritesAfterClear';
/** On an armed load: true once the clear has landed. */
const CLEARED = '__pmdE2eSiteDataCleared';
/** `openApp`'s URL: the suite skips the title screen. */
const APP_URL = '/?title=0';

type ClearAt = 'during' | 'after';

/** Each prepared page's clear, for a test that runs it itself. Both it and the init script outlive a test on the shared page. */
const clears = new WeakMap<Page, () => Promise<void>>();

/**
 * Install the clear (a binding that runs CDP's site-data clear for this
 * origin) and the init script that calls it during or after the open, once
 * per page. The script does nothing on a load that was not armed.
 */
async function prepareClear(page: Page): Promise<() => Promise<void>> {
    const installed = clears.get(page);
    if (installed) return installed;
    const origin = new URL(page.url()).origin;
    const cdp = await page.context().newCDPSession(page);
    const clear = async () => {
        await cdp.send('Storage.clearDataForOrigin', { origin, storageTypes: 'indexeddb' });
    };
    clears.set(page, clear);
    await page.exposeBinding(BINDING, clear);
    await page.addInitScript(
        ({ armKey, binding, writesKey, clearedKey }) => {
            const at = sessionStorage.getItem(armKey);
            if (at !== 'during' && at !== 'after') return;
            sessionStorage.removeItem(armKey);
            const note = (what: string) => console.info(`[e2e-delete] ${what}`);
            const callClear = (window as unknown as Record<string, () => Promise<void>>)[binding];
            let cleared: Promise<void> | null = null;
            const clearOnce = (why: string) => {
                if (!cleared) {
                    note(`clearing the site's data: ${why}`);
                    cleared = callClear().then(() => {
                        note('site data cleared');
                        (window as unknown as Record<string, boolean>)[clearedKey] = true;
                    });
                }
                return cleared;
            };
            let landed!: () => void;
            const clearLanded = new Promise<void>(resolve => (landed = resolve));

            // The open runs inside one Web Lock, `<database>:open`.
            const locks = navigator.locks;
            const request = locks.request.bind(locks) as (name: string, ...rest: unknown[]) => Promise<unknown>;
            let seen = false;
            (locks as unknown as { request: typeof request }).request = (name: string, ...rest: unknown[]) => {
                if (seen || !name.startsWith('pmd_online_db') || !name.endsWith(':open')) return request(name, ...rest);
                seen = true;
                const work = rest.pop() as (lock: unknown) => Promise<unknown>;
                if (at === 'after') {
                    const held = request(name, ...rest, work);
                    // Settled: the game has the open save, and nothing but
                    // microtasks stands between this and its first use.
                    void held.then(() =>
                        clearOnce('the open has finished').then(() => {
                            // From here every write is counted as it asks
                            // IndexedDB for a transaction, refused or not.
                            const transaction = IDBDatabase.prototype.transaction;
                            const counter = window as unknown as Record<string, number>;
                            counter[writesKey] = 0;
                            IDBDatabase.prototype.transaction = function (this: IDBDatabase, ...args: unknown[]) {
                                if (args[1] === 'readwrite') counter[writesKey]++;
                                return (transaction as (...a: unknown[]) => IDBTransaction).apply(this, args);
                            };
                        }),
                    );
                    return held;
                }
                // `during`: whatever the open does, its answer waits for the clear.
                return request(name, ...rest, async (lock: unknown) => {
                    const outcome = await work(lock).then(
                        value => ({ value }),
                        (error: unknown) => ({ error }),
                    );
                    await clearLanded;
                    if ('error' in outcome) throw outcome.error;
                    return outcome.value;
                });
            };

            if (at !== 'during') return;
            // Every connection the page holds, so the clear counts as landed
            // only once the PAGE has heard it: CDP answers before the forced
            // `close` events are dispatched as often as after (see the header).
            const live = new Set<IDBDatabase>();
            let waitingFor: Set<IDBDatabase> | null = null;
            let heard!: () => void;
            const allHeard = new Promise<void>(resolve => (heard = resolve));
            const settle = (db: IDBDatabase) => {
                live.delete(db);
                if (!waitingFor?.delete(db) || waitingFor.size > 0) return;
                // A macrotask on: Dexie's own `close` handler runs in the same
                // dispatch as this one, maybe after it, and tells the game.
                setTimeout(heard, 0);
            };
            const open = IDBFactory.prototype.open;
            IDBFactory.prototype.open = function (this: IDBFactory, ...args: unknown[]) {
                const request = (open as (...a: unknown[]) => IDBOpenDBRequest).apply(this, args);
                request.addEventListener('success', () => {
                    const db = request.result;
                    live.add(db);
                    db.addEventListener('close', () => settle(db));
                });
                return request;
            };
            const closeDb = IDBDatabase.prototype.close;
            IDBDatabase.prototype.close = function (this: IDBDatabase) {
                // The page's own close: the browser will not force it.
                settle(this);
                return closeDb.call(this);
            };
            const transaction = IDBDatabase.prototype.transaction;
            let fired = false;
            IDBDatabase.prototype.transaction = function (this: IDBDatabase, ...args: unknown[]) {
                const tx = (transaction as (...a: unknown[]) => IDBTransaction).apply(this, args);
                if (!fired && this.name.endsWith('--pmdLocal')) {
                    fired = true;
                    // Keep it in flight until the clear has landed, so the
                    // clear aborts it rather than finding it done.
                    const store = tx.objectStore(tx.objectStoreNames[0]);
                    let done = false;
                    const spin = () => {
                        if (done) return;
                        const pending = store.count();
                        pending.onsuccess = spin;
                        pending.onerror = () => undefined;
                    };
                    spin();
                    // The connections the clear will force closed: those open as it is asked for.
                    waitingFor = new Set(live);
                    if (waitingFor.size === 0) setTimeout(heard, 0);
                    void clearOnce(`the open's first transaction on ${this.name}`)
                        .then(() => allHeard)
                        .then(() => {
                            note('every connection the clear closed has told the page');
                            done = true;
                            landed();
                        });
                }
                return tx;
            };
        },
        { armKey: ARM_KEY, binding: BINDING, writesKey: WRITES, clearedKey: CLEARED },
    );
    return clear;
}

/**
 * Load the game with the clear armed to land `at` that point of the open,
 * and wait for it to have landed. That wait is the boot up to the open, so
 * the slow test's own timeout bounds it, and the dialog's 60s start from the
 * clear rather than from the page's load event (under PMD_E2E_CPU_THROTTLE=4
 * with a second process on the same two CPUs, the boot to the open alone
 * came close to that). A failure says which of the two did not come.
 */
async function loadWithClear(page: Page, at: ClearAt): Promise<void> {
    await prepareClear(page);
    await page.evaluate(([key, value]) => sessionStorage.setItem(key, value), [ARM_KEY, at] as const);
    await page.goto(APP_URL, { waitUntil: 'load' });
    await page.waitForFunction(key => (window as unknown as Record<string, boolean>)[key] === true, CLEARED, { timeout: 0 });
}

/** The running test's console capture (`reportLog`); `afterEach` ends it. */
let capture: { stop: () => void; timeline: string[] } | null = null;

/**
 * The crash reporter's console lines. `[crash-report] (…)` is a note about
 * something NOT sent; every other `[crash-report]` line is a report. A test
 * that fails gets the save's console timeline attached.
 */
function reportLog(page: Page) {
    const lines: string[] = [];
    const timeline: string[] = [];
    const started = Date.now();
    const listener = (message: ConsoleMessage) => {
        const text = message.text();
        if (text.startsWith('[crash-report]')) lines.push(text);
        if (message.type() === 'error' || /^\[(e2e-delete|crash-report)\]|[Dd]atabase/.test(text)) {
            timeline.push(`${Date.now() - started}ms ${message.type()} ${text.split('\n')[0].slice(0, 300)}`);
        }
    };
    page.on('console', listener);
    capture = { stop: () => page.off('console', listener), timeline };
    return { sent: () => lines.filter(line => !line.startsWith('[crash-report] (')) };
}

const FAILED_TO_OPEN = "Your save couldn't be opened";
const SAVE_CLOSED = 'Your save was closed';

/**
 * The save-closed outcome: one degradation, `via: close`, and a write after
 * it failing. Resolves with the write's error message, for the caller to say
 * why it failed.
 */
async function expectClosedSave(page: Page, sent: () => string[]): Promise<string> {
    await expect.poll(sent).toEqual([expect.stringContaining('Save database closed under the tab')]);
    expect(sent()[0]).toContain('via: close');
    // The prompt can be up before the test API is: the API is a lazy chunk
    // `AppComponent` asks for at boot, nothing in the open or the prompt waits
    // for it, and on a loaded runner it landed after both (nightly
    // 51760903345, 2026-12-25). The slow test's timeout bounds the wait.
    await page.waitForFunction(() => !!(window as any).__pmdTestApi, undefined, { timeout: 0 });
    const write = await page.evaluate(() =>
        (window as any).__pmdTestApi.earnMoney(1).then(
            () => 'written',
            (error: Error) => error.message,
        ),
    );
    expect(write).not.toBe('written');
    return write;
}

/**
 * Reload from `dialog`: a fresh save opens and the game starts on it, with
 * nothing more reported. The boot is a whole page boot, so like
 * `loadWithClear`'s its waits are bounded by the slow test's timeout, not
 * 60s each: under PMD_E2E_CPU_THROTTLE=6 the armed boot to the open alone
 * took 55s on the fleet box (2026-12-08), and the Reload's boot then ran
 * out a 60s wait with the dialog and the report already right.
 */
async function expectReloadToFreshSave(page: Page, dialog: Locator, sent: () => string[]): Promise<void> {
    await Promise.all([page.waitForEvent('load'), answerSaveQuestion(dialog.getByRole('button', { name: 'Reload' }))]);
    await page.waitForFunction(() => !!(window as any).__pmdTestApi, undefined, { timeout: 0 });
    const fresh = await page.evaluate(async () => {
        const api = (window as any).__pmdTestApi;
        return { quizCompleted: await api.isQuizCompleted(), roster: (await api.getRoster()).length };
    });
    expect(fresh).toEqual({ quizCompleted: false, roster: 0 });
    await page.waitForFunction(() => (window as any).__pmdTestApi.currentScene() === 'MainMenuScene', undefined, {
        timeout: 0,
    });
    await expect(page.getByRole('alertdialog')).toHaveCount(0);
    // Still exactly the one report: nothing raw arrived late.
    expect(sent()).toHaveLength(1);
}

test.describe.configure({ mode: 'serial' });

test.afterEach(async ({ game: _game }, testInfo) => {
    if (!capture) return;
    capture.stop();
    if (testInfo.status !== testInfo.expectedStatus) {
        await testInfo.attach('save console timeline', { body: capture.timeline.join('\n'), contentType: 'text/plain' });
    }
    capture = null;
});

test.describe('the save deleted', () => {
    // `test.slow()` on each: every test is the warm reset plus one or two
    // whole page boots (the armed load, the Reload). At
    // PMD_E2E_CPU_THROTTLE=4 those came to about 90s on their own
    // (2026-12-02: the reset 17s, the armed boot 15s to the open, and the
    // Reload's boot ran out the rest), and the third test, with only the
    // Reload's boot, ran out its 90s there too.

    test('while the open runs: the failed-open dialog says so, one degradation, Reload starts a fresh save', async ({ game }) => {
        test.slow();
        await game.skipWithoutAssets();
        const page = game.page;
        const reports = reportLog(page);
        await loadWithClear(page, 'during');
        const failed = page.getByRole('alertdialog', { name: FAILED_TO_OPEN });
        await expect(failed).toBeVisible({ timeout: 60_000 });
        await expect(failed).toContainText("Your browser deleted this site's data while the game was opening your save.");
        await expect.poll(reports.sent).toEqual([expect.stringContaining('Save database deleted while opening')]);
        expect(reports.sent()[0]).toContain('cause: storage-deleted');
        await expectReloadToFreshSave(page, failed, reports.sent);
    });

    test('just after the open, while the game boots: the Reload prompt, one degradation, Reload starts a fresh save', async ({ game }) => {
        test.slow();
        await game.skipWithoutAssets();
        const page = game.page;
        const reports = reportLog(page);
        await loadWithClear(page, 'after');
        const closed = page.getByRole('alertdialog', { name: SAVE_CLOSED });
        await expect(closed).toBeVisible({ timeout: 60_000 });
        // Mid-boot nothing has read the profile yet, so the write's own
        // read meets the deleted storage first. What matters is that no
        // write reached IndexedDB after the clear, the boot's included.
        await expectClosedSave(page, reports.sent);
        expect(await page.evaluate(key => (window as unknown as Record<string, number>)[key], WRITES)).toBe(0);
        await expectReloadToFreshSave(page, closed, reports.sent);
    });

    test('under a save that is open: the Reload prompt, one degradation, nothing raw sent, then a fresh save', async ({ game }) => {
        test.slow();
        await game.skipWithoutAssets();
        const page = game.page;
        const clear = await prepareClear(page);
        // The save is open: the profile reads through it.
        await page.evaluate(() => (window as any).__pmdTestApi.getProfile());
        const reports = reportLog(page);
        await clear();
        // The clear is a browser `close` on an open save, so the tab first
        // tries to reopen it (`DatabaseService.reopenWhenVisible`: a settle,
        // then a reopen bounded by BALANCE.saveReopen.timeoutMs, 15s), and
        // the prompt goes up only once that gives up and the save is closed
        // for good. Wait for that state, not a clock: on a loaded runner the
        // reopen of the cleared save outlasted the dialog's 10s (nightly
        // 47172300321), though it always ends at its own bound. The slow
        // test's timeout bounds the wait.
        await page.waitForFunction(() => (window as any).__pmdTestApi.saveConnectionState() === 'closed', undefined, {
            timeout: 0,
        });
        const closed = page.getByRole('alertdialog', { name: SAVE_CLOSED });
        await expect(closed).toBeVisible();
        // The profile is cached, so the write goes straight to the
        // guard, which refuses it before it reaches the storage.
        expect(await expectClosedSave(page, reports.sent)).toContain('this write was not attempted');
        await expectReloadToFreshSave(page, closed, reports.sent);
    });
});
