import { afterEach, describe, expect, it, vi } from 'vitest';
import { Scenes } from '../../../shared/enums/scenes';
import { fakeStoryDirector } from '../../../../testing/fake-story-director';
import { BeachIntroScene } from './beach-intro.scene';
import { INTRO_BEAT } from './intro-owed';
import { BALANCE } from '../../../shared/config/balance.config';
import { CutsceneStage } from '../../../shared/lib/dungeon/cutscene/cutscene-stage';
import { CutsceneDirector } from '../../../shared/lib/dungeon/cutscene/cutscene-director';
import { fakeCrashReports } from '../../../../testing/fake-crash-reports';

/**
 * The beach's way in and out: it plays the beat the director hands it at its
 * home, records it, and always leaves for the square — even when the scene
 * itself threw, because a cold open that cannot play must not become a loop
 * between the menu and the beach. Driven on a prototype stand-in (a real
 * scene needs a game), with the real scheduling over the shipped campaigns.
 */
function makeScene(opts: { held?: string[]; throws?: boolean } = {}) {
    const director = fakeStoryDirector({ held: opts.held });
    const pair = {
        hero: { species: 'Charmander', dexNo: 4, name: 'Charmander' },
        partner: { species: 'Pikachu', dexNo: 25, name: 'Pikachu' },
    };
    const staged: unknown[] = [];
    const crashReports = fakeCrashReports();
    const scene = Object.assign(Object.create(BeachIntroScene.prototype), {
        crashReports,
        db: { saveGeneration: 0, withSaveMutation: async (_generation: number, active: () => boolean, work: (owned: () => boolean) => Promise<void>) => { if (active()) await work(active); } },
        auth: { accountVersion: 0, isSignedIn: () => false },
        run: { isActive: () => false }, session: { isActive: () => false },
        tutorialSkip: { action: {}, register: vi.fn(() => vi.fn()) },
        storySay: { createSession: () => ({ retire: vi.fn(), hold: (work: () => Promise<unknown>) => work(), say: async () => ({}) }) },
        storyDirector: director,
        storyState: { cast: async () => ({ original: pair, current: pair }) },
        trans: { instant: (key: string) => key },
        scene: { isActive: () => true },
        stageIntro: vi.fn(async (script: { cast: unknown }) => {
            staged.push(script.cast);
            if (opts.throws) throw new Error('sprite pipeline exploded');
        }),
        transitionTo: vi.fn(async () => undefined),
        addInjectableSceneIfNotExists: vi.fn(async () => Scenes.Plot),
    });
    return { scene, director, staged, pair, crashReports };
}

const play = (scene: object) =>
    (BeachIntroScene.prototype as unknown as { play(this: object): Promise<void> }).play.call(scene);

describe('BeachIntroScene', () => {
    it('plays the cold open with the recorded pair, records it, and walks into the square', async () => {
        const { scene, director, staged, pair } = makeScene();
        await play(scene);

        expect(director.moments).toEqual([{ kind: 'hub-enter', where: Scenes.BeachIntro }]);
        expect(staged).toEqual([pair]);
        expect(director.playedIds()).toEqual([INTRO_BEAT]);
        // Empty data: the square's first arrival stands on its default spawn.
        expect(scene.transitionTo).toHaveBeenCalledWith(Scenes.HubWorld, expect.any(Function), {});
    });

    it('records the beat even when the scene throws, so it cannot loop', async () => {
        const { scene, director, crashReports } = makeScene({ throws: true });
        await play(scene);

        expect(crashReports.wheres()).toEqual(['beach-intro/stage']);
        expect(director.playedIds()).toEqual([INTRO_BEAT]);
        expect(scene.transitionTo).toHaveBeenCalledTimes(1);
    });

    it('plays nothing for a save that has already woken up, and goes to the square', async () => {
        const { scene, director, staged } = makeScene({ held: [INTRO_BEAT] });
        await play(scene);

        expect(staged).toEqual([]);
        expect(director.played).not.toHaveBeenCalled();
        expect(scene.transitionTo).toHaveBeenCalledWith(Scenes.HubWorld, expect.any(Function), {});
    });
});


afterEach(() => {
    vi.restoreAllMocks();
    vi.useRealTimers();
});

