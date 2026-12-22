import { TestBed } from '@angular/core/testing';
import { Injector } from '@angular/core';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { TestEventEmitter } from '../../../../testing/phaser.mock';
import { MainMenuScene } from './main-menu.scene';
import { Scenes } from '../../../shared/enums/scenes';
import { BALANCE, SAVE_SYNC } from '../../../shared/config/balance.config';
import type { PlaySaveState } from '../../../core/services/sync/sync.service';
import { SettingsDialogComponent } from '../../../features/settings/ui/dialog/settings-dialog/settings-dialog.component';
vi.mock('phaser', async () => (await import('../../../../testing/phaser.mock')).phaserModuleMock());

/**
 * Play is never silent (report #7220: "i cant play, i put the button and
 * nothing happen", signed in, no errors recorded). Whatever a press waits on
 * is said, and whatever stops it asks Try again or Close.
 */
const { waitLineDelayMs, restarts, limitMs } = BALANCE.mainMenuPlay;
const LINE = 'title.play.loading';
const QUESTION = {
    title: 'title.play.failedTitle', body: 'title.play.failedBody',
    confirmLabel: 'title.save.tryAgain', cancelLabel: 'title.play.close',
};
const SETTINGS_QUESTION = { ...QUESTION, title: 'title.play.settingsFailedTitle', body: 'title.play.settingsFailedBody' };

function held<T>() {
    let resolve!: (value: T) => void, reject!: (error: unknown) => void;
    const promise = new Promise<T>((done, fail) => { resolve = done; reject = fail; });
    return { promise, resolve, reject };
}

function fixture() {
    const events = new TestEventEmitter();
    const db = { saveGeneration: 1 };
    const save = { quizDone: true };
    /** What the line reads now, and everything it has read. */
    const line: { now: string | null; said: (string | null)[] } = { now: null, said: [] };
    const questions: { data: unknown; close: ReturnType<typeof vi.fn>; answer: (yes: boolean) => void; open: boolean }[] = [];
    const ask = vi.fn((data: unknown) => {
        const answer = held<boolean>();
        const question = {
            data, open: true,
            answer: (yes: boolean) => { question.open = false; answer.resolve(yes); },
            close: vi.fn(() => question.answer(false)),
        };
        questions.push(question);
        return { ref: { close: question.close }, answer: answer.promise };
    });
    const reported: [string, unknown][] = [];
    const captureDegradation = vi.fn();
    const gate = vi.fn(async (): Promise<PlaySaveState> => 'guest');
    const recover = vi.fn(async () => true);
    const quiz = vi.fn(async () => save.quizDone);
    const ensureScene = vi.fn(async (key: string) => key);
    const transitionToKey = vi.fn((..._to: unknown[]): boolean => true);
    const dexLoaded = vi.fn(() => true);
    const loadDex = vi.fn(async (): Promise<void> => undefined);
    const open = vi.fn();
    const isFreshInstall = vi.fn(async () => false);
    const reloadPage = vi.fn();
    const scene = Object.assign(Object.create(MainMenuScene.prototype), {
        recoveryInjector: TestBed.inject(Injector), events, scene: { isActive: () => true },
        recoveryDb: db, recoveryAuth: { accountVersion: 1, isSignedIn: () => true },
        cloudSave: { readyForPlay: gate, playMayWait: () => false },
        menuController: { setBusy: (text: string | null) => { line.now = text; line.said.push(text); } },
        skipRecovery: { recoverPending: recover },
        saveService: { isQuizCompleted: quiz, onboardingOwed: async () => null, isFreshInstall },
        storyState: { hasBeat: async () => true, cast: async () => null },
        homeArrival: { coldStartAtHome: async () => false }, trans: { instant: (key: string) => key },
        crashReports: { reportRejection: (where: string) => (error: unknown) => { reported.push([where, error]); }, captureDegradation },
        dialogService: { open, ask }, dexLoaded, loadDex, ensureScene, transitionToKey, reloadPage,
    });
    return {
        scene, events, db, save, line, questions, ask, reported, captureDegradation, gate, recover, quiz,
        ensureScene, transitionToKey, dexLoaded, loadDex, open, isFreshInstall, reloadPage,
        routed: () => transitionToKey.mock.calls.map(call => call[0]),
        listeners: () => events.listenerCount('shutdown') + events.listenerCount('destroy'),
        play: () => scene['changeScene']() as Promise<void>,
        settings: () => scene['openSettings']() as Promise<void>,
    };
}

