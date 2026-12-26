import { Scenes } from '../../../shared/enums/scenes';
import Phaser from 'phaser';
import { TurnEngine } from '../lib/turn-system/turn-engine';
import { PlayerEntityAdapter } from '../lib/turn-system/player-entity-adapter';
import { EntityGrid } from '../lib/turn-system/entity-grid';
import { DungeonStateManager } from '../lib/dungeon-state';
import { DungeonActionService } from '../services/dungeon-action.service';
import type { TutorialSkipRegistration } from '../../story/services/tutorial-skip-controls.service';
import { TestBed } from '@angular/core/testing';
import { of } from 'rxjs';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { DungeonScene } from './dungeon.scene';
import { carryBagIntoRun } from './carry-bag';
import { bossRewardPaidFlag } from '../lib/boss-story-reward';
import { DungeonRunService } from '../services/dungeon-run.service';
import { SaveService } from '../../../core/services/save/save.service';
import { DatabaseService } from '../../../core/services/database/database.service';
import { fakeDatabaseService } from '../../../core/services/database/database.testing';
import { DungeonTurnStore } from '../lib/turn-system/dungeon-turn.store';
import { DUNGEON_REGISTRY } from '../../../shared/config/dungeon-registry';
import { AppEvents } from '../../../shared/events';
import type { ExpeditionResultsData } from '../ui/dialog/expedition-results-dialog/expedition-results-dialog.component';
import { useRecruitReceipts } from '../../../../testing/recruit-receipts-switch';
import { useRescueShortcuts } from '../../../../testing/rescue-shortcuts-switch';

// Not about registering: `recruit-yes-reload.spec.ts` and `register-list-wiring.spec.ts` are.
useRecruitReceipts(false);

/**
 * Walking out alive brings the bag home AS a bag (doc 06 / 2026-07-28).
 *
 * Entering a dungeon MOVES the home bag into the run so parked runs can't
 * duplicate stacks — which meant a successful exit that banked everything to
 * storage emptied the player's bag, supplies included. Only a collapse (or
 * an awaiting-rescue freeze) withholds the haul.
 *
 * The exit half runs the scene's REAL `RETURN_TO_HUB` settlement (captured
 * from `setupEventHandlers`, as `shop-resume.spec.ts` does) over the REAL
 * save service, run store and run service; only the save's storage, the
 * dialog and the scene change are doubles.
 *
 * The entry half is `carryBagIntoRun` — the function `initTurnSystem` calls
 * for a non-dojo run, pulled out of the scene so it can be driven here over
 * the same real save and run store.
 *
 * This replaced `e2e/tests/loot-return.spec.ts`.
 */
