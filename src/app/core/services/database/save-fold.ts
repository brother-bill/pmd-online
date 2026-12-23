import { hashString } from '@singularity/pmd-contracts';
import {
    getAllCollectionDocuments,
    getChangedDocumentsSince,
    overwritable,
    removeCollectionStorages,
    type RxCollection,
    type RxDatabase,
    type RxDocumentData,
    type RxJsonSchema,
    type RxStorageDefaultCheckpoint,
    type RxStorageInstance,
    type RxStorageWriteError,
} from 'rxdb';
import { isRecord } from '../../../shared/lib/util/is-record';

/**
 * The fold (doc 74 §5): rows of a RETIRED collection, one that this build no
 * longer registers, copied into a live one as rows of a `kind`, and the
 * retired storage removed once they have landed.
 *
 * It is generic. Nothing here knows the six local-only collections doc 74
 * folds into `pmdLocal`; the list of folds comes from the caller, and the same
 * machinery would run doc 74 §6.2's unfold the other way.
 *
 * **The retired storage is the only progress marker, and it is deleted last**
 * (§5.5). There is no status document of the fold's own that a crash could
 * leave half-written and a later boot replay. A tab that dies anywhere in here
 * leaves either the retired storage (the next boot folds it again, and every
 * row already copied is an equal conflict) or nothing (the next boot finds no
 * meta document and folds nothing).
 *
 * **It never opens the retired name as an `RxCollection`.** Each stored
 * version is read through `storage.createStorageInstance` on the schema RxDB
 * stored for it, the way RxDB's own migration reads an old version, so a
 * retired name does not count against the open-collection cap (doc 74 §1).
 *
 * **Content never fails the boot** (§5.4). A row the target's schema rejects
 * is filed as an `orphan` with a deterministic ref and reported once; only a
 * storage that will not answer, or a fold list that is wrong, throws.
 */

/** One retired collection and where its rows go. */
export interface SaveFold {
    /** The retired collection's name. Never one this build opens. */
    readonly from: string;
    /** The live collection its rows go into, already open and at this build's version. */
    readonly into: string;
    /** The target row's `kind`, which is also the property the row is stored under. */
    readonly kind: string;
    /** The row's own id, which becomes the target row's `ref`. */
    readonly ref: (row: Readonly<Record<string, unknown>>) => string;
    /**
     * How far along a row is (§5.3). When a row with the same key is already
     * in the target, the incoming copy replaces it only when its precedence is
     * STRICTLY higher, so a fold never moves a row backwards: a settled grant
     * stays settled against a queued copy. Equal ranks keep the existing row.
     */
    readonly precedence: (row: Readonly<Record<string, unknown>>) => number;
}

/** The `kind` a row that fails its own kind's validation is filed under (§5.4). */
export const FOLD_ORPHAN_KIND = 'orphan';

/** A retired row filed as an orphan, told once: when the orphan is first written. */
export interface FoldOrphan {
    from: string;
    into: string;
    /** The kind the row was meant to be. */
    kind: string;
    /** The orphan's own ref, `<from>:<hash of the row>`. */
    ref: string;
    /** Why it is not a row of its kind. */
    reason: string;
}

/**
 * The points a fold passes, in order, for each retired name, which the
 * recovery spec throws at to stand in for a tab dying there (§5.5's table):
 *
 * - `read`: the retired name has stored versions, and nothing is read yet;
 * - `write`: after each batch of rows has landed in the target;
 * - `remove`: every row has landed, and the retired storage is still there;
 * - `folded`: the retired storage and its meta documents are gone, and the
 *   next name (if any) has not started.
 */
export type FoldStep = 'read' | 'write' | 'remove' | 'folded';

export interface FoldOptions {
    /** Told about each orphan the first time it is written. */
    onOrphan?: (orphan: FoldOrphan) => void;
    /** TEST-ONLY seam: awaited at each `FoldStep`; a throw is a crash there. */
    onStep?: (step: FoldStep, from: string) => void | Promise<void>;
    /** Rows per read and per write. Defaults to `FOLD_BATCH_SIZE`. */
    batchSize?: number;
    /** Told which retired name the fold is on, so a failure can name it. */
    onFolding?: (from: string) => void;
    /** Checked between steps: once true, the fold stops before it removes anything. */
    aborted?: () => boolean;
}

/**
 * Rows per read and per write. The largest retired collection doc 74 folds
 * holds about 300 rows, so this is a handful of round trips at most.
 */
export const FOLD_BATCH_SIZE = 200;

/** Fields RxDB keeps beside a document's own data, never part of a row. */
const STORAGE_FIELDS = ['_meta', '_rev', '_attachments', '_deleted'] as const;

type Row = Record<string, unknown>;

/** The meta document RxDB keeps for each stored version of a collection. */
interface CollectionMeta {
    data: { name: string; schema: RxJsonSchema<RxDocumentData<Row>> };
}

