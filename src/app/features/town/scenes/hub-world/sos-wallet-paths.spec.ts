import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { of } from 'rxjs';
import { addRxPlugin, createRxDatabase, randomToken, type RxDatabase } from 'rxdb';
import { RxDBMigrationSchemaPlugin } from 'rxdb/plugins/migration-schema';
import { getRxStorageMemory } from 'rxdb/plugins/storage-memory';
import { PmdAuthService } from '../../../../core/services/auth/pmd-auth.service';
import {
    pmdBagSchema, pmdHomeSchema, pmdLocalSchema, pmdMissionSchema, pmdProfileSchema, pmdProgressSchema, pmdRunStateSchema, pmdStorageSchema,
} from '../../../../core/services/database/database.schema';
import { DatabaseService, type PmdRunState } from '../../../../core/services/database/database.service';
import { validatedSaveStorage } from '../../../../core/services/database/save-validation';
import { SaveService } from '../../../../core/services/save/save.service';
import { getDungeonById } from '../../../../shared/config/dungeon-registry';
import { DungeonScene } from '../../../dungeon/scenes/dungeon.scene';
import { DungeonRunService } from '../../../dungeon/services/dungeon-run.service';
import { RescueCodeService } from '../../../dungeon/services/rescue-code.service';
import { SosWalletReturnService } from '../../../dungeon/services/sos-wallet-return.service';
import { ScreenNoticeService } from '../../../../core/services/screen-notice/screen-notice.service';
import { enInstant } from '../../../../../testing/en-pack';
import { TranslationService } from '@singularity/ngx-utils';
import { RescueService } from '../../../dungeon/services/rescue.service';
import type { ExpeditionBoardResult, ExpeditionRow } from '../../../dungeon/ui/dialog/expedition-board-dialog/expedition-board-dialog.component';
import { HubWorldScene } from './hub-world.scene';

/**
 * Every way through the square and the dungeon's door that a run holding a
 * wallet can take (doc 05 section 4's table, the `S..` rows; owner 2026-12-23,
 * #7710): the real scene methods over the real `SaveService`, `DatabaseService`
 * and `RescueCodeService` on an in-memory save.
 *
 * The table's team: 200 went down with it, 50 earned since, 700 in the bank.
 */
addRxPlugin(RxDBMigrationSchemaPlugin);
let opened: RxDatabase | undefined;
const collection = (schema: { version: number }) => ({
    schema, migrationStrategies: Object.fromEntries(Array.from({ length: schema.version }, (_, i) => [i + 1, (d: unknown) => d])),
});
const DUNGEON = getDungeonById('tiny-woods')!;
const SEED = 4242;

