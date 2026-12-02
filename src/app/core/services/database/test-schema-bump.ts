import type { RxCollectionCreator } from 'rxdb';

/**
 * The window property an e2e page sets before the app boots
 * (`page.addInitScript`) to open one collection a schema version higher than
 * this build's, with an identity strategy for the step. That page then
 * migrates the save exactly as the next deploy that bumps that collection
 * will, in a browser beside a page still on today's version
 * (`e2e/tests/save-schema-bump-two-tabs.spec.ts`).
 *
 * Read only where `environment.debugHooks` is on (the e2e build), which
 * `environment.spec.ts` pins off for every shipped build.
 */
export const TEST_SCHEMA_BUMP_GLOBAL = '__pmdTestSchemaBump';

/**
 * `collections`, with the one named `bump` a version higher. Unchanged when
 * `bump` is not a string naming one of them.
 */
export function withTestSchemaBump<C extends Record<string, RxCollectionCreator>>(collections: C, bump: unknown): C {
    if (typeof bump !== 'string' || !Object.hasOwn(collections, bump)) return collections;
    const creator = collections[bump];
    const version = creator.schema.version + 1;
    return {
        ...collections,
        [bump]: {
            ...creator,
            schema: { ...creator.schema, version },
            migrationStrategies: { ...creator.migrationStrategies, [version]: (doc: unknown) => doc },
        },
    };
}
