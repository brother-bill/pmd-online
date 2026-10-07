import { afterEach, describe, expect, it, vi } from 'vitest';
vi.mock('phaser', async () =>
    (await import('../../../../testing/phaser.mock')).phaserModuleMock(),
);
import { HOME_RENDERER_STORAGE_KEY, HomeRendererPreferenceService } from '../home/home-renderer-preference.service';
import { TestApiService } from './test-api.service';
import { HubWorldScene } from '../../scenes/hub-world/hub-world.scene';
import { DistrictScene } from '../../scenes/district/district.scene';
import { Scenes } from '../../../shared/enums/scenes';
import type { StoryScript } from '../../../shared/lib/story/story-script';

function deferred() {
    let resolve!: () => void;
    const promise = new Promise<void>(done => (resolve = done));
    return { promise, resolve };
}
const testWindow = window as unknown as {
    __pmdTestApi?: {
        resetGame(opts?: { starter?: { nature: string; species: string } }): Promise<boolean>;
        homeRendererPreference: {
            clear(): void;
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
    const loop = { sleep: vi.fn(() => order.push('sleep')), wake: vi.fn(() => order.push('wake')) };
    const hub = Object.create(HubWorldScene.prototype) as HubWorldScene;
    const scene = hub as unknown as Record<string, unknown>;
    Object.assign(scene, {
        scene: { key: Scenes.HubWorld, isActive: () => true },
        game: { loop },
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
        grants: { drain: vi.fn(async () => {}) },
        maybePlayStoryCutscenes: vi.fn(async () => null), maybeAskTeamName: vi.fn(async () => {}),
    });
    let current: unknown = hub;
    let closeBatch: (() => void) | undefined;
    const dialogs = { closeAll: vi.fn(() => { closeBatch?.(); closeBatch = undefined; }) };
    const save = {
        resetSave: vi.fn(async () => { order.push('wipe'); }),
        completeQuiz: vi.fn(async () => {}), setStoryFlag: vi.fn(async () => {}),
    };
    const homeRenderer = new HomeRendererPreferenceService();
    const service = Object.create(TestApiService.prototype) as TestApiService;
    Object.assign(service, {
        scenes: { getCurrentScene: () => current }, dialogs, save,
        db: { clearRunState: vi.fn(async () => {}) },
        run: { clearLastRunLog: vi.fn(), endRun: vi.fn() },
        homeRenderer,
        progress: { reset: vi.fn(async () => {}) },
        storyState: { resetStory: vi.fn(async () => {}), markBeat: vi.fn(async () => {}) },
        progression: { refresh: vi.fn(async () => {}) }, featureGates: { refresh: vi.fn(async () => {}) },
        gallery: { setOpen: vi.fn() }, homeEditor: { close: vi.fn() },
        pond: { close: vi.fn(async () => { loop.wake(); }) },
        home3dOverlay: { close: vi.fn(async () => {}), setForced: vi.fn() },
        bindings: { reset: vi.fn() }, serverClock: { unpin: vi.fn() }, chat: { resetSession: vi.fn() },
        session: { unstageWorld: vi.fn() }, emotes: { refresh: vi.fn(async () => {}) },
        lastStarterSpecies: 'Charmander', installEventLogs: vi.fn(async () => {}),
    });
    service.install();
    const api = testWindow.__pmdTestApi;
    if (!api) throw new Error('Test API was not installed');
    const reset = (species = 'Charmander') => api.resetGame({ starter: { nature: 'Hardy', species } });
    const batch = () => new Promise<void>(resolve => { order.push('dialog'); closeBatch = resolve; });
    const story = (script: () => Promise<void>) =>
        (DistrictScene.prototype as unknown as {
            runStoryScene(this: HubWorldScene, script: StoryScript, portraits: number[], body: () => Promise<void>): Promise<void>;
        }).runStoryScene.call(hub, {} as StoryScript, [], script);
    return { api, reset, hub, scene, loop, order, save, story, batch, setCurrent: (value: unknown) => { current = value; } };
}

async function drain() { await vi.runAllTimersAsync(); }

describe('installed resetGame lifecycle', () => {
    it('keeps ordinary resets in explicit 2D and clears preference only through the fresh-device hook', async () => {
        const h = setup();
        await h.reset();
        expect(h.api.homeRendererPreference.state()).toEqual({ choice: '2d', renderer: '2d' });
        expect(localStorage.getItem(HOME_RENDERER_STORAGE_KEY)).toBe('2d');

        h.api.homeRendererPreference.clear();
        expect(h.api.homeRendererPreference.state()).toEqual({ choice: null, renderer: '3d' });
        expect(localStorage.getItem(HOME_RENDERER_STORAGE_KEY)).toBeNull();
        const reloaded = new HomeRendererPreferenceService();
        expect(reloaded.choice()).toBeNull();
        expect(reloaded.renderer()).toBe('3d');

        await h.reset();
        expect(h.api.homeRendererPreference.state()).toEqual({ choice: '2d', renderer: '2d' });
        expect(localStorage.getItem(HOME_RENDERER_STORAGE_KEY)).toBe('2d');
    });

    it('settles real story batches and staging before wiping, restoring input', async () => {
        const h = setup();
        const staging = deferred();
        const playback = h.story(async () => { await h.batch(); await staging.promise; await h.batch(); });
        await Promise.resolve(); await Promise.resolve();
        const reset = h.reset();
        await vi.advanceTimersByTimeAsync(0);
        expect(h.save.resetSave).not.toHaveBeenCalled();
        staging.resolve();
        await drain();
        await playback;
        await expect(reset).resolves.toBe(true);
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
        repair.resolve();
        await drain(); await entry; await reset;
        expect(h.scene['maybeAskTeamName']).toHaveBeenCalledTimes(1);
        expect(h.order).not.toContain('rebuild');
        expect(oldWrite).toHaveBeenCalledOnce();
        expect(h.order.indexOf('old-write')).toBeLessThan(h.order.indexOf('wipe'));
        expect(h.scene['player']).toEqual({ inputLocked: false });
    });

    it('awaits floor arrival before rebuilding Articuno and returning', async () => {
        const h = setup();
        const arrival = deferred();
        h.setCurrent({ game: { loop: h.loop }, leaveDebugRun: () => { arrival.promise.then(() => h.setCurrent(h.hub)); } });
        const reset = h.reset('Articuno');
        await vi.advanceTimersByTimeAsync(0);
        expect(h.scene['rebuildDebugScene']).not.toHaveBeenCalled();
        arrival.resolve(); await drain(); await reset;
        expect(h.scene['rebuildDebugScene']).toHaveBeenCalledTimes(1);
        expect(h.order.indexOf('wake')).toBeLessThan(h.order.indexOf('sleep'));
        expect(h.order).toContain('rebuild');
        expect(h.order.at(-1)).toBe('wake');
    });

    it('wakes on a persisted write failure after overlay teardown', async () => {
        const h = setup();
        h.save.resetSave.mockRejectedValueOnce(new Error('write failed'));
        await expect(h.reset()).rejects.toThrow('write failed');
        expect(h.order.at(-1)).toBe('wake');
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
