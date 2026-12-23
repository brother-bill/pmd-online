import { TestBed } from '@angular/core/testing';
import { ROSTER_ROWS, type PmdSaveBlob } from '@singularity/pmd-contracts';
import { provideFakePmdSave } from '../../../../../testing/fake-pmd-save';
import { PmdAuthService } from '../../auth/pmd-auth.service';
import { CrashReportService } from '../../crash-report/crash-report.service';
import { DatabaseService, saveCollections, type PmdRosterEntry } from '../../database/database.service';
import { closeSaveDatabase, openSaveDatabase } from '../../database/open-save-database';
import { withTestSchemaBump } from '../../database/test-schema-bump';
import { SaveService } from '../../save/save.service';
import { RosterIdentityService } from '../../save/roster-identity.service';
import { TransferNoticeService } from '../../transfer/transfer-notice.service';
import { fakeCrashReports } from '../../../../../testing/fake-crash-reports';
import { RUN_IN_PLAY } from '../run-in-play';
import { wireEntry } from './roster-row-changes';
import { readRosterRows, rosterRowsKey } from './roster-rows-record';
import { ROSTER_ROWS_FULL_NOTICES, RosterRowsService } from './roster-rows.service';
import { FakeRosterServer, closeRosterSaves, fastRosterRows, openRosterSave, rosterSaveStorage } from './roster-rows.testing';

/**
 * The roster's changes, pushed as rows (doc 96 §6.1, #7237 R-6), over the
 * real RxDB replication plugin, the real `SaveService`, and a server that
 * answers by the contract's rules. When it starts and stops with the save is
 * `sync.roster-rows.spec.ts`'s.
 */

const ACCOUNT = 696;
const UUID = '0b6b2c1e-7f0e-4d0c-9a56-1f2f3a4b5c6d';

