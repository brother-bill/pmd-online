import { pmdRosterSchema } from './database.schema';
import { dexieDatabaseName } from './retire-migrated-database';

/**
 * The Pokémon in the save database `database` on this device, by roster id,
 * for a save slot this page is NOT playing. Null when there is none to read
 * (a slot never played here, a browser that refuses).
 *
 * Read straight from IndexedDB, and only read: opening the slot through RxDB
 * would migrate it, take its open lock and count against the collections one
 * page may hold. A slot last played on an older build still has its roster
 * under that build's schema version, so the newest one there is read.
 */
export async function slotRosterIds(factory: IDBFactory | undefined, database: string): Promise<ReadonlySet<string> | null> {
    if (!factory) return null;
    for (let version = pmdRosterSchema.version; version >= 0; version--) {
        const connection = await openExisting(factory, dexieDatabaseName(database, version, 'pmdRoster'));
        if (!connection) continue;
        try {
            return await liveIds(connection);
        } catch {
            return null;
        } finally {
            connection.close();
        }
    }
    return null;
}

/** `name`'s connection, or null when there is no such database, which stays uncreated. */
function openExisting(factory: IDBFactory, name: string): Promise<IDBDatabase | null> {
    return new Promise(resolve => {
        try {
            const request = factory.open(name);
            // Only a database that was not there is upgraded by an open that names no version.
            request.onupgradeneeded = () => request.transaction?.abort();
            request.onerror = event => {
                event.preventDefault();
                resolve(null);
            };
            request.onsuccess = () => {
                const connection = request.result;
                // Never in the way of another tab that upgrades or deletes it.
                connection.onversionchange = () => connection.close();
                resolve(connection);
            };
        } catch {
            resolve(null);
        }
    });
}

/** Every document of RxDB's Dexie store but the deleted ones, which it keeps, marked `'1'`. */
function liveIds(connection: IDBDatabase): Promise<ReadonlySet<string>> {
    return new Promise((resolve, reject) => {
        const request = connection.transaction('docs', 'readonly').objectStore('docs').getAll();
        request.onerror = () => reject(request.error ?? new Error('roster could not be read'));
        request.onsuccess = () => {
            const rows = request.result as { id?: unknown; _deleted?: unknown }[];
            const live = rows.filter(row => row._deleted !== '1' && row._deleted !== true);
            resolve(new Set(live.flatMap(({ id }) => (typeof id === 'string' ? [id] : []))));
        };
    });
}
