import { InjectionToken } from '@angular/core';
import type { CrashReportService } from '../../../core/services/crash-report/crash-report.service';
import { isRecord } from '../../../shared/lib/util/is-record';

/**
 * The device-local database for the player's own stories (doc 90 §8, owner
 * Q5): `pmd-player-stories`, beside the device keys' database and OUTSIDE
 * the save. It is not scoped to a save slot, never in the cloud save or the
 * save file, and never in the replay's park and restore. Export (§7) is its
 * backup.
 *
 * Three stores, all with out-of-line keys and one `bytes` index:
 *
 * - `packs`: a pack's canonical JSON, keyed by the pack's `id`
 *   (`PlayerStoryStore`);
 * - `images`: a picture's re-encoded PNG bytes, keyed by their SHA-256
 *   (`PlayerImageStore`);
 * - `bindings` (version 2, PS-11): which of this device's pictures fills a
 *   slot of a pack somebody else made, keyed by the pack's id and the
 *   slot's (`PlayerImageStore.bind`), so the pack and its hash stay as they
 *   arrived (doc 90 §6).
 *
 * The `bytes` index is what lets a write total a store's size without
 * reading a single pack or picture: a key cursor over it yields each row's
 * size and key, nothing else. A row whose `bytes` is not a number is not in
 * the index, so it is never counted.
 *
 * The format of a pack is the pack's own business (`version` and
 * `migrateScenePack`), so this database's version moves only when a store
 * or an index is added.
 */
export const PLAYER_STORIES_DB_NAME = 'pmd-player-stories';
export const PLAYER_STORIES_DB_VERSION = 2;
export const PLAYER_STORIES_STORES = ['packs', 'images', 'bindings'] as const;
export type PlayerStoriesStoreName = (typeof PLAYER_STORIES_STORES)[number];
const BYTES_INDEX = 'bytes';

/** What every row in either store carries, whatever else it holds. */
export interface PlayerStoriesRow {
    /** Its content's SHA-256, as lowercase hex. */
    readonly hash: string;
    /** What it costs against its store's limit, in bytes. */
    readonly bytes: number;
}

/** A raw row as read back, not yet trusted to be the shape it was written as. */
export interface RawPlayerStoriesRow {
    readonly key: string;
    readonly value: unknown;
}

/**
 * The rule one write is held to, checked inside the same transaction as the
 * write so another tab cannot slip between the check and the write.
 */
export interface RowWriteRule {
    /**
     * The `hash` the caller last read for this key, or null for "there is
     * none yet". A stored row whose hash differs is a conflict and nothing
     * is written. Absent: write whatever is stored.
     */
    readonly expect?: string | null;
    /** A row already at this key is left as it is (content-addressed rows). */
    readonly keepExisting?: boolean;
    /** The store's limit: every other row's `bytes` plus this one's. */
    readonly maxBytes: number;
}

export type RowWriteOutcome =
    | { readonly kind: 'written' }
    | { readonly kind: 'unchanged' }
    | { readonly kind: 'conflict'; readonly storedHash: string | null }
    | { readonly kind: 'quota'; readonly usedBytes: number };

/**
 * One store's rows. The browser's is `IndexedDbRowBackend`; jsdom has no
 * IndexedDB, so specs use `MemoryRowBackend` (or `IndexedDbRowBackend`
 * over fake-indexeddb, for what only a real transaction shows).
 */
export interface PlayerStoriesRowBackend {
    readAll(): Promise<RawPlayerStoriesRow[]>;
    read(key: string): Promise<unknown>;
    write(key: string, row: PlayerStoriesRow, rule: RowWriteRule): Promise<RowWriteOutcome>;
    delete(key: string): Promise<void>;
    /** Every counted row's `bytes`, summed. */
    usedBytes(): Promise<number>;
}

/** The hash a stored row names, or null when there is no row or it names none. */
function storedHashOf(value: unknown): string | null {
    return isRecord(value) && typeof value['hash'] === 'string' ? value['hash'] : null;
}

/** What a row costs, or 0 for one the `bytes` index would leave out. */
function countedBytes(value: unknown): number {
    const bytes = isRecord(value) ? value['bytes'] : undefined;
    return typeof bytes === 'number' && Number.isFinite(bytes) ? bytes : 0;
}

