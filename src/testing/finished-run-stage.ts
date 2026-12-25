import { TestBed } from '@angular/core/testing';
import { of } from 'rxjs';
import { expect, vi } from 'vitest';
import { DungeonScene } from '../app/features/dungeon/scenes/dungeon.scene';
import { bossStoryRewardOwed } from '../app/features/dungeon/lib/boss-story-reward';
import { DungeonRunService } from '../app/features/dungeon/services/dungeon-run.service';
import { DungeonTurnStore } from '../app/features/dungeon/lib/turn-system/dungeon-turn.store';
import { DistrictScene } from '../app/features/town/scenes/district/district.scene';
import { stopAtWrite } from './stop-at-write';
import { DUNGEON_REGISTRY } from '../app/shared/config/dungeon-registry';
import { AppEvents } from '../app/shared/events';
import { rankForRp } from '../app/shared/lib/rank/rank-engine';
import { DatabaseService, type PmdPendingGrant, type PmdProfile, type PmdRunState } from '../app/core/services/database/database.service';
import { fakeDatabaseService, type FakeCollection } from '../app/core/services/database/database.testing';
import { PendingGrantStore } from '../app/core/services/grant/pending-grant.store';
import { SaveService } from '../app/core/services/save/save.service';

/**
 * A run played to its end on a page that can die before any write, and what
 * the next page makes of it: the stage of `finished-bag-once.spec.ts` and
 * `finished-pay-once.spec.ts`. The spec mocks `phaser` itself.
 */
export const DUNGEON = DUNGEON_REGISTRY[0];
const SEED = 1234;
const TIER1 = rankForRp(0);
const BUILD_FAILED = new Error('the build stops after the carry');

interface ItemRow { itemId: string; qty: number; stickyQty?: number; lockedQty?: number; tutorialSkipReceipts?: Record<string, boolean> }

const inert: unknown = new Proxy(function inertFn() { /* inert */ }, {
    get: (_target, key) => (key === 'then' ? undefined : key === Symbol.toPrimitive ? () => '' : inert),
    apply: () => inert,
});

interface RunStage {
    /** By the time the run ends the home bag has one slot free, and storage room for one stack. */
    tight?: boolean;
    /** The save the run is entered from. */
    money?: number;
    rankPoints?: number;
}

