import { vi } from 'vitest';

vi.mock('phaser', async () =>
    (await import('../../../../testing/phaser.mock')).phaserModuleMock(),
);

import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { TranslationService } from '@singularity/ngx-utils';
import { NEVER, of } from 'rxjs';
import { ACQUISITION_CATALOG_VERSION } from '@singularity/pmd-contracts';

import { fakeReceiptRegister } from '../../../../testing/fake-receipt-register';
import { answerPmdApiAsSent } from '../../../../testing/pmd-api-testing';
import { useRecruitReceipts } from '../../../../testing/recruit-receipts-switch';
import { PmdAuthService } from '../../../core/services/auth/pmd-auth.service';
import { provideGameClock } from '../../../core/services/clock/game-clock';
import { DatabaseService, type PmdRosterEntry } from '../../../core/services/database/database.service';
import { AcquisitionCatalogMismatchService } from '../../../core/services/registry/acquisition-catalog-mismatch';
import { DEVICE_KEY_BACKEND, MemoryDeviceKeyBackend } from '../../../core/services/registry/device-key.store';
import { KeptRecruitsStore } from '../../../core/services/registry/kept-recruits.store';
import { RecruitReceiptsService } from '../../../core/services/registry/recruit-receipts.service';
import { REGISTRY_ATTESTATION_PUBLIC_KEY, RegistryService } from '../../../core/services/registry/registry.service';
import { SaveService } from '../../../core/services/save/save.service';
import { FakeCollection, FakeDatabaseService } from '../../../core/services/sync/restore-db.testing';
import { SyncService } from '../../../core/services/sync/sync.service';
import { BALANCE } from '../../../shared/config/balance.config';
import { getDungeonById } from '../../../shared/config/dungeon-registry';
import { PIT_BOSS_INTERVAL, PIT_ID, pitSegmentDef } from '../../../shared/config/pit-config';
import { STORY_DESCENTS } from '../../story/config/story-descents.config';
import { shinyRosterId } from '../../../shared/lib/boss-taken/boss-taken';
import { campOwnedFlag, habitatOf } from '../../../shared/lib/camp-housing/camp-housing';
import { PIT_MINI_BOSS_DRAW } from '../../../shared/lib/recruit-ask/recruit-ask';
import type { ReceiptAsk } from '../../../shared/lib/registry/waiting-receipts';
import { CutsceneDirector } from '../../../shared/lib/cutscene-stage/cutscene-director';
import { pitMiniBossShiny } from '../lib/pit-mini-boss';
import { EntityGrid } from '../lib/turn-system/entity-grid';
import { DungeonRunService } from '../services/dungeon-run.service';
import { RegisterListService } from '../services/register-list/register-list.service';
import { parkedRunResume } from '../services/parked-resume';
import type { BossFloor } from './boss-floor';
import { DungeonScene } from './dungeon.scene';

/**
 * A page that closes around a yes, at every moment it can (doc 28 §3.1.16):
 * the Pokémon is there once, and so is its receipt.
 *
 * A "page" is a whole new set of services, a scene and a run over one save
 * and one register, so a reload keeps exactly what was written. A page is
 * closed in the middle of something by holding that write forever: nothing
 * after it happens. The scene's seams, the run, the save, the database's own
 * methods and the register's client are the real ones.
 */

const WILD = 'tiny-woods';
const BOSS = getDungeonById('mt-thunder')!;
/** A story descent: the same dungeon's boss, on a floor higher up. */
const DESCENT = STORY_DESCENTS.find(descent => !descent.crew)!;
const DESCENT_BOSS = getDungeonById(DESCENT.dungeonId)!;
const FLOOR = 2;
const SEED = 4242;
const NUMBER = { salt: 987654321, key: crypto.randomUUID() };
const ASK = { species: 'Whismur', level: 7, moves: ['Pound'], floor: FLOOR, draw: 9, x: 5, y: 3 };
const PLAIN = { species: 'Whismur', level: 4, moves: ['Pound'], position: { x: 3, y: 3 } };

type Any = Record<string, (...args: unknown[]) => unknown>;
const call = (scene: object, method: string, ...args: unknown[]) =>
    (DungeonScene.prototype as unknown as Any)[method].apply(scene, args);
/** Said of a shiny that joined and can't be registered. */
const STAYS = 'story.register.run.shiny-stays';
const never = <T>() => new Promise<T>(() => undefined);

let db: FakeDatabaseService;
let register: ReturnType<typeof fakeReceiptRegister>;
let account: number | null;

interface PageOptions {
    from?: 'fresh' | 'resume';
    where?: 'wild' | 'boss' | 'descent' | 'pit';
    /** Signed in, and given a number at Set Out. */
    numbered?: boolean;
    /** Another number's coats than `NUMBER.salt`. */
    salt?: number;
    boxStaysUp?: boolean;
    /** The Pit trial's floor. */
    trial?: number;
    inParty?: boolean;
}

