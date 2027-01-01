import { TestBed } from '@angular/core/testing';
import { ROSTER_ROWS, type PmdSaveBlob } from '@singularity/pmd-contracts';
import { getUnderlyingPersistentStorage } from 'rxdb';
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
import { SavePushedEvents } from '../save-pushed';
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
                ...provideFakePmdSave(request => server.respond(request)),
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
    /** The Guild Register minted this one. */
    const seal = async (species: string) => {
        const { pmdRoster } = await db.collections();
        await (await pmdRoster.findOne((await named(species)).id).exec())!.incrementalPatch({ registered: true });
    };
    const pause = (ms: number) => new Promise(resolve => setTimeout(resolve, ms));

    /** The save was just PUT whole: the server's rows are this roster. */
    async function begin(): Promise<void> {
        const held = await roster();
        server.storeWhole(held);
        rows().serverSaid(ACCOUNT, { rosterRows: server.said });
        rows().agreed({ account: ACCOUNT, server: held, device: held, stored: true });
        await vi.waitFor(() => expect(readRosterRows()?.started).toBe(true));
    }

    /** What `SyncService` hears. */
    const listener = () => ({
        superseded: vi.fn(),
        pulling: async () => () => undefined,
        corrected: vi.fn(),
        foreignChanged: vi.fn(),
    });

    /** Everything waiting is up. */
    async function flushed(): Promise<void> {
        await vi.waitFor(async () => expect(await rows().beforePut(ACCOUNT, false)).toBe(true));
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
        await vi.waitFor(() => expect(readRosterRows()).toMatchObject({ unbacked: [id], foreign: [id] }));
        await flushed();
        expect(await named('Eevee')).toMatchObject({ level: 6 });
    });

    it('adopts a value the server clamped, and says which Pokémon it was', async () => {
        await begin();
        const heard = listener();
        rows().listen(heard);
        const { id } = await named('Eevee');
        server.clamp = entry => ({
            entry: { ...entry, level: 40 },
            clamps: [{ path: 'level', before: entry.level, after: 40 }],
        });
        await save().updateRosterEntry(id, { level: 50 });
        await vi.waitFor(async () => expect(await named('Eevee')).toMatchObject({ level: 40 }));
        expect(heard.corrected.mock.calls).toEqual([
            [[{ path: 'roster.0.level', before: 50, after: 40, subject: 'Eevee' }]],
        ]);
        await flushed();
        expect(server.batches).toHaveLength(1);
    });

    it('says a clamped value even when the row left out what this device knows, and was written again with it', async () => {
        const { id } = await named('Pikachu');
        await save().updateRosterEntry(id, { moves: ['Growl', 'Thunder Shock'], moveLinks: [true] });
        await begin();
        const heard = listener();
        rows().listen(heard);
        server.clamp = ({ moveLinks: _links, ...entry }) => {
            server.clamp = null;
            return { entry: { ...entry, level: 40 }, clamps: [{ path: 'level', before: entry.level, after: 40 }] };
        };
        await save().updateRosterEntry(id, { level: 50 });
        await vi.waitFor(async () => expect(await named('Pikachu')).toMatchObject({ level: 40, moveLinks: [true] }));
        expect(server.entry(id)).toMatchObject({ level: 40, moveLinks: [true] });
        expect(heard.corrected.mock.calls).toEqual([[[{ path: 'roster.0.level', before: 50, after: 40, subject: 'Pikachu' }]]]);
    });

    it('says the register moved when a sealed Pokémon went up, and only then', async () => {
        await seal('Eevee');
        await begin();
        const mirror = vi.fn();
        const pushed = vi.fn();
        TestBed.inject(SavePushedEvents).listenMirror(mirror);
        TestBed.inject(SavePushedEvents).listen(pushed);
        await save().updateRosterEntry((await named('Pikachu')).id, { level: 6 });
        await flushed();
        expect(server.batches).toHaveLength(1);
        expect(mirror).not.toHaveBeenCalled();

        await save().updateRosterEntry((await named('Eevee')).id, { level: 6 });
        await flushed();
        expect(mirror).toHaveBeenCalledTimes(1);
        // No save was stored by it.
        expect(pushed).not.toHaveBeenCalled();
    });

    it('asks again about the register when the answer to a sealed change was lost', async () => {
        await seal('Eevee');
        await begin();
        const mirror = vi.fn();
        TestBed.inject(SavePushedEvents).listenMirror(mirror);
        server.loseAnswers = 1;
        await save().updateRosterEntry((await named('Eevee')).id, { level: 6 });
        await vi.waitFor(() => expect(mirror).toHaveBeenCalledTimes(1));
        expect(server.batches).toHaveLength(2);
    });

    it('keeps a recruit the full cloud roster has no room for, says so, and tries again with its next change', async () => {
        await begin();
        server.cap = 2;
        const { id } = await save().addToRoster('Vulpix', 7);
        await vi.waitFor(() => expect(readRosterRows()).toMatchObject({ unbacked: [id], foreign: [] }));
        expect(TestBed.inject(TransferNoticeService).notice()).toMatchObject({ key: ROSTER_ROWS_FULL_NOTICES.one, params: { count: 1 } });
        expect(await named('Vulpix')).toBeTruthy();

        server.cap = 3;
        await save().updateRosterEntry(id, { level: 8 });
        await vi.waitFor(() => expect(server.entry(id)).toMatchObject({ level: 8 }));
        await flushed();
        expect(readRosterRows()?.unbacked).toEqual([]);
    });

    it('says once that a start found Pokémon another account holds, and again when they come back', async () => {
        const foreignChanged = vi.fn(() => rows().foreign());
        rows().listen({ ...listener(), foreignChanged });
        const { id } = await named('Eevee');
        server.anotherAccount.add(id);
        const held = await roster();
        server.storeWhole(held.filter(entry => entry.id !== id));
        rows().serverSaid(ACCOUNT, { rosterRows: server.said });
        rows().agreed({ account: ACCOUNT, server: held.filter(entry => entry.id !== id), device: held, stored: true });
        // Still weighing: a part of the count is not the count.
        expect(rows().foreign()).toBeNull();
        await vi.waitFor(() => expect(rows().foreign()).toEqual(new Set([id])));
        await flushed();
        expect(foreignChanged.mock.results.map(({ value }) => value)).toEqual([new Set([id])]);

        // Support moved it to this account.
        server.anotherAccount.delete(id);
        server.rows.delete(id);
        await save().updateRosterEntry(id, { level: 6 });
        await vi.waitFor(() => expect(server.entry(id)).toMatchObject({ level: 6 }));
        await vi.waitFor(() => expect(rows().foreign()).toEqual(new Set()));
        expect(foreignChanged).toHaveBeenCalledTimes(2);
    });

    it('reads a record from before the reason was kept as not started, when it names an unbacked Pokémon', async () => {
        await begin();
        const { foreign: _none, ...older } = readRosterRows()!;
        localStorage.setItem(rosterRowsKey(), JSON.stringify(older));
        expect(readRosterRows()).toMatchObject({ started: true, unbacked: [], foreign: [] });
        localStorage.setItem(rosterRowsKey(), JSON.stringify({ ...older, unbacked: ['a', 7] }));
        expect(readRosterRows()).toMatchObject({ started: false, unbacked: ['a'], foreign: [] });
        localStorage.setItem(rosterRowsKey(), JSON.stringify({ ...older, unbacked: ['a'], foreign: 'a' }));
        expect(readRosterRows()).toMatchObject({ started: false, foreign: [] });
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
        expect(await rows().beforePut(ACCOUNT, false)).toBe(true);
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

    // ─── other devices' changes (doc 96 §13) ───

    /** A save PUT was answered, naming the highest row there is. */
    function answered(): void {
        rows().serverSaid(ACCOUNT, { rosterRows: server.said });
        rows().afterPut('answered');
    }

    const level = async (species: string) => (await named(species))?.level;

    it('asks for nothing while the server holds no row it has not read', async () => {
        await begin();
        answered();
        await pause(60);
        expect(server.pulls).toEqual([]);
    });

    it('takes in a recruit, a level and a release from another device, from where it had read to', async () => {
        await begin();
        const { id } = await named('Pikachu');
        const eevee = await named('Eevee');
        const from = server.seq;
        server.put({ ...server.entry(id)!, level: 30 });
        server.put({ ...server.entry(id)!, id: 'theirs', species: 'Vulpix', dexNo: 37, partySlot: -1 });
        server.put(null, eevee.id);
        answered();
        await vi.waitFor(async () => expect((await roster()).map(entry => entry.species).sort()).toEqual(['Pikachu', 'Vulpix']));
        await vi.waitFor(async () => expect(await level('Pikachu')).toBe(30));
        expect(server.pulls).toEqual([from]);
        await flushed();
        expect(server.batches).toEqual([]);

        // Its next change goes up against the row that came down.
        await save().updateRosterEntry('theirs', { level: 8 });
        await flushed();
        expect(server.entry('theirs')).toMatchObject({ level: 8 });
        // …and what this device pushed itself is no news.
        answered();
        await vi.waitFor(() => expect(server.pulls).toHaveLength(2));
        await pause(40);
        expect(server.changes).toHaveLength(1);
    });

    // ─── a fusion (doc 113 §4) ───

    /** A Kyurem here, and a Zekrom in the box. */
    async function pair(): Promise<{ kyurem: string; zekrom: string }> {
        const kyurem = await save().addToRoster('Kyurem', 50);
        const zekrom = await save().addToRoster('Zekrom', 50);
        for (const { id } of [kyurem, zekrom]) await save().updateRosterEntry(id, { partySlot: -1 });
        return { kyurem: kyurem.id, zekrom: zekrom.id };
    }

    it('pushes fusing and separating as one change each, to the one Pokémon', async () => {
        const { kyurem, zekrom } = await pair();
        await begin();
        await save().setFusedWith(kyurem, { id: zekrom, species: 'Zekrom' });
        await flushed();
        expect(server.entry(kyurem)?.fusedWith).toEqual({ id: zekrom, species: 'Zekrom' });
        await save().setFusedWith(kyurem, null);
        await flushed();
        expect('fusedWith' in server.entry(kyurem)!).toBe(false);
        expect(server.changes.map(change => change.id)).toEqual([kyurem, kyurem]);
    });

    it('takes in a pair another device caught and fused, whole, and repaints the one that changed', async () => {
        const { kyurem } = await pair();
        await begin();
        const seen: (string | undefined)[] = [];
        TestBed.inject(RosterIdentityService).changes.subscribe(({ after }) => seen.push(after.fusedWith?.id));
        const plain = server.entry(kyurem)!;
        server.put({ ...plain, fusedWith: { id: 'theirs', species: 'Reshiram' } });
        server.put({ ...plain, id: 'theirs', species: 'Reshiram', dexNo: 643 });
        answered();
        await vi.waitFor(async () => expect((await named('Kyurem')).fusedWith?.id).toBe('theirs'));
        await vi.waitFor(() => expect(seen).toEqual(['theirs']));
        await pause(60);
        expect((await named('Kyurem')).fusedWith?.id).toBe('theirs');
        expect(rows().whole()).toBe(true);
    });

    it('ends a fusion whose partner another device set free or put in its party, once all of that is in', async () => {
        const { kyurem, zekrom } = await pair();
        await save().setFusedWith(kyurem, { id: zekrom, species: 'Zekrom' });
        await begin();
        server.put({ ...server.entry(zekrom)!, partySlot: 2 });
        answered();
        await vi.waitFor(async () => expect('fusedWith' in (await named('Kyurem'))).toBe(false));
        expect((await named('Zekrom')).partySlot).toBe(2);
        await flushed();
        expect('fusedWith' in server.entry(kyurem)!).toBe(false);

        await save().updateRosterEntry(zekrom, { partySlot: -1 });
        await save().setFusedWith(kyurem, { id: zekrom, species: 'Zekrom' });
        await flushed();
        server.put(null, zekrom);
        answered();
        await vi.waitFor(async () => expect('fusedWith' in (await named('Kyurem'))).toBe(false));
    });

    it('is no whole roster while one row won over a change here and those beside it are unread', async () => {
        const { kyurem, zekrom } = await pair();
        await save().updateRosterEntry(zekrom, { partySlot: 2 });
        await begin();
        expect(rows().whole()).toBe(true);
        // Another device took Zekrom out of the party and fused the two; only Kyurem's row is met by a change here.
        server.put({ ...server.entry(zekrom)!, partySlot: -1 });
        server.put({ ...server.entry(kyurem)!, fusedWith: { id: zekrom, species: 'Zekrom' } });
        await save().updateRosterEntry(kyurem, { level: 51 });
        await vi.waitFor(async () => expect((await named('Kyurem')).fusedWith?.id).toBe(zekrom));
        expect((await named('Zekrom')).partySlot).toBe(2);
        expect(rows().whole()).toBe(false);

        answered();
        await vi.waitFor(async () => expect((await named('Zekrom')).partySlot).toBe(-1));
        await vi.waitFor(() => expect(rows().whole()).toBe(true));
        await pause(60);
        expect((await named('Kyurem')).fusedWith?.id).toBe(zekrom);
    });

    /** Links and switched-off IQ skills on the Pikachu here. */
    async function arranged(): Promise<string> {
        const { id } = await named('Pikachu');
        await save().updateRosterEntry(id, { moves: ['Growl', 'Thunder Shock', 'Quick Attack'], moveLinks: [true, false] });
        await save().setIqSkillOn(id, 'Item Catcher', false);
        return id;
    }

    it("keeps the links and IQ switches of a Pokémon whose own change is read back (player report 2026-12-24)", async () => {
        const id = await arranged();
        await begin();
        await save().updateRosterEntry(id, { level: 6 });
        await flushed();
        expect(server.entry(id)).toMatchObject({ level: 6 });
        answered();
        await vi.waitFor(() => expect(server.pulls).toHaveLength(1));
        await pause(60);
        expect(await named('Pikachu')).toMatchObject({ level: 6, moveLinks: [true, false], iqSkillsOff: ['Item Catcher'] });
    });

    it("keeps them when another device's row comes down or wins over a change here, by the moves they join", async () => {
        const id = await arranged();
        await begin();
        server.put({ ...server.entry(id)!, level: 30 });
        answered();
        await vi.waitFor(async () => expect(await level('Pikachu')).toBe(30));
        expect(await named('Pikachu')).toMatchObject({ moveLinks: [true, false], iqSkillsOff: ['Item Catcher'] });

        // Reordered there by an older build: the linked pair stands one slot down.
        server.put({ ...older(server.entry(id)!), level: 31, moves: ['Quick Attack', 'Growl', 'Thunder Shock'] });
        await save().updateRosterEntry(id, { xp: 5 });
        await vi.waitFor(async () => expect(await level('Pikachu')).toBe(31));
        expect(await named('Pikachu')).toMatchObject({ moveLinks: [false, true], iqSkillsOff: ['Item Catcher'] });
        // The server hears of them with the same push, before any pull.
        expect(server.entry(id)).toMatchObject({ level: 31, moveLinks: [false, true], iqSkillsOff: ['Item Catcher'] });
        expect(server.pulls).toHaveLength(1);
    });

    /** `entry` as a build from before the contract carried links and switched-off IQ skills wrote it. */
    function older({ moveLinks: _links, iqSkillsOff: _off, ...entry }: PmdSaveBlob['roster'][number]): PmdSaveBlob['roster'][number] {
        return entry;
    }

    /** The Pikachu's next change here goes up as one change the server takes. */
    async function nextChangeLands(id: string): Promise<void> {
        await flushed();
        const sent = server.changes.length;
        await save().updateRosterEntry(id, { xp: 77 });
        await flushed();
        expect(server.changes).toHaveLength(sent + 1);
        expect(server.entry(id)).toMatchObject({ xp: 77, moveLinks: [true, false], iqSkillsOff: ['Item Catcher'] });
        expect(await named('Pikachu')).toMatchObject({ xp: 77, moveLinks: [true, false], iqSkillsOff: ['Item Catcher'] });
    }

    describe('links and IQ switches the rows do not have yet', () => {
        /** The first start after an update: the server's rows were written before the fields. */
        async function firstStart(change: (entry: PmdSaveBlob['roster'][number]) => PmdSaveBlob['roster'][number]): Promise<string> {
            const id = await arranged();
            const held = await roster();
            const theirs = held.map(entry => (entry.id === id ? change(older(entry)) : entry));
            server.storeWhole(theirs);
            rows().serverSaid(ACCOUNT, { rosterRows: server.said });
            rows().agreed({ account: ACCOUNT, server: theirs, device: held, since: server.seq });
            await vi.waitFor(() => expect(server.entry(id)).toMatchObject({ moveLinks: [true, false], iqSkillsOff: ['Item Catcher'] }));
            return id;
        }

        it('go up at the first start, against the row the server has, with no conflict', async () => {
            const id = await firstStart(entry => entry);
            expect(server.changes).toEqual([
                { op: 'upsert', id, baseHash: expect.stringMatching(/^[0-9a-f]{64}$/), entry: wireEntry(await named('Pikachu')) },
            ]);
            await nextChangeLands(id);
        });

        it("go up on top of the server's row where that one won", async () => {
            const id = await firstStart(entry => ({ ...entry, level: 50 }));
            await flushed();
            // The change the row won over, then that row with what it left out.
            expect(server.changes.map(change => change.baseHash === null)).toEqual([true, false]);
            expect(server.entry(id)).toMatchObject({ level: 50 });
            expect(await named('Pikachu')).toMatchObject({ level: 50, moveLinks: [true, false], iqSkillsOff: ['Item Catcher'] });
            await nextChangeLands(id);
        });

        it('go up again after an older build wrote the row, and the pull takes the rest of it', async () => {
            const id = await arranged();
            await begin();
            server.put({ ...older(server.entry(id)!), level: 30 });
            answered();
            await vi.waitFor(async () => expect(await level('Pikachu')).toBe(30));
            expect(server.entry(id)).toMatchObject({ level: 30, moveLinks: [true, false], iqSkillsOff: ['Item Catcher'] });
            expect(server.changes).toHaveLength(1);
            await nextChangeLands(id);
        });

        it('go up at the next try when the answer to them is lost', async () => {
            const id = await arranged();
            await begin();
            server.put({ ...older(server.entry(id)!), level: 30 });
            server.refuse.push('offline');
            answered();
            await vi.waitFor(async () => expect(await level('Pikachu')).toBe(30));
            expect(server.entry(id)).toMatchObject({ level: 30, moveLinks: [true, false] });
            await nextChangeLands(id);
        });
    });

    it("takes another device's links and IQ switches over its own, everything back on included", async () => {
        const id = await arranged();
        await begin();
        server.put({ ...server.entry(id)!, moveLinks: [false, true], iqSkillsOff: ['Gap Prober'] });
        answered();
        await vi.waitFor(async () => expect(await named('Pikachu')).toMatchObject({ moveLinks: [false, true], iqSkillsOff: ['Gap Prober'] }));
        server.put({ ...server.entry(id)!, moveLinks: [false, false], iqSkillsOff: [] });
        // …over a change of its own too, which the server refuses.
        await save().updateRosterEntry(id, { level: 6, moveLinks: [true, true] });
        await vi.waitFor(async () => expect(await named('Pikachu')).toMatchObject({ level: 5, moveLinks: [false, false], iqSkillsOff: [] }));
        await flushed();
        expect(server.changes).toHaveLength(1);
    });

    it('starts over from a record of a build whose contract had other fields', async () => {
        await begin();
        const { wire: _wire, ...before } = readRosterRows()!;
        rows().pause();
        for (const record of [before, { ...before, wire: 1 }]) {
            localStorage.setItem(rosterRowsKey(), JSON.stringify(record));
            rows().serverSaid(ACCOUNT, { rosterRows: server.said });
            // The PUT goes whole, and the server makes its rows from it.
            expect(await rows().beforePut(ACCOUNT, false)).toBe(false);
            rows().afterPut('answered');
        }
    });

    it('goes on from its checkpoint on the next page', async () => {
        await begin();
        server.put({ ...server.entry((await named('Pikachu')).id)!, level: 30 });
        answered();
        await vi.waitFor(async () => expect(await level('Pikachu')).toBe(30));
        await flushed();
        const { seq } = server;
        rows().pause();
        await page.close();
        page = await openRosterSave(page.name);
        newPage();
        server.put({ ...server.entry((await named('Eevee')).id)!, level: 31 });
        const held = await roster();
        rows().serverSaid(ACCOUNT, { rosterRows: server.said });
        rows().agreed({ account: ACCOUNT, server: held, device: held });
        await vi.waitFor(async () => expect(await level('Eevee')).toBe(31));
        expect(server.pulls.at(-1)).toBe(seq);
    });

    it('leaves a Pokémon with a change of its own to the push, which the server settles', async () => {
        restore();
        restore = fastRosterRows({ settleMs: 200 });
        await begin();
        const { id } = await named('Pikachu');
        server.pageRead = () => save().updateRosterEntry(id, { level: 6 });
        server.put({ ...server.entry(id)!, level: 30 });
        answered();
        await vi.waitFor(() => expect(server.changes).toHaveLength(1));
        await vi.waitFor(async () => expect(await level('Pikachu')).toBe(30));
        expect(server.entry(id)).toMatchObject({ level: 30 });
    });

    it.each([
        ['not up yet', false],
        ['up already', true],
    ])('does not take a Pokémon that came back here (%s) for the one that had left', async (_when, up) => {
        await begin();
        const eevee = await named('Eevee');
        await save().removeFromRoster([eevee.id]);
        await flushed();
        server.put(null, eevee.id, 'brobot');
        // Home again while the page that still says it left is on its way.
        server.pageRead = async () => {
            server.pageRead = null;
            server.rows.delete(eevee.id);
            await (await db.collections()).pmdRoster.insert({ ...eevee });
            if (up) await vi.waitFor(() => expect(server.entry(eevee.id)).toBeTruthy());
        };
        answered();
        await vi.waitFor(() => expect(server.entry(eevee.id)).toBeTruthy());
        await pause(60);
        expect(TestBed.inject(TransferNoticeService).notice()).toBeNull();
        expect(await named('Eevee')).toBeTruthy();
        expect(server.entry(eevee.id)).toBeTruthy();
    });

    it('takes a Pokémon off that went to brobot elsewhere, says so, and leaves one another account holds', async () => {
        await begin();
        const { id } = await save().addToRoster('Vulpix', 7);
        await flushed();
        server.put(null, (await named('Eevee')).id, 'brobot');
        server.put(null, id, 'foreign');
        answered();
        await vi.waitFor(async () => expect(await named('Eevee')).toBeUndefined());
        expect(TestBed.inject(TransferNoticeService).notice()).toMatchObject({ key: 'transfer.sync.droppedOne', params: { species: 'Eevee' } });
        await vi.waitFor(() => expect(readRosterRows()).toMatchObject({ unbacked: [id], foreign: [id] }));
        expect(await named('Vulpix')).toBeTruthy();
    });

    it('never sends a delete the server told it of, a page closed right after it included', async () => {
        restore();
        restore = fastRosterRows({ settleMs: 5_000 });
        await begin();
        server.put(null, (await named('Eevee')).id);
        answered();
        await vi.waitFor(async () => expect(await named('Eevee')).toBeUndefined());
        await pause(60);
        rows().pause();
        await page.close();
        page = await openRosterSave(page.name);
        newPage();
        const held = await roster();
        rows().serverSaid(ACCOUNT, { rosterRows: server.said });
        rows().agreed({ account: ACCOUNT, server: held, device: held });
        await flushed();
        expect(server.changes).toEqual([]);
    });

    it('pushes the release of a Pokémon that had left and come back', async () => {
        await begin();
        const eevee = await named('Eevee');
        const entry = server.entry(eevee.id)!;
        server.put(null, eevee.id, 'brobot');
        answered();
        await vi.waitFor(async () => expect(await named('Eevee')).toBeUndefined());
        await flushed();
        server.put({ ...entry, level: 12 });
        answered();
        await vi.waitFor(async () => expect(await level('Eevee')).toBe(12));
        await flushed();
        await save().removeFromRoster([eevee.id]);
        await flushed();
        expect(server.rows.get(eevee.id)).toMatchObject({ entry: null, deletedReason: 'client' });
    });

    it('reads the whole roster again when its checkpoint is too old (410), and keeps what is not up yet', async () => {
        await begin();
        const pikachu = await named('Pikachu');
        const eevee = await named('Eevee');
        // Released elsewhere, and its tombstone swept since.
        server.rows.delete(eevee.id);
        server.put({ ...server.entry(pikachu.id)!, level: 30 });
        server.floorSeq = server.seq;
        server.pageRead = () => {
            server.pageRead = null;
            return save().addToRoster('Vulpix', 7);
        };
        const from = server.seq - 1;
        answered();
        await vi.waitFor(async () => expect((await roster()).map(entry => entry.species).sort()).toEqual(['Pikachu', 'Vulpix']));
        await vi.waitFor(async () => expect(await level('Pikachu')).toBe(30));
        expect(server.pulls.slice(0, 2)).toEqual([from, 0]);
        await vi.waitFor(async () => expect(server.entry((await named('Vulpix')).id)).toBeTruthy());
        expect(server.rows.has(eevee.id)).toBe(false);
    });

    it('brings in what a start against a roster that differs has never seen', async () => {
        const held = await roster();
        server.storeWhole(held);
        const theirs = { ...held[0]!, id: 'theirs', partySlot: -1 };
        server.put(theirs);
        rows().serverSaid(ACCOUNT, { rosterRows: server.said });
        rows().agreed({ account: ACCOUNT, server: [...held, theirs], device: held, since: server.seq });
        await vi.waitFor(async () => expect((await roster()).map(entry => entry.id)).toContain('theirs'));
    });

    it('asks when the page is looked at again, and never during a dungeon run', async () => {
        await begin();
        server.put({ ...server.entry((await named('Pikachu')).id)!, level: 30 });
        playing = true;
        document.dispatchEvent(new Event('visibilitychange'));
        answered();
        await pause(60);
        expect(server.pulls).toEqual([]);
        playing = false;
        await pause(20);
        document.dispatchEvent(new Event('visibilitychange'));
        await vi.waitFor(async () => expect(await level('Pikachu')).toBe(30));
    });

    it('goes on pushing when a pull gets no answer, and asks again at the next chance', async () => {
        await begin();
        server.put({ ...server.entry((await named('Pikachu')).id)!, level: 30 });
        server.refusePulls.push('offline');
        answered();
        await vi.waitFor(() => expect(server.pulls).toHaveLength(1));
        const { id } = await save().addToRoster('Vulpix', 7);
        await flushed();
        expect(server.entry(id)).toBeTruthy();
        answered();
        await vi.waitFor(async () => expect(await level('Pikachu')).toBe(30));
    });

    it('never writes a pulled row into the save that replaced the one it was for', async () => {
        await begin();
        server.put({ ...server.entry((await named('Pikachu')).id)!, id: 'theirs' });
        const replaced: Promise<void>[] = [];
        server.pageRead = () => {
            replaced.push(db.replaceSave(async () => {
                for (const doc of await (await db.collections()).pmdRoster.find().exec()) await doc.remove();
            }));
        };
        answered();
        await vi.waitFor(() => expect(replaced).toHaveLength(1));
        await Promise.all(replaced);
        await pause(80);
        expect(await roster()).toEqual([]);
        expect(server.batches).toEqual([]);
    });

    it('has a restore wait for pulled rows already being written, rather than land them in it', async () => {
        await begin();
        const { pmdRoster } = await db.collections();
        const storage = getUnderlyingPersistentStorage(pmdRoster.storageInstance);
        const write = storage.bulkWrite.bind(storage);
        const replaced: Promise<void>[] = [];
        vi.spyOn(storage, 'bulkWrite').mockImplementation(async (rows, context) => {
            if (context.startsWith('replication-downstream') && replaced.length === 0) {
                replaced.push(db.replaceSave(async () => {
                    for (const doc of await pmdRoster.find().exec()) await doc.remove();
                }));
                await pause(40);
            }
            return write(rows, context);
        });
        server.put({ ...server.entry((await named('Pikachu')).id)!, id: 'theirs' });
        answered();
        await vi.waitFor(() => expect(replaced).toHaveLength(1));
        await Promise.all(replaced);
        await pause(80);
        expect(await roster()).toEqual([]);
        expect(server.batches).toEqual([]);
    });

    it('tells of a replaced slot once, however often the server says so', async () => {
        const superseded = vi.fn();
        rows().listen({ ...listener(), superseded });
        for (let round = 0; round < 2; round++) {
            server.generation = 0;
            await begin();
            server.generation = 3;
            await save().updateRosterEntry((await named('Pikachu')).id, { level: 20 + round });
            await vi.waitFor(() => expect(readRosterRows()).toBeNull());
        }
        expect(superseded).toHaveBeenCalledTimes(1);
    });

    it('reads the whole roster once, then only what came after', async () => {
        server.storeWhole(await roster());
        const read = () => rows().readRoster(ACCOUNT, server.said);
        const first = await read();
        expect(first).toMatchObject({ kind: 'read', since: server.seq });
        expect(first.kind === 'read' && first.roster).toEqual(await roster());
        await read();
        expect(server.pulls).toEqual([0]);

        const { seq } = server;
        server.put(null, (await named('Eevee')).id);
        const second = await read();
        expect(second.kind === 'read' && second.roster.map(entry => entry.species)).toEqual(['Pikachu']);
        expect(server.pulls).toEqual([0, seq]);

        server.floorSeq = server.seq + 5;
        server.seq += 9;
        await read();
        expect(server.pulls).toEqual([0, seq, seq + 1, 0]);
        await rows().readRoster(ACCOUNT, { generation: 1, seq: 1 });
        expect(server.pulls.at(-1)).toBe(0);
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
        expect(await rows().beforePut(ACCOUNT, false)).toBe(false);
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
        expect(await rows().beforePut(ACCOUNT, true)).toBe(false);
        rows().afterPut('unknown');
        await save().addToRoster('Vulpix', 7);
        await pause(80);
        expect(server.batches).toEqual([]);
        expect(readRosterRows()).toBeNull();
    });

    it('pushes a change made while the PUT was out, against what the PUT stored', async () => {
        await begin();
        const { id } = await named('Pikachu');
        expect(await rows().beforePut(ACCOUNT, true)).toBe(false);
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