/** Run what is pending without moving the clock past a wait. */
const settle = () => vi.advanceTimersByTimeAsync(0);

beforeEach(() => { vi.useFakeTimers(); });
afterEach(() => {
    vi.useRealTimers();
    TestBed.resetTestingModule();
});

describe('Play says it is waiting', () => {
    it('shows the line once a held scene chunk outlasts the delay, and clears it at the handoff', async () => {
        const f = fixture(), chunk = held<string>();
        f.ensureScene.mockReturnValueOnce(chunk.promise);
        const work = f.play();
        await vi.advanceTimersByTimeAsync(waitLineDelayMs - 1);
        expect(f.line.said).toEqual([]);
        await vi.advanceTimersByTimeAsync(1);
        expect(f.line.now).toBe(LINE);
        chunk.resolve(Scenes.HubWorld);
        await work;
        expect(f.line.said).toEqual([LINE, null]);
        expect(f.transitionToKey).toHaveBeenCalledExactlyOnceWith(Scenes.HubWorld, { from: 'plaza' });
    });

    it('never shows it on a fast Play, and leaves nothing running', async () => {
        const f = fixture();
        await f.play();
        expect(f.routed()).toEqual([Scenes.HubWorld]);
        expect(vi.getTimerCount()).toBe(0);
        expect(f.listeners()).toBe(0);
        await vi.advanceTimersByTimeAsync(limitMs);
        expect(f.line.said).toEqual([]);
        expect(f.ask).not.toHaveBeenCalled();
    });

    it('keeps the save line through the cloud-save wait and hands over with no gap', async () => {
        const f = fixture(), pass = held<PlaySaveState>(), chunk = held<string>();
        f.scene.cloudSave.playMayWait = () => true;
        f.gate.mockReturnValueOnce(pass.promise);
        f.ensureScene.mockReturnValueOnce(chunk.promise);
        const work = f.play();
        await vi.advanceTimersByTimeAsync(waitLineDelayMs * 2);
        expect(f.line.said).toEqual(['title.save.loading']);
        pass.resolve('ready');
        await settle();
        expect(f.line.said).toEqual(['title.save.loading', LINE]);
        chunk.resolve(Scenes.HubWorld);
        await work;
        expect(f.line.now).toBeNull();
    });

    it('a second press while the first waits starts nothing', async () => {
        const f = fixture(), chunk = held<string>();
        f.ensureScene.mockReturnValueOnce(chunk.promise);
        const work = f.play();
        await vi.advanceTimersByTimeAsync(waitLineDelayMs);
        await f.play();
        expect(f.gate).toHaveBeenCalledTimes(1);
        expect(f.ensureScene).toHaveBeenCalledTimes(1);
        expect(f.line.now).toBe(LINE);
        chunk.resolve(Scenes.HubWorld);
        await work;
        expect(f.routed()).toEqual([Scenes.HubWorld]);
    });
});