/** The services of one page: gone with it, over the save that stays. */
function services() {
    TestBed.resetTestingModule();
    const user = signal(account === null ? null : { id: account });
    TestBed.configureTestingModule({ providers: [
        provideGameClock(),
        { provide: REGISTRY_ATTESTATION_PUBLIC_KEY, useValue: '' },
        { provide: DEVICE_KEY_BACKEND, useValue: new MemoryDeviceKeyBackend() },
        { provide: DatabaseService, useValue: db },
        { provide: AcquisitionCatalogMismatchService, useValue: { noticed: async () => undefined } },
        { provide: PmdAuthService, useValue: {
            user, accountId: () => user()?.id ?? null, accountVersion: 0, isSignedIn: () => user() !== null,
            sessionStarted$: NEVER, renewSession: async () => false,
        } },
        { provide: SyncService, useValue: { pushSnapshot: async () => true } },
        { provide: TranslationService, useValue: { instant: (key: string) => key } },
        answerPmdApiAsSent(request => register.reply(request)),
    ] });
    return {
        save: TestBed.inject(SaveService),
        registry: TestBed.inject(RegistryService),
        receipts: TestBed.inject(RecruitReceiptsService),
        kept: TestBed.inject(KeptRecruitsStore),
    };
}

async function page({ from = 'fresh', where = 'wild', numbered = true, salt = NUMBER.salt, boxStaysUp = false, trial = PIT_BOSS_INTERVAL, inParty = false }: PageOptions = {}) {
    const { save, registry, receipts, kept } = services();
    const run = TestBed.runInInjectionContext(() => new DungeonRunService());
    const dungeon = { wild: getDungeonById(WILD)!, boss: BOSS, descent: DESCENT_BOSS, pit: null }[where];
    const id = dungeon?.id ?? PIT_ID;
    if (dungeon) run.startRun(dungeon, SEED);
    else run.startPitRun(SEED);
    if (where === 'descent') await run.applyStoryDescent(DESCENT.beat);
    const floor = where === 'wild' ? FLOOR : where === 'pit' ? trial : run.totalFloors() + 1;
    if (where === 'pit') run.pitAdvanceTo(floor);
    const row = from === 'resume' ? await db.getRunState(id) : null;
    if (row) run.setResume(parkedRunResume(row, row.floorNumber));
    else run.setCoatSalt(salt, numbered ? NUMBER.key : null);
    if (!row) {
        await db.saveRunState({
            dungeonId: id, runSeed: SEED, floorNumber: floor, belly: 80, inventory: [], status: 'active', rescueJobId: null,
            ...run.coatRecord(floor),
        });
    }
    /** The questions this page put to the player, each waiting for its answer. */
    const questions: ((yes: boolean) => void)[] = [];
    /** The receipt each question spoke of, or undefined where it said its Pokémon can't be registered. */
    const told: (ReceiptAsk | undefined)[] = [];
    const placed: PmdRosterEntry[] = [];
    const log: string[] = [];
    /** Said over the field, and in the box that says a boss joined. */
    const overField: string[] = [];
    const boxes: string[][] = [];
    const reported: string[] = [];
    const sayNoAccount = vi.fn(async () => undefined);
    const leader = { id: 'player', position: { x: 4, y: 3 } };
    const scene = Object.assign(Object.create(DungeonScene.prototype) as object, {
        run, db, saveService: save, guildRegistry: registry, recruitReceipts: receipts,
        registerList: {
            sayNoAccount, readPlaces: async () => undefined,
            askLine: (ask?: ReceiptAsk) => void told.push(ask),
            shinyLine: (ask?: ReceiptAsk) => TestBed.inject(RegisterListService).shinyLine(ask),
        },
        entityGrid: new EntityGrid(), playerAdapter: leader,
        session: { selfId: 'me', isActive: () => inParty, peers: () => [] },
        trans: { instant: (key: string) => key },
        dungeonTurnStore: {
            addMessage: (key: string, params?: { name?: string; next?: string; floor?: number }) => log.push(params?.floor ? `${key}:${params.next}:${params.floor}` : key), floorNumber: () => floor, inventory: () => [], resumeDungeon: vi.fn(),
            showFloorBanner: (key: string) => overField.push(key),
        },
        dialogService: {
            confirm: ({ title }: { title: string }) => {
                // No nickname: the second question is `recruit-nickname-ask.spec.ts`'s
                if (title === 'story.dungeon.recruit.nickname.title') return Promise.resolve(false);
                return new Promise<boolean>(answer => questions.push(answer));
            },
            open: (_box: unknown, { data }: { data: { lines: string[] } }) => {
                boxes.push(data.lines);
                return { closed: boxStaysUp ? NEVER : of(undefined) };
            },
        },
        battleSfx: { play: async () => undefined },
        auth: TestBed.inject(PmdAuthService),
        crashReports: { reportRejection: (at: string) => () => reported.push(at) },
        acquisitionRun: null, acquisitionRefusalsSaid: new Set<string>(), carriedInLoadout: null,
        inBossArena: () => false, ringWalkable: () => () => true, freeTileNear: () => ({ x: 1, y: 1 }),
        spawnAllyEntity: async (entry: PmdRosterEntry) => placed.push(entry) > 0,
    });
    Object.defineProperty(scene, 'advanceFloor', { value: vi.fn(async () => undefined) });
    // The engine's half of a question asked again: straight to the scene
    Object.assign(scene, { turnEngine: { offerRecruit: (ask: unknown) => call(scene, 'offerWildRecruit', ask) } });
    const boss = (scene as unknown as { bossFloor: BossFloor }).bossFloor;
    boss.shinySlots = [0];
    // What a dungeon entry does before the team walks in, and as it does
    await call(scene, 'settleEntryRecruits');
    call(scene, 'openAcquisitionRun');
    receipts.nudge();
    return {
        scene, run, save, registry, receipts, kept, boss, questions, told, placed, log, overField, boxes, reported, sayNoAccount,
        /** The next question on the screen, answered. */
        answer: async (yes: boolean) => {
            await vi.waitFor(() => expect(questions).toHaveLength(1));
            questions[0](yes);
        },
        offer: (recruit: object = PLAIN) => call(scene, 'offerWildRecruit', recruit) as Promise<'party' | 'storage' | null>,
        askAgain: () => call(scene, 'askOpenRecruits') as Promise<void>,
    };
}

