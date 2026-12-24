import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { Page } from '@playwright/test';
import { test, expect } from '../helpers/fixtures';
import { openApp } from '../helpers/boot';

/**
 * A save written by a released version opens on the first load of this build,
 * with every row it held.
 *
 * The unit specs migrate saves without the game's own storage guards or a
 * real IndexedDB, and the other browser specs write their save with the build
 * under test, so neither has an old version to leave. rxdb 17 closes a
 * database it removes, the guards took that for the browser deleting the
 * save, and every released save failed its first open with the save-failed
 * dialog while both suites were green.
 *
 * COLD BOOT: the save has to be there before the game first opens it.
 */

type Row = Record<string, unknown>;
interface StoredDatabase {
    name: string;
    version: number;
    stores: {
        name: string;
        keyPath: string | string[] | null;
        autoIncrement: boolean;
        indexes: { name: string; keyPath: string | string[]; unique: boolean; multiEntry: boolean }[];
        rows: Row[];
    }[];
}

const RELEASES = ['2026.12.19', '2026.12.22'];

/** The collections folded into `pmdLocal`, and the kind their rows have there. */
const FOLDED: Record<string, string> = {
    pmdInstall: 'install',
    pmdUnlockLedger: 'unlock',
    pmdFurnitureTransfers: 'transfer',
    pmdTrades: 'trade',
    pmdPendingGrants: 'grant',
    quizAnswers: 'quiz',
};

/** Settled long ago, so the trade ledger is free to prune it once the save is open. */
const PRUNED = 'trade/CCCCCCCCCCCCCCCCCCCCCC';

const EMPTY_PAGE = '/released-save-seed.html';

/** A page of the game's origin without the game, so nothing else opens the save. */
async function emptyPage(page: Page): Promise<void> {
    await page.route(`**${EMPTY_PAGE}`, route => route.fulfill({ contentType: 'text/html', body: '<!doctype html><title>seed</title>' }));
    await page.goto(EMPTY_PAGE);
}

async function putBack(page: Page, databases: StoredDatabase[]): Promise<void> {
    await emptyPage(page);
    await page.evaluate(async all => {
        for (const { name, version, stores } of all) {
            await new Promise<void>((resolve, reject) => {
                const request = indexedDB.open(name, version);
                request.onerror = () => reject(request.error);
                request.onupgradeneeded = () => {
                    for (const store of stores) {
                        const made = request.result.createObjectStore(store.name, { keyPath: store.keyPath, autoIncrement: store.autoIncrement });
                        for (const index of store.indexes) made.createIndex(index.name, index.keyPath, { unique: index.unique, multiEntry: index.multiEntry });
                        for (const row of store.rows) made.put(row);
                    }
                };
                request.onsuccess = () => {
                    request.result.close();
                    resolve();
                };
            });
        }
    }, databases);
}

/** Every database of the origin with its rows, read without the game. */
async function stored(page: Page): Promise<StoredDatabase[]> {
    await emptyPage(page);
    return page.evaluate(async () => {
        const found: { name: string; version: number; stores: any[] }[] = [];
        for (const { name } of await indexedDB.databases()) {
            const db = await new Promise<IDBDatabase>((resolve, reject) => {
                const request = indexedDB.open(name!);
                request.onsuccess = () => resolve(request.result);
                request.onerror = () => reject(request.error);
            });
            const rows = db.objectStoreNames.contains('docs')
                ? await new Promise<Record<string, unknown>[]>((resolve, reject) => {
                    const request = db.transaction('docs').objectStore('docs').getAll();
                    request.onsuccess = () => resolve(request.result);
                    request.onerror = () => reject(request.error);
                })
                : [];
            db.close();
            found.push({ name: name!, version: 0, stores: [{ name: 'docs', keyPath: null, autoIncrement: false, indexes: [], rows }] });
        }
        return found;
    });
}

/** The live rows by where they belong today, without the storage's own fields and the time of the last write. */
function rowsByKey(databases: StoredDatabase[]): Map<string, Row> {
    const rows = new Map<string, Row>();
    for (const database of databases) {
        const collection = database.name.split('--').at(-1)!;
        if (!database.name.startsWith('rxdb-dexie-') || collection === '_rxdb_internal' || collection.startsWith('rx-')) continue;
        for (const raw of database.stores.find(store => store.name === 'docs')?.rows ?? []) {
            if (raw['_deleted'] === '1' || raw['_deleted'] === true) continue;
            const { updatedAt: _updatedAt, ...rest } = raw;
            const row = Object.fromEntries(Object.entries(rest).filter(([field]) => !field.startsWith('_')));
            if (collection in FOLDED) rows.set(`${FOLDED[collection]}/${row['id']}`, row);
            else if (collection === 'pmdLocal') rows.set(`${row['kind']}/${row['ref']}`, row[row['kind'] as string] as Row);
            else rows.set(`${collection}/${row['id'] ?? row['itemId']}`, row);
        }
    }
    return rows;
}

for (const release of RELEASES) {
    test(`a save written by ${release} opens on the first load and keeps every row`, async ({ page }) => {
        const saved = JSON.parse(readFileSync(join(__dirname, '../fixtures/released-saves', `${release}.json`), 'utf8')) as StoredDatabase[];
        const before = rowsByKey(saved);
        await putBack(page, saved);

        await openApp(page);
        // The open's own outcome: the test API's reads wait for the save, and
        // behind the failed-open dialog they would wait for the test's timeout.
        const opened = await Promise.race([
            page.locator('app-save-database-failure-dialog').waitFor({ timeout: 0 }).then(() => 'the save-failed dialog'),
            page.evaluate(async () => {
                const api = (window as any).__pmdTestApi;
                const { money } = await api.getProfile();
                const runs: { dungeonId: string }[] = await api.listRunStates();
                return { money, runs: runs.map(run => run.dungeonId) };
            }),
        ]);
        expect(opened).toEqual({ money: 4321, runs: ['tiny-woods'] });

        const after = rowsByKey(await stored(page));
        expect(before.size).toBeGreaterThan(15);
        for (const [key, row] of before) {
            if (key === PRUNED && !after.has(key)) continue;
            expect(after.get(key), key).toMatchObject(row);
        }
    });
}
