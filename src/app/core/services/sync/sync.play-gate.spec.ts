import { NOTHING_ON_THE_MOVE } from '../../../../testing/save-at-rest';
import { writeSaveOwner } from './save-owner';
import { TestBed } from '@angular/core/testing';
import { signal } from '@angular/core';
import { NEVER, Subject } from 'rxjs';
import type { Scene } from 'phaser';
import { SAVE_SCHEMA_VERSION } from '@singularity/pmd-contracts';
import type { PmdSaveBlob } from '@singularity/pmd-contracts';
import { DatabaseService } from '../database/database.service';
import { SaveService, type ImportBlobResult } from '../save/save.service';
import { PmdAuthService } from '../auth/pmd-auth.service';
import { SceneService } from '../scene/scene.service';
import { PAGE_RELOAD } from '../../../shared/lib/page/page-reload';
import { Scenes } from '../../../shared/enums/scenes';
import { FRESH_SET_ASIDE_NOTICE, RESTORED_RELOAD_NOTICE, SyncService } from './sync.service';
import { takeRevisionNotice } from './save-revision';
import { answerPmdApiAsSent, type PmdApiReply } from '../../../../testing/pmd-api-testing';

/**
 * The title's Play on a signed-in device (Discord #feedback, 2026-12-04:
 * signing in on a second device started the personality quiz instead of
 * loading the player's save). `readyForPlay` is what Play waits on, and a
 * save restored while the game is past the title reloads into it.
 */

const CLOUD_SAVED_AT = '2026-12-03T19:00:00.000Z';

function mon(index: number) {
    return {
        id: `mon-${index}`, species: 'Bulbasaur', dexNo: 1, level: 20, xp: 0, moves: ['Tackle'],
        partySlot: index < 2 ? index : -1, isBossRecruit: false, recruitedAt: CLOUD_SAVED_AT,
    };
}

function blob(over: { teamName: string; quiz: string | null; roster: number; cleared: string[]; money?: number }): PmdSaveBlob {
    return {
        profile: {
            id: 'profile', teamName: over.teamName, ...(over.quiz ? { quizCompletedAt: over.quiz } : {}),
            money: over.money ?? 0, rankPoints: 0, storyFlags: {}, updatedAt: CLOUD_SAVED_AT,
        },
        roster: Array.from({ length: over.roster }, (_, i) => mon(i)),
        bag: [], storage: [], missions: [],
        progress: { id: 'main', highestUnlockedIndex: 3, clearedIds: over.cleared, updatedAt: CLOUD_SAVED_AT },
        savedAt: CLOUD_SAVED_AT,
        schemaVersion: SAVE_SCHEMA_VERSION,
    } as PmdSaveBlob;
}

/** The account's save on the server: a game with real progress. */
const matureCloud = () => blob({ teamName: 'Team Mature', quiz: '2026-10-01T10:00:00.000Z', roster: 12, cleared: ['tiny-woods'], money: 4000 });
/** A second device's empty save: no quiz, nobody on the roster. */
const emptyLocal = () => blob({ teamName: 'Rescue Team', quiz: null, roster: 0, cleared: [] });
/** A guest's quiz half done: the verdict saved, the starter not yet. */
const midQuiz = () => ({ ...emptyLocal(), profile: { ...emptyLocal().profile, quizNature: 'Hardy' } }) as PmdSaveBlob;

function held<T>() {
    let resolve!: (value: T) => void;
    const promise = new Promise<T>(done => { resolve = done; });
    return { promise, resolve };
}

const settle = async () => {
    for (let i = 0; i < 8; i++) await new Promise(resolve => setTimeout(resolve, 0));
};

