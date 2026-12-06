import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { TranslationService } from '@singularity/ngx-utils';
import { DatabaseService, type PmdProfile } from '../database/database.service';
import { closeSingletonDb, openSingletonDb, staleFind } from '../database/singleton-conflict.testing';
import { PmdAuthService } from '../auth/pmd-auth.service';
import { SyncService } from '../sync/sync.service';
import { SaveService } from './save.service';

/**
 * PMD-ONLINE-4A: `RxError (CONFLICT)` from `readOrCreateProfile`'s insert,
 * eight times in six seconds from one browser, each a Play whose tutorial
 * skip grant read the profile first (`TutorialSkipGrantService.settle`, since
 * withdrawn: owner 2026-12-04).
 *
 * The find-or-insert is queued, but the queue serializes ONE tab's writers.
 * `findOne('main')` can miss while storage holds a live `main`: another tab's
 * first-use insert lands between the find and the insert, or this
 * collection's cache still holds the revision a wipe deleted. Either way the
 * insert takes a 409, and with a cache that stays stale it takes it on every
 * call. Real RxDB here (memory storage, the save's own collections), so the
 * CONFLICT is RxDB's own, `documentInDb` and all (`singleton-conflict.testing.ts`;
 * the town records' and progress' twins are PMD-ONLINE-4J).
 *
 * Measured: with the catch in `readOrCreateProfile` removed (#2217), the first two
 * tests fail with that `RxError (CONFLICT)`.
 */
const OTHER_TAB: PmdProfile = {
    id: 'main',
    teamName: 'Team Other Tab',
    quizCompletedAt: '2026-12-03T17:50:00.000Z',
    quizNature: 'brave',
    money: 40,
    rankPoints: 12,
    storyFlags: { 'tutorial-skipped': true },
    updatedAt: '2026-12-03T17:50:00.000Z',
};

async function harness() {
    const { db, collections } = await openSingletonDb();
    TestBed.resetTestingModule();
    TestBed.configureTestingModule({ providers: [
        { provide: DatabaseService, useValue: db },
        { provide: PmdAuthService, useValue: { accountVersion: 0, isSignedIn: signal(false) } },
        { provide: SyncService, useValue: { markDirty: vi.fn() } },
        { provide: TranslationService, useValue: { instant: (key: string) => key } },
    ] });
    return { save: TestBed.inject(SaveService), profiles: collections.pmdProfile };
}

afterEach(closeSingletonDb);

describe('SaveService profile find-or-create against a writer outside its queue', () => {
    it('another tab inserts main between the miss and the insert: the stored profile is returned', async () => {
        const { save, profiles } = await harness();
        // Both of this tab's reads miss (getProfile's, then the queued
        // re-read), and the other tab's first-use insert lands after them.
        let misses = 0;
        staleFind(profiles, () => misses < 2, async () => {
            if (++misses === 2) await profiles.insert(OTHER_TAB);
        });

        const profile = await save.getProfile();

        expect(profile).toEqual(OTHER_TAB);
        expect(Object.keys(profile).some(key => key.startsWith('_'))).toBe(false);
    });

    it('a find that keeps missing a live main: every read and write still lands on the stored one', async () => {
        const { save, profiles } = await harness();
        await profiles.insert(OTHER_TAB);
        let stale = true;
        staleFind(profiles, () => stale);

        // Each Play retries the grant: none of them may fail.
        expect(await save.getProfile()).toEqual(OTHER_TAB);
        expect(await save.getProfile()).toEqual(OTHER_TAB);
        // The grant's last write (claimStoryReward) is a profile mutation.
        await save.updateProfile({ money: 140 });
        await save.setStoryFlag('tutorial-skip-granted');

        stale = false;
        const stored = (await profiles.findOne('main').exec())?.toJSON() as PmdProfile;
        expect(stored).toMatchObject({
            teamName: 'Team Other Tab', quizNature: 'brave', money: 140, rankPoints: 12,
            storyFlags: { 'tutorial-skipped': true, 'tutorial-skip-granted': true },
        });
    });

    it('a fresh save with nobody else writing still creates the default profile', async () => {
        const { save, profiles } = await harness();
        const created = await save.getProfile();
        expect(created).toMatchObject({ id: 'main', money: 0, rankPoints: 0, storyFlags: {} });
        expect((await profiles.findOne('main').exec())?.toJSON()).toMatchObject({ id: 'main', money: 0 });
    });

    it('an insert that fails for any other reason still fails', async () => {
        const { save, profiles } = await harness();
        vi.spyOn(profiles, 'insert').mockRejectedValue(new Error('QuotaExceededError'));
        await expect(save.getProfile()).rejects.toThrow('QuotaExceededError');
    });
});
