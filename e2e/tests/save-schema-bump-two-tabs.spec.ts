import type { Page } from '@playwright/test';
import { consoleArgs, stopConsoleArgs } from '../helpers/console-args';
import { test, expect } from '../helpers/fixtures';
import { HUB_ASSET, assetsReachable, openApp, playFromMenu } from '../helpers/boot';
import { answerSaveQuestion } from '../helpers/save-question';

/**
 * A tab left open on the previous build while a deploy that bumps a schema
 * opens in another (ticket #5276, found by job 7612 beside PMD-ONLINE-G).
 *
 * Every collection is its own IndexedDB database named after its schema
 * version (`rxdb-dexie-<db>--<version>--<collection>`). Page A is the old
 * build, standing in the square. Page B is the new build: the same e2e build
 * booted with `pmdProfile` one version higher (`__pmdTestSchemaBump`, read
 * only under `environment.debugHooks`, `test-schema-bump.ts`), so it
 * migrates A's profile into a new database exactly as that deploy will.
 *
 * Before the fix the migration only cleared the old database's table: A got
 * no `versionchange`, so no prompt and no save-closed report. RxDB in A
 * closed the profile collection when the migration deleted its old
 * collection document, and from then on every profile read and write in A
 * threw a `TypeError` while A played on (measured 2026-12-02 with the delete
 * taken out: no prompt after three seconds, `earnMoney` and `getProfile`
 * both "Cannot read properties of undefined (reading 'findOne')", the old
 * database still listed). Now B deletes the old database in the migration's
 * own `remove()` (`retire-migrated-database.ts`), A's existing
 * `versionchange` handler closes the save, and A gets the Reload prompt,
 * which on the new build brings back everything A wrote before B migrated
 * it.
 *
 * The second test is the same deploy beside a tab whose process is stopped,
 * as iOS stops one in the background (MIGRATION_TIMEOUT, PMD-ONLINE-HF and
 * -J9): it answers no `versionchange`, so rxdb 17's delete of the old
 * database waited for it, and B gave up after 45 seconds on every load.
 *
 * COLD BOOT: these tests leave the save's databases at a schema version no
 * build has, which the shared `{ game }` page's next reset could not undo.
 * The two pages share one context, because a new context is a new
 * IndexedDB.
 */

/** The money a page's profile holds, read through the game (it awaits the save's `ready`). */
function money(page: Page): Promise<number> {
    return page.evaluate(async () => (await (window as any).__pmdTestApi.getProfile()).money as number);
}

/** The save-closed prompt, by its title (`save_closed.title`). */
function closedPrompt(page: Page) {
    return page.getByRole('alertdialog', { name: 'Your save was closed' });
}

/** The profile's IndexedDB databases, by name, as the origin lists them. */
function profileDatabases(page: Page): Promise<string[]> {
    return page.evaluate(async () =>
        (await indexedDB.databases())
            .map(db => db.name ?? '')
            .filter(name => name.endsWith('--pmdProfile'))
            .sort(),
    );
}

/** Boot the next navigation of `page` with `pmdProfile` a version higher: the next deploy's build. */
async function asNewerBuild(page: Page): Promise<void> {
    await page.addInitScript(() => {
        (window as any).__pmdTestSchemaBump = 'pmdProfile';
    });
}

test.afterEach(stopConsoleArgs);

