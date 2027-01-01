import { TestBed } from '@angular/core/testing';
import type { Provider } from '@angular/core';
import { provideRouter } from '@angular/router';
import type { PmdSaveBlob } from '@singularity/pmd-contracts';
import { vi } from 'vitest';
import { provideFakeAuthSession, type FakeAuthServer } from '../../../../testing/fake-auth-session';
import { provideFakePmdSave, type SaveApiRequest } from '../../../../testing/fake-pmd-save';
import type { PmdApiAnswer } from '../../../../testing/pmd-api-testing';
import { Scenes } from '../../../shared/enums/scenes';
import { PAGE_RELOAD } from '../../../shared/lib/page/page-reload';
import { rankForRp } from '../../../shared/lib/rank/rank-engine';
import { startPmdAuth } from '../auth/pmd-auth.providers';
import { LAST_USER_HINT_KEY, PmdAuthService } from '../auth/pmd-auth.service';
import { DatabaseService } from '../database/database.service';
import { DialogService } from '../dialog/dialog.service';
import { ItemGrantService } from '../grant/item-grant.service';
import { ENDED_HERE_KEY } from '../save/ended-here';
import { RUNS_OVER_SETTING } from '../save/runs-over';
import { SaveService } from '../save/save.service';
import { SceneService } from '../scene/scene.service';
import { FakeCollection, FakeDatabaseService } from './restore-db.testing';
import { RUN_IN_PLAY } from './run-in-play';
import { SyncService } from './sync.service';

/**
 * TEST-ONLY: several devices of several accounts over one fake cloud, for the
 * specs that ask where an owed item ends up. Each device keeps its own
 * database and its own localStorage; `open` is a page load on one of them,
 * with the real `SyncService`, `SaveService` and `ItemGrantService`.
 */

export const MINUTE = 60_000;
const QUIZ_AT = '2026-11-01T10:00:00.000Z';

export type Items = Record<string, number>;

/** One device: what a closed page leaves behind. */
export interface Device {
    readonly db: FakeDatabaseService;
    storage: [string, string][];
    /**
     * It runs a build from before saves listed the runs they ended
     * (`save/runs-over.ts`), which reads nothing of that text and sends back
     * the one it took with its save (`carried`).
     */
    older?: { carried?: string };
}

type Settings = Record<string, string | number | boolean>;

function withRunsOverText(settings: Settings | undefined, text: string | undefined): Settings | undefined {
    const { [RUNS_OVER_SETTING]: _former, ...rest } = settings ?? {};
    return text === undefined ? settings && rest : { ...rest, [RUNS_OVER_SETTING]: text };
}

const runsOverText = (blob: PmdSaveBlob | undefined) => blob?.profile.settings?.[RUNS_OVER_SETTING] as string | undefined;

/** The same save with this text of runs that are over, or with none. */
function blobWithText(blob: PmdSaveBlob, text: string | undefined): PmdSaveBlob {
    const { settings, ...profile } = blob.profile;
    const next = withRunsOverText(settings, text);
    return { ...blob, profile: { ...profile, ...(next ? { settings: next } : {}) } };
}

/** An older device gets this build: its save has the text it carried, and there are no notes of its own. */
export function updateBuild(device: Device): void {
    const [profile] = device.db.store['pmdProfile'].rows;
    profile['settings'] = withRunsOverText(profile['settings'] as Settings | undefined, device.older?.carried) ?? {};
    device.storage = device.storage.filter(([key]) => key !== ENDED_HERE_KEY);
    delete device.older;
}

export function newDevice(): Device {
    const db = new FakeDatabaseService();
    db.extras['pmdTownRecords'] = new FakeCollection('id');
    return { db, storage: [] };
}

export interface Page {
    readonly sync: SyncService;
    readonly save: SaveService;
    readonly grants: ItemGrantService;
}

export class OwedItemsWorld {
    readonly clouds = new Map<number, PmdSaveBlob>();
    /** How the next PUTs go: stored and answered, stored with the answer lost, or never stored. */
    answer: 'heard' | 'lost' | 'unsent' = 'heard';
    /** What a spec's own services need beside the save's, for every page. */
    constructor(private readonly extra: () => Provider[] = () => []) {}

    private readonly server: FakeAuthServer = { user: null, refreshStatus: 401 };
    private device: Device | null = null;

    private serve({ method, url, body }: SaveApiRequest): PmdApiAnswer {
        if (!url.includes('/pmd/save')) return { status: 200, body: {} };
        const as = this.server.user?.id;
        if (as === undefined) return { status: 401, body: {} };
        const older = this.device?.older;
        if (method === 'GET') {
            const stored = this.clouds.get(as) ?? null;
            return { status: 200, body: { blob: stored && older ? blobWithText(stored, undefined) : stored } };
        }
        if (method !== 'PUT') return { status: 200, body: {} };
        if (this.answer === 'unsent') return { status: 503, body: {} };
        const { basedOnRevision: _base, expectedAccountId: _account, ...blob } = structuredClone(body as PmdSaveBlob & Record<string, unknown>);
        this.clouds.set(as, older ? blobWithText(blob as PmdSaveBlob, older.carried) : (blob as PmdSaveBlob));
        return this.answer === 'lost' ? { status: 503, body: {} } : { status: 200, body: { savedAt: blob.savedAt } };
    }

