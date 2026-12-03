import { closeSingletonDb, openSingletonDb } from './singleton-conflict.testing';
import { storedDocOnConflict } from './stored-doc-on-conflict';

/**
 * The helper against RxDB's OWN conflict (memory storage, the save's own
 * collections), so a change in where RxDB puts `documentInDb` fails here
 * rather than in production. The callers' specs: `profile-create-conflict`,
 * `town-records-create-conflict`, `progress-create-conflict`, and the
 * install row's in `install-id.service.spec.ts`.
 */
afterEach(closeSingletonDb);

async function conflictOf(insert: () => Promise<unknown>): Promise<unknown> {
    try {
        await insert();
    } catch (error) {
        return error;
    }
    throw new Error('the insert did not conflict');
}

describe('storedDocOnConflict', () => {
    it('a CONFLICT on a singleton insert: the stored document, without storage fields', async () => {
        const { collections } = await openSingletonDb();
        const stored = { id: 'main', highestUnlockedIndex: 4, clearedIds: ['a'], updatedAt: '2026-12-03T00:00:00.000Z' };
        await collections.pmdProgress.insert(stored);
        const error = await conflictOf(() => collections.pmdProgress.insert({ ...stored, highestUnlockedIndex: 1, clearedIds: [] }));

        expect((error as { code?: string }).code).toBe('CONFLICT');
        expect(storedDocOnConflict(error, 'main')).toEqual(stored);
    });

    it('a conflict over another id is not this singleton', async () => {
        const { collections } = await openSingletonDb();
        const stored = { id: 'main', highestUnlockedIndex: 4, clearedIds: [], updatedAt: '2026-12-03T00:00:00.000Z' };
        await collections.pmdProgress.insert(stored);
        const error = await conflictOf(() => collections.pmdProgress.insert(stored));
        expect(storedDocOnConflict(error, 'other')).toBeNull();
    });

    it('a deleted stored revision, or any other error, is null', () => {
        const deleted = { code: 'CONFLICT', parameters: { writeError: { documentInDb: { id: 'main', _deleted: true } } } };
        expect(storedDocOnConflict(deleted, 'main')).toBeNull();
        expect(storedDocOnConflict(new Error('QuotaExceededError'), 'main')).toBeNull();
        expect(storedDocOnConflict({ code: 'CONFLICT' }, 'main')).toBeNull();
        expect(storedDocOnConflict(null, 'main')).toBeNull();
    });
});
