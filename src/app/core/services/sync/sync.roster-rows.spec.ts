import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import type { PmdSaveBlob } from '@singularity/pmd-contracts';
import { PAGE_RELOAD } from '../../../shared/lib/page/page-reload';
import { provideFakeAuthSession, type FakeAuthServer } from '../../../../testing/fake-auth-session';
import { provideFakePmdSave, type SaveApiRequest } from '../../../../testing/fake-pmd-save';
import type { PmdApiAnswer } from '../../../../testing/pmd-api-testing';
import { startPmdAuth } from '../auth/pmd-auth.providers';
import { LAST_USER_HINT_KEY, PmdAuthService } from '../auth/pmd-auth.service';
import { DatabaseService } from '../database/database.service';
import { SaveService } from '../save/save.service';
import { readRosterRows } from './roster-rows/roster-rows-record';
import { ROSTER_ROWS_SYNC } from './roster-rows/roster-rows-sync';
import { RosterRowsService } from './roster-rows/roster-rows.service';
import { FakeRosterServer, closeRosterSaves, fastRosterRows, openRosterSave } from './roster-rows/roster-rows.testing';
import { writeSaveOwner } from './save-owner';
import { SyncService } from './sync.service';

/**
 * Dual write (doc 96 §9 step 6, #7237 R-6): the roster's changes go up as
 * rows, and the save PUT still carries the whole roster.
 *
 * The real `SyncService`, `SaveService`, `RosterRowsService` and cookie
 * session over a real RxDB save, against an api-time that keeps rows (or does
 * not) and applies an unmarked PUT to them, as doc 96 §5.1 says.
 */

const A = { id: 696, email: 'a@example.com' };

type Put = PmdSaveBlob & { rosterRows?: string };

