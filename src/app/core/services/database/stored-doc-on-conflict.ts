import { isRecord } from '../../../shared/lib/util/is-record';

/**
 * The live document a CONFLICT on a SINGLETON's insert names, or null when
 * the error is anything else (PMD-ONLINE-4A, profile; PMD-ONLINE-4J,
 * progress).
 *
 * A singleton's find-or-insert (`findOne('main')`, then `insert` on a miss)
 * can miss while storage holds a live `main`. Another tab's first-use insert
 * can land between the find and the insert, an unqueued caller in this tab
 * can race it, or this collection's cache can still hold the revision a wipe
 * deleted while storage has a newer live one. The insert then fails with
 * RxDB's `RxError (CONFLICT)`, whose `parameters.writeError.documentInDb` is
 * the revision storage holds. For a singleton that stored document IS the
 * answer, so the find-or-insert returns it instead of failing.
 *
 * Never use this for a keyed item insert (bag, storage, roster, missions):
 * there a conflict means a real double add, and swallowing it would drop
 * the second one.
 *
 * RxDB already re-inserts over a DELETED stored revision itself, so a
 * deleted `documentInDb` here is a real failure and stays one, as does a
 * stored document with another primary key. Storage fields (`_rev`, `_meta`,
 * `_deleted`, `_attachments`) are dropped, which is what `toJSON()` returns.
 */
export function storedDocOnConflict<T>(error: unknown, id: string): T | null {
    if (!isRecord(error) || error['code'] !== 'CONFLICT' || !isRecord(error['parameters'])) return null;
    const writeError = error['parameters']['writeError'];
    const stored = isRecord(writeError) ? writeError['documentInDb'] : undefined;
    if (!isRecord(stored) || stored['_deleted'] === true || stored['id'] !== id) return null;
    return Object.fromEntries(Object.entries(stored).filter(([key]) => !key.startsWith('_'))) as unknown as T;
}