describe('the save moves under Play', () => {
    it('starts over from the cloud-save wait and routes from the new save', async () => {
        const f = fixture(), chunk = held<string>();
        f.save.quizDone = false;
        f.ensureScene.mockReturnValueOnce(chunk.promise);
        const work = f.play();
        await settle();
        expect(f.ensureScene).toHaveBeenLastCalledWith(Scenes.PersonalityQuiz);
        // A cloud restore lands after the wait ran out.
        f.save.quizDone = true;
        f.db.saveGeneration++;
        chunk.resolve(Scenes.PersonalityQuiz);
        await work;
        expect(f.gate).toHaveBeenCalledTimes(2);
        expect(f.routed()).toEqual([Scenes.HubWorld]);
        expect(f.ask).not.toHaveBeenCalled();
    });

    it(`asks after ${restarts} restarts, and Try again gets a full set of its own`, async () => {
        const f = fixture();
        f.recover.mockImplementation(async () => { f.db.saveGeneration++; return true; });
        const work = f.play();
        await settle();
        expect(f.recover).toHaveBeenCalledTimes(1 + restarts);
        expect(f.ask).toHaveBeenCalledExactlyOnceWith(QUESTION);
        expect(f.routed()).toEqual([]);
        f.questions[0].answer(true);
        await settle();
        expect(f.recover).toHaveBeenCalledTimes(2 * (1 + restarts));
        expect(f.ask).toHaveBeenCalledTimes(2);
        f.recover.mockImplementation(async () => true);
        f.questions[1].answer(true);
        await work;
        expect(f.routed()).toEqual([Scenes.HubWorld]);
    });
});

describe('Play fails out loud', () => {
    const boom = new Error('did not load');
    type F = ReturnType<typeof fixture>;
    const FAILURES: [string, (f: F) => void, [string, unknown][]][] = [
        ['the dex fetch', f => { f.dexLoaded.mockReturnValue(false); f.loadDex.mockRejectedValueOnce(boom); }, [['main-menu/play-dex', boom]]],
        ['the scene fetch', f => { f.ensureScene.mockRejectedValueOnce(boom); }, [['main-menu/play-scene', boom]]],
        ['a save read', f => { f.quiz.mockRejectedValueOnce(boom); }, [['main-menu/play', boom]]],
        ['a handoff that throws', f => { f.transitionToKey.mockImplementationOnce(() => { throw boom; }); }, [['main-menu/play', boom]]],
        // Reported by `transitionToKey` itself.
        ['a refused handoff', f => { f.transitionToKey.mockReturnValueOnce(false); }, []],
    ];

    it.each(FAILURES)('%s: asks, and Try again runs Play from the top', async (_what, arrange, reports) => {
        const f = fixture();
        arrange(f);
        const work = f.play();
        await settle();
        expect(f.ask).toHaveBeenCalledExactlyOnceWith(QUESTION);
        expect(f.reported).toEqual(reports);
        const before = f.routed().length;
        f.questions[0].answer(true);
        await work;
        expect(f.gate).toHaveBeenCalledTimes(2);
        expect(f.routed().slice(before)).toEqual([Scenes.HubWorld]);
        expect(f.ask).toHaveBeenCalledTimes(1);
        expect(f.reloadPage).not.toHaveBeenCalled();
        expect(f.listeners()).toBe(0);
    });

    it('Close leaves the player on the menu, with Play ready for another press', async () => {
        const f = fixture();
        f.ensureScene.mockRejectedValueOnce(boom);
        const work = f.play();
        await settle();
        f.questions[0].answer(false);
        await work;
        expect(f.routed()).toEqual([]);
        expect(vi.getTimerCount()).toBe(0);
        await f.play();
        expect(f.routed()).toEqual([Scenes.HubWorld]);
    });
});

