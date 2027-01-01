import { TestBed } from '@angular/core/testing';
import { TREASURE_HUNT_BOX_ID, type Mission } from '@singularity/pmd-contracts';
import { of } from 'rxjs';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { DatabaseService } from '../../../core/services/database/database.service';
import { fakeDatabaseService } from '../../../core/services/database/database.testing';
import { SaveService } from '../../../core/services/save/save.service';
import { depositBox } from '../../../shared/config/deposit-box.config';
import { DUNGEON_REGISTRY } from '../../../shared/config/dungeon-registry';
import { AppEvents } from '../../../shared/events';
import { DungeonTurnStore } from '../lib/turn-system/dungeon-turn.store';
import { DungeonRunService } from '../services/dungeon-run.service';
import type { ExpeditionResultsData } from '../ui/dialog/expedition-results-dialog/expedition-results-dialog.component';
import type { BossFloorHost } from './boss-floor';
import { DungeonScene } from './dungeon.scene';
import { useRecruitReceipts } from '../../../../testing/recruit-receipts-switch';

// Not about registering: `recruit-yes-reload.spec.ts` and `register-list-wiring.spec.ts` are.
useRecruitReceipts(false);

/**
 * The treasure hunt job (#7152): a find-item whose target is the client's
 * Deluxe Box, done when the box is carried off its floor. The scene's own
 * staging, pickup, claim routing, floor advance, quicksave and run-end
 * settlement run here over the real run store, run service and save service;
 * rendering, dialogs and the party's transport are doubles.
 */

const BOX = TREASURE_HUNT_BOX_ID;
const DUNGEON = DUNGEON_REGISTRY[0];
const TILE = { x: 4, y: 7 };
const SELF = 'self';
const LOG = 'dungeon.log.mission.';

const hunt: Mission = {
    id: 'daily-hunt', kind: 'daily', type: 'find-item', variant: 'treasure-hunt',
    dungeonId: DUNGEON.id, targetFloor: 1, client: 'Pichu', target: BOX,
    difficulty: 1, reward: { money: 100, rp: 10 },
};
/** The same errand as an ordinary find-item, which must behave as it always did. */
const plain: Mission = { ...hunt, id: 'daily-find', variant: undefined, target: 'oran_berry' };

const STOP = new Error('stop at the build');

type Methods = Record<string, (...args: unknown[]) => unknown>;
const call = (scene: object, method: string, ...args: unknown[]) =>
    (DungeonScene.prototype as unknown as Methods)[method].apply(scene, args);

interface Options {
    missions?: Mission[];
    /** Is the job in this device's ledger? A helper's is not. */
    owned?: boolean;
    /** Set for a party: the plan's owners of every job. */
    owners?: string[];
    /** A party with no plan for these jobs: one joined after a solo start. */
    joinedMidRun?: boolean;
    bag?: { itemKey: string; count: number; sticky?: boolean }[];
    /** The ledger's mark as the run starts, and whether it resumed a run. */
    found?: boolean;
    resumed?: boolean;
    frozen?: boolean;
}

