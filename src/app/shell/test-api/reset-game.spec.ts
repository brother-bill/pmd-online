import { PokemonLoaderService } from '../../shared/lib/pokemon-sprite/pokemon-loader.service';
import { afterEach, describe, expect, it, vi } from 'vitest';
vi.mock('phaser', async () =>
    (await import('../../../testing/phaser.mock')).phaserModuleMock(),
);
import Phaser from 'phaser';
import { HOME_RENDERER_STORAGE_KEY, HomeRendererPreferenceService } from '../../features/home/services/home-renderer-preference.service';
import { CAMP_RENDERER_STORAGE_KEY, CampRendererPreferenceService } from '../../features/home/services/camp-renderer-preference.service';
import { Subject } from 'rxjs';
import { signal } from '@angular/core';
import { Home3dWalkService } from '../../features/home/services/home-3d-walk.service';
import { FullViewHost } from '../../core/services/full-view/full-view-host';
import { TestApiService } from './test-api.service';
import { BaseScene } from '../../core/scenes/base/base.scene';
import { HubWorldScene } from '../../features/town/scenes/hub-world/hub-world.scene';
import { DistrictLightingVisit } from '../../core/scenes/district-kit/district-lighting';
import { Scenes } from '../../shared/enums/scenes';
import type { StoryScript } from '../../features/story/lib/story-script';
import { fakeCrashReports } from '../../../testing/fake-crash-reports';
import { WARES_STOCK_PATH } from '../../features/town/services/wares-stock.service';

function deferred() {
    let resolve!: () => void;
    const promise = new Promise<void>(done => (resolve = done));
    return { promise, resolve };
}
const testWindow = window as unknown as {
    __pmdTestApi?: {
        resetGame(opts?: { starter?: { nature: string; species: string } }): Promise<boolean>;
        settleResetLifecycle(): Promise<void>;
        resetLifecycleState(): { key: string; active: boolean; loading: boolean; pending: readonly string[] }[];
        homeRendererPreference: {
            clear(): void;
            pin2d(): void;
            state(): { choice: '2d' | '3d' | null; renderer: '2d' | '3d' };
        };
    };
};
afterEach(() => {
    delete testWindow.__pmdTestApi;
    vi.useRealTimers();
});

