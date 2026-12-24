import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { addRxPlugin, createRxDatabase, randomToken, type RxDatabase } from 'rxdb';
import { RxDBMigrationSchemaPlugin } from 'rxdb/plugins/migration-schema';
import { getRxStorageMemory } from 'rxdb/plugins/storage-memory';
import { validatedSaveStorage } from '../database/save-validation';
import { DatabaseService, type PmdRunState } from '../database/database.service';
import { pmdBagSchema, pmdProfileSchema, pmdRunStateSchema, pmdStorageSchema } from '../database/database.schema';
import { SaveService } from './save.service';
import { sosWalletAway } from './sos-wallet';

/**
 * The wallet goes down with a team that sends an SOS (owner 2026-12-23,
 * #7710), over the real save collections. It began as a player report: an
 * SOS given up in the square took ~15,000 Poké, whatever had been earned
 * since the defeat included.
 */
addRxPlugin(RxDBMigrationSchemaPlugin);
let opened: RxDatabase | undefined;
const migration = (version: number) => Object.fromEntries(Array.from({ length: version }, (_, i) => [i + 1, (d: unknown) => d]));
const sos = { dungeonId: 'tiny-woods', runSeed: 42, floorNumber: 1, belly: 50, money: 30,
    inventory: [], status: 'awaiting-rescue' as const };
const yes = () => true;

async function harness(money = 200) {
    const storage = getRxStorageMemory();
    const name = `sos_wallet_${randomToken(10)}`;
    async function boot() {
        opened = await createRxDatabase({ name, storage: validatedSaveStorage(storage), multiInstance: false });
        await opened.addCollections({
            pmdProfile: { schema: pmdProfileSchema, migrationStrategies: migration(pmdProfileSchema.version) },
            pmdBag: { schema: pmdBagSchema, migrationStrategies: migration(pmdBagSchema.version) },
            pmdStorage: { schema: pmdStorageSchema, migrationStrategies: migration(pmdStorageSchema.version) },
            pmdRunState: { schema: pmdRunStateSchema, migrationStrategies: migration(pmdRunStateSchema.version) },
        });
        const db = Object.assign(Object.create(DatabaseService.prototype), { database: opened, ready: Promise.resolve(), saveEpoch: signal(0), saveOperations: Promise.resolve() }) as DatabaseService;
        TestBed.resetTestingModule();
        TestBed.configureTestingModule({ providers: [{ provide: DatabaseService, useValue: db }] });
        const save = TestBed.inject(SaveService);
        return {
            db, save,
            row: async () => (await db.getRunState('tiny-woods'))!,
            purse: async () => (await save.getProfile()).money,
        };
    }
    const h = await boot();
    await h.save.updateProfile({ money, bankMoney: 700, storyFlags: {} });
    return { ...h, reload: async () => { await opened!.close(); return boot(); } };
}

/** A freeze as the dungeon makes it: the row, then the wallet. */
async function freeze(h: { db: DatabaseService; save: SaveService }): Promise<PmdRunState> {
    await h.db.saveRunState(sos);
    await h.save.holdSosWallets();
    return (await h.db.getRunState('tiny-woods'))!;
}

afterEach(async () => { if (opened && !opened.closed) await opened.remove(); opened = undefined; });