test('a newer build migrating the save tells the old tab at once, and its Reload keeps what was written', async ({ page: a }) => {
    await openApp(a);
    test.skip(!(await assetsReachable(a, [HUB_ASSET])), 'asset CDN unreachable');
    await playFromMenu(a);
    const logged = consoleArgs(a);
    await a.evaluate(() => (window as any).__pmdTestApi.earnMoney(333));
    const kept = await money(a);
    const [old] = await profileDatabases(a);
    expect(old).toMatch(/^rxdb-dexie-pmd_online_db--\d+--pmdProfile$/);
    const oldVersion = Number(old.split('--')[1]);

    const b = await a.context().newPage();
    try {
        await asNewerBuild(b);
        await openApp(b);
        // B migrated A's profile into the next version, and A's money came with it.
        expect(await money(b)).toBe(kept);
        // The old version's database is gone, not just emptied.
        expect(await profileDatabases(b)).toEqual([`rxdb-dexie-pmd_online_db--${oldVersion + 1}--pmdProfile`]);

        // A is told at once, with Reload as the one way out.
        await expect(closedPrompt(a)).toBeVisible();
        const reload = closedPrompt(a).getByRole('button', { name: 'Reload' });
        await expect(reload).toBeVisible();

        // The delete reached A as a versionchange: counted, not sent
        // (2d61b500b). A close by a versionchange is a newer build retiring
        // the database, so its report has its own message
        // (`SAVE_CLOSED_BY_VERSIONCHANGE_REPORT`) at `info`, which the budget
        // keeps as a breadcrumb and a count, and never the plain close's.
        // Its tags (`change: 'delete'`, the collection) ride on the
        // breadcrumb, not the console: `crash-report.service.spec.ts` pins them.
        // Since 2026-12-31 a tab of this build is asked for the save first
        // (`save-handover.ts`) and reports letting go the same way.
        const message = 'Save database closed under the tab by a versionchange';
        await expect
            .poll(() => logged.find(args => args.at(-1) === message)?.[1] ?? null)
            .toMatchObject({ where: 'save/closed' });
        expect(logged.some(args => args.includes('Save database closed under the tab'))).toBe(false);

        // A write after it does not go through (the save's guard refuses it, or
        // RxDB has already closed the collection the migration took over), and
        // B's save is as A left it before the migration.
        const after = await a.evaluate(() =>
            (window as any).__pmdTestApi.earnMoney(1).then(
                () => 'written',
                (error: Error) => error.message,
            ),
        );
        expect(after).not.toBe('written');
        expect(await money(b)).toBe(kept);
        await expect(closedPrompt(b)).toHaveCount(0);

        // A's Reload loads the new build (as the deploy's would) and finds its save.
        await asNewerBuild(a);
        await Promise.all([a.waitForEvent('load'), answerSaveQuestion(reload)]);
        await a.waitForFunction(() => !!(window as any).__pmdTestApi, undefined, { timeout: 60_000 });
        expect(await money(a)).toBe(kept);
        await expect(closedPrompt(a)).toHaveCount(0);
    } finally {
        await b.close();
    }
});

test('a newer build opens the save beside a suspended old tab, which is told when it runs again', async ({ page: a }) => {
    await openApp(a);
    await a.evaluate(() => (window as any).__pmdTestApi.earnMoney(333));
    const kept = await money(a);
    // The debugger's pause stops A's main thread dead: no event, no timer. A
    // page frozen through the lifecycle API still closes its connection.
    const cdp = await a.context().newCDPSession(a);
    await cdp.send('Debugger.enable');
    const paused = new Promise<void>(resolve => cdp.once('Debugger.paused', () => resolve()));
    await cdp.send('Debugger.pause');
    void a.evaluate(() => 0).catch(() => undefined);
    await paused;

    const b = await a.context().newPage();
    try {
        await asNewerBuild(b);
        await openApp(b);
        expect(await money(b)).toBe(kept);
        await expect(b.getByRole('alertdialog')).toHaveCount(0);
        // The old version's database is still held by A, its delete waiting.
        expect(await profileDatabases(b)).toHaveLength(2);
        await b.evaluate(() => (window as any).__pmdTestApi.earnMoney(1000));

        await cdp.send('Debugger.resume');
        await expect(closedPrompt(a)).toBeVisible();
        const after = await a.evaluate(() =>
            (window as any).__pmdTestApi.earnMoney(1).then(
                () => 'written',
                (error: Error) => error.message,
            ),
        );
        expect(after).not.toBe('written');
        expect(await money(b)).toBe(kept + 1000);
        await expect.poll(async () => (await profileDatabases(b)).length).toBe(1);
    } finally {
        await b.close();
    }
});
