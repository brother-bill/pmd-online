import { EventEmitter } from 'node:events';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { DistrictScene } from './district.scene';
import { DistrictLightingVisit } from '../../../../core/scenes/district-kit/district-lighting';
import { CutsceneStage } from '../../../../shared/lib/cutscene-stage/cutscene-stage';
import { CutsceneDirector } from '../../../../shared/lib/cutscene-stage/cutscene-director';
import { BALANCE } from '../../../../shared/config/balance.config';
import { StoryScript } from '../../../story/lib/story-script';
import type { StoryCast } from '../../../story/services/story-state.service';

const hero = { rosterId: 'hero', species: 'Charmander', name: 'Hero', dexNo: 4, shiny: false };
const partner = { rosterId: 'partner', species: 'Pikachu', name: 'Partner', dexNo: 25, shiny: false };
const script = new StoryScript({ instant: key => key }, { hero, partner });
const changedCast: StoryCast = {
    original: { hero, partner },
    current: { hero: { ...hero, rosterId: 'new-hero' }, partner },
};
function deferred<T>() {
    let resolve!: (value: T) => void;
    const promise = new Promise<T>(done => { resolve = done; });
    return { promise, resolve };
}
class Probe extends DistrictScene {
    start(play: () => Promise<string>) { return this.runStoryScene(script, [4, 25], play, []); }
    stop() { this.onShutdown(); }
}
function harness() {
    const visit = new DistrictLightingVisit(); visit.begin();
    const scene = Object.create(Probe.prototype) as Probe;
    const player = { inputLocked: false, destroy: vi.fn() };
    const portraits = { preloadPortraitsFor: vi.fn(async (_dex: number[]) => {}) };
    const cast = vi.fn(async (): Promise<StoryCast | null> => null);
    const save = { getStoryFlag: vi.fn(async () => false), setStoryFlag: vi.fn(async () => {}) };
    const session = { updateLocalStatus: vi.fn() };
    const sitters = vi.fn(); const visible = vi.fn(); const follow = vi.fn();
    const say = vi.fn(async () => ({}));
    Object.assign(scene, {
        lightingVisit: visit, player, portraits, storyState: { cast }, save, session,
        pokemonLoader: {}, scene: { isActive: () => true }, events: new EventEmitter(),
        trans: { instant: (key: string) => key },
        setStationSittersVisible: sitters, setPlayerVisible: visible, restoreCameraFollow: follow, sayStory: say,
        // A scene cut short closes its story box (`DistrictScene.onShutdown`).
        storySay: { close: vi.fn(), currentSpeaker: () => null },
        stationNpcs: new Map(), stationSitters: new Map(), swappableKeepers: new Set(), districtLabels: new Set(), clearInteractables: vi.fn(),
    });
    function replace() {
        visit.begin();
        const nextPlayer = { inputLocked: true, destroy: vi.fn() };
        const nextStage = new CutsceneStage(scene, {} as never);
        const nextDirector = new CutsceneDirector(scene);
        const stageDestroy = vi.spyOn(nextStage, 'destroyAll');
        const stripes = vi.spyOn(nextDirector, 'clearStripes');
        Object.assign(scene, { player: nextPlayer, sceneStage: nextStage, sceneDirector: nextDirector, cutsceneActive: true });
        sitters.mockClear(); visible.mockClear(); follow.mockClear(); session.updateLocalStatus.mockClear();
        return { nextPlayer, nextStage, nextDirector, stageDestroy, stripes };
    }
    return { scene, visit, player, portraits, cast, save, session, sitters, visible, follow, say, replace };
}
function expectReplacementUntouched(h: ReturnType<typeof harness>, next: ReturnType<ReturnType<typeof harness>['replace']>) {
    expect(next.nextPlayer.inputLocked).toBe(true);
    expect(next.stageDestroy).not.toHaveBeenCalled(); expect(next.stripes).not.toHaveBeenCalled();
    expect(Reflect.get(h.scene, 'sceneStage')).toBe(next.nextStage);
    expect(Reflect.get(h.scene, 'sceneDirector')).toBe(next.nextDirector);
    expect(Reflect.get(h.scene, 'cutsceneActive')).toBe(true);
    expect(h.sitters).not.toHaveBeenCalled(); expect(h.visible).not.toHaveBeenCalled();
    expect(h.follow).not.toHaveBeenCalled(); expect(h.session.updateLocalStatus).not.toHaveBeenCalled();
}
afterEach(() => { vi.useRealTimers(); vi.restoreAllMocks(); });