describe('the time limit', () => {
    const slowPlay = () => {
        const f = fixture(), chunk = held<string>();
        f.ensureScene.mockReturnValueOnce(chunk.promise);
        return { ...f, chunk, work: f.play() };
    };

    it(`asks once the steps pass ${limitMs} ms, and reports the step once`, async () => {
        const f = slowPlay();
        await vi.advanceTimersByTimeAsync(limitMs - 1);
        expect(f.ask).not.toHaveBeenCalled();
        await vi.advanceTimersByTimeAsync(1);
        expect(f.ask).toHaveBeenCalledExactlyOnceWith(QUESTION);
        expect(f.line.now).toBeNull();
        await vi.advanceTimersByTimeAsync(limitMs * 3);
        expect(f.ask).toHaveBeenCalledTimes(1);
        expect(f.captureDegradation).toHaveBeenCalledExactlyOnceWith(
            'main-menu/play-slow', expect.stringMatching(/: scene$/), { 'play.step': 'scene' });
        f.questions[0].answer(false);
        await f.work;
        // Closed is closed: the chunk landing later takes nobody anywhere.
        f.chunk.resolve(Scenes.HubWorld);
        await settle();
        expect(f.routed()).toEqual([]);
    });

    it.each([
        ['dex', (f: ReturnType<typeof fixture>) => { f.dexLoaded.mockReturnValue(false); f.loadDex.mockReturnValueOnce(new Promise(() => undefined)); }],
        ['recovery', (f: ReturnType<typeof fixture>) => { f.recover.mockReturnValueOnce(new Promise(() => undefined)); }],
        ['save-read', (f: ReturnType<typeof fixture>) => { f.quiz.mockReturnValueOnce(new Promise(() => undefined)); }],
    ])('names the %s step', async (step, arrange) => {
        const f = fixture();
        arrange(f);
        const work = f.play();
        await vi.advanceTimersByTimeAsync(limitMs);
        expect(f.captureDegradation.mock.calls[0][1]).toMatch(new RegExp(`: ${step}$`));
        f.questions[0].answer(true);
        await work;
        expect(f.routed()).toEqual([Scenes.HubWorld]);
    });

    it('a late finish takes the question down and enters the game', async () => {
        const f = slowPlay();
        await vi.advanceTimersByTimeAsync(limitMs);
        f.chunk.resolve(Scenes.HubWorld);
        await f.work;
        expect(f.questions[0].close).toHaveBeenCalledTimes(1);
        expect(f.routed()).toEqual([Scenes.HubWorld]);
        expect(f.listeners()).toBe(0);
    });

    it('a late failure leaves the question up for its answer', async () => {
        const f = slowPlay();
        await vi.advanceTimersByTimeAsync(limitMs);
        f.chunk.reject(new Error('gone'));
        await settle();
        expect(f.questions).toHaveLength(1);
        expect(f.questions[0].open).toBe(true);
        f.questions[0].answer(true);
        await f.work;
        expect(f.routed()).toEqual([Scenes.HubWorld]);
    });

    it('Try again over a slow pass routes once, whichever finishes', async () => {
        const f = slowPlay();
        await vi.advanceTimersByTimeAsync(limitMs);
        f.questions[0].answer(true);
        await f.work;
        f.chunk.resolve(Scenes.HubWorld);
        await settle();
        expect(f.routed()).toEqual([Scenes.HubWorld]);
    });

    it('does not count the cloud-save wait, or the time the offline question is read', async () => {
        const f = fixture(), chunk = held<string>();
        f.gate.mockReturnValueOnce(new Promise(() => undefined));
        f.isFreshInstall.mockResolvedValue(true);
        f.ensureScene.mockReturnValueOnce(chunk.promise);
        const work = f.play();
        await vi.advanceTimersByTimeAsync(SAVE_SYNC.playWaitMs + limitMs * 2);
        expect(f.questions.map(question => (question.data as { title: string }).title)).toEqual(['title.save.offlineTitle']);
        expect(f.line.now).toBeNull();
        f.questions[0].answer(true);
        await vi.advanceTimersByTimeAsync(limitMs - 1);
        expect(f.captureDegradation).not.toHaveBeenCalled();
        chunk.resolve(Scenes.HubWorld);
        await work;
        expect(f.ask).toHaveBeenCalledTimes(1);
        expect(f.routed()).toEqual([Scenes.HubWorld]);
    });
});