    /** Close the page that is open; its device keeps its database and storage. */
    close(): void {
        if (!this.device) return;
        this.device.storage = Object.entries({ ...localStorage });
        this.device = null;
        TestBed.resetTestingModule();
        localStorage.clear();
        sessionStorage.clear();
    }

    /** A page load on `device`, signed in as `user` (null: nobody), with its reconcile finished. */
    async open(device: Device, user: number | null, seed?: (save: SaveService) => Promise<void>): Promise<Page> {
        this.close();
        this.device = device;
        for (const [key, value] of device.storage) localStorage.setItem(key, value);
        this.server.user = user === null ? null : { id: user, email: `${user}@example.com` };
        // The new page's own: a write the last page never finished holds nothing up
        Object.assign(device.db, { thrownAway: false, saveOperations: Promise.resolve() });
        TestBed.configureTestingModule({
            providers: [
                provideRouter([]),
                ...provideFakeAuthSession(this.server),
                ...provideFakePmdSave(request => this.serve(request)),
                { provide: PAGE_RELOAD, useValue: vi.fn() },
                { provide: DatabaseService, useValue: device.db },
                { provide: DialogService, useValue: { open: () => { throw new Error('no panel here'); } } },
                { provide: RUN_IN_PLAY, useValue: { inPlay: () => false } },
                { provide: SceneService, useValue: { getCurrentScene: () => ({ scene: { key: Scenes.Title } }) } },
                ...this.extra(),
            ],
        });
        const save = TestBed.inject(SaveService);
        const { older } = device;
        if (older && user !== null) {
            const importBlob = save.importBlob.bind(save);
            vi.spyOn(save, 'importBlob').mockImplementation((...args) => {
                older.carried = runsOverText(this.clouds.get(user));
                return importBlob(...args);
            });
        }
        await seed?.(save);
        if (user !== null) localStorage.setItem(LAST_USER_HINT_KEY, JSON.stringify({ id: user }));
        TestBed.inject(PmdAuthService);
        TestBed.runInInjectionContext(startPmdAuth);
        const sync = TestBed.inject(SyncService);
        if (user !== null) await sync.settled();
        return { sync, save, grants: TestBed.inject(ItemGrantService) };
    }
}

/** A played game with no room for one more item, in the bag or in storage. */
export async function fullHome(save: SaveService, teamName = 'Team'): Promise<void> {
    await save.updateProfile({ teamName, quizCompletedAt: QUIZ_AT, money: 1000 });
    const db = TestBed.inject(DatabaseService) as unknown as FakeDatabaseService;
    await db.getProgress();
    const tier = rankForRp(0);
    for (let i = 0; i < tier.bagSlots; i++) await db.store['pmdBag'].insert({ itemId: `filler_${i}`, qty: 1 });
    await db.store['pmdStorage'].insert({ itemId: 'rubble', qty: tier.storageCap });
}

interface ItemRow {
    itemId: string;
    qty: number;
    lockedQty?: number;
}

const isStuffing = (itemId: string) => itemId === 'rubble' || itemId.startsWith('filler_');

function counted(rows: readonly ItemRow[]): Items {
    const all: Items = {};
    for (const { itemId, qty, lockedQty = 0 } of rows) {
        if (qty + lockedQty > 0 && !isStuffing(itemId)) all[itemId] = (all[itemId] ?? 0) + qty + lockedQty;
    }
    return all;
}

/** Every copy on a device: the bag, storage and its locked bin, parked runs, and what is owed. */
export function itemsOn({ db }: Device): Items {
    const rows = (name: string) => db.store[name].rows as unknown as (ItemRow & { status?: string })[];
    const runs = db.store['pmdRunState'].rows as unknown as { inventory: { itemKey: string; count: number }[] }[];
    return counted([
        ...rows('pmdBag'), ...rows('pmdStorage'),
        ...rows('pmdPendingGrants').filter(row => row.status !== 'settled'),
        ...runs.flatMap(run => run.inventory.map(({ itemKey, count }) => ({ itemId: itemKey, qty: count }))),
    ]);
}

/** Every copy in an uploaded save. */
export function itemsIn(blob: PmdSaveBlob): Items {
    const runs = (blob.suspendedRuns ?? []) as { inventory: { itemKey: string; count: number }[] }[];
    return counted([...blob.bag, ...(blob.storage ?? []), ...runs.flatMap(run => run.inventory.map(({ itemKey, count }) => ({ itemId: itemKey, qty: count })))]);
}

/** Free slots in the bag, then let the ledger deliver what fits, as the next visit to town does. */
export async function makeRoom(device: Device, page: Page, slots = 1): Promise<void> {
    const fillers = device.db.store['pmdBag'].rows.map(row => String(row['itemId'])).filter(isStuffing).slice(0, slots);
    for (const itemId of fillers) await page.save.removeFromBag(itemId, 1);
    await page.grants.drain();
}
