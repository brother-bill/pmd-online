import { describe, expect, it, vi } from 'vitest';
import { Scenes } from '../../../shared/enums/scenes';
import { MainMenuScene } from '../main-menu/main-menu.scene';
import { PersonalityQuizScene } from '../personality-quiz/personality-quiz.scene';
import { TestEventEmitter } from '../../../../testing/phaser.mock';
import { INTRO_BEAT } from './intro-owed';

/**
 * The two doors into the story send a save that owes the cold open to the
 * beach before considering a home cold start (doc 15 A1-1). The square,
 * the third door, is `hub-story-moments.spec.ts`'s. Private methods driven
 * on a prototype stand-in, as that spec does: a real scene needs a game.
 */
function storyState(opts: { played?: boolean; partner?: boolean }) {
    return {
        hasBeat: async (beat: string) => opts.played === true && beat === INTRO_BEAT,
        cast: async () => (opts.partner === false ? null : { original: {}, current: {} }),
    };
}

const call = (scene: object, proto: object, method: string): Promise<unknown> =>
    (proto as Record<string, (...args: unknown[]) => Promise<unknown>>)[method].apply(scene);

function menu(opts: { quizDone: boolean; played?: boolean; partner?: boolean; atHome?: boolean }) {
    const scene = Object.assign(Object.create(MainMenuScene.prototype), {
        events: new TestEventEmitter(), scene: { isActive: () => true },
        recoveryDb: { saveGeneration: 0 }, recoveryAuth: { accountVersion: 0, isSignedIn: () => false },
        skipRecovery: { recoverPending: async () => true },
        saveService: { isQuizCompleted: async () => opts.quizDone },
        userService: { hasPokemon: () => false },
        storyState: storyState(opts),
        homeArrival: { coldStartAtHome: vi.fn(async () => opts.atHome ?? false) },
        addInjectableSceneIfNotExists: vi.fn(async (key: string) => key),
        transitionToKey: vi.fn(),
    });
    return scene as {
        transitionToKey: ReturnType<typeof vi.fn>;
        homeArrival: { coldStartAtHome: ReturnType<typeof vi.fn> };
    };
}

function quiz(opts: { played?: boolean; partner?: boolean }) {
    const scene = Object.assign(Object.create(PersonalityQuizScene.prototype), {
        sound: { stopAll: vi.fn() },
        menuController: { clear: vi.fn() },
        returnTo: undefined,
        storyState: storyState(opts),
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

    it('takes returning saves without a home start — the old cold open included — to the square', async () => {
        const scene = menu({ quizDone: true, played: true });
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
        expect(scene.transitionTo).toHaveBeenCalledWith(Scenes.BeachIntro, expect.any(Function));
    });

    it('goes to the square when there is no Partner to find the hero', async () => {
        const scene = quiz({ partner: false });
        await call(scene, PersonalityQuizScene.prototype, 'changeScene');
        expect(scene.transitionTo).toHaveBeenCalledWith(Scenes.HubWorld, expect.any(Function));
    });
});