describe('a code file that failed to download', () => {
    // The browser keeps the failure for the life of the page: only a reload fetches the file again.
    const gone = new TypeError('Failed to fetch dynamically imported module: http://localhost/chunk-A1.js');
    type F = ReturnType<typeof fixture>;
    const DOWNLOADS: [string, (f: F) => void, (f: F) => Promise<void>][] = [
        ['the scene chunk, on Play', f => { f.ensureScene.mockRejectedValue(gone); }, f => f.play()],
        ['the dex, on Play', f => { f.dexLoaded.mockReturnValue(false); f.loadDex.mockRejectedValue(gone); }, f => f.play()],
        ['the dex, on Settings', f => { f.dexLoaded.mockReturnValue(false); f.loadDex.mockRejectedValue(gone); }, f => f.settings()],
    ];

    it.each(DOWNLOADS)('%s: Try again reloads the page, and only that press does', async (_what, arrange, press) => {
        const f = fixture();
        arrange(f);
        const work = press(f);
        await vi.advanceTimersByTimeAsync(limitMs * 2);
        expect(f.ask).toHaveBeenCalledTimes(1);
        expect(f.reloadPage).not.toHaveBeenCalled();
        f.questions[0].answer(true);
        await work;
        expect(f.reloadPage).toHaveBeenCalledTimes(1);
        // The page is going: nothing is tried again, opened or left behind on this one.
        expect(f.ensureScene.mock.calls.length + f.loadDex.mock.calls.length).toBe(1);
        expect(f.routed()).toEqual([]);
        expect(f.open).not.toHaveBeenCalled();
        expect(f.listeners()).toBe(0);
    });

    it.each(DOWNLOADS)('%s: Close, or leaving the menu, reloads nothing', async (_what, arrange, press) => {
        for (const go of [(f: F) => f.questions[0].answer(false), (f: F) => { f.events.emit('shutdown'); }]) {
            const f = fixture();
            arrange(f);
            const work = press(f);
            await settle();
            go(f);
            await work;
            expect(f.reloadPage).not.toHaveBeenCalled();
        }
    });

    it('reloads too when the download fails behind the slow question', async () => {
        const f = fixture(), chunk = held<string>();
        f.ensureScene.mockReturnValueOnce(chunk.promise);
        const work = f.play();
        await vi.advanceTimersByTimeAsync(limitMs);
        chunk.reject(gone);
        await settle();
        expect(f.reloadPage).not.toHaveBeenCalled();
        f.questions[0].answer(true);
        await work;
        expect(f.ask).toHaveBeenCalledTimes(1);
        expect(f.reloadPage).toHaveBeenCalledTimes(1);
        expect(f.routed()).toEqual([]);
    });

    it('Try again over a download still on its way waits on, with no reload', async () => {
        const f = fixture(), chunk = held<string>();
        f.ensureScene.mockReturnValue(chunk.promise);
        const work = f.play();
        await vi.advanceTimersByTimeAsync(limitMs);
        f.questions[0].answer(true);
        await settle();
        chunk.resolve(Scenes.HubWorld);
        await work;
        expect(f.reloadPage).not.toHaveBeenCalled();
        expect(f.routed()).toEqual([Scenes.HubWorld]);
    });
});

describe('leaving the menu cleans up', () => {
    it.each(['shutdown', 'destroy'])('while waiting (%s): no line, no timer, no question', async event => {
        const f = fixture(), chunk = held<string>();
        f.ensureScene.mockReturnValueOnce(chunk.promise);
        const work = f.play();
        await vi.advanceTimersByTimeAsync(waitLineDelayMs);
        f.events.emit(event);
        // The chunk never comes, and the press is over all the same.
        await work;
        expect(f.line.now).toBeNull();
        expect(vi.getTimerCount()).toBe(0);
        expect(f.listeners()).toBe(0);
        // The next visit's line is not this press's to touch.
        const said = f.line.said.length;
        chunk.resolve(Scenes.HubWorld);
        await vi.advanceTimersByTimeAsync(limitMs);
        expect(f.line.said).toHaveLength(said);
        expect(f.ask).not.toHaveBeenCalled();
        expect(f.routed()).toEqual([]);
    });

    it('with the question up: closes it and drops its listeners', async () => {
        const f = fixture();
        f.ensureScene.mockRejectedValueOnce(new Error('did not load'));
        const work = f.play();
        await settle();
        f.events.emit('shutdown');
        await work;
        expect(f.questions[0].close).toHaveBeenCalled();
        expect(f.listeners()).toBe(0);
        expect(f.routed()).toEqual([]);
    });
});

