import { TestBed } from '@angular/core/testing';
import { Subject } from 'rxjs';

import { CrashReportService } from '../crash-report/crash-report.service';
import type { PmdProfile } from '../database/database.service';
import { SaveService } from '../save/save.service';
import {
    STORAGE_PERSISTENCE_WINDOW,
    StoragePersistenceService,
    type PersistentStorageManager,
} from './storage-persistence.service';

/** A profile as `profileChanges` emits it: only the field the service reads matters. */
const profile = (quizCompletedAt: string | null): PmdProfile => ({ id: 'main', quizCompletedAt }) as unknown as PmdProfile;

function setup(storage: PersistentStorageManager | undefined) {
    const profiles = new Subject<PmdProfile>();
    const reported = vi.fn();
    const reportRejection = vi.fn(() => reported);
    TestBed.configureTestingModule({
        providers: [
            { provide: STORAGE_PERSISTENCE_WINDOW, useValue: { navigator: { storage } } },
            { provide: SaveService, useValue: { profileChanges: () => profiles.asObservable() } },
            { provide: CrashReportService, useValue: { reportRejection } },
        ],
    });
    const service = TestBed.inject(StoragePersistenceService);
    return { service, profiles, reported };
}

/** A browser's StorageManager: `held` is what persisted() says; persist() answers `grant` and holds it. */
function storageManager(options: { held?: boolean; grant?: boolean } = {}) {
    let held = options.held ?? false;
    const persisted = vi.fn(async () => held);
    const persist = vi.fn(async () => {
        if (options.grant ?? true) held = true;
        return held;
    });
    return { persisted, persist };
}

/** Lets the subscription's promise chain run. */
const settled = () => new Promise<void>(resolve => setTimeout(resolve, 0));

describe('StoragePersistenceService (iPhone audit A2, T5)', () => {
    afterEach(() => TestBed.resetTestingModule());

    describe('when it asks', () => {
        it('asks after the first save (a finished quiz), not at boot', async () => {
            const storage = storageManager();
            const { service, profiles } = setup(storage);
            service.start();
            await settled();
            expect(storage.persist).not.toHaveBeenCalled();
            expect(service.state()).toBe('idle');

            // A profile with no team yet (read on the main menu) is not a save.
            profiles.next(profile(null));
            await settled();
            expect(storage.persist).not.toHaveBeenCalled();

            profiles.next(profile('2026-12-02T10:00:00.000Z'));
            await settled();
            expect(storage.persist).toHaveBeenCalledOnce();
            expect(service.state()).toBe('granted');
        });

        it('asks once a page load, however many saves follow', async () => {
            const storage = storageManager({ grant: false });
            const { service, profiles } = setup(storage);
            service.start();
            service.start();
            for (let i = 0; i < 3; i++) profiles.next(profile('2026-12-02T10:00:00.000Z'));
            await settled();
            await service.requestPersistence();
            expect(storage.persist).toHaveBeenCalledOnce();
            expect(service.state()).toBe('refused');
        });
    });

    describe('what it asks', () => {
        it('does not ask again where the storage is already persistent', async () => {
            const storage = storageManager({ held: true });
            const { service } = setup(storage);
            expect(await service.requestPersistence()).toBe('granted');
            expect(storage.persisted).toHaveBeenCalledOnce();
            expect(storage.persist).not.toHaveBeenCalled();
        });

        it('records a refusal, and the save plays on as before', async () => {
            const { service } = setup(storageManager({ grant: false }));
            expect(await service.requestPersistence()).toBe('refused');
        });

        it('is unsupported where the browser has no navigator.storage.persist', async () => {
            expect(await setup(undefined).service.requestPersistence()).toBe('unsupported');
            TestBed.resetTestingModule();
            expect(await setup({ persisted: async () => false }).service.requestPersistence()).toBe('unsupported');
        });

        it('asks even where persisted() is missing', async () => {
            const persist = vi.fn(async () => true);
            const { service } = setup({ persist });
            expect(await service.requestPersistence()).toBe('granted');
            expect(persist).toHaveBeenCalledOnce();
        });

        it('takes a throw for a refusal and never rejects, so nothing is reported', async () => {
            const { service, profiles, reported } = setup({
                persisted: async () => false,
                persist: () => Promise.reject(new DOMException('denied', 'NotAllowedError')),
            });
            service.start();
            profiles.next(profile('2026-12-02T10:00:00.000Z'));
            await settled();
            expect(service.state()).toBe('refused');
            expect(reported).not.toHaveBeenCalled();
        });
    });
});
