import { afterEach, describe, expect, it, vi } from 'vitest';
import { Scenes } from '../../../../shared/enums/scenes';
import { fakeStoryDirector } from '../../../../../testing/fake-story-director';
import { BeachIntroScene } from './beach-intro.scene';
import { INTRO_BEAT } from './intro-owed';
import { TUTORIAL_REWARD, TUTORIAL_RUN_OPEN_FLAG } from '../../config/tutorial.config';
import { BEACH_BACKDROP_KEY, BEACH_STAGE, BEACH_STAGE_FRAME } from './beach-stage';
import { BALANCE } from '../../../../shared/config/balance.config';
import { CutsceneStage } from '../../../../shared/lib/cutscene-stage/cutscene-stage';
import { CutsceneDirector } from '../../../../shared/lib/cutscene-stage/cutscene-director';
import { fakeCrashReports } from '../../../../../testing/fake-crash-reports';

/**
 * The beach's way in and out, in the new player's order: beach → cold open
 * (recorded at its seam) → plea → "Let's go" → the tutorial's first floor,
 * with no square in between. The plea has no "later" (a "no" is asked
 * again, `beach-plea-cutscene.spec`); a plea that could not be asked or
 * answered walks into town for one entry the square does not bounce
 * (`pleaUnanswered`). A scene that throws still records
 * the cold open and leaves for the square, because a beach that cannot play
 * must not become a loop between the menu and the beach. Driven on a
 * prototype stand-in (a real scene needs a game), with the real scheduling
 * over the shipped campaigns.
 */
function makeScene(opts: {
    held?: string[];
    flags?: string[];
    throws?: boolean;
    choice?: 'go' | 'unanswered';
    company?: () => boolean;
} = {}) {
    const director = fakeStoryDirector({ held: opts.held });
    const pair = {
        hero: { species: 'Charmander', dexNo: 4, name: 'Charmander' },
        partner: { species: 'Pikachu', dexNo: 25, name: 'Pikachu' },
    };
    const staged: { cast: unknown; intro: boolean }[] = [];
    const order: string[] = [];
    const crashReports = fakeCrashReports();
    const flags = new Set(opts.flags ?? []);
    const company = opts.company ?? (() => false);
    const said: unknown[][] = [];
    const scene = Object.assign(Object.create(BeachIntroScene.prototype), {
        crashReports,
        db: { saveGeneration: 0, withSaveMutation: async (_generation: number, active: () => boolean, work: (owned: () => boolean) => Promise<void>) => { if (active()) await work(active); } },
        auth: { accountVersion: 0, isSignedIn: () => false },
        run: { isActive: () => false, startTutorialRun: vi.fn(() => void order.push('run')) },
        session: { isActive: () => company(), hasCompany: () => company() },
        tutorialSkip: { action: {}, register: vi.fn(() => vi.fn()) },
        storySay: { createSession: () => ({ retire: vi.fn(), hold: (work: () => Promise<unknown>) => work(),
            say: async (lines: unknown[]) => { said.push(lines); order.push('notice'); return {}; } }) },
        storyDirector: director,
        storyState: {
            hasBeat: async (beat: string) => director.beats.has(beat),
            cast: async () => ({ original: pair, current: pair }),
            speciesName: (species: string) => species,
        },
        save: {
            getStoryFlag: async (flag: string) => flags.has(flag),
            setStoryFlag: vi.fn(async (flag: string, value = true) => {
                if (value) flags.add(flag); else flags.delete(flag);
                order.push(`${flag}:${value}`);
            }),
        },
        trans: { instant: (key: string, params?: Record<string, unknown>) => params ? `${key} ${JSON.stringify(params)}` : key },
        scene: { isActive: () => true },
        stageStory: vi.fn(async (script: { cast: unknown }, awoken: (() => Promise<void>) | null) => {
            staged.push({ cast: script.cast, intro: awoken !== null });
            if (awoken) {
                order.push('cold open');
                await awoken();
                order.push(`seam:${director.playedIds().join(',')}`);
            }
            if (opts.throws) throw new Error('sprite pipeline exploded');
            order.push('plea');
            return opts.choice ?? 'go';
        }),
        transitionTo: vi.fn(async (key: string) => void order.push(key)),
        // The dungeon is a lazy chunk: its door is the curtained fetch.
        transitionToLazy: vi.fn(async (key: string) => void order.push(key)),
        ensureScene: vi.fn(async () => Scenes.Plot),
    });
    return { scene, director, staged, order, pair, crashReports, flags, said };
}

