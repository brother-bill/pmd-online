import type { RxStorage, RxValidationError } from 'rxdb';
import { wrappedValidateStorageFactory } from 'rxdb';
import { getValidator as zSchemaValidator } from 'rxdb/plugins/validate-z-schema';

/**
 * The schema check every write to the save goes through: a document the
 * collection's schema rejects is refused with RxDB's VD2 instead of being
 * stored.
 *
 * It is z-schema, which interprets the schema, and NOT ajv (rxdb's
 * `validate-ajv`), which compiles each schema into a function with
 * `new Function(...)`. That was the one `eval` left in the shipped JS. The
 * site's Content-Security-Policy does not allow `'unsafe-eval'`, and its
 * Report-Only header logged 619 "Blocked unsafe eval()" reports in two weeks
 * of November 2026 (#3714): an enforced policy would have refused every save
 * write. `scripts/no-eval.mjs` fails the build if an eval comes back.
 *
 * The verdict is ajv's, which the save was validated with until then, and
 * `save-validation.spec.ts` holds the two to the same verdict on every
 * collection's schema. One difference is ironed out here: ajv reads a key
 * whose value is `undefined` as absent (as JSON does, and as the app's
 * optional fields are written), while z-schema type-checks the `undefined`.
 * So those keys are dropped from the copy z-schema sees, objects only: an
 * `undefined` array item fails both.
 *
 * Both the app's storage and the specs' `saveTestStorage` wrap with this, so
 * a fixture the schema would reject is rejected in a spec too.
 */
export const validatedSaveStorage: <Internals, InstanceCreationOptions>(
    storage: RxStorage<Internals, InstanceCreationOptions>,
) => RxStorage<Internals, InstanceCreationOptions> = storage => wrapped({ storage });

/** A schema as RxDB hands it to a storage (`fillWithDefaultSettings`'s output). */
export type SaveSchema = Parameters<typeof zSchemaValidator>[0];

/** The validation errors for `doc` under `schema`, `[]` when it passes. */
export function saveSchemaValidator(schema: SaveSchema): (doc: unknown) => RxValidationError[] {
    // rxdb's z-schema getValidator is typed `=> any`; it returns z-schema's errors, or [] / undefined.
    const validate = zSchemaValidator(schema) as (doc: unknown) => RxValidationError[] | undefined;
    return doc => validate(withoutUndefinedKeys(doc)) ?? [];
}

const wrapped = wrappedValidateStorageFactory(saveSchemaValidator, 'z-schema-pmd');

/** A copy of `value` with every object key whose value is `undefined` left out. */
function withoutUndefinedKeys(value: unknown): unknown {
    if (Array.isArray(value)) return value.map(withoutUndefinedKeys);
    if (value === null || typeof value !== 'object') return value;
    const copy: Record<string, unknown> = {};
    for (const [key, entry] of Object.entries(value)) {
        if (entry !== undefined) copy[key] = withoutUndefinedKeys(entry);
    }
    return copy;
}