describe('the treasure hunt job', () => {
    beforeEach(() => TestBed.resetTestingModule());

    async function setup(opts: Options = {}) {
        const missions = opts.missions ?? [hunt];
        const owned = opts.owned ?? true;
        const party = opts.owners !== undefined || opts.joinedMidRun === true;
        const db = fakeDatabaseService({
            missions: owned
                ? missions.map((mission, i) => ({
                    id: mission.id, kind: mission.kind, missionJson: mission, status: 'accepted',
                    progress: opts.found ? { found: true } : {},
                    acceptedAt: `2026-12-22T0${i}:00:00.000Z`,
                }))
                : [],
        });
        TestBed.configureTestingModule({ providers: [{ provide: DatabaseService, useValue: db.service }] });
        const save = TestBed.inject(SaveService);
        const run = TestBed.inject(DungeonRunService);
        const store = TestBed.inject(DungeonTurnStore);
        store.startDungeon();
        store.setBagCap(16);
        run.startRun(DUNGEON, 1234);
        store.restoreInventory(opts.bag ?? []);
        const lines: { key: string; params?: unknown }[] = [];
        vi.spyOn(store, 'addMessage').mockImplementation(((key: string, params?: unknown) => {
            lines.push({ key, params });
        }) as never);

        const handlers = new Map<string, () => Promise<void>>();
        const open = vi.fn(() => ({ closed: of(undefined) }));
        const reportMissionCompleted = vi.fn();
        const adoptMissionItem = vi.fn();
        const claimItem = vi.fn();
        const saveRunState = vi.fn(async (_row: { inventory: { itemKey: string; count: number }[] }) => undefined);
        const setItemAt = vi.fn();
        const findFreeMissionTile = vi.fn(() => ({ ...TILE }));
        const returnLoot = vi.spyOn(save, 'settleRunBag');
        const card = { up: false };
        const scene = Object.assign(Object.create(DungeonScene.prototype), {
            run, saveService: save, townRecords: { dungeonClears: async () => 0 }, dungeonTurnStore: store, auth: { accountVersion: 1 },
            // Read as the run's jobs load, for its shortcuts (doc 105)
            storyDirector: { floorBeatsAt: async () => [] },
            trans: { instant: (key: string) => key },
            nameText: (key: string) => key,
            input: {},
            debugTools: { canUseDevTools: () => false, isOn: () => false },
            onBus: (event: string, handler: () => Promise<void>) => handlers.set(event, handler),
            crashReports: { reportRejection: () => (error: unknown) => { throw error; } },
            pokemonLoader: { beginStretch: () => undefined, loadPokemon: async () => undefined }, freeLeftSprites: () => undefined,
            persistLeader: async () => undefined,
            collectPartySummary: () => [],
            missionClientSprites: new Map(), missionClientTiles: new Map(), missionItemTiles: new Map(),
            sharedMissionsDone: new Set(), foundMissionItems: new Set(), floorObjectiveIds: new Set(),
            settledMissionItemClaims: new Map(), pendingEscortCompletions: [],
            db: { clearRunState: vi.fn(), saveRunState },
            syncService: { pushSnapshot: async () => undefined, pushSuspendedRun: async () => true },
            dialogService: { open, hasOpenDialogs: () => false },
            changeScene: vi.fn(),
            cleanupTurnSystem: vi.fn(), refundUnsentItems: vi.fn(), captureCarryOver: vi.fn(),
            applyCollapsePenalty: async () => 0,
            maybePostRescue: vi.fn(async () => opts.frozen === true),
            session: { isActive: () => party, selfId: SELF, peers: () => [] },
            floorSync: { reportMissionCompleted, adoptMissionItem, claimItem, hostCarryEscorts: vi.fn(), takeUnsentItems: () => [] },
            dungeonState: { setItemAt, markRequestItem: vi.fn(), getLootedTiles: () => [], getTrapUses: () => ({}) },
            snapshotPartyVitals: () => [],
            spawnEscortClients: async () => undefined, spawnStoryGuest: async () => undefined,
            redrawFloorItems: vi.fn(), findFreeMissionTile,
            floorEntry: { card: () => (card.up ? {} : null) }, chat: { inputCaptured: () => false },
            sceneVisit: {}, currentMapName: DUNGEON.tileset,
            fadeToBlack: async () => true,
            beginFloorEntry: () => { card.up = true; },
            buildDungeon: async () => { throw STOP; },
            runResumed: opts.resumed === true,
            isCoopDowned: () => false,
        }) as DungeonScene;
        if (opts.owners) {
            run.setMissionPlan({
                dungeonId: DUNGEON.id,
                entries: missions.map(mission => ({ mission, ownerPeerIds: opts.owners! })),
            });
        }
        await call(scene, 'loadActiveMissions');
        lines.length = 0;

        const docs = () => db.collections.pmdMissions.rows as unknown as { id: string; status: string; progress: { found?: boolean } }[];
        const boxes = () => store.inventory().filter(i => i.itemKey === BOX).reduce((n, i) => n + i.count, 0);
        /** The tagged pickup as the tile handler makes it: into the bag, then the event. */
        const pickUp = (missionId: string | undefined, itemKey: string = BOX) => {
            store.addToInventory(itemKey, 1);
            call(scene, 'onItemPickedUp', { ...TILE, itemKey, count: 1, missionId });
        };
        const claim = (claimant: string, recipient: string, itemKey: string = BOX, ownerPending = false, unavailable = false) =>
            call(scene, 'settleMissionItemClaim', missions[0].id, claimant, recipient, itemKey, 1, ownerPending, unavailable);
        const settle = async () => {
            await save.getMissions();
            await Promise.resolve();
        };
        return {
            scene, store, save, run, lines, docs, boxes, pickUp, claim, settle, card,
            reportMissionCompleted, adoptMissionItem, claimItem, saveRunState, setItemAt, findFreeMissionTile,
            returnLoot, open,
            keys: () => lines.map(line => line.key),
            doc: () => docs()[0],
            question: () => (scene as unknown as { requestLeave: { pending: boolean } }).requestLeave.pending,
            /** The stairs, a pitfall and a detour alike: `advanceFloor`, stopped at the next floor's build. */
            leaveFloor: async (detour?: string) => {
                Object.assign(scene, { detourPending: detour });
                await expect(call(scene, 'advanceFloor')).rejects.toBe(STOP);
                if (!detour) store.advanceFloor();
                await settle();
            },
            endRun: async (reason: 'escape' | 'defeat' = 'escape') => {
                store.setEndReason(reason);
                call(scene, 'setupEventHandlers');
                await handlers.get(AppEvents.RETURN_TO_HUB)!();
                return (open.mock.calls.at(-1) as unknown as [unknown, { data: ExpeditionResultsData }])[1].data;
            },
            saveAndLeave: async () => {
                call(scene, 'setupEventHandlers');
                await handlers.get(AppEvents.SUSPEND_RUN)!();
            },
            tracker: () => store.missionObjectives().map(objective => objective.done),
        };
    }

    /** What went home in the bag or into storage. */
    const broughtHome = (h: Awaited<ReturnType<typeof setup>>) =>
        h.returnLoot.mock.calls.flatMap(([, rows]) => rows.map(row => row.itemId));

    it("hunts a deposit box no floor holds, so the client's is the only one lying about", () => {
        expect(depositBox(BOX)).toMatchObject({ name: 'Deluxe Box', onFloors: false });
    });

    describe('on its floor', () => {
        it('is staged with its tag in solo, drawing its tile whether or not it is placed', async () => {
            const h = await setup();
            await call(h.scene, 'spawnMissionObjectives');
            expect(h.findFreeMissionTile).toHaveBeenCalledOnce();
            expect(h.setItemAt).toHaveBeenCalledExactlyOnceWith(TILE.x, TILE.y, BOX, 1, hunt.id);

            // A teammate's job over the starter-list bridge: ours to draw for, not to place.
            TestBed.resetTestingModule();
            const helper = await setup({ owned: false });
            Object.assign(helper.scene, { activeMissions: [{ doc: null, mission: hunt }] });
            await call(helper.scene, 'spawnMissionObjectives');
            expect(helper.findFreeMissionTile).toHaveBeenCalledOnce();
            expect(helper.setItemAt).not.toHaveBeenCalled();
        });

        it('goes into the party ledger with its owners when there is a plan, and only then', async () => {
            const h = await setup({ owners: [SELF, 'peer'] });
            await call(h.scene, 'spawnMissionObjectives');
            const tiles = (h.scene as unknown as { missionItemTiles: Map<string, unknown> }).missionItemTiles;
            expect(tiles.get(hunt.id)).toEqual({ at: TILE, itemKey: BOX, ownerPeerIds: [SELF, 'peer'] });
        });

        it('picked up, says so, asks nothing and is not done yet', async () => {
            const h = await setup();
            await call(h.scene, 'spawnMissionObjectives');
            h.pickUp(hunt.id);
            expect(h.lines).toEqual([
                { key: `${LOG}treasure-found`, params: { item: { key: `item_names.id.${BOX}` } } },
            ]);
            expect(h.question()).toBe(false);
            expect(h.tracker()).toEqual([false]);
            // Nothing left to fetch: the stairs do not ask to stay for it…
            expect(call(h.scene, 'unfinishedFloorMissions')).toEqual([]);
            // …until it is put down again.
            h.store.removeFromInventory(BOX, 1);
            expect(call(h.scene, 'unfinishedFloorMissions')).toEqual([hunt]);
        });

        it('is not answered by a Deluxe Box out of a sealed chamber', async () => {
            const h = await setup();
            h.pickUp(undefined);
            await h.leaveFloor();
            expect(h.keys()).toEqual([]);
            expect(h.doc()).toMatchObject({ status: 'accepted', progress: {} });
            expect(h.boxes()).toBe(1);
        });

        it('counts for a solo run whose player joined a party on the way', async () => {
            const h = await setup({ joinedMidRun: true });
            h.pickUp(hunt.id);
            // The party's ledger never heard of this tile's tag, and would refuse it.
            expect(h.claimItem).toHaveBeenCalledExactlyOnceWith(TILE, BOX, 1, undefined, { kept: true });
            await h.leaveFloor();
            expect(h.doc().status).toBe('completed');
        });
    });

    describe('carried off the floor', () => {
        for (const [way, detour] of [['the stairs or a pitfall', undefined], ['a detour room', 'treasure']] as const) {
            it(`completes by ${way}: the box goes, the tracker ticks, and the question waits for the next floor`, async () => {
                const h = await setup();
                h.pickUp(hunt.id);
                await h.leaveFloor(detour);
                expect(h.boxes()).toBe(0);
                expect(h.lines.at(-1)).toEqual({ key: `${LOG}treasure-out`, params: { name: 'Pichu' } });
                expect(h.doc()).toMatchObject({ status: 'completed', progress: { found: true } });
                expect(h.tracker()).toEqual([true]);
                expect(h.question()).toBe(true);
                // The next floor's card is up: not yet.
                expect(h.card.up).toBe(true);
                expect(call(h.scene, 'isDungeonInputCaptured')).toBe(true);
            });
        }

        it("completes by the boss floor's stairs too", async () => {
            const h = await setup();
            h.pickUp(hunt.id);
            const host = (DungeonScene as unknown as { bossFloorHost(scene: DungeonScene): BossFloorHost }).bossFloorHost(h.scene);
            host.carryTreasuresOut();
            await h.settle();
            expect(h.doc().status).toBe('completed');
            expect(h.boxes()).toBe(0);
        });

        it("leaves the player's own Deluxe Boxes at the count they came with", async () => {
            const h = await setup({ bag: [{ itemKey: BOX, count: 1 }, { itemKey: BOX, count: 1, sticky: true }] });
            h.pickUp(hunt.id);
            expect(h.boxes()).toBe(3);
            await h.leaveFloor();
            expect(h.doc().status).toBe('completed');
            expect(h.boxes()).toBe(2);
            await h.endRun();
            expect(await h.save.getBag()).toEqual([expect.objectContaining({ itemId: BOX, qty: 2 })]);
        });

        it('takes a box a Sticky Trap glued down', async () => {
            const h = await setup();
            h.pickUp(hunt.id);
            h.store.restoreInventory([{ itemKey: BOX, count: 1, sticky: true }]);
            await h.leaveFloor();
            expect(h.boxes()).toBe(0);
            expect(h.doc().status).toBe('completed');
        });

        it('without the box is no completion: the mark is cleared and the job stays accepted', async () => {
            const h = await setup();
            h.pickUp(hunt.id);
            h.store.removeFromInventory(BOX, 1);
            await h.leaveFloor();
            expect(h.doc()).toMatchObject({ status: 'accepted', progress: { found: false } });
            expect(h.keys()).toEqual([`${LOG}treasure-found`]);
            expect(h.question()).toBe(false);
            const results = await h.endRun();
            expect(h.doc().status).toBe('accepted');
            expect(results.missionsCompleted).toEqual([]);
        });

        it('settles once: later floors and the run end leave it, and a Deluxe Box found since, alone', async () => {
            const h = await setup();
            const complete = vi.spyOn(h.save, 'completeMission');
            h.pickUp(hunt.id);
            await h.leaveFloor();
            h.pickUp(undefined);
            await h.leaveFloor();
            const results = await h.endRun();
            expect(complete).toHaveBeenCalledExactlyOnceWith(hunt.id, { found: true });
            expect(h.keys().filter(key => key.endsWith('treasure-out'))).toHaveLength(1);
            expect(broughtHome(h)).toEqual([BOX]);
            expect(results.missionsCompleted).toHaveLength(1);
        });

        it('settles two jobs with a box each, and one of two with one box', async () => {
            const second: Mission = { ...hunt, id: 'daily-hunt-2', client: 'Azurill' };
            const h = await setup({ missions: [hunt, second] });
            h.pickUp(hunt.id);
            h.pickUp(second.id);
            h.store.removeFromInventory(BOX, 1);
            await h.leaveFloor();
            expect(h.docs().map(doc => doc.status)).toEqual(['completed', 'accepted']);
            expect(h.boxes()).toBe(0);
        });
    });

    describe('at the end of the run', () => {
        // Every end but a defeat is this branch: an Escape Orb, a clear, Leave.
        it('a live exit completes it, credits it, and brings no box home', async () => {
            const h = await setup({ bag: [{ itemKey: 'oran_berry', count: 2 }] });
            h.pickUp(hunt.id);
            const results = await h.endRun();
            expect(h.doc()).toMatchObject({ status: 'completed', progress: { found: true } });
            expect(results.missionsCompleted).toHaveLength(1);
            expect(broughtHome(h)).toEqual(['oran_berry']);
            expect(h.question()).toBe(false);
        });

        it('a live exit without the box completes nothing', async () => {
            const h = await setup();
            h.pickUp(hunt.id);
            h.store.removeFromInventory(BOX, 1);
            const results = await h.endRun();
            expect(h.doc()).toMatchObject({ status: 'accepted', progress: { found: false } });
            expect(results.missionsCompleted).toEqual([]);
        });

        it("a collapse loses the box and the mark, and the bag's own cut never counts it", async () => {
            const h = await setup({ bag: [{ itemKey: BOX, count: 1 }, { itemKey: 'oran_berry', count: 4 }] });
            h.pickUp(hunt.id);
            const cut = await h.endRun('defeat');
            expect(h.doc()).toMatchObject({ status: 'accepted', progress: { found: false } });

            TestBed.resetTestingModule();
            const without = await setup({ bag: [{ itemKey: BOX, count: 1 }, { itemKey: 'oran_berry', count: 4 }] });
            const same = await without.endRun('defeat');
            expect(cut.lootLostQty).toBe(same.lootLostQty);
            expect(cut.lootBanked).toEqual(same.lootBanked);
        });

        it('an SOS freeze keeps the box and the mark', async () => {
            const h = await setup({ frozen: true });
            h.pickUp(hunt.id);
            await h.endRun('defeat');
            expect(h.boxes()).toBe(1);
            expect(h.doc()).toMatchObject({ status: 'accepted', progress: { found: true } });
            expect(broughtHome(h)).toEqual([]);
        });

        it("an SOS offers its rescuer the player's own things only", async () => {
            const h = await setup({ bag: [{ itemKey: BOX, count: 1 }] });
            const options = vi.fn(async (_bag: unknown) => []);
            Object.assign(h.scene, { rescueOffers: { options } });
            h.pickUp(hunt.id);
            await call(h.scene, 'pickRescueOffer');
            expect(options.mock.calls[0][0]).toEqual([{ itemKey: BOX, count: 1 }]);
        });
    });

    describe('a run that is parked and comes back', () => {
        it('a rescued run still has the box, is staged no second one, and completes on leaving the floor', async () => {
            const h = await setup({ found: true, resumed: true, bag: [{ itemKey: BOX, count: 1 }] });
            await call(h.scene, 'spawnMissionObjectives');
            expect(h.findFreeMissionTile).toHaveBeenCalledOnce();
            expect(h.setItemAt).not.toHaveBeenCalled();
            await h.leaveFloor();
            expect(h.doc().status).toBe('completed');
            expect(h.boxes()).toBe(0);
        });

        it('a Save & leave parks neither, whether the box was found here or came back with a rescue', async () => {
            for (const rescued of [false, true]) {
                TestBed.resetTestingModule();
                const own = { itemKey: BOX, count: 1 };
                const h = await setup(rescued ? { found: true, resumed: true, bag: [own, { ...own }] } : { bag: [own] });
                h.store.markFloorArrival({ [BOX]: h.boxes() });
                if (!rescued) h.pickUp(hunt.id);
                expect(h.boxes()).toBe(2);
                await h.saveAndLeave();
                expect(h.saveRunState.mock.calls.at(-1)![0].inventory).toEqual([{ itemKey: BOX, count: 1, sticky: false }]);
                expect(h.doc()).toMatchObject({ status: 'accepted', progress: { found: false } });
            }
        });

        it("a quicksave leaves the client's box out and the team's bag alone", async () => {
            const h = await setup({ bag: [{ itemKey: BOX, count: 1 }] });
            h.store.markFloorArrival({ [BOX]: 1 });
            h.pickUp(hunt.id);
            await call(h.scene, 'quicksaveRun');
            expect(h.saveRunState.mock.calls[0][0].inventory).toEqual([{ itemKey: BOX, count: 1, sticky: false }]);
            expect(h.boxes()).toBe(2);
            await h.leaveFloor();
            expect(h.doc().status).toBe('completed');
        });

        it("a stale mark never spends the player's own box", async () => {
            const h = await setup({ found: true, bag: [{ itemKey: BOX, count: 1 }] });
            await h.settle();
            expect(h.doc().progress.found).toBe(false);
            await h.leaveFloor();
            expect(h.doc().status).toBe('accepted');
            expect(h.boxes()).toBe(1);
        });
    });

    describe('in a party', () => {
        it("the owner's completion is reported once the next floor's ledger starts", async () => {
            const h = await setup({ owners: [SELF] });
            h.pickUp(hunt.id);
            // The verdict is the host's: nothing is found before it.
            expect(h.keys()).toEqual([]);
            h.claim(SELF, SELF);
            expect(h.keys()).toEqual([`${LOG}treasure-found`]);
            await h.leaveFloor();
            expect(h.doc().status).toBe('completed');
            expect((h.scene as unknown as { pendingEscortCompletions: string[] }).pendingEscortCompletions).toEqual([hunt.id]);
            // …and the ordered copy of it settles nothing twice.
            call(h.scene, 'settleMissionCompletion', hunt.id);
            expect(h.keys().filter(key => key.endsWith('treasure-out'))).toHaveLength(1);
        });

        it('leaving the dungeon alone, the owner reports it at once', async () => {
            const h = await setup({ owners: [SELF] });
            h.pickUp(hunt.id);
            h.claim(SELF, SELF);
            await h.endRun();
            expect(h.reportMissionCompleted).toHaveBeenCalledExactlyOnceWith(hunt.id);
            expect(h.doc().status).toBe('completed');
        });

        it("a pickup the party already gave away leaves nothing recorded, and the player's own box alone", async () => {
            const h = await setup({ owned: false, owners: ['owner'], bag: [{ itemKey: BOX, count: 1 }] });
            await call(h.scene, 'spawnMissionObjectives');
            // The scene's own rollback, as `claimItem` calls it on a spent tile.
            h.claimItem.mockImplementation(() => {
                h.store.removeFromInventory(BOX, 1);
                (DungeonScene as unknown as { treasures(scene: DungeonScene): { refused(id: string): void } })
                    .treasures(h.scene).refused(hunt.id);
            });
            h.pickUp(hunt.id);
            await h.endRun();
            expect(broughtHome(h)).toEqual([BOX]);
        });

        it("a helper's pickup goes to the owner, and the helper's own box stays", async () => {
            const helper = await setup({ owned: false, owners: ['owner'], bag: [{ itemKey: BOX, count: 1 }] });
            helper.pickUp(hunt.id);
            helper.claim(SELF, 'owner');
            expect(helper.boxes()).toBe(1);
            const complete = vi.spyOn(helper.save, 'completeMission');
            const mark = vi.spyOn(helper.save, 'updateMissionProgress');
            await helper.leaveFloor();
            call(helper.scene, 'settleMissionCompletion', hunt.id);
            expect(helper.keys()).toEqual([`${LOG}peer-complete`]);
            expect(helper.tracker()).toEqual([true]);
            expect(complete).not.toHaveBeenCalled();
            expect(mark).not.toHaveBeenCalled();
            expect(helper.boxes()).toBe(1);

            TestBed.resetTestingModule();
            const owner = await setup({ owners: [SELF] });
            owner.claim('helper', SELF);
            expect(owner.boxes()).toBe(1);
            await owner.leaveFloor();
            expect(owner.boxes()).toBe(0);
            expect(owner.doc().status).toBe('completed');
        });

        for (const reason of ['escape', 'defeat'] as const) {
            it(`a helper holding it for an absent owner never brings it home (${reason})`, async () => {
                const h = await setup({ owned: false, owners: ['owner'] });
                h.pickUp(hunt.id);
                h.claim(SELF, SELF, BOX, true);
                await h.leaveFloor();
                expect(h.boxes()).toBe(1);
                // …nor out of a reload, which brings back the bag as parked.
                await call(h.scene, 'quicksaveRun');
                expect(h.saveRunState.mock.calls[0][0].inventory).toEqual([]);
                await h.endRun(reason);
                expect(broughtHome(h)).toEqual([]);
                expect(h.boxes()).toBe(0);
            });
        }

        it('an owner who comes back on a later floor receives it, and completes on leaving that one', async () => {
            const h = await setup({ owners: ['old-self'] });
            h.claim('helper', 'helper', BOX, true);
            expect(h.adoptMissionItem).toHaveBeenCalledExactlyOnceWith(hunt.id);
            expect(h.boxes()).toBe(0);
            h.claim('helper', SELF);
            expect(h.boxes()).toBe(1);
            await h.leaveFloor();
            expect(h.doc().status).toBe('completed');
            expect(h.boxes()).toBe(0);
        });

        it("two owners, one box: the other's completion pays this one, and a box left behind pays neither", async () => {
            const h = await setup({ owners: ['peer', SELF] });
            h.claim('peer', 'peer');
            await h.leaveFloor();
            expect(h.doc().status).toBe('accepted');
            call(h.scene, 'settleMissionCompletion', hunt.id);
            await h.settle();
            expect(h.doc()).toMatchObject({ status: 'completed', progress: { found: true } });
            expect(h.lines.at(-1)?.key).toBe(`${LOG}treasure-out`);

            TestBed.resetTestingModule();
            const lost = await setup({ owners: ['peer', SELF] });
            lost.claim('peer', 'peer');
            await lost.leaveFloor();
            await lost.endRun();
            expect(lost.doc().status).toBe('accepted');
        });

        it("a resumed party lays the box out for all, and the owner who still has it gets no second", async () => {
            const h = await setup({ owners: [SELF], found: true, resumed: true, bag: [{ itemKey: BOX, count: 1 }] });
            await call(h.scene, 'spawnMissionObjectives');
            expect(h.setItemAt).toHaveBeenCalledOnce();
            h.pickUp(hunt.id);
            h.claim(SELF, SELF);
            expect(h.boxes()).toBe(1);
        });
    });

    describe('what the bag keeps for a client', () => {
        const kept = (h: Awaited<ReturnType<typeof setup>>) => h.store.clientBoxes();

        it('solo: from the pickup until the box leaves with its job', async () => {
            const h = await setup({ bag: [{ itemKey: BOX, count: 1 }] });
            expect(kept(h)).toEqual([]);
            h.pickUp(hunt.id);
            expect(kept(h)).toEqual([BOX]);
            await h.leaveFloor();
            expect(kept(h)).toEqual([]);
        });

        it('solo: in a rescued run, and no longer once the run ends', async () => {
            const h = await setup({ found: true, resumed: true, bag: [{ itemKey: BOX, count: 1 }] });
            expect(kept(h)).toEqual([BOX]);
            await h.endRun('defeat');
            expect(kept(h)).toEqual([]);
        });

        it("party: a helper keeps it from the pickup until the owner has it, and the owner from then on", async () => {
            const helper = await setup({ owned: false, owners: ['owner'], bag: [{ itemKey: BOX, count: 1 }] });
            helper.pickUp(hunt.id);
            expect(kept(helper)).toEqual([BOX]);
            helper.claim(SELF, 'owner');
            expect(kept(helper)).toEqual([]);

            TestBed.resetTestingModule();
            const owner = await setup({ owners: [SELF] });
            owner.claim('helper', SELF);
            expect(kept(owner)).toEqual([BOX]);
        });

        it('party: a pickup the host refused keeps nothing', async () => {
            const h = await setup({ owners: [SELF], bag: [{ itemKey: BOX, count: 1 }] });
            h.pickUp(hunt.id);
            (DungeonScene as unknown as { treasures(scene: DungeonScene): { refused(id: string): void } })
                .treasures(h.scene).refused(hunt.id);
            expect(kept(h)).toEqual([]);
        });

        it("a plain find-item's item is the player's from the start", async () => {
            const h = await setup({ missions: [plain] });
            h.pickUp(undefined, 'oran_berry');
            expect(kept(h)).toEqual([]);
        });
    });

    describe('a plain find-item beside it', () => {
        it('is staged untagged, found by any such item, and asks about leaving the dungeon', async () => {
            const h = await setup({ missions: [plain] });
            await call(h.scene, 'spawnMissionObjectives');
            expect(h.setItemAt).toHaveBeenCalledExactlyOnceWith(TILE.x, TILE.y, 'oran_berry', 1, undefined);
            h.pickUp(undefined, 'oran_berry');
            await h.settle();
            expect(h.keys()).toEqual([`${LOG}item-found`]);
            expect(h.doc()).toMatchObject({ status: 'accepted', progress: { found: true } });
            expect(h.tracker()).toEqual([true]);
            expect(h.question()).toBe(true);
        });

        it('completes only at the live exit, and the player keeps the item', async () => {
            const h = await setup({ missions: [plain] });
            h.pickUp(undefined, 'oran_berry');
            await h.leaveFloor();
            expect(h.doc().status).toBe('accepted');
            expect(h.store.looseCount('oran_berry')).toBe(1);
            await h.endRun();
            expect(h.doc().status).toBe('completed');
            expect(broughtHome(h)).toEqual(['oran_berry']);
        });
    });
});