/** What one write to the target is: a row of its kind, or an orphan. */
interface Candidate {
    doc: Row;
    /** Set for an orphan, so it is reported when it is first written. */
    orphan?: FoldOrphan;
}

class FoldAborted extends Error {
    constructor() {
        super('the fold was stopped');
        this.name = 'FoldAborted';
    }
}

/**
 * Fold every retired name in `folds`, one at a time and in the order given.
 * Resolves when each has been copied and removed (or had nothing to fold);
 * rejects with the first error, leaving that name's retired storage in place.
 */
export async function foldRetiredCollections(
    database: RxDatabase,
    folds: readonly SaveFold[],
    options: FoldOptions = {},
): Promise<void> {
    for (const fold of folds) {
        options.onFolding?.(fold.from);
        await foldOne(database, fold, options);
    }
}

async function foldOne(database: RxDatabase, fold: SaveFold, options: FoldOptions): Promise<void> {
    const target = database.collections[fold.into] as RxCollection<Row> | undefined;
    if (!target) throw new Error(`the fold target ${fold.into} is not open`);
    if (fold.from in database.collections) throw new Error(`${fold.from} is still a live collection`);
    const step = async (name: FoldStep) => {
        if (options.aborted?.()) throw new FoldAborted();
        await options.onStep?.(name, fold.from);
        if (options.aborted?.()) throw new FoldAborted();
    };

    // §5.2 step 1: this read is the fold's whole cost once a save is folded.
    const metas = (await getAllCollectionDocuments(database.internalStore))
        .filter(meta => meta.data.name === fold.from)
        .map(meta => meta as unknown as CollectionMeta)
        .sort((a, b) => a.data.schema.version - b.data.schema.version);
    if (metas.length === 0) return;
    await step('read');

    // Step 2: every stored version, lowest first, so a higher version's row
    // wins an id collision (only an interrupted migration leaves two).
    const batchSize = options.batchSize ?? FOLD_BATCH_SIZE;
    const rows = new Map<string, Candidate>();
    const orphans = new Map<string, Candidate>();
    for (const meta of metas) {
        for (const row of await readStoredVersion(database, fold.from, meta.data.schema, batchSize)) {
            // Step 3: a row whose ref cannot be read is an orphan already.
            const ref = refOf(fold, row);
            if (typeof ref === 'string') {
                rows.set(ref, { doc: { kind: fold.kind, ref, [fold.kind]: row } });
            } else {
                const orphan = orphanOf(fold, row, ref.reason);
                orphans.set(orphan.orphan.ref, orphan);
            }
        }
    }

    // A row the target rejects (a 422) is filed as an orphan in a second pass.
    const rejected = await writeAll(target, fold, [...rows.values()], batchSize, step, options.onOrphan);
    for (const { row, reason } of rejected) {
        const orphan = orphanOf(fold, row, reason);
        orphans.set(orphan.orphan.ref, orphan);
    }
    const unfiled = await writeAll(target, fold, [...orphans.values()], batchSize, step, options.onOrphan);
    if (unfiled.length > 0) {
        // The target has no room for an orphan: the fold list is wrong, not the row.
        throw new Error(`${fold.into} refused an orphan from ${fold.from}: ${unfiled[0].reason}`);
    }

    // Step 4: only after the writes have landed. Every version's storage,
    // then the meta documents. rxdb 17 removes the name's migration-status
    // documents with them (16 left them, which was doc 74 §5.2's step 5).
    // Nothing reads them after: a status document is written only by a
    // migration, and no older meta of this name is left to migrate from.
    await step('remove');
    await removeCollectionStorages(
        database.storage,
        database.internalStore,
        database.token,
        database.name,
        fold.from,
        database.multiInstance,
        database.password as string | undefined,
        database.hashFunction,
    );
    await step('folded');
}

/** Every live row of one stored version, read in batches and then closed. */
async function readStoredVersion(
    database: RxDatabase,
    from: string,
    schema: RxJsonSchema<RxDocumentData<Row>>,
    batchSize: number,
): Promise<Row[]> {
    const instance = (await database.storage.createStorageInstance({
        databaseInstanceToken: database.token,
        databaseName: database.name,
        collectionName: from,
        schema,
        options: {},
        multiInstance: database.multiInstance,
        password: database.password as string | undefined,
        devMode: overwritable.isDevMode(),
    })) as RxStorageInstance<Row, unknown, unknown, RxStorageDefaultCheckpoint>;
    try {
        const rows: Row[] = [];
        let checkpoint: RxStorageDefaultCheckpoint | undefined;
        for (;;) {
            const batch = await getChangedDocumentsSince(instance, batchSize, checkpoint);
            if (batch.documents.length === 0) break;
            for (const document of batch.documents) {
                if (!document._deleted) rows.push(withoutStorageFields(document));
            }
            checkpoint = batch.checkpoint;
        }
        return rows;
    } finally {
        await instance.close();
    }
}