/** The game opened again, in town. */
async function town() {
    const s = services();
    await s.registry.syncPending();
    s.receipts.nudge();
    return s;
}

const roster = async () => ((await db.store['pmdRoster'].find().exec()) as unknown as PmdRosterEntry[]).filter(entry => entry.id !== 'hero');
const records = async () => (await db.extras['pmdTownRecords'].findOne('main').exec()) as unknown as {
    pendingReceipts?: { kind: string; id?: string }[]; pendingPrizes: { id: string }[];
};
const waiting = async () => ((await records()).pendingReceipts ?? []).map(row => row.id ?? row.kind);
const settled = () => vi.waitFor(async () => expect(await waiting()).toEqual([]));

/** The one Pokémon, and the one receipt that names it. */
async function onceWithReceipt() {
    await settled();
    const [entry, ...more] = await roster();
    expect(more).toEqual([]);
    expect([...register.receipts.keys()]).toEqual([entry.id]);
    return entry;
}

useRecruitReceipts(true);
beforeEach(async () => {
    account = 42;
    register = fakeReceiptRegister();
    db = new FakeDatabaseService();
    db.extras['pmdTownRecords'] = new FakeCollection('id');
    await db.store['pmdRoster'].insert({
        id: 'hero', species: 'Pikachu', dexNo: 25, level: 8, xp: 0, moves: [], heldItem: null, partySlot: 0,
        isBossRecruit: false, recruitedAt: '2026-12-01T00:00:00.000Z',
    });
    await services().save.updateProfile({
        heroRosterId: 'hero', storyFlags: { [campOwnedFlag(habitatOf('Whismur')!)]: true },
    });
    vi.spyOn(CutsceneDirector.prototype, 'flashWhite').mockResolvedValue(undefined);
});
afterEach(() => vi.restoreAllMocks());

describe('nothing closes: a yes, its Pokémon and its receipt', () => {
    it('a plain wild joins at once, and no slot is asked for it', async () => {
        const one = await page();
        const placement = one.offer();
        await one.answer(true);
        expect(await placement).toBe('party');
        const entry = await onceWithReceipt();
        expect(entry).toMatchObject({ species: 'Whismur', level: 4, moves: ['Pound'], origin: 'wild' });
        expect(one.placed.map(each => each.id)).toEqual([entry.id]);
        expect(one.told).toMatchObject([{ kind: 'wild', species: 'Whismur' }]);
        expect(new Set(register.calls.map(each => each.path))).toEqual(new Set(['runs', 'receipts']));
        // The entry's own run is the one it is filed under: opened once, whoever asked first
        expect(register.runsOpened()).toBe(1);
        const [[item]] = register.items();
        expect(item).toMatchObject({ kind: 'wild', floor: FLOOR, species: 'Whismur', gender: entry.gender });
        expect(item).not.toHaveProperty('coatDraw');
        expect(register.asked('runs')[0].body).toMatchObject({ catalogVersion: ACQUISITION_CATALOG_VERSION, dungeonId: WILD, numberKey: NUMBER.key });
        expect(one.reported).toEqual([]);
    });

    it('a no asks for nothing and keeps nothing', async () => {
        const one = await page();
        const placement = one.offer();
        await one.answer(false);
        expect(await placement).toBeNull();
        await one.receipts.send();
        expect(await roster()).toEqual([]);
        expect(register.asked('receipts')).toEqual([]);
    });

    it.each([
        ['a shiny of a run with no number', { numbered: false }, { ...PLAIN, shiny: true, coat: { floor: FLOOR, draw: 9 } }],
        ['a shiny no draw names', {}, { ...PLAIN, shiny: true }],
        ['one the register files nowhere on that floor', {}, { ...PLAIN, species: 'Magikarp' }],
    ])('%s joins, was said to be one that can\'t be registered, and no receipt is asked for it', async (_what, options, recruit) => {
        const one = await page(options);
        const placement = one.offer(recruit);
        await one.answer(true);
        await placement;
        await one.receipts.send();
        expect(await roster()).toHaveLength(1);
        expect(one.told).toEqual([undefined]);
        expect(await waiting()).toEqual([]);
        expect(register.asked('receipts')).toEqual([]);
        // Only a shiny is told of again as it joins
        const again = 'shiny' in recruit ? [STAYS] : [];
        expect(one.log).toEqual(again);
        expect(one.overField).toEqual(again);
    });

    it.each([
        ['one that can be registered says nothing more', {}, []],
        ['one met in a hidden room is told of', { secretRoom: { kind: 'secret' } }, [STAYS]],
    ])('a shiny under the run\'s number: %s', async (_what, where, line) => {
        const one = await page();
        Object.assign(one.scene, where);
        const placement = one.offer({ ...PLAIN, shiny: true, coat: { floor: FLOOR, draw: 9 } });
        await one.answer(true);
        await placement;
        expect((await roster())[0].shiny).toBe(true);
        expect(one.log).toEqual(line);
        expect(one.overField).toEqual(line);
    });

    it('a shiny that joins a player with no account is told of, also under a host\'s number', async () => {
        account = null;
        const one = await page();
        const placement = one.offer({ ...PLAIN, shiny: true, coat: { floor: FLOOR, draw: 9 } });
        await one.answer(true);
        await placement;
        expect(one.sayNoAccount).toHaveBeenCalledOnce();
        expect(one.log).toEqual([STAYS]);
    });

    it('a shiny the player turned away is not told of', async () => {
        const one = await page({ numbered: false });
        const placement = one.offer({ ...PLAIN, shiny: true, coat: { floor: FLOOR, draw: 9 } });
        await one.answer(false);
        await placement;
        expect(one.log).toEqual(['dungeon.log.recruit.declined']);
        expect(one.overField).toEqual([]);
    });

    it.each([[true, []], [false, [STAYS]]])('a shiny boss, the run with a number %s: the box that says it joined says %j too', async (numbered, line) => {
        const one = await page({ where: 'boss', numbered });
        const asked = one.boss.maybeRecruitBoss(BOSS);
        await one.answer(true);
        await asked;
        expect(one.boxes).toEqual([['story.dungeon.boss.recruit.added', ...line]]);
    });
});

