import { afterEach, describe, expect, it, vi } from 'vitest';

// The scene module pulls in EventBus, which wraps a Phaser emitter, so the
// package comes from the ONE shared factory (`src/testing/phaser.mock.ts`).
vi.mock('phaser', async () =>
    (await import('../../../../testing/phaser.mock')).phaserModuleMock(),
);

import { signal } from '@angular/core';
import type { PitRunRules } from '../../../shared/lib/pit-order/pit-order';
import { TestBed } from '@angular/core/testing';
import { addRxPlugin, createRxDatabase, randomToken, type RxDatabase } from 'rxdb';
import { RxDBMigrationSchemaPlugin } from 'rxdb/plugins/migration-schema';
import { getRxStorageMemory } from 'rxdb/plugins/storage-memory';

import { useBagLimits } from '../../../../testing/bag-limits-switch';
import { DungeonScene } from './dungeon.scene';
import { DungeonTurnStore } from '../lib/turn-system/dungeon-turn.store';
import type { RunResume } from '../services/dungeon-run.service';
import { parkedRunResume } from '../services/parked-resume';
import { DUNGEON_REGISTRY } from '../../../shared/config/dungeon-registry';
import { PIT_ID } from '../../../shared/config/pit-config';
import { validatedSaveStorage } from '../../../core/services/database/save-validation';
import { PendingGrantStore } from '../../../core/services/grant/pending-grant.store';
import { RosterIdentityService } from '../../../core/services/save/roster-identity.service';
import { SaveService } from '../../../core/services/save/save.service';
import { DatabaseService, type PmdRunState } from '../../../core/services/database/database.service';
import {
    pmdBagSchema,
    pmdLocalSchema,
    pmdProfileSchema,
    pmdRunStateSchema,
    pmdStorageSchema,
    pmdTownRecordsSchema,
} from '../../../core/services/database/database.schema';

/**
 * The run's entry save (#6007: players lost the whole bag when a dungeon
 * failed to load). From the moment an item leaves the home bag it is in the
 * home bag or in a saved run.
 *
 * Driven through the REAL `initTurnSystem` (a fresh entry) and the real
 * `onShutdown`, over the real `SaveService` and `DatabaseService` on an
 * in-memory save and the real run store. The floor build after the carry is
 * made to throw at its next step (`openAcquisitionRun`), which is what a
 * failed sprite load, ally or mission fetch looks like from the bag's side.
 * Everything else the scene reaches is an inert stand-in (`standIn`).
 */

const DUNGEON = DUNGEON_REGISTRY[0];
const BUILD_FAILED = new Error('floor build failed');

addRxPlugin(RxDBMigrationSchemaPlugin);
let opened: RxDatabase | undefined;
const identity = (version: number) =>
    Object.fromEntries(Array.from({ length: version }, (_, i) => [i + 1, (d: unknown) => d]));

/**
 * Anything at all: every property is another one, every call returns one,
 * and it is not a thenable (an `await` on it resolves at once).
 */
const inert: unknown = new Proxy(function inertFn() { /* inert */ }, {
    get: (_target, key) => (key === 'then' ? undefined : key === Symbol.toPrimitive ? () => '' : inert),
    apply: () => inert,
});

/** The scene over `own`, with every member it does not name inert. */
function standIn(own: Record<string, unknown>): DungeonScene {
    const target = Object.assign(Object.create(DungeonScene.prototype) as object, own);
    return new Proxy(target, {
        get: (t, key, receiver) => (key in t ? Reflect.get(t, key, receiver) : inert),
    }) as unknown as DungeonScene;
}

const method = (name: string) =>
    (DungeonScene.prototype as unknown as Record<string, (...args: unknown[]) => unknown>)[name];

