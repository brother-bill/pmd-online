import { afterEach, describe, expect, it, vi } from 'vitest';

// The scenes pull in EventBus, which wraps a Phaser emitter, so the package
// comes from the ONE shared factory (`src/testing/phaser.mock.ts`).
vi.mock('phaser', async () =>
    (await import('../../../../../testing/phaser.mock')).phaserModuleMock(),
);

import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { of } from 'rxjs';
import { addRxPlugin, createRxDatabase, randomToken, type RxDatabase } from 'rxdb';
import { RxDBMigrationSchemaPlugin } from 'rxdb/plugins/migration-schema';
import { getRxStorageMemory } from 'rxdb/plugins/storage-memory';

import { HubWorldScene } from './hub-world.scene';
import { DungeonScene } from '../../../dungeon/scenes/dungeon.scene';
import { DungeonTurnStore } from '../../../dungeon/lib/turn-system/dungeon-turn.store';
import { rescueJobToMission } from '../../../dungeon/services/rescue.service';
import type { RescueCompletionResult, RescueJob } from '../../../dungeon/services/rescue.service';
import { isCompletedRescue } from '../../services/mission-turn-in/rescue-turn-in.service';
import type { ExpeditionRow } from '../../../dungeon/ui/dialog/expedition-board-dialog/expedition-board-dialog.component';
import { DUNGEON_REGISTRY } from '../../../../shared/config/dungeon-registry';
import { validatedSaveStorage } from '../../../../core/services/database/save-validation';
import { SaveService } from '../../../../core/services/save/save.service';
import { DatabaseService } from '../../../../core/services/database/database.service';
import type { PmdMissionDoc } from '../../../../core/services/database/database.service';
import {
    pmdBagSchema,
    pmdLocalSchema,
    pmdMissionSchema,
    pmdProfileSchema,
    pmdRunStateSchema,
    pmdStorageSchema,
    pmdTownRecordsSchema,
} from '../../../../core/services/database/database.schema';

/**
 * Discord 2026-12-10 (user 2354, team Blight): a board rescue reached the
 * fallen team, the log said "The rescue could not be confirmed. Try again.",
 * the player reloaded, and back in town found no run to continue and a
 * lighter bag.
 *
 * Both halves over the real `SaveService` and `DatabaseService` on an
 * in-memory save, which is what survives a reload:
 *
 * 1. The rescuer sets out: the real `initTurnSystem` carries the home bag
 *    into the run and saves the run straight after (the entry save). The
 *    build is stopped right there, at its next step: everything the bag
 *    needs has happened by then.
 * 2. The marker is reached and the guild cannot be reached
 *    (`RescueConfirmService.confirm` answers `unavailable`). The rescue is
 *    recorded as reached for the turn-in, rather than left accepted with a
 *    marker gone from the floor and nothing to try again.
 * 3. The page reloads: nothing of the scene runs again (no shutdown, no
 *    walk-out). The square's expedition board reads the save and offers the
 *    parked run with every stack the run carried in, and Resume takes it.
 */

const DUNGEON = DUNGEON_REGISTRY[0];
const BUILD_STOPPED = new Error('floor build stopped after the carry');
const JOB: RescueJob = {
    id: 9234, dungeonId: DUNGEON.id, dungeonIndex: DUNGEON.index, floor: 1, seed: '77',
    teamName: 'Wanderers', leaderSpecies: 'Metapod', status: 'claimed', createdAt: '2026-12-10',
};
const MISSION = rescueJobToMission(JOB);

addRxPlugin(RxDBMigrationSchemaPlugin);
let opened: RxDatabase | undefined;
const identity = (version: number) =>
    Object.fromEntries(Array.from({ length: version }, (_, i) => [i + 1, (d: unknown) => d]));

/** Anything at all; never a thenable, so an `await` on it resolves at once. */
const inert: unknown = new Proxy(function inertFn() { /* inert */ }, {
    get: (_target, key) => (key === 'then' ? undefined : key === Symbol.toPrimitive ? () => '' : inert),
    apply: () => inert,
});

/** The dungeon scene over `own`, with every member it does not name inert. */
function dungeonStandIn(own: Record<string, unknown>): DungeonScene {
    const target = Object.assign(Object.create(DungeonScene.prototype) as object, own);
    return new Proxy(target, {
        get: (t, key, receiver) => (key in t ? Reflect.get(t, key, receiver) : inert),
    }) as unknown as DungeonScene;
}