describe('closed while a beaten shiny is asking', () => {
    async function asking() {
        const one = await page();
        await db.noteRunCoatTaken(WILD, SEED, FLOOR, ASK.draw, ASK);
        one.run.openRecruitAsk(ASK, true);
        void one.askAgain();
        await vi.waitFor(() => expect(one.questions).toHaveLength(1));
        return one;
    }

    it('the resume asks again, and the yes brings it and its receipt, by its draw', async () => {
        await asking();
        const back = await page({ from: 'resume' });
        const done = back.askAgain();
        await back.answer(true);
        await done;
        expect(back.told).toMatchObject([{ kind: 'wild', coatDraw: ASK.draw }]);
        expect(await onceWithReceipt()).toMatchObject({ species: 'Whismur', level: 7, shiny: true });
        expect(register.items().flat()).toMatchObject([{ kind: 'wild', floor: FLOOR, coatDraw: ASK.draw }]);
        // The resume's own run, under the number the parked row kept
        expect(register.asked('runs').at(-1)!.body).toMatchObject({ numberKey: NUMBER.key });
        await db.saveSettled();
        expect((await db.getRunState(WILD))?.recruitAsks ?? []).toEqual([]);

        const again = await page({ from: 'resume' });
        await again.askAgain();
        expect(again.questions).toEqual([]);
    });

    it('a yes in two tabs brings one, with one receipt', async () => {
        const first = await asking();
        const second = await page({ from: 'resume' });
        const done = second.askAgain();
        await second.answer(true);
        first.questions[0](true);
        await done;
        await vi.waitFor(async () => expect((await db.getRunState(WILD))?.recruitAsks ?? []).toEqual([]));
        await onceWithReceipt();
    });
});

