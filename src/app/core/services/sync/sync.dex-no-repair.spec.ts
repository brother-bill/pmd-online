import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import type { PmdSaveBlob } from '@singularity/pmd-contracts';
import { DatabaseService, type PmdRosterEntry } from '../database/database.service';
import { repairDexNumbers, type DexNoCollections } from '../database/dex-no-repair';
import { SaveService } from '../save/save.service';
import { LAST_USER_HINT_KEY, PmdAuthService } from '../auth/pmd-auth.service';
import { startPmdAuth } from '../auth/pmd-auth.providers';
import { PAGE_RELOAD } from '../../../shared/lib/page/page-reload';
import { provideFakeAuthSession } from '../../../../testing/fake-auth-session';
import { provideFakePmdSave, type SaveApiRequest } from '../../../../testing/fake-pmd-save';
import type { PmdApiAnswer } from '../../../../testing/pmd-api-testing';
import { FakeDatabaseService } from './restore-db.testing';
import { UNCONFIRMED_KEY, noteUnconfirmed, readLastSynced, writeLastSynced } from './last-synced';
import { progressHash, saveContentHash } from './save-content';
import { writeSaveOwner } from './save-owner';
import { SyncService } from './sync.service';

/**
 * A save whose open gave a Pokémon its own dex number (`dex-no-repair.ts`),
 * over the real `SyncService` and `SaveService`: the mended number is sent,
 * a cloud copy that still holds the 0 is mended on its way in, and the repair
 * is never told to the player as progress the cloud has not received.
 */

const A = { id: 7, email: 'a@example.com' };
const SYNCED_AT = '2026-12-20T12:00:00.000Z';
const LATER = '2026-12-22T12:00:00.000Z';

const tranquill = (): PmdRosterEntry => ({
    id: 'tranquill',
    species: 'Tranquill',
    dexNo: 0,
    level: 24,
    xp: 9000,
    moves: ['Gust'],
    heldItem: null,
    partySlot: 0,
    isBossRecruit: false,
    recruitedAt: '2026-12-01T00:00:00.000Z',
});

describe('SyncService: a save whose dex numbers the open mended', () => {
    let db: FakeDatabaseService;
    let cloud: PmdSaveBlob | null;
    let puts: PmdSaveBlob[];

    function serve({ method, body }: SaveApiRequest): PmdApiAnswer {
        if (method === 'PUT') {
            const sent = body as PmdSaveBlob;
            puts.push(sent);
            cloud = sent;
            return { status: 200, body: { savedAt: sent.savedAt } };
        }
        return { status: 200, body: { blob: cloud } };
    }

    beforeEach(() => {
        localStorage.clear();
        sessionStorage.clear();
        cloud = null;
        puts = [];
        db = new FakeDatabaseService();
        TestBed.configureTestingModule({
            providers: [
                provideRouter([]),
                ...provideFakeAuthSession({ user: A, refreshStatus: 401 }),
                ...provideFakePmdSave(serve),
                { provide: PAGE_RELOAD, useValue: vi.fn() },
                { provide: DatabaseService, useValue: db },
            ],
        });
    });

    afterEach(() => {
        vi.restoreAllMocks();
        TestBed.resetTestingModule();
        localStorage.clear();
        sessionStorage.clear();
    });

    const save = () => TestBed.inject(SaveService);
    const sync = () => TestBed.inject(SyncService);
    const dexNo = async () => (await save().getRoster()).find(entry => entry.id === 'tranquill')?.dexNo;

    /** This device pushed the row with its 0, and has not been played since. */
    async function syncedWithZero(): Promise<void> {
        await save().updateProfile({ teamName: 'Team Gust', money: 5000, quizCompletedAt: '2026-11-01T10:00:00.000Z' });
        await db.store['pmdRoster'].insert({ ...tranquill() });
        const pushed = { ...(await sync().buildSaveBlob()), savedAt: SYNCED_AT };
        cloud = structuredClone(pushed);
        writeLastSynced({
            savedAt: SYNCED_AT,
            contentHash: saveContentHash(pushed),
            progressHash: progressHash(pushed),
            userId: A.id,
        });
        writeSaveOwner(A.id);
    }

    /** What `DatabaseService` runs as the save opens, before `ready`. */
    async function openRepair(): Promise<void> {
        const repair = await repairDexNumbers((await db.collections()) as unknown as DexNoCollections);
        expect(repair).toEqual({ rosterIds: ['tranquill'] });
        Object.assign(db, { levelCapRepair: () => null, dexNoRepair: () => repair });
    }

    /** Another device stored a save of its own since. */
    function anotherDevicePushed(): void {
        cloud = { ...cloud!, savedAt: LATER, profile: { ...cloud!.profile, money: 9000 } };
    }

    /** Signed in from boot (the last-user hint), the way the app starts. */
    function boot(): SyncService {
        localStorage.setItem(LAST_USER_HINT_KEY, JSON.stringify({ id: A.id }));
        TestBed.inject(PmdAuthService);
        TestBed.runInInjectionContext(startPmdAuth);
        return sync();
    }

    it('sends the mended number once, with nothing to ask', async () => {
        await syncedWithZero();
        await openRepair();

        expect(await boot().settled()).toBe(true);

        expect(puts).toHaveLength(1);
        expect(puts[0].roster[0]).toEqual({ ...tranquill(), dexNo: 520 });
    });

    it('is no unsent progress when another device’s save is newer', async () => {
        await syncedWithZero();
        await openRepair();
        anotherDevicePushed();

        const service = boot();
        await vi.waitFor(() => expect(service.conflict()).not.toBeNull());

        expect(service.conflict()?.unsentOnDevice).toBeUndefined();
    });

    it('still names real progress made before the open', async () => {
        await syncedWithZero();
        await save().updateProfile({ money: 5050 });
        await openRepair();
        anotherDevicePushed();

        const service = boot();
        await vi.waitFor(() => expect(service.conflict()).not.toBeNull());

        expect(service.conflict()?.unsentOnDevice).toBe(true);
    });

    it('is taken in at boot with no server too, and leaves an unconfirmed push noted', async () => {
        await syncedWithZero();
        noteUnconfirmed({ savedAt: LATER, contentHash: null, userId: A.id });
        const [before, noted] = [readLastSynced()!, localStorage.getItem(UNCONFIRMED_KEY)];
        await openRepair();

        sync().uploadRepairsAtOpen();

        const mended = progressHash(await sync().buildSaveBlob());
        await vi.waitFor(() => expect(readLastSynced()?.progressHash).toBe(mended));
        expect(readLastSynced()).toEqual({ ...before, progressHash: mended });
        expect(localStorage.getItem(UNCONFIRMED_KEY)).toBe(noted);
    });

    it('a cloud copy with the 0 is restored with the species’ own number', async () => {
        await syncedWithZero();
        const copy = structuredClone(cloud!);
        await sync().restoreFromServer(copy, A.id);
        expect(await dexNo()).toBe(520);
    });
});