describe('SyncService: the roster as rows', () => {
    let auth: FakeAuthServer;
    let api: FakeRosterServer;
    /** Does this api-time keep rows? */
    let keepsRows: boolean;
    let cloud: PmdSaveBlob | null;
    let puts: Put[];
    let restore: () => void;
    let putStatus: number;

    const said = () => (keepsRows ? { rosterRows: { generation: api.generation, seq: 1 } } : {});

    function serve({ method, url, body }: SaveApiRequest): PmdApiAnswer | 'offline' | Promise<PmdApiAnswer | 'offline'> {
        if (url.includes('/pmd/roster')) return keepsRows ? api.answer(body) : { status: 404, body: {} };
        if (!url.includes('/pmd/save')) return { body: {} };
        if (method === 'GET') {
            const roster = [...api.rows.values()].flatMap(row => (row.entry ? [row.entry] : []));
            return { body: { blob: cloud && keepsRows ? { ...cloud, roster } : cloud, accountId: A.id, ...said() } };
        }
        puts.push(body as Put);
        if (putStatus !== 200) return { status: putStatus, body: {} };
        const { rosterRows, ...blob } = body as Put;
        cloud = blob;
        if (keepsRows && rosterRows === undefined) api.storeWhole(blob.roster);
        return { body: { savedAt: blob.savedAt, accountId: A.id, ...said() } };
    }

    beforeEach(async () => {
        localStorage.clear();
        restore = fastRosterRows();
        auth = { user: A, refreshStatus: 401 };
        api = new FakeRosterServer();
        keepsRows = true;
        cloud = null;
        puts = [];
        putStatus = 200;
        const { db } = await openRosterSave();
        TestBed.configureTestingModule({
            providers: [
                provideRouter([]),
                ...provideFakeAuthSession(auth),
                ...provideFakePmdSave(serve),
                { provide: PAGE_RELOAD, useValue: vi.fn() },
                { provide: DatabaseService, useValue: db },
                { provide: ROSTER_ROWS_SYNC, useExisting: RosterRowsService },
            ],
        });
        TestBed.inject(RosterRowsService).start();
        await save().updateProfile({ teamName: 'Team 696', quizCompletedAt: '2026-11-01T10:00:00.000Z' });
        await save().addToRoster('Pikachu', 5);
    });

    afterEach(async () => {
        TestBed.inject(RosterRowsService).pause();
        TestBed.resetTestingModule();
        await closeRosterSaves();
        restore();
        vi.restoreAllMocks();
        localStorage.clear();
    });

    const save = () => TestBed.inject(SaveService);

    /** Signed in from boot with a save of A's own; its reconcile pushes it, the cloud being empty. */
    async function boot(): Promise<SyncService> {
        writeSaveOwner(A.id);
        localStorage.setItem(LAST_USER_HINT_KEY, JSON.stringify({ id: A.id }));
        TestBed.inject(PmdAuthService);
        TestBed.runInInjectionContext(startPmdAuth);
        const sync = TestBed.inject(SyncService);
        expect(await sync.settled()).toBe(true);
        return sync;
    }

    const started = () => vi.waitFor(() => expect(readRosterRows()?.started).toBe(true));

    it('starts from an ordinary PUT, then sends each change as a row and the roster in every PUT', async () => {
        const sync = await boot();
        expect(puts).toHaveLength(1);
        expect(puts[0]).not.toHaveProperty('rosterRows');
        await started();
        expect(api.batches).toEqual([]);

        const { id } = await save().addToRoster('Vulpix', 7);
        expect(await sync.pushSnapshot()).toBe(true);
        // The row was up before the PUT that says so.
        expect(api.changes.map(change => change.id)).toEqual([id]);
        expect(puts).toHaveLength(2);
        expect(puts[1]!.rosterRows).toBe('push');
        expect(puts[1]!.roster.map(entry => entry.species).sort()).toEqual(['Pikachu', 'Vulpix']);
    });

    it('sends the PUT whole and unmarked when the rows do not get through, and starts over from it', async () => {
        const sync = await boot();
        await started();
        const { epoch } = readRosterRows()!;
        api.refuse.push('offline', 'offline', 'offline', 'offline', 'offline', 'offline');
        const { id } = await save().addToRoster('Vulpix', 7);
        expect(await sync.pushSnapshot()).toBe(true);
        expect(puts[1]).not.toHaveProperty('rosterRows');
        expect(api.entry(id)).toBeTruthy();
        await vi.waitFor(() => expect(readRosterRows()).toMatchObject({ started: true }));
        expect(readRosterRows()!.epoch).not.toBe(epoch);
    });

    it('sends no rows and marks no PUT on a server without them', async () => {
        keepsRows = false;
        const sync = await boot();
        await save().addToRoster('Vulpix', 7);
        expect(await sync.pushSnapshot()).toBe(true);
        expect(puts).toHaveLength(2);
        for (const put of puts) expect(put).not.toHaveProperty('rosterRows');
        expect(api.batches).toEqual([]);
        expect(readRosterRows()).toBeNull();
    });

    it('goes back to whole PUTs when the server is rolled back to a build without rows', async () => {
        const sync = await boot();
        await started();
        keepsRows = false;
        await save().addToRoster('Vulpix', 7);
        expect(await sync.pushSnapshot()).toBe(true);
        expect(puts.at(-1)).not.toHaveProperty('rosterRows');
        expect(puts.at(-1)!.roster).toHaveLength(2);
        expect(readRosterRows()).toBeNull();
    });

    it('sends nothing for a guest', async () => {
        auth.user = null;
        TestBed.inject(PmdAuthService);
        TestBed.runInInjectionContext(startPmdAuth);
        const sync = TestBed.inject(SyncService);
        await sync.settled();
        await save().addToRoster('Vulpix', 7);
        expect(await sync.pushSnapshot()).toBe(false);
        await new Promise(resolve => setTimeout(resolve, 60));
        expect(puts).toEqual([]);
        expect(api.batches).toEqual([]);
    });

    it('a restore of the cloud save pushes no deletion', async () => {
        const sync = await boot();
        await started();
        const mine = (await save().getRoster())[0]!.id;
        const theirs = { ...cloud!, roster: [{ ...cloud!.roster[0]!, id: 'from-the-cloud' }], savedAt: '2027-01-01T00:00:00.000Z' };
        api.storeWhole(theirs.roster);
        await sync.restoreFromServer(theirs);
        await started();
        await new Promise(resolve => setTimeout(resolve, 60));
        expect((await save().getRoster()).map(entry => entry.id)).toEqual(['from-the-cloud']);
        expect(api.batches).toEqual([]);
        expect(mine).not.toBe('from-the-cloud');

        await save().updateRosterEntry('from-the-cloud', { level: 6 });
        await vi.waitFor(() => expect(api.entry('from-the-cloud')).toMatchObject({ level: 6 }));
    });

    it('picks the push up at the next boot that finds both sides in sync', async () => {
        const sync = await boot();
        await started();
        TestBed.inject(RosterRowsService).pause();
        const { id } = await save().addToRoster('Vulpix', 7);
        // The cloud has the save as it was synced; this device has one Pokémon more, so it pushes.
        expect(await sync.pushSnapshot()).toBe(true);
        expect(api.entry(id)).toBeTruthy();
        expect(puts.at(-1)!.rosterRows).toBe('push');
    });
});
