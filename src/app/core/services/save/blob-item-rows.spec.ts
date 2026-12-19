import { TestBed } from '@angular/core/testing';
import type { PmdSaveBlob } from '@singularity/pmd-contracts';
import { SaveService } from './save.service';
import { withUniqueItemRows } from './blob-item-rows';
import { DatabaseService } from '../database/database.service';
import { FakeCollection, fakeDatabaseService } from '../database/database.testing';

/**
 * Sentry PMD-ONLINE-8G (2026-12-18): a cloud blob with two `big_apple` bag
 * rows threw RxDB's CONFLICT halfway through `importBlob`, after the save
 * was wiped, and every retry did it again. A duplicated row is merged before
 * anything is touched, and none of its copies is lost.
 */
describe('withUniqueItemRows', () => {
    const PROFILE = { id: 'main', rankPoints: 0, money: 0, storyFlags: {}, updatedAt: '' };

    function blob(bag: PmdSaveBlob['bag'], storage: PmdSaveBlob['storage'] = []): PmdSaveBlob {
        return {
            profile: { ...PROFILE, teamName: 'Fixture team' },
            roster: [],
            bag,
            storage,
            progress: { id: 'main', highestUnlockedIndex: 1, clearedIds: [], updatedAt: '' },
            missions: [],
            savedAt: '2026-12-18T00:00:00.000Z', schemaVersion: 2,
        } as unknown as PmdSaveBlob;
    }

    it('returns a blob with no duplicate as it was', () => {
        const input = blob([{ itemId: 'big_apple', qty: 2 }, { itemId: 'oran_berry', qty: 3 }]);
        const { blob: out, merged } = withUniqueItemRows(input);
        expect(out).toBe(input);
        expect(merged).toEqual([]);
    });

    it("sums a duplicated bag item's rows into one, in the first row's place", () => {
        const { blob: out, merged } = withUniqueItemRows(blob([
            { itemId: 'big_apple', qty: 2 },
            { itemId: 'oran_berry', qty: 3 },
            { itemId: 'big_apple', qty: 98 },
            { itemId: 'big_apple', qty: 5 },
        ]));
        // Unclamped: a bag row is a count, its 99-copy stacks are derived.
        expect(out.bag).toEqual([{ itemId: 'big_apple', qty: 105 }, { itemId: 'oran_berry', qty: 3 }]);
        expect(merged).toEqual(['big_apple']);
    });

    it("sums a duplicated storage item's free and locked copies and keeps every receipt", () => {
        const { blob: out, merged } = withUniqueItemRows(blob([], [
            { itemId: 'wood', qty: 10, collapseReceipts: { a: true } },
            { itemId: 'wood', qty: 0, lockedQty: 4, collapseReceipts: { b: true } },
        ]));
        expect(out.storage).toEqual([{ itemId: 'wood', qty: 10, lockedQty: 4, collapseReceipts: { a: true, b: true } }]);
        expect(out.bag).toEqual([]);
        expect(merged).toEqual(['wood']);
    });

    describe('in importBlob', () => {
        function harness() {
            const db = fakeDatabaseService({
                profile: [PROFILE],
                bag: [{ itemId: 'oran_berry', qty: 1 }],
                storage: [{ itemId: 'wood', qty: 1 }],
            });
            const collections = { ...db.collections, pmdProgress: new FakeCollection('id', []) };
            const service = {
                ...db.service,
                collections: async () => collections,
                optionalCollection: async (name: string) =>
                    (collections as Record<string, unknown>)[name] ?? null,
            };
            Object.setPrototypeOf(service, DatabaseService.prototype);
            TestBed.resetTestingModule();
            TestBed.configureTestingModule({
                providers: [SaveService, { provide: DatabaseService, useValue: service }],
            });
            return { save: TestBed.inject(SaveService), collections };
        }

        it('imports a blob with two big_apple rows as one row holding both counts', async () => {
            const { save, collections } = harness();
            await save.importBlob(blob(
                [{ itemId: 'big_apple', qty: 2 }, { itemId: 'gravelerock', qty: 7 }, { itemId: 'big_apple', qty: 3 }],
                [{ itemId: 'apple', qty: 4 }],
            ));
            expect(await save.getBag()).toEqual([
                { itemId: 'big_apple', qty: 5, stickyQty: 0 },
                { itemId: 'gravelerock', qty: 7, stickyQty: 0 },
            ]);
            // The rest of the save was restored past the merged row.
            expect(await save.getStorage()).toEqual([{ itemId: 'apple', qty: 4, lockedQty: 0 }]);
            expect(collections.pmdProgress.rows).toHaveLength(1);
        });
    });
});
