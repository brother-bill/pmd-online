import { TestBed } from '@angular/core/testing';
import { Injector } from '@angular/core';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { TestEventEmitter } from '../../../../testing/phaser.mock';
import { MainMenuScene } from './main-menu.scene';
import { Scenes } from '../../../shared/enums/scenes';
import { SAVE_SYNC } from '../../../shared/config/balance.config';
import type { PlaySaveState } from '../../../core/services/sync/sync.service';
vi.mock('phaser', async () => (await import('../../../../testing/phaser.mock')).phaserModuleMock());

/**
 * The title's Play on a signed-in device (Discord #feedback, 2026-12-04:
 * signing in on a second device started the personality quiz instead of
 * loading the player's save). Play waits for the cloud save
 * (`SyncService.readyForPlay`, specced in `sync.play-gate.spec.ts`) and
 * routes from the save as it reads after it.
 */

function held<T>() {
    let resolve!: (value: T) => void;
    const promise = new Promise<T>(done => { resolve = done; });
    return { promise, resolve };
}

function fixture(options: { gate?: () => Promise<PlaySaveState>; mayWait?: boolean } = {}) {
    const events = new TestEventEmitter();
    /** The local save: a new one (the quiz owed) until a restore lands. */
    const save = { mature: false, unreadable: false };
    const serverAnswered = vi.fn(() => false);
    const reloadPage = vi.fn();
    const gate = vi.fn(options.gate ?? (async (): Promise<PlaySaveState> => 'guest'));
    const setBusy = vi.fn();
    const asked = { answer: held<boolean>(), close: vi.fn() };
    const ask = vi.fn(() => {
        asked.answer = held<boolean>();
        asked.close = vi.fn(() => asked.answer.resolve(false));
        return { ref: { close: asked.close }, answer: asked.answer.promise };
    });
    const quizRead = vi.fn(async () => save.mature);
    const scene = Object.assign(Object.create(MainMenuScene.prototype), {
        recoveryInjector: TestBed.inject(Injector), events, scene: { isActive: () => true },
        recoveryDb: { saveGeneration: 1 }, recoveryAuth: { accountVersion: 1, isSignedIn: () => true },
        cloudSave: { readyForPlay: gate, playMayWait: () => options.mayWait ?? true, serverAnswered },
        crashReports: { reportRejection: () => vi.fn() },
        menuController: { setBusy },
        skipRecovery: { recoverPending: async () => true },
        saveService: {
            isQuizCompleted: quizRead, onboardingOwed: async () => null,
            isFreshInstall: async () => {
                if (save.unreadable) throw new DOMException('Unable to open database file on disk', 'UnknownError');
                return !save.mature;
            },
        },
        storyState: { hasBeat: async () => true, cast: async () => null },
        homeArrival: { coldStartAtHome: async () => false }, trans: { instant: (key: string) => key },
        dialogService: { open: vi.fn(), ask }, ensureScene: vi.fn(async (key: string) => key),
        transitionToKey: vi.fn(), reloadPage,
    });
    const routed = () => scene.transitionToKey.mock.calls.map((call: unknown[]) => call[0]);
    return { scene, save, serverAnswered, reloadPage, gate, setBusy, ask, asked, quizRead, routed, play: () => scene['changeScene']() as Promise<void> };
}

/** Let every pending promise in the Play run settle (real timers). */
const settle = async () => {
    for (let i = 0; i < 6; i++) await new Promise(resolve => setTimeout(resolve, 0));
};

afterEach(() => {
    vi.useRealTimers();
    TestBed.resetTestingModule();
});

