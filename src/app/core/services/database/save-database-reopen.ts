import type { RxStorageInstance } from 'rxdb';
import { getChangedDocumentsSince, getPrimaryFieldOfPrimaryKey } from 'rxdb';
import type { Subscription } from 'rxjs';

/**
 * Reopening the save in place after the browser closed it under the tab
 * (PMD-ONLINE-G: iOS closes a page's IndexedDB connections when the tab goes
 * to the background). `save-database-closed.ts` has the states and what can
 * be lost; this is the mechanism.
 *
 * **Why `dexie.open()` on the same Dexie, and not a new RxDatabase.** RxDB's
 * Dexie storage keeps one `Dexie` per collection database, built with
 * `autoOpen: false`, and every storage instance reads and writes through
 * that object's tables. Opening that same object again gives every instance
 * above it a live connection with nothing else rebuilt: the collections, the
 * document caches and every live query (`findOne().$`, which half the game
 * renders from) carry on. A new RxDatabase on the same name would hand out
 * new collections that nothing is subscribed to, and every service holding
 * the old ones would have to be found and rewired. `autoOpen: false` is also
 * why the storage never gets back on its own: Dexie reopens a connection
 * that dies under a transaction once (its "Need to reopen db"), but after a
 * failed open it keeps refusing until somebody calls `open()`.
 *
 * **Why the check.** A connection that closed is not proof the data is
 * still there: storage evicted or deleted ("Database deleted by request of
 * the user", PMD-ONLINE-14/-15) closes it too, and opening it again then
 * CREATES an empty database at the same name. Writing into that would build
 * a fresh save over the player's (and the next sync would push it). So the
 * tab keeps, for every collection, each document's id and revision as it
 * last knew them (`track`: read once after the save opens, then kept up from
 * the instance's own change stream, which also carries another tab's writes),
 * and the reopen goes ahead only if the database holds exactly that.
 */

/** The slice of a `Dexie` the reopen uses. */
export interface SaveConnection {
    /** The IndexedDB connection held now, or null (`Dexie.backendDB`). */
    backendDB(): unknown;
    close(options: { disableAutoOpen: boolean }): void;
    open(): PromiseLike<unknown>;
}

/** How a reopen went: `ok`, or why the save has to stay closed. */
export type SaveReopenOutcome =
    | { ok: true; connections: number }
    | {
          ok: false;
          /**
           * - `open-failed`: IndexedDB would not open a connection again.
           * - `changed`: a collection does not hold what the tab knew it held
           *   (a document missing, at another revision, or one it never saw).
           * - `unverified`: the tab had not finished reading a collection
           *   when it closed, so there is nothing to check it against.
           * - `timeout`: the reopen did not finish in `BALANCE.saveReopen.timeoutMs`.
           */
          reason: 'open-failed' | 'changed' | 'unverified' | 'timeout';
          collection?: string;
          error?: unknown;
      };

/** `ok`, or the reason and the collection: the report's `reopen` tag. */
export function reopenTag(outcome: SaveReopenOutcome): string {
    if (outcome.ok) return 'ok';
    return outcome.collection ? `${outcome.reason}:${outcome.collection}` : outcome.reason;
}

type AnyInstance = RxStorageInstance<unknown, unknown, unknown>;

/** A storage instance and the revisions the tab knows it holds. */
interface TrackedInstance {
    instance: AnyInstance;
    /** Id → revision, deleted documents included. Null until the first read has landed. */
    revisions: Map<string, string> | null;
    /** What the change stream said before that read landed; it wins over the read. */
    early: Map<string, string>;
    subscription: Subscription | null;
}

/** How many documents one page of the read takes. */
const READ_PAGE = 500;

/** Every document in `instance`, deleted ones too: id → revision. */
export async function readRevisions(instance: AnyInstance, primaryPath: string): Promise<Map<string, { rev: string; deleted: boolean }>> {
    const found = new Map<string, { rev: string; deleted: boolean }>();
    let checkpoint: unknown = undefined;
    for (;;) {
        const page = await getChangedDocumentsSince(instance, READ_PAGE, checkpoint);
        for (const document of page.documents) {
            const row = document as unknown as Record<string, unknown>;
            found.set(String(row[primaryPath]), { rev: String(row['_rev']), deleted: row['_deleted'] === true });
        }
        if (page.documents.length < READ_PAGE) return found;
        checkpoint = page.checkpoint;
    }
}

function primaryPathOf(instance: AnyInstance): string {
    return getPrimaryFieldOfPrimaryKey(instance.schema.primaryKey) as string;
}

function collectionOf(instance: AnyInstance): string {
    return instance.collectionName;
}

export class SaveReopen {
    private readonly connections = new Set<SaveConnection>();
    /** Connections the browser closed, with the IndexedDB connection that closed. */
    private readonly closed = new Map<SaveConnection, unknown>();
    private readonly instances = new Set<TrackedInstance>();

    /** A collection database's Dexie, from the storage's `onCreate`. */
    connectionCreated(connection: SaveConnection): void {
        this.connections.add(connection);
    }

    /** The browser closed `connection` (Dexie's `close`). */
    connectionClosed(connection: SaveConnection): void {
        if (!this.closed.has(connection)) this.closed.set(connection, connection.backendDB());
    }

