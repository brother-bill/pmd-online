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
import { mulberry32 } from '@singularity/pmd-contracts';
import { suspendedRunsForBlob } from './suspended-runs';

/**
 * The wallet of a team that sent an SOS (owner decisions 2026-12-23, #7710),
 * over the real save collections. Each `S..` is a row of the table in doc 05
 * section 4; the rows that need the square, the dungeon or a cloud save are in
 * `sos-wallet-paths.spec.ts` (hub-world) and `sos-wallet-cloud.spec.ts` (sync).
 *
 * The table's team falls with 200 Poké on it and 700 in the bank, and earns
 * 50 in town while it waits.
 */
addRxPlugin(RxDBMigrationSchemaPlugin);
let opened: RxDatabase | undefined;
const migration = (version: number) => Object.fromEntries(Array.from({ length: version }, (_, i) => [i + 1, (d: unknown) => d]));
const FIRST = 'tiny-woods';
const SECOND = 'thunderwave-cave';
const yes = () => true;
interface Home { db: DatabaseService; save: SaveService }

async function harness(money = 200, bankMoney: number | null = 700) {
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
        return { db, save: TestBed.inject(SaveService) };
    }
    const h = await boot();
    await h.save.updateProfile({ money, ...(bankMoney === null ? {} : { bankMoney }), storyFlags: {} });
    return { ...h, reload: async () => { await opened!.close(); return boot(); } };
}

const row = async (h: Home, dungeonId = FIRST) => (await h.db.getRunState(dungeonId))!;

/** Purse, bank, and what the run in `dungeonId` holds. */
async function poke(h: Home, dungeonId = FIRST): Promise<[number, number, number]> {
    const profile = await h.save.getProfile();
    return [profile.money, profile.bankMoney ?? 0, (await h.db.getRunState(dungeonId))?.walletAtCollapse ?? 0];
}

/** Every Poké of the save, wherever it is. */
async function total(h: Home): Promise<number> {
    const profile = await h.save.getProfile();
    return profile.money + (profile.bankMoney ?? 0) + sosWalletAway(profile, await h.db.listRunStates());
}

/** The team falls and an SOS goes up, as `DungeonScene.freezeForRescue` writes it. */
async function faint(h: Home, dungeonId = FIRST): Promise<PmdRunState> {
    await h.db.saveRunState({ dungeonId, runSeed: 42, floorNumber: 1, belly: 50, inventory: [], status: 'awaiting-rescue' });
    await h.save.holdSosWallets();
    return row(h, dungeonId);
}

/** An all-clear code thaws the run (`RescueCodeService.redeemAokCode`). */
async function thaw(h: Home, dungeonId = FIRST): Promise<PmdRunState> {
    const { id: _id, updatedAt: _updatedAt, ...rest } = await row(h, dungeonId);
    await h.db.saveRunState({ ...rest, status: 'active' });
    return row(h, dungeonId);
}

/** The dungeon's own save on the way in, which knows nothing of a wallet. */
async function enter(h: Home, dungeonId = FIRST): Promise<void> {
    await h.db.saveRunState({ dungeonId, runSeed: 42, floorNumber: 1, belly: 50, inventory: [], status: 'active' });
}

async function waiting(money = 200, bankMoney: number | null = 700) {
    const h = await harness(money, bankMoney);
    await faint(h);
    await h.save.earnMoney(50);
    return h;
}

afterEach(async () => { vi.restoreAllMocks(); if (opened && !opened.closed) await opened.remove(); opened = undefined; });