const play = (scene: object) =>
    (BeachIntroScene.prototype as unknown as { play(this: object): Promise<void> }).play.call(scene);

describe('BeachIntroScene', () => {
    it('plays the cold open, records it at the seam, asks the plea, and runs straight into the tutorial', async () => {
        const { scene, director, staged, order, pair } = makeScene();
        await play(scene);

        expect(director.moments).toEqual([{ kind: 'hub-enter', where: Scenes.BeachIntro }]);
        expect(staged).toEqual([{ cast: pair, intro: true }]);
        expect(director.playedIds()).toEqual([INTRO_BEAT]);
        // beach → plea → run-off → tutorial B1F: the awakening is spent
        // before the plea is asked, and the square never comes up.
        expect(order).toEqual(['cold open', `seam:${INTRO_BEAT}`, 'plea', `${TUTORIAL_RUN_OPEN_FLAG}:true`, 'run', Scenes.Dungeon]);
        expect(scene.run.startTutorialRun).toHaveBeenCalledOnce();
        expect(scene.transitionToLazy).toHaveBeenCalledExactlyOnceWith(Scenes.Dungeon);
        expect(scene.transitionTo).not.toHaveBeenCalled();
    });

    it('an unanswered plea walks into the square for one entry that does not send them back', async () => {
        const { scene, director, order } = makeScene({ choice: 'unanswered' });
        await play(scene);

        expect(director.playedIds()).toEqual([INTRO_BEAT]);
        expect(scene.run.startTutorialRun).not.toHaveBeenCalled();
        expect(order.at(-1)).toBe(Scenes.HubWorld);
        expect(scene.transitionTo).toHaveBeenCalledExactlyOnceWith(Scenes.HubWorld, { pleaUnanswered: true });
    });

    it('records the cold open even when the scene throws, so it cannot loop, and leaves for the square', async () => {
        const { scene, director, crashReports } = makeScene({ throws: true });
        await play(scene);

        expect(crashReports.wheres()).toEqual(['beach-intro/stage']);
        expect(director.playedIds()).toEqual([INTRO_BEAT]);
        expect(scene.run.startTutorialRun).not.toHaveBeenCalled();
        expect(scene.transitionTo).toHaveBeenCalledExactlyOnceWith(Scenes.HubWorld, { pleaUnanswered: true });
    });

    it('a save that woke up but never answered the plea gets the plea alone, then the tutorial', async () => {
        // The old order's mid-intro save (met the plea in the square), a
        // save that answered the old "A little later" (never persisted), and
        // a tutorial that came home without the child.
        const { scene, director, staged, order, pair } = makeScene({ held: [INTRO_BEAT] });
        await play(scene);

        expect(staged).toEqual([{ cast: pair, intro: false }]);
        // Not asked: the rescue's home is the square, which settles it.
        expect(director.moments).toEqual([]);
        expect(director.played).not.toHaveBeenCalled();
        expect(order).toEqual(['plea', `${TUTORIAL_RUN_OPEN_FLAG}:true`, 'run', Scenes.Dungeon]);
    });

    it('a run that a reload ended unsettled is told, once, what it lost and what a skip does not pay, before the plea', async () => {
        // Owner 2026-12-04: "refreshing mid-tutorial behaves like a skip".
        // The run-open flag is still raised: the floor's finds never reached the save.
        const { scene, order, flags, said } = makeScene({ held: [INTRO_BEAT], flags: [TUTORIAL_RUN_OPEN_FLAG] });
        await play(scene);

        expect(said).toEqual([[`story.tutorial.restart.notice ${JSON.stringify({ money: TUTORIAL_REWARD.money, rp: TUTORIAL_REWARD.rp })}`]]);
        // Lowered before the notice (never shown twice), raised again by the new run.
        expect(order).toEqual([`${TUTORIAL_RUN_OPEN_FLAG}:false`, 'notice', 'plea', `${TUTORIAL_RUN_OPEN_FLAG}:true`, 'run', Scenes.Dungeon]);
        expect(flags.has(TUTORIAL_RUN_OPEN_FLAG)).toBe(true);
    });

    it('a plea after a settled run (a faint or an escape) or a first plea shows no notice', async () => {
        const { scene, said } = makeScene({ held: [INTRO_BEAT] });
        await play(scene);
        expect(said).toEqual([]);
    });

    it('a peer who joined during the plea sends "Let\'s go" to the square, not the tutorial', async () => {
        let joined = false;
        const { scene } = makeScene({ held: [INTRO_BEAT], company: () => joined });
        vi.mocked(scene.stageStory).mockImplementationOnce(async () => { joined = true; return 'go'; });
        await play(scene);

        expect(scene.run.startTutorialRun).not.toHaveBeenCalled();
        expect(scene.transitionTo).toHaveBeenCalledExactlyOnceWith(Scenes.HubWorld, { pleaUnanswered: true });
    });

    it('plays nothing once the child is found or the rescue recorded, and goes to the square', async () => {
        for (const save of [
            { held: [INTRO_BEAT, 'act1.tutorial'] },
            { held: [INTRO_BEAT], flags: ['tutorial-child-found'] },
        ]) {
            const { scene, director, staged } = makeScene(save);
            await play(scene);

            expect(staged).toEqual([]);
            expect(director.played).not.toHaveBeenCalled();
            expect(scene.tutorialSkip.register).not.toHaveBeenCalled();
            expect(scene.transitionTo).toHaveBeenCalledExactlyOnceWith(Scenes.HubWorld, {});
        }
    });
});