describe('the Settings row', () => {
    const waiting = () => {
        const f = fixture(), dex = held<void>();
        f.dexLoaded.mockReturnValue(false);
        f.loadDex.mockReturnValueOnce(dex.promise);
        return { ...f, dex };
    };

    it('shows the waiting line while the dex loads, then opens', async () => {
        const f = waiting();
        const work = f.settings();
        await vi.advanceTimersByTimeAsync(waitLineDelayMs);
        expect(f.line.now).toBe(LINE);
        await f.settings();
        expect(f.loadDex).toHaveBeenCalledTimes(1);
        f.dex.resolve();
        await work;
        expect(f.line.now).toBeNull();
        expect(f.open).toHaveBeenCalledExactlyOnceWith(SettingsDialogComponent);
        expect(f.listeners()).toBe(0);
    });

    it('a failed fetch asks in its own words, and Try again fetches again', async () => {
        const f = waiting(), error = new Error('did not load');
        const work = f.settings();
        f.dex.reject(error);
        await settle();
        expect(f.ask).toHaveBeenCalledExactlyOnceWith(SETTINGS_QUESTION);
        expect(f.reported).toEqual([['main-menu/settings', error]]);
        expect(f.open).not.toHaveBeenCalled();
        f.questions[0].answer(true);
        await work;
        expect(f.loadDex).toHaveBeenCalledTimes(2);
        expect(f.reloadPage).not.toHaveBeenCalled();
        expect(f.open).toHaveBeenCalledExactlyOnceWith(SettingsDialogComponent);
    });

    it('Close, or leaving the menu, opens nothing', async () => {
        const closed = waiting();
        const work = closed.settings();
        closed.dex.reject(new Error('did not load'));
        await settle();
        closed.questions[0].answer(false);
        await work;
        expect(closed.open).not.toHaveBeenCalled();

        const left = waiting();
        const gone = left.settings();
        await vi.advanceTimersByTimeAsync(waitLineDelayMs);
        left.events.emit('shutdown');
        expect(left.line.now).toBeNull();
        expect(left.listeners()).toBe(0);
        left.dex.resolve();
        await gone;
        expect(left.open).not.toHaveBeenCalled();
    });

    it('Play pressed meanwhile takes over the wait, and only Play answers', async () => {
        const f = waiting();
        const settings = f.settings();
        await vi.advanceTimersByTimeAsync(waitLineDelayMs);
        f.loadDex.mockReturnValueOnce(f.dex.promise);
        const play = f.play();
        await vi.advanceTimersByTimeAsync(waitLineDelayMs);
        // …and Settings pressed under a waiting Play starts nothing.
        await f.settings();
        expect(f.line.now).toBe(LINE);
        f.dex.resolve();
        await Promise.all([settings, play]);
        expect(f.open).not.toHaveBeenCalled();
        expect(f.routed()).toEqual([Scenes.HubWorld]);
        expect(f.line.now).toBeNull();
    });
});

describe('the gift prompt, which nobody pressed', () => {
    it('waits and fails without a word on the menu', async () => {
        const f = fixture(), action = vi.fn(), error = new Error('did not load');
        f.dexLoaded.mockReturnValue(false);
        f.loadDex.mockRejectedValueOnce(error);
        f.scene['afterDex']('main-menu/gifts', action);
        await vi.advanceTimersByTimeAsync(limitMs);
        expect(f.reported).toEqual([['main-menu/gifts', error]]);
        expect(f.line.said).toEqual([]);
        expect(f.ask).not.toHaveBeenCalled();
        expect(action).not.toHaveBeenCalled();
    });
});
