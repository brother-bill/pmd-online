import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { of } from 'rxjs';
import { addRxPlugin, createRxDatabase, randomToken, type RxDatabase } from 'rxdb';
import { RxDBMigrationSchemaPlugin } from 'rxdb/plugins/migration-schema';
import { getRxStorageMemory } from 'rxdb/plugins/storage-memory';
import { mulberry32 } from '@singularity/pmd-contracts';
import { TranslationService } from '@singularity/ngx-utils';
import { PmdAuthService } from '../../../../core/services/auth/pmd-auth.service';
import {
    pmdBagSchema, pmdHomeSchema, pmdLocalSchema, pmdMissionSchema, pmdProfileSchema, pmdProgressSchema, pmdRunStateSchema, pmdStorageSchema,
} from '../../../../core/services/database/database.schema';
import { DatabaseService, type PmdRunState } from '../../../../core/services/database/database.service';
import { validatedSaveStorage } from '../../../../core/services/database/save-validation';
import { SaveService } from '../../../../core/services/save/save.service';
import { sosWalletAway } from '../../../../core/services/save/sos-wallet';
import { ScreenNoticeService } from '../../../../core/services/screen-notice/screen-notice.service';
import { getDungeonById } from '../../../../shared/config/dungeon-registry';
import { PIT_ID } from '../../../../shared/config/pit-config';
import { RAID_ID } from '../../../../shared/config/raid-config';
import { enInstant } from '../../../../../testing/en-pack';
import { DungeonScene } from '../../../dungeon/scenes/dungeon.scene';
import { DungeonRunService } from '../../../dungeon/services/dungeon-run.service';
import { SosWalletReturnService } from '../../../dungeon/services/sos-wallet-return.service';
import type { ExpeditionBoardResult, ExpeditionRow } from '../../../dungeon/ui/dialog/expedition-board-dialog/expedition-board-dialog.component';
import { RASCAL_CHASE_ID } from '../../../story/config/story-runs.config';
import { HubWorldScene } from './hub-world.scene';

/**
 * The wallet of a run left with Save & leave (owner 2026-12-27; doc 05
 * section 4's `L..` rows), from the dungeon's own save through every way back
 * in and every way it ends: the real scene methods over the real
 * `SaveService` and `DatabaseService` on an in-memory save.
 *
 * The table's team: 200 on it, 700 in the bank, 50 earned in town since.
 */
addRxPlugin(RxDBMigrationSchemaPlugin);
let opened: RxDatabase | undefined;
const collection = (schema: { version: number }) => ({
    schema, migrationStrategies: Object.fromEntries(Array.from({ length: schema.version }, (_, i) => [i + 1, (d: unknown) => d])),
});
const DUNGEON = getDungeonById('tiny-woods')!;
const FIRST = DUNGEON.id;
const SECOND = 'thunderwave-cave';
const SEED = 4242;
const yes = () => true;
type Row = Omit<PmdRunState, 'id' | 'updatedAt'>;
type Call = (...args: unknown[]) => Promise<unknown>;
const method = (proto: object, name: string) => (proto as Record<string, Call>)[name];