afterEach(() => {
    vi.restoreAllMocks();
    vi.useRealTimers();
});

describe('BeachIntroScene preload deadline', () => {
    it.each(['portraits', 'animations'] as const)(
        'falls back, records the beat once, asks the plea as dialog, and ignores late %s loading',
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
                stageStory: (BeachIntroScene.prototype as unknown as { stageStory: unknown }).stageStory,
                portraits: { preloadPortraitsFor }, pokemonLoader: {},
                // Talk staging's frame poll (`talk-staging.ts`) listens here.
                events: { on: vi.fn(), off: vi.fn() },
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
            // The story box answers nothing here, which reads as unanswered.
            expect(scene.transitionTo).toHaveBeenCalledWith(Scenes.HubWorld, { pleaUnanswered: true });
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
        expect(scene.stageStory).not.toHaveBeenCalled(); expect(scene.tutorialSkip.register).not.toHaveBeenCalled();
        expect(director.played).not.toHaveBeenCalled(); expect(scene.transitionTo).not.toHaveBeenCalled();
    });
    it('a committed skip retires its own narrative before late intro resolution without ordinary completion', async () => {
        const { scene, director } = makeScene();
        let release!: () => void;
        scene.stageStory = vi.fn(() => new Promise<void>(resolve => { release = resolve; }));
        scene.transitionToKey = vi.fn();
        const work = play(scene); await vi.waitFor(() => expect(release).toBeTypeOf('function'));
        const owner = scene.tutorialSkip.register.mock.calls[0][0];
        expect(owner.admit()).toBe(true); expect(owner.capture()).toMatchObject({ money: 0, goods: [], members: [] });
        owner.retire(); await owner.routeHome(); release(); await work;
        expect(director.played).not.toHaveBeenCalled();
        expect(scene.transitionTo).not.toHaveBeenCalled();
        expect(scene.run.startTutorialRun).not.toHaveBeenCalled();
        expect(scene.transitionToKey).toHaveBeenCalledWith(Scenes.Plot);
    });
    it('a skip during the plea routes home without starting the tutorial or recording anything more', async () => {
        const { scene, director } = makeScene({ held: [INTRO_BEAT] });
        let release!: (choice: string) => void;
        scene.stageStory = vi.fn(() => new Promise<string>(resolve => { release = resolve; }));
        scene.transitionToKey = vi.fn();
        const work = play(scene); await vi.waitFor(() => expect(release).toBeTypeOf('function'));
        const owner = scene.tutorialSkip.register.mock.calls[0][0];
        expect(owner.admit()).toBe(true);
        owner.retire(); await owner.routeHome(); release('go'); await work;
        expect(director.played).not.toHaveBeenCalled();
        expect(scene.run.startTutorialRun).not.toHaveBeenCalled();
        expect(scene.transitionTo).not.toHaveBeenCalled();
        expect(scene.transitionToKey).toHaveBeenCalledWith(Scenes.Plot);
    });

    it('a shared e2e page reset from a beach reached straight from the menu goes to the square', () => {
        // A reload lands Play on the beach with no square ever registered;
        // the base answer (false: the main menu's) would strand the reset here.
        const { scene, order } = makeScene();
        Object.assign(scene, { scene: { get: () => null } });
        expect((scene as BeachIntroScene).returnToDebugHub()).toBe(true);
        expect(order).toEqual([Scenes.HubWorld]);
        expect(scene.transitionTo).toHaveBeenCalledWith(Scenes.HubWorld, {});
    });
});