describe('Play on a signed-in device waits for the cloud save', () => {
    it('routes after the reconcile, to the hub, for an account with a mature cloud save', async () => {
        const pass = held<PlaySaveState>();
        const f = fixture({ gate: () => pass.promise });
        const work = f.play();
        await settle();
        // Waiting, said, and nothing read or routed from the empty save.
        expect(f.setBusy).toHaveBeenLastCalledWith('title.save.loading');
        expect(f.quizRead).not.toHaveBeenCalled();
        expect(f.routed()).toEqual([]);
        // A second press meanwhile is queued behind the first, not a second wait.
        await f.play();
        expect(f.gate).toHaveBeenCalledTimes(1);

        // The cloud save lands, and the reconcile answers.
        f.save.mature = true;
        pass.resolve('ready');
        await work;
        expect(f.setBusy).toHaveBeenLastCalledWith(null);
        expect(f.routed()).toEqual([Scenes.HubWorld]);
        expect(f.ask).not.toHaveBeenCalled();
    });

    it('routes a player with no session to the quiz at once, with no waiting state', async () => {
        const f = fixture({ gate: async () => 'guest', mayWait: false });
        await f.play();
        expect(f.setBusy).not.toHaveBeenCalled();
        expect(f.routed()).toEqual([Scenes.PersonalityQuiz]);
    });

    it('an account whose cloud save is itself a new game still gets the quiz', async () => {
        const f = fixture({ gate: async () => 'ready' });
        await f.play();
        expect(f.routed()).toEqual([Scenes.PersonalityQuiz]);
    });

    it('a question about the save on screen stops this Play; the answer comes first', async () => {
        const f = fixture({ gate: async () => 'asking' });
        await f.play();
        expect(f.routed()).toEqual([]);
        expect(f.ask).not.toHaveBeenCalled();
        expect(f.setBusy).toHaveBeenLastCalledWith(null);
    });
});

describe('offline or a server error: Play offline is offered, not a hostage screen', () => {
    it(`a wait past ${SAVE_SYNC.playWaitMs} ms offers Play offline, and Play offline starts the new game`, async () => {
        vi.useFakeTimers();
        const f = fixture({ gate: () => new Promise<PlaySaveState>(() => undefined) });
        const work = f.play();
        await vi.advanceTimersByTimeAsync(SAVE_SYNC.playWaitMs - 1);
        expect(f.ask).not.toHaveBeenCalled();
        await vi.advanceTimersByTimeAsync(1);
        expect(f.ask).toHaveBeenCalledWith({
            title: 'title.save.offlineTitle', body: 'title.save.offlineBody',
            confirmLabel: 'title.save.playOffline', cancelLabel: 'title.save.tryAgain',
        });
        expect(f.setBusy).toHaveBeenLastCalledWith(null);
        f.asked.answer.resolve(true);
        await work;
        expect(f.routed()).toEqual([Scenes.PersonalityQuiz]);
    });

    it('an error answer offers it at once', async () => {
        const f = fixture({ gate: async () => 'unanswered' });
        const work = f.play();
        await settle();
        expect(f.ask).toHaveBeenCalledTimes(1);
        f.asked.answer.resolve(true);
        await work;
        expect(f.routed()).toEqual([Scenes.PersonalityQuiz]);
    });

    it('Try again waits again, and routes from the cloud save when it comes', async () => {
        const f = fixture();
        f.gate.mockResolvedValueOnce('unanswered');
        const pass = held<PlaySaveState>();
        f.gate.mockReturnValueOnce(pass.promise);
        const work = f.play();
        await settle();
        f.asked.answer.resolve(false);
        await settle();
        expect(f.gate).toHaveBeenCalledTimes(2);
        expect(f.setBusy).toHaveBeenLastCalledWith('title.save.loading');
        f.save.mature = true;
        pass.resolve('ready');
        await work;
        expect(f.routed()).toEqual([Scenes.HubWorld]);
    });

    it('a wait that answers while the question is up takes it down and routes from the restored save', async () => {
        vi.useFakeTimers();
        const pass = held<PlaySaveState>();
        const f = fixture({ gate: () => pass.promise });
        const work = f.play();
        await vi.advanceTimersByTimeAsync(SAVE_SYNC.playWaitMs);
        expect(f.ask).toHaveBeenCalledTimes(1);
        f.save.mature = true;
        pass.resolve('ready');
        await work;
        expect(f.asked.close).toHaveBeenCalled();
        expect(f.routed()).toEqual([Scenes.HubWorld]);
    });

    it('a device with a game of its own plays it without being asked', async () => {
        const f = fixture({ gate: async () => 'unanswered' });
        f.save.mature = true;
        await f.play();
        expect(f.ask).not.toHaveBeenCalled();
        expect(f.routed()).toEqual([Scenes.HubWorld]);
    });

    it('leaving the menu takes the question down and routes nowhere', async () => {
        const f = fixture({ gate: async () => 'unanswered' });
        const work = f.play();
        await settle();
        f.scene.events.emit('shutdown');
        await work;
        expect(f.asked.close).toHaveBeenCalled();
        expect(f.routed()).toEqual([]);
    });
});