async function harness(money = 200, bankMoney = 700) {
    const storage = getRxStorageMemory();
    const name = `left_${randomToken(10)}`;
    const reports: string[] = [];
    const crashReports = { reportRejection: (where: string) => () => { reports.push(where); } };
    const auth = { accountVersion: 1, isSignedIn: () => false };

    async function boot() {
        opened = await createRxDatabase({ name, storage: validatedSaveStorage(storage), multiInstance: false });
        await opened.addCollections({
            pmdProfile: collection(pmdProfileSchema), pmdBag: collection(pmdBagSchema), pmdStorage: collection(pmdStorageSchema),
            pmdHome: collection(pmdHomeSchema), pmdLocal: collection(pmdLocalSchema), pmdRunState: collection(pmdRunStateSchema),
            pmdMissions: collection(pmdMissionSchema), pmdProgress: collection(pmdProgressSchema),
        } as unknown as Parameters<RxDatabase['addCollections']>[0]);
        const db = Object.assign(Object.create(DatabaseService.prototype), {
            database: opened, ready: Promise.resolve(), saveEpoch: signal(0), saveOperations: Promise.resolve(),
        }) as DatabaseService;
        TestBed.resetTestingModule();
        TestBed.configureTestingModule({
            providers: [
                { provide: DatabaseService, useValue: db },
                { provide: PmdAuthService, useValue: auth },
                { provide: TranslationService, useValue: { instant: enInstant } },
            ],
        });
        const save = TestBed.inject(SaveService);
        const run = TestBed.inject(DungeonRunService);
        const sosWallet = TestBed.inject(SosWalletReturnService);
        const notices = TestBed.inject(ScreenNoticeService);

        const poke = async (id = FIRST) => {
            const profile = await save.getProfile();
            return [profile.money, profile.bankMoney ?? 0, (await db.getRunState(id))?.walletAtCollapse ?? 0];
        };
        const intoTheDungeon: number[][] = [];
        const rowsShown: ExpeditionRow[][] = [];
        let answer: (rows: ExpeditionRow[]) => ExpeditionBoardResult = () => undefined;
        const confirm = vi.fn(async (_prompt: { note?: string }) => true);
        const hub = Object.assign(Object.create(HubWorldScene.prototype) as object, {
            db, save, run, sosWallet, hubVisitId: 1, auth, scene: { isActive: () => true }, crashReports,
            awaitRejoinFollow: async () => undefined, rescueOffers: { reconcile: async () => undefined },
            gatheringLine: { during: (work: Promise<unknown>) => work }, rescue: { listMine: async () => [] }, rescueThanks: { offer: async () => undefined },
            session: { isActive: () => false }, settleFloorBoosts: async () => undefined, closeGateUi: vi.fn(),
            storyDirector: { bossBeatAt: async () => null }, storyState: { hasBeat: async () => false },
            raidSchedule: { resolve: async () => ({ weekKey: '2026-W53', raid: { boss: 'Kyogre' } }) },
            runDisplayName: (id: string) => id,
            storyText: (key: string, params?: Record<string, string>) => (params?.['money'] ? `${key}:${params['money']}` : key),
            sayStory: vi.fn(async () => undefined), itemText: (id: string) => id, trans: { instant: (key: string) => key },
            changeScene: async () => { intoTheDungeon.push(await poke()); },
            dialogService: {
                confirm,
                open: (_component: unknown, config: { data: { rows: ExpeditionRow[] } }) => {
                    rowsShown.push(config.data.rows);
                    return { closed: of(answer(config.data.rows)) };
                },
            },
        }) as { sayStory: ReturnType<typeof vi.fn> };
        const scene = { db, saveService: save, auth, crashReports };
        const saveLeftRun = method(DungeonScene, 'saveLeftRun');
        const inPlay = (id: string, over: Partial<Row> = {}): Row =>
            ({ dungeonId: id, runSeed: SEED, floorNumber: 2, belly: 50, inventory: [], status: 'active', ...over });

        return {
            db, save, run, poke, rowsShown, confirm, intoTheDungeon,
            sayStory: hub.sayStory,
            said: () => notices.current()?.text,
            row: async (id = FIRST) => (await db.getRunState(id))!,
            /** The save at a floor, or on the way in. */
            floorSave: (id = FIRST) => db.saveRunState(inPlay(id)),
            /** The player presses Save & leave. */
            leave: (id = FIRST, over: Partial<Row> = {}) => saveLeftRun.call(DungeonScene, scene, inPlay(id, over)),
            /** The team falls and an SOS goes up. */
            faint: async (id = FIRST) => {
                await db.saveRunState(inPlay(id, { status: 'awaiting-rescue' }));
                await save.holdSosWallets();
            },
            /** An all-clear code thaws it. */
            thaw: async (id = FIRST) => {
                const { id: _id, updatedAt: _at, ...rest } = (await db.getRunState(id))!;
                await db.saveRunState({ ...rest, status: 'active', rescueCode: 'X'.repeat(20) });
            },
            /** Back into the run, and its save on the way in. */
            goBackIn: async (id = FIRST) => {
                await save.resumeSosWallet((await db.getRunState(id))!, yes);
                await db.saveRunState(inPlay(id));
            },
            abandon: async (id = FIRST) => method(HubWorldScene.prototype, 'retireParkedRun').call(hub, (await db.getRunState(id))!),
            board: (pick: typeof answer) => { answer = pick; return method(HubWorldScene.prototype, 'reviewFrozenRuns').call(hub); },
            hub: (name: string, ...args: unknown[]) => method(HubWorldScene.prototype, name).call(hub, ...args),
            /** The dungeon's door (`guardSavedRun`), with a resume armed unless `over` says not. */
            door: (over: Record<string, unknown> = {}) => {
                const resumeSaved = vi.fn();
                const self = Object.assign(Object.create(DungeonScene.prototype) as object, {
                    ...scene, sosWallet,
                    run: {
                        hasResume: () => true, isActive: () => true, isDojo: () => false, isPit: () => false, isRaid: () => false,
                        raidWeekKey: () => null, dungeon: () => DUNGEON, runSeed: () => SEED, isFollowingParty: () => false, resumeSaved, ...over,
                    },
                });
                return method(DungeonScene.prototype, 'guardSavedRun').call(self);
            },
            total: async () => {
                const profile = await save.getProfile();
                return profile.money + (profile.bankMoney ?? 0) + sosWalletAway(profile, await db.listRunStates());
            },
            receipts: async () => Object.keys((await save.getProfile()).storyFlags).filter(flag => flag.startsWith('sos.wallet.')),
        };
    }
    const h = await boot();
    await h.save.updateProfile({ money, bankMoney, storyFlags: {} });
    return { ...h, auth, reports, reload: async () => { await opened!.close(); return boot(); } };
}

