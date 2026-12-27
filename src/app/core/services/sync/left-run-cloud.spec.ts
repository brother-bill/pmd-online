import { TestBed } from '@angular/core/testing';
import { PmdSaveBlobSchema, type PmdSaveBlob } from '@singularity/pmd-contracts';
import { DatabaseService, type PmdRunState } from '../database/database.service';
import { SaveService } from '../save/save.service';
import { blobSuspendedRuns, suspendedRunKey } from '../save/suspended-runs';
import { FakeDatabaseService } from './restore-db.testing';
import { SyncService } from './sync.service';

/**
 * A run left with Save & leave and the cloud save (doc 05 section 4's table,
 * L20 to L22; owner 2026-12-27): the rules of S25 to S30, for a run the cloud
 * copy does carry. The wallet it holds counts in the save's purse and is
 * never named on the run, so whichever device takes the save has it once.
 *
 * The table's team: 200 left with the run, 50 earned since, 700 in the bank.
 */
const yes = () => true;
const DUNGEON = 'tiny-woods';

describe('the cloud save counts the wallet a left run holds exactly once', () => {
    let db: FakeDatabaseService;
    let save: SaveService;
    let sync: SyncService;

    async function device(database = new FakeDatabaseService()) {
        TestBed.resetTestingModule();
        TestBed.configureTestingModule({ providers: [{ provide: DatabaseService, useValue: database }] });
        db = database;
        save = TestBed.inject(SaveService);
        sync = TestBed.inject(SyncService);
    }
    const wire = async (): Promise<PmdSaveBlob> => PmdSaveBlobSchema.parse(JSON.parse(JSON.stringify(await sync.buildSaveBlob())));
    const row = async () => (await db.getRunState(DUNGEON))!;
    const poke = async () => {
        const profile = await save.getProfile();
        return [profile.money, profile.bankMoney ?? 0, (await db.getRunState(DUNGEON))?.walletAtCollapse ?? 0];
    };
    /** `DungeonScene.saveLeftRun`'s writes. */
    async function leave() {
        await save.holdSosWallets();
        await db.saveRunState({ dungeonId: DUNGEON, runSeed: 1, floorNumber: 2, belly: 50, inventory: [], status: 'active' }, true);
        await save.holdSosWallets();
    }

    beforeEach(async () => {
        await device();
        await save.updateProfile({ teamName: 'Team Wire', money: 200, bankMoney: 700, storyFlags: {} });
    });

    it('L20 up: in the purse from the leave until the resume, never named on the run', async () => {
        await leave();
        expect((await wire()).profile).toMatchObject({ money: 200, bankMoney: 700 });
        await save.earnMoney(50);
        const sent = await wire();
        expect(sent.profile).toMatchObject({ money: 250, bankMoney: 700 });
        expect(blobSuspendedRuns(sent)).toHaveLength(1);
        expect(JSON.stringify(sent.suspendedRuns)).not.toMatch(/walletAtCollapse|collapseSettlementId/);
        await save.resumeSosWallet(await row(), yes);
        expect((await wire()).profile).toMatchObject({ money: 200, bankMoney: 750 });
    });

    it.each([
        ['the run stays (the server was never told of it)', false],
        ['the run is the cloud copy\'s again', true],
    ])('L20 down on this device, %s: in the purse, and the run holds none', async (_name, told) => {
        await leave();
        await save.earnMoney(50);
        const sent = await wire();
        await save.importBlob(sent, { keepSuspendedRuns: true, acceptedRuns: new Set(told ? [suspendedRunKey(await row())] : []) });
        expect(await poke()).toEqual([250, 700, 0]);
        await save.resumeSosWallet(await row(), yes);
        expect(await save.creditParkedRunMoney(await row())).toBe(false);
        expect(await poke()).toEqual([250, 700, 0]);
    });

    it('L20 on another device, which plays on: this device has it once when it takes that save', async () => {
        await leave();
        await save.earnMoney(50);
        const first = db;
        const sent = await wire();

        await device();
        await save.importBlob(sent);
        expect((await row()).dungeonId).toBe(DUNGEON);
        expect(await poke()).toEqual([250, 700, 0]);
        await save.spendMoney(100);
        await leave();
        expect(await poke()).toEqual([0, 700, 150]);
        const played = await wire();

        await device(first);
        expect(await poke()).toEqual([50, 700, 200]);
        await save.importBlob(played, { keepSuspendedRuns: true });
        expect(await poke()).toEqual([150, 700, 0]);
    });

    it('L20 kept aside while another account plays, or exported and imported: whole when it comes back, run and all', async () => {
        await leave();
        await save.earnMoney(50);
        const aside = await wire();
        await save.importBlob(PmdSaveBlobSchema.parse({
            ...aside, suspendedRuns: [], profile: { ...aside.profile, teamName: 'Other', money: 3, bankMoney: 4, storyFlags: {} },
        }));
        expect(await poke()).toEqual([3, 4, 0]);
        expect(await db.listRunStates()).toEqual([]);
        await save.importBlob(aside);
        expect(await poke()).toEqual([250, 700, 0]);
        expect(await db.listRunStates()).toHaveLength(1);
        // And it can be left again, under receipts of its own
        await leave();
        expect(await poke()).toEqual([0, 700, 250]);
        expect((await wire()).profile).toMatchObject({ money: 250, bankMoney: 700 });
    });

    it('L21 built while the wallet is on the move: into the run, back out of it, or home with it', async () => {
        const moves: [string, () => Promise<void>, () => Promise<unknown>][] = [
            ['leave', async () => {}, leave],
            ['resume', leave, async () => save.resumeSosWallet(await row(), yes)],
            ['resume and leave again', leave, async () => { await save.resumeSosWallet(await row(), yes); await leave(); }],
            ['abandon', leave, async () => { await save.creditParkedRunMoney(await row()); await db.clearRunState(DUNGEON); await save.holdSosWallets(); }],
        ];
        for (const [name, before, move] of moves) {
            for (const at of ['before the profile', 'after the profile'] as const) {
                await device();
                await save.updateProfile({ teamName: 'Team Wire', money: 200, bankMoney: 700, storyFlags: {} });
                await before();
                const read = save.getProfile.bind(save);
                let moved = false;
                vi.spyOn(save, 'getProfile').mockImplementation(async () => {
                    if (moved) return read();
                    moved = true;
                    const old = await read();
                    await move();
                    return at === 'before the profile' ? read() : old;
                });
                const { profile } = await sync.buildSaveBlob();
                expect([name, at, profile.money + (profile.bankMoney ?? 0)]).toEqual([name, at, 900]);
            }
        }
    });

    it('L22 stays with this device\'s save when the cloud\'s copy of the run is written in before the question is answered', async () => {
        await leave();
        await save.earnMoney(50);
        const [mine] = blobSuspendedRuns(await wire())!;
        const theirs: PmdRunState = { ...mine, floorNumber: 3, updatedAt: '2030-01-01T00:00:00.000Z' };
        expect(await db.adoptRunStates([theirs])).toBe(1);
        expect(await poke()).toEqual([50, 700, 200]);
        expect((await wire()).profile.money).toBe(250);
        await save.resumeSosWallet(await row(), yes);
        expect(await poke()).toEqual([200, 750, 0]);
    });
});
