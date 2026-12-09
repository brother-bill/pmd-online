import { TestBed } from '@angular/core/testing';
import { createRxDatabase, type RxDatabase } from 'rxdb';
import { CrashReportService } from '../../../../core/services/crash-report/crash-report.service';
import { DatabaseService, saveCollections, type PmdProfile } from '../../../../core/services/database/database.service';
import { saveTestStorage, uniqueDbName } from '../../../../core/services/database/save-database.testing';
import { SaveService } from '../../../../core/services/save/save.service';
import { QUICK_SLOTS_SETTING, emptyQuickSlots } from '../../lib/quick-slots/quick-slots';
import { QuickSlotsService } from './quick-slots.service';

/**
 * The quick-slot store over the real `SaveService` and a real RxDB profile
 * collection (the app's schema, validated as the app validates it): what
 * `assign` / `clear` write is a string in `profile.settings`, beside the
 * keys already there, and `load()` reads it back in a fresh service.
 */
describe('QuickSlotsService', () => {
    let db: RxDatabase;

    async function setup() {
        db = await createRxDatabase({ name: uniqueDbName('quick-slots'), storage: saveTestStorage() });
        const { pmdProfile } = await db.addCollections({ pmdProfile: saveCollections({ info: () => undefined }).pmdProfile });
        TestBed.configureTestingModule({
            providers: [{ provide: DatabaseService, useValue: { collections: async () => ({ pmdProfile }) } }],
        });
        const save = TestBed.inject(SaveService);
        /** A new service on the same save: what the next session (or the next dungeon) starts from. */
        const fresh = () => TestBed.runInInjectionContext(() => new QuickSlotsService());
        const settings = async () => (await save.getProfile()).settings ?? {};
        return { save, service: TestBed.inject(QuickSlotsService), fresh, settings };
    }

    afterEach(async () => {
        TestBed.resetTestingModule();
        vi.restoreAllMocks();
        await db?.close();
    });

    it('starts empty, and loads a save with no slots as empty', async () => {
        const { service } = await setup();
        expect(service.slots()).toEqual(emptyQuickSlots());
        expect(await service.load()).toEqual(emptyQuickSlots());
        expect(service.slots()).toEqual(emptyQuickSlots());
    });

    it('writes an assignment into profile.settings beside the other keys, and a fresh service loads it back', async () => {
        const { save, service, fresh, settings } = await setup();
        await save.updateProfile({ settings: { volume: 0.5, townLook: 'hero' } });

        await service.assign(0, 'oran_berry');
        await service.assign(3, 'blast_seed');

        expect(await settings()).toEqual({
            volume: 0.5,
            townLook: 'hero',
            [QUICK_SLOTS_SETTING]: 'oran_berry,,,blast_seed,,,,',
        });
        const next = fresh();
        expect(next.slots()).toEqual(emptyQuickSlots());
        await next.load();
        expect(next.slots()).toEqual(['oran_berry', null, null, 'blast_seed', null, null, null, null]);
    });

    it('updates the signal before the write lands', async () => {
        const { service, settings } = await setup();
        const written = service.assign(2, 'oran_berry');
        expect(service.slots()[2]).toBe('oran_berry');
        await written;
        expect((await settings())[QUICK_SLOTS_SETTING]).toBe(',,oran_berry,,,,,');
    });

    it('moves an item assigned to a second slot, and clears a slot', async () => {
        const { service, fresh } = await setup();
        await service.assign(0, 'oran_berry');
        await service.assign(1, 'blast_seed');
        await service.assign(5, 'oran_berry');
        expect(service.slots()).toEqual([null, 'blast_seed', null, null, null, 'oran_berry', null, null]);
        await service.clear(1);
        expect(service.slots()).toEqual([null, null, null, null, null, 'oran_berry', null, null]);
        const next = fresh();
        expect(await next.load()).toEqual([null, null, null, null, null, 'oran_berry', null, null]);
    });

    it('edits made without awaiting land in order', async () => {
        const { service, fresh } = await setup();
        void service.assign(0, 'oran_berry');
        void service.assign(1, 'blast_seed');
        await service.clear(0);
        expect(service.slots()).toEqual([null, 'blast_seed', null, null, null, null, null, null]);
        expect(await fresh().load()).toEqual([null, 'blast_seed', null, null, null, null, null, null]);
    });

    it('an edit applies to what the save holds, so a session that never loaded keeps the stored slots', async () => {
        const { save, service, settings } = await setup();
        await save.updateProfile({ settings: { [QUICK_SLOTS_SETTING]: 'oran_berry,,,,,,,' } });
        await service.assign(4, 'blast_seed');
        expect((await settings())[QUICK_SLOTS_SETTING]).toBe('oran_berry,,,,blast_seed,,,');
        expect(service.slots()).toEqual(['oran_berry', null, null, null, 'blast_seed', null, null, null]);
    });

    it('picks up a write from elsewhere (a cloud restore) on the next load', async () => {
        const { save, service } = await setup();
        await service.assign(0, 'oran_berry');
        // Another writer (a cloud restore, another tab) changes the stored slots.
        await save.mutateProfile((current: PmdProfile) => ({
            patch: { settings: { ...current.settings, [QUICK_SLOTS_SETTING]: ',,,,,,,iron_thorn' } },
            result: null,
        }));
        expect(service.slots()[0]).toBe('oran_berry');
        expect(await service.load()).toEqual([null, null, null, null, null, null, null, 'iron_thorn']);
    });

    it('reads a garbled stored value as empty slots', async () => {
        const { save, service } = await setup();
        await save.updateProfile({ settings: { [QUICK_SLOTS_SETTING]: 'oran_berry,not_an_item' } });
        expect(await service.load()).toEqual(emptyQuickSlots());
    });

    it('a failed write is reported, never rejected, and the slot stays as the player set it', async () => {
        const { save, service } = await setup();
        const reported = vi.fn();
        vi.spyOn(TestBed.inject(CrashReportService), 'reportRejection').mockReturnValue(reported);
        vi.spyOn(save, 'mutateProfile').mockRejectedValueOnce(new Error('disk full'));
        await expect(service.assign(0, 'oran_berry')).resolves.toBeUndefined();
        expect(TestBed.inject(CrashReportService).reportRejection).toHaveBeenCalledWith('quick-slots');
        expect(reported).toHaveBeenCalledWith(expect.objectContaining({ message: 'disk full' }));
        expect(service.slots()[0]).toBe('oran_berry');
    });
});