describe('expedition loot comes home to the bag', () => {
    const dungeon = DUNGEON_REGISTRY[0];
    let save: SaveService;
    let run: DungeonRunService;
    let store: InstanceType<typeof DungeonTurnStore>;

    beforeEach(() => {
        const db = fakeDatabaseService({
            bag: [
                { itemId: 'oran_berry', qty: 3 },
                { itemId: 'apple_red', qty: 2 },
            ],
        });
        TestBed.resetTestingModule();
        TestBed.configureTestingModule({
            providers: [{ provide: DatabaseService, useValue: db.service }],
        });
        save = TestBed.inject(SaveService);
        run = TestBed.inject(DungeonRunService);
        store = TestBed.inject(DungeonTurnStore);
        store.startDungeon();
        store.setBagCap(16);
        run.startRun(dungeon, 1234);
    });

    /** `initTurnSystem`'s carry, for a live (non-dojo) run. */
    const carryIn = () => carryBagIntoRun(save, store, run.isActive());

    /** The scene's run-end settlement, for real, with the UI doubled. */
    async function exitRun(extra: Record<string, unknown> = {}) {
        const open = vi.fn(() => ({ closed: of(undefined) }));
        const changeScene = vi.fn();
        const handlers = new Map<string, () => Promise<void>>();
        const scene = {
            run,
            dungeonTurnStore: store,
            saveService: save,
            input: {},
            debugTools: { canUseDevTools: () => false, isOn: () => false },
            onBus: (event: string, handler: () => Promise<void>) => handlers.set(event, handler),
            persistLeader: async () => {},
            crashReports: { reportRejection: () => () => undefined },
            collectPartySummary: () => [],
            activeMissions: [],
            missionClientSprites: new Map(),
            db: TestBed.inject(DatabaseService),
            syncService: { pushSnapshot: async () => {} },
            cleanupTurnSystem: vi.fn(), refundUnsentItems: vi.fn(),
            dialogService: { open },
            changeScene,
            ...extra,
        } as unknown as DungeonScene;
        DungeonScene.prototype['setupEventHandlers'].call(scene);
        await handlers.get(AppEvents.RETURN_TO_HUB)!();
        const results = (open.mock.calls[0] as unknown as [unknown, { data: ExpeditionResultsData }])[1]
            .data;
        return { results, changeScene };
    }

    it("titles a clear with the story scene's own heading when one asked for it (the Act 4 farewell), and only a clear", async () => {
        const heading = { headingKey: 'story.act4.pecharunt.first.results.heading', subheadingKey: 'story.act4.pecharunt.first.results.subheading' };
        store.setEndReason('escape');
        const { results } = await exitRun({ bossFloorController: { resultsHeading: heading } });
        expect(results.outcome).toBe('clear');
        expect(results).toMatchObject(heading);
    });

    it('leaves an ordinary clear, and a run with no boss floor built, on the default heading', async () => {
        store.setEndReason('escape');
        const { results } = await exitRun({ bossFloorController: { resultsHeading: null } });
        expect(results.headingKey).toBeUndefined();
        expect(results.subheadingKey).toBeUndefined();
    });

    it("titles a Leave after a finished request as the request's, and brings the bag home as any live exit (owner 2026-12-10)", async () => {
        await carryIn();
        // `leaveAfterRequest`'s two steps: the flag, then the walk-out reason.
        store.setEndReason('escape');
        const { results } = await exitRun({ leftAfterRequest: true });
        expect(results.outcome).toBe('clear');
        expect(results.headingKey).toBe('story.results.heading.request-done');
        expect(results.subheadingKey).toBe('story.results.subheading.request-done');
        const byId = Object.fromEntries((await save.getBag()).map(e => [e.itemId, e.qty]));
        expect(byId['oran_berry']).toBe(3);
        expect(byId['apple_red']).toBe(2);
    });

    it("keeps the plain escape heading on a Leave after a rescue's reward was found gone, and brings the bag home (#6019)", async () => {
        await carryIn();
        // `leaveAfterRequest('reward-gone')`: nothing finished, so no flag,
        // then the same walk-out reason.
        store.setEndReason('escape');
        const { results } = await exitRun({ leftAfterRequest: false });
        expect(results.outcome).toBe('clear');
        expect(results.headingKey).not.toBe('story.results.heading.request-done');
        expect(results.subheadingKey).not.toBe('story.results.subheading.request-done');
        const byId = Object.fromEntries((await save.getBag()).map(e => [e.itemId, e.qty]));
        expect(byId['oran_berry']).toBe(3);
        expect(byId['apple_red']).toBe(2);
    });

    it('records a boss story reward as paid when the run that carried it banks, and names it on the results (owner 2026-12-06)', async () => {
        store.earnRunMoney(1400);
        store.setEndReason('escape');
        const { results } = await exitRun({ bossFloorController: { resultsHeading: null, storyRewardPaid: 1000 } });
        expect(results.moneyEarned).toBe(1400);
        expect(results.storyReward).toBe(1000);
        expect(await save.getStoryFlag(bossRewardPaidFlag(dungeon.id))).toBe(true);
    });

    it('records nothing and names no boss reward when the run paid none (a later clear)', async () => {
        store.earnRunMoney(400);
        store.setEndReason('escape');
        const later = await exitRun({ bossFloorController: { resultsHeading: null, storyRewardPaid: 0 } });
        expect(later.results.storyReward).toBeUndefined();
        expect(await save.getStoryFlag(bossRewardPaidFlag(dungeon.id))).toBe(false);
    });

    describe('the floors the run skipped by shortcut (doc 105 §8)', () => {
        /** The ways out that need no more than this scene; a full clear is `clear-run-ref.spec.ts`'s. */
        const WAYS_OUT = [
            { way: 'an escape', end: 'escape', frozen: false, outcome: 'clear' },
            { way: 'a collapse', end: 'defeat', frozen: false, outcome: 'collapse' },
            { way: 'an SOS', end: 'defeat', frozen: true, outcome: 'sos' },
        ] as const;
        const leave = async (end: 'escape' | 'defeat', frozen: boolean) => {
            store.setEndReason(end);
            return (await exitRun({
                maybePostRescue: async () => frozen,
                applyCollapsePenalty: DungeonScene.prototype['applyCollapsePenalty'],
            })).results;
        };

        describe('switched on', () => {
            useRescueShortcuts(true);

            it.each(WAYS_OUT)('are on the results after $way', async ({ end, frozen, outcome }) => {
                run.noteShortcut(14, 26);
                run.noteShortcut(30, 41);
                expect(await leave(end, frozen)).toMatchObject({ outcome, floorsSkipped: 21 });
            });

            it('are none on a run that took no shortcut', async () => {
                expect((await leave('escape', false)).floorsSkipped).toBe(0);
            });
        });

        describe('switched off', () => {
            useRescueShortcuts(false);

            it('are never named, whatever the run remembers', async () => {
                run.noteShortcut(14, 26);
                expect((await leave('escape', false)).floorsSkipped).toBeUndefined();
            });
        });
    });

    it("writes the Egg's steps before the bag goes home (doc 91 §2.2)", async () => {
        await carryIn();
        store.setEndReason('escape');
        const order: string[] = [];
        const returnLoot = save.settleRunBag.bind(save);
        vi.spyOn(save, 'settleRunBag').mockImplementation(async (...args) => {
            order.push('bag home');
            return returnLoot(...args);
        });
        const eggWalk = {
            flush: vi.fn(async () => {
                order.push('egg steps');
            }),
        };
        await exitRun({ eggWalk });
        expect(eggWalk.flush).toHaveBeenCalledTimes(1);
        expect(order).toEqual(['egg steps', 'bag home']);
    });

    it('a co-op item that never reached the floor host is refunded before the bag goes home (#6482)', async () => {
        await carryIn();
        store.setEndReason('escape');
        const takeUnsentItems = vi.fn(() => [{ itemKey: 'gravelerock', count: 3 }]);
        await exitRun({
            floorSync: { takeUnsentItems },
            // The real refund; the teardown after the settlement stays a double.
            refundUnsentItems: DungeonScene.prototype['refundUnsentItems'],
            refundOwedItem: DungeonScene.prototype['refundOwedItem'],
        });
        expect(takeUnsentItems).toHaveBeenCalledOnce();
        const byId = Object.fromEntries((await save.getBag()).map(e => [e.itemId, e.qty]));
        expect(byId['gravelerock']).toBe(3);
        expect(byId['oran_berry']).toBe(3);
    });

    it('items carried in are back in the bag after a live exit', async () => {
        await carryIn();

        // The carry MOVES the bag into the run — nothing left at home
        expect(await save.getBag()).toHaveLength(0);
        expect(store.inventory().map(i => i.itemKey)).toEqual(
            expect.arrayContaining(['oran_berry', 'apple_red']),
        );

        // Walk out alive: an Escape Orb ends the run with endReason 'escape'
        // (the orb → reason step is `item-registry-effects.spec.ts`)
        store.setEndReason('escape');
        const { results, changeScene } = await exitRun();

        // The supplies are in the BAG, not swallowed by storage
        const byId = Object.fromEntries((await save.getBag()).map(e => [e.itemId, e.qty]));
        expect(byId['oran_berry']).toBe(3);
        expect(byId['apple_red']).toBe(2);
        expect(
            (await save.getStorage()).filter(
                s => s.itemId === 'oran_berry' || s.itemId === 'apple_red',
            ),
        ).toHaveLength(0);

        // The results screen reports it as brought home (its rendering of
        // that list is `expedition-results-dialog.component.spec.ts`)…
        expect(results.lootBanked).toEqual([
            { itemId: 'oran_berry', qty: 3 },
            { itemId: 'apple_red', qty: 2 },
        ]);
        expect(results.lootStored).toEqual([]);
        expect(results.lootOwed).toEqual([]);
        // …the parked run is dropped, and closing it goes back to town
        expect(await TestBed.inject(DatabaseService).getRunState(dungeon.id)).toBeNull();
        expect(changeScene).toHaveBeenCalledOnce();
    });
    function tutorialScene() {
        run.startTutorialRun();
        const register = vi.fn((_owner: TutorialSkipRegistration) => vi.fn());
        const player = { turnLocked: false };
        const engine = { getPpSnapshot: (id: string) => id === 'hero' ? [13, 7] : [5], getMoveLinks: () => [true] };
        const scene = Object.assign(Object.create(DungeonScene.prototype), {
            // The developer gate, shut: a player's floor.
            debugTools: { canUseDevTools: () => false, isOn: () => false },
            run, dungeonTurnStore: store, saveService: save,
            db: { saveGeneration: 0 }, auth: { accountVersion: 0, isSignedIn: () => false },
            tutorialSkip: { register, action: {} }, scene: { isActive: () => true },
            session: { isActive: () => false, hasCompany: () => false },
            player, turnEngine: engine, leaderEntry: { id: 'hero' },
            playerAdapter: { id: 'hero', stats: { level: 6, xp: 251 }, moves: ['Tackle', 'Growl'], promptOpen: true, holdPrompt: () => { const locked = player.turnLocked; player.turnLocked = true; return () => { player.turnLocked = locked; }; } },
            entityGrid: { getAllAllies: () => [{ id: 'partner', stats: { level: 7, xp: 400 }, moves: ['ThunderShock'] }] },
            allyRoster: new Map([['partner', {}]]),
            tutorialCoachAbort: new AbortController(),
            persistLeader: vi.fn(async () => {}), cleanupTurnSystem: vi.fn(), refundUnsentItems: vi.fn(), changeScene: vi.fn(), transitionTo: vi.fn(async () => {}),
            ensureScene: vi.fn(async () => Scenes.Plot), transitionToKey: vi.fn(),
        });
        DungeonScene.prototype['registerTutorialSkip'].call(scene);
        return { scene, owner: register.mock.calls[0][0], player, engine };
    }

    it('captures the actual haul (a sticky pile comes home unstuck), ordinary money and earned roster progression before ending the tutorial', () => {
        const { scene, owner } = tutorialScene();
        store.addInventoryStack('oran_berry', 3); store.addInventoryStack('oran_berry', 2, true);
        store.earnRunMoney(37);
        expect(owner.admit()).toBe(true);
        const captured = owner.capture();
        expect(captured).toMatchObject({ runInstanceId: run.runInstanceId(), money: 37,
            goods: [{ itemId: 'oran_berry', qty: 5, stickyQty: 0 }], members: [
                { id: 'hero', level: 6, xp: 251, moves: ['Tackle', 'Growl'], pp: [13, 7], moveLinks: [true] },
                { id: 'partner', level: 7, xp: 400, moves: ['ThunderShock'], pp: [5] },
            ] });
        scene.playerAdapter.moves.push('Scratch');
        expect(captured.members[0].moves).toEqual(['Tackle', 'Growl']);
        expect(run.isActive()).toBe(true); expect(scene.persistLeader).not.toHaveBeenCalled();
        expect(captured.goods.some(row => ['wood', 'twigs', 'plant_fiber'].includes(row.itemId))).toBe(false);
    });

    it('a pending skip blocks ordinary return credits; a committed skip never falls through after endRun', async () => {
        const { scene, owner, player } = tutorialScene();
        store.addInventoryStack('oran_berry', 3); store.earnRunMoney(37);
        expect(owner.admit()).toBe(true); expect(player.turnLocked).toBe(true);
        const capture = owner.capture();
        const returning = DungeonScene.prototype['returnToHub'].call(scene);
        await Promise.resolve(); expect(scene.persistLeader).not.toHaveBeenCalled();
        expect(await save.getBag()).toEqual([{ itemId: 'oran_berry', qty: 3, stickyQty: 0 }, { itemId: 'apple_red', qty: 2, stickyQty: 0 }]);
        owner.retire(); await returning;
        await DungeonScene.prototype['returnToHub'].call(scene);
        expect(scene.persistLeader).not.toHaveBeenCalled(); expect(scene.changeScene).not.toHaveBeenCalled();
        expect(capture.money).toBe(37); expect(run.isActive()).toBe(false);
        await owner.routeHome(); expect(scene.transitionToKey).toHaveBeenCalledWith(Scenes.Plot);
    });

    it('failed skip admission restores the same visit and lets its original return pay once', async () => {
        const { scene, owner, player } = tutorialScene();
        store.addInventoryStack('oran_berry', 2); store.earnRunMoney(37);
        expect(owner.admit()).toBe(true);
        const returning = DungeonScene.prototype['returnToHub'].call(scene);
        owner.restore(); await returning;
        expect(player.turnLocked).toBe(false); expect(scene.persistLeader).toHaveBeenCalledOnce();
        expect((await save.getProfile()).money).toBe(37);
        expect((await save.getBag()).find(row => row.itemId === 'oran_berry')?.qty).toBe(5);
        expect(owner.admit()).toBe(false);
    });

    it('normal return wins synchronously before its held credit, so skip cannot capture the same haul', async () => {
        const { scene, owner } = tutorialScene();
        let release!: () => void;
        scene.persistLeader.mockImplementation(() => new Promise<void>(resolve => { release = resolve; }));
        const returning = DungeonScene.prototype['returnToHub'].call(scene);
        expect(scene.persistLeader).toHaveBeenCalledOnce(); expect(owner.admit()).toBe(false);
        release(); await returning;
    });

    it('refuses an unmapped ally rather than silently discarding its earned progression', () => {
        const { scene, owner } = tutorialScene(); scene.allyRoster.clear();
        expect(owner.admit()).toBe(true); expect(() => owner.capture()).toThrow('owned roster');
        owner.restore(); expect(scene.player.turnLocked).toBe(false);
    });

    it('waits through the real automatic sleep branch before holding the actual live action prompt for capture', async () => {
        const { scene } = tutorialScene();
        const body = { turnLocked: true, currentGridPosition: { x: 1, y: 1 }, direction: 'down' as const,
            releaseStaleActionLock: vi.fn(), defaultMoveName: 'Tackle', sprite: undefined,
            onTurnActionDecided: undefined as ((action: { type: 'wait' }) => void) | undefined };
        const actions = new DungeonActionService();
        const adapter = new PlayerEntityAdapter(body as never, 'Pikachu', '0025', 6, actions);
        adapter.statuses = [{ type: 'sleep', turnsLeft: 2 }];
        const grid = new EntityGrid();
        const engine = new TurnEngine(store, grid, { getTileAt: () => null } as never, adapter, new DungeonStateManager());
        const events = new Phaser.Events.EventEmitter();
        let enter!: () => void, resume!: () => void;
        const delayed = new Promise<void>(resolve => { enter = resolve; });
        const gate = new Promise<void>(resolve => { resume = resolve; });
        vi.spyOn(engine as unknown as { delayMs(ms: number): Promise<void> }, 'delayMs').mockImplementation(async () => { enter(); await gate; });
        const register = vi.fn((_owner: TutorialSkipRegistration) => vi.fn());
        Object.assign(scene, { player: body, playerAdapter: adapter, turnEngine: engine, entityGrid: grid,
            allyRoster: new Map(), events, tutorialSkip: { register, action: {} } });
        DungeonScene.prototype['registerTutorialSkip'].call(scene);
        const owner = register.mock.calls[0][0], controller = new AbortController();
        const loop = engine.run();
        await delayed;
        expect(store.phase()).toBe('player'); expect(adapter.promptOpen).toBe(false);
        expect(owner.admit()).toBe(false);
        let ready = false;
        const preparing = owner.prepare!(controller.signal).then(result => { ready = result; return result; });
        events.emit('update'); await Promise.resolve(); expect(ready).toBe(false);
        // The already-running real status turn is allowed to finish; no story advance is needed.
        adapter.statuses = []; resume();
        await vi.waitFor(() => expect(adapter.promptOpen).toBe(true));
        events.emit('update'); expect(await preparing).toBe(true);
        owner.restore();
        expect(body.turnLocked).toBe(false); expect(adapter.promptOpen).toBe(true);
        // A refused durable admission resumes this same prompt, not a stale
        // pre-turn physical lock. A later retry can hold it again.
        expect(await owner.prepare!(controller.signal)).toBe(true);
        expect(owner.admit()).toBe(true);
        expect(DungeonScene.prototype['isDungeonInputCaptured'].call(scene)).toBe(true);
        const captured = owner.capture();
        actions.submitAction({ type: 'wait' }); await Promise.resolve();
        expect(adapter.promptOpen).toBe(true); expect(owner.capture()).toMatchObject({ money: captured.money, goods: captured.goods, members: captured.members });
        engine.halt(); controller.abort(); await loop;
    });

    it('does not carry a committed skip latch into the next ordinary expedition on the reused scene', async () => {
        const { scene, owner } = tutorialScene(); expect(owner.admit()).toBe(true); owner.retire();
        run.startRun(dungeon, 4567); store.startDungeon(); store.setEndReason('escape');
        const open = vi.fn(() => ({ closed: of(undefined) }));
        Object.assign(scene, { crashReports: { reportRejection: () => () => undefined }, collectPartySummary: () => [],
            activeMissions: [], missionClientSprites: new Map(), db: { clearRunState: vi.fn() },
            syncService: { pushSnapshot: async () => {} }, dialogService: { open } });
        DungeonScene.prototype['registerTutorialSkip'].call(scene);
        await DungeonScene.prototype['returnToHub'].call(scene);
        expect(open).toHaveBeenCalledOnce(); expect(scene.changeScene).toHaveBeenCalledOnce();
        expect(run.isActive()).toBe(false);
    });

    it('does not hand a replacement account to Plot when target scene registration resolves late', async () => {
        const { scene, owner } = tutorialScene(); expect(owner.admit()).toBe(true); owner.retire();
        let release!: (key: Scenes) => void;
        scene.ensureCampScene = vi.fn(() => new Promise<Scenes>(resolve => { release = resolve; }));
        const route = owner.routeHome();
        scene.auth.accountVersion++; release(Scenes.Plot); await route;
        expect(scene.transitionToKey).not.toHaveBeenCalled();
    });

    it.each(['player', 'run'] as const)('late durable acknowledgement latches its old terminal without cleaning a replacement %s', replacement => {
        const { scene, owner } = tutorialScene(); expect(owner.admit()).toBe(true);
        if (replacement === 'player') scene.player = { turnLocked: true };
        else run.startRun(dungeon, 7890);
        owner.retire();
        expect(scene.tutorialTerminal.skipped).toBe(true);
        expect(scene.cleanupTurnSystem).not.toHaveBeenCalled(); expect(run.isActive()).toBe(true);
        expect(scene.dungeonTurnStore.dungeonActive()).toBe(true);
    });

});