/** The decision a write makes once it knows what is stored and how much the others hold. */
function decide(existing: unknown, others: number, row: PlayerStoriesRow, rule: RowWriteRule): RowWriteOutcome | null {
    if (existing !== undefined && rule.keepExisting) return { kind: 'unchanged' };
    if (rule.expect !== undefined) {
        const storedHash = existing === undefined ? null : storedHashOf(existing);
        if (storedHash !== rule.expect) return { kind: 'conflict', storedHash };
    }
    if (others + row.bytes > rule.maxBytes) return { kind: 'quota', usedBytes: others };
    return null;
}

/**
 * In-memory rows: specs, and nothing else. `rows` is public so a spec can
 * plant a broken one. Every method finishes its work before its first
 * `await`, so two callers on one instance are two tabs on one disk.
 */
export class MemoryRowBackend implements PlayerStoriesRowBackend {
    readonly rows = new Map<string, unknown>();

    async readAll(): Promise<RawPlayerStoriesRow[]> {
        return [...this.rows].map(([key, value]) => ({ key, value: structuredClone(value) }));
    }

    async read(key: string): Promise<unknown> {
        return this.rows.has(key) ? structuredClone(this.rows.get(key)) : undefined;
    }

    async write(key: string, row: PlayerStoriesRow, rule: RowWriteRule): Promise<RowWriteOutcome> {
        let others = 0;
        for (const [other, value] of this.rows) if (other !== key) others += countedBytes(value);
        const refused = decide(this.rows.get(key), others, row, rule);
        if (refused) return refused;
        this.rows.set(key, structuredClone(row));
        return { kind: 'written' };
    }

    async delete(key: string): Promise<void> {
        this.rows.delete(key);
    }

    async usedBytes(): Promise<number> {
        let used = 0;
        for (const value of this.rows.values()) used += countedBytes(value);
        return used;
    }
}

/**
 * The connection to `pmd-player-stories`, opened on first use and shared by
 * both stores' backends. Another tab upgrading the database closes it here,
 * and so does the browser dropping it; the next call opens it again.
 */
export class PlayerStoriesDatabase {
    private db: Promise<IDBDatabase> | null = null;

    constructor(private readonly factory: IDBFactory) {}

    rows(store: PlayerStoriesStoreName): PlayerStoriesRowBackend {
        return new IndexedDbRowBackend(this, store);
    }

    open(): Promise<IDBDatabase> {
        this.db ??= new Promise<IDBDatabase>((resolve, reject) => {
            const request = this.factory.open(PLAYER_STORIES_DB_NAME, PLAYER_STORIES_DB_VERSION);
            request.onupgradeneeded = () => {
                // Every store this build knows that the stored database lacks:
                // a version 1 database gains `bindings`, and keeps the rest.
                const db = request.result;
                for (const name of PLAYER_STORIES_STORES) {
                    if (db.objectStoreNames.contains(name)) continue;
                    db.createObjectStore(name).createIndex(BYTES_INDEX, BYTES_INDEX);
                }
            };
            request.onsuccess = () => {
                const db = request.result;
                // Another tab upgrading must not be blocked by this one.
                db.onversionchange = () => { db.close(); this.db = null; };
                db.onclose = () => { this.db = null; };
                resolve(db);
            };
            // No `onblocked`: an older tab closes on `versionchange`, so a
            // blocked open is waited out rather than refused and orphaned.
            request.onerror = () => reject(request.error ?? new Error('player stories database did not open'));
        }).catch((error: unknown) => {
            // A failed open is retried by the next call, not cached forever.
            this.db = null;
            throw error;
        });
        return this.db;
    }
}

/** One store of `pmd-player-stories`. */
export class IndexedDbRowBackend implements PlayerStoriesRowBackend {
    constructor(
        private readonly database: PlayerStoriesDatabase,
        private readonly store: PlayerStoriesStoreName,
    ) {}

    /**
     * Run `body` in one transaction and settle when it completes. `body`
     * chains its requests by callback and never awaits anything else, or the
     * transaction would commit under it.
     */
    private async transact<T>(mode: IDBTransactionMode, body: (store: IDBObjectStore) => () => T): Promise<T> {
        const db = await this.database.open();
        return new Promise<T>((resolve, reject) => {
            const tx = db.transaction(this.store, mode);
            const result = body(tx.objectStore(this.store));
            tx.oncomplete = () => resolve(result());
            tx.onerror = () => reject(tx.error ?? new Error(`player stories ${this.store} failed`));
            tx.onabort = () => reject(tx.error ?? new Error(`player stories ${this.store} aborted`));
        });
    }

