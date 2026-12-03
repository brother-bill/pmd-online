import type { PmdProgress } from './database.service';
import { closeSingletonDb, openSingletonDb, staleFind } from './singleton-conflict.testing';

/**
 * PMD-ONLINE-4J: `RxError (CONFLICT)` from `DatabaseService.getProgress`'s
 * insert, reported from `story-director/moment` (release 2026.12.03+5a730f0).
 * The same miss as the profile's (PMD-ONLINE-4A): `findOne('main')` answers
 * null while storage holds a live `main`, because another tab's first-use
 * insert landed, a stale collection cache hides it, or (getProgress is not
 * queued) another caller in this tab inserted first. The CONFLICT names the
 * stored doc and `storedDocOnConflict` returns it.
 *
 * Measured: with the catch in `getProgress` removed, the first three tests
 * fail with `RxError (CONFLICT)`.
 */
const OTHER_TAB: PmdProgress = {
    id: 'main',
    highestUnlockedIndex: 3,
    clearedIds: ['tiny-woods'],
    unlockedIds: ['tiny-woods', 'thunderwave-cave'],
    updatedAt: '2026-12-03T17:50:00.000Z',
};

afterEach(closeSingletonDb);

describe('DatabaseService.getProgress against a writer it cannot see', () => {
    it('another tab inserts main between the miss and the insert: the stored progress is returned', async () => {
        const { db, collections } = await openSingletonDb();
        let misses = 0;
        staleFind(collections.pmdProgress, () => misses < 1, async () => {
            if (++misses === 1) await collections.pmdProgress.insert(OTHER_TAB);
        });

        const progress = await db.getProgress();

        expect(progress).toEqual(OTHER_TAB);
        expect(Object.keys(progress).some(key => key.startsWith('_'))).toBe(false);
    });

    it('a find that keeps missing a live main: every read returns the stored one, and the write lands on it', async () => {
        const { db, collections } = await openSingletonDb();
        await collections.pmdProgress.insert(OTHER_TAB);
        let stale = true;
        staleFind(collections.pmdProgress, () => stale);

        expect(await db.getProgress()).toEqual(OTHER_TAB);
        expect(await db.getProgress()).toEqual(OTHER_TAB);
        await db.markDungeonCleared(2, 'thunderwave-cave');

        stale = false;
        const stored = (await collections.pmdProgress.findOne('main').exec())?.toJSON() as PmdProgress;
        expect(stored.clearedIds).toEqual(expect.arrayContaining(['tiny-woods', 'thunderwave-cave']));
    });

    it('two callers on a fresh save both miss: one insert, the same doc for both', async () => {
        const { db, collections } = await openSingletonDb();
        const [a, b] = await Promise.all([db.getProgress(), db.getProgress()]);
        expect(a).toMatchObject({ id: 'main', highestUnlockedIndex: 1, clearedIds: [] });
        expect(b).toMatchObject({ id: 'main', highestUnlockedIndex: 1, clearedIds: [] });
        expect(await collections.pmdProgress.count().exec()).toBe(1);
    });

    it('a fresh save with nobody else writing still creates the default doc', async () => {
        const { db, collections } = await openSingletonDb();
        expect(await db.getProgress()).toMatchObject({ id: 'main', highestUnlockedIndex: 1, clearedIds: [] });
        expect((await collections.pmdProgress.findOne('main').exec())?.toJSON()).toMatchObject({ id: 'main' });
    });

    it('an insert that fails for any other reason still fails', async () => {
        const { db, collections } = await openSingletonDb();
        vi.spyOn(collections.pmdProgress, 'insert').mockRejectedValue(new Error('QuotaExceededError'));
        await expect(db.getProgress()).rejects.toThrow('QuotaExceededError');
    });
});
