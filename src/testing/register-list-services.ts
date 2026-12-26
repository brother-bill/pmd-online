import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { Subject } from 'rxjs';
import { vi } from 'vitest';
import type { RecruitJoin } from '../app/shared/lib/registry/waiting-receipts';
import { PmdAuthService } from '../app/core/services/auth/pmd-auth.service';
import { provideGameClock } from '../app/core/services/clock/game-clock';
import { DatabaseService } from '../app/core/services/database/database.service';
import { AcquisitionCatalogMismatchService } from '../app/core/services/registry/acquisition-catalog-mismatch';
import { DEVICE_KEY_BACKEND, MemoryDeviceKeyBackend } from '../app/core/services/registry/device-key.store';
import { KeptRecruitsStore } from '../app/core/services/registry/kept-recruits.store';
import { OpenReceiptsService } from '../app/core/services/registry/open-receipts.service';
import { RecruitReceiptsService } from '../app/core/services/registry/recruit-receipts.service';
import { REGISTRY_ATTESTATION_PUBLIC_KEY, RegistryService } from '../app/core/services/registry/registry.service';
import { SaveService } from '../app/core/services/save/save.service';
import { FakeCollection, FakeDatabaseService } from '../app/core/services/sync/restore-db.testing';
import { RUN_IN_PLAY } from '../app/core/services/sync/run-in-play';
import { SyncService } from '../app/core/services/sync/sync.service';
import { PIT_ID, pitSegmentDef } from '../app/shared/config/pit-config';
import type { Provider } from '@angular/core';
import { fakeReceiptRegister } from './fake-receipt-register';
import { answerPmdApiAsSent } from './pmd-api-testing';

const JOIN: RecruitJoin = { species: 'Whismur', level: 4, moves: ['Pound'], origin: 'wild' };
const BOSS: RecruitJoin = { species: 'Zapdos', level: 30, moves: ['Peck'], origin: 'boss', isBossRecruit: true };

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
    /** Is a run being played, and what sending the save does: true once it landed. */
    const cloud = { inPlay: false, pushSnapshot: vi.fn(async () => true) };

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
            { provide: SyncService, useValue: { pushSnapshot: () => cloud.pushSnapshot() } },
            { provide: RUN_IN_PLAY, useValue: { inPlay: () => cloud.inPlay } },
            answerPmdApiAsSent(request => register.reply(request)),
            ...providers,
        ] });
        const receipts = TestBed.inject(RecruitReceiptsService);
        return {
            user, receipts,
            open: TestBed.inject(OpenReceiptsService),
            save: TestBed.inject(SaveService),
            registry: TestBed.inject(RegistryService),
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
            /** Bosses of Mt. Thunder that said yes, each on a run of its own. */
            bosses: async (...bosses: { id: string; shiny?: boolean }[]) => {
                for (const { id, shiny = false } of bosses) {
                    await receipts.join({ id, join: { ...BOSS, ...(shiny ? { shiny } : {}) } }, {
                        run: { dungeonId: 'mt-thunder', requestKey: `entry-${id}`, numberKey: crypto.randomUUID() },
                        ask: { kind: 'boss', slot: 0, shiny, gender: null },
                    });
                    await receipts.send();
                }
            },
            /** A Pit trial's prize, with its receipt; held at the register when the roster has no room. */
            prize: async (id: string, floor: number) => {
                const species = pitSegmentDef(floor).boss.species;
                await receipts.join({
                    id,
                    join: {
                        ...BOSS, species, shiny: true, toStorage: true, prizeSource: 'pit-trial',
                        run: { dungeonId: PIT_ID, floor, seed: '7' },
                    },
                }, {
                    run: { dungeonId: PIT_ID, entryKind: 'pit', requestKey: `entry-${id}`, numberKey: crypto.randomUUID() },
                    ask: { kind: 'pit', floor, gender: null },
                });
                await receipts.send();
            },
        };
    };
    return { register, db, account, cloud, page };
}