describe('a story on a link its portraits do not come over', () => {
    it.each([['its speakers', 1], ['the one who remembers the first leader', 2]] as const)('waits a bounded time for %s, then plays and gives the walker back', async (_who, stuckAt) => {
        vi.useFakeTimers();
        const h = harness();
        h.cast.mockResolvedValue(changedCast);
        let asked = 0;
        h.portraits.preloadPortraitsFor.mockImplementation(() => ++asked === stuckAt ? new Promise<void>(() => undefined) : Promise.resolve());
        const play = vi.fn(async () => 'played');
        const pending = h.scene.start(play);
        await vi.advanceTimersByTimeAsync(BALANCE.cutsceneAssets.portraitWaitMs - 1);
        expect(play).not.toHaveBeenCalled();
        expect(h.player.inputLocked).toBe(true);
        await vi.advanceTimersByTimeAsync(1);
        expect(play).toHaveBeenCalledOnce();
        await expect(pending).resolves.toBe('played');
        expect(h.player.inputLocked).toBe(false);
        expect(asked).toBe(2);
    });
});

describe('district story visit ownership', () => {
    it('retires a pending portrait warm without presenting on or unlocking a replacement visit', async () => {
        const h = harness(); const warm = deferred<void>();
        h.portraits.preloadPortraitsFor.mockReturnValueOnce(warm.promise);
        const play = vi.fn(async () => 'played'); const pending = h.scene.start(play);
        const oldStage = Reflect.get(h.scene, 'sceneStage') as CutsceneStage;
        const destroy = vi.spyOn(oldStage, 'destroyAll'); const next = h.replace();
        warm.resolve(); await expect(pending).resolves.toBeUndefined();
        expect(play).not.toHaveBeenCalled(); expect(h.cast).not.toHaveBeenCalled();
        expect(destroy).toHaveBeenCalledOnce(); expectReplacementUntouched(h, next);
    });

    it.each(['cast', 'flag', 'witness portraits', 'witness dialogue'] as const)(
        'checks ownership after awaiting %s before stale dialogue, flags or presentation', async boundary => {
            const h = harness(); const wait = deferred<unknown>();
            h.cast.mockResolvedValue(changedCast);
            if (boundary === 'cast') h.cast.mockReturnValueOnce(wait.promise as Promise<StoryCast>);
            if (boundary === 'flag') h.save.getStoryFlag.mockReturnValueOnce(wait.promise as Promise<boolean>);
            if (boundary === 'witness portraits') h.portraits.preloadPortraitsFor.mockResolvedValueOnce(undefined).mockReturnValueOnce(wait.promise as Promise<void>);
            if (boundary === 'witness dialogue') h.say.mockReturnValueOnce(wait.promise as Promise<Record<string, string>>);
            const play = vi.fn(async () => 'played'); const pending = h.scene.start(play);
            const entered = boundary === 'cast' ? h.cast : boundary === 'flag' ? h.save.getStoryFlag :
                boundary === 'witness portraits' ? h.portraits.preloadPortraitsFor : h.say;
            await vi.waitFor(() => expect(entered).toHaveBeenCalledTimes(boundary === 'witness portraits' ? 2 : 1));
            const next = h.replace(); wait.resolve(boundary === 'cast' ? changedCast : boundary === 'flag' ? false : {});
            await expect(pending).resolves.toBeUndefined();
            expect(play).not.toHaveBeenCalled(); expect(h.save.setStoryFlag).not.toHaveBeenCalled();
            if (boundary !== 'witness dialogue') expect(h.say).not.toHaveBeenCalled();
            expectReplacementUntouched(h, next);
        },
    );

    it('guards the real present callback after declared animation loading resumes on a new visit', async () => {
        const h = harness(); const loaded = deferred<void>();
        vi.spyOn(CutsceneStage.prototype, 'ensureLoaded').mockReturnValueOnce(loaded.promise);
        const play = vi.fn(async () => 'played'); const pending = h.scene.start(play);
        await vi.waitFor(() => expect(CutsceneStage.prototype.ensureLoaded).toHaveBeenCalledOnce());
        const next = h.replace(); loaded.resolve(); await expect(pending).resolves.toBeUndefined();
        expect(play).not.toHaveBeenCalled(); expectReplacementUntouched(h, next);
    });

    it('keeps replacement input/staging when an already playing old script completes late', async () => {
        const h = harness(); const done = deferred<string>(); const play = vi.fn(() => done.promise);
        const pending = h.scene.start(play); await vi.waitFor(() => expect(play).toHaveBeenCalledOnce());
        const next = h.replace(); done.resolve('completed-old'); await expect(pending).resolves.toBe('completed-old');
        expectReplacementUntouched(h, next);
    });

    it('cleans its stage immediately on shutdown and ignores the late warm after restart', async () => {
        const h = harness(); const warm = deferred<void>(); h.portraits.preloadPortraitsFor.mockReturnValueOnce(warm.promise);
        const play = vi.fn(async () => 'played'); const pending = h.scene.start(play);
        const stage = Reflect.get(h.scene, 'sceneStage') as CutsceneStage; const destroy = vi.spyOn(stage, 'destroyAll');
        h.scene.stop(); expect(destroy).toHaveBeenCalledOnce(); expect(h.player.destroy).toHaveBeenCalledOnce();
        const next = h.replace(); warm.resolve(); await pending;
        expect(play).not.toHaveBeenCalled(); expectReplacementUntouched(h, next);
    });

    it('tells the party the scene is over when leaving cuts it short, so no "in a scene" rides into the dungeon', async () => {
        const h = harness(); const done = deferred<string>(); const play = vi.fn(() => done.promise);
        const pending = h.scene.start(play); await vi.waitFor(() => expect(play).toHaveBeenCalledOnce());
        expect(h.session.updateLocalStatus).toHaveBeenLastCalledWith({ inCutscene: 1 });
        // A party's run start is followed mid-line: the square shuts down.
        h.scene.stop();
        expect(h.session.updateLocalStatus).toHaveBeenLastCalledWith({ inCutscene: 0 });
        h.session.updateLocalStatus.mockClear();
        // A visit with no scene running says nothing on its way out.
        h.scene.stop();
        expect(h.session.updateLocalStatus).not.toHaveBeenCalled();
        done.resolve('late'); await pending;
    });

    it('restores the current visit normally after successful playback or a thrown script', async () => {
        for (const fails of [false, true]) {
            const h = harness(); const play = vi.fn(async () => { if (fails) throw new Error('script'); return 'played'; });
            const pending = h.scene.start(play);
            if (fails) await expect(pending).rejects.toThrow('script'); else await expect(pending).resolves.toBe('played');
            expect(h.player.inputLocked).toBe(false); expect(Reflect.get(h.scene, 'cutsceneActive')).toBe(false);
            expect(Reflect.get(h.scene, 'sceneStage')).toBeUndefined(); expect(Reflect.get(h.scene, 'sceneDirector')).toBeUndefined();
            expect(h.sitters).toHaveBeenLastCalledWith(true); expect(h.visible).toHaveBeenCalledWith(true);
            expect(h.session.updateLocalStatus).toHaveBeenLastCalledWith({ inCutscene: 0 }); expect(h.follow).toHaveBeenCalledOnce();
        }
    });
});