/**
 * Insert `candidates` into the target in batches, if absent. A 409 is settled
 * by the fold's precedence (§5.3); a 422 is handed back to be filed as an
 * orphan; anything else throws. An orphan is reported when it is written, so
 * a re-run that finds it already there (a 409) files and reports nothing.
 */
async function writeAll(
    target: RxCollection<Row>,
    fold: SaveFold,
    candidates: readonly Candidate[],
    batchSize: number,
    step: (name: FoldStep) => Promise<void>,
    report: ((orphan: FoldOrphan) => void) | undefined,
): Promise<{ row: Row; reason: string }[]> {
    const rejected: { row: Row; reason: string }[] = [];
    for (let start = 0; start < candidates.length; start += batchSize) {
        const batch = candidates.slice(start, start + batchSize);
        const result = await target.bulkInsert(batch.map(candidate => candidate.doc));
        const notWritten = new Set<string>();
        for (const error of result.error) {
            const written = withoutStorageFields(error.writeRow.document as Row);
            notWritten.add(identity(written));
            if (error.status === 409) {
                const replacement = settleConflict(fold, written, error);
                if (replacement) await target.upsert(replacement);
            } else if (error.status === 422) {
                const row = written[fold.kind];
                rejected.push({
                    row: isRecord(row) ? row : written,
                    reason: `${fold.into} refused it as ${String(written['kind'])}: ${validationSummary(error)}`,
                });
            } else {
                throw new Error(`${fold.into} refused a row from ${fold.from} with status ${error.status}`);
            }
        }
        for (const candidate of batch) {
            if (candidate.orphan && !notWritten.has(identity(candidate.doc))) report?.(candidate.orphan);
        }
        await step('write');
    }
    return rejected;
}

/** A target row's kind and ref, which together are its key. */
function identity(doc: Row): string {
    return `${String(doc['kind'])}\u0000${String(doc['ref'])}`;
}

/**
 * The row to write over the one already in the target, or null to keep that
 * one (§5.3). An orphan, or a precedence that cannot rank either side, keeps
 * the existing row: the one thing a fold must never do is move a row back.
 */
function settleConflict(fold: SaveFold, incoming: Row, error: RxStorageWriteError<Row>): Row | null {
    if (error.status !== 409 || incoming['kind'] !== fold.kind) return null;
    const existing = error.documentInDb ? withoutStorageFields(error.documentInDb as Row) : null;
    const incomingRow = incoming[fold.kind];
    const existingRow = existing?.[fold.kind];
    if (!isRecord(incomingRow) || !isRecord(existingRow)) return null;
    try {
        return fold.precedence(incomingRow) > fold.precedence(existingRow) ? incoming : null;
    } catch {
        return null;
    }
}

/** The fold's ref for `row`, or why it has none. */
function refOf(fold: SaveFold, row: Row): string | { reason: string } {
    try {
        const ref = fold.ref(row);
        if (typeof ref === 'string' && ref.length > 0) return ref;
        return { reason: `its ref is ${JSON.stringify(ref) ?? String(ref)}, not a string` };
    } catch (error) {
        return { reason: `its ref could not be read: ${error instanceof Error ? error.message : String(error)}` };
    }
}

/**
 * `row` filed as an orphan (§5.4). Its ref is a hash of the row's content,
 * so a re-run of the fold files the same orphan once, never a copy.
 */
function orphanOf(fold: SaveFold, row: Row, reason: string): Candidate & { orphan: FoldOrphan } {
    const ref = `${fold.from}:${hashString(stableJson(row)).toString(36)}`;
    return {
        doc: {
            kind: FOLD_ORPHAN_KIND,
            ref,
            [FOLD_ORPHAN_KIND]: { from: fold.from, raw: row, foldedAt: new Date().toISOString() },
        },
        orphan: { from: fold.from, into: fold.into, kind: fold.kind, ref, reason },
    };
}

function validationSummary(error: RxStorageWriteError<Row>): string {
    const errors = error.status === 422 ? (error.validationErrors ?? []) : [];
    const first = errors[0] as { message?: unknown; path?: unknown } | undefined;
    if (!first) return 'invalid';
    const message = typeof first.message === 'string' ? first.message : 'invalid';
    return typeof first.path === 'string' && first.path ? `${message} at ${first.path}` : message;
}

/** A stored document without RxDB's own fields. */
function withoutStorageFields(document: Row): Row {
    const row: Row = { ...document };
    for (const field of STORAGE_FIELDS) delete row[field];
    return row;
}

/** JSON with every object's keys sorted, so equal rows hash equal. */
function stableJson(value: unknown): string {
    if (Array.isArray(value)) return `[${value.map(item => stableJson(item ?? null)).join(',')}]`;
    if (isRecord(value)) {
        const entries = Object.keys(value)
            .sort()
            .filter(key => value[key] !== undefined)
            .map(key => `${JSON.stringify(key)}:${stableJson(value[key])}`);
        return `{${entries.join(',')}}`;
    }
    return JSON.stringify(value) ?? 'null';
}
