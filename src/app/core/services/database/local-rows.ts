import { isRecord } from '../../../shared/lib/util/is-record';
import type { PmdLocalKind } from './database.schema';
import type {
    PmdFurnitureTransfer,
    PmdInstall,
    PmdPendingGrant,
    PmdTrade,
    PmdUnlockLedgerRow,
    QuizAnswer,
} from './local-row-types';

/**
 * `pmdLocal`'s rows read as the collections they replace (doc 74 §4.3).
 *
 * `localRows(collection, 'grant')` answers what `pmdPendingGrants` answered
 * — `findOne(id)`, `find(selector)`, `insert(row)`, `upsert(row)` and, on each
 * doc, `toJSON`, `incrementalPatch`, `incrementalModify` and `remove` — over
 * the rows of one kind, so a store moved onto `pmdLocal` changes only where it
 * gets its collection. The same code runs over the real RxDB collection and
 * over `FakeCollection` (`database.testing.ts`), so a store's spec proves the
 * adapter the store runs on.
 *
 * Every reader and writer of `pmdLocal` goes through here (doc 74 §4.4): the
 * schema does not tie a row's `kind` to its sub-object, so the adapter is
 * what guarantees each row carries its kind's (`local-rows.spec.ts`).
 */

/** The row each kind stores, verbatim: exactly what its collection held. */
export interface PmdLocalRowOf {
    grant: PmdPendingGrant;
    unlock: PmdUnlockLedgerRow;
    transfer: PmdFurnitureTransfer;
    trade: PmdTrade;
    install: PmdInstall;
    quiz: QuizAnswer;
}

/** The fields every `pmdLocal` document carries. */
export interface PmdLocalKeyFields {
    key: string;
    kind: PmdLocalKind | 'orphan';
    ref: string;
    /** A retired row the fold could not file under its kind (doc 74 §5.4). */
    orphan?: Record<string, unknown>;
}

/**
 * A stored `pmdLocal` document (`pmdLocalSchema`): the key fields, and the row
 * under its kind. Built from mapped types rather than declared as an
 * interface so it reads as a plain record, which `FakeCollection` holds.
 */
export type PmdLocalRow = Pick<PmdLocalKeyFields, keyof PmdLocalKeyFields> & Partial<PmdLocalRowOf>;

/** What the adapter needs of a stored document: an RxDocument, or `FakeCollection`'s. */
export interface PmdLocalStoredDoc {
    toJSON(): unknown;
    incrementalModify(modify: (current: PmdLocalRow) => PmdLocalRow): Promise<PmdLocalStoredDoc>;
    remove(): Promise<unknown>;
}

/** What the adapter needs of the collection: `RxCollection<PmdLocalRow>`, or `FakeCollection`. */
export interface PmdLocalCollection {
    findOne(key: string): { exec(): Promise<PmdLocalStoredDoc | null> };
    find(query: { selector: Record<string, unknown>; limit?: number }): { exec(): Promise<PmdLocalStoredDoc[]> };
    insert(row: PmdLocalRow): Promise<unknown>;
    upsert(row: PmdLocalRow): Promise<unknown>;
}

/**
 * One row of a kind, as its collection's RxDocument read: the row's fields,
 * plus the document methods the stores call.
 */
export type LocalRowDoc<K extends PmdLocalKind> = Readonly<PmdLocalRowOf[K]> & {
    /** The row verbatim, a fresh copy. */
    toJSON(): PmdLocalRowOf[K];
    /**
     * RxDB's `incrementalPatch` on the row: every key of `patch` is assigned,
     * and an `undefined`-valued one is deleted, as rxdb 17 does
     * (`PendingGrantStore` resets a claim with `{ outcome: undefined,
     * expectQty: undefined }`, and the row then has neither key). rxdb 16
     * assigned the `undefined`; the save's validator reads both alike.
     */
    incrementalPatch(patch: Partial<PmdLocalRowOf[K]>): Promise<LocalRowDoc<K>>;
    /** RxDB's `incrementalModify` on the row: what `modify` returns is stored, whole. */
    incrementalModify(modify: (current: PmdLocalRowOf[K]) => PmdLocalRowOf[K]): Promise<LocalRowDoc<K>>;
    remove(): Promise<void>;
};

/** One kind of `pmdLocal`, read as its own collection. */
export interface LocalRows<K extends PmdLocalKind> {
    findOne(ref: string): Promise<LocalRowDoc<K> | null>;
    /**
     * The rows matching `selector`, whose fields are the ROW's
     * (`{ status: 'queued' }`); the adapter rewrites it to
     * `{ kind, '<kind>.status': 'queued' }`.
     */
    find(selector?: Record<string, unknown>, options?: { limit?: number }): Promise<LocalRowDoc<K>[]>;
    /**
     * Rejects when the row's id is already there, as RxDB's insert does
     * (CONFLICT), with the conflict's stored document read as the ROW
     * (`rowConflict`), so `storedDocOnConflict(error, id)` answers as it did
     * on the collection this kind replaced.
     */
    insert(row: PmdLocalRowOf[K]): Promise<void>;
    upsert(row: PmdLocalRowOf[K]): Promise<void>;
}