describe("the save on this device cannot be read and the server doesn't answer: Reload or Try again", () => {
    const OFFLINE = {
        title: 'title.save.offlineTitle', body: 'title.save.offlineBody',
        confirmLabel: 'title.save.playOffline', cancelLabel: 'title.save.tryAgain',
    };
    /** No `defaultTo`: focus opens on the first button, Reload. */
    const UNREADABLE = {
        title: 'title.save.unreadableTitle', body: 'title.save.unreadableBody',
        confirmLabel: 'title.save.reload', cancelLabel: 'title.save.tryAgain',
    };
    function unreadable(gate: () => Promise<PlaySaveState> = async () => 'unanswered') {
        const f = fixture({ gate });
        f.save.unreadable = true;
        return f;
    }

    it('asks in its own words, and Reload reloads the page and starts no new game', async () => {
        const f = unreadable();
        const work = f.play();
        await settle();
        expect(f.ask).toHaveBeenCalledExactlyOnceWith(UNREADABLE);
        f.asked.answer.resolve(true);
        await work;
        expect(f.reloadPage).toHaveBeenCalledTimes(1);
        expect(f.routed()).toEqual([]);
    });

    it('Try again reads both again: still neither asks again, and a save that reads is played', async () => {
        const f = unreadable();
        const work = f.play();
        await settle();
        f.asked.answer.resolve(false);
        await settle();
        expect(f.gate).toHaveBeenCalledTimes(2);
        expect(f.ask).toHaveBeenCalledTimes(2);
        expect(f.ask).toHaveBeenLastCalledWith(UNREADABLE);
        f.save.unreadable = false;
        f.save.mature = true;
        f.asked.answer.resolve(false);
        await work;
        expect(f.routed()).toEqual([Scenes.HubWorld]);
        expect(f.reloadPage).not.toHaveBeenCalled();
    });

    it('keeps the old words and buttons when only the server is silent', async () => {
        const f = fixture({ gate: async () => 'unanswered' });
        const work = f.play();
        await settle();
        expect(f.ask).toHaveBeenCalledExactlyOnceWith(OFFLINE);
        f.asked.answer.resolve(true);
        await work;
        expect(f.reloadPage).not.toHaveBeenCalled();
    });

    it('never blames a server that answered: a read that fails then is a Play that did not open', async () => {
        const f = unreadable();
        f.serverAnswered.mockReturnValue(true);
        const work = f.play();
        await settle();
        expect(f.ask).toHaveBeenCalledExactlyOnceWith({
            title: 'title.play.failedTitle', body: 'title.play.failedBody',
            confirmLabel: 'title.save.tryAgain', cancelLabel: 'title.play.close',
        });
        f.asked.answer.resolve(false);
        await work;
        expect(f.routed()).toEqual([]);
    });

    it('a server that answers while it is up takes it down and goes on from the save', async () => {
        vi.useFakeTimers();
        const pass = held<PlaySaveState>();
        const f = unreadable(() => pass.promise);
        const work = f.play();
        await vi.advanceTimersByTimeAsync(SAVE_SYNC.playWaitMs);
        expect(f.ask).toHaveBeenCalledExactlyOnceWith(UNREADABLE);
        f.save.unreadable = false;
        f.save.mature = true;
        pass.resolve('ready');
        await work;
        expect(f.asked.close).toHaveBeenCalled();
        expect(f.reloadPage).not.toHaveBeenCalled();
        expect(f.routed()).toEqual([Scenes.HubWorld]);
    });

    it('leaving the menu takes it down without a reload', async () => {
        const f = unreadable();
        const work = f.play();
        await settle();
        f.scene.events.emit('shutdown');
        await work;
        expect(f.asked.close).toHaveBeenCalled();
        expect(f.reloadPage).not.toHaveBeenCalled();
    });
});