describe('closed right after the yes', () => {
    /** The page stops at the roster write: the yes is said, the Pokémon is not there. */
    async function stoppedBeforeTheRoster(recruit: object = PLAIN) {
        const one = await page();
        register.state.online = false;
        vi.spyOn(one.save, 'addToRoster').mockImplementation(never);
        void one.offer(recruit);
        await one.answer(true);
        await vi.waitFor(async () => expect(await waiting()).not.toEqual([]));
        expect(await roster()).toEqual([]);
        register.state.online = true;
    }

    it('back in town, it is there, with its receipt', async () => {
        await stoppedBeforeTheRoster();
        await town();
        expect(await onceWithReceipt()).toMatchObject({ species: 'Whismur', level: 4, moves: ['Pound'], origin: 'wild' });
        await town();
        await onceWithReceipt();
    });

    it('straight back into the run, it is there before the team walks in', async () => {
        await stoppedBeforeTheRoster();
        const back = await page({ from: 'resume' });
        expect(await roster()).toHaveLength(1);
        expect(back.reported).toEqual([]);
        await onceWithReceipt();
    });

    it('a shiny is there, and the resume does not ask about it again', async () => {
        await stoppedBeforeTheRoster({ ...PLAIN, shiny: true, coat: { floor: FLOOR, draw: ASK.draw } });
        // Its question, on the parked row since the knockout
        await db.noteRunCoatTaken(WILD, SEED, FLOOR, ASK.draw, ASK);
        expect((await db.getRunState(WILD))?.recruitAsks).toHaveLength(1);
        const back = await page({ from: 'resume' });
        await back.askAgain();
        expect(back.questions).toEqual([]);
        expect(await onceWithReceipt()).toMatchObject({ shiny: true });
        await db.saveSettled();
        expect((await db.getRunState(WILD))?.recruitAsks ?? []).toEqual([]);
    });

    it('stopped after the roster write instead, it is not written twice, and set free it stays gone', async () => {
        const one = await page();
        register.state.online = false;
        vi.spyOn(one.kept, 'change').mockImplementation(never);
        void one.offer();
        await one.answer(true);
        await vi.waitFor(async () => expect(await roster()).toHaveLength(1));
        const [{ id }] = await roster();

        const back = await town();
        expect(await roster()).toHaveLength(1);
        await back.save.removeFromRoster([id]);
        await town();
        await page({ from: 'resume' });
        expect(await roster()).toEqual([]);
    });

    it('with the answer about its receipt on the way, it is asked for again and is the same one', async () => {
        const one = await page();
        register.state.loseNextAnswer = true;
        void one.offer();
        await one.answer(true);
        await vi.waitFor(() => expect(register.receipts.size).toBe(1));
        await town();
        await onceWithReceipt();
    });
});

describe('closed in the instant after yes to a boss, or of a trial\'s prize', () => {
    const joinedBoss = async () => (await roster()).map(({ species, shiny, isBossRecruit }) => ({ species, shiny, isBossRecruit }));

    it('a boss: marked, not there yet, and the next start brings it once', async () => {
        const one = await page({ where: 'boss' });
        vi.spyOn(one.save, 'addToRoster').mockImplementation(never);
        void one.boss.maybeRecruitBoss(BOSS);
        await one.answer(true);
        await vi.waitFor(async () => expect(await waiting()).toHaveLength(1));
        expect(await roster()).toEqual([]);

        await town();
        expect(await joinedBoss()).toEqual([{ species: BOSS.boss.species, shiny: true, isBossRecruit: true }]);
        const back = await page({ from: 'resume', where: 'boss' });
        await back.boss.maybeRecruitBoss(BOSS);
        expect(back.questions).toEqual([]);
        expect(await roster()).toHaveLength(1);
    });

    it('a boss: closed on the "joined" box, the resume of its fight does not ask', async () => {
        const one = await page({ where: 'boss', boxStaysUp: true });
        void one.boss.maybeRecruitBoss(BOSS);
        await one.answer(true);
        await vi.waitFor(async () => expect((await db.getRunState(BOSS.id))?.bossTakenFloor).toBe(one.run.totalFloors() + 1));
        const back = await page({ from: 'resume', where: 'boss' });
        await back.boss.maybeRecruitBoss(BOSS);
        expect(back.questions).toEqual([]);
        expect(await joinedBoss()).toHaveLength(1);
        expect(await waiting()).toEqual([]);
    });

    it('a boss whose yes could not be kept is not marked either, and asks again', async () => {
        const one = await page({ where: 'boss' });
        vi.spyOn(one.save, 'mutateTownRecords').mockRejectedValue(new Error('the save is closed'));
        const asked = one.boss.maybeRecruitBoss(BOSS);
        const failed = expect(asked).rejects.toThrow('the save is closed');
        await one.answer(true);
        await failed;
        const back = await page({ from: 'resume', where: 'boss' });
        void back.boss.maybeRecruitBoss(BOSS);
        await vi.waitFor(() => expect(back.questions).toHaveLength(1));
    });

    it.each([['into storage', false], ['held at the register, with no room', true]])('a trial\'s prize, %s', async (_where, full) => {
        const cap = BALANCE.rosterCap;
        const balance = BALANCE as { rosterCap: number };
        try {
            if (full) balance.rosterCap = 1;
            const one = await page({ where: 'pit' });
            vi.spyOn(one.kept, 'join').mockImplementation(never);
            void one.boss.handlePitBossVictory();
            await vi.waitFor(async () => expect(await waiting()).toHaveLength(1));

            await town();
            const paid = async () => [(await roster()).length, (await records()).pendingPrizes.length];
            expect(await paid()).toEqual(full ? [0, 1] : [1, 0]);
            // The same trial again, off the parked row, pays nothing more
            const back = await page({ from: 'resume', where: 'pit' });
            expect(await back.boss.handlePitBossVictory()).toBe('continue');
            await town();
            expect(await paid()).toEqual(full ? [0, 1] : [1, 0]);
            if (!full) return;
            balance.rosterCap = cap;
            const { registry } = await town();
            const [{ id }] = (await records()).pendingPrizes;
            expect(await registry.claimPrize(id)).toMatchObject({ shiny: true, isBossRecruit: true, origin: 'boss' });
        } finally {
            balance.rosterCap = cap;
        }
    });
});

