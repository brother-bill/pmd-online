import type { RxStorage, RxStorageInstanceCreationParams } from 'rxdb';
import type { SaveDatabaseOpenError } from './open-save-database';
import { dexieDatabaseName } from './retire-migrated-database';
import { RETRIED_CALLS } from './save-database-closed';
import { isUnreadableError, unreadableOpenError, watchOpening, type OpeningConnection } from './save-unreadable';

/**
 * A save file the browser cannot open or read while a migration runs
 * (PMD-ONLINE-HF, an iPhone).
 *
 * A migration works with files the read after it never gets to: the version
 * it migrates from, and RxDB's record of how far it is. When a call on one of
 * them, or on RxDB's own store, fails, RxDB's `migratePromise` drops the
 * error and waits for a status nobody writes. The open then waited out
 * `SAVE_MIGRATION_TIMEOUT_MS` with nothing left that could succeed, and a
 * file that opened and could not be read was blamed on another tab.
 *
 * So while a migration runs, every storage call goes through `guard`. The
 * first one the disk fails on a file has that file opened again, once, after
 * the same pause as the read after a migration
 * (`DatabaseService.openFilesAgain`), and is then made again. A file whose
 * open was refused is met the same way, by the first call on it:
 * `deferOpenFailure` keeps its Dexie one that can still be opened. The disk
 * failing that file again ends the wait (`failed`), with the failure of a
 * save that cannot be read.
 *
 * Making a write again is safe: the transaction the disk failed wrote
 * nothing, and the write still carries the revisions it expected. Nothing is
 * deleted. The old version's file goes only after every document has landed,
 * as in any migration, and a migration that ends here goes on at the next
 * open from what is on the disk.
 */
export class SaveMigrationDisk {
    /** The files whose last open the browser refused, with its error. */
    private readonly refused = new Map<string, unknown>();
    private run: Run | null = null;

    /**
     * `openAgain` opens one file again after a pause, unless `wanted` has
     * turned false by then. It must not reject, and must end.
     */
    constructor(private readonly openAgain: (file: string, wanted: () => boolean) => Promise<void>) {}

    /** The migrations start. */
    start(): void {
        let giveUp!: (error: unknown) => void;
        const gaveUp = new Promise<unknown>(resolve => (giveUp = resolve));
        this.run = { opening: new Map(), openedAgain: new Set(), gaveUp, giveUp };
    }

    /** They are over, one way or the other: nothing is opened or made again from here on. */
    stop(): void {
        this.run = null;
    }

    /** Whether a migration is running. */
    running(): boolean {
        return this.run !== null;
    }

    /** A file's Dexie, from the storage's `onCreate`, before its first `open()`. */
    connectionCreated(connection: OpeningConnection, file: string): void {
        watchOpening(connection, refusal => {
            if (refusal === null) this.refused.delete(file);
            else this.refused.set(file, refusal);
        });
    }

    /** Rejects once the disk has failed a file again after it was opened again; never settles otherwise. */
    failed(collection: string): Promise<never> {
        const gaveUp = this.run?.gaveUp ?? new Promise<unknown>(() => undefined);
        return gaveUp.then(error => {
            throw unreadableOpenError({ collection, error });
        });
    }

    /**
     * Why the migration of `collection` ran out of time, when a file of the
     * save is one the browser would not open. Null when every file opened,
     * if only on the second try: another tab is then the likeliest cause.
     */
    refusal(collection: string): SaveDatabaseOpenError | null {
        const [error] = this.refused.values();
        return error === undefined ? null : unreadableOpenError({ collection, error });
    }

    /** `storage`, whose calls are made once more while a migration runs (see the top of this file). */
    guard<Internals, Options>(storage: RxStorage<Internals, Options>): RxStorage<Internals, Options> {
        const attempt = <T>(file: string, call: () => Promise<T>) => this.attempt(file, call);
        return Object.assign({}, storage, {
            async createStorageInstance<RxDocType>(params: RxStorageInstanceCreationParams<RxDocType, Options>) {
                const instance = await storage.createStorageInstance(params);
                const file = dexieDatabaseName(params.databaseName, params.schema.version, params.collectionName);
                const calls = instance as unknown as Record<string, unknown>;
                for (const name of RETRIED_CALLS) {
                    const call = calls[name];
                    if (typeof call !== 'function') continue;
                    const bound = (call as (...args: unknown[]) => Promise<unknown>).bind(instance);
                    calls[name] = (...args: unknown[]) => attempt(file, () => bound(...args));
                }
                return instance;
            },
        });
    }

    private async attempt<T>(file: string, call: () => Promise<T>): Promise<T> {
        const run = this.run;
        if (!run) return call();
        // Taken before the call: one made on the old connection may fail only after the new one is up.
        const openedAgain = run.openedAgain.has(file);
        const given = (error: unknown) => {
            if (isUnreadableError(error)) run.giveUp(error);
            return error;
        };
        try {
            return await call();
        } catch (error) {
            if (openedAgain) throw given(error);
            if (!isUnreadableError(error)) throw error;
            await this.openOnce(run, file);
            if (this.run !== run) throw error;
        }
        try {
            return await call();
        } catch (error) {
            throw given(error);
        }
    }

    /** Open `file` again, once a run; every call it failed meanwhile waits for the same open. */
    private openOnce(run: Run, file: string): Promise<void> {
        let opening = run.opening.get(file);
        if (!opening) {
            console.warn('[save] the disk failed a file a migration needs: opening it once more', file);
            opening = this.openAgain(file, () => this.run === run).then(() => void run.openedAgain.add(file));
            run.opening.set(file, opening);
        }
        return opening;
    }
}

/** One open's migrations. */
interface Run {
    /** The files being opened again, or that were. */
    readonly opening: Map<string, Promise<void>>;
    /** Those of them whose second open has answered. */
    readonly openedAgain: Set<string>;
    readonly gaveUp: Promise<unknown>;
    readonly giveUp: (error: unknown) => void;
}