    /**
     * TEST API ONLY (`__pmdTestApi.closeSaveLikeTheBrowser`). Close every
     * open connection the way the browser does (iOS with the tab in the
     * background): the IndexedDB connection closes under Dexie, which is not
     * told, and then gets IndexedDB's own `close` event. A page's own
     * `IDBDatabase.close()` never fires that event, so it is dispatched by
     * hand. Returns how many it closed.
     */
    closeLikeTheBrowser(): number {
        let closed = 0;
        for (const connection of this.connections) {
            const idb = connection.backendDB();
            if (typeof IDBDatabase === 'undefined' || !(idb instanceof IDBDatabase)) continue;
            idb.close();
            idb.dispatchEvent(new Event('close'));
            closed += 1;
        }
        return closed;
    }

    /** Connections waiting to be opened again. */
    get closedCount(): number {
        return this.closed.size;
    }

    /**
     * Keep `instance`'s revisions from now on: its change stream from this
     * moment, and a full read when `readAll` is called. Untracked when it is
     * closed (a migration's old version, a recreate).
     */
    track(instance: AnyInstance): void {
        const tracked: TrackedInstance = { instance, revisions: null, early: new Map(), subscription: null };
        tracked.subscription = instance.changeStream().subscribe(bulk => {
            for (const event of bulk.events) {
                const rev = (event.documentData as { _rev?: string } | null)?._rev;
                if (rev === undefined) continue;
                (tracked.revisions ?? tracked.early).set(event.documentId, rev);
            }
        });
        const close = instance.close.bind(instance);
        instance.close = () => {
            this.untrack(tracked);
            return close();
        };
        const remove = instance.remove.bind(instance);
        instance.remove = () => {
            this.untrack(tracked);
            return remove();
        };
        this.instances.add(tracked);
    }

    private untrack(tracked: TrackedInstance): void {
        tracked.subscription?.unsubscribe();
        this.instances.delete(tracked);
    }

    /**
     * Read every tracked collection once, so there is something to check a
     * reopen against. Called once the save is open; an instance whose read
     * fails stays unread, and a reopen then reports it `unverified`.
     */
    async readAll(): Promise<void> {
        await Promise.all(
            [...this.instances].filter(tracked => tracked.revisions === null).map(async tracked => {
                const found = await readRevisions(tracked.instance, primaryPathOf(tracked.instance)).catch(() => null);
                if (!found || !this.instances.has(tracked)) return;
                const revisions = new Map([...found].map(([id, row]) => [id, row.rev]));
                for (const [id, rev] of tracked.early) revisions.set(id, rev);
                tracked.early.clear();
                tracked.revisions = revisions;
            }),
        );
    }

    /**
     * Open every connection the browser closed, then check every collection
     * holds what the tab knew it held. Connections that close while it runs
     * are opened too, before it answers.
     */
    async reopen(): Promise<SaveReopenOutcome> {
        let opened = 0;
        while (this.closed.size > 0) {
            const [connection, closedIdb] = this.closed.entries().next().value as [SaveConnection, unknown];
            this.closed.delete(connection);
            try {
                // Dexie may already have opened it again on its own (a read
                // that met the dead connection): then `open()` just waits
                // for that. Still on the dead one: drop it first, keeping
                // the Dexie usable (`disableAutoOpen: false`).
                if (closedIdb !== null && connection.backendDB() === closedIdb) connection.close({ disableAutoOpen: false });
                await connection.open();
                opened += 1;
            } catch (error) {
                return { ok: false, reason: 'open-failed', error };
            }
        }
        const changed = await this.verify();
        return changed ?? { ok: true, connections: opened };
    }

    /** The first collection that does not hold what the tab knew, or null when every one does. */
    async verify(): Promise<SaveReopenOutcome | null> {
        for (const tracked of this.instances) {
            const collection = collectionOf(tracked.instance);
            const known = tracked.revisions;
            if (!known) return { ok: false, reason: 'unverified', collection };
            let found: Map<string, { rev: string; deleted: boolean }>;
            try {
                found = await readRevisions(tracked.instance, primaryPathOf(tracked.instance));
            } catch (error) {
                return { ok: false, reason: 'open-failed', collection, error };
            }
            for (const [id, rev] of known) {
                if (found.get(id)?.rev !== rev) return { ok: false, reason: 'changed', collection };
            }
            for (const [id, row] of found) {
                if (!known.has(id) && !row.deleted) return { ok: false, reason: 'changed', collection };
            }
        }
        return null;
    }
}

/** Resolves once `doc` is visible: at once when it is, or when there is no document. */
export function whenVisible(doc: Pick<Document, 'visibilityState' | 'addEventListener' | 'removeEventListener'> | undefined): Promise<void> {
    if (!doc || doc.visibilityState === 'visible') return Promise.resolve();
    return new Promise(resolve => {
        const changed = () => {
            if (doc.visibilityState !== 'visible') return;
            doc.removeEventListener('visibilitychange', changed);
            resolve();
        };
        doc.addEventListener('visibilitychange', changed);
    });
}

/** `reopen`, or a `timeout` outcome once `ms` have passed without it. */
export function boundedReopen(reopen: Promise<SaveReopenOutcome>, ms: number): Promise<SaveReopenOutcome> {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const expiry = new Promise<SaveReopenOutcome>(resolve => {
        timer = setTimeout(() => resolve({ ok: false, reason: 'timeout' }), ms);
    });
    return Promise.race([reopen, expiry]).finally(() => clearTimeout(timer));
}
