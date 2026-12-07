import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { PmdSaveBlobSchema, pmdXpForLevel } from '@singularity/pmd-contracts';
import type { PmdSaveBlob } from '@singularity/pmd-contracts';
import { DatabaseService, type PmdRosterEntry } from '../database/database.service';
import { repairLevelsOverCap, type LevelCapCollections, type LevelCapRepair } from '../database/level-cap-repair';
import { SaveService } from '../save/save.service';
import { LAST_USER_HINT_KEY, PmdAuthService } from '../auth/pmd-auth.service';
import { startPmdAuth } from '../auth/pmd-auth.providers';
import { PAGE_RELOAD } from '../../../shared/lib/page/page-reload';
import { MAX_LEVEL } from '../../../shared/types/pokemon';
import { provideFakeAuthSession, type FakeAuthServer } from '../../../../testing/fake-auth-session';
import { provideFakePmdSave, type SaveApiRequest } from '../../../../testing/fake-pmd-save';
import type { PmdApiAnswer } from '../../../../testing/pmd-api-testing';
import { FakeDatabaseService } from './restore-db.testing';
import { writeLastSynced } from './last-synced';
import { saveContentHash } from './save-content';
import { writeSaveOwner } from './save-owner';
import { SyncService } from './sync.service';

/**
 * A save holding a Pokémon above level 100 (Discord report, relayed by the
 * owner 2026-12-07: a Golden Seed at 100 went on raising the level). The
 * contract's roster row allows 1-100, so `buildSaveBlob` threw and the WHOLE
 * save stopped uploading, while the cloud kept the copy from before.
 *
 * The open mends it (`level-cap-repair.ts`, run by `DatabaseService` before
 * `ready`; that half is `database/level-cap-repair.spec.ts`). Pinned here,
 * over the real `SyncService` and `SaveService` on an in-memory database:
 * the mended save builds a valid blob, the boot reconcile pushes it rather
 * than restoring the older cloud copy, and `uploadRepairsAtOpen` marks it
 * dirty.
 */

const A = { id: 7, email: 'a@example.com' };

/** The cloud copy's stamp: this device's last push, before the seed. */
const SYNCED_AT = '2026-12-01T12:00:00.000Z';

interface SaveCall {
    method: string;
    body: PmdSaveBlob | null;
}

describe('SyncService: a save with a Pokémon above level 100', () => {
    let server: FakeAuthServer;
    let db: FakeDatabaseService;
    let cloud: PmdSaveBlob | null;
    let calls: SaveCall[];

    const puts = () => calls.filter(call => call.method === 'PUT');

    function serve({ method, url, body }: SaveApiRequest): PmdApiAnswer {
        if (!url.includes('/pmd/save')) return { status: 200, body: {} };
        calls.push({ method, body: method === 'PUT' ? (body as PmdSaveBlob) : null });
        if (method === 'GET') return { status: 200, body: { blob: cloud } };
        cloud = body as PmdSaveBlob;
        return { status: 200, body: { savedAt: cloud.savedAt } };
    }

    beforeEach(() => {
        localStorage.clear();
        sessionStorage.clear();
        server = { user: A, refreshStatus: 401 };
        cloud = null;
        calls = [];
        db = new FakeDatabaseService();
        TestBed.configureTestingModule({
            providers: [
                provideRouter([]),
                ...provideFakeAuthSession(server),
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

    const hero = (level: number): PmdRosterEntry => ({
        id: 'hero',
        species: 'Tentacool',
        dexNo: 72,
        level,
        xp: pmdXpForLevel(level),
        moves: ['Hydro Pump', 'Sludge Bomb', 'Wrap', 'Barrier'],
        heldItem: 'power_band',
        partySlot: 0,
        isBossRecruit: false,
        recruitedAt: '2026-11-01T00:00:00.000Z',
        iq: 120,
        statBoosts: { atk: 4 },
    });

    /**
     * This device's story: it pushed the hero at 98 (the cloud copy, and the
     * stamp naming it), then a Golden Seed at 100 wrote 105 and every upload
     * since failed.
     */
    async function inflatedSave(): Promise<void> {
        await save().updateProfile({ teamName: 'Team Seed', quizCompletedAt: '2026-11-01T10:00:00.000Z' });
        await db.store['pmdRoster'].insert({ ...hero(98) });
        const pushed = PmdSaveBlobSchema.parse({ ...(await sync().buildSaveBlob()), savedAt: SYNCED_AT });
        cloud = JSON.parse(JSON.stringify(pushed)) as PmdSaveBlob;
        writeLastSynced({ savedAt: SYNCED_AT, contentHash: saveContentHash(pushed), userId: A.id });
        writeSaveOwner(A.id);
        const row = await db.store['pmdRoster'].findOne('hero').exec();
        await row!.incrementalPatch({ level: 105, xp: pmdXpForLevel(105) });
    }

    /** What `DatabaseService` runs as the save opens, before `ready`. */
    async function openRepair(): Promise<LevelCapRepair> {
        const repair = await repairLevelsOverCap((await db.collections()) as unknown as LevelCapCollections);
        Object.assign(db, { levelCapRepair: () => repair });
        return repair;
    }

    /** Signed in from boot (the last-user hint), the way the app starts. */
    function boot(): SyncService {
        localStorage.setItem(LAST_USER_HINT_KEY, JSON.stringify({ id: A.id }));
        TestBed.inject(PmdAuthService);
        TestBed.runInInjectionContext(startPmdAuth);
        return sync();
    }

    it('cannot build a blob before the repair: one row over 100 fails the contract', async () => {
        await inflatedSave();
        await expect(sync().buildSaveBlob()).rejects.toThrow();
    });

    it('is mended at open, builds a valid blob, and the boot reconcile pushes it over the older cloud copy', async () => {
        await inflatedSave();
        expect(await openRepair()).toEqual({ roster: 1, pitCopies: 0 });

        const mended = (await save().getRoster()).find(entry => entry.id === 'hero')!;
        expect(mended).toEqual({ ...hero(98), level: MAX_LEVEL, xp: pmdXpForLevel(MAX_LEVEL) });
        const blob = await sync().buildSaveBlob();
        expect(PmdSaveBlobSchema.safeParse(blob).success).toBe(true);

        const service = boot();
        expect(await service.settled(), 'nothing to ask: this device played since its last push').toBe(true);

        expect(puts()).toHaveLength(1);
        const sent = puts()[0].body!;
        expect(PmdSaveBlobSchema.safeParse(sent).success).toBe(true);
        expect(sent.roster.find(entry => entry.id === 'hero')).toEqual(
            expect.objectContaining({ level: MAX_LEVEL, xp: pmdXpForLevel(MAX_LEVEL), heldItem: 'power_band', iq: 120 }),
        );
        // The older cloud copy (the hero at 98) never replaced the local save.
        expect((await save().getRoster()).find(entry => entry.id === 'hero')?.level).toBe(MAX_LEVEL);
    });

    it('uploadRepairsAtOpen marks a mended save dirty, and an untouched one not', async () => {
        await inflatedSave();
        await openRepair();
        const service = sync();
        const dirty = vi.spyOn(service, 'markDirty').mockImplementation(() => undefined);

        service.uploadRepairsAtOpen();
        await vi.waitFor(() => expect(dirty).toHaveBeenCalledTimes(1));

        dirty.mockClear();
        await openRepair();
        service.uploadRepairsAtOpen();
        await db.ready;
        await Promise.resolve();
        expect(dirty, 'the second pass found nothing over the cap').not.toHaveBeenCalled();
    });
});