function setup() {
    vi.useFakeTimers();
    const order: string[] = [];
    const render = vi.fn();
    const loop = { callback: render, sleep: vi.fn(() => order.push('sleep')), wake: vi.fn(() => order.push('wake')) };
    const crashReports = fakeCrashReports();
    const hub = Object.create(HubWorldScene.prototype) as HubWorldScene;
    const scene = hub as unknown as Record<string, unknown>;
    Object.assign(scene, {
        taughtRecipesNotice: { noticeIfTaught: vi.fn(async () => false) },
        guildNight: { enteredSquare: vi.fn(async () => undefined) },
        scene: { key: Scenes.HubWorld, isActive: () => true },
        mapPreview: { active: () => false },
        lightingVisit: new DistrictLightingVisit(),
        events: new Phaser.Events.EventEmitter(),
        game: { loop, headlessStep: vi.fn() },
        player: { inputLocked: false },
        cutsceneActive: false,
        standOnDebugSpawn: vi.fn(),
        rebuildDebugScene: vi.fn(async () => { order.push('rebuild'); }),
        setStationSittersVisible: vi.fn(), setPlayerVisible: vi.fn(), restoreCameraFollow: vi.fn(),
        session: { updateLocalStatus: vi.fn() },
        portraits: { preloadPortraitsFor: vi.fn(async () => {}) },
        storyState: { cast: vi.fn(async () => null) },
        arrivalFollow: null,
        run: { isActive: () => false },
        homeDeeds: { healGrantedPlot: vi.fn(async () => {}), recoverInterruptedPurchase: vi.fn(async () => {}) },
        resolveFrozenRun: vi.fn(async () => {}),
        registerList: { prepare: vi.fn(async () => false) },
        grants: { drain: vi.fn(async () => {}) },
        maybePlayStoryCutscenes: vi.fn(async () => null), maybeAskTeamName: vi.fn(async () => {}),
        // The Lantern Festival push answers that it pushed nothing (`festival-push.ts`).
        maybePushFestival: vi.fn(async () => 'none'),
        // What a story scene's talk staging reads each frame (`talk-staging.ts`).
        districtStations: () => [], storySay: { currentSpeaker: () => null },
        crashReports,
    });
    let current: unknown = hub;
    let closeBatch: (() => void) | undefined;
    const afterOpened = new Subject<void>();
    const dialogLayer = { afterOpened, get openDialogs() { return closeBatch ? [{}] : []; } };
    const dialogs = { hasOpenDialogs: () => closeBatch !== undefined, closeAll: vi.fn(() => { closeBatch?.(); closeBatch = undefined; }) };
    const save = {
        resetSave: vi.fn(async () => { order.push('wipe'); }),
        completeQuiz: vi.fn(async () => {}), setStoryFlag: vi.fn(async () => {}),
    };
    const homeRenderer = new HomeRendererPreferenceService();
    vi.spyOn(homeRenderer, 'setRenderer');
    const campRenderer = new CampRendererPreferenceService();
    vi.spyOn(campRenderer, 'setRenderer');
    const view2d = { choose: vi.fn() };
    const camp3dWalk = { close: vi.fn(async () => { order.push('camp 3d closed'); }), dismissInterruption: vi.fn() };
    const colosseumSpeedChoice = { clearChoice: vi.fn() };
    const service = Object.create(TestApiService.prototype) as TestApiService;
    Object.assign(service, {
        scenes: { getCurrentScene: () => current }, dialogs, save,
        injector: { get: (token: unknown) => token === PokemonLoaderService ? { debugLoadSnapshots: () => [] } : dialogLayer },
        db: { clearRunState: vi.fn(async () => {}) },
        run: { clearLastRunLog: vi.fn(), endRun: vi.fn() },
        homeRenderer,
        campRenderer,
        view2d,
        camp3dWalk,
        colosseumGate: { useTestGate: vi.fn() },
        colosseumView: { setChoice: vi.fn(), close: vi.fn(async () => {}) },
        colosseumSpeedChoice,
        mapPreview: { end: vi.fn() },
        storyDev: { clearBackup: vi.fn() },
        progress: { reset: vi.fn(async () => {}) },
        storyState: { resetStory: vi.fn(async () => {}), markBeat: vi.fn(async () => {}) },
        crafting: { learnTaught: vi.fn(async () => []) },
        progression: { refresh: vi.fn(async () => {}) }, featureGates: { refresh: vi.fn(async () => {}) },
        gallery: { setOpen: vi.fn() }, worldMap: { isOpen: () => false, close: vi.fn() }, homeEditor: { close: vi.fn(), forgetWhenClosed: vi.fn() },
        pond: { close: vi.fn(async () => { loop.wake(); }) },
        fishing: { autoReelForTest: vi.fn() },
        home3dOverlay: { close: vi.fn(async () => {}), setForced: vi.fn() },
        home3dWalk: { leaveRoom: vi.fn(async () => {}), retry: vi.fn() },
        bindings: { reset: vi.fn() }, serverClock: { unpin: vi.fn() }, chat: { resetSession: vi.fn() },
        chatter: { hush: vi.fn((on: boolean) => order.push(`hush ${on}`)) },
        session: {
            unstageWorld: vi.fn(() => order.push('unstage world')),
            unstageParty: vi.fn(() => order.push('unstage party')),
            resetTestIntentLoss: vi.fn(() => order.push('intent loss off')),
        },
        emotes: { refresh: vi.fn(async () => {}) },
        reads: { invalidate: vi.fn() },
        lastStarterSpecies: 'Charmander', installEventLogs: vi.fn(async () => {}),
    });
    service.install();
    const api = testWindow.__pmdTestApi;
    if (!api) throw new Error('Test API was not installed');
    const reset = (species = 'Charmander') => api.resetGame({ starter: { nature: 'Hardy', species } });
    const batch = () => new Promise<void>(resolve => { order.push('dialog'); closeBatch = resolve; afterOpened.next(); });
    const story = (script: () => Promise<void>) =>
        (HubWorldScene.prototype as unknown as {
            runStoryScene(this: HubWorldScene, script: StoryScript, portraits: number[], body: () => Promise<void>): Promise<void>;
        }).runStoryScene.call(hub, {} as StoryScript, [], script);
    const reads = (service as unknown as { reads: { invalidate: ReturnType<typeof vi.fn> } }).reads;
    return { api, reset, hub, scene, loop, render, order, save, story, batch, afterOpened, homeRenderer, campRenderer, view2d, camp3dWalk, colosseumSpeedChoice, service, reads, setCurrent: (value: unknown) => { current = value; } };
}

