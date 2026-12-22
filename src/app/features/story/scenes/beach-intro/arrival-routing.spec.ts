import { describe, expect, it, vi } from 'vitest';
import { Scenes } from '../../../../shared/enums/scenes';
import { MainMenuScene } from '../../../../shell/scenes/main-menu/main-menu.scene';
import { PersonalityQuizScene } from '../personality-quiz/personality-quiz.scene';
import { TestEventEmitter } from '../../../../../testing/phaser.mock';
import { INTRO_BEAT, TUTORIAL_BEAT } from './intro-owed';

/**
 * The two doors into the story send a save that owes the beach — the cold
 * open, or the lost child's plea after it — there before considering a home
 * cold start (doc 15 A1-1): beach → plea → tutorial B1F → … → rescue found
 * → square. The square, the third door, is `hub-story-moments.spec.ts`'s.
 * Private methods driven on a prototype stand-in, as that spec does: a real
 * scene needs a game.
 *
 * `played` is the cold open; `rescued` is the tutorial rescue recorded
 * (paid, skipped, or stamped on a record that predates it), which every
 * returning save has.
 */
interface SaveOpts { played?: boolean; rescued?: boolean; found?: boolean; partner?: boolean }

function storyState(opts: SaveOpts) {
    const beats = new Set([
        ...(opts.played === true ? [INTRO_BEAT] : []),
        ...(opts.rescued === true ? [TUTORIAL_BEAT] : []),
    ]);
    return {
        hasBeat: async (beat: string) => beats.has(beat),
        cast: async () => (opts.partner === false ? null : { original: {}, current: {} }),
    };
}

const call = (scene: object, proto: object, method: string): Promise<unknown> =>
    (proto as Record<string, (...args: unknown[]) => Promise<unknown>>)[method].apply(scene);

function menu(opts: SaveOpts & { quizDone: boolean; atHome?: boolean }) {
    const scene = Object.assign(Object.create(MainMenuScene.prototype), {
        events: new TestEventEmitter(), scene: { isActive: () => true },
        recoveryDb: { saveGeneration: 0 }, recoveryAuth: { accountVersion: 0, isSignedIn: () => false },
        menuController: { setBusy: vi.fn() }, trans: { instant: (key: string) => key },
        cloudSave: { readyForPlay: async () => 'guest', playMayWait: () => false },
        skipRecovery: { recoverPending: async () => true },
        saveService: {
            isQuizCompleted: async () => opts.quizDone,
            onboardingOwed: async () => null,
            getStoryFlag: async (flag: string) => opts.found === true && flag === 'tutorial-child-found',
        },
        storyState: storyState(opts),
        homeArrival: { coldStartAtHome: vi.fn(async () => opts.atHome ?? false) },
        ensureScene: vi.fn(async (key: string) => key),
        transitionToKey: vi.fn(),
    });
    return scene as {
        transitionToKey: ReturnType<typeof vi.fn>;
        homeArrival: { coldStartAtHome: ReturnType<typeof vi.fn> };
    };
}

function quiz(opts: SaveOpts) {
    const scene = Object.assign(Object.create(PersonalityQuizScene.prototype), {
        sound: { stopAll: vi.fn() },
        menuController: { clear: vi.fn() },
        returnTo: undefined,
        storyState: storyState(opts),
        saveService: { getStoryFlag: async () => false },
        transitionTo: vi.fn(async () => undefined),
        transitionToKey: vi.fn(),
    });
    return scene as { transitionTo: ReturnType<typeof vi.fn> };
}

describe('Play on the main menu', () => {
    it('takes a save with no quiz to the quiz', async () => {
        const scene = menu({ quizDone: false, atHome: true });
        await call(scene, MainMenuScene.prototype, 'changeScene');
        expect(scene.transitionToKey).toHaveBeenCalledWith(Scenes.PersonalityQuiz, {});
        expect(scene.homeArrival.coldStartAtHome).not.toHaveBeenCalled();
    });

    it('takes a quiz-done save that has not woken up yet back to the beach', async () => {
        const scene = menu({ quizDone: true, atHome: true });
        await call(scene, MainMenuScene.prototype, 'changeScene');
        expect(scene.transitionToKey).toHaveBeenCalledWith(Scenes.BeachIntro, {});
        expect(scene.homeArrival.coldStartAtHome).not.toHaveBeenCalled();
    });

    it('takes a save that woke up but never answered the plea back to the beach, before any home', async () => {
        // The old order's mid-intro save (arrived in the square, plea not
        // answered) and a tutorial that came home without the child.
        const scene = menu({ quizDone: true, played: true, atHome: true });
        await call(scene, MainMenuScene.prototype, 'changeScene');
        expect(scene.transitionToKey).toHaveBeenCalledWith(Scenes.BeachIntro, {});
        expect(scene.homeArrival.coldStartAtHome).not.toHaveBeenCalled();
    });

    it('takes a save that answered the old "A little later" back to the plea, not the square or its gate', async () => {
        // Owner playtest, 2026-10-17: "later" walked into the square, whose
        // gate offered the Whismur arc's Tiny Woods rescue instead. The answer
        // was never persisted (only that one square entry was spared), so the
        // save is the cold open spent and the rescue not recorded, and Play
        // sends it to the beach — before any home — for the plea again.
        const scene = menu({ quizDone: true, played: true, atHome: true });
        await call(scene, MainMenuScene.prototype, 'changeScene');
        expect(scene.transitionToKey).toHaveBeenCalledExactlyOnceWith(Scenes.BeachIntro, {});
        expect(scene.homeArrival.coldStartAtHome).not.toHaveBeenCalled();
    });

    it('lets the square settle a rescue whose child is found but not yet paid', async () => {
        const scene = menu({ quizDone: true, played: true, found: true });
        await call(scene, MainMenuScene.prototype, 'changeScene');
        expect(scene.transitionToKey).toHaveBeenCalledWith(Scenes.HubWorld, { from: 'plaza' });
    });

    it('takes returning saves without a home start — the old cold open included — to the square', async () => {
        const scene = menu({ quizDone: true, played: true, rescued: true });
        await call(scene, MainMenuScene.prototype, 'changeScene');
        expect(scene.transitionToKey).toHaveBeenCalledWith(Scenes.HubWorld, { from: 'plaza' });

        const solo = menu({ quizDone: true, partner: false });
        await call(solo, MainMenuScene.prototype, 'changeScene');
        expect(solo.transitionToKey).toHaveBeenCalledWith(Scenes.HubWorld, { from: 'plaza' });
    });
});

describe('the end of the first quiz', () => {
    it('goes to the beach once the Partner is picked', async () => {
        const scene = quiz({});
        await call(scene, PersonalityQuizScene.prototype, 'changeScene');
        expect(scene.transitionTo).toHaveBeenCalledWith(Scenes.BeachIntro);
    });

    it('goes to the square when there is no Partner to find the hero', async () => {
        const scene = quiz({ partner: false });
        await call(scene, PersonalityQuizScene.prototype, 'changeScene');
        expect(scene.transitionTo).toHaveBeenCalledWith(Scenes.HubWorld);
    });
});
