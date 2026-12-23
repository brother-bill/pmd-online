import { Subject } from 'rxjs';
import type { RxStorage, RxStorageInstance } from 'rxdb';
import { getRxStorageMemory } from 'rxdb/plugins/storage-memory';
import type { SaveDatabaseLock } from './open-save-database';
import { validatedSaveStorage } from './save-validation';

/**
 * A real RxDB storage for specs that need the database ITSELF — migrations,
 * status documents, two tabs — rather than `FakeCollection`'s query double.
 *
 * TEST-ONLY. jsdom has no IndexedDB, so the app's Dexie storage cannot run
 * here, and fake-indexeddb is not a dependency (the lockfile lives in the
 * superproject). RxDB's memory storage stands in, with the two things about
 * Dexie these specs depend on put back:
 *
 * - **Every call on a closed instance throws**, with Dexie's own message
 *   (`ensureNotClosed` in rxdb's `rx-storage-instance-dexie.js`: bulkWrite,
 *   findDocumentsById, query, count, changeStream, cleanup,
 *   getAttachmentData, remove). The memory storage quietly keeps accepting
 *   writes after `close()`, which would hide exactly the failure the
 *   2026-09-28 incident was: a migration writing into a storage its own
 *   collection had closed.
 * - **State outlives the instance and is shared by name**, as an IndexedDB
 *   database is shared by every tab of the origin. The memory storage keeps
 *   one process-wide map keyed by database + collection + version, so two
 *   `RxDatabase`s on the same name are two tabs on one disk. `tab` gives the
 *   storage a distinct `name`, which is what lets one process hold both
 *   (RxDB refuses a second database on the same storage name + db name).
 * - **Removing a storage another instance already removed is not an
 *   error.** Dexie's `remove()` clears the table, which is harmless twice;
 *   the memory storage throws "removed already". RxDB's
 *   `removeCollectionStorages` meets that whenever a collection has two
 *   stored versions: its local-documents hook removes the same
 *   `plugin-local-documents-<name>` storage once per version, concurrently
 *   (the fold of an interrupted migration, `database.fold-recovery.spec.ts`).
 *
 * The same validation wrapper the app uses (`validatedSaveStorage`) goes on
 * top, so a fixture that the schema would reject is rejected here too.
 *
 * Because the state is process-wide, every spec must use its own database
 * name — `uniqueDbName`.
 */
export function saveTestStorage(tab = 'a'): RxStorage<unknown, unknown> {
    return validatedSaveStorage(dexieLikeMemoryStorage(tab)) as RxStorage<unknown, unknown>;
}

const GUARDED = new Set([
    'bulkWrite',
    'findDocumentsById',
    'query',
    'count',
    'changeStream',
    'cleanup',
    'getAttachmentData',
    'remove',
]);

export function dexieLikeMemoryStorage(tab = 'a'): RxStorage<unknown, unknown> {
    const memory = getRxStorageMemory();
    return {
        ...memory,
        name: `memory-dexie-like-${tab}`,
        async createStorageInstance(params) {
            const instance = (await memory.createStorageInstance(
                params as Parameters<typeof memory.createStorageInstance>[0],
            )) as RxStorageInstance<
                unknown,
                unknown,
                unknown
            >;
            let closed = false;
            const closedError = () =>
                new Error(`RxStorageInstanceDexie is closed ${params.databaseName}-${params.collectionName}`);
            return new Proxy(instance, {
                get(target, prop, receiver) {
                    const value = Reflect.get(target, prop, receiver) as unknown;
                    if (typeof value !== 'function') return value;
                    if (prop === 'close') {
                        return () => {
                            closed = true;
                            return (value as () => Promise<void>).call(target);
                        };
                    }
                    if (typeof prop === 'string' && GUARDED.has(prop)) {
                        return (...args: unknown[]) => {
                            if (closed) {
                                // Dexie's changeStream throws synchronously; the rest reject.
                                if (prop === 'changeStream') throw closedError();
                                return Promise.reject(closedError());
                            }
                            if (prop === 'remove') {
                                return (value as () => Promise<void>).call(target).catch((error: unknown) => {
                                    if (!(error instanceof Error && error.message.startsWith('removed already'))) throw error;
                                    closed = true;
                                    return (target as { close(): Promise<void> }).close();
                                });
                            }
                            return (value as (...a: unknown[]) => unknown).apply(target, args);
                        };
                    }
                    return (value as (...a: unknown[]) => unknown).bind(target);
                },
            });
        },
    } as RxStorage<unknown, unknown>;
}

let counter = 0;
/** A database name no other spec in this worker has used. */
export function uniqueDbName(prefix: string): string {
    counter += 1;
    return `${prefix}-${counter}-${Math.random().toString(36).slice(2, 8)}`.toLowerCase();
}

/** No lock at all — for specs about one tab. */
export const noLock: SaveDatabaseLock = (_name, work) => work();

/**
 * An in-process exclusive lock with the Web Locks API's queueing: callers on
 * the same name run one after another, in arrival order. `held` records every
 * acquisition, so a spec can see who waited for whom.
 */
export function inProcessLock(): SaveDatabaseLock & { held: string[] } {
    const tails = new Map<string, Promise<unknown>>();
    const held: string[] = [];
    const lock = (<T>(name: string, work: () => Promise<T>): Promise<T> => {
        const previous = tails.get(name) ?? Promise.resolve();
        const run = previous.catch(() => undefined).then(() => {
            held.push(name);
            return work();
        });
        tails.set(name, run);
        return run;
    }) as SaveDatabaseLock & { held: string[] };
    lock.held = held;
    return lock;
}

/**
 * A storage that never opens — what Dexie is on a browser with no usable
 * IndexedDB (a private window, a blocked or corrupt profile; and jsdom). Every
 * call rejects, `close()` included, the way Dexie's does when its open failed.
 * Validated like the app's, which RxDB's dev-mode insists on (DVM1) whenever
 * another spec in this worker has registered it.
 */
export function unopenableStorage(): RxStorage<unknown, unknown> {
    return validatedSaveStorage(rawUnopenableStorage()) as RxStorage<unknown, unknown>;
}

function rawUnopenableStorage(): RxStorage<unknown, unknown> {
    const failure = () => {
        const error = new Error('IndexedDB API missing.');
        error.name = 'MissingAPIError';
        return error;
    };
    return {
        name: 'unopenable',
        rxdbVersion: getRxStorageMemory().rxdbVersion,
        createStorageInstance(params) {
            const instance = new Proxy(
                { databaseName: params.databaseName, collectionName: params.collectionName, schema: params.schema },
                {
                    get(target, prop) {
                        if (prop in target) return target[prop as keyof typeof target];
                        if (prop === 'then') return undefined;
                        if (prop === 'changeStream') return () => new Subject().asObservable();
                        return () => Promise.reject(failure());
                    },
                },
            );
            return Promise.resolve(instance as unknown as RxStorageInstance<unknown, unknown, unknown>);
        },
    } as RxStorage<unknown, unknown>;
}