async function drain() { await vi.runAllTimersAsync(); }

describe('installed resetGame lifecycle', () => {
    it('pins 2D on every reset, stores nothing, and takes the pin off and on through its hooks', async () => {
        const h = setup();
        await h.reset();
        expect(h.api.homeRendererPreference.state()).toEqual({ choice: '2d', renderer: '2d' });
        expect(localStorage.getItem(HOME_RENDERER_STORAGE_KEY)).toBeNull();

        h.api.homeRendererPreference.clear();
        expect(h.api.homeRendererPreference.state()).toEqual({ choice: null, renderer: '3d' });
        expect(localStorage.getItem(HOME_RENDERER_STORAGE_KEY)).toBeNull();
        h.api.homeRendererPreference.pin2d();
        expect(h.api.homeRendererPreference.state()).toEqual({ choice: '2d', renderer: '2d' });
        h.api.homeRendererPreference.clear();

        await h.reset();
        expect(h.api.homeRendererPreference.state()).toEqual({ choice: '2d', renderer: '2d' });
        expect(localStorage.getItem(HOME_RENDERER_STORAGE_KEY)).toBeNull();
    });

    it("forgets the Colosseum speed a test picked, so the next one's bouts start at the default", async () => {
        const h = setup();
        await h.reset();
        expect(h.colosseumSpeedChoice.clearChoice).toHaveBeenCalledOnce();
    });

    it("turns off a probe's intent loss, so one test's lossy wire is never the next one's (doc 39 §4 step 9)", async () => {
        const h = setup();
        await h.reset();
        expect(h.order).toContain('intent loss off');
    });

    it("drops the cached Wares stock, so one test's closed counter is never the next one's (#4598)", async () => {
        const h = setup();
        await h.reset();
        expect(h.reads.invalidate).toHaveBeenCalledWith([WARES_STOCK_PATH]);
    });

    it('walks the camp in 2D after every reset too, its 3D view closed before the wipe (ticket #3303)', async () => {
        const h = setup();
        await h.reset();
        expect(h.campRenderer.setRenderer).toHaveBeenCalledExactlyOnceWith('2d');
        expect(h.view2d.choose, 'nor is the simple camp the next test\'s').toHaveBeenCalledExactlyOnceWith(false);
        expect(localStorage.getItem(CAMP_RENDERER_STORAGE_KEY)).toBeNull();
        expect(h.camp3dWalk.close).toHaveBeenCalledOnce();
        expect(h.camp3dWalk.dismissInterruption).toHaveBeenCalledOnce();
        expect(h.order.indexOf('camp 3d closed')).toBeLessThan(h.order.indexOf('wipe'));
    });

    it('settles real story batches and staging before wiping, restoring input', async () => {
        const h = setup();
        const staging = deferred();
        const playback = h.story(async () => { await h.batch(); await staging.promise; await h.batch(); });
        await Promise.resolve(); await Promise.resolve();
        const reset = h.reset();
        await vi.advanceTimersByTimeAsync(0);
        expect(h.save.resetSave).not.toHaveBeenCalled();
        await vi.advanceTimersByTimeAsync(2000);
        expect(h.save.resetSave).not.toHaveBeenCalled();
        staging.resolve();
        await drain();
        await playback;
        await expect(reset).resolves.toBe(true);
        expect(h.homeRenderer.setRenderer).toHaveBeenCalledExactlyOnceWith('2d');
        expect(h.scene['player']).toEqual({ inputLocked: false });
        expect(h.order.lastIndexOf('dialog')).toBeLessThan(h.order.indexOf('wipe'));
    });

    it('waits for portrait work before any dialog can open or the fresh save can be wiped', async () => {
        const h = setup();
        const portrait = deferred();
        Object.assign(h.scene, { portraits: { preloadPortraitsFor: () => portrait.promise } });
        const playback = h.story(async () => { await h.batch(); });
        const reset = h.reset('Articuno');
        await vi.advanceTimersByTimeAsync(0);
        expect(h.save.resetSave).not.toHaveBeenCalled();
        expect(h.order).not.toContain('dialog');
        expect(h.scene['player']).toEqual({ inputLocked: true });
        await vi.advanceTimersByTimeAsync(2000);
        expect(h.save.resetSave).not.toHaveBeenCalled();
        portrait.resolve();
        await drain(); await playback; await reset;
        expect(h.scene['player']).toEqual({ inputLocked: false });
        expect(h.order.indexOf('dialog')).toBeLessThan(h.order.indexOf('wipe'));
        expect(h.order.indexOf('wipe')).toBeLessThan(h.order.indexOf('rebuild'));
    });

    it('settles pending real hub entry before cutsceneActive becomes true', async () => {
        const h = setup();
        const repair = deferred();
        Object.assign(h.scene, { homeDeeds: { healGrantedPlot: () => repair.promise, recoverInterruptedPurchase: async () => {} } });
        const oldWrite = vi.fn(() => h.order.push('old-write'));
        Object.assign(h.scene, {
            maybePlayStoryCutscenes: async () => {
                await h.story(async () => { await h.batch(); oldWrite(); });
                return null;
            },
        });
        const entry = (h.hub as unknown as { runHubEntryFlow(): Promise<void> }).runHubEntryFlow();
        const reset = h.reset();
        await vi.advanceTimersByTimeAsync(0);
        expect(h.save.resetSave).not.toHaveBeenCalled();
        await vi.advanceTimersByTimeAsync(2000);
        expect(h.save.resetSave).not.toHaveBeenCalled();
        repair.resolve();
        await drain(); await entry; await reset;
        expect(h.scene['maybeAskTeamName']).toHaveBeenCalledTimes(1);
        expect(h.order).not.toContain('rebuild');
        expect(oldWrite).toHaveBeenCalledOnce();
        expect(h.order.indexOf('old-write')).toBeLessThan(h.order.indexOf('wipe'));
        expect(h.scene['player']).toEqual({ inputLocked: false });
    });

    it('awaits an installed scene visit published at init, delayed CREATE, and its old writes', async () => {
        const h = setup();
        const create = deferred();
        Object.assign(h.scene, {
            logger: { info: vi.fn() }, sceneService: { setCurrentScene: vi.fn() },
            events: new Phaser.Events.EventEmitter(), onInit: vi.fn(),
            onCreate: async () => { await create.promise; h.order.push('old-create-write'); },
        });
        BaseScene.prototype.init.call(h.hub);
        const reset = h.reset();
        await vi.advanceTimersByTimeAsync(2000);
        expect(h.save.resetSave).not.toHaveBeenCalled();
        BaseScene.prototype.create.call(h.hub);
        await vi.advanceTimersByTimeAsync(2000);
        expect(h.save.resetSave).not.toHaveBeenCalled();
        create.resolve();
        await drain(); await reset;
        expect(h.order.indexOf('old-create-write')).toBeLessThan(h.order.indexOf('wipe'));
        expect(h.hub.debugLifecyclePending).toBe(false);
        expect(vi.getTimerCount()).toBe(0);
        expect(h.afterOpened.observed).toBe(false);
    });

    it('reports owned entry failure without wiping and removes the dialog drain timer', async () => {
        const h = setup();
        const failure = new Error('entry staging failed');
        Object.assign(h.scene, { maybePlayStoryCutscenes: async () => { throw failure; } });
        const entry = (h.hub as unknown as { runHubEntryFlow(): Promise<void> }).runHubEntryFlow();
        const entryResult = entry.catch(error => error as unknown);
        await expect(h.reset()).rejects.toThrow('entry staging failed');
        expect(await entryResult).toBe(failure);
        expect(h.save.resetSave).not.toHaveBeenCalled();
        expect(h.order.at(-1)).toBe('wake');
        expect(vi.getTimerCount()).toBe(0);
        expect(h.afterOpened.observed).toBe(false);
    });

    it('settles a stopped entry without allowing its continuation to enter a later visit', async () => {
        const h = setup();
        const repair = deferred();
        Object.assign(h.scene, {
            hubVisitId: 1,
            homeDeeds: { healGrantedPlot: () => repair.promise, recoverInterruptedPurchase: vi.fn(async () => {}) },
        });
        const entry = (h.hub as unknown as { runHubEntryFlow(): Promise<void> }).runHubEntryFlow();
        // The same Phaser scene instance is active again, but owns a new visit.
        h.scene['hubVisitId'] = 2;
        const reset = h.reset();
        await vi.advanceTimersByTimeAsync(2000);
        expect(h.save.resetSave).not.toHaveBeenCalled();
        repair.resolve();
        await drain(); await entry; await reset;
        expect(h.scene['maybePlayStoryCutscenes']).not.toHaveBeenCalled();
        expect(h.scene['resolveFrozenRun']).not.toHaveBeenCalled();
        expect(h.save.resetSave).toHaveBeenCalledOnce();
    });

    it('awaits cold Play entry through the installed settlement hook without another save wipe', async () => {
        const h = setup();
        const repair = deferred();
        Object.assign(h.scene, { homeDeeds: { healGrantedPlot: () => repair.promise, recoverInterruptedPurchase: async () => {} } });
        const entry = (h.hub as unknown as { runHubEntryFlow(): Promise<void> }).runHubEntryFlow();
        const ready = h.api.settleResetLifecycle();
        await vi.advanceTimersByTimeAsync(2000);
        expect(h.afterOpened.observed).toBe(true);
        repair.resolve();
        await drain(); await entry; await ready;
        expect(h.afterOpened.observed).toBe(false);
        expect(h.save.resetSave).not.toHaveBeenCalled();
        expect(h.scene['maybeAskTeamName']).toHaveBeenCalledOnce();
    });

    it('awaits the outgoing registered visit after SceneService has published its successor', async () => {
        const h = setup();
        const repair = deferred();
        Object.assign(h.scene, { homeDeeds: { healGrantedPlot: () => repair.promise, recoverInterruptedPurchase: async () => {} } });
        const entry = (h.hub as unknown as { runHubEntryFlow(): Promise<void> }).runHubEntryFlow();
        Object.assign(h.scene, { scene: { key: Scenes.HubWorld, isActive: () => false }, load: Object.assign(new Phaser.Events.EventEmitter(), { isLoading: () => false }) });
        const successor = { game: { ...h.hub.game, scene: { scenes: [h.hub] } } };
        h.setCurrent(successor);
        expect(h.api.resetLifecycleState()).toEqual([{
            key: Scenes.HubWorld, active: false, loading: false, pending: ['hub entry'],
        }]);
        const reset = h.reset();
        await vi.advanceTimersByTimeAsync(2000);
        expect(h.save.resetSave).not.toHaveBeenCalled();
        repair.resolve();
        await drain(); await entry; await reset;
        expect(h.scene['maybePlayStoryCutscenes']).not.toHaveBeenCalled();
        expect(h.save.resetSave).toHaveBeenCalledOnce();
        expect(h.afterOpened.observed).toBe(false);
    });

    it('disposes a full view before awaiting the scene continuation that open() owns', async () => {
        const h = setup();
        const view = new FullViewHost();
        const detach = view.attach();
        const opened = view.open();
        Object.assign(h.scene, {
            logger: { info: vi.fn() },
            onCreate: async () => { await opened; h.order.push('old-view-write'); },
        });
        BaseScene.prototype.create.call(h.hub);
        Object.assign(h.service, { home3dOverlay: { close: () => view.close(), setForced: vi.fn() } });
        const reset = h.reset();
        await vi.advanceTimersByTimeAsync(2000);
        expect(view.isOpen()).toBe(false);
        expect(h.homeRenderer.setRenderer).toHaveBeenCalledExactlyOnceWith('2d');
        expect(h.save.resetSave).not.toHaveBeenCalled();
        expect(h.order).not.toContain('sleep');
        expect(h.hub.debugLifecycleTasks).toContain('create');
        detach();
        await drain(); await reset;
        expect(h.order.indexOf('old-view-write')).toBeLessThan(h.order.indexOf('wipe'));
        expect(h.hub.debugLifecyclePending).toBe(false);
    });

    it('chooses 2D for the Colosseum and awaits its 3D view going before parking the loop', async () => {
        const h = setup();
        const view = Object.assign(new FullViewHost(), { setChoice: vi.fn() });
        const detach = view.attach();
        void view.open();
        Object.assign(h.service, { colosseumView: view });
        const reset = h.reset();
        await vi.advanceTimersByTimeAsync(2000);
        expect(view.setChoice).toHaveBeenCalledExactlyOnceWith('2d');
        expect(view.isOpen()).toBe(false);
        expect(h.order).not.toContain('sleep');
        h.order.push('colosseum view gone');
        detach();
        await drain(); await reset;
        expect(h.order.indexOf('colosseum view gone')).toBeLessThan(h.order.indexOf('sleep'));
    });

    it('awaits the separate walk-view disposal before settling scene work or parking the loop', async () => {
        const h = setup();
        const view = new FullViewHost();
        const detach = view.attach();
        const opened = view.open();
        Object.assign(h.scene, {
            logger: { info: vi.fn() },
            onCreate: async () => { await opened; h.order.push('old-walk-write'); },
        });
        BaseScene.prototype.create.call(h.hub);
        const walk = Object.assign(view, {
            inside: signal(true),
            lost: signal(false),
            interrupted: signal(false),
            visitRenderer: signal<'2d' | '3d' | null>('3d'),
            editorFirst: signal(false),
            pendingCarry: null,
            recover: Home3dWalkService.prototype['recover'],
        }) as unknown as Home3dWalkService;
        const leaveRoom = vi.fn((endVisit?: boolean) => Home3dWalkService.prototype.leaveRoom.call(walk, endVisit));
        const retry = vi.fn();
        Object.assign(h.service, { home3dWalk: { leaveRoom, retry } });
        const reset = h.reset();
        await vi.advanceTimersByTimeAsync(2000);
        // The reset ENDS the visit: a renderer an earlier test carried in
        // through the camp's 3D door is gone (decorate-entry, 2026-11-21),
        // and so is a 3D failure's session hold.
        expect(leaveRoom).toHaveBeenCalledExactlyOnceWith(true);
        expect((walk as unknown as { visitRenderer: () => unknown }).visitRenderer()).toBeNull();
        expect(view.isOpen()).toBe(false);
        expect(h.save.resetSave).not.toHaveBeenCalled();
        expect(h.order).not.toContain('sleep');
        expect(h.hub.debugLifecycleTasks).toContain('create');
        detach();
        await drain(); await reset;
        expect(retry).toHaveBeenCalledOnce();
        expect(h.order.indexOf('old-walk-write')).toBeLessThan(h.order.indexOf('wipe'));
    });

    it('awaits floor arrival before rebuilding Articuno and returning', async () => {
        const h = setup();
        const arrival = deferred();
        h.setCurrent({ game: h.hub.game, leaveDebugRun: () => { arrival.promise.then(() => h.setCurrent(h.hub)); } });
        const reset = h.reset('Articuno');
        await vi.advanceTimersByTimeAsync(0);
        expect(h.scene['rebuildDebugScene']).not.toHaveBeenCalled();
        arrival.resolve(); await drain(); await reset;
        expect(h.scene['rebuildDebugScene']).toHaveBeenCalledTimes(1);
        expect(h.order.indexOf('wake')).toBeLessThan(h.order.indexOf('sleep'));
        expect(h.order).toContain('rebuild');
        expect(h.order.at(-1)).toBe('wake');
    });

    it('advances scene work without drawing during settlement, then restores rendering', async () => {
        const h = setup();
        const staging = deferred();
        const playback = h.story(async () => { await staging.promise; });
        const reset = h.reset();
        await vi.advanceTimersByTimeAsync(0);
        h.loop.callback(1000, 16);
        expect(h.hub.game.headlessStep).toHaveBeenCalledExactlyOnceWith(1000, 16);
        expect(h.render).not.toHaveBeenCalled();
        expect(h.save.resetSave).not.toHaveBeenCalled();
        staging.resolve();
        await drain(); await playback; await reset;
        expect(h.loop.callback).toBe(h.render);
        h.loop.callback(1016, 16);
        expect(h.render).toHaveBeenCalledExactlyOnceWith(1016, 16);
    });

    it('drops staged company after the wipe and before the walk home reads it', async () => {
        // A staged party is `isActive()`: one left over put the next test's
        // square in company, which defers the lost child's plea instead of
        // sending the save to the beach (nightly e2e run 39732264164).
        const h = setup();
        const home = vi.spyOn(h.hub, 'returnToDebugHub').mockImplementation(() => { h.order.push('walk home'); return false; });
        await h.reset();
        const at = (step: string) => h.order.indexOf(step);
        expect(home).toHaveBeenCalledOnce();
        expect(at('unstage world')).toBeGreaterThan(at('wipe'));
        expect(at('unstage party')).toBeGreaterThan(at('wipe'));
        expect(at('walk home')).toBeGreaterThan(at('unstage world'));
        expect(at('walk home')).toBeGreaterThan(at('unstage party'));
    });

    it('lifts a chatter hush a test left on, after the walk home', async () => {
        // `__pmdTestApi.hushChatter(true)` is a test's own arrangement; the
        // next test must get a square that talks.
        const h = setup();
        vi.spyOn(h.hub, 'returnToDebugHub').mockImplementation(() => { h.order.push('walk home'); return false; });
        await h.reset();
        expect(h.order).toContain('hush false');
        expect(h.order.indexOf('hush false')).toBeGreaterThan(h.order.indexOf('walk home'));
        expect(h.order).not.toContain('hush true');
    });

    it('refreshes emote records while asleep and restores rendering after a failed refresh', async () => {
        const h = setup();
        const records = deferred();
        const refresh = vi.fn(() => {
            expect(h.order.at(-1)).toBe('wipe');
            expect(h.loop.callback).not.toBe(h.render);
            return records.promise.then(() => { throw new Error('emote refresh failed'); });
        });
        Object.assign(h.service, { emotes: { refresh } });
        const result = h.reset().catch((error: unknown) => error);
        await vi.advanceTimersByTimeAsync(0);
        expect(refresh).toHaveBeenCalledOnce();
        expect(h.order.slice(h.order.indexOf('sleep'))).not.toContain('wake');
        records.resolve();
        expect(await result).toEqual(expect.objectContaining({ message: 'emote refresh failed' }));
        expect(h.loop.callback).toBe(h.render);
        expect(h.order.at(-1)).toBe('wake');
    });

    it('wakes on a persisted write failure after overlay teardown', async () => {
        const h = setup();
        h.save.resetSave.mockRejectedValueOnce(new Error('write failed'));
        await expect(h.reset()).rejects.toThrow('write failed');
        expect(h.order.at(-1)).toBe('wake');
        expect(h.loop.callback).toBe(h.render);
    });

    it('reports an exhausted drain and wakes without wiping', async () => {
        const h = setup();
        h.scene['cutsceneActive'] = true;
        const result = h.reset().then(() => null, (error: unknown) => error);
        await drain();
        expect(await result).toEqual(expect.objectContaining({ message: expect.stringContaining('reset lifecycle') }));
        expect(h.save.resetSave).not.toHaveBeenCalled();
        expect(h.order.at(-1)).toBe('wake');
    });
});
