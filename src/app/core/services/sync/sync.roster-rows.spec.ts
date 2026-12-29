import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { IQ_SKILLS_OFF_LIMIT, PmdRosterEntrySchema, PmdSaveBlobSchema, SAVE_LIMITS, hashString, saveBlobHash, type PmdSaveBlob } from '@singularity/pmd-contracts';
import { PAGE_RELOAD } from '../../../shared/lib/page/page-reload';
import { provideFakeAuthSession, type FakeAuthServer } from '../../../../testing/fake-auth-session';
import { provideFakePmdSave, type SaveApiRequest } from '../../../../testing/fake-pmd-save';
import type { PmdApiAnswer } from '../../../../testing/pmd-api-testing';
import { startPmdAuth } from '../auth/pmd-auth.providers';
import { LAST_USER_HINT_KEY, PmdAuthService } from '../auth/pmd-auth.service';
import { DatabaseService } from '../database/database.service';
import { SaveService } from '../save/save.service';
import { readRosterRows, rosterRowsKey } from './roster-rows/roster-rows-record';
import { ROSTER_ROWS_SYNC } from './roster-rows/roster-rows-sync';
import { RosterRowsService } from './roster-rows/roster-rows.service';
import { FakeRosterServer, closeRosterSaves, fastRosterRows, openRosterSave } from './roster-rows/roster-rows.testing';
import { TransferNoticeService } from '../transfer/transfer-notice.service';
import { readLastSynced } from './last-synced';
import { progressHash, saveContentHash } from './save-content';
import { readParkedSave, writeSaveOwner } from './save-owner';
import { SyncService } from './sync.service';