async function harness(job: { status: string } | null = null) {
    opened = await createRxDatabase({ name: `sos_paths_${randomToken(10)}`, storage: validatedSaveStorage(getRxStorageMemory()), multiInstance: false });
    await opened.addCollections({
        pmdProfile: collection(pmdProfileSchema), pmdBag: collection(pmdBagSchema), pmdStorage: collection(pmdStorageSchema),
        pmdHome: collection(pmdHomeSchema), pmdLocal: collection(pmdLocalSchema), pmdRunState: collection(pmdRunStateSchema),
        pmdMissions: collection(pmdMissionSchema), pmdProgress: collection(pmdProgressSchema),
    } as unknown as Parameters<RxDatabase['addCollections']>[0]);
    const db = Object.assign(Object.create(DatabaseService.prototype), {
        database: opened, ready: Promise.resolve(), saveEpoch: signal(0), saveOperations: Promise.resolve(),
    }) as DatabaseService;
    // Offline is a board that answers nothing (`job` null); a code asks no board.
    const listMine = vi.fn(async () => (job ? [{ id: 42, postedByMe: true, claimedByName: 'Pikachu', ...job }] : []));
    TestBed.resetTestingModule();
    TestBed.configureTestingModule({
        providers: [
            { provide: DatabaseService, useValue: db },
            { provide: PmdAuthService, useValue: { accountVersion: 1, isSignedIn: () => false } },
            { provide: RescueService, useValue: { listMine, cancel: vi.fn(async () => null) } },
            { provide: TranslationService, useValue: { instant: enInstant } },
        ],
    });
    const save = TestBed.inject(SaveService);
    const run = TestBed.inject(DungeonRunService);
    const codes = TestBed.inject(RescueCodeService);
    const sosWallet = TestBed.inject(SosWalletReturnService);
    const notices = TestBed.inject(ScreenNoticeService);
    await save.updateProfile({ money: 200, bankMoney: 700, storyFlags: {} });

    const poke = async () => {
        const profile = await save.getProfile();
        return [profile.money, profile.bankMoney ?? 0, (await db.getRunState(DUNGEON.id))?.walletAtCollapse ?? 0];
    };
    const row = async () => (await db.getRunState(DUNGEON.id))!;
    /** What the purse held at each thing the square did. */
    const seen: [string, ...number[]][] = [];
    const note = (what: string) => async () => { seen.push([what, ...await poke()]); };
    let answer: (rows: ExpeditionRow[]) => ExpeditionBoardResult = () => undefined;
    const rowsShown: ExpeditionRow[][] = [];
    const confirm = vi.fn(async (_prompt: { note?: string; body?: string }) => true);
    const hub = Object.assign(Object.create(HubWorldScene.prototype) as object, {
        db, save, run, sosWallet, rescueCodes: codes, hubVisitId: 1, auth: { accountVersion: 1 }, scene: { isActive: () => true },
        awaitRejoinFollow: async () => undefined, rescueOffers: { reconcile: async () => undefined },
        gatheringLine: { during: (work: Promise<unknown>) => work }, rescue: { listMine }, rescueThanks: { offer: note('thank-you') }, crashReports: { reportRejection: () => () => undefined },
        session: { isActive: () => false }, settleFloorBoosts: async () => undefined, closeGateUi: vi.fn(),
        storyDirector: { bossBeatAt: async () => null }, storyState: { hasBeat: async () => false },
        runDisplayName: (id: string) => id, storyText: (key: string, params?: Record<string, string>) => (params?.['money'] ? `${key}:${params['money']}` : key),
        sayStory: vi.fn(async () => undefined), itemText: (id: string) => id,
        trans: { instant: (key: string) => key }, changeScene: note('into the dungeon'),
        dialogService: {
            confirm,
            open: (_component: unknown, config: { data: { rows: ExpeditionRow[] } }) => {
                rowsShown.push(config.data.rows);
                return { closed: of(answer(config.data.rows)) };
            },
        },
    });
    const dungeon = Object.assign(Object.create(DungeonScene.prototype) as object, {
        db, saveService: save, sosWallet, auth: { accountVersion: 1 }, crashReports: { reportRejection: () => (error: unknown) => { throw error; } },
        run: {
            hasResume: () => false, isActive: () => true, isDojo: () => false, isPit: () => false, raidWeekKey: () => null, isRaid: () => false,
            dungeon: () => DUNGEON, runSeed: () => SEED, isFollowingParty: () => false, resumeSaved: vi.fn(),
        },
    }) as { run: Record<string, unknown> };
    const call = (proto: object, self: object, name: string, ...args: unknown[]) =>
        (proto as Record<string, (...args: unknown[]) => Promise<unknown>>)[name].call(self, ...args);

    // The team fell, the SOS went up, and town paid 50.
    await db.saveRunState({
        dungeonId: DUNGEON.id, runSeed: SEED, floorNumber: 2, belly: 50, inventory: [], status: 'awaiting-rescue',
        ...(job === null ? { rescueJobId: null, rescueCode: 'X'.repeat(20) } : { rescueJobId: 42 }),
    });
    await save.holdSosWallets();
    await save.earnMoney(50);

    return {
        /** The notice on screen, or nothing. */
        said: () => notices.current()?.text,
        db, save, run, poke, row, seen, rowsShown, confirm, dungeon, listMine,
        sayStory: (hub as unknown as { sayStory: ReturnType<typeof vi.fn> }).sayStory,
        /** Stand in the square with the expedition board open, and answer it. */
        board: (pick: typeof answer) => { answer = pick; return call(HubWorldScene.prototype, hub, 'reviewFrozenRuns'); },
        resume: (state: PmdRunState) => call(HubWorldScene.prototype, hub, 'launchFrozenRun', DUNGEON, state),
        follow: (runSeed: number) => call(HubWorldScene.prototype, hub, 'followPartyRun', { dungeonId: DUNGEON.id, runSeed, runId: 'party' }),
        cannotResume: (state: PmdRunState) => call(HubWorldScene.prototype, hub, 'returnUnresumableRun', state, 'unknown-dungeon'),
        /** "Abandon run" at the defeat: the collapse's money half. */
        abandonAtDefeat: () => call(DungeonScene.prototype, dungeon, 'applyCollapsePenalty'),
        entry: () => call(DungeonScene.prototype, dungeon, 'guardSavedRun'),
        /** A friend's all-clear, typed in (`RescueCodeService`, no board and no connection). */
        allClear: async () => {
            const sos = codes.read(codes.sosCodeFor(await row(), 'Lucario')!);
            if (!sos.ok) throw new Error('unreadable');
            const aok = codes.read(codes.aokCodeFor(sos.code, 'Pikachu')!);
            if (!aok.ok) throw new Error('unreadable');
            return codes.redeemAokCode(aok);
        },
        /** Did the square arm the parked run's resume? */
        armed: () => run.consumeResume() !== null,
    };
}

