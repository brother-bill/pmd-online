import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { Subject } from 'rxjs';
import type { RecruitJoin } from '../app/shared/lib/registry/waiting-receipts';
import { PmdAuthService } from '../app/core/services/auth/pmd-auth.service';
import { provideGameClock } from '../app/core/services/clock/game-clock';
import { DatabaseService } from '../app/core/services/database/database.service';
import { AcquisitionCatalogMismatchService } from '../app/core/services/registry/acquisition-catalog-mismatch';
import { DEVICE_KEY_BACKEND, MemoryDeviceKeyBackend } from '../app/core/services/registry/device-key.store';
import { KeptRecruitsStore } from '../app/core/services/registry/kept-recruits.store';
import { OpenReceiptsService } from '../app/core/services/registry/open-receipts.service';
import { RecruitReceiptsService } from '../app/core/services/registry/recruit-receipts.service';
import { REGISTRY_ATTESTATION_PUBLIC_KEY } from '../app/core/services/registry/registry.service';
import { SaveService } from '../app/core/services/save/save.service';
import { FakeCollection, FakeDatabaseService } from '../app/core/services/sync/restore-db.testing';
import type { Provider } from '@angular/core';
import { fakeReceiptRegister } from './fake-receipt-register';
import { answerPmdApiAsSent } from './pmd-api-testing';

const JOIN: RecruitJoin = { species: 'Whismur', level: 4, moves: ['Pound'], origin: 'wild' };

/** The save's leader, which cannot be set free: whoever joins is somebody else. */
const HERO = {
    id: 'hero', species: 'Pikachu', dexNo: 25, level: 8, xp: 0, moves: [], heldItem: null, partySlot: 0,
    isBossRecruit: false, recruitedAt: '2026-12-01T00:00:00.000Z',
};

/** One save and one register, which outlive the pages opened over them. */
export function registerListWorld() {
    const register = fakeReceiptRegister();
    const db = new FakeDatabaseService();
    db.extras['pmdTownRecords'] = new FakeCollection('id');
    void db.store['pmdRoster'].insert({ ...HERO });
    /** The account signed in, or null; set it before a page opens. */
    const account = { id: 42 as number | null };

    /** The real services of one page, over the save that stays: what a reload opens. */
    const page = (providers: Provider[] = []) => {
        TestBed.resetTestingModule();
        const user = signal(account.id === null ? null : { id: account.id });
        TestBed.configureTestingModule({ providers: [
            provideGameClock(),
            { provide: REGISTRY_ATTESTATION_PUBLIC_KEY, useValue: '' },
            { provide: DEVICE_KEY_BACKEND, useValue: new MemoryDeviceKeyBackend() },
            { provide: DatabaseService, useValue: db },
            { provide: AcquisitionCatalogMismatchService, useValue: { noticed: async () => undefined } },
            { provide: PmdAuthService, useValue: {
                user, accountId: () => user()?.id ?? null, accountVersion: 0, isSignedIn: () => user() !== null,
                sessionStarted$: new Subject<void>(), renewSession: async () => false,
            } },
            answerPmdApiAsSent(request => register.reply(request)),
            ...providers,
        ] });
        const receipts = TestBed.inject(RecruitReceiptsService);
        return {
            user, receipts,
            open: TestBed.inject(OpenReceiptsService),
            save: TestBed.inject(SaveService),
            kept: TestBed.inject(KeptRecruitsStore),
            /** Whismur that said yes on a run, one after the other, each with its receipt. */
            joins: async (...ids: string[]) => {
                for (const id of ids) {
                    await receipts.join({ id, join: JOIN }, {
                        run: { dungeonId: 'tiny-woods', requestKey: 'entry-1' },
                        ask: { kind: 'wild', floor: 2, species: 'Whismur', gender: null },
                    });
                    await receipts.send();
                }
            },
        };
    };
    return { register, db, account, page };
}