/**
 * The roster as rows beside the save (doc 96 §9 steps 6 and 7, #7237 R-6,
 * R-7): its changes go up as rows while the save PUT still carries the whole
 * roster, and a restore reads the save without it and the rows after it.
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
    let gets: string[];
    let restore: () => void;
    let putStatus: number;
    /** Marked PUTs whose roster was not the rows'. */
    let disagreements: number;
    /** How often the other slot's save was asked for, and what to answer instead of it. */
    let otherSlotAsks: number;
    let otherSlotAnswer: PmdApiAnswer | null;

    const said = () => (keepsRows ? { rosterRows: api.said, slotRevision: api.generation } : {});

    function serve({ method, url, body }: SaveApiRequest): PmdApiAnswer | 'offline' | Promise<PmdApiAnswer | 'offline'> {
        if (url.includes('/pmd/roster')) return keepsRows ? api.respond({ method, url, body }) : { status: 404, body: {} };
        if (!url.includes('/pmd/save')) return { body: {} };
        if (method === 'GET' && new URL(url, 'https://api.test').searchParams.get('slot') === '2') {
            otherSlotAsks++;
            return otherSlotAnswer ?? { body: { blob: otherSlotBlob(), slot: 2, accountId: auth.user?.id } };
        }
        if (method === 'GET') {
            gets.push(url);
            const asRows = new URL(url, 'https://api.test').searchParams.has('rows');
            const roster = asRows ? [] : [...api.rows.values()].flatMap(row => (row.entry ? [row.entry] : []));
            return { body: { blob: cloud && keepsRows ? { ...cloud, roster } : cloud, accountId: auth.user?.id, ...said() } };
        }
        puts.push(body as Put);
        if (putStatus !== 200) return { status: putStatus, body: {} };
        const { rosterRows, basedOnRevision: _base, expectedAccountId: _account, ...blob } = body as Put & Record<string, unknown>;
        // Left out of what is stored, whoever sends it: another slot of the account holds it.
        const roster = blob.roster.filter(entry => !api.otherSlot.has(entry.id) && !api.anotherAccount.has(entry.id));
        // Only a roster the server reads is counted, and only another account's (`notReconciled`).
        const elsewhere = rosterRows === undefined ? blob.roster.filter(entry => api.anotherAccount.has(entry.id)).length : 0;
        const stripped = rosterRows === undefined && roster.length < blob.roster.length;
        cloud = (rosterRows === undefined ? { ...blob, roster } : { ...blob, roster: rowsAtPut(blob.roster) }) as PmdSaveBlob;
        if (keepsRows && rosterRows === undefined) api.storeWhole(roster);
        return { body: { savedAt: blob.savedAt, accountId: auth.user?.id, blob: stripped ? cloud : null, ...(elsewhere ? { registeredToAnotherAccount: elsewhere } : {}), ...said() } };
    }

    /** The account's other save slot: the Pokémon it holds, or no save at all. */
    function otherSlotBlob(): PmdSaveBlob | null {
        if (api.otherSlot.size === 0) return null;
        return { ...cloud!, slot: 2, roster: [...api.otherSlot].map(id => ({ ...cloud!.roster[0]!, id })) } as PmdSaveBlob;
    }

    /** What a marked PUT stores (`RosterRowsService.rosterAtPut`): the save's own list when it is the rows', else the rows in theirs. */
    function rowsAtPut(sent: PmdSaveBlob['roster']): PmdSaveBlob['roster'] {
        const live = [...api.rows.values()].flatMap(row => (row.entry ? [row.entry] : []));
        const same = sent.length === live.length && sent.every(entry => api.entry(entry.id));
        if (!same) disagreements++;
        return same ? sent : live;
    }

    beforeEach(async () => {
        localStorage.clear();
        disagreements = 0;
        otherSlotAsks = 0;
        otherSlotAnswer = null;
        restore = fastRosterRows();
        auth = { user: A, refreshStatus: 401 };
        api = new FakeRosterServer();
        keepsRows = true;
        cloud = null;
        puts = [];
        gets = [];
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

    // ─── move links and switched-off IQ skills, from a build that left them off the wire ───

    const known = { moveLinks: [true, false], iqSkillsOff: ['Item Catcher'] };

    /** The Pikachu here, linked and with a skill off. */
    async function arranged(): Promise<string> {
        const { id } = (await save().getRoster())[0]!;
        await save().updateRosterEntry(id, { moves: ['Growl', 'Thunder Shock', 'Quick Attack'], moveLinks: known.moveLinks });
        await save().setIqSkillOn(id, 'Item Catcher', false);
        return id;
    }

    /** The cloud as an older build left it: nothing says what is linked or off. */
    function cloudFromBefore(): void {
        const older = ({ moveLinks: _links, iqSkillsOff: _off, ...entry }: PmdSaveBlob['roster'][number]) => entry;
        cloud = { ...cloud!, roster: cloud!.roster.map(older) };
        for (const [id, row] of api.rows) if (row.entry) api.rows.set(id, { ...row, entry: older(row.entry) });
    }

    it('sends them with the first PUT after the update, whole, so the rows get them too', async () => {
        const id = await arranged();
        const sync = await boot();
        await started();
        TestBed.inject(RosterRowsService).pause();
        cloudFromBefore();
        const { wire: _wire, ...record } = readRosterRows()!;
        localStorage.setItem(rosterRowsKey(), JSON.stringify(record));

        expect(await sync.pushSnapshot()).toBe(true);
        expect(puts.at(-1)).not.toHaveProperty('rosterRows');
        expect(api.entry(id)).toMatchObject(known);
        await started();
        expect((await save().getRoster())[0]).toMatchObject(known);
    });

    it('asks nothing of a player whose cloud save only lacks them, and sends them', async () => {
        const id = await arranged();
        cloud = await TestBed.inject(SyncService).buildSaveBlob();
        api.storeWhole(cloud.roster);
        cloudFromBefore();
        const sync = await boot();
        expect(sync.conflict()).toBeNull();
        expect(puts).toHaveLength(1);
        expect(api.entry(id)).toMatchObject(known);
        expect((await save().getRoster())[0]).toMatchObject(known);
    });

    it('sends them after a restore of a save that lacks them', async () => {
        const id = await arranged();
        const sync = await boot();
        await started();
        cloudFromBefore();
        cloud = { ...cloud!, savedAt: '2027-01-01T00:00:00.000Z', roster: cloud!.roster.map(entry => ({ ...entry, level: 9 })) };
        api.storeWhole(cloud.roster);
        await sync.restoreFromServer(cloud);
        expect((await save().getRoster())[0]).toMatchObject({ level: 9, ...known });
        await vi.waitFor(() => expect(api.entry(id)).toMatchObject({ level: 9, ...known }));
    });

    it('imports a list of switched-off IQ skills longer than this save keeps, down to the skills it knows', async () => {
        const blob = await TestBed.inject(SyncService).buildSaveBlob();
        const iqSkillsOff = Array.from({ length: IQ_SKILLS_OFF_LIMIT - 1 }, (_, i) => `Skill ${i} `.padEnd(SAVE_LIMITS.nameMax, 'x'));
        const incoming = PmdSaveBlobSchema.parse({ ...blob, roster: [{ ...blob.roster[0]!, iqSkillsOff: [...iqSkillsOff, 'Item Catcher'] }] });
        await save().importBlob(incoming);
        expect((await save().getRoster())[0]).toMatchObject({ iqSkillsOff: ['Item Catcher'] });
    });

    // ─── a Pokémon another save slot holds: never stored here (2026-12-27, one account's 57) ───

    /** Would api-time mint a world ticket, or hold a daily's team, for `named`: is it the save as stored? */
    const namesStored = async (named: { blobHash: string } | null) => named !== null && named.blobHash === (await saveBlobHash(cloud));

    it('names the save as stored when the server leaves out a Pokémon another slot holds, from the first PUT on', async () => {
        const { id } = await save().addToRoster('Vulpix', 7, { id: '11111111-2222-4333-8444-555555555555', registeredAt: '2026-12-01T00:00:00.000Z' });
        api.otherSlot.add(id);
        const sync = await boot();
        expect(await namesStored(await sync.worldTicketSave())).toBe(true);
        await started();
        await vi.waitFor(() => expect(readRosterRows()?.unbacked).toEqual([id]));

        await save().addToRoster('Eevee', 5);
        expect(await namesStored(await sync.worldTicketSave())).toBe(true);
        expect(puts.at(-1)!.rosterRows).toBe('push');
        expect(puts.at(-1)!.roster.map(entry => entry.species).sort()).toEqual(['Eevee', 'Pikachu']);
        expect(disagreements).toBe(0);
        // Nothing on this device is taken away for it.
        expect((await save().getRoster()).map(entry => entry.species).sort()).toEqual(['Eevee', 'Pikachu', 'Vulpix']);
    });

    it('mends a device that took such a Pokémon for stored before this build', async () => {
        const { id } = await save().addToRoster('Vulpix', 7, { id: '11111111-2222-4333-8444-555555555555', registeredAt: '2026-12-01T00:00:00.000Z' });
        const sync = await boot();
        await started();
        TestBed.inject(RosterRowsService).pause();
        // The record of a build that never read what the server left out.
        const older = hashString(Object.keys(PmdRosterEntrySchema.shape).sort().join());
        localStorage.setItem(rosterRowsKey(), JSON.stringify({ ...readRosterRows()!, wire: older }));
        api.otherSlot.add(id);
        api.put(null, id, 'foreign');
        cloud = { ...cloud!, roster: cloud!.roster.filter(entry => entry.id !== id) };

        expect(await namesStored(await sync.worldTicketSave())).toBe(true);
        await started();
        expect(await namesStored(await sync.worldTicketSave())).toBe(true);
        expect(disagreements).toBe(0);
        expect(await save().getRoster()).toHaveLength(2);
    });

    it('sends every Pokémon of an ordinary slot, and names the save as sent', async () => {
        const sync = await boot();
        await started();
        await save().addToRoster('Eevee', 5);
        expect(await namesStored(await sync.worldTicketSave())).toBe(true);
        expect(puts.at(-1)!.roster).toHaveLength(2);
        expect(readRosterRows()?.unbacked).toEqual([]);
    });

    // ─── a Pokémon registered to another account: said, and never touched ───

    const notice = () => TestBed.inject(TransferNoticeService).notice();
    const elsewhereLine = (count: number) => ({
        key: count === 1 ? 'transfer.sync.registeredElsewhereOne' : 'transfer.sync.registeredElsewhereMany',
        params: { count },
        action: 'contact-support',
    });

    /** `count` registered Pokémon on this device's roster. */
    async function registered(count: number): Promise<string[]> {
        const added: string[] = [];
        for (let index = 1; index <= count; index++) {
            const id = `11111111-2222-4333-8444-${String(index).padStart(12, '0')}`;
            await save().addToRoster('Vulpix', 7, { id, registeredAt: '2026-12-01T00:00:00.000Z' });
            added.push(id);
        }
        return added;
    }

    /** Whatever a push or a row answer set off about the line is over. */
    const told = () => new Promise(resolve => setTimeout(resolve, 60));

    it('keeps saying how many another account holds once the roster goes up as rows, and names the save as stored', async () => {
        const theirs = await registered(2);
        for (const id of theirs) api.anotherAccount.add(id);
        const sync = await boot();
        // The first PUT is whole, and its answer counts them.
        expect(notice()).toEqual(elsewhereLine(2));
        await started();
        await vi.waitFor(() => expect([...(readRosterRows()?.foreign ?? [])].sort()).toEqual(theirs));

        await save().addToRoster('Eevee', 5);
        expect(await namesStored(await sync.worldTicketSave())).toBe(true);
        expect(puts.at(-1)!.rosterRows).toBe('push');
        expect(puts.at(-1)!.roster.map(entry => entry.species).sort()).toEqual(['Eevee', 'Pikachu']);
        expect(disagreements).toBe(0);
        await told();
        expect(notice()).toEqual(elsewhereLine(2));
        expect(await save().getRoster()).toHaveLength(4);
    });

    it('says it when a row answer is the first to know, once for each count, until none is left', async () => {
        const [first, second] = await registered(2);
        const sync = await boot();
        await started();
        expect(notice()).toBeNull();

        api.anotherAccount.add(first!);
        await save().updateRosterEntry(first!, { level: 8 });
        expect(await sync.pushSnapshot()).toBe(true);
        expect(puts.at(-1)!.rosterRows).toBe('push');
        await vi.waitFor(() => expect(notice()).toEqual(elsewhereLine(1)));
        TestBed.inject(TransferNoticeService).dismiss();

        await save().addToRoster('Eevee', 5);
        expect(await sync.pushSnapshot()).toBe(true);
        await told();
        expect(notice()).toBeNull();

        // Another device pushed the second one, and was refused: this one reads the tombstone.
        api.anotherAccount.add(second!);
        api.put(null, second!, 'foreign');
        await save().addToRoster('Eevee', 5);
        expect(await sync.pushSnapshot()).toBe(true);
        await vi.waitFor(() => expect(notice()).toEqual(elsewhereLine(2)));
        // Each Pokémon was looked for in the other slot once.
        expect(otherSlotAsks).toBe(2);

        await save().removeFromRoster([first!]);
        expect(await sync.pushSnapshot()).toBe(true);
        await vi.waitFor(() => expect(notice()).toEqual(elsewhereLine(1)));
        await save().removeFromRoster([second!]);
        expect(await sync.pushSnapshot()).toBe(true);
        await vi.waitFor(() => expect(notice()).toBeNull());
    });

    it('counts none the account\'s own other slot holds, as a PUT does', async () => {
        const [mine, theirs] = await registered(2);
        api.otherSlot.add(mine!);
        const sync = await boot();
        await started();
        await vi.waitFor(() => expect(readRosterRows()?.foreign).toEqual([mine]));
        expect(await sync.pushSnapshot()).toBe(true);
        await vi.waitFor(() => expect(otherSlotAsks).toBe(1));
        await told();
        expect(notice()).toBeNull();

        api.anotherAccount.add(theirs!);
        await save().updateRosterEntry(theirs!, { level: 8 });
        expect(await sync.pushSnapshot()).toBe(true);
        await vi.waitFor(() => expect(notice()).toEqual(elsewhereLine(1)));
        expect(readRosterRows()?.foreign).toHaveLength(2);
    });

    it('says nothing until it knows what the other slot holds, and then with the next push', async () => {
        const [id] = await registered(1);
        const sync = await boot();
        await started();
        otherSlotAnswer = { status: 503, body: {} };
        api.anotherAccount.add(id!);
        await save().updateRosterEntry(id!, { level: 8 });
        expect(await sync.pushSnapshot()).toBe(true);
        await vi.waitFor(() => expect(otherSlotAsks).toBeGreaterThan(0));
        await told();
        expect(notice()).toBeNull();

        otherSlotAnswer = null;
        expect(await sync.pushSnapshot()).toBe(true);
        await vi.waitFor(() => expect(notice()).toEqual(elsewhereLine(1)));
    });

    it('tells a player whose device left them out before the reason was kept', async () => {
        const [id] = await registered(1);
        const sync = await boot();
        await started();
        api.anotherAccount.add(id!);
        await save().updateRosterEntry(id!, { level: 8 });
        expect(await sync.pushSnapshot()).toBe(true);
        await vi.waitFor(() => expect(notice()).toEqual(elsewhereLine(1)));
        TestBed.inject(TransferNoticeService).dismiss();
        TestBed.inject(RosterRowsService).pause();
        const { foreign: _reason, ...older } = readRosterRows()!;
        localStorage.setItem(rosterRowsKey(), JSON.stringify(older));

        // Started over from a whole PUT, and the rows say it again.
        expect(await sync.pushSnapshot()).toBe(true);
        expect(puts.at(-1)).not.toHaveProperty('rosterRows');
        await started();
        expect(readRosterRows()).toMatchObject({ unbacked: [id], foreign: [id] });
        expect(await namesStored(await sync.worldTicketSave())).toBe(true);
        expect(await save().getRoster()).toHaveLength(2);
    });

    // ─── the pull (doc 96 §13) ───

    const ids = async () => (await save().getRoster()).map(entry => entry.id);
    const rowIds = () => [...api.rows.values()].filter(row => row.entry).map(row => row.id).sort();

    /** Another device's save in the cloud: `count` Pokémon of its own, as rows. */
    async function theirCloud(count: number, savedAt = '2027-01-01T00:00:00.000Z'): Promise<PmdSaveBlob> {
        const mine = await TestBed.inject(SyncService).buildSaveBlob();
        const roster = Array.from({ length: count }, (_, index) => ({
            ...mine.roster[0]!, id: `cloud-${String(index).padStart(4, '0')}`, partySlot: index === 0 ? 0 : -1, level: 9,
        }));
        const { verifiedBase: _none, ...blob } = mine;
        api.storeWhole(roster);
        cloud = { ...blob, roster, savedAt };
        return cloud;
    }

    /** A new install: nothing played here yet. */
    async function emptyDevice(): Promise<void> {
        await save().resetSave();
    }

    it('restores a save whose roster comes in pages, and pushes none of it back', async () => {
        await theirCloud(7);
        await emptyDevice();
        api.pageSize = 3;
        await boot();
        expect(gets).toEqual(['/api/pmd/save?rows=true']);
        expect(api.pulls).toHaveLength(3);
        expect(await ids()).toEqual(rowIds());
        await started();
        await new Promise(resolve => setTimeout(resolve, 60));
        expect(api.batches).toEqual([]);
        expect(puts).toEqual([]);
        // Read once: the push goes on from where the restore read to.
        expect(api.pulls).toHaveLength(3);
    });

    it('restores a full roster with one write, not one a Pokémon', async () => {
        await theirCloud(1_000);
        await emptyDevice();
        const { pmdRoster } = await TestBed.inject(DatabaseService).collections();
        const bulk = vi.spyOn(pmdRoster, 'bulkInsert');
        const single = vi.spyOn(pmdRoster, 'insert');
        await boot();
        expect(api.pulls).toHaveLength(10);
        expect(await ids()).toHaveLength(1_000);
        expect(bulk).toHaveBeenCalledTimes(1);
        expect(single).not.toHaveBeenCalled();
    });

    it('imports a save that lists one Pokémon twice, once', async () => {
        const blob = await TestBed.inject(SyncService).buildSaveBlob();
        const [entry] = blob.roster;
        await save().importBlob({ ...blob, roster: [entry!, { ...entry!, level: 12 }] });
        expect(await save().getRoster()).toEqual([expect.objectContaining({ id: entry!.id, level: 12 })]);
    });

    it('replaces nothing when a page gets no answer, and restores at the next try', async () => {
        await theirCloud(7);
        await emptyDevice();
        api.pageSize = 3;
        api.refusePulls.push(null, 'offline');
        const sync = await boot();
        expect(await ids()).toEqual([]);
        expect(puts).toEqual([]);
        expect(await sync.readyForPlay()).toBe('ready');
        expect(await ids()).toEqual(rowIds());
    });

    it('takes a Pokémon that changed or left between two pages as it is at the end', async () => {
        await theirCloud(5);
        await emptyDevice();
        api.pageSize = 2;
        api.pageRead = () => {
            api.pageRead = null;
            api.put({ ...api.entry('cloud-0000')!, level: 33 });
            api.put(null, 'cloud-0001');
        };
        await boot();
        expect(await ids()).toEqual(['cloud-0000', 'cloud-0002', 'cloud-0003', 'cloud-0004']);
        expect((await save().getRoster())[0]).toMatchObject({ level: 33 });
    });

    it('asks for the save again when the slot is replaced between the save and its rows', async () => {
        await theirCloud(3);
        await emptyDevice();
        api.refusePulls.push({ status: 409, body: { code: 'save.superseded', generation: 1 } });
        await boot();
        expect(gets).toHaveLength(2);
        expect(await ids()).toEqual(rowIds());
    });

    it('asks for the whole save from a server whose rows it cannot read', async () => {
        await theirCloud(3);
        await emptyDevice();
        api.refusePulls.push({ status: 404, body: {} });
        await boot();
        expect(gets).toEqual(['/api/pmd/save?rows=true', '/api/pmd/save']);
        expect(await ids()).toEqual(rowIds());
    });

    it('asks for an old server\'s save once, roster and all', async () => {
        await theirCloud(3);
        keepsRows = false;
        await emptyDevice();
        await boot();
        expect(gets).toHaveLength(1);
        expect(api.pulls).toEqual([]);
        expect(await ids()).toEqual(rowIds());
    });

    it('adopts the slot\'s new save, all its rows, when a row push is told it was replaced', async () => {
        const sync = await boot();
        await started();
        api.rows.clear();
        api.generation = 4;
        await theirCloud(5);
        await save().addToRoster('Vulpix', 7);
        await vi.waitFor(async () => expect(await ids()).toEqual(rowIds()));
        await sync.settled();
        await vi.waitFor(() => expect(readRosterRows()).toMatchObject({ generation: 4, started: true }));
        expect(TestBed.inject(TransferNoticeService).notice()?.key).toBe('transfer.sync.adopted');
        expect(puts).toHaveLength(1);
        // The refused batch, and nothing of the save that was replaced after it.
        expect(api.batches).toHaveLength(1);
    });

    it('reads another account\'s rows from the start, and keeps this account\'s save whole on the device', async () => {
        await boot();
        await started();
        const mine = await save().getRoster();
        api.rows.clear();
        await theirCloud(4);
        api.pulls.length = 0;
        auth.user = { id: 7, email: 'b@example.com' };
        api.account = 7;
        const before = api.batches.length;
        TestBed.inject(PmdAuthService).recheckSession();
        await vi.waitFor(async () => expect(await ids()).toEqual(rowIds()));
        expect(api.pulls[0]).toBe(0);
        expect((readParkedSave(A.id)!.blob as PmdSaveBlob).roster.map(entry => entry.id)).toEqual(mine.map(entry => entry.id));
        await vi.waitFor(() => expect(readRosterRows()).toMatchObject({ account: 7, started: true }));
        expect(api.batches).toHaveLength(before);
    });

    it('takes in what another device pushed with the next PUT, and has nothing to send for it', async () => {
        const sync = await boot();
        await started();
        api.put({ ...cloud!.roster[0]!, id: 'theirs', species: 'Eevee', dexNo: 133, partySlot: -1 });
        expect(await sync.pushSnapshot()).toBe(true);
        await vi.waitFor(async () => expect(await ids()).toContain('theirs'));
        await vi.waitFor(async () => {
            const local = await sync.buildSaveBlob();
            expect(readLastSynced()).toMatchObject({ contentHash: saveContentHash(local), progressHash: progressHash(local) });
        });
        expect(api.batches).toEqual([]);
    });
});
