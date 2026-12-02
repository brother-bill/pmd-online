import type { ConsoleMessage, Locator, Page } from '@playwright/test';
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
 * the browser's own "clear site data" does). Every connection the tab holds
 * is then force closed and the transactions in flight abort.
 *
 * Where the clear lands against the REST of the open is the browser's
 * timing, not the test's: the open does not always wait on the transaction
 * the hook holds (on 2026-12-02 the failure named quizAnswers in some runs
 * and pmdProgress in others). So the product has two outcomes, and both are
 * a working way on:
 *
 * - `deleted-while-opening`: the force close is heard while the open is
 *   still running. The open fails (or, had Dexie reopened fresh databases,
 *   is refused), the save-failed-to-open dialog says the browser deleted
 *   the site's data, and ONE degradation is sent: `Save database deleted
 *   while opening`, `cause: storage-deleted`.
 * - `closed-after-open`: the open has finished before the close is heard.
 *   That is the save closed under the tab (#3123): the Reload prompt, ONE
 *   degradation, `Save database closed under the tab`, `via: close`, and a
 *   write after it refused before it reaches the storage.
 *
 * Either way no raw IndexedDB error is sent (-14 was the raw one sent
 * beside -15), and Reload opens a fresh save that the game starts on. The
 * outcome is recorded as an annotation, so a run says which branch it
 * proved. Measured before the fix: three raw Dexie `AbortError`s sent as
 * `unhandled`, and the failed open sent as an exception.
 *
 * The second test makes the second outcome certain rather than a matter of
 * timing: the same clear, under a save that is already open.
 *
 * `{ game }`, not a cold context: a reload is not a cold boot (CLAUDE.md).
 * The load goes to the suite's own URL (`?title=0`, as `openApp`), so the
 * Reload lands on the main menu, from where the fixture's next reset walks
 * home. A bare `/` stopped on the title screen, and the NEXT test's reset
 * ran out its 90s there (2026-12-02).
 */

const ARM_KEY = 'pmd-e2e:delete-save-mid-open';
const BINDING = '__pmdE2eClearSiteData';
/** `openApp`'s URL: the suite skips the title screen. */
const APP_URL = '/?title=0';

/** Pages whose binding and init script are installed: both outlive a test on the shared page. */
const armed = new WeakSet<Page>();
/** Each armed page's clear, for a test that runs it itself. */
const clears = new WeakMap<Page, () => Promise<void>>();

/**
 * Install the clear (a binding that runs CDP's site-data clear for this
 * origin) and the init script that calls it mid-open, once per page. The
 * script does nothing on a load that was not armed.
 */
async function installMidOpenDelete(page: Page): Promise<void> {
    if (armed.has(page)) return;
    armed.add(page);
    const origin = new URL(page.url()).origin;
    const cdp = await page.context().newCDPSession(page);
    const clear = async () => {
        await cdp.send('Storage.clearDataForOrigin', { origin, storageTypes: 'indexeddb' });
    };
    clears.set(page, clear);
    await page.exposeBinding(BINDING, clear);
    await page.addInitScript(
        ({ armKey, binding }) => {
            {
                const openIdb = IDBFactory.prototype.open;
                const t0 = performance.now();
                IDBFactory.prototype.open = function (this: IDBFactory, ...a: unknown[]) {
                    const r = (openIdb as (...x: unknown[]) => IDBOpenDBRequest).apply(this, a);
                    const n = String(a[0]).split('--').pop();
                    r.addEventListener('blocked', () => console.info(`[idb-diag] ${Math.round(performance.now() - t0)}ms BLOCKED ${n}`));
                    r.addEventListener('error', () => console.info(`[idb-diag] ${Math.round(performance.now() - t0)}ms ERROR ${n} ${r.error?.name}`));
                    r.addEventListener('success', () => console.info(`[idb-diag] ${Math.round(performance.now() - t0)}ms ok ${n}`));
                    return r;
                };
                const lr = navigator.locks?.request?.bind(navigator.locks);
                if (lr) (navigator.locks as any).request = (name: string, ...rest: any[]) => { console.info(`[idb-diag] ${Math.round(performance.now() - t0)}ms lock ${name}`); return (lr as any)(name, ...rest); };
            }
            if (sessionStorage.getItem(armKey) !== '1') return;
            sessionStorage.removeItem(armKey);
            const w = window as unknown as Record<string, () => Promise<void>>;
            const note = (what: string) => console.info(`[e2e-delete] ${Math.round(performance.now())}ms ${what}`);
            const original = IDBDatabase.prototype.transaction;
            let fired = false;
            IDBDatabase.prototype.transaction = function (this: IDBDatabase, ...args: unknown[]) {
                const tx = (original as (...a: unknown[]) => IDBTransaction).apply(this, args);
                if (!fired && this.name.endsWith('--quizAnswers')) {
                    fired = true;
                    note(`holding the open's first transaction on ${this.name}`);
                    // Keep it in flight until the clear has landed, so the
                    // clear aborts it rather than finding it done.
                    const store = tx.objectStore(tx.objectStoreNames[0]);
                    let done = false;
                    const spin = () => {
                        if (done) return;
                        const request = store.count();
                        request.onsuccess = spin;
                        request.onerror = () => undefined;
                    };
                    spin();
                    void w[binding]().then(() => {
                        done = true;
                        note('site data cleared');
                    });
                }
                return tx;
            };
        },
        { armKey: ARM_KEY, binding: BINDING },
    );
}

/**
 * The crash reporter's console lines. `[crash-report] (…)` is a note about
 * something NOT sent; every other `[crash-report]` line is a report.
 */