describe('RosterRowsService', () => {
    let server: FakeRosterServer;
    let db: DatabaseService;
    let page: Awaited<ReturnType<typeof openRosterSave>>;
    let restore: () => void;
    let playing: boolean;
    let user: { id: number } | null;
    let crashes: ReturnType<typeof fakeCrashReports>;

    beforeEach(async () => {
        localStorage.clear();
        restore = fastRosterRows();
        server = new FakeRosterServer();
        playing = false;
        user = { id: ACCOUNT };
        page = await openRosterSave();
        newPage();
        await save().addToRoster('Pikachu', 5);
        await save().addToRoster('Eevee', 5);
    });

    afterEach(async () => {
        TestBed.inject(RosterRowsService).pause();
        TestBed.resetTestingModule();
        await closeRosterSaves();
        restore();
        vi.restoreAllMocks();
        localStorage.clear();
    });

    /** The page's services, over the save `page` holds. */
    function newPage(): void {
        db = page.db;
        crashes = fakeCrashReports();
        TestBed.resetTestingModule();
        TestBed.configureTestingModule({
            providers: [
                ...provideFakePmdSave(({ body }) => server.answer(body)),
                { provide: DatabaseService, useValue: db },
                { provide: CrashReportService, useValue: crashes },
                {
                    provide: PmdAuthService,
                    useValue: { isSignedIn: () => user !== null, user: () => user, accountVersion: 0, renewSession: async () => false },
                },
                { provide: RUN_IN_PLAY, useValue: { inPlay: () => playing } },
            ],
        });
        TestBed.inject(RosterRowsService).start();
    }

    const save = () => TestBed.inject(SaveService);
    const rows = () => TestBed.inject(RosterRowsService);
    const roster = async () => (await save().getRoster()).map(entry => wireEntry(entry)!);
    const named = async (species: string) => (await save().getRoster()).find(entry => entry.species === species)!;
    const pause = (ms: number) => new Promise(resolve => setTimeout(resolve, ms));

    /** The save was just PUT whole: the server's rows are this roster. */
    async function begin(): Promise<void> {
        const held = await roster();
        server.storeWhole(held);
        rows().serverSaid(ACCOUNT, { rosterRows: { generation: server.generation, seq: 2 } });
        rows().agreed({ account: ACCOUNT, server: held, device: held, stored: true });
        await vi.waitFor(() => expect(readRosterRows()?.started).toBe(true));
    }

    /** Everything waiting is up. */
    async function flushed(): Promise<void> {
        await vi.waitFor(async () => expect(await rows().beforePut(ACCOUNT, false)).toBe('push'));
    }

    it('sends nothing at a start that finds both sides alike', async () => {
        await begin();
        await flushed();
        expect(server.batches).toEqual([]);
    });

    it('pushes a recruit as one upsert, new to the server', async () => {
        await begin();
        const entry = await save().addToRoster('Vulpix', 7);
        await vi.waitFor(() => expect(server.entry(entry.id)).toBeTruthy());
        await flushed();
        expect(server.changes).toEqual([{ op: 'upsert', id: entry.id, baseHash: null, entry: wireEntry(await named('Vulpix')) }]);
        expect(server.batches[0]).toMatchObject({ slot: 1, generation: 0, expectedAccountId: ACCOUNT });
    });

    it('pushes a release as one delete, against the row it had', async () => {
        await begin();
        const { id } = await named('Eevee');
        await save().removeFromRoster([id]);
        await flushed();
        expect(server.changes).toEqual([{ op: 'delete', id, baseHash: expect.stringMatching(/^[0-9a-f]{64}$/) }]);
        expect(server.rows.get(id)).toMatchObject({ entry: null, deletedReason: 'client' });
    });

    it('pushes a level-up as one upsert, however many writes it took, and the next against that', async () => {
        await begin();
        const { id } = await named('Pikachu');
        await save().updateRosterEntry(id, { xp: 400 });
        await save().updateRosterEntry(id, { level: 6 });
        await flushed();
        expect(server.changes).toHaveLength(1);
        expect(server.entry(id)).toMatchObject({ level: 6, xp: 400 });

        await save().updateRosterEntry(id, { level: 7 });
        await flushed();
        expect(server.changes).toHaveLength(2);
        expect(server.entry(id)).toMatchObject({ level: 7 });
    });

    it('pushes an adopted register id as a delete and an upsert in one batch', async () => {
        await begin();
        const { id } = await named('Eevee');
        await save().adoptRegisteredId(id, UUID, '2026-12-22T00:00:00.000Z');
        await vi.waitFor(() => expect(server.entry(UUID)).toBeTruthy());
        await flushed();
        expect(server.batches).toHaveLength(1);
        expect(server.changes).toEqual([
            { op: 'delete', id, baseHash: expect.any(String), reason: 'adopted' },
            { op: 'upsert', id: UUID, baseHash: null, entry: expect.objectContaining({ id: UUID, species: 'Eevee', registered: true }) },
        ]);
    });

    it('says nothing of a Pokémon caught and set free before a batch left', async () => {
        await begin();
        const { id } = await save().addToRoster('Vulpix', 7);
        await save().removeFromRoster([id]);
        await flushed();
        expect(server.batches).toEqual([]);
    });

    it('splits a long burst into batches the server takes', async () => {
        await begin();
        const { pmdRoster } = await db.collections();
        const model = await named('Pikachu');
        await pmdRoster.bulkInsert(
            Array.from({ length: ROSTER_ROWS.maxBatch + 20 }, (_, index) => ({ ...model, id: `burst-${index}`, partySlot: -1 })),
        );
        await flushed();
        expect(server.changes).toHaveLength(ROSTER_ROWS.maxBatch + 20);
        expect(server.batches.length).toBeGreaterThan(1);
        for (const batch of server.batches) expect(batch.changes.length).toBeLessThanOrEqual(ROSTER_ROWS.maxBatch);
    });

    it('flushes offline edits on reconnect, once each', async () => {
        restore();
        restore = fastRosterRows({ retryMs: [60_000, 60_000, 60_000, 60_000] });
        await begin();
        const online = vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
        server.refuse.push('offline');
        const entry = await save().addToRoster('Vulpix', 7);
        await vi.waitFor(() => expect(server.batches).toHaveLength(1));
        // Written while the first batch waits out the dead link.
        await save().updateRosterEntry((await named('Pikachu')).id, { level: 9 });
        expect(server.entry(entry.id)).toBeUndefined();

        online.mockReturnValue(true);
        window.dispatchEvent(new Event('online'));
        await vi.waitFor(() => expect(server.batches.length).toBeGreaterThanOrEqual(3));
        await flushed();
        expect(server.batches[1]).toEqual(server.batches[0]);
        expect(server.changes).toHaveLength(3);
        expect(server.entry((await named('Pikachu')).id)).toMatchObject({ level: 9 });
    });

    it('sends what a closed page left behind when the next one picks the push up', async () => {
        await begin();
        rows().pause();
        const { id } = await named('Pikachu');
        await save().updateRosterEntry(id, { level: 8 });
        await page.close();
        page = await openRosterSave(page.name);
        newPage();
        expect(server.batches).toEqual([]);

        const held = await roster();
        rows().serverSaid(ACCOUNT, { rosterRows: { generation: 0, seq: 2 } });
        rows().agreed({ account: ACCOUNT, server: held, device: held });
        await flushed();
        expect(server.changes).toHaveLength(1);
        expect(server.entry(id)).toMatchObject({ level: 8 });
    });

    // ─── the server's row wins (doc 96 §4.1) ───

    it('adopts the server\'s row when another device changed the Pokémon first, and pushes on from it', async () => {
        await begin();
        const { id } = await named('Pikachu');
        const theirs = { ...server.entry(id)!, level: 40, xp: 9_000 };
        server.put(theirs);
        await save().updateRosterEntry(id, { level: 6 });
        await vi.waitFor(async () => expect(await named('Pikachu')).toMatchObject({ level: 40, xp: 9_000 }));
        await flushed();
        expect(server.entry(id)).toEqual(theirs);
        expect(server.changes).toHaveLength(1);

        await save().updateRosterEntry(id, { level: 41 });
        await flushed();
        expect(server.entry(id)).toMatchObject({ level: 41 });
    });

    it('brings a released Pokémon back when another device leveled it meanwhile', async () => {
        await begin();
        const { id } = await named('Eevee');
        server.put({ ...server.entry(id)!, level: 30 });
        await save().removeFromRoster([id]);
        await vi.waitFor(async () => expect(await named('Eevee')).toMatchObject({ id, level: 30 }));
    });

    it('keeps the server\'s base when its row reads differently here', async () => {
        await begin();
        const { id } = await named('Pikachu');
        const { heldItem: _none, ...bare } = server.entry(id)!;
        server.put({ ...bare, level: 40 });
        await save().updateRosterEntry(id, { level: 6 });
        await vi.waitFor(async () => expect((await named('Pikachu')).level).toBe(40));
        await flushed();
        await save().updateRosterEntry(id, { level: 41 });
        await flushed();
        expect((await named('Pikachu')).level).toBe(41);
        expect(server.entry(id)).toMatchObject({ level: 41, heldItem: null });
    });

    it('leaves one leader when the adopted row was demoted elsewhere, and tells bodies of a new species', async () => {
        await begin();
        const leader = await named('Pikachu');
        expect(leader.partySlot).toBe(0);
        const seen: string[] = [];
        TestBed.inject(RosterIdentityService).changes.subscribe(({ after }) => seen.push(after.species));
        server.put({ ...server.entry(leader.id)!, species: 'Raichu', dexNo: 26, partySlot: -1 });
        await save().updateRosterEntry(leader.id, { level: 6 });
        await vi.waitFor(async () => expect((await save().getRoster()).filter(entry => entry.partySlot === 0)).toHaveLength(1));
        await vi.waitFor(() => expect(seen).toEqual(['Raichu']));
    });

    it('takes a Pokémon off the roster that went to brobot from another device, and says so', async () => {
        await begin();
        const { id } = await named('Eevee');
        server.put(null, id, 'brobot');
        await save().updateRosterEntry(id, { level: 6 });
        await vi.waitFor(async () => expect(await named('Eevee')).toBeUndefined());
        expect(TestBed.inject(TransferNoticeService).notice()).toMatchObject({ key: 'transfer.sync.droppedOne', params: { species: 'Eevee' } });
        await flushed();
        expect(server.rows.get(id)).toMatchObject({ deletedReason: 'brobot' });
    });

    it('never takes a Pokémon another account holds: it stays, as beside a PUT', async () => {
        await begin();
        const { id } = await named('Eevee');
        server.put(null, id, 'foreign');
        await save().updateRosterEntry(id, { level: 6 });
        await vi.waitFor(() => expect(readRosterRows()?.unbacked).toEqual([id]));
        await flushed();
        expect(await named('Eevee')).toMatchObject({ level: 6 });
    });

    it('keeps a recruit the full cloud roster has no room for, says so, and tries again with its next change', async () => {
        await begin();
        server.cap = 2;
        const { id } = await save().addToRoster('Vulpix', 7);
        await vi.waitFor(() => expect(readRosterRows()?.unbacked).toEqual([id]));
        expect(TestBed.inject(TransferNoticeService).notice()).toMatchObject({ key: ROSTER_ROWS_FULL_NOTICES.one, params: { count: 1 } });
        expect(await named('Vulpix')).toBeTruthy();

        server.cap = 3;
        await save().updateRosterEntry(id, { level: 8 });
        await vi.waitFor(() => expect(server.entry(id)).toMatchObject({ level: 8 }));
        await flushed();
        expect(readRosterRows()?.unbacked).toEqual([]);
    });

    // ─── when nothing may be sent ───

    it.each([
        ['a server that keeps no rows', () => rows().serverSaid(ACCOUNT, { savedAt: 'x' })],
        ['a server that never answered', () => undefined],
        ['an answer for another account', () => rows().serverSaid(7, { rosterRows: { generation: 0, seq: 0 } })],
    ])('sends nothing for %s, and marks no PUT', async (_what, said) => {
        said();
        const held = await roster();
        rows().agreed({ account: ACCOUNT, server: held, device: held, stored: true });
        await save().addToRoster('Vulpix', 7);
        await pause(80);
        expect(server.batches).toEqual([]);
        expect(readRosterRows()).toBeNull();
        expect(rows().beforePut(ACCOUNT, false)).toBeNull();
    });

    it('stops when the server says it keeps no rows any more', async () => {
        await begin();
        rows().serverSaid(ACCOUNT, { savedAt: 'x' });
        await save().addToRoster('Vulpix', 7);
        await pause(80);
        expect(server.batches).toEqual([]);
        expect(readRosterRows()).toBeNull();
    });

    it('stops when the session is gone, and goes on from there when it is back', async () => {
        await begin();
        user = null;
        const { id } = await save().addToRoster('Vulpix', 7);
        await pause(80);
        expect(server.batches).toEqual([]);

        user = { id: ACCOUNT };
        const held = await roster();
        rows().agreed({ account: ACCOUNT, server: held, device: held });
        await vi.waitFor(() => expect(server.entry(id)).toBeTruthy());
    });

    it('holds a batch while a dungeon run is in play, until a PUT asks for it', async () => {
        await begin();
        playing = true;
        const { id } = await save().addToRoster('Vulpix', 7);
        await pause(80);
        expect(server.batches).toEqual([]);
        expect(await rows().beforePut(ACCOUNT, false)).toBe('push');
        expect(server.entry(id)).toBeTruthy();
    });

    // ─── a replaced save ───

    it('never sends the wipe of an import, in this tab or another', async () => {
        await begin();
        const wiped = await roster();
        const epoch = readRosterRows()!.epoch;
        await db.replaceSave(async () => {
            expect(readRosterRows()).toBeNull();
            for (const doc of await (await db.collections()).pmdRoster.find().exec()) await doc.remove();
        });
        await pause(80);
        expect(server.batches).toEqual([]);

        // The next run starts from the save that came in, and the old Pokémon are none of its business.
        const incoming: PmdSaveBlob['roster'] = [{ ...wiped[0]!, id: 'incoming' }];
        await (await db.collections()).pmdRoster.insert({ ...incoming[0]!, heldItem: null } as PmdRosterEntry);
        rows().agreed({ account: ACCOUNT, server: incoming, device: incoming });
        await vi.waitFor(() => expect(readRosterRows()?.started).toBe(true));
        expect(readRosterRows()!.epoch).not.toBe(epoch);
        await flushed();
        expect(server.batches).toEqual([]);
    });

    it('stops when another tab replaced the save, before its deletes could leave', async () => {
        await begin();
        localStorage.removeItem(rosterRowsKey());
        for (const entry of await save().getRoster()) await (await (await db.collections()).pmdRoster.findOne(entry.id).exec())!.remove();
        await pause(80);
        expect(server.batches).toEqual([]);
    });

    it('at a start without a PUT, lets the server\'s newer row win over an entry that differs', async () => {
        const held = await roster();
        server.storeWhole(held);
        const { id } = await named('Pikachu');
        server.put({ ...server.entry(id)!, level: 50 });
        rows().serverSaid(ACCOUNT, { rosterRows: { generation: 0, seq: 3 } });
        rows().agreed({ account: ACCOUNT, server: [server.entry(id)!, held.find(entry => entry.id !== id)!], device: held });
        await vi.waitFor(async () => expect((await named('Pikachu')).level).toBe(50));
        expect(server.changes).toEqual([expect.objectContaining({ id, baseHash: null })]);
    });

    it('leaves a save the next roster schema version opens and migrates', async () => {
        await begin();
        const { id } = await named('Pikachu');
        await save().updateRosterEntry(id, { level: 6 });
        await flushed();
        rows().pause();
        await page.close();
        const next = await openSaveDatabase({
            name: page.name,
            storage: rosterSaveStorage,
            collections: withTestSchemaBump(saveCollections({ info: () => {} }), 'pmdRoster'),
            multiInstance: false,
        });
        const migrated = await next.collections['pmdRoster']!.find().exec();
        expect(migrated.map(doc => doc.toJSON())).toEqual(expect.arrayContaining([expect.objectContaining({ id, level: 6 })]));
        expect(migrated).toHaveLength(2);
        await closeSaveDatabase(next);
    });

    // ─── beside the PUT ───

    it('marks no PUT it could not get the rows up to date for, and sends nothing until that PUT is over', async () => {
        restore();
        restore = fastRosterRows({ putWaitMs: 40 });
        await begin();
        let answer!: () => void;
        server.gate = new Promise<void>(resolve => (answer = resolve));
        const { id } = await save().addToRoster('Vulpix', 7);
        await vi.waitFor(() => expect(server.batches).toHaveLength(1));
        expect(await rows().beforePut(ACCOUNT, false)).toBeUndefined();
        answer();
        await save().updateRosterEntry(id, { level: 8 });
        await pause(80);
        expect(server.batches).toHaveLength(1);

        // Refused: the same run goes on.
        rows().afterPut('answered');
        await vi.waitFor(() => expect(server.entry(id)).toMatchObject({ level: 8 }));
        expect(readRosterRows()?.started).toBe(true);
    });

    it('starts over after a PUT whose answer was lost', async () => {
        await begin();
        expect(await rows().beforePut(ACCOUNT, true)).toBeUndefined();
        rows().afterPut('unknown');
        await save().addToRoster('Vulpix', 7);
        await pause(80);
        expect(server.batches).toEqual([]);
        expect(readRosterRows()).toBeNull();
    });

    it('pushes a change made while the PUT was out, against what the PUT stored', async () => {
        await begin();
        const { id } = await named('Pikachu');
        expect(await rows().beforePut(ACCOUNT, true)).toBeUndefined();
        const stored = await roster();
        await save().updateRosterEntry(id, { level: 6 });
        server.storeWhole(stored);
        rows().agreed({ account: ACCOUNT, server: stored, device: stored, stored: true });
        rows().afterPut('answered');
        await vi.waitFor(() => expect(server.entry(id)).toMatchObject({ level: 6 }));
        expect((await named('Pikachu')).level).toBe(6);
    });

    it('forgets the rows of a slot the server replaced', async () => {
        await begin();
        server.generation = 3;
        await save().addToRoster('Vulpix', 7);
        await vi.waitFor(() => expect(readRosterRows()).toBeNull());
        expect(server.batches).toHaveLength(1);
    });

    it('gives up for the page, and reports it, when the server calls a batch malformed', async () => {
        await begin();
        server.refuse.push({ status: 400, body: { message: 'bad' } });
        await save().addToRoster('Vulpix', 7);
        await vi.waitFor(() => expect(crashes.wheres()).toEqual(['sync/roster-rows']));
        expect(rows().beforePut(ACCOUNT, false)).toBeNull();
    });
});