describe('the wallet of a team that sent an SOS (doc 05 §4)', () => {
    it('S01 goes into the frozen run whole when the SOS goes up', async () => {
        const h = await harness();
        await faint(h);
        expect(await poke(h)).toEqual([0, 700, 200]);
    });

    it('S02 stays there while the purse fills again', async () => {
        const h = await waiting();
        await h.save.holdSosWallets();
        expect(await poke(h)).toEqual([50, 700, 200]);
    });

    it('S04 is still in a run an all-clear code thawed', async () => {
        const h = await waiting();
        const thawed = await thaw(h);
        expect(thawed.status).toBe('active');
        await h.save.holdSosWallets();
        expect(await poke(h)).toEqual([50, 700, 200]);
        expect(await h.save.heldSosWallet(FIRST)).toBe(200);
    });

    it.each(['board', 'code'] as const)('S05 is the purse again on the resume, and the purse goes to the bank, rescued by the %s', async by => {
        const h = await waiting();
        const run = by === 'code' ? await thaw(h) : await row(h);
        expect(await h.save.resumeSosWallet(run, yes)).toEqual({ held: 200, banked: 50 });
        expect(await poke(h)).toEqual([200, 750, 0]);
        await enter(h);
        expect(await poke(h)).toEqual([200, 750, 0]);
        expect((await row(h)).collapseSettlementId).toBeUndefined();
    });

    it('S05 moves the purse and the held Poké in one profile write', async () => {
        const h = await waiting();
        const run = await row(h);
        const write = vi.spyOn(h.save, 'mutateProfile');
        const before = (await h.save.getProfile()).money;
        await h.save.resumeSosWallet(run, yes);
        // The hold's own look at the run changes nothing; the second is the move.
        expect(before).toBe(50);
        expect(write).toHaveBeenCalledTimes(2);
        expect(await poke(h)).toEqual([200, 750, 0]);
    });

    it('S06 comes back alone when the purse is empty at the resume', async () => {
        const h = await harness();
        const run = await faint(h);
        expect(await h.save.resumeSosWallet(run, yes)).toEqual({ held: 200, banked: 0 });
        expect(await poke(h)).toEqual([200, 700, 0]);
    });

    it('S07 leaves the purse alone when the team fell with an empty one', async () => {
        const h = await waiting(0);
        expect(await h.save.resumeSosWallet(await row(h), yes)).toEqual({ held: 0, banked: 0 });
        expect(await poke(h)).toEqual([50, 700, 0]);
    });

    it('S08 is lost when the SOS is given up, and neither the purse nor the bank is touched', async () => {
        const h = await waiting();
        const run = await row(h);
        const next = await h.reload();
        expect(await next.save.settleFrozenCollapse(run, yes)).toBe(true);
        expect(await poke(next)).toEqual([50, 700, 0]);
        expect(await next.db.getRunState()).toBeNull();
    });

    it('S14 goes down again with a second faint in the resumed run: what is left of it, and nothing from the bank', async () => {
        const h = await waiting();
        await h.save.resumeSosWallet(await row(h), yes);
        await enter(h);
        await h.save.spendMoney(40);
        const again = await faint(h);
        expect(await poke(h)).toEqual([0, 750, 160]);
        expect(await h.save.settleFrozenCollapse(again, yes)).toBe(true);
        expect(await poke(h)).toEqual([0, 750, 0]);
    });

    it('S16 is each run\'s own with two SOS open, whatever becomes of the other', async () => {
        const h = await waiting();
        const first = await row(h);
        const second = await faint(h, SECOND);
        expect([await poke(h), (await poke(h, SECOND))[2]]).toEqual([[0, 700, 200], 50]);
        await h.save.earnMoney(5);
        expect(await h.save.settleFrozenCollapse(first, yes)).toBe(true);
        expect(await poke(h, SECOND)).toEqual([5, 700, 50]);
        await h.save.resumeSosWallet(second, yes);
        expect(await poke(h, SECOND)).toEqual([50, 705, 0]);
    });

    it('S17 comes back for the first run while a second one waits on its own SOS', async () => {
        const h = await waiting();
        await enter(h, SECOND);
        await faint(h, SECOND);
        await h.save.earnMoney(5);
        await h.save.resumeSosWallet(await row(h), yes);
        await enter(h);
        expect(await poke(h)).toEqual([200, 705, 0]);
        expect((await poke(h, SECOND))[2]).toBe(50);
        // The first falls again, then the second is resumed out of town.
        await faint(h);
        await h.save.resumeSosWallet(await row(h, SECOND), yes);
        expect(await poke(h)).toEqual([50, 705, 200]);
    });

    describe('S21 a tab closed between two writes', () => {
        it('after the run is saved, before the wallet moves: every way on finishes the move', async () => {
            const ways: [string, (h: Home) => Promise<unknown>, [number, number, number]][] = [
                ['hold', h => h.save.holdSosWallets(), [0, 700, 200]],
                ['give up', async h => h.save.settleFrozenCollapse(await row(h), yes), [0, 700, 0]],
                ['resume', async h => h.save.resumeSosWallet(await row(h), yes), [200, 700, 0]],
            ];
            for (const [way, go, after] of ways) {
                const h = await harness();
                await h.db.saveRunState({ dungeonId: FIRST, runSeed: 42, floorNumber: 1, belly: 50, inventory: [], status: 'awaiting-rescue' });
                expect([way, await total(h)]).toEqual([way, 900]);
                const next = await h.reload();
                await go(next);
                expect([way, await poke(next)]).toEqual([way, after]);
                await opened!.remove();
            }
        });

        it('takes no more than is left when the purse shrank before the wallet moved', async () => {
            const h = await harness();
            await h.db.saveRunState({ dungeonId: FIRST, runSeed: 42, floorNumber: 1, belly: 50, inventory: [], status: 'awaiting-rescue' });
            await h.save.spendMoney(120);
            await h.save.holdSosWallets();
            expect(await poke(h)).toEqual([0, 700, 80]);
        });

        it('after the bank and the purse, before the run is told: it is not handed back again', async () => {
            const h = await waiting();
            const run = await row(h);
            vi.spyOn(h.db, 'setFrozenWallet').mockRejectedValueOnce(new Error('tab closed'));
            await expect(h.save.resumeSosWallet(run, yes)).rejects.toThrow('tab closed');
            const next = await h.reload();
            expect(await poke(next)).toEqual([200, 750, 200]);
            expect(await total(next)).toBe(950);
            await next.save.earnMoney(7);
            expect(await next.save.resumeSosWallet(run, yes)).toEqual({ held: 0, banked: 0 });
            expect(await poke(next)).toEqual([207, 750, 0]);
        });

        it('after the hand-back, before the dungeon is entered: the run is still there to resume, holding nothing', async () => {
            const h = await waiting();
            await h.save.resumeSosWallet(await row(h), yes);
            const next = await h.reload();
            expect((await row(next)).status).toBe('awaiting-rescue');
            expect(await next.save.resumeSosWallet(await row(next), yes)).toEqual({ held: 0, banked: 0 });
            expect(await poke(next)).toEqual([200, 750, 0]);
        });
    });

    it('S22 the same step twice does nothing the second time, from the same reading of the run', async () => {
        const h = await waiting();
        await h.save.holdSosWallets();
        const run = await thaw(h);
        await h.save.resumeSosWallet(run, yes);
        await h.save.resumeSosWallet(run, yes);
        expect(await poke(h)).toEqual([200, 750, 0]);
        expect(await h.save.creditParkedRunMoney(run)).toBe(false);
        expect(await poke(h)).toEqual([200, 750, 0]);

        const given = await faint(h, SECOND);
        await h.save.settleFrozenCollapse(given, yes);
        await h.save.earnMoney(9);
        await h.save.settleFrozenCollapse(given, yes);
        expect(await poke(h)).toEqual([9, 750, 0]);
    });

    it('S22 the same SOS saved again keeps the wallet it holds', async () => {
        const h = await waiting();
        const first = await row(h);
        const again = await faint(h);
        expect(again.collapseSettlementId).toBe(first.collapseSettlementId);
        expect(await poke(h)).toEqual([50, 700, 200]);
    });

    it('S23 two at once move it once (two tabs cannot both hold the save: the open takes a Web Lock)', async () => {
        const h = await waiting();
        const run = await thaw(h);
        const [one, two, abandoned] = await Promise.all([
            h.save.resumeSosWallet(run, yes), h.save.resumeSosWallet(run, yes), h.save.creditParkedRunMoney(run),
        ]);
        expect([one, two].filter(moved => moved?.held === 200).length + Number(abandoned)).toBe(1);
        expect(await total(h)).toBe(950);
    });

    it('S24 stays where it is when the account changes', async () => {
        const h = await waiting();
        const run = await row(h);
        expect(await h.save.resumeSosWallet(run, () => false)).toBeNull();
        expect(await h.save.settleFrozenCollapse(run, () => false)).toBe(false);
        await h.save.holdSosWallets(() => false);
        expect(await poke(h)).toEqual([50, 700, 200]);
    });

    it('S31 never moved for an SOS from before v23: the resume banks nothing, and giving up takes the purse as it is', async () => {
        const h = await harness();
        await faint(h);
        await h.save.earnMoney(250);
        const { walletAtCollapse: _held, ...old } = await row(h);
        const doc = await (await h.db.collections()).pmdRunState.findOne(FIRST).exec();
        await doc!.incrementalModify(() => old);
        await h.save.holdSosWallets();
        expect(await h.save.resumeSosWallet(await row(h), yes)).toEqual({ held: 0, banked: 0 });
        expect(await poke(h)).toEqual([250, 700, 0]);
        expect(await h.save.settleFrozenCollapse(await row(h), yes)).toBe(true);
        expect(await poke(h)).toEqual([0, 700, 0]);
    });

    it('S33 banks for a player who never used the bank, however much it is, and all of it can be taken out', async () => {
        const h = await waiting(200, null);
        await h.save.earnMoney(1_000_000_000);
        await h.save.resumeSosWallet(await row(h), yes);
        expect(await poke(h)).toEqual([200, 1_000_000_050, 0]);
        expect(await h.save.withdrawMoney(1_000_000_050)).toBe(true);
        expect(await poke(h)).toEqual([1_000_000_250, 0, 0]);
    });
});