/** Left with 200, then 50 earned in town. */
async function left() {
    const h = await harness();
    await h.leave();
    await h.save.earnMoney(50);
    return h;
}

afterEach(async () => { vi.restoreAllMocks(); if (opened && !opened.closed) await opened.remove(); opened = undefined; });

describe('the wallet of a run left with Save & leave (doc 05 §4)', () => {
    it('L02 stays with the run while the purse fills again, and the board names it with what the run found', async () => {
        const h = await harness();
        await h.leave(FIRST, { money: 30 });
        await h.save.earnMoney(50);
        await h.board(() => undefined);
        expect(await h.poke()).toEqual([50, 700, 200]);
        expect(h.rowsShown[0][0]).toMatchObject({ state: { status: 'active', money: 30, walletAtCollapse: 200 } });
        expect(h.rowsShown[0][0].rescueStatus).toBeUndefined();
        expect(await h.save.heldSosWallet(FIRST)).toBe(200);
    });

    it('L03 resumed from the board or the gate: the purse is banked and the held Poké is the purse before the dungeon opens', async () => {
        const h = await left();
        await h.board(rows => ({ action: 'resume', state: rows[0].state }));
        await vi.waitFor(() => expect(h.intoTheDungeon).toEqual([[200, 750, 0]]));
        expect(h.said()).toContain('Your 50 Poké from town is safe in the Persian Bank.');
        // Left, not rescued: it comes back as it was, not rested.
        expect(h.run.consumeResume()?.rescued).toBeUndefined();
        await h.floorSave();
        expect(await h.poke()).toEqual([200, 750, 0]);
        expect((await h.row()).collapseSettlementId).toBeUndefined();
    });

    it('L04 rejoined through the party, or entered on its own seed with no resume armed', async () => {
        const rejoined = await left();
        expect(await rejoined.hub('followPartyRun', { dungeonId: FIRST, runSeed: SEED, runId: 'party' })).toBeNull();
        expect(rejoined.confirm).not.toHaveBeenCalled();
        expect(await rejoined.poke()).toEqual([200, 750, 0]);
        await opened!.remove();

        const seed = await left();
        expect(await seed.door({ hasResume: () => false })).toBeNull();
        expect(await seed.poke()).toEqual([200, 750, 0]);
    });

    it.each([
        ['the Pit', PIT_ID, { isPit: () => true }],
        ['the raid', RAID_ID, { raidWeekKey: () => '2026-W53', isRaid: () => true }],
        ['a story run', RASCAL_CHASE_ID, { dungeon: () => ({ ...DUNGEON, id: RASCAL_CHASE_ID }) }],
    ])('L04 %s gets it back at the dungeon\'s door, and is not entered when the save changed hands or a write failed', async (_name, id, over) => {
        const h = await harness();
        await h.leave(id);
        await h.save.earnMoney(50);
        vi.spyOn(h.save, 'resumeSosWallet').mockResolvedValueOnce(null).mockRejectedValueOnce(new Error('tab closed'));
        expect(await h.door(over)).toBe('refused');
        expect(await h.door(over)).toBe('refused');
        expect(h.reports).toEqual(['dungeon/wallet-back']);
        expect(await h.poke(id)).toEqual([50, 700, 200]);

        expect(await h.door(over)).toBeNull();
        expect(await h.poke(id)).toEqual([200, 750, 0]);
        // The same door again, as Try again takes it
        expect(await h.door(over)).toBeNull();
        expect(await h.poke(id)).toEqual([200, 750, 0]);
    });

    it('L05 resumed with an empty purse: nothing to bank, and nothing said', async () => {
        const h = await harness();
        await h.leave();
        await h.hub('launchFrozenRun', DUNGEON, await h.row());
        await vi.waitFor(() => expect(h.intoTheDungeon).toEqual([[200, 700, 0]]));
        expect(h.said()).toBeUndefined();
    });

    it('L06 left with an empty purse: it holds nothing, and the purse goes along as on any resume', async () => {
        const h = await harness(0);
        await h.leave();
        await h.save.earnMoney(50);
        expect(await h.save.resumeSosWallet(await h.row(), yes)).toEqual({ held: 0, banked: 0 });
        expect(await h.poke()).toEqual([50, 700, 0]);
        expect(await h.receipts()).toEqual([]);
    });

    it('L07 ended from town: home to the purse with what the run found, once', async () => {
        const h = await harness();
        await h.leave(FIRST, { money: 30 });
        await h.save.earnMoney(50);
        const before = await h.row();
        await h.board(rows => (rows.length ? { action: 'abandon', state: rows[0].state } : undefined));
        expect(await h.poke()).toEqual([280, 700, 0]);
        expect(await h.db.getRunState(FIRST)).toBeNull();
        expect(await h.save.creditParkedRunMoney(before)).toBe(false);
        await h.save.holdSosWallets();
        expect(await h.save.creditParkedRunMoney(before)).toBe(false);
        expect(await h.poke()).toEqual([280, 700, 0]);
    });

    it('L08 one that cannot be rebuilt, is left for the party\'s, is replaced, or is a raid of a past week: home, once', async () => {
        const rebuilt = await left();
        expect(await rebuilt.hub('returnUnresumableRun', await rebuilt.row(), 'unknown-dungeon')).toContain('story.hub.parked.retired.money:200');
        expect(await rebuilt.poke()).toEqual([250, 700, 0]);
        await opened!.remove();

        const followed = await left();
        expect(await followed.hub('followPartyRun', { dungeonId: FIRST, runSeed: 1, runId: 'party' })).toBeNull();
        expect(followed.confirm.mock.calls[0][0].note).toBe('story.hub.party.parked.money:200');
        expect(await followed.poke()).toEqual([250, 700, 0]);
        await opened!.remove();

        const replaced = await left();
        await replaced.door({ hasResume: () => false, runSeed: () => 1 });
        expect(await replaced.poke()).toEqual([250, 700, 0]);
        await opened!.remove();

        const raid = await harness();
        await raid.leave(RAID_ID, { raidWeekKey: '2026-W52' });
        await raid.save.earnMoney(50);
        await raid.hub('launchFrozenRaid', await raid.row(RAID_ID));
        expect(raid.sayStory).toHaveBeenCalledWith(expect.arrayContaining(['story.hub.raid.stale.banked']));
        expect(await raid.poke(RAID_ID)).toEqual([250, 700, 0]);
    });

    it('L09 at risk again once resumed: a defeat takes it, and not what was banked', async () => {
        const h = await left();
        await h.goBackIn();
        expect(await method(DungeonScene.prototype, 'applyCollapsePenalty').call({ saveService: h.save })).toBe(200);
        expect(await h.poke()).toEqual([0, 750, 0]);
    });

    it('L11 a run saved before the rule, or by a floor, holds nothing and resumes with the purse', async () => {
        const h = await harness();
        await h.floorSave();
        const next = await h.reload();
        await next.save.earnMoney(50);
        await next.board(rows => ({ action: 'resume', state: rows[0].state }));
        await vi.waitFor(() => expect(next.intoTheDungeon).toEqual([[250, 700, 0]]));
        expect(await next.receipts()).toEqual([]);
    });

    it('L12 left, resumed and left again, under receipts of its own each time', async () => {
        const h = await left();
        const first = (await h.row()).collapseSettlementId;
        await h.goBackIn();
        await h.save.spendMoney(40);
        await h.leave();
        expect(await h.poke()).toEqual([0, 750, 160]);
        expect((await h.row()).collapseSettlementId).not.toBe(first);
        await h.goBackIn();
        expect(await h.poke()).toEqual([160, 750, 0]);
    });

    it('L12 left again with no save of the run since the resume', async () => {
        const h = await left();
        await h.save.resumeSosWallet(await h.row(), yes);
        await h.leave();
        expect(await h.poke()).toEqual([0, 750, 200]);
        await h.goBackIn();
        expect(await h.poke()).toEqual([200, 750, 0]);
    });

    it('L13 left, resumed, then a faint and an SOS: the SOS\'s rules from there', async () => {
        const h = await left();
        await h.goBackIn();
        await h.faint();
        expect(await h.poke()).toEqual([0, 750, 200]);
        expect(await h.save.settleFrozenCollapse(await h.row(), yes)).toBe(true);
        expect(await h.poke()).toEqual([0, 750, 0]);
    });

    it.each(['board', 'code'] as const)('L14 an SOS rescued by the %s, resumed and then left, twice over', async by => {
        const h = await harness();
        for (const banked of [750, 800]) {
            await h.faint();
            if (by === 'code') await h.thaw();
            await h.goBackIn();
            await h.leave();
            await h.save.earnMoney(50);
            expect(await h.poke()).toEqual([50, banked - 50, 200]);
            // Left: nothing that settles an SOS takes it
            expect(await h.save.settleFrozenCollapse(await h.row(), yes)).toBe(false);
            await h.goBackIn();
            expect(await h.poke()).toEqual([200, banked, 0]);
        }
    });

    it('L15 two runs in two dungeons, each with its own, one of them an SOS', async () => {
        const h = await left();
        await h.leave(SECOND);
        expect([await h.poke(), (await h.poke(SECOND))[2]]).toEqual([[0, 700, 200], 50]);
        await h.save.earnMoney(5);
        await h.goBackIn();
        expect(await h.poke()).toEqual([200, 705, 0]);
        await h.faint();
        await h.goBackIn(SECOND);
        expect(await h.poke(SECOND)).toEqual([50, 705, 0]);
        expect((await h.poke())[2]).toBe(200);
    });

    describe('L16 a tab closed, or a write failed, between two writes', () => {
        it('after the run is saved, before the wallet moves: no Poké is counted twice, and every way on finishes it', async () => {
            const ways: [string, (h: Awaited<ReturnType<typeof harness>>) => Promise<unknown>, number[]][] = [
                ['the board', h => h.board(() => undefined), [0, 700, 200]],
                ['a resume', h => h.goBackIn(), [200, 700, 0]],
                // Never left the purse, so there is nothing to send home
                ['an abandon', h => h.abandon(), [200, 700, 0]],
            ];
            for (const [way, go, after] of ways) {
                const h = await harness();
                const hold = h.save.holdSosWallets.bind(h.save);
                vi.spyOn(h.save, 'holdSosWallets').mockImplementationOnce(hold).mockRejectedValueOnce(new Error('tab closed'));
                await h.leave();
                expect(h.reports).toEqual(['dungeon/left-wallet']);
                expect([way, await h.poke(), await h.total()]).toEqual([way, [200, 700, 200], 900]);
                const next = await h.reload();
                await go(Object.assign(next, { auth: h.auth, reports: h.reports, reload: h.reload }));
                expect([way, await next.poke(), await next.total()]).toEqual([way, after, 900]);
                await opened!.remove();
            }
        });

        it('after the bank and the purse, before the run is told: not handed back again, and the next leave holds it anew', async () => {
            const h = await left();
            const run = await h.row();
            vi.spyOn(h.db, 'setFrozenWallet').mockRejectedValueOnce(new Error('tab closed'));
            await expect(h.save.resumeSosWallet(run, yes)).rejects.toThrow('tab closed');
            const next = await h.reload();
            expect(await next.total()).toBe(950);
            expect(await next.save.resumeSosWallet(run, yes)).toEqual({ held: 0, banked: 0 });
            await next.leave();
            expect(await next.poke()).toEqual([0, 750, 200]);
        });

        it('after it is home, before the run is cleared: the next end pays nothing more', async () => {
            const h = await left();
            vi.spyOn(h.db, 'clearRunState').mockRejectedValueOnce(new Error('tab closed'));
            await expect(h.abandon()).rejects.toThrow('tab closed');
            const next = await h.reload();
            await next.abandon();
            expect(await next.poke()).toEqual([250, 700, 0]);
        });
    });

    it('L17 the same leave saved twice, or a floor save behind it, keeps the one wallet', async () => {
        const h = await left();
        const { collapseSettlementId } = await h.row();
        await h.leave();
        await h.floorSave();
        expect((await h.row()).collapseSettlementId).toBe(collapseSettlementId);
        expect(await h.poke()).toEqual([50, 700, 200]);
        const run = await h.row();
        await Promise.all([h.save.resumeSosWallet(run, yes), h.save.resumeSosWallet(run, yes), h.save.creditParkedRunMoney(run)]);
        expect(await h.total()).toBe(950);
    });

    it('L18 the account changes under the leave: nothing moves', async () => {
        const h = await harness();
        const write = h.db.saveRunState.bind(h.db);
        vi.spyOn(h.db, 'saveRunState').mockImplementationOnce(async (row, leaving) => { await write(row, leaving); h.auth.accountVersion++; });
        await h.leave();
        expect((await h.poke()).slice(0, 2)).toEqual([200, 700]);
        expect(await h.total()).toBe(900);
    });

    it('L19 leaving often leaves no more than the parked runs\' own receipts', async () => {
        const h = await harness();
        for (let i = 0; i < 8; i++) {
            await h.leave();
            expect(await h.receipts()).toHaveLength(1);
            await h.goBackIn();
        }
        await h.leave();
        await h.leave(SECOND);
        await h.abandon();
        await h.save.holdSosWallets();
        expect(await h.receipts()).toEqual([]);
        expect(await h.total()).toBe(900);
    });
});