describe('a boss and a Pit prize have a receipt too', () => {
    it('a boss: joined, filed under the number of its run, in its coat', async () => {
        const one = await page({ where: 'boss' });
        const asked = one.boss.maybeRecruitBoss(BOSS);
        await one.answer(true);
        await asked;
        const entry = await onceWithReceipt();
        expect(entry).toMatchObject({ species: BOSS.boss.species, shiny: true, isBossRecruit: true });
        const floor = BOSS.floors + 1;
        expect(register.items().flat()).toMatchObject([{ kind: 'boss', slot: 0, shiny: true, floor, gender: entry.gender ?? null }]);
        // The question spoke of the very receipt that was asked for
        expect(one.told).toMatchObject([{ kind: 'boss', slot: 0, shiny: true, floor }]);
        expect(register.asked('runs')[0].body).toMatchObject({ dungeonId: BOSS.id, numberKey: NUMBER.key });
    });

    it('the shiny boss of a story descent: the question says so, and it is filed on the descent\'s last floor', async () => {
        const one = await page({ where: 'descent' });
        const asked = one.boss.maybeRecruitBoss(DESCENT_BOSS);
        await one.answer(true);
        await asked;
        const entry = await onceWithReceipt();
        expect(entry).toMatchObject({ species: DESCENT_BOSS.boss.species, shiny: true, isBossRecruit: true });
        const filed = { kind: 'boss', slot: 0, shiny: true, floor: DESCENT.floors };
        expect(one.told).toMatchObject([filed]);
        expect(register.items().flat()).toMatchObject([{ ...filed, entryId: entry.id }]);
        expect([...register.issued.values()]).toMatchObject([{ dungeonId: DESCENT.dungeonId, floor: DESCENT.floors, species: entry.species }]);
        expect(register.asked('runs')[0].body).toMatchObject({ dungeonId: DESCENT.dungeonId, numberKey: NUMBER.key });
        expect(register.asked('runs')[0].body).not.toHaveProperty('entryKind');
    });

    it('its receipt waits with its floor: asked for after a reload, it still names it', async () => {
        register.state.online = false;
        const one = await page({ where: 'descent' });
        const asked = one.boss.maybeRecruitBoss(DESCENT_BOSS);
        await one.answer(true);
        await asked;
        expect(await roster()).toHaveLength(1);
        // The run and the receipt, both in the save
        expect(await waiting()).toHaveLength(2);
        expect(register.receipts.size).toBe(0);

        register.state.online = true;
        await town();
        const entry = await onceWithReceipt();
        expect(register.items().at(-1)).toMatchObject([{ kind: 'boss', shiny: true, floor: DESCENT.floors, entryId: entry.id }]);
    });

    it('a shiny boss of a run with no number joins, and is not asked about', async () => {
        const one = await page({ where: 'boss', numbered: false });
        const asked = one.boss.maybeRecruitBoss(BOSS);
        await one.answer(true);
        await asked;
        await one.receipts.send();
        expect(await roster()).toHaveLength(1);
        expect(one.told).toEqual([undefined]);
        expect(await waiting()).toEqual([]);
        expect(register.asked('receipts')).toEqual([]);
    });

    it('closed right after the yes, the next start brings the boss and its receipt', async () => {
        const one = await page({ where: 'boss' });
        register.state.online = false;
        vi.spyOn(one.save, 'addToRoster').mockImplementation(never);
        void one.boss.maybeRecruitBoss(BOSS);
        await one.answer(true);
        await vi.waitFor(async () => expect(await waiting()).not.toEqual([]));
        register.state.online = true;
        await town();
        expect(await onceWithReceipt()).toMatchObject({ species: BOSS.boss.species });
    });

    it.each([100, 300, 400, 1000, 2500])('the prize of floor %i is filed, and the log says it can be registered', async trial => {
        const one = await page({ where: 'pit', trial });
        await one.boss.handlePitBossVictory();
        const entry = await onceWithReceipt();
        expect(entry).toMatchObject({ shiny: true, partySlot: -1 });
        expect(register.items().flat()).toMatchObject([{ kind: 'pit', floor: trial }]);
        expect(register.asked('runs')[0].body).toMatchObject({ dungeonId: PIT_ID, entryKind: 'pit', numberKey: NUMBER.key });
        expect(one.log).toEqual(['dungeon.log.recruit.trial-prize', 'dungeon.log.recruit.trial-registers']);
    });

    it.each([[50, 100], [150, 200], [350, 400]])('the prize of floor %i is not, and the log names who can be, on floor %i', async (trial, next) => {
        const one = await page({ where: 'pit', trial });
        await one.boss.handlePitBossVictory();
        await one.receipts.send();
        expect(await roster()).toHaveLength(1);
        expect(register.asked('receipts')).toEqual([]);
        expect(one.log).toEqual(['dungeon.log.recruit.trial-prize', `dungeon.log.recruit.trial-unregistered:${pitSegmentDef(next).boss.species}:${next}`]);
    });

    it('with no account nothing is asked, and what that means is said, though never while a party goes on without this player', async () => {
        account = null;
        const boss = await page({ where: 'boss' });
        const asked = boss.boss.maybeRecruitBoss(BOSS);
        await boss.answer(true);
        await asked;
        expect(boss.sayNoAccount).toHaveBeenCalledOnce();
        for (const inParty of [false, true]) {
            const pit = await page({ where: 'pit', trial: inParty ? 200 : 100, inParty });
            await pit.boss.handlePitBossVictory();
            expect(pit.sayNoAccount).toHaveBeenCalledTimes(inParty ? 0 : 1);
            expect(pit.log).toEqual(['dungeon.log.recruit.trial-prize', STAYS]);
        }
        expect(await roster()).toHaveLength(3);
        expect(await waiting()).toEqual([]);
    });

    it('a Pit run with no number pays the same prize, and says it can\'t be registered', async () => {
        const one = await page({ where: 'pit', trial: 100, numbered: false });
        await one.boss.handlePitBossVictory();
        await one.receipts.send();
        expect(await roster()).toHaveLength(1);
        expect(register.asked('receipts')).toEqual([]);
        expect(one.log).toEqual(['dungeon.log.recruit.trial-prize', STAYS]);
        expect((one.scene as { arrivalBanner?: { key: string } }).arrivalBanner?.key).toBe(STAYS);
    });
});