/**
 * S37: any order of everything a player can do to a run and a purse, with
 * writes that fail before or after they land and are tried again. The Poké of
 * the save may change by what the step earns, spends or states as lost, and by
 * nothing else, at every step and at every failure on the way.
 */
describe('S37 no Poké is made or lost but by a stated loss', () => {
    type Life = 'none' | 'running' | 'sos' | 'thawed';
    const DUNGEONS = [FIRST, SECOND, 'mt-steel'];

    it.each(Array.from({ length: 10 }, (_, i) => i + 1))('seed %i', async seed => {
        const rng = mulberry32(seed);
        const int = (n: number) => Math.floor(rng() * n);
        const h = await harness(int(500), int(500));
        const life = new Map<string, Life>(DUNGEONS.map(id => [id, 'none']));
        let expected = await total(h);
        const log: string[] = [];

        /** The next durable write but `left` fails, before or after landing. */
        let left = -1;
        let late = false;
        const fail = <A extends unknown[], R>(write: (...args: A) => Promise<R>) => async (...args: A): Promise<R> => {
            if (left < 0 || left-- > 0) return write(...args);
            if (late) await write(...args);
            throw new Error('tab closed');
        };
        const save = h.save as unknown as Record<string, (...args: unknown[]) => Promise<unknown>>;
        const db = h.db as unknown as Record<string, (...args: unknown[]) => Promise<unknown>>;
        for (const name of ['mutateProfile']) save[name] = fail(save[name].bind(h.save));
        for (const name of ['setFrozenWallet', 'saveRunState', 'clearRunState', 'clearFrozenCollapse']) db[name] = fail(db[name].bind(h.db));

        /** Run `step`, retried until it lands; `change` is what it states. */
        const step = async (name: string, change: number, go: () => Promise<unknown>) => {
            const before = expected;
            if (rng() < 0.4) { left = int(4); late = rng() < 0.5; name += ` (write ${left} fails ${late ? 'late' : 'early'})`; }
            log.push(name);
            for (let tries = 0; ; tries++) {
                try { await go(); left = -1; break; }
                catch (error) {
                    left = -1;
                    if (tries > 3 || (error as Error).message !== 'tab closed') throw error;
                    // Half way, the save says the old total or the new one.
                    expect([before, before + change], log.join(' > ')).toContain(await total(h));
                }
            }
            expected = before + change;
            expect(await total(h), log.join(' > ')).toBe(expected);
        };

        for (let i = 0; i < 45; i++) {
            const id = DUNGEONS[int(DUNGEONS.length)];
            const now = life.get(id)!;
            const [purse, bank] = await poke(h);
            switch (now) {
                case 'none':
                    if (rng() < 0.5) { await step(`enter ${id}`, 0, () => enter(h, id)); life.set(id, 'running'); break; }
                    // Earning and spending carry no receipt of their own, so they are never the step that fails.
                    if (rng() < 0.6) { const n = int(300); log.push(`earn ${n}`); await h.save.earnMoney(n); expected += n; }
                    else if (purse > 0) { const n = int(purse); log.push(`spend ${n}`); await h.save.spendMoney(n); expected -= n; }
                    if (rng() < 0.3) await h.save.depositMoney(int(purse + 1));
                    if (rng() < 0.3) await h.save.withdrawMoney(int(bank + 1));
                    expect(await total(h), log.join(' > ')).toBe(expected);
                    break;
                case 'running':
                    if (rng() < 0.75) {
                        await step(`faint ${id}`, 0, () => faint(h, id));
                        life.set(id, 'sos');
                    } else {
                        await step(`leave ${id}`, 0, () => h.db.clearRunState(id));
                        life.set(id, 'none');
                    }
                    break;
                case 'sos': {
                    await h.save.holdSosWallets();
                    const run = await row(h, id);
                    const way = rng();
                    if (way < 0.35) {
                        await step(`give up ${id}`, -(run.walletAtCollapse ?? 0), async () => {
                            if (await h.db.getRunState(id)) await h.save.settleFrozenCollapse(run, yes);
                        });
                        life.set(id, 'none');
                    } else if (way < 0.65) {
                        await step(`all-clear ${id}`, 0, () => thaw(h, id));
                        life.set(id, 'thawed');
                    } else {
                        await step(`resume ${id}`, 0, async () => { await h.save.resumeSosWallet(run, yes); await enter(h, id); });
                        life.set(id, 'running');
                    }
                    break;
                }
                case 'thawed': {
                    const run = await row(h, id);
                    const held = run.walletAtCollapse ?? 0;
                    // The cloud's copy of the run never names the wallet it counts at home.
                    expect(suspendedRunsForBlob([run])[0]).not.toHaveProperty('walletAtCollapse');
                    if (rng() < 0.6) {
                        await step(`resume ${id}`, 0, async () => { await h.save.resumeSosWallet(run, yes); await enter(h, id); });
                        if (held > 0) expect([(await poke(h))[0], (await poke(h))[1]], log.join(' > ')).toEqual([held, bank + purse]);
                        life.set(id, 'running');
                    } else {
                        await step(`abandon ${id}`, 0, async () => { await h.save.creditParkedRunMoney(run); await h.db.clearRunState(id); });
                        life.set(id, 'none');
                    }
                }
            }
        }
    });
});
