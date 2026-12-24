import { TestBed } from '@angular/core/testing';
import { NEVER } from 'rxjs';
import { SAVE_SCHEMA_VERSION } from '@singularity/pmd-contracts';
import type { PmdSaveBlob } from '@singularity/pmd-contracts';
import { DatabaseService } from '../database/database.service';
import { SaveService, type ImportBlobResult } from '../save/save.service';
import { PmdAuthService } from '../auth/pmd-auth.service';
import { PAGE_RELOAD } from '../../../shared/lib/page/page-reload';
import { SyncService } from './sync.service';
import { readLastSynced, writeLastSynced } from './last-synced';
import { readPendingRestore, readSaveOwner, writeSaveOwner } from './save-owner';
import { answerPmdApiAsSent } from '../../../../testing/pmd-api-testing';

/**
 * Load save file (Settings → Save slots, ticket 5418), as the sync sees it:
 * a signed-in player's load is a restore like a cloud one, marked pending
 * before the import and the account's after it, so a load cut short is never
 * pushed; a guest's is just imported. Neither touches the sync stamp, which
 * is what makes the reconcile after the reload push the loaded save.
 */

const STAMP = '2026-12-01T10:00:00.000Z';

const FILE = {
    profile: { id: 'profile', teamName: 'Team Ember', money: 0, rankPoints: 0, storyFlags: {}, updatedAt: STAMP },
    roster: [],
    bag: [],
    storage: [],
    progress: { id: 'main', highestUnlockedIndex: 1, clearedIds: [], updatedAt: STAMP },
    missions: [],
    savedAt: STAMP,
    schemaVersion: SAVE_SCHEMA_VERSION,
} as unknown as PmdSaveBlob;

describe('SyncService.importSaveFile', () => {
    let importBlob: ReturnType<typeof vi.fn<(blob: PmdSaveBlob) => Promise<ImportBlobResult>>>;
    /** The pending marker and owner as `importBlob` found them. */
    let duringImport: { pending: unknown; owner: number | null } | null;

    function make(userId: number | null): SyncService {
        TestBed.configureTestingModule({
            providers: [
                answerPmdApiAsSent(() => ({ status: 200, body: { blob: null } })),
                { provide: PAGE_RELOAD, useValue: vi.fn() },
                { provide: SaveService, useValue: { importBlob } },
                { provide: DatabaseService, useValue: { recreated: () => false, dexNoRepair: () => null } },
                {
                    provide: PmdAuthService,
                    useValue: {
                        isSignedIn: () => userId !== null,
                        user: () => (userId === null ? null : { id: userId }),
                        // Never ready: the boot reconcile the constructor starts
                        // is not this spec's subject.
                        sessionReady: new Promise<void>(() => undefined),
                        sessionStarted$: NEVER,
                        sessionChangedElsewhere$: NEVER,
                        signedOut$: NEVER,
                        accountChangedElsewhere$: NEVER,
                        signedOutOnPurpose: () => false,
                        whenSettled: async () => undefined,
                        renewSession: async () => false,
                    },
                },
            ],
        });
        return TestBed.inject(SyncService);
    }

    beforeEach(() => {
        duringImport = null;
        importBlob = vi.fn((_blob: PmdSaveBlob) => {
            duringImport = { pending: readPendingRestore(), owner: readSaveOwner() };
            return Promise.resolve({ recipesKept: 0, playtimeRaised: false, runsKept: 0 });
        });
    });

    afterEach(() => TestBed.resetTestingModule());

    it('marks a signed-in load pending during the import, and the account\'s once it lands', async () => {
        writeSaveOwner(7);
        const stamp = { savedAt: STAMP, contentHash: 'h', userId: 7 };
        writeLastSynced(stamp);
        await make(7).importSaveFile(FILE);

        expect(importBlob).toHaveBeenCalledWith(FILE);
        expect(duringImport?.pending).toEqual({ userId: 7, from: 7 });
        expect(readPendingRestore()).toBeNull();
        expect(readSaveOwner()).toBe(7);
        // Untouched: the reconcile after the reload sees the save changed and pushes it.
        expect(readLastSynced()).toEqual(stamp);
    });

    it('leaves a load that threw pending, so it is never pushed and the next reconcile restores the account\'s save', async () => {
        writeSaveOwner(7);
        importBlob.mockRejectedValue(new Error('quota'));
        await expect(make(7).importSaveFile(FILE)).rejects.toThrow('quota');
        expect(readPendingRestore()).toEqual({ userId: 7, from: 7 });
    });

    it('imports a guest\'s file with no marker, and leaves an earlier owner as it was', async () => {
        writeSaveOwner(3);
        await make(null).importSaveFile(FILE);
        expect(duringImport).toEqual({ pending: null, owner: 3 });
        expect(readPendingRestore()).toBeNull();
        expect(readSaveOwner()).toBe(3);
    });
});