describe('BeachIntroScene preload deadline', () => {
    it.each(['portraits', 'animations'] as const)(
        'falls back, records the beat once, and ignores late %s loading',
        async pending => {
            vi.useFakeTimers();
            let finish!: () => void;
            const stalled = new Promise<void>(resolve => { finish = resolve; });
            const preloadPortraitsFor = vi.fn(() => pending === 'portraits' ? stalled : Promise.resolve());
            const animations = vi.spyOn(CutsceneStage.prototype, 'ensureLoaded')
                .mockImplementation(() => pending === 'animations' ? stalled : Promise.resolve());
            const spawn = vi.spyOn(CutsceneStage.prototype, 'spawn');
            const destroy = vi.spyOn(CutsceneStage.prototype, 'destroyAll');
            vi.spyOn(CutsceneDirector.prototype, 'wait').mockResolvedValue();
            const { scene, director } = makeScene();
            Object.assign(scene, {
                stageIntro: (BeachIntroScene.prototype as unknown as { stageIntro: unknown }).stageIntro,
                portraits: { preloadPortraitsFor }, pokemonLoader: {},
                storySay: { createSession: () => ({ retire: vi.fn(), hold: (work: () => Promise<unknown>) => work(), say: async () => ({}) }) },
                say: vi.fn(async () => ({})), sfx: { play: vi.fn() },
                music: { stop: vi.fn(), play: vi.fn() },
                cover: { active: false, setAlpha: vi.fn() },
            });
            const done = play(scene);
            await vi.advanceTimersByTimeAsync(BALANCE.beachIntro.theaterDeadlineMs - 1);
            expect(scene.transitionTo).not.toHaveBeenCalled();
            await vi.advanceTimersByTimeAsync(2);
            await done;
            expect(preloadPortraitsFor).toHaveBeenCalledTimes(1);
            expect(animations).toHaveBeenCalledTimes(1);
            expect(scene.cover.setAlpha).toHaveBeenCalledWith(0);
            expect(director.playedIds()).toEqual([INTRO_BEAT]);
            expect(scene.transitionTo).toHaveBeenCalledTimes(1);
            expect(spawn).not.toHaveBeenCalled();
            expect(scene.stage).toBeUndefined();
            const cleanupBeforeLateLoad = destroy.mock.calls.length;
            finish();
            await vi.advanceTimersByTimeAsync(1);
            expect(spawn).not.toHaveBeenCalled();
            expect(scene.transitionTo).toHaveBeenCalledTimes(1);
            expect(director.playedIds()).toEqual([INTRO_BEAT]);
            if (pending === 'animations') {
                expect(destroy.mock.calls.length).toBeGreaterThan(cleanupBeforeLateLoad);
            }
        },
    );
});


describe('BeachIntroScene skip ownership', () => {
    it('a retired awaited cast cannot stage, register, mark or route a replacement visit', async () => {
        const { scene, director } = makeScene();
        let release!: () => void;
        scene.storyState.cast = () => new Promise<void>(resolve => { release = resolve; });
        const work = play(scene); await vi.waitFor(() => expect(release).toBeTypeOf('function'));
        scene.beachVisit++; release(); await work;
        expect(scene.stageIntro).not.toHaveBeenCalled(); expect(scene.tutorialSkip.register).not.toHaveBeenCalled();
        expect(director.played).not.toHaveBeenCalled(); expect(scene.transitionTo).not.toHaveBeenCalled();
    });
    it('a committed skip retires its own narrative before late intro resolution without ordinary completion', async () => {
        const { scene, director } = makeScene();
        let release!: () => void;
        scene.stageIntro = vi.fn(() => new Promise<void>(resolve => { release = resolve; }));
        scene.transitionToKey = vi.fn();
        const work = play(scene); await vi.waitFor(() => expect(release).toBeTypeOf('function'));
        const owner = scene.tutorialSkip.register.mock.calls[0][0];
        expect(owner.admit()).toBe(true); expect(owner.capture()).toMatchObject({ money: 0, goods: [], members: [] });
        owner.retire(); await owner.routeHome(); release(); await work;
        expect(director.played).not.toHaveBeenCalled();
        expect(scene.transitionTo).not.toHaveBeenCalled();
        expect(scene.transitionToKey).toHaveBeenCalledWith(Scenes.Plot);
    });
});