describe('a mini boss of the Pit has a receipt too (doc 103 §2.3)', () => {
    const MINI_FLOOR = 10;
    const MINI = { species: 'Dwebble', level: 13, moves: [], floor: MINI_FLOOR, draw: PIT_MINI_BOSS_DRAW, x: 5, y: 3 };
    const saltWhere = (shiny: boolean): number => {
        for (let coatSalt = 1; ; coatSalt++) if (pitMiniBossShiny({ runSeed: SEED, coatSalt }, MINI_FLOOR) === shiny) return coatSalt;
    };
    const PLAIN_SALT = saltWhere(false);
    const joinsAs = (coatSalt: number) =>
        shinyRosterId({ dungeonId: PIT_ID, runSeed: SEED, coatSalt, floor: MINI_FLOOR, draw: PIT_MINI_BOSS_DRAW }, MINI.species);

    /** It fell on this page, and its question is parked with the run. */
    async function beaten({ salt = PLAIN_SALT, ...options }: PageOptions = {}) {
        const one = await page({ where: 'pit', trial: MINI_FLOOR, salt, ...options });
        await db.noteRunCoatTaken(PIT_ID, SEED, MINI_FLOOR, MINI.draw, MINI);
        one.run.openRecruitAsk(MINI, true);
        return one;
    }
    const resumed = () => page({ from: 'resume', where: 'pit', trial: MINI_FLOOR });
    async function yes(options?: PageOptions) {
        const one = await beaten(options);
        const done = one.askAgain();
        await one.answer(true);
        await done;
        expect(one.reported).toEqual([]);
        return one;
    }
    const openQuestions = async () => {
        await db.saveSettled();
        return (await db.getRunState(PIT_ID))?.recruitAsks ?? [];
    };

    it.each([false, true])('shiny %s: filed once, under the id it joined with, in the coat and with the gender it has', async shiny => {
        const salt = saltWhere(shiny);
        const one = await yes({ salt });
        const entry = await onceWithReceipt();
        expect(entry).toMatchObject({ id: joinsAs(salt), species: MINI.species, level: MINI.level, partySlot: -1, isBossRecruit: true, origin: 'boss' });
        expect(entry.shiny === true).toBe(shiny);
        expect(['M', 'F']).toContain(entry.gender);
        const filed = { kind: 'pit-mini', floor: MINI_FLOOR, species: MINI.species, shiny };
        expect(one.told).toMatchObject([filed]);
        await one.receipts.send();
        expect(register.items()).toMatchObject([[{ ...filed, entryId: entry.id, gender: entry.gender }]]);
        expect(register.asked('runs')[0].body).toMatchObject({ dungeonId: PIT_ID, entryKind: 'pit', numberKey: NUMBER.key });
        // It comes back a boss's
        expect([...register.issued.values()]).toMatchObject([{ kind: 'boss', dungeonId: PIT_ID, ...{ floor: MINI_FLOOR, species: MINI.species, shiny } }]);
        expect(one.log).toEqual(['dungeon.log.recruit.stored']);
        expect(one.overField).toEqual([]);
        expect(await openQuestions()).toEqual([]);
    });

    it('closed right after the yes, the next start brings it and its receipt, and the resume does not ask again', async () => {
        const one = await beaten();
        register.state.online = false;
        vi.spyOn(one.save, 'addToRoster').mockImplementation(never);
        void one.askAgain();
        await one.answer(true);
        await vi.waitFor(async () => expect(await waiting()).not.toEqual([]));
        expect(await roster()).toEqual([]);

        register.state.online = true;
        await town();
        expect(await onceWithReceipt()).toMatchObject({ id: joinsAs(PLAIN_SALT), isBossRecruit: true });
        const back = await resumed();
        await back.askAgain();
        expect(back.questions).toEqual([]);
        expect(await openQuestions()).toEqual([]);
    });

    it('with no connection it waits in the save, and after a reload is asked about as it joined, evolved or not', async () => {
        register.state.online = false;
        const one = await yes();
        const [{ id }] = await roster();
        expect(await waiting()).toEqual(['run', id]);
        await one.save.applyEvolution(id, 'Crustle', 558);

        register.state.online = true;
        await town();
        await onceWithReceipt();
        expect(register.items().flat()).toMatchObject([{ kind: 'pit-mini', entryId: id, species: MINI.species, floor: MINI_FLOOR }]);
    });

    it('an older server refuses it: it waits, and a later page asks again', async () => {
        register.state.unknownKinds = ['pit-mini'];
        const one = await yes();
        await one.receipts.send();
        await one.receipts.send();
        expect(register.items()).toHaveLength(1);
        expect(await waiting()).toEqual([joinsAs(PLAIN_SALT)]);

        register.state.unknownKinds = [];
        await town();
        await onceWithReceipt();
    });

    it('a no asks for nothing', async () => {
        const one = await beaten();
        const done = one.askAgain();
        await one.answer(false);
        await done;
        await one.receipts.send();
        expect(await roster()).toEqual([]);
        expect(await waiting()).toEqual([]);
        expect(register.asked('receipts')).toEqual([]);
    });

    it('somebody in a party who has one from a boss already is not asked, and nor is the register', async () => {
        const one = await beaten();
        await one.save.addToRoster(MINI.species, 20, { isBossRecruit: true, toStorage: true, origin: 'boss' });
        Object.assign(one.scene, { session: { selfId: 'me', isActive: () => true, peers: () => [{ id: 'mate' }] } });
        await one.askAgain();
        await one.receipts.send();
        expect(one.questions).toEqual([]);
        expect(one.log).toEqual(['dungeon.log.recruit.boss-owned-party']);
        expect(await roster()).toHaveLength(1);
        expect(await waiting()).toEqual([]);
        expect(register.asked('receipts')).toEqual([]);
    });

    it.each([false, true])('shiny %s, on a run with no number: it joins, and was said to be one that can\'t be registered', async shiny => {
        const one = await yes({ numbered: false, salt: saltWhere(shiny) });
        await one.receipts.send();
        expect(await roster()).toHaveLength(1);
        expect(one.told).toEqual([undefined]);
        expect(await waiting()).toEqual([]);
        expect(register.asked('receipts')).toEqual([]);
        expect(one.log).toEqual(['dungeon.log.recruit.stored', ...(shiny ? [STAYS] : [])]);
    });

    it('with no account it joins, nothing is asked, and what that means is said', async () => {
        account = null;
        const one = await yes();
        expect(await roster()).toHaveLength(1);
        expect(await waiting()).toEqual([]);
        expect(one.sayNoAccount).toHaveBeenCalledOnce();
    });

    it('with receipts switched off it joins under the same id, and nothing is kept or asked for', async () => {
        (BALANCE as { recruitReceipts: boolean }).recruitReceipts = false;
        const one = await yes();
        expect(await roster()).toMatchObject([{ id: joinsAs(PLAIN_SALT), isBossRecruit: true, partySlot: -1 }]);
        expect(await waiting()).toEqual([]);
        expect(register.asked('receipts')).toEqual([]);
        expect(one.sayNoAccount).not.toHaveBeenCalled();
        expect(await openQuestions()).toEqual([]);
    });
});

