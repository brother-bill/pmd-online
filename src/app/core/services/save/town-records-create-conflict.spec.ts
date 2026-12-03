import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { TranslationService } from '@singularity/ngx-utils';
import { DatabaseService, type PmdTownRecords } from '../database/database.service';
import { closeSingletonDb, openSingletonDb, staleFind } from '../database/singleton-conflict.testing';
import { PmdAuthService } from '../auth/pmd-auth.service';
import { SyncService } from '../sync/sync.service';
import { SaveService } from './save.service';

/**
 * PMD-ONLINE-4J's twin on the town records: `readOrCreateTownRecords` is the
 * same queued find-or-insert as the profile's (PMD-ONLINE-4A,
 * `profile-create-conflict.spec.ts`), and its queue serializes this tab's
 * writers only. A `findOne('main')` that misses a live `main` (another tab's
 * first-use insert, a stale collection cache) takes RxDB's CONFLICT on the
 * insert; `storedDocOnConflict` hands back the stored document instead.
 *
 * Measured: with the catch in `readOrCreateTownRecords` removed, the first
 * two tests fail with `RxError (CONFLICT)`.
 */
const OTHER_TAB: PmdTownRecords = {
    id: 'main',
    pendingRegistrations: [],
    pendingAcquisitions: [],
    pendingReleases: [],
    pendingRunReports: [],
    pendingPrizes: [],
    collectedIds: ['other-tab-prize'],
    attestation: null,
    chatOptIn: true,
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
    return { save: TestBed.inject(SaveService), records: collections.pmdTownRecords };
}

afterEach(closeSingletonDb);

describe('SaveService town-records find-or-create against a writer outside its queue', () => {
    it('another tab inserts main between the miss and the insert: the stored records are returned', async () => {
        const { save, records } = await harness();
        // getTownRecords' read and the queued re-read both miss; the other
        // tab's insert lands after them.
        let misses = 0;
        staleFind(records, () => misses < 2, async () => {
            if (++misses === 2) await records.insert(OTHER_TAB);
        });

        const town = await save.getTownRecords();

        expect(town).toEqual(OTHER_TAB);
        expect(Object.keys(town).some(key => key.startsWith('_'))).toBe(false);
    });

    it('a find that keeps missing a live main: reads and writes still land on the stored one', async () => {
        const { save, records } = await harness();
        await records.insert(OTHER_TAB);
        let stale = true;
        staleFind(records, () => stale);

        expect(await save.getTownRecords()).toEqual(OTHER_TAB);
        await save.updateTownRecords({ mutedPeers: ['peer-a'] });

        stale = false;
        const stored = (await records.findOne('main').exec())?.toJSON() as PmdTownRecords;
        expect(stored).toMatchObject({ collectedIds: ['other-tab-prize'], chatOptIn: true, mutedPeers: ['peer-a'] });
    });

    it('a fresh save with nobody else writing still creates empty records', async () => {
        const { save, records } = await harness();
        expect(await save.getTownRecords()).toMatchObject({ id: 'main', collectedIds: [], pendingPrizes: [] });
        expect((await records.findOne('main').exec())?.toJSON()).toMatchObject({ id: 'main', collectedIds: [] });
    });

    it('an insert that fails for any other reason still fails', async () => {
        const { save, records } = await harness();
        vi.spyOn(records, 'insert').mockRejectedValue(new Error('QuotaExceededError'));
        await expect(save.getTownRecords()).rejects.toThrow('QuotaExceededError');
    });
});
