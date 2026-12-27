import type { PmdSaveBlob } from '@singularity/pmd-contracts';
import { fillWithDefaultSettings, type RxValidationError } from 'rxdb';
import {
    pmdBagSchema,
    pmdHomeSchema,
    pmdMissionSchema,
    pmdProfileSchema,
    pmdProgressSchema,
    pmdRosterSchema,
    pmdRunStateSchema,
    pmdStorageSchema,
    pmdTownRecordsSchema,
} from '../database/database.schema';
import { saveSchemaValidator, type SaveSchema } from '../database/save-validation';
import { townRecordsForSave } from '../../../shared/lib/records/device-only-records';
import { isRecord } from '../../../shared/lib/util/is-record';
import { withUniqueItemRows } from './blob-item-rows';
import { rosterEntryDoc } from './roster-entry-doc';

/**
 * Does a save fit the collections of the build this tab runs? Asked BEFORE
 * anything on the device is replaced by it.
 *
 * `PmdSaveBlobSchema` cannot say: the contract carries `home`,
 * `townRecords` and `suspendedRuns` opaquely, and a collection's version
 * bump moves no `SAVE_SCHEMA_VERSION`. So a tab left open over a deploy took
 * the cloud save a newer build had written, removed the save on the device,
 * and met the field its own schema does not know at the very end (Sentry
 * PMD-ONLINE-HV, 2026-12-27: `pendingReceipts` on town records version 10).
 *
 * Each document is checked as the import would write it, with the validator
 * the write itself goes through (`save-validation.ts`), so this never refuses
 * a save the import would have taken. Parked runs are the exception: the
 * import reads them field by field and leaves out what it cannot hold
 * (`carriedRunOf`), which would erase a newer build's field from the cloud at
 * the next push. A field no version here knows therefore refuses the save
 * too; anything else odd about a run is still only that run's loss.
 *
 * Needs no open database: the recovery screen asks with none.
 */
export function saveMisfit(blob: PmdSaveBlob): SaveMisfitError | null {
    const { blob: unique } = withUniqueItemRows(blob);
    const issues: SaveMisfitIssue[] = [
        ...issuesOf('pmdProfile', [{ ...unique.profile, id: 'main' }]),
        ...issuesOf('pmdRoster', unique.roster.map(rosterEntryDoc)),
        ...issuesOf('pmdBag', unique.bag),
        ...issuesOf('pmdStorage', unique.storage ?? []),
        ...issuesOf('pmdMissions', unique.missions ?? []),
        ...issuesOf('pmdProgress', [{ ...unique.progress, id: 'main' }]),
        ...issuesOf('pmdHome', opaqueDocs(unique.home)),
        ...issuesOf('pmdTownRecords', opaqueDocs(townRecordsForSave(unique.townRecords))),
        ...unknownRunFields(unique.suspendedRuns),
    ];
    return issues.length > 0 ? new SaveMisfitError(issues) : null;
}

/** One reason a save does not fit: where, and the fields this build does not know, if that is why. */
export interface SaveMisfitIssue {
    readonly collection: string;
    readonly path: string;
    readonly unknown?: string;
}

/**
 * A save this build cannot hold (`saveMisfit`). Nothing was changed when it is
 * thrown. The message names collections, paths and field names only, never a
 * value, which would be the player's save.
 */
export class SaveMisfitError extends Error {
    /** A field this build does not know: a newer build wrote the save. */
    readonly newer: boolean;

    constructor(readonly issues: readonly SaveMisfitIssue[]) {
        const named = [...new Set(issues.map(({ collection, path, unknown }) =>
            `${collection}${path}: ${unknown ? `unknown field ${unknown}` : 'refused'}`))];
        super(`the save does not fit this build (${issues.length} issue(s)): ${named.slice(0, 10).join('; ')}`);
        this.name = 'SaveMisfitError';
        this.newer = issues.some(issue => issue.unknown !== undefined);
    }
}

const SCHEMAS = {
    pmdProfile: pmdProfileSchema,
    pmdRoster: pmdRosterSchema,
    pmdBag: pmdBagSchema,
    pmdStorage: pmdStorageSchema,
    pmdMissions: pmdMissionSchema,
    pmdProgress: pmdProgressSchema,
    pmdHome: pmdHomeSchema,
    pmdTownRecords: pmdTownRecordsSchema,
} as const;

type Validator = (doc: unknown) => RxValidationError[];
const validators = new Map<keyof typeof SCHEMAS, Validator>();

/** The collection's own validator, over the schema as RxDB fills it in; made on first use. */
function validatorOf(collection: keyof typeof SCHEMAS): Validator {
    let validate = validators.get(collection);
    if (!validate) {
        validate = saveSchemaValidator(fillWithDefaultSettings(SCHEMAS[collection] as unknown as SaveSchema));
        validators.set(collection, validate);
    }
    return validate;
}

/** What RxDB itself adds to every document it writes, which its filled-in schema requires. */
const RXDB_FIELDS = { _deleted: false, _attachments: {}, _rev: '1-savefit', _meta: { lwt: 1 } };

const UNKNOWN_FIELD = /^Additional properties not allowed: (.*)$/;

function issuesOf(collection: keyof typeof SCHEMAS, docs: readonly unknown[]): SaveMisfitIssue[] {
    const validate = validatorOf(collection);
    return docs.flatMap(doc =>
        validate(isRecord(doc) ? { ...doc, ...RXDB_FIELDS } : doc).map(error => {
            const unknown = UNKNOWN_FIELD.exec(error.message)?.[1];
            // z-schema's `#/dojo/belts`; rxdb's type names only `field`.
            const { path = '' } = error as { readonly path?: string };
            const at = path.replace(/^#/, '').replace(/\/$/, '');
            return { collection, path: at, ...(unknown ? { unknown } : {}) };
        }));
}

/** An opaque extra as `SaveService.importSyncExtra` takes it: absent, a list, or one document. */
function opaqueDocs(value: unknown): readonly unknown[] {
    if (value === undefined || value === null) return [];
    return Array.isArray(value) ? value : [value];
}

function unknownRunFields(runs: unknown): SaveMisfitIssue[] {
    if (!Array.isArray(runs)) return [];
    return (runs as unknown[]).flatMap(run =>
        Object.keys(isRecord(run) ? run : {})
            .filter(field => !Object.hasOwn(pmdRunStateSchema.properties, field))
            .map(unknown => ({ collection: 'pmdRunState', path: '', unknown })));
}