/**
 * The backdrop: the Explorers beach's stage window at its native pixels, or,
 * when the painting failed to load, a plain dark fill and nothing else (no
 * stand-in room, no label). Driven on a prototype stand-in with the texture
 * manager and the factory faked.
 */
describe('BeachIntroScene backdrop', () => {
    function backdropScene(loaded: boolean) {
        const frames = new Map<string, number[]>();
        const texture = {
            has: (name: string) => frames.has(name),
            add: vi.fn((name: string, _source: number, ...rect: number[]) => { frames.set(name, rect); }),
            firstFrame: '__BASE',
        };
        const made: { kind: string; args: unknown[] }[] = [];
        const object = (kind: string, args: unknown[]) => {
            made.push({ kind, args });
            const chain = { setOrigin: () => chain, setDepth: () => chain };
            return chain;
        };
        const scene = Object.assign(Object.create(BeachIntroScene.prototype), {
            textures: { exists: () => loaded, get: () => texture },
            add: {
                image: (...args: unknown[]) => object('image', args),
                rectangle: (...args: unknown[]) => object('rectangle', args),
                text: (...args: unknown[]) => object('text', args),
            },
        });
        const addBackdrop = (BeachIntroScene.prototype as unknown as { addBackdrop: () => unknown }).addBackdrop;
        return { result: addBackdrop.call(scene), made, frames };
    }

    it('draws the stage window of the painting, cut at the crop, 1:1 from the stage origin', () => {
        const { result, made, frames } = backdropScene(true);
        expect(result).not.toBeNull();
        expect(frames.get(BEACH_STAGE_FRAME)).toEqual([
            BEACH_STAGE.backdrop.crop.x, BEACH_STAGE.backdrop.crop.y, BEACH_STAGE.width, BEACH_STAGE.height,
        ]);
        expect(made).toEqual([{ kind: 'image', args: [0, 0, BEACH_BACKDROP_KEY, BEACH_STAGE_FRAME] }]);
    });

    it('a painting that failed to load leaves a plain dark fill over the stage, and nothing on it', () => {
        const { result, made, frames } = backdropScene(false);
        expect(result).toBeNull();
        expect(frames.size).toBe(0);
        expect(made).toHaveLength(1);
        expect(made[0].kind).toBe('rectangle');
        const [x, y, width, height, fill] = made[0].args as number[];
        expect([x, y, width, height]).toEqual([0, 0, BEACH_STAGE.width, BEACH_STAGE.height]);
        // Dark: every channel well under a quarter.
        expect([(fill >> 16) & 0xff, (fill >> 8) & 0xff, fill & 0xff].every(channel => channel < 0x40)).toBe(true);
    });
});

describe('BeachIntroScene preview entry (map browser, then a real plea on the same page)', () => {
    const init = (data: object | undefined, previewUp: boolean) => {
        const scene = Object.assign(Object.create(BeachIntroScene.prototype), {
            mapPreview: { active: () => previewUp },
        }) as { previewOnly: boolean };
        (BeachIntroScene.prototype as unknown as { onInit(this: object, data?: object): void }).onInit.call(scene, data);
        return scene.previewOnly;
    };

    it('stands as a preview only while the map browser really has one up', () => {
        expect(init({ preview: true }, true)).toBe(true);
    });

    it('plays the cold open or plea when a preview flag outlived its preview', () => {
        // Phaser kept the last entry's data for an entry that sent none: the
        // square's plea after the map browser's beach preview had ended.
        expect(init({ preview: true }, false)).toBe(false);
        expect(init({}, false)).toBe(false);
        expect(init(undefined, true)).toBe(false);
    });
});