/** The composite primary key `pmdLocalSchema` derives from `kind` and `ref`. */
export function localKey(kind: PmdLocalKind | 'orphan', ref: string): string {
    return `${kind}|${ref}`;
}

/** The stored document for `row` of `kind`: the row verbatim under its kind, `ref` its id. */
export function toLocalRow<K extends PmdLocalKind>(kind: K, row: PmdLocalRowOf[K]): PmdLocalRow {
    return { key: localKey(kind, row.id), kind, ref: row.id, [kind]: row };
}

/**
 * A row selector rewritten onto `kind`'s sub-object. Only field conditions:
 * a top-level `$and` / `$or` would need rewriting inside, and no store uses
 * one, so it throws rather than matching the wrong rows.
 */
export function localSelector(kind: PmdLocalKind, selector: Record<string, unknown> = {}): Record<string, unknown> {
    const out: Record<string, unknown> = { kind };
    for (const [field, condition] of Object.entries(selector)) {
        if (field.startsWith('$')) throw new Error(`localRows(${kind}): top-level ${field} is not supported`);
        out[`${kind}.${field}`] = condition;
    }
    return out;
}

/**
 * RxDB's CONFLICT on a `pmdLocal` insert, with its stored document
 * (`parameters.writeError.documentInDb`) replaced by the row it holds under
 * `kind`, storage fields kept: the error the kind's own collection raised.
 * A singleton's find-or-insert reads the winner from it
 * (`storedDocOnConflict`, the install row, PMD-ONLINE-4J). Any other error,
 * or a stored document of another kind, is returned as it came.
 */
export function rowConflict(error: unknown, kind: PmdLocalKind): unknown {
    if (!isRecord(error) || error['code'] !== 'CONFLICT' || !isRecord(error['parameters'])) return error;
    const writeError = error['parameters']['writeError'];
    const stored = isRecord(writeError) ? writeError['documentInDb'] : undefined;
    const row = isRecord(stored) && stored['kind'] === kind ? stored[kind] : undefined;
    if (!isRecord(writeError) || !isRecord(stored) || !isRecord(row)) return error;
    const storageFields = Object.fromEntries(Object.entries(stored).filter(([field]) => field.startsWith('_')));
    error['parameters'] = {
        ...error['parameters'],
        writeError: { ...writeError, documentInDb: { ...row, ...storageFields } },
    };
    return error;
}

/** `patch` applied to `row` the way rxdb 17's `incrementalPatch` applies it: an `undefined` value deletes its key. */
function applyPatch<T extends object>(row: T, patch: Partial<T>): T {
    for (const [key, value] of Object.entries(patch)) {
        if (value === undefined) delete (row as Record<string, unknown>)[key];
        else (row as Record<string, unknown>)[key] = value;
    }
    return row;
}

export function localRows<K extends PmdLocalKind>(collection: PmdLocalCollection, kind: K): LocalRows<K> {
    const rowOf = (stored: PmdLocalStoredDoc): PmdLocalRowOf[K] => {
        const row = (stored.toJSON() as PmdLocalRow)[kind];
        if (!row) throw new Error(`localRows(${kind}): a ${kind} document carries no ${kind} row`);
        return row as PmdLocalRowOf[K];
    };
    const modifyRow = (current: PmdLocalRow, modify: (row: PmdLocalRowOf[K]) => PmdLocalRowOf[K]): PmdLocalRow => {
        const row = current[kind] as PmdLocalRowOf[K] | undefined;
        if (!row) throw new Error(`localRows(${kind}): a ${kind} document carries no ${kind} row`);
        return { ...current, [kind]: modify({ ...row }) };
    };
    const wrap = (stored: PmdLocalStoredDoc): LocalRowDoc<K> => {
        const row = rowOf(stored);
        const doc: LocalRowDoc<K> = {
            ...row,
            toJSON: () => ({ ...row }),
            incrementalModify: async modify => wrap(await stored.incrementalModify(current => modifyRow(current, modify))),
            incrementalPatch: async patch =>
                wrap(await stored.incrementalModify(current => modifyRow(current, next => applyPatch(next, patch)))),
            remove: async () => {
                await stored.remove();
            },
        };
        return doc;
    };
    return {
        async findOne(ref) {
            const stored = await collection.findOne(localKey(kind, ref)).exec();
            return stored ? wrap(stored) : null;
        },
        async find(selector, options = {}) {
            const query = { selector: localSelector(kind, selector), ...(options.limit === undefined ? {} : { limit: options.limit }) };
            return (await collection.find(query).exec()).map(wrap);
        },
        async insert(row) {
            try {
                await collection.insert(toLocalRow(kind, row));
            } catch (error) {
                throw rowConflict(error, kind);
            }
        },
        async upsert(row) {
            await collection.upsert(toLocalRow(kind, row));
        },
    };
}