export function finishedRunStage({ tight = false, money = 0, rankPoints = 0 }: RunStage = {}) {
    const fake = fakeDatabaseService({
        profile: [{ id: 'main', rankPoints, money, storyFlags: {}, updatedAt: '' }],
        storage: tight ? [{ itemId: 'rubble', qty: TIER1.storageCap - 1 }] : [],
    });
    const { pmdBag, pmdStorage, pmdProfile, pmdPendingGrants, pmdProgress, pmdRunState } = fake.collections;
    const page = stopAtWrite([pmdBag, pmdStorage, pmdProfile, pmdPendingGrants, pmdProgress, pmdRunState] as unknown as FakeCollection<Record<string, unknown>>[]);
    const reports: unknown[] = [];
    const crashReports = { reportRejection: () => (error: unknown) => { reports.push(error); } };
    const cleared = () => (pmdProgress.rows[0] as { clearedIds?: string[] } | undefined)?.clearedIds ?? [];
    const load = () => {
        TestBed.resetTestingModule();
        TestBed.configureTestingModule({ providers: [{ provide: DatabaseService, useValue: fake.service }] });
    };
    load();

    const scene = () => {
        const run = TestBed.inject(DungeonRunService);
        const store = TestBed.inject(DungeonTurnStore);
        const handlers = new Map<string, () => Promise<void>>();
        const own = Object.assign(Object.create(DungeonScene.prototype) as object, {
            db: fake.service,
            saveService: TestBed.inject(SaveService),
            run,
            dungeonTurnStore: store,
            crashReports,
            input: {},
            debugTools: { canUseDevTools: () => false, isOn: () => false },
            onBus: (event: string, handler: () => Promise<void>) => handlers.set(event, handler),
            persistLeader: async () => undefined,
            collectPartySummary: () => [],
            snapshotPartyVitals: () => [],
            activeMissions: [],
            // The clear is a write of its own, in another collection
            progress: { isCleared: (id: string) => cleared().includes(id) },
            progression: { recordClear: async ({ id }: { id: string }) => void await (pmdProgress as unknown as FakeCollection<Record<string, unknown>>).upsert({ id: 'main', clearedIds: [...new Set([...cleared(), id])] }) },
            grants: { grant: (request: { id: string; itemId: string; qty: number }) => TestBed.inject(PendingGrantStore).enqueue(request) },
            crafting: { load: async () => new Set<string>(), learn: async () => [] },
            storyDirector: { recordFullClear: async () => undefined },
            missionClientSprites: new Map(),
            syncService: { pushSnapshot: async () => undefined },
            cleanupTurnSystem: vi.fn(),
            refundUnsentItems: vi.fn(),
            settleEntryRecruits: async () => undefined,
            dialogService: { open: () => ({ closed: of(undefined) }) },
            changeScene: vi.fn(),
            player: { destroy: vi.fn() },
            runDungeonName: () => 'Test Woods',
            dungeonState: { markLooted: vi.fn(), getLootedTiles: () => [], restoreTrapUses: vi.fn(), getTrapUses: () => ({}), getItemLocations: () => [] },
            drawVisibleTraps: vi.fn(),
            openAcquisitionRun: () => { throw BUILD_FAILED; },
            // Fields the scene declares without a value: unset, not inert
            ...Object.fromEntries(['leaderEntry', 'pendingVitalsRestore', 'pitResumeParty', 'turnsOnFloorCarry', 'carriedBagCustody', 'turnEngine',
                'eggWalk', 'pendingRescueCompletions', 'rescueVisit', 'tutorialTerminal', 'tutorialReturn', 'bossFloorController', 'foundMissionItems',
                'settledMissionItemClaims', 'missionClientTiles', 'exitPlace', 'secretRoom'].map(key => [key, undefined])),
        });
        const stand = new Proxy(own, {
            get: (target, key, receiver) => (key in target ? Reflect.get(target, key, receiver) as unknown : inert),
        }) as unknown as DungeonScene;
        DungeonScene.prototype['setupEventHandlers'].call(stand);
        /** The boss falls: its story reward rides in the run's Poké, when this save is still owed it. */
        const winBoss = async (storyReward: number) => {
            const save = TestBed.inject(SaveService);
            const boss = { storyRewardPaid: 0, resultsHeading: null, bossPassedWithoutFight: true, guardianShiny: false, maybeRecruitBoss: async () => undefined };
            if (await bossStoryRewardOwed(DUNGEON.id, { isCleared: id => cleared().includes(id), getStoryFlag: flag => save.getStoryFlag(flag) })) {
                store.earnRunMoney(storyReward);
                boss.storyRewardPaid = storyReward;
            }
            Object.assign(own, { bossFloorController: boss });
            store.setEndReason('clear');
        };
        return { run, store, stand, winBoss, settle: () => handlers.get(AppEvents.RETURN_TO_HUB)!() };
    };
    type Scene = ReturnType<typeof scene>;

    /** Into the dungeon: afresh, or the parked run the way every resume arms it. */
    const enter = async (resumed: PmdRunState | null = null): Promise<Scene> => {
        const s = scene();
        s.store.endDungeon();
        s.run.startRun(DUNGEON, SEED);
        if (resumed) s.run.resumeSaved(resumed);
        await expect((DungeonScene.prototype as unknown as Record<string, (...args: unknown[]) => Promise<unknown>>)['initTurnSystem']
            .call(s.stand, 4, 4, true)).rejects.toBe(BUILD_FAILED);
        return s;
    };
    /** The entry's first question, with a resume armed or not. */
    const guard = async (resumed: PmdRunState | null) => {
        const s = scene();
        s.run.startRun(DUNGEON, SEED);
        if (resumed) s.run.resumeSaved(resumed);
        return DungeonScene.prototype['guardSavedRun'].call(s.stand);
    };
    const parked = async () => (await fake.service.getRunState(DUNGEON.id)) ?? null;
    const save = () => TestBed.inject(SaveService);
    /** The way into any town map, before anything of it is staged. */
    const arriveInTown = async () => {
        await DistrictScene.prototype['finishBagReturnsAtEntry'].call({ save: save(), crashReports } as unknown as DistrictScene);
    };
    const bag = () => pmdBag.rows as unknown as ItemRow[];
    const storage = () => pmdStorage.rows as unknown as ItemRow[];
    const owed = () => (pmdPendingGrants.rows as unknown as PmdPendingGrant[]).filter(row => row.status !== 'settled');
    const profile = () => pmdProfile.rows[0] as unknown as PmdProfile;
    const flags = () => Object.keys(profile().storyFlags);

    return {
        page,
        /** What home took in while the run was away. */
        fillHome: () => {
            if (tight) bag().push(...Array.from({ length: TIER1.bagSlots - 1 }, (_, i) => ({ itemId: `filler_${i}`, qty: 1 })));
        },
        owed: () => owed().map(row => row.itemId),
        /** Every item grant asked for, by id. */
        grants: () => (pmdPendingGrants.rows as unknown as PmdPendingGrant[]).map(row => row.id),
        purse: () => ({ money: profile().money, rankPoints: profile().rankPoints }),
        cleared,
        reports,
        enter,
        guard,
        parked,
        save,
        arriveInTown,
        flags,
        reload: () => { page.revive(); load(); },
        /** Every copy of an item that is not in a run. */
        total: (itemId: string) => bag().filter(row => row.itemId === itemId).reduce((sum, row) => sum + row.qty, 0) +
            storage().filter(row => row.itemId === itemId).reduce((sum, row) => sum + row.qty + (row.lockedQty ?? 0), 0) +
            owed().filter(row => row.itemId === itemId).reduce((sum, row) => sum + row.qty, 0),
        inBag: (itemId: string) => bag().find(row => row.itemId === itemId)?.qty ?? 0,
        receipts: () => [...bag(), ...storage()].flatMap(row => Object.keys(row.tutorialSkipReceipts ?? {})),
    };
}
export type RunStageHandle = ReturnType<typeof finishedRunStage>;