afterEach(async () => { vi.restoreAllMocks(); if (opened && !opened.closed) await opened.remove(); opened = undefined; });

describe('a run holding the wallet, through the square and the dungeon door (doc 05 §4)', () => {
    it('S03 a rescue read on the board moves nothing until the player resumes', async () => {
        const h = await harness({ status: 'rescued' });
        await h.board(() => undefined);
        expect(h.rowsShown[0][0].rescueStatus).toBe('rescued');
        expect(await h.poke()).toEqual([50, 700, 200]);
        await h.board(() => undefined);
        expect(await h.poke()).toEqual([50, 700, 200]);
    });

    it('S05, S35 Accept & return: the thank-you is asked over the purse and the bank, then they change hands, then the dungeon', async () => {
        const h = await harness({ status: 'rescued' });
        await h.board(rows => ({ action: 'resume', state: rows[0].state }));
        await vi.waitFor(() => expect(h.seen).toHaveLength(2));
        expect(h.seen).toEqual([['thank-you', 50, 700, 200], ['into the dungeon', 200, 750, 0]]);
        expect(h.armed()).toBe(true);
        expect(h.said()).toBe('Your 50 Poké from town is safe in the Persian Bank. The 200 Poké your team was carrying is back in your purse.');
    });

    it('S06 with nothing in the purse nothing is banked, and nothing is said', async () => {
        const h = await harness({ status: 'rescued' });
        await h.save.updateProfile({ money: 0 });
        await h.resume(await h.row());
        await vi.waitFor(() => expect(h.seen).toEqual([['into the dungeon', 200, 700, 0]]));
        expect(h.said()).toBeUndefined();
    });

    it('names all the run went down with, what it found included, as the board and the SOS window do', async () => {
        const h = await harness({ status: 'rescued' });
        await h.resume({ ...await h.row(), money: 30 });
        expect(h.said()).toContain('The 230 Poké your team was carrying');
    });

    it('S21 a wallet that came out just before the tab closed is not on the board as held', async () => {
        const h = await harness();
        await h.allClear();
        const settle = vi.spyOn(h.db, 'setFrozenWallet').mockRejectedValueOnce(new Error('tab closed'));
        await expect(h.save.resumeSosWallet(await h.row(), () => true)).rejects.toThrow('tab closed');
        settle.mockRestore();
        expect(await h.poke()).toEqual([200, 750, 200]);
        await h.board(() => undefined);
        expect(h.rowsShown[0][0].state.walletAtCollapse).toBe(0);
    });

    it.each([['cancelled', 'withdrawn'], ['expired', 'expired']])('S09 an SOS that comes back %s from the board takes the held Poké and no other', async (status, word) => {
        const h = await harness({ status });
        await h.board(() => undefined);
        expect(h.confirm.mock.calls[0][0].body).toBe(`story.rescue.ended.${word}-body-held:200`);
        expect(await h.poke()).toEqual([50, 700, 0]);
        expect(await h.db.getRunState(DUNGEON.id)).toBeNull();
    });

    it('S38 an all-clear whose answer from the board was lost: the SOS it took down is a rescue, not a loss', async () => {
        const h = await harness({ status: 'cancelled' });
        await h.db.saveRunState({ ...await h.row(), rescueCode: 'X'.repeat(20) });
        expect(await h.allClear()).toBe('board-unreachable');
        await h.board(rows => ({ action: 'resume', state: rows[0].state }));
        await vi.waitFor(() => expect(h.seen).toEqual([['into the dungeon', 200, 750, 0]]));
        expect(h.rowsShown[0]).toEqual([{ state: expect.objectContaining({ status: 'active', walletAtCollapse: 200 }) }]);
        expect(h.confirm).not.toHaveBeenCalled();
        expect(h.run.consumeResume()).toMatchObject({ floor: 2, rescued: true });
        // The run is out of its SOS, and nothing of the all-clear stays in the save
        await h.db.saveRunState({ ...await h.row(), status: 'active' });
        await h.save.holdSosWallets();
        expect(Object.keys((await h.save.getProfile()).storyFlags)).toEqual([]);
    });

    it('S10 a run rescued by a code and then abandoned sends the held Poké home to the purse', async () => {
        const h = await harness();
        expect(await h.allClear()).toBe('revived');
        await h.board(rows => (rows.length ? { action: 'abandon', state: rows[0].state } : undefined));
        expect(await h.poke()).toEqual([250, 700, 0]);
        expect(await h.db.getRunState(DUNGEON.id)).toBeNull();
    });

    it('S11 a run this build cannot rebuild sends it home too, and says the amount, rescued or not', async () => {
        for (const rescued of [false, true]) {
            const h = await harness();
            if (rescued) await h.allClear();
            expect(await h.cannotResume(await h.row())).toContain('story.hub.parked.retired.money:200');
            expect(await h.poke()).toEqual([250, 700, 0]);
            await opened!.remove();
        }
    });

    it('S12 left to follow the party into the same dungeon, or replaced by another run of it, sends it home', async () => {
        const followed = await harness();
        await followed.allClear();
        expect(await followed.follow(1)).toBeNull();
        expect(followed.confirm.mock.calls[0][0].note).toBe('story.hub.party.parked.money:200');
        expect(await followed.poke()).toEqual([250, 700, 0]);
        await opened!.remove();

        const replaced = await harness();
        await replaced.allClear();
        replaced.dungeon.run['runSeed'] = () => 1;
        await replaced.entry();
        expect(await replaced.poke()).toEqual([250, 700, 0]);
    });

    it('S15 a second faint abandoned on the spot takes what went back in, and not what was banked', async () => {
        const h = await harness({ status: 'rescued' });
        await h.resume(await h.row());
        await vi.waitFor(() => expect(h.seen).toHaveLength(1));
        expect(await h.abandonAtDefeat()).toBe(200);
        expect(await h.poke()).toEqual([0, 750, 0]);
    });

    it('S18 rescued by a code and resumed, from the board or the gate', async () => {
        const h = await harness();
        await h.allClear();
        expect(await h.poke()).toEqual([50, 700, 200]);
        await h.resume(await h.row());
        await vi.waitFor(() => expect(h.seen).toEqual([['into the dungeon', 200, 750, 0]]));
        expect(h.run.consumeResume()?.rescued).toBe(true);
    });

    it('S19 rescued by a code and rejoined through the party: the same as a resume', async () => {
        const h = await harness();
        await h.allClear();
        expect(await h.follow(SEED)).toBeNull();
        expect(h.confirm).not.toHaveBeenCalled();
        expect(h.said()).toContain('Your 50 Poké from town');
        expect(await h.poke()).toEqual([200, 750, 0]);
        expect(h.armed()).toBe(true);
    });

    it('S20 entered on its own seed with no resume armed: the dungeon hands it back before it arms the run', async () => {
        const h = await harness();
        await h.allClear();
        await h.entry();
        expect(h.said()).toContain('Your 50 Poké from town');
        expect(h.dungeon.run['resumeSaved']).toHaveBeenCalledOnce();
        expect(await h.poke()).toEqual([200, 750, 0]);
    });

    it('S24 the run is not entered when the account changed under the resume', async () => {
        const h = await harness();
        await h.allClear();
        vi.spyOn(h.save, 'resumeSosWallet').mockResolvedValueOnce(null);
        await h.resume(await h.row());
        expect(h.seen).toEqual([]);
        expect(h.said()).toBeUndefined();
        expect(h.armed()).toBe(false);
        expect(await h.poke()).toEqual([50, 700, 200]);
    });

    it('S24 nor through the dungeon door: the run is not armed, and the door says so', async () => {
        const h = await harness();
        await h.allClear();
        const before = await h.row();
        vi.spyOn(h.save, 'resumeSosWallet').mockResolvedValueOnce(null);
        expect(await h.entry()).toBe('refused');
        expect(h.dungeon.run['resumeSaved']).not.toHaveBeenCalled();
        expect(h.said()).toBeUndefined();
        expect(await h.row()).toEqual(before);
        expect(await h.poke()).toEqual([50, 700, 200]);
    });

    it('S32 offline: a board SOS waits as it was, and a code brings the team home with no connection', async () => {
        const board = await harness({ status: 'rescued' });
        board.listMine.mockResolvedValue([]);
        await board.board(() => undefined);
        expect(board.rowsShown[0][0].rescueStatus).toBe('waiting');
        expect(await board.poke()).toEqual([50, 700, 200]);
        await opened!.remove();

        const code = await harness();
        expect(await code.allClear()).toBe('revived');
        await code.resume(await code.row());
        expect(await code.poke()).toEqual([200, 750, 0]);
    });
});