/**
 * L25: S37's any-order test (`sos-wallet.spec.ts`) with Save & leave in it:
 * two dungeons and the Pit, SOS and leaves of the same runs, and writes that
 * fail before or after they land.
 */
describe('L25 no Poké is made or lost but by a stated loss, with runs left and runs fallen', () => {
    type Life = 'none' | 'running' | 'sos' | 'home';
    const RUNS = [FIRST, SECOND, PIT_ID];

    it.each(Array.from({ length: 10 }, (_, i) => i + 1))('seed %i', async seed => {
        const rng = mulberry32(seed);
        const int = (n: number) => Math.floor(rng() * n);
        const h = await harness(int(500), int(500));
        const life = new Map<string, Life>(RUNS.map(id => [id, 'none']));
        let expected = await h.total();
        let lefts = 0;
        const log: string[] = [];

        /** The next durable write but `skip` fails, before or after landing. */
        let skip = -1;
        let late = false;
        const fail = (write: Call): Call => async (...args) => {
            if (skip < 0 || skip-- > 0) return write(...args);
            if (late) await write(...args);
            throw new Error('tab closed');
        };
        const save = h.save as unknown as Record<string, Call>;
        const db = h.db as unknown as Record<string, Call>;
        save['mutateProfile'] = fail(save['mutateProfile'].bind(h.save));
        for (const name of ['setFrozenWallet', 'saveRunState', 'clearRunState', 'clearFrozenCollapse']) db[name] = fail(db[name].bind(h.db));

        const step = async (name: string, change: number, go: () => Promise<unknown>) => {
            const before = expected;
            if (rng() < 0.4) { skip = int(5); late = rng() < 0.5; name += ` (write ${skip} fails ${late ? 'late' : 'early'})`; }
            log.push(name);
            for (let tries = 0; ; tries++) {
                try { await go(); break; }
                catch (error) {
                    if (tries > 3 || (error as Error).message !== 'tab closed') throw error;
                    expect([before, before + change], log.join(' > ')).toContain(await h.total());
                } finally { skip = -1; }
            }
            expected = before + change;
            expect(await h.total(), log.join(' > ')).toBe(expected);
        };

        for (let i = 0; i < 45; i++) {
            const id = RUNS[int(RUNS.length)];
            const now = life.get(id)!;
            const roll = rng();
            // The next look at the square, which finishes what a write left halfway
            await h.save.holdSosWallets();
            const [purse, bank, held] = await h.poke(id);
            if (now === 'none') {
                if (roll < 0.6) { await step(`enter ${id}`, 0, () => h.floorSave(id)); life.set(id, 'running'); continue; }
                const n = int(300);
                log.push(`earn ${n}`);
                await h.save.earnMoney(n);
                expected += n;
            } else if (now === 'running') {
                if (roll < 0.2) { await step(`floor ${id}`, 0, () => h.floorSave(id)); expect(await h.poke(id)).toEqual([purse, bank, 0]); continue; }
                const leaves = roll < 0.65;
                await step(`${leaves ? 'leave' : 'faint'} ${id}`, 0, () => (leaves ? h.leave(id) : h.faint(id)));
                await h.save.holdSosWallets();
                expect(await h.poke(id), log.join(' > ')).toEqual([0, bank, purse]);
                lefts += Number(leaves);
                life.set(id, leaves ? 'home' : 'sos');
            } else if (now === 'sos' && roll < 0.3) {
                const run = await h.row(id);
                await step(`give up ${id}`, -held, async () => { if (await h.db.getRunState(id)) await h.save.settleFrozenCollapse(run, yes); });
                life.set(id, 'none');
            } else if (now === 'sos' && roll < 0.55) {
                await step(`all-clear ${id}`, 0, () => h.thaw(id));
                life.set(id, 'home');
            } else if (now === 'home' && roll < 0.3) {
                await step(`abandon ${id}`, 0, async () => { if (await h.db.getRunState(id)) await h.abandon(id); });
                expect(await h.poke(id), log.join(' > ')).toEqual([purse + held, bank, 0]);
                life.set(id, 'none');
            } else {
                await step(`resume ${id}`, 0, () => h.goBackIn(id));
                expect(await h.poke(id), log.join(' > ')).toEqual(held > 0 ? [held, bank + purse, 0] : [purse, bank, 0]);
                life.set(id, 'running');
            }
            await h.save.holdSosWallets();
            expect((await h.receipts()).length, log.join(' > ')).toBeLessThanOrEqual(2 * RUNS.length);
        }
        expect(lefts).toBeGreaterThan(0);
    });
});
