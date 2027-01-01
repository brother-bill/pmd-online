import type { FakeCollection } from '../app/core/services/database/database.testing';

/** What a write throws once the page is "dead". */
export const PAGE_DIED = new Error('the page died before this write');

type Doc = Record<string, unknown>;
type Write = (...args: unknown[]) => Promise<unknown>;
const DOC_WRITES = new Set(['remove', 'incrementalPatch', 'incrementalModify']);

/**
 * Stop a save at a chosen write, for a spec that asks what a reload finds:
 * `dieAt(n)` lets n − 1 writes land and refuses the nth and every one after
 * it, as a closed tab does; `revive()` is the reload. Covers inserts, upserts
 * and document writes of the fake collections given (`fakeDatabaseService`).
 *
 * With `onDeath`, a refused write never settles instead of throwing, for a
 * page whose own work nobody here awaits: `onDeath` is called at the first.
 */
export function stopAtWrite(collections: readonly FakeCollection<Doc>[], onDeath?: () => void) {
    let left = Infinity;
    let died = false;
    const guard = (write: Write): Write => async (...args) => {
        if (left <= 1) {
            left = 0;
            died = true;
            if (!onDeath) throw PAGE_DIED;
            onDeath();
            return new Promise(() => undefined);
        }
        left--;
        return write(...args);
    };
    for (const collection of collections) {
        const inner = collection as unknown as { insert: Write; upsert: Write; wrap: (row: Doc) => Doc };
        const insert = inner.insert.bind(collection);
        const upsert = inner.upsert.bind(collection);
        const wrap = inner.wrap.bind(collection);
        inner.insert = guard(insert);
        inner.upsert = guard(upsert);
        inner.wrap = row => new Proxy(wrap(row), {
            get: (doc, prop: string) => (DOC_WRITES.has(prop) ? guard(doc[prop] as Write) : doc[prop]),
        });
    }
    return {
        dieAt: (write: number): void => {
            left = write;
            died = false;
        },
        revive: (): void => {
            left = Infinity;
        },
        died: (): boolean => died,
    };
}