const dungeonMethod = (name: string) =>
    (DungeonScene.prototype as unknown as Record<string, (...args: unknown[]) => unknown>)[name];

async function openSave() {
    opened = await createRxDatabase({
        name: `rescue_reload_${randomToken(10)}`,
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
        pmdMissions: { schema: pmdMissionSchema, migrationStrategies: identity(pmdMissionSchema.version) },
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
    vi.spyOn(save, 'getStorageCaps').mockResolvedValue({ kangaskhan: 500, home: 500, materials: 500, exclusive: 500 });
    await save.updateProfile({ money: 100, rankPoints: 0, storyFlags: {} });
    return { db, save };
}

/** The rescuer's run in `DUNGEON`, from its fresh entry to the marker. */
function rescueVisit(db: DatabaseService, save: SaveService, confirm: () => Promise<RescueCompletionResult>) {
    const store = TestBed.inject(DungeonTurnStore);
    store.endDungeon();
    const run = {
        isActive: () => true,
        isPit: () => false,
        isDojo: () => false,
        isTutorial: () => false,
        isRaid: () => false,
        isStoryRun: () => false,
        consumeResume: () => null,
        // The saved-row guard's reads (`guardSavedRun`): nothing armed, solo
        hasResume: () => false,
        isFollowingParty: () => false,
        resumeSaved: () => undefined,
        consumeJoinFloor: () => null,
        takeRestedBellyBonus: async () => 0,
        takeCafeMeal: async () => null,
        runSeed: () => 77,
        restedBellyBonus: () => 0,
        cafeMealOn: () => null,
        dungeon: () => DUNGEON,
        raidWeekKey: () => null,
        coatSalt: () => 4242,
        setShiniesJoined: () => undefined,
        descent: () => null,
        sparring: () => false,
        dojoBout: () => null,
    };
    const entry: { mission: typeof MISSION; doc?: PmdMissionDoc } = { mission: MISSION };
    const scene = dungeonStandIn({
        db,
        saveService: save,
        dungeonTurnStore: store,
        crashReports: { reportRejection: () => (error: unknown) => { throw error; } },
        run,
        player: { destroy: vi.fn() },
        leaderEntry: undefined,
        pendingVitalsRestore: null,
        pitResumeParty: null,
        turnsOnFloorCarry: undefined,
        carriedBagCustody: undefined,
        dungeonState: {
            markLooted: () => undefined,
            getLootedTiles: () => [],
            restoreTrapUses: () => undefined,
            getTrapUses: () => ({}),
            getItemLocations: () => [],
            clearMissionClient: vi.fn(),
        },
        drawVisibleTraps: vi.fn(),
        runDungeonName: () => 'Test Woods',
        openAcquisitionRun: () => {
            throw BUILD_STOPPED;
        },
        cleanupTurnSystem: vi.fn(),
        // The marker's half
        activeMissions: [entry],
        sharedMissionsDone: new Set(),
        rescueVisit: {},
        pendingRescueCompletions: new Map(),
        missionClientTiles: new Map([[MISSION.id, { x: 2, y: 3 }]]),
        missionClientSprites: new Map(),
        rescueConfirm: { confirm: vi.fn(confirm) },
    });
    return {
        store,
        entry,
        enter: async () => {
            await expect(dungeonMethod('initTurnSystem').call(scene, 4, 4, true)).rejects.toBe(BUILD_STOPPED);
            entry.doc = (await save.getMissions()).find(doc => doc.id === MISSION.id);
        },
        reachMarker: async () => {
            dungeonMethod('settleMissionCompletion').call(scene, MISSION.id);
            const pending = (scene as unknown as { pendingRescueCompletions: Map<string, Promise<void>> }).pendingRescueCompletions;
            await Promise.all(pending.values());
        },
    };
}

/** The square after the reload, reading the same save: its expedition board. */
function squareAfterReload(db: DatabaseService, save: SaveService) {
    const opened: ExpeditionRow[][] = [];
    let answer: unknown;
    const hub = Object.assign(Object.create(HubWorldScene.prototype) as object, {
        hubVisitId: 1,
        auth: { accountVersion: 1 },
        scene: { isActive: () => true },
        awaitRejoinFollow: async () => undefined,
        rescueOffers: { reconcile: async () => {} },
        run: { isActive: () => false },
        db,
        save,
        gatheringLine: { during: (work: Promise<unknown>) => work }, rescue: { listMine: async () => [] },
        storyState: { hasBeat: async () => false },
        dialogService: {
            open: (_component: unknown, config: { data: { rows: ExpeditionRow[] } }) => {
                opened.push(config.data.rows);
                const result = answer;
                answer = undefined;
                return { closed: of(result) };
            },
        },
        launchFrozenRun: vi.fn(async () => undefined),
    });
    const review = (result?: unknown) => {
        answer = result;
        return (HubWorldScene.prototype['reviewFrozenRuns'] as (this: unknown) => Promise<void>).call(hub);
    };
    return { hub: hub as Record<string, ReturnType<typeof vi.fn>>, opened, review };
}

afterEach(async () => {
    vi.restoreAllMocks();
    if (opened && !opened.closed) await opened.remove();
    opened = undefined;
});

describe('a rescue the guild could not confirm, then a reload (Discord 2026-12-10)', () => {
    it('keeps the run parked with every stack it carried, offers Resume, and keeps the rescue for the turn-in', async () => {
        const { db, save } = await openSave();
        // Single stacks too: a whole stack of one is what went missing.
        await save.addToBag('oran_berry', 5);
        await save.addToBag('reviver_seed', 1);
        await save.addToBag('apple', 1);
        expect(await save.acceptMission(MISSION)).toBe('accepted');

        const visit = rescueVisit(db, save, async () => ({ kind: 'unavailable' }));
        const log = vi.spyOn(visit.store, 'addMessage');
        await visit.enter();
        expect(await save.getBag()).toEqual([]);

        await visit.reachMarker();
        // Recorded as reached, with words that say what happens next, never
        // a "Try again" nothing on the floor can answer.
        expect(log.mock.calls.map(([key]) => key)).toEqual([
            'dungeon.log.mission.rescue-complete', 'dungeon.log.rescue.unavailable',
        ]);

        // ─── the page reloads: the scene is gone, the save is what is left ───
        const parked = await db.getRunState(DUNGEON.id);
        expect(parked?.status).toBe('active');
        expect(parked?.runSeed).toBe(77);
        expect(parked?.inventory.map(({ itemKey, count }) => ({ itemKey, count }))).toEqual([
            { itemKey: 'apple', count: 1 },
            { itemKey: 'oran_berry', count: 5 },
            { itemKey: 'reviver_seed', count: 1 },
        ]);
        const rescue = (await save.getMissions()).find(doc => doc.id === MISSION.id);
        expect(rescue?.status).toBe('completed');
        expect(rescue && isCompletedRescue(rescue)).toBe(true);

        const square = squareAfterReload(db, save);
        await square.review({ action: 'resume', state: parked });
        expect(square.opened).toHaveLength(1);
        expect(square.opened[0].map(row => row.state.dungeonId)).toEqual([DUNGEON.id]);
        expect(square.hub['launchFrozenRun']).toHaveBeenCalledExactlyOnceWith(DUNGEON, parked, false);
        // Nothing was banked or dropped on the way: the run still holds it all.
        expect((await db.getRunState(DUNGEON.id))?.inventory).toEqual(parked?.inventory);
        expect(await save.getStorage()).toEqual([]);
    });

    it('banks every stack, singles included, when the player abandons the parked run instead', async () => {
        const { db, save } = await openSave();
        await save.addToBag('oran_berry', 5);
        await save.addToBag('reviver_seed', 1);
        expect(await save.acceptMission(MISSION)).toBe('accepted');
        const visit = rescueVisit(db, save, async () => ({ kind: 'unavailable' }));
        await visit.enter();
        await visit.reachMarker();

        const parked = await db.getRunState(DUNGEON.id);
        const square = squareAfterReload(db, save);
        await square.review({ action: 'abandon', state: parked });
        expect(await db.getRunState(DUNGEON.id)).toBeNull();
        const stored = (await save.getStorage()).map(({ itemId, qty }) => ({ itemId, qty }));
        expect(stored).toEqual(expect.arrayContaining([
            { itemId: 'oran_berry', qty: 5 },
            { itemId: 'reviver_seed', qty: 1 },
        ]));
    });
});
