import { TestBed } from '@angular/core/testing';
import { PmdSaveBlobSchema, type PmdSaveBlob } from '@singularity/pmd-contracts';
import { DatabaseService, type PmdRunState } from '../database/database.service';
import { SaveService } from '../save/save.service';
import { blobSuspendedRuns, suspendedRunKey } from '../save/suspended-runs';
import { FakeDatabaseService } from './restore-db.testing';
import { SyncService } from './sync.service';

/**
 * A wallet held by a run and the cloud save (doc 05 section 4's table, S25 to
 * S30 and S36; owner 2026-12-23, #7710). A run waiting on an SOS never leaves
 * its device, so the cloud copy counts what it holds as still in the purse,
 * from the SOS until the resume, and never names it on the run.
 *
 * The table's team: 200 went down with it, 50 earned since, 700 in the bank.
 */
const yes = () => true;
const DUNGEON = 'tiny-woods';

describe('the cloud save counts the wallet a run holds exactly once', () => {
    let db: FakeDatabaseService;
    let save: SaveService;
    let sync: SyncService;

    /** A device with its own empty database, over the same code. */
    function device(database = new FakeDatabaseService()) {
        TestBed.resetTestingModule();
        TestBed.configureTestingModule({ providers: [{ provide: DatabaseService, useValue: database }] });
        db = database;
        save = TestBed.inject(SaveService);
        sync = TestBed.inject(SyncService);
        return database;
    }

    const wire = async (): Promise<PmdSaveBlob> => PmdSaveBlobSchema.parse(JSON.parse(JSON.stringify(await sync.buildSaveBlob())));
    const row = async () => (await db.getRunState(DUNGEON))!;
    /** Purse, bank, held by the run on this device. */
    const poke = async () => {
        const profile = await save.getProfile();
        return [profile.money, profile.bankMoney ?? 0, (await db.getRunState(DUNGEON))?.walletAtCollapse ?? 0];
    };
    const inCloud = async () => {
        const { profile } = await wire();
        return [profile.money, profile.bankMoney];
    };

    async function freeze() {
        await db.saveRunState({ dungeonId: DUNGEON, runSeed: 1, floorNumber: 2, belly: 50, inventory: [], status: 'awaiting-rescue' });
        await save.holdSosWallets();
    }
    async function thaw() {
        const { id: _id, updatedAt: _at, ...rest } = await row();
        await db.saveRunState({ ...rest, status: 'active', rescueCode: 'CODE' });
    }

    beforeEach(async () => {
        device();
        await save.updateProfile({ teamName: 'Team Wire', money: 200, bankMoney: 700, storyFlags: {} });
    });

    it('S25 before the rescue, after it, after the resume, and once given up', async () => {
        await freeze();
        await save.earnMoney(50);
        expect(await inCloud()).toEqual([250, 700]);
        await thaw();
        expect(await inCloud()).toEqual([250, 700]);
        const [run] = blobSuspendedRuns(await wire())!;
        expect(run.dungeonId).toBe(DUNGEON);
        expect(JSON.stringify((await wire()).suspendedRuns)).not.toMatch(/walletAtCollapse|collapseSettlementId/);

        await save.resumeSosWallet(await row(), yes);
        expect(await inCloud()).toEqual([200, 750]);

        await db.clearRunState(DUNGEON);
        await freeze();
        expect(await inCloud()).toEqual([200, 750]);
        await save.settleFrozenCollapse(await row(), yes);
        expect(await inCloud()).toEqual([0, 750]);
    });

    it('S26 built while the wallet is on the move: into the run, back out of it, or home with it', async () => {
        const moves: [string, () => Promise<void>, () => Promise<unknown>, number][] = [
            ['freeze', async () => {}, freeze, 900],
            ['resume', freeze, async () => save.resumeSosWallet(await row(), yes), 900],
            ['abandon', async () => { await freeze(); await thaw(); }, async () => {
                await save.creditParkedRunMoney(await row());
                await db.clearRunState(DUNGEON);
            }, 900],
        ];
        for (const [name, before, move, whole] of moves) {
            // The move lands between two reads of one build: before the profile is read, or after it.
            for (const at of ['before the profile', 'after the profile'] as const) {
                device();
                await save.updateProfile({ teamName: 'Team Wire', money: 200, bankMoney: 700, storyFlags: {} });
                await before();
                const read = save.getProfile.bind(save);
                let moved = false;
                vi.spyOn(save, 'getProfile').mockImplementation(async () => {
                    if (moved) return read();
                    moved = true;
                    if (at === 'before the profile') { await move(); return read(); }
                    const old = await read();
                    await move();
                    return old;
                });
                const { profile } = await sync.buildSaveBlob();
                expect([name, at, profile.money + (profile.bankMoney ?? 0)]).toEqual([name, at, whole]);
            }
        }
    });

    it('S27 restored on the same device while the SOS waits: in the purse, and the SOS gone', async () => {
        await freeze();
        await save.earnMoney(50);
        await save.importBlob(await wire(), { keepSuspendedRuns: true });
        expect(await db.listRunStates()).toEqual([]);
        await save.holdSosWallets();
        expect(await poke()).toEqual([250, 700, 0]);
        expect(await inCloud()).toEqual([250, 700]);
    });

    it.each([
        ['the run stays (the server was never told of it)', false],
        ['the run is the cloud copy\'s again', true],
    ])('S27 restored after an all-clear, %s: in the purse, and the run holds none', async (_name, told) => {
        await freeze();
        await save.earnMoney(50);
        await thaw();
        const blob = await wire();
        await save.importBlob(blob, { keepSuspendedRuns: true, acceptedRuns: new Set(told ? [suspendedRunKey(await row())] : []) });
        expect((await row()).status).toBe('active');
        expect(await poke()).toEqual([250, 700, 0]);
        // The rescued run is resumed or abandoned from there like any other.
        await save.resumeSosWallet(await row(), yes);
        expect(await save.creditParkedRunMoney(await row())).toBe(false);
        expect(await poke()).toEqual([250, 700, 0]);
    });

    it('S28 on another device: in the purse there, and only there once this device takes that save', async () => {
        await freeze();
        await save.earnMoney(50);
        await thaw();
        const first = db;
        const sent = await wire();

        device();
        await save.importBlob(sent);
        expect(await poke()).toEqual([250, 700, 0]);
        await save.resumeSosWallet(await row(), yes);
        await save.spendMoney(100);
        const played = await wire();
        expect(played.profile.money).toBe(150);

        device(first);
        expect(await poke()).toEqual([50, 700, 200]);
        await save.importBlob(played, { keepSuspendedRuns: true });
        expect(await poke()).toEqual([150, 700, 0]);
    });

    it('S29 kept aside for its account while another one plays: whole when it comes back', async () => {
        await freeze();
        await save.earnMoney(50);
        const parked = await wire();
        await save.importBlob(PmdSaveBlobSchema.parse({ ...parked, profile: { ...parked.profile, teamName: 'Other', money: 3, bankMoney: 4, storyFlags: {} } }));
        expect(await db.listRunStates()).toEqual([]);
        expect(await poke()).toEqual([3, 4, 0]);
        await save.importBlob(parked);
        expect(await poke()).toEqual([250, 700, 0]);
    });

    it('S30 stays with this device\'s save when the cloud\'s copy of the run is written in before the question is answered', async () => {
        await freeze();
        await save.earnMoney(50);
        await thaw();
        const [mine] = blobSuspendedRuns(await wire())!;
        const theirs: PmdRunState = { ...mine, floorNumber: 3, updatedAt: '2030-01-01T00:00:00.000Z' };
        expect(await db.adoptRunStates([theirs])).toBe(1);
        // "Keep this device's save": still this save's, still held.
        expect((await row()).floorNumber).toBe(3);
        expect(await poke()).toEqual([50, 700, 200]);
        expect(await inCloud()).toEqual([250, 700]);
        await save.resumeSosWallet(await row(), yes);
        expect(await poke()).toEqual([200, 750, 0]);
    });

    it('S36 sends nothing when the runs cannot be read while one holds the wallet', async () => {
        await freeze();
        const read = vi.spyOn(db, 'listRunStates').mockRejectedValue(new Error('closed'));
        await expect(sync.buildSaveBlob()).rejects.toThrow('closed');
        // Nor when only the first look fails: the profile may be from before the run paid it back.
        read.mockRestore();
        vi.spyOn(db, 'listRunStates').mockRejectedValueOnce(new Error('closed')).mockRejectedValueOnce(new Error('closed'));
        await expect(sync.buildSaveBlob()).rejects.toThrow('could not be read');
        vi.restoreAllMocks();
        await save.settleFrozenCollapse(await row(), yes);
        // Nothing held: still nothing without the runs, which the cloud copy would lose.
        vi.spyOn(db, 'listRunStates').mockRejectedValue(new Error('closed'));
        await expect(sync.buildSaveBlob()).rejects.toThrow('closed');
    });
});