    readAll(): Promise<RawPlayerStoriesRow[]> {
        return this.transact('readonly', store => {
            const rows: RawPlayerStoriesRow[] = [];
            const cursor = store.openCursor();
            cursor.onsuccess = () => {
                const at = cursor.result;
                if (!at) return;
                rows.push({ key: String(at.primaryKey), value: at.value as unknown });
                at.continue();
            };
            return () => rows;
        });
    }

    read(key: string): Promise<unknown> {
        return this.transact('readonly', store => {
            const request = store.get(key) as IDBRequest<unknown>;
            return () => request.result;
        });
    }

    write(key: string, row: PlayerStoriesRow, rule: RowWriteRule): Promise<RowWriteOutcome> {
        return this.transact('readwrite', store => {
            let outcome: RowWriteOutcome = { kind: 'written' };
            const current = store.get(key) as IDBRequest<unknown>;
            current.onsuccess = () => {
                let others = 0;
                const sizes = store.index(BYTES_INDEX).openKeyCursor();
                sizes.onsuccess = () => {
                    const at = sizes.result;
                    if (at) {
                        if (at.primaryKey !== key) others += at.key as number;
                        at.continue();
                        return;
                    }
                    const refused = decide(current.result, others, row, rule);
                    if (refused) {
                        outcome = refused;
                        return;
                    }
                    store.put(row, key);
                };
            };
            return () => outcome;
        });
    }

    delete(key: string): Promise<void> {
        return this.transact('readwrite', store => {
            store.delete(key);
            return () => undefined;
        });
    }

    usedBytes(): Promise<number> {
        return this.transact('readonly', store => {
            let used = 0;
            const sizes = store.index(BYTES_INDEX).openKeyCursor();
            sizes.onsuccess = () => {
                const at = sizes.result;
                if (!at) return;
                used += at.key as number;
                at.continue();
            };
            return () => used;
        });
    }
}

/**
 * The browser's database, or null where there is no IndexedDB (jsdom, or a
 * browser that withholds it). Null means no store: `available` is false and
 * every write answers `unavailable`.
 */
export const PLAYER_STORIES_DATABASE = new InjectionToken<PlayerStoriesDatabase | null>('PLAYER_STORIES_DATABASE', {
    providedIn: 'root',
    factory: () => typeof indexedDB === 'undefined' ? null : new PlayerStoriesDatabase(indexedDB),
});

/** Why a stored row was skipped, for the player's notice and the report. */
export const UNREADABLE_REASONS = ['shape', 'notJson', 'damaged', 'newer', 'invalid', 'notPng'] as const;
export type UnreadableReason = (typeof UNREADABLE_REASONS)[number];

/**
 * A row skipped on read. It is never deleted for being unreadable: a pack
 * from a newer build reads again once this device runs that build, and the
 * player may delete it by its key.
 */
export interface UnreadableRecord {
    readonly store: PlayerStoriesStoreName;
    readonly key: string;
    readonly reason: UnreadableReason;
}

/** Where the crash reporter files a skipped row (store and reason as tags, never its content). */
export const UNREADABLE_REPORT_WHERE = 'player-stories/unreadable';

/**
 * Files each skipped row with the crash reporter once a session: a warning
 * tagged with its store and reason, so a damaged store shows up as a count
 * and not as a flood. Never the row's content or key (a player's text, or
 * which pack they wrote).
 */
export class UnreadableReporter {
    private readonly sent = new Set<string>();

    constructor(private readonly crashReports: Pick<CrashReportService, 'captureMessage'>) {}

    report(records: readonly UnreadableRecord[]): void {
        for (const record of records) {
            const id = `${record.store}\u0000${record.key}\u0000${record.reason}`;
            if (this.sent.has(id)) continue;
            this.sent.add(id);
            this.crashReports.captureMessage('Player story record unreadable', {
                tags: { where: UNREADABLE_REPORT_WHERE, store: record.store, reason: record.reason },
                fingerprint: [UNREADABLE_REPORT_WHERE, record.store, record.reason],
                level: 'warning',
            });
        }
    }
}