describe('the wallet of a team waiting on an SOS', () => {
    it('moves into the frozen run whole, once, and leaves the bank alone', async () => {
        const h = await harness();
        expect((await freeze(h)).walletAtCollapse).toBe(200);
        expect(await h.purse()).toBe(0);
        await h.save.earnMoney(50);
        await h.save.holdSosWallets();
        expect(await h.purse()).toBe(50);
        expect((await h.row()).walletAtCollapse).toBe(200);
        expect((await h.save.getProfile()).bankMoney).toBe(700);
    });

    it('is lost when the SOS is given up, and what was earned since is kept', async () => {
        const h = await harness();
        const frozen = await freeze(h);
        await h.save.earnMoney(15_000);
        const next = await h.reload();
        expect(await next.save.settleFrozenCollapse(frozen, yes)).toBe(true);
        expect(await next.purse()).toBe(15_000);
        expect(await next.db.getRunState()).toBeNull();
        expect((await next.save.getProfile()).bankMoney).toBe(700);
    });

    it('comes back whole on a rescue, on top of what was earned since, and only once', async () => {
        const h = await harness();
        const frozen = await freeze(h);
        await h.save.earnMoney(50);
        expect(await h.save.returnSosWallet(frozen, yes)).toBe(200);
        expect(await h.purse()).toBe(250);
        const next = await h.reload();
        expect(await next.save.returnSosWallet(frozen, yes)).toBe(0);
        await next.save.holdSosWallets();
        expect(await next.purse()).toBe(250);
    });

    it('finishes a freeze whose tab closed before the wallet moved, from every way on', async () => {
        for (const way of ['hold', 'give up', 'rescue'] as const) {
            const h = await harness();
            await h.db.saveRunState(sos);
            const next = await h.reload();
            const row = await next.row();
            expect(row.walletAtCollapse).toBe(200);
            if (way === 'hold') await next.save.holdSosWallets();
            else if (way === 'give up') await next.save.settleFrozenCollapse(row, yes);
            else await next.save.returnSosWallet(row, yes);
            expect([way, await next.purse()]).toEqual([way, way === 'rescue' ? 200 : 0]);
            await opened!.remove();
        }
    });

    it('takes back no more than it held when the purse shrank before the wallet moved', async () => {
        const h = await harness();
        await h.db.saveRunState(sos);
        await h.save.updateProfile({ money: 80 });
        await h.save.holdSosWallets();
        expect([await h.purse(), (await h.row()).walletAtCollapse]).toEqual([0, 80]);
        expect(await h.save.returnSosWallet(await h.row(), yes)).toBe(80);
        expect(await h.purse()).toBe(80);
    });

    it('never pays twice when the tab closed between the credit and the run', async () => {
        const h = await harness();
        const frozen = await freeze(h);
        const written = vi.spyOn(h.db, 'setFrozenWallet').mockRejectedValueOnce(new Error('tab closed'));
        await expect(h.save.returnSosWallet(frozen, yes)).rejects.toThrow('tab closed');
        written.mockRestore();
        const next = await h.reload();
        expect(await next.save.returnSosWallet(frozen, yes)).toBe(0);
        expect([await next.purse(), (await next.row()).walletAtCollapse]).toEqual([200, 0]);
    });

    it('gives each of two open SOSes the wallet it went down with', async () => {
        const h = await harness();
        const first = await freeze(h);
        await h.save.earnMoney(60);
        await h.db.saveRunState({ ...sos, dungeonId: 'thunderwave-cave' });
        await h.save.holdSosWallets();
        const second = (await h.db.getRunState('thunderwave-cave'))!;
        expect([first.walletAtCollapse, second.walletAtCollapse, await h.purse()]).toEqual([200, 60, 0]);
        expect(await h.save.settleFrozenCollapse(first, yes)).toBe(true);
        expect(await h.save.returnSosWallet(second, yes)).toBe(60);
        expect(await h.purse()).toBe(60);
    });

    it('leaves the purse to a save that changed hands', async () => {
        const h = await harness();
        const frozen = await freeze(h);
        expect(await h.save.returnSosWallet(frozen, () => false)).toBeNull();
        expect([await h.purse(), (await h.row()).walletAtCollapse]).toEqual([0, 200]);
    });

    it('drops the field once the run thaws, and charges an SOS from before v23 on the purse as it is', async () => {
        const h = await harness();
        const frozen = await freeze(h);
        await h.db.saveRunState({ ...frozen, status: 'active' });
        expect((await h.row()).walletAtCollapse).toBeUndefined();

        await h.db.saveRunState(sos);
        const doc = await (await h.db.collections()).pmdRunState.findOne('tiny-woods').exec();
        await doc!.incrementalModify(({ walletAtCollapse: _held, ...row }) => row);
        await h.save.earnMoney(50);
        await h.save.holdSosWallets();
        expect(await h.purse()).toBe(50);
        expect(await h.save.returnSosWallet(await h.row(), yes)).toBe(0);
        expect(await h.save.settleFrozenCollapse(await h.row(), yes)).toBe(true);
        expect(await h.purse()).toBe(0);
    });

    it('counts as still at home for the cloud save while the run holds it, and not before or after', async () => {
        const h = await harness();
        const away = async () => sosWalletAway(await h.save.getProfile(), await h.db.listRunStates());
        await h.db.saveRunState(sos);
        expect(await away()).toBe(0);
        await h.save.holdSosWallets();
        expect(await away()).toBe(200);
        const row = await h.row();
        await h.save.returnSosWallet(row, yes);
        expect(await away()).toBe(0);
        // The row as it read before the credit landed.
        expect(sosWalletAway(await h.save.getProfile(), [row])).toBe(0);
    });
});