async function harness(opts: { pit?: boolean; pitOrder?: PitRunRules; resume?: RunResume | null } = {}) {
    opened = await createRxDatabase({
        name: `entry_save_${randomToken(10)}`,
        storage: validatedSaveStorage(getRxStorageMemory()),
        multiInstance: false,
    });
    await opened.addCollections({
        pmdProfile: { schema: pmdProfileSchema, migrationStrategies: identity(pmdProfileSchema.version) },
        pmdBag: { schema: pmdBagSchema, migrationStrategies: identity(pmdBagSchema.version) },
        pmdStorage: { schema: pmdStorageSchema, migrationStrategies: identity(pmdStorageSchema.version) },
        pmdLocal: { schema: pmdLocalSchema, migrationStrategies: identity(pmdLocalSchema.version) },
        pmdRunState: { schema: pmdRunStateSchema, migrationStrategies: identity(pmdRunStateSchema.version) },
        pmdTownRecords: { schema: pmdTownRecordsSchema, migrationStrategies: identity(pmdTownRecordsSchema.version) },
    });
    const db = Object.assign(Object.create(DatabaseService.prototype), {
        database: opened,
        ready: Promise.resolve(),
        saveEpoch: signal(0),
        saveOperations: Promise.resolve(),
    }) as DatabaseService;
    TestBed.resetTestingModule();
    TestBed.configureTestingModule({ providers: [{ provide: DatabaseService, useValue: db }] });
    const save = TestBed.inject(SaveService);
    vi.spyOn(save, 'getStorageCaps').mockResolvedValue({ kangaskhan: 500, home: 500, materials: 500 });
    await save.updateProfile({ money: 100, rankPoints: 0, storyFlags: {} });
    const store = TestBed.inject(DungeonTurnStore);
    store.endDungeon();

    const reports: { where: string; error: unknown }[] = [];
    const crashReports = {
        reportRejection: (where: string) => (error: unknown) => {
            reports.push({ where, error });
        },
    };
    let resume = opts.resume ?? null;
    const run = {
        isActive: () => true,
        isPit: () => opts.pit === true,
        pitOrder: () => opts.pitOrder ?? {},
        pitRules: () => opts.pitOrder ?? {},
        isDojo: () => false,
        isTutorial: () => false,
        isRaid: () => false,
        isStoryRun: () => false,
        consumeResume: () => {
            const taken = resume;
            resume = null;
            return taken;
        },
        hasResume: () => resume !== null,
        isFollowingParty: () => false,
        // The saved-row guard's re-arm (`guardSavedRun`), as the run service does it
        resumeSaved: (state: PmdRunState) => {
            resume = parkedRunResume(state, state.floorNumber);
        },
        consumeJoinFloor: () => null,
        takeRestedBellyBonus: async () => 0,
        takeCafeMeal: async () => null,
        runSeed: () => 77,
        restedBellyBonus: () => 0,
        cafeMealOn: () => null,
        dungeon: () => DUNGEON,
        raidWeekKey: () => null,
        descent: () => null,
        coatSalt: () => 4242,
        setShiniesJoined: vi.fn(),
    };
    let looted: string[] = [];
    let trapUses: Record<string, number> = {};
    const scene = standIn({
        db,
        rosterIdentity: TestBed.inject(RosterIdentityService),
        saveService: save,
        dungeonTurnStore: store,
        crashReports,
        run,
        player: { destroy: vi.fn() },
        leaderEntry: undefined,
        // Fields the scene declares without a value: unset, not inert
        pendingVitalsRestore: null,
        // What `onPreload` peeks before the build consumes the resume
        pitResumeParty: opts.resume?.pitParty ?? null,
        turnsOnFloorCarry: undefined,
        carriedBagCustody: undefined,
        dungeonState: {
            markLooted: (tiles: string[]) => {
                looted = [...tiles];
            },
            getLootedTiles: () => looted,
            restoreTrapUses: (uses: Record<string, number>) => {
                trapUses = { ...uses };
            },
            getTrapUses: () => trapUses,
            getItemLocations: () => [],
        },
        drawVisibleTraps: vi.fn(),
        runDungeonName: () => 'Test Woods',
        // The next step of the floor build after the carry
        openAcquisitionRun: () => {
            throw BUILD_FAILED;
        },
        cleanupTurnSystem: vi.fn(),
    });

    /** A fresh entry's floor build, which throws right after the carry. */
    const enter = async () => {
        await expect(method('initTurnSystem').call(scene, 4, 4, true)).rejects.toBe(BUILD_FAILED);
    };
    const shutDown = () => method('onShutdown').call(scene);
    const homeBag = async () =>
        (await save.getBag()).map(({ itemId, qty, stickyQty }) => ({ itemId, qty, stickyQty }));
    const parked = () => db.getRunState(opts.pit ? PIT_ID : DUNGEON.id);
    const runBag = () => store.inventory().map(stack => ({ ...stack }));

    return { db, save, store, scene, reports, enter, shutDown, homeBag, parked, runBag };
}