function reportLog(page: Page) {
    const lines: string[] = [];
    const timeline: string[] = [];
    const listener = (message: ConsoleMessage) => {
        const text = message.text();
        if (text.startsWith('[crash-report]')) lines.push(text);
        if (/^\[(e2e-delete|crash-report|idb-diag)\]|initDatabase|Database initialized/.test(text)) {
            timeline.push(`${message.type()} ${text.split('\n')[0].slice(0, 240)}`);
        }
    };
    page.on('console', listener);
    return {
        sent: () => lines.filter(line => !line.startsWith('[crash-report] (')),
        timeline,
        stop: () => page.off('console', listener),
    };
}

const FAILED_TO_OPEN = "Your save couldn't be opened";
const SAVE_CLOSED = 'Your save was closed';

/** The save-closed branch: one degradation, `via: close`, and the write guard holding. */
async function expectClosedSave(page: Page, sent: () => string[]): Promise<void> {
    await expect.poll(sent).toEqual([expect.stringContaining('Save database closed under the tab')]);
    expect(sent()[0]).toContain('via: close');
    // The guard holds: a write after the close never reaches the storage.
    const write = await page.evaluate(() =>
        (window as any).__pmdTestApi.earnMoney(1).then(
            () => 'written',
            (error: Error) => error.message,
        ),
    );
    expect(write).toContain('this write was not attempted');
}

/** Reload from `dialog`: a fresh save opens and the game starts on it, with nothing more reported. */
async function expectReloadToFreshSave(page: Page, dialog: Locator, sent: () => string[]): Promise<void> {
    const started = Date.now();
    const diag: string[] = [];
    const onDiag = (m: ConsoleMessage) => { if (/idb-diag|initDatabase|Database initialized|RxDB Open/.test(m.text())) diag.push(`${Date.now() - started}ms ${m.text().slice(0, 120)}`); };
    page.on('console', onDiag);
    const dump = setTimeout(() => console.log(`[DIAG reload slow]\n  ${diag.join('\n  ')}`), 40_000);
    await Promise.all([page.waitForEvent('load'), dialog.getByRole('button', { name: 'Reload' }).click()]);
    await page.waitForFunction(() => !!(window as any).__pmdTestApi, undefined, { timeout: 60_000 });
    const fresh = await page.evaluate(async () => {
        const api = (window as any).__pmdTestApi;
        return { quizCompleted: await api.isQuizCompleted(), roster: (await api.getRoster()).length };
    });
    expect(fresh).toEqual({ quizCompleted: false, roster: 0 });
    await page.waitForFunction(() => (window as any).__pmdTestApi.currentScene() === 'MainMenuScene', undefined, {
        timeout: 60_000,
    });
    clearTimeout(dump);
    page.off('console', onDiag);
    // A diagnostic, never asserted: what the second boot cost here.
    console.log(`[save-deleted-mid-open] Reload to the main menu on a fresh save: ${Date.now() - started}ms`);
    await expect(page.getByRole('alertdialog')).toHaveCount(0);
    // Still exactly the one report: nothing raw arrived late.
    expect(sent()).toHaveLength(1);
}

test.describe.configure({ mode: 'serial' });

for (let round = 1; round <= Number(process.env['ROUNDS'] ?? 1); round++) test(`the save deleted mid-open, round ${round}`, async ({ game }, testInfo) => {
    // Two page boots in one test, the armed load and the Reload, after the
    // warm reset: at PMD_E2E_CPU_THROTTLE=4 they came to about 90s on their
    // own (2026-12-02: the reset 17s, the armed boot 15s to the open, and
    // the Reload's boot ran out the rest).
    test.slow();
    await game.skipWithoutAssets();
    const page = game.page;
    await installMidOpenDelete(page);
    const reports = reportLog(page);
    try {
        await page.evaluate(key => sessionStorage.setItem(key, '1'), ARM_KEY);
        await page.goto(APP_URL, { waitUntil: 'load' });

        // Whichever of the two the timing gave: neither can be dismissed,
        // so the first one up is the outcome.
        const failed = page.getByRole('alertdialog', { name: FAILED_TO_OPEN });
        const closed = page.getByRole('alertdialog', { name: SAVE_CLOSED });
        await expect(failed.or(closed)).toBeVisible({ timeout: 60_000 });
        const outcome = (await failed.isVisible()) ? 'deleted-while-opening' : 'closed-after-open';
        testInfo.annotations.push({ type: 'outcome', description: outcome });
        console.log(`[save-deleted-mid-open] outcome: ${outcome}\n  ${reports.timeline.join('\n  ')}`);

        if (outcome === 'deleted-while-opening') {
            await expect(failed).toContainText("Your browser deleted this site's data while the game was opening your save.");
            await expect.poll(reports.sent).toEqual([expect.stringContaining('Save database deleted while opening')]);
            expect(reports.sent()[0]).toContain('cause: storage-deleted');
            await expectReloadToFreshSave(page, failed, reports.sent);
        } else {
            await expectClosedSave(page, reports.sent);
            await expectReloadToFreshSave(page, closed, reports.sent);
        }
    } finally {
        reports.stop();
    }
});

test('the save deleted under an open save: the Reload prompt, one degradation, nothing raw sent, then a fresh save', async ({ game }) => {
    await game.skipWithoutAssets();
    const page = game.page;
    await installMidOpenDelete(page);
    // The save is open: the profile reads through it.
    await page.evaluate(() => (window as any).__pmdTestApi.getProfile());
    const reports = reportLog(page);
    try {
        await clears.get(page)!();
        const closed = page.getByRole('alertdialog', { name: SAVE_CLOSED });
        await expect(closed).toBeVisible();
        await expectClosedSave(page, reports.sent);
        await expectReloadToFreshSave(page, closed, reports.sent);
    } finally {
        reports.stop();
    }
});