describe('SyncService: the save Play routes from', () => {
    let cloud: PmdSaveBlob | null;
    let state: PmdSaveBlob;
    let signedIn: boolean;
    let sessions: Subject<void>;
    let resolving: ReturnType<typeof signal<boolean>>;
    let ready: ReturnType<typeof held<void>>;
    let reply: () => PmdApiReply | Promise<PmdApiReply>;
    let reload: ReturnType<typeof vi.fn>;
    let imported: PmdSaveBlob[];
    let calls: string[];

    const serveCloud = (): PmdApiReply => ({
        status: 200,
        body: { blob: cloud, savedAt: cloud?.savedAt ?? null, schemaVersion: cloud ? SAVE_SCHEMA_VERSION : null, revision: 0, accountId: 1 },
    });

    function makeService(): SyncService {
        TestBed.configureTestingModule({
            providers: [
                answerPmdApiAsSent(request => {
                    calls.push(request.method);
                    if (request.method === 'GET') return reply();
                    return { status: 200, body: { savedAt: CLOUD_SAVED_AT, schemaVersion: SAVE_SCHEMA_VERSION, blob: null, revision: 1, accountId: 1 } };
                }),
                { provide: PAGE_RELOAD, useValue: reload },
                {
                    provide: SaveService,
                    useValue: {
                        getProfile: () => Promise.resolve(state.profile),
                        getRoster: () => Promise.resolve(state.roster),
                        getBag: () => Promise.resolve(state.bag),
                        getStorage: () => Promise.resolve(state.storage),
                        getMissions: () => Promise.resolve(state.missions),
                        getSyncExtra: () => Promise.resolve(undefined),
                        ...NOTHING_ON_THE_MOVE,
                        isFreshInstall: () => Promise.resolve(!state.profile.quizCompletedAt && state.roster.length === 0),
                        mergeTownPlaytime: () => Promise.resolve(),
                        importBlob: (next: PmdSaveBlob): Promise<ImportBlobResult> => {
                            imported.push(next);
                            state = structuredClone(next);
                            return Promise.resolve({ recipesKept: 0, playtimeRaised: false, runsKept: 0 });
                        },
                    },
                },
                {
                    provide: DatabaseService,
                    useValue: { listRunStates: async () => [], getProgress: () => Promise.resolve(state.progress), recreated: () => false, dexNoRepair: () => null, recreate: () => Promise.resolve(true) },
                },
                {
                    provide: PmdAuthService,
                    useValue: {
                        isSignedIn: () => signedIn,
                        user: () => (signedIn ? { id: 1 } : null),
                        resolving: () => resolving(),
                        sessionReady: ready.promise,
                        sessionStarted$: sessions,
                        sessionChangedElsewhere$: new Subject<void>(),
                        signedOut$: NEVER,
                        accountChangedElsewhere$: NEVER,
                        signedOutOnPurpose: () => false,
                        whenSettled: async () => undefined,
                        renewSession: async () => false,
                        recheckSession: () => undefined,
                    },
                },
            ],
        });
        return TestBed.inject(SyncService);
    }

    /** The scene running now, as `BaseScene.init` publishes it. */
    const enterScene = (key: string) => TestBed.inject(SceneService).setCurrentScene({ scene: { key } } as unknown as Scene);

    beforeEach(() => {
        localStorage.clear();
        cloud = matureCloud();
        state = emptyLocal();
        signedIn = false;
        sessions = new Subject<void>();
        resolving = signal(false);
        ready = held<void>();
        reply = serveCloud;
        reload = vi.fn();
        imported = [];
        calls = [];
        // The save on this device is the account's own (save-owner.ts): an
        // unowned one is the guest's, which is offered, never pushed.
        writeSaveOwner(1);
    });

    afterEach(() => {
        TestBed.resetTestingModule();
        localStorage.clear();
    });

    it('a guest is ready at once, and nothing is asked of the server', async () => {
        const sync = makeService();
        ready.resolve();
        expect(sync.playMayWait()).toBe(false);
        expect(await sync.readyForPlay()).toBe('guest');
        expect(calls).toEqual([]);
    });

    it('waits while the session is being restored, then for its pull, and is ready with the cloud save in place', async () => {
        // A second device: the cookie session is still being restored when
        // Play is pressed, and the local save is empty.
        signedIn = true;
        resolving.set(true);
        const pull = held<PmdApiReply>();
        reply = () => pull.promise;
        const sync = makeService();
        expect(sync.playMayWait()).toBe(true);
        let answered: string | null = null;
        void sync.readyForPlay().then(state => { answered = state; });
        await settle();
        expect(answered).toBeNull();

        ready.resolve();
        resolving.set(false);
        await settle();
        // The restore answered; the save has not.
        expect(answered).toBeNull();
        expect(sync.playMayWait()).toBe(true);
        expect(state.roster).toHaveLength(0);

        pull.resolve(serveCloud());
        await settle();
        expect(answered).toBe('ready');
        // The save Play reads now is the account's, from ONE pull.
        expect(state.profile.teamName).toBe('Team Mature');
        expect(state.roster).toHaveLength(12);
        expect(calls.filter(method => method === 'GET')).toHaveLength(1);
        expect(sync.playMayWait()).toBe(false);
        // At the title: nothing had read the save, so nothing reloads.
        expect(reload).not.toHaveBeenCalled();
    });

    it('joins the boot pass rather than pulling a second time', async () => {
        signedIn = true;
        const sync = makeService();
        ready.resolve();
        const [first, second] = await Promise.all([sync.readyForPlay(), sync.readyForPlay()]);
        expect([first, second]).toEqual(['ready', 'ready']);
        expect(calls.filter(method => method === 'GET')).toHaveLength(1);
    });

    it('an account whose cloud save is itself a new game leaves a new game to route from (the quiz)', async () => {
        signedIn = true;
        cloud = emptyLocal();
        const sync = makeService();
        ready.resolve();
        expect(await sync.readyForPlay()).toBe('ready');
        expect(state.profile.quizCompletedAt).toBeUndefined();
        expect(state.roster).toHaveLength(0);
    });

    it.each([
        ['offline', (): PmdApiReply => 'offline'],
        ['a 503', (): PmdApiReply => ({ status: 503, body: { message: 'down' } })],
    ])('no answer (%s) is unanswered, and the empty save stays as it was', async (_why, answer) => {
        signedIn = true;
        reply = answer;
        const sync = makeService();
        ready.resolve();
        expect(await sync.readyForPlay()).toBe('unanswered');
        expect(imported).toEqual([]);
        // Pressing Play again is the retry: one more pull, not a pile of them.
        reply = serveCloud;
        expect(await sync.readyForPlay()).toBe('ready');
        expect(state.profile.teamName).toBe('Team Mature');
    });

    it('tells a server that gave no answer from a save on this device that could not be read', async () => {
        const sync = makeService();
        signedIn = true;
        ready.resolve();
        reply = () => ({ status: 503, body: {} });
        expect(await sync.readyForPlay()).toBe('unanswered');
        expect(sync.serverAnswered()).toBe(false);

        // The cloud save came; the local one is what failed. Still undecided, and nothing imported over it.
        reply = serveCloud;
        vi.spyOn(TestBed.inject(SaveService), 'getProfile').mockRejectedValue(new DOMException('Unable to open database file on disk', 'UnknownError'));
        expect(await sync.readyForPlay()).toBe('unanswered');
        expect(sync.serverAnswered()).toBe(true);
        expect(imported).toEqual([]);

        // The next pull that gets no answer says so again.
        reply = () => ({ status: 503, body: {} });
        expect(await sync.readyForPlay()).toBe('unanswered');
        expect(sync.serverAnswered()).toBe(false);
    });

    it('a question about the save is asking, not ready', async () => {
        signedIn = true;
        // The account's own game with progress, never synced here, against a
        // newer cloud save with progress of its own: asked.
        state = blob({ teamName: 'Team Local', quiz: '2026-11-01T10:00:00.000Z', roster: 8, cleared: ['beach-cave'], money: 3000 });
        state = { ...state, profile: { ...state.profile, updatedAt: '2026-12-04T10:00:00.000Z' } } as PmdSaveBlob;
        cloud = { ...matureCloud(), savedAt: '2026-12-10T10:00:00.000Z' } as PmdSaveBlob;
        const sync = makeService();
        ready.resolve();
        expect(await sync.readyForPlay()).toBe('asking');
        expect(sync.conflict()).not.toBeNull();
    });

    describe('a restore that lands while the game is past the title reloads into it', () => {
        it('during the quiz (Play offline, then the network came back)', async () => {
            signedIn = true;
            reply = () => 'offline';
            const sync = makeService();
            ready.resolve();
            expect(await sync.readyForPlay()).toBe('unanswered');
            // The player chose Play offline: the quiz is running.
            enterScene(Scenes.PersonalityQuiz);
            state = midQuiz();

            reply = serveCloud;
            await sync.pushSnapshot();
            await settle();

            expect(state.profile.teamName).toBe('Team Mature');
            expect(reload).toHaveBeenCalledTimes(1);
            // Said after the reload, since the reload cuts the banner short.
            expect(takeRevisionNotice()).toBe(RESTORED_RELOAD_NOTICE);
            // Nothing is pushed from the page about to go: the scene can still write.
            expect(calls.filter(method => method === 'PUT')).toEqual([]);
            expect(await sync.pushSnapshot()).toBe(false);
            expect(calls.filter(method => method === 'PUT')).toEqual([]);
        });

        it('a guest who signs in from the quiz gets the account save in place of the run, never merged', async () => {
            makeService();
            ready.resolve();
            await settle();
            enterScene(Scenes.PersonalityQuiz);
            state = midQuiz();

            signedIn = true;
            sessions.next();
            await settle();

            // The whole cloud save, nothing of the half-done quiz.
            expect(imported).toHaveLength(1);
            expect(state).toEqual(matureCloud());
            expect(reload).toHaveBeenCalledTimes(1);
            expect(takeRevisionNotice()).toBe(RESTORED_RELOAD_NOTICE);
        });

        it('on the beach, after the quiz: the new game is put aside and its line survives the reload', async () => {
            const sync = makeService();
            ready.resolve();
            await settle();
            enterScene(Scenes.BeachIntro);
            state = blob({ teamName: 'Team Fresh', quiz: '2026-12-04T10:00:00.000Z', roster: 2, cleared: [] });

            signedIn = true;
            sessions.next();
            await settle();
            expect(sync.conflict()).toBeNull();

            expect(state.profile.teamName).toBe('Team Mature');
            expect(reload).toHaveBeenCalledTimes(1);
            expect(takeRevisionNotice()).toBe(FRESH_SET_ASIDE_NOTICE);
        });

        it('not at the title: the restore lands before Play reads anything', async () => {
            const sync = makeService();
            enterScene(Scenes.MainMenu);
            ready.resolve();
            await settle();
            signedIn = true;
            sessions.next();
            expect(await sync.readyForPlay()).toBe('ready');
            expect(state.profile.teamName).toBe('Team Mature');
            expect(reload).not.toHaveBeenCalled();
            expect(takeRevisionNotice()).toBeNull();
        });

        it('not when the pass restored nothing (in the square, the cloud save in sync)', async () => {
            signedIn = true;
            cloud = null;
            state = blob({ teamName: 'Team Local', quiz: '2026-11-01T10:00:00.000Z', roster: 8, cleared: ['beach-cave'], money: 3000 });
            const sync = makeService();
            enterScene(Scenes.HubWorld);
            ready.resolve();
            expect(await sync.readyForPlay()).toBe('ready');
            expect(imported).toEqual([]);
            expect(reload).not.toHaveBeenCalled();
        });
    });
});