afterEach(async () => {
    vi.restoreAllMocks();
    if (opened && !opened.closed) await opened.remove();
    opened = undefined;
});

describe('the entry save: a carried bag is in the home bag or a saved run', () => {
    it('(a) a floor build that throws after the carry leaves the bag in the saved run, and shutting down loses nothing', async () => {
        const h = await harness();
        await h.save.addToBag('oran_berry', 4);
        await h.save.addToBag('reviver_seed', 1);
        await h.save.markBagSticky('reviver_seed', 1);

        await h.enter();

        // The bag left home, and a saved run holds it, the stuck seed still stuck
        expect(await h.homeBag()).toEqual([]);
        const parked = await h.parked();
        expect(parked?.status).toBe('active');
        expect(parked?.inventory).toEqual([
            { itemKey: 'oran_berry', count: 4, sticky: false },
            { itemKey: 'reviver_seed', count: 1, sticky: true },
        ]);
        expect(h.reports).toEqual([]);

        // The scene goes: the saved run answers for the bag, so nothing is
        // given back as well
        const giveBack = vi.spyOn(h.save, 'returnLootToBag');
        h.shutDown();
        await new Promise(resolve => setTimeout(resolve, 0));
        expect(giveBack).not.toHaveBeenCalled();
        expect(await h.homeBag()).toEqual([]);
        expect((await h.parked())?.inventory).toHaveLength(2);
    });

    it('reads the run\'s shinies that already joined before the floor stands any up; a read that fails is reported and holds nothing up', async () => {
        const h = await harness();
        const joined = { dungeonId: DUNGEON.id, runSeed: 77, coatSalt: 4242, floor: 3, draw: 6 };
        await h.save.noteShinyTaken(joined);
        await h.save.noteShinyTaken({ ...joined, runSeed: 78, draw: 1 });
        await h.enter();
        const { setShiniesJoined } = (h.scene as unknown as { run: { setShiniesJoined: ReturnType<typeof vi.fn> } }).run;
        expect(setShiniesJoined).toHaveBeenCalledExactlyOnceWith([{ floor: 3, draw: 6 }]);
        expect(h.reports).toEqual([]);

        const refused = new Error('read refused');
        vi.spyOn(h.save, 'shiniesTaken').mockRejectedValue(refused);
        await h.enter();
        expect(h.reports).toEqual([{ where: 'dungeon/recruit-settle', error: refused }]);
    });

    it('says which Pit legendary can be registered on a fresh entry, and not again when the run is resumed', async () => {
        const h = await harness({ pit: true });
        await h.save.addToBag('apple_red', 1);
        const say = vi.fn();
        Object.assign(h.scene, {
            openAcquisitionRun: () => undefined, sayNoRunNumber: () => undefined, sayPitRegisters: say,
            // The step after the lines
            recruitReceipts: { nudge: () => { throw BUILD_FAILED; } },
        });
        await h.enter();
        expect(say).toHaveBeenCalledOnce();
        // The saved run comes back through its resume
        await h.enter();
        expect(say).toHaveBeenCalledOnce();
    });

    it('settles which run of its seed this is before the entry save, and a resume keeps it (#7897)', async () => {
        const h = await harness();
        const grants = TestBed.inject(PendingGrantStore);
        await grants.enqueue({ id: `loot:${DUNGEON.id}:77:oran_berry`, itemId: 'oran_berry', source: 'loot' });
        await h.save.addToBag('apple_red', 1);
        const round = () => (h.scene as unknown as { runLootRound: number }).runLootRound;

        await h.enter();
        expect(round()).toBe(2);
        // The saved run comes back through its resume: the same run, not a third
        await grants.enqueue({ id: `loot:${DUNGEON.id}:77#2:oran_berry`, itemId: 'oran_berry', source: 'loot' });
        await h.enter();
        expect(h.runBag()).toEqual([{ itemKey: 'apple_red', count: 1 }]);
        expect(round()).toBe(2);
        expect(h.reports).toEqual([]);
    });

    it('(b) a saveRunState that fails leaves the home bag as it was, and the run goes on without the carry', async () => {
        const h = await harness();
        await h.save.addToBag('oran_berry', 4);
        await h.save.addToBag('reviver_seed', 2);
        await h.save.markBagSticky('reviver_seed', 1);
        const before = await h.homeBag();
        const refused = new Error('QuotaExceededError: run state write refused');
        vi.spyOn(h.db, 'saveRunState').mockRejectedValue(refused);

        await h.enter();

        expect(await h.homeBag()).toEqual(before);
        expect(await h.parked()).toBeNull();
        // Not in two places: the live run bag let the carry go too
        expect(h.runBag()).toEqual([]);
        expect(h.reports).toEqual([{ where: 'dungeon/entry-save', error: refused }]);

        // …and only once: the scene going gives nothing back a second time
        const giveBack = vi.spyOn(h.save, 'returnLootToBag');
        h.shutDown();
        await new Promise(resolve => setTimeout(resolve, 0));
        expect(giveBack).not.toHaveBeenCalled();
        expect(await h.homeBag()).toEqual(before);
    });

    it('(b) on a resume, a failed entry save keeps the parked stacks in the run bag and sends only the carry home', async () => {
        const h = await harness({
            resume: { floor: 3, belly: 60, inventory: [{ itemKey: 'heal_seed', count: 2 }] },
        });
        await h.save.addToBag('oran_berry', 3);
        vi.spyOn(h.db, 'saveRunState').mockRejectedValue(new Error('refused'));

        await h.enter();

        expect(await h.homeBag()).toEqual([{ itemId: 'oran_berry', qty: 3, stickyQty: 0 }]);
        expect(h.runBag()).toEqual([{ itemKey: 'heal_seed', count: 2 }]);
    });

    it('(c) a resumed run\'s entry save keeps its party vitals, floor clock, looted tiles, trap uses and money', async () => {
        const party = [
            { rosterId: 'hero', hp: 7, maxHp: 31, pp: [3, 0, 12] },
            { rosterId: 'partner', hp: 19, maxHp: 24, pp: [] },
        ];
        const h = await harness({
            resume: {
                floor: 4,
                belly: 35,
                inventory: [{ itemKey: 'heal_seed', count: 1 }],
                party,
                turnCount: 220,
                turnsOnFloor: 412,
                lootedTiles: ['3,9', '10,2'],
                trapUses: { '5,5': 1 },
                money: 55,
            },
        });
        await h.save.addToBag('oran_berry', 2);

        await h.enter();

        const parked = await h.parked();
        expect(parked).toMatchObject({
            floorNumber: 4,
            belly: 35,
            party,
            turnCount: 220,
            turnsOnFloor: 412,
            lootedTiles: ['3,9', '10,2'],
            trapUses: { '5,5': 1 },
            money: 55,
        });
        expect(parked?.inventory).toEqual([
            { itemKey: 'heal_seed', count: 1, sticky: false },
            { itemKey: 'oran_berry', count: 2, sticky: false },
        ]);
        expect(await h.homeBag()).toEqual([]);
    });

    it('(c) a rescued run\'s entry save is the rescue: everyone full, and the floor clock started again', async () => {
        const h = await harness({
            resume: {
                floor: 2,
                belly: 0,
                inventory: [],
                party: [{ rosterId: 'hero', hp: 0, maxHp: 31, pp: [0, 0] }],
                turnsOnFloor: 1000,
                rescued: true,
            },
        });
        await h.save.addToBag('oran_berry', 1);

        await h.enter();

        expect(await h.parked()).toMatchObject({
            party: [{ rosterId: 'hero', hp: 31, maxHp: 31, pp: [] }],
            turnsOnFloor: 0,
        });
    });

    // Discord 2026-12-10: two players on Pit floor 8 pressed an update's
    // Reload now and came back with no bag and level-5 copies. The Pit held
    // its carry in memory and never saved a floor, so the page was all that
    // held either.
    it('(d) a Pit run saves its carried bag at entry, under the Pit\'s id, so a reload loses nothing', async () => {
        const h = await harness({ pit: true });
        await h.save.addToBag('oran_berry', 4);
        await h.save.addToBag('reviver_seed', 1);
        await h.save.markBagSticky('reviver_seed', 1);

        await h.enter();

        expect(await h.homeBag()).toEqual([]);
        const parked = await h.parked();
        expect(parked).toMatchObject({ dungeonId: PIT_ID, mode: 'pit', status: 'active' });
        expect(parked?.inventory).toEqual([
            { itemKey: 'oran_berry', count: 4, sticky: false },
            { itemKey: 'reviver_seed', count: 1, sticky: true },
        ]);
        // A run's first floor has no copies to keep yet: everyone comes
        // back as a fresh level-5 copy, which is what they entered as
        expect(parked?.pitParty).toBeUndefined();

        // The saved run answers for the bag, so the scene going gives
        // nothing back as well
        const giveBack = vi.spyOn(h.save, 'returnLootToBag');
        h.shutDown();
        await new Promise(resolve => setTimeout(resolve, 0));
        expect(giveBack).not.toHaveBeenCalled();
        expect(await h.homeBag()).toEqual([]);
        expect(h.reports).toEqual([]);
    });

    describe('bag limits off, when a resume carries the town bag', () => {
        useBagLimits(false);

        it('(d) a resumed Pit run\'s entry save keeps the copies the resume brought back, not fresh level-5 ones', async () => {
            const pitParty = [
                {
                    rosterId: 'hero',
                    species: 'Pikachu',
                    dexNo: 25,
                    level: 14,
                    xp: 2_300,
                    moves: ['thunder-shock', 'quick-attack', 'iron-tail'],
                    moveLinks: [true, true, false],
                    heldItem: null,
                },
            ];
            const h = await harness({
                pit: true,
                resume: { floor: 8, belly: 40, inventory: [{ itemKey: 'heal_seed', count: 1 }], pitParty },
            });
            await h.save.addToBag('oran_berry', 2);

            await h.enter();

            const parked = await h.parked();
            expect(parked).toMatchObject({ floorNumber: 8, mode: 'pit', pitParty });
            expect(parked?.inventory).toEqual([
                { itemKey: 'heal_seed', count: 1, sticky: false },
                { itemKey: 'oran_berry', count: 2, sticky: false },
            ]);
        });
    });

    it.each([
        ['the order of the day', { pitDay: '2027-01-04', pitRule: 1 }, { pitDay: '2027-01-04', pitRule: 1 }],
        ['the order of the day and later strengths', { pitDay: '2027-01-04', pitRule: 1, pitStrength: 2 }, { pitDay: '2027-01-04', pitRule: 1, pitStrength: 2 }],
        ['the main quest\'s', {}, { pitRule: 0 }],
    ])('(d) a Pit run saved at entry says which order it set out in, before it has a team: %s', async (_name, pitOrder, says) => {
        const h = await harness({ pit: true, pitOrder });
        await h.save.addToBag('oran_berry', 1);
        await h.enter();
        const parked = await h.parked();
        expect(parked?.pitParty).toBeUndefined();
        expect(parked?.pitOrder).toEqual(says);
        expect(h.reports).toEqual([]);
    });

    it('an ordinary run\'s entry save says nothing of the Pit\'s order', async () => {
        const h = await harness();
        await h.save.addToBag('oran_berry', 1);
        await h.enter();
        expect(await h.parked()).not.toHaveProperty('pitOrder');
    });

    it('(d) a Pit floor\'s quicksave keeps the copies as they stand, levels earned in the run included', async () => {
        const h = await harness({ pit: true });
        await h.enter();
        // The floor is built: a copy that has grown to level 15 on the way
        Object.assign(h.scene, {
            leaderEntry: { id: 'hero', species: 'Riolu', dexNo: 447, level: 5, xp: 0, moves: [] },
            playerAdapter: {
                id: 'player',
                stats: { level: 15, xp: 2_900, hp: 40, maxHp: 48 },
                moves: ['quick-attack', 'force-palm'],
                heldItem: null,
            },
            turnEngine: undefined,
            entityGrid: undefined,
        });

        await expect(method('quicksaveRun').call(h.scene)).resolves.toBe(true);

        expect((await h.parked())?.pitParty).toEqual([
            {
                rosterId: 'hero',
                species: 'Riolu',
                dexNo: 447,
                level: 15,
                xp: 2_900,
                moves: ['quick-attack', 'force-palm'],
                heldItem: null,
                handLive: true,
            },
        ]);
    });
});

