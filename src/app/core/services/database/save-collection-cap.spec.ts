import { describe, expect, it } from 'vitest';
import type { RxCollectionCreator } from 'rxdb';
import { RETIRED_SAVE_COLLECTIONS } from './database.schema';
import { saveCollections, saveStorageVersions } from './database.service';

/**
 * The save's collection cap (doc 74 §4.4, §7.3).
 *
 * rxdb 17's free tier opens at most 13 collections in a page, counted across
 * every database (`OPEN_COLLECTIONS`, doc 74 §1), and a 14th is COL23 for
 * every player. Doc 74 took the save from fifteen to ten by making the six
 * local-only collections kinds of one `pmdLocal`. The rule that came with it:
 * a new local-only record is a new `pmdLocal` kind, never a new collection,
 * and a retired name is never registered again, because the fold would
 * treat a collection by that name as a pre-merge one and fold it into
 * `pmdLocal` on its first open. `database.fold-round-trip.spec.ts` measures
 * the cap during a real open.
 */

const CAP = 13;
const DOC = 'docs/design/74-save-collection-merge.md §4.4';

describe('the save opens at most 13 collections, none of them a retired name', () => {
    const names = Object.keys(saveCollections());

    it(`saveCollections() has at most ${CAP} (rxdb 17's free tier; ${DOC})`, () => {
        expect(
            names.length,
            `${names.length} save collections: rxdb 17 opens ${CAP}. A local-only record is a pmdLocal kind, not a collection (${DOC}).`,
        ).toBeLessThanOrEqual(CAP);
    });

    it(`reuses no name in RETIRED_SAVE_COLLECTIONS (${DOC})`, () => {
        const reused = names.filter(name => RETIRED_SAVE_COLLECTIONS.some(retired => retired.name === name));
        expect(reused, `retired names are permanent: the fold would fold a collection named so into pmdLocal (${DOC})`).toEqual([]);
    });

    it('serves every retired name above any version it was stored at, so the fold\'s removal deletes its databases', () => {
        // `retireMigratedStorage` deletes an instance's IndexedDB database
        // when its version is below the one listed here: a retired name's
        // every stored version, as an old version is after a migration.
        const versions = saveStorageVersions(saveCollections() as unknown as Record<string, RxCollectionCreator>);
        for (const { name } of RETIRED_SAVE_COLLECTIONS) expect(versions[name], name).toBe(Number.POSITIVE_INFINITY);
        for (const [name, creator] of Object.entries(saveCollections())) expect(versions[name], name).toBe(creator.schema.version);
    });
});
