import { InjectionToken } from '@angular/core';

/**
 * TEST SEAM. The IndexedDB the save's Dexie storage opens, in place of the
 * page's own, and the database's name in place of the active slot's
 * (`DatabaseService`). Null, its default, everywhere but a spec: the app never
 * provides it.
 *
 * jsdom has no IndexedDB, so without it a spec of the real service only ever
 * sees the open fail. With fake-indexeddb here, it runs the real Dexie under
 * the real guard and reopen (`save-database-closed-mid-write.spec.ts`). The
 * name has to be the spec's own: RxDB's Dexie storage keeps every `Dexie` it
 * built, by name, for the life of the worker.
 */
export interface SaveIndexedDb {
    readonly name: string;
    readonly indexedDB: IDBFactory;
    readonly IDBKeyRange: typeof IDBKeyRange;
}

export const SAVE_INDEXED_DB = new InjectionToken<SaveIndexedDb | null>('SAVE_INDEXED_DB', {
    providedIn: 'root',
    factory: () => null,
});
