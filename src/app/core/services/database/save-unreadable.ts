import { anyError, isSaveStorageDeletedError } from './save-database-deleted';
import { toSaveDatabaseOpenError, type SaveDatabaseOpenError } from './open-save-database';
import type { UnreadableCollection } from './save-database-reopen';
import { isQuotaExceededError, saveStorageUnavailable } from './save-storage-unavailable';

/**
 * The save opens, and then nothing in it can be read (PMD-ONLINE-JH, -FH,
 * -1J and -22, one iPhone on 2027-01-01: "UnknownError: Unable to open
 * database file on disk", `at=database/level-cap-repair`).
 *
 * Every collection is an IndexedDB database of its own, and RxDB's Dexie
 * storage starts opening it without waiting for the answer. The open waits
 * only for RxDB's internal store, so a collection's file the browser could
 * not open was first met by whoever read it: the open's repairs, which report
 * and go on, then every read and write of the page. `ready` had resolved, no
 * dialog came up, and with one file bad (the home's, say) the player walked
 * into the square and played while their writes there, and every cloud save,
 * failed in silence.
 *
 * So the open now reads every collection once before it is an open
 * (`DatabaseService.checkReadable`). One that fails this way is opened again,
 * once; if it still fails, the open fails like any other and the save-failed
 * dialog says so. Nothing is deleted or written on the way. A file there was
 * no room to make (a collection an update adds) fails the open at once.
 *
 * `deferOpenFailure` is what makes the second try possible. RxDB keeps the
 * promise of a collection's Dexie by name for the life of the page, a
 * rejected one included: every later call on it gets the first failure back,
 * a new RxDatabase on the same name too, and closing it never settles. So
 * the first open's failure is not handed to RxDB. It gets the Dexie with no
 * connection, which refuses every call with the browser's error inside
 * (`OpenFailedError.inner`) until `open()` on that same Dexie works.
 *
 * A migration comes before that read, and works with files it never gets to:
 * `save-migration-disk.ts` gives those the same second try and the same end.
 */

/** Whether `error` is the browser failing to open the save's file, and not the save deleted. */
export function isUnreadableError(error: unknown): boolean {
    return saveStorageUnavailable(error) === 'disk' && !isSaveStorageDeletedError(error);
}

/**
 * Whether `error` is the device failing the save: a file the browser cannot
 * open, or no room left to write one (`QuotaExceededError`). Full storage
 * refuses a new file's `open()` too, since making its tables is a write.
 */
export function isDeviceFailure(error: unknown): boolean {
    return isUnreadableError(error) || isQuotaExceededError(error);
}

/** The slice of a `Dexie` `deferOpenFailure` uses. */
export interface OpeningConnection {
    open(): PromiseLike<unknown>;
}

/**
 * Let `connection`'s first `open()` resolve when the browser could not open
 * the file, or had no room to make it, so that it can be opened again, and
 * closed (see the top of this file). Any other failure, and every later
 * `open()`, is as Dexie has it.
 */
export function deferOpenFailure(connection: OpeningConnection): void {
    const open = connection.open.bind(connection);
    connection.open = () => {
        connection.open = open;
        return open().then(undefined, (error: unknown) => {
            if (!isDeviceFailure(error)) throw error;
            console.warn('[save] the browser could not open a file of the save', error);
            return connection;
        });
    };
}

/**
 * Tell `answered` how every `open()` of `connection` went: the error when the
 * device failed it (`isDeviceFailure`), null when it opened. Changes nothing
 * about it. For the files the read above never gets to: the ones a migration
 * works with (`save-migration-disk.ts`).
 */
export function watchOpening(connection: OpeningConnection, answered: (refusal: unknown) => void): void {
    const open = connection.open.bind(connection);
    connection.open = () => {
        const opening = open();
        void opening.then(
            () => answered(null),
            (error: unknown) => {
                if (isDeviceFailure(error)) answered(error);
            },
        );
        return opening;
    };
}

/** The browser's own error in a device failure (`isDeviceFailure`), out of Dexie's wrapper. */
export function browserErrorOf(error: unknown): unknown {
    let browsers = error;
    anyError(error, entry => {
        if (entry['name'] !== 'UnknownError' && entry['name'] !== 'QuotaExceededError') return false;
        browsers = entry;
        return true;
    });
    return browsers;
}

/** The failed open of a save whose collection the device failed: the browser's own error. */
export function unreadableOpenError({ collection, error }: UnreadableCollection): SaveDatabaseOpenError {
    return toSaveDatabaseOpenError(browserErrorOf(error), collection);
}