describe('resuming with something in the town bag, bag limits on (doc 104 §6)', () => {
    useBagLimits(true);
    /** Parked before the limits: 120 Oran Berries, far more than one stack now. */
    const parked = [{ itemKey: 'oran_berry', count: 99 }, { itemKey: 'oran_berry', count: 21 }, { itemKey: 'heal_seed', count: 1 }];
    const resume = (): RunResume => ({ floor: 107, belly: 60, inventory: parked });
    const counts = (rows: { itemKey: string; count: number }[]) =>
        rows.reduce<Record<string, number>>((sum, row) => ({ ...sum, [row.itemKey]: (sum[row.itemKey] ?? 0) + row.count }), {});
    const atHome = async (h: { homeBag: () => Promise<{ itemId: string; qty: number }[]> }) =>
        counts((await h.homeBag()).map(({ itemId, qty }) => ({ itemKey: itemId, count: qty })));

    it('the Pit leaves the town bag in town, and the parked bag comes back whole', async () => {
        const h = await harness({ pit: true, resume: resume() });
        await h.save.addToBag('reviver_seed', 3);
        await h.save.addToBag('oran_berry', 5);
        const town = await h.homeBag();
        await h.enter();
        expect(await h.homeBag()).toEqual(town);
        expect(counts(h.runBag())).toEqual({ oran_berry: 120, heal_seed: 1 });
        h.shutDown();
        await new Promise(resolve => setTimeout(resolve, 0));
        expect(await h.homeBag()).toEqual(town);
    });

    it('every other dungeon brings one stack of each item in, what was parked counted, and keeps all of that', async () => {
        const h = await harness({ resume: resume() });
        await h.save.addToBag('reviver_seed', 3);
        await h.save.addToBag('oran_berry', 5);
        await h.save.addToBag('heal_seed', 12);
        await h.enter();
        // 9 Heal Seeds fill the parked one's stack; the parked Berries are past a stack already
        expect(counts(h.runBag())).toEqual({ oran_berry: 120, heal_seed: 10, reviver_seed: 3 });
        expect(await atHome(h)).toEqual({ oran_berry: 5, heal_seed: 3 });
    });

    it('a parked bag that needs more slots than it has comes back whole, and the town bag stays home', async () => {
        const hoard = Array.from({ length: 6 }, () => ({ itemKey: 'reviver_seed', count: 99 }));
        const h = await harness({ resume: { floor: 7, belly: 60, inventory: hoard } });
        await h.save.addToBag('oran_berry', 5);
        const town = await h.homeBag();
        await h.enter();
        expect(counts(h.runBag())).toEqual({ reviver_seed: 594 });
        expect(await h.homeBag()).toEqual(town);
    });

    it('30 Seeds in town: 10 go in with the held items, two found below open another stack, and all 12 come home', async () => {
        const h = await harness();
        await h.save.addToBag('reviver_seed', 30);
        await h.save.addToBag('power_band', 2);
        // The square's half, before the team leaves
        expect(await h.save.moveSetOutExtrasToStorage()).toEqual([{ itemId: 'reviver_seed', qty: 20, locked: 0 }]);
        await h.enter();
        expect(counts(h.runBag())).toEqual({ reviver_seed: 10, power_band: 2 });
        expect(await h.homeBag()).toEqual([]);

        expect(h.store.addToInventory('reviver_seed', 2)).toBe(true);
        expect(h.runBag().filter(stack => stack.itemKey === 'reviver_seed').map(stack => stack.count)).toEqual([10, 2]);
        await h.save.returnLootToBag(h.runBag().map(({ itemKey, count }) => ({ itemId: itemKey, qty: count })), 'home');
        expect(await h.save.moveBagExtrasToStorage()).toEqual([]);
        expect(await atHome(h)).toEqual({ reviver_seed: 12, power_band: 2 });
        expect(await h.save.getStorage()).toEqual([expect.objectContaining({ itemId: 'reviver_seed', qty: 20 })]);
    });

    it('a first entry to the Pit carries the town bag', async () => {
        const h = await harness({ pit: true });
        await h.save.addToBag('reviver_seed', 3);
        await h.enter();
        expect(counts(h.runBag())).toEqual({ reviver_seed: 3 });
        expect(await h.homeBag()).toEqual([]);
        expect((await h.parked())?.inventory).toEqual([{ itemKey: 'reviver_seed', count: 3, sticky: false }]);
    });
});

describe('bag limits off', () => {
    useBagLimits(false);

    it('a resumed Pit run brings the town bag in as it does today', async () => {
        const h = await harness({ pit: true, resume: { floor: 3, belly: 60, inventory: [] } });
        await h.save.addToBag('reviver_seed', 3);
        await h.enter();
        expect(h.runBag()).toEqual([{ itemKey: 'reviver_seed', count: 3 }]);
        expect(await h.homeBag()).toEqual([]);
    });
});