describe('closed with no connection', () => {
    it('the yes waits in the save, and goes out at the next floor, in town, or when the browser is back online', async () => {
        for (const back of [
            async () => void (await town()),
            async () => void (await page({ from: 'resume' })),
            async () => {
                register.state.online = false;
                await town();
                register.state.online = true;
                window.dispatchEvent(new Event('online'));
            },
        ]) {
            register = fakeReceiptRegister();
            register.state.online = false;
            for (const entry of await roster()) await db.store['pmdRoster'].findOne(entry.id).exec().then(doc => doc?.remove());
            const one = await page();
            const placement = one.offer();
            await one.answer(true);
            expect(await placement).toBe('party');
            expect(await roster()).toHaveLength(1);
            expect(await waiting()).toEqual(['run', (await roster())[0].id]);
            register.state.online = true;
            await back();
            await onceWithReceipt();
        }
    });

    it('a yes on a run given up from the board still gets its receipt', async () => {
        register.state.online = false;
        const one = await page();
        const placement = one.offer();
        await one.answer(true);
        await placement;
        await db.clearRunState(WILD);
        register.state.online = true;
        await town();
        await onceWithReceipt();
    });

    it('one that evolved meanwhile is asked about as it joined', async () => {
        register.state.online = false;
        const one = await page();
        const placement = one.offer();
        await one.answer(true);
        await placement;
        const [{ id }] = await roster();
        await one.save.applyEvolution(id, 'Loudred', 294);
        register.state.online = true;
        await town();
        await onceWithReceipt();
        expect(register.items().flat()[0]).toMatchObject({ entryId: id, species: 'Whismur' });
    });

    it('with no account there is no receipt, then or later', async () => {
        account = null;
        const one = await page();
        const placement = one.offer();
        await one.answer(true);
        await placement;
        account = 42;
        await town();
        await settled();
        expect(await roster()).toHaveLength(1);
        expect(register.asked('receipts')).toEqual([]);
    });
});
