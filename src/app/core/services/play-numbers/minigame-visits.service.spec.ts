import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { PLAY_NUMBERS_LIMITS, PlayMinigameMessageSchema } from '@singularity/pmd-contracts';
import { NEVER } from 'rxjs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { answerPmdRequest } from '../../../../testing/pmd-api-testing';
import { HttpTestingController } from '@angular/common/http/testing';
import { Scenes } from '../../../shared/enums/scenes';
import { ONLINE_FEATURES } from '../../../shared/lib/http/online-features';
import { PmdAuthService } from '../auth/pmd-auth.service';
import { PlaytimeService } from '../playtime/playtime.service';
import { SceneService } from '../scene/scene.service';
import { RUN_IN_PLAY } from '../sync/run-in-play';
import { MINIGAME_VISITS } from './minigame-visits';
import { provideMinigameVisits } from './minigame-visits.service';
import { PlayDataSharingService } from './play-data-sharing.service';
import { PLAY_NUMBERS_KEY, readPlayNumbers } from './play-numbers-state';
import { PlayNumbersService } from './play-numbers.service';

/** The visits and the player numbers together, as the app has them. */
function page({ online = true, user = null as { id: number } | null, scene = Scenes.HubWorld } = {}) {
    TestBed.resetTestingModule();
    const sessionSeconds = signal(500);
    const account = signal(user);
    TestBed.configureTestingModule({
        providers: [
            provideMinigameVisits(),
            { provide: ONLINE_FEATURES, useValue: online },
            { provide: PlaytimeService, useValue: { sessionSeconds } },
            { provide: RUN_IN_PLAY, useValue: { inPlay: () => false } },
            { provide: PmdAuthService, useValue: {
                status: () => (account() ? 'signed-in' : 'signed-out'), user: account, sessionStarted$: NEVER,
                accountId: () => account()?.id ?? null,
                renewSession: () => Promise.resolve(false),
            } },
        ],
    });
    TestBed.inject(PlayNumbersService).start();
    TestBed.inject(SceneService).setCurrentScene({ scene: { key: scene } } as never);
    TestBed.tick();
    const http = TestBed.inject(HttpTestingController);
    return {
        visits: TestBed.inject(MINIGAME_VISITS),
        sharing: TestBed.inject(PlayDataSharingService),
        signOut: () => account.set(null),
        play: (seconds: number) => {
            vi.advanceTimersByTime(seconds * 1000);
            sessionSeconds.update(total => total + seconds);
        },
        credit: (seconds: number) => sessionSeconds.update(total => total + seconds),
        /** The visits in the requests on their way, each held to the contract. */
        sent: async () => {
            await vi.advanceTimersByTimeAsync(0);
            const requests = http.match({ method: 'POST', url: '/api/pmd/play-numbers' });
            const messages = requests.flatMap(({ request }) => (request.body as { messages: unknown[] }).messages);
            for (const request of requests) answerPmdRequest(request, { status: 204, body: null });
            await vi.advanceTimersByTimeAsync(0);
            return messages.map(message => PlayMinigameMessageSchema.strict().parse(message));
        },
    };
}

/** What waits on the device, less the ids. */
const waiting = () => readPlayNumbers().waiting.map(({ account, message }) => ({ account, ...message, id: undefined }));

describe('MinigameVisitsService', () => {
    beforeEach(() => {
        vi.useFakeTimers();
        vi.setSystemTime(new Date('2026-12-29T18:00:00Z'));
        localStorage.clear();
    });

    afterEach(() => {
        TestBed.resetTestingModule();
        vi.useRealTimers();
    });

    it('sends one message for the visit, whatever its rounds, and nothing in it says whose it is', async () => {
        const at = page({ user: { id: 41 } });
        const visit = at.visits.open('gummi-drop');
        for (const result of ['won', 'lost', 'won'] as const) {
            visit.roundStarted(2);
            at.play(60);
            visit.roundEnded(result, 3);
        }
        expect(localStorage.getItem(PLAY_NUMBERS_KEY)).toBeNull();
        visit.close();
        expect(await at.sent()).toEqual([{
            id: expect.any(String), ago: 0, game: 'gummi-drop', end: 'won', rounds: 3, players: 3, sec: 180, nth: 1,
        }]);
        expect(readPlayNumbers().waiting).toEqual([]);
    });

    it.each([
        ['more won than lost', ['won', 'lost', 'won'], 'won'],
        ['more lost than won', ['drawn', 'lost'], 'lost'],
        ['as many of each', ['won', 'lost'], 'drawn'],
        ['only draws', ['drawn', 'done'], 'drawn'],
        ['no winner in any', ['done', 'done'], 'done'],
    ] as const)('%s', (_, results, end) => {
        const visit = page({ scene: Scenes.Dungeon }).visits.open('rock-paper-scissors');
        for (const result of results) {
            visit.roundStarted();
            visit.roundEnded(result);
        }
        visit.close();
        expect(waiting()).toMatchObject([{ end, rounds: results.length }]);
    });

    it('a round under way at the close leaves it, and the rounds before it still count', () => {
        const visit = page({ scene: Scenes.Dungeon }).visits.open('chess');
        visit.roundStarted();
        visit.roundEnded('won');
        visit.roundStarted();
        visit.roundStarted();
        visit.close();
        expect(waiting()).toMatchObject([{ end: 'left', rounds: 1 }]);
    });

    it('is no visit with no round, with one called off, or once it is closed', () => {
        const at = page({ scene: Scenes.Dungeon });
        at.visits.open('chess').close();
        const calledOff = at.visits.open('sparring');
        calledOff.roundStarted();
        calledOff.roundCalledOff();
        calledOff.roundEnded('won');
        calledOff.close();
        calledOff.roundStarted();
        calledOff.close();
        expect(waiting()).toEqual([]);
    });

    it('waits in a dungeon, where a spar ends, and says which one of the day it is, by game', () => {
        const at = page({ scene: Scenes.Dungeon });
        for (const game of ['sparring', 'sparring', 'fishing'] as const) {
            const visit = at.visits.open(game);
            visit.roundStarted();
            visit.close();
        }
        expect(waiting().map(message => 'game' in message && [message.game, message.nth])).toEqual([['sparring', 1], ['sparring', 2], ['fishing', 1]]);
    });

    it('is a guest\'s or an account\'s by who was signed in when it began', () => {
        const at = page({ user: { id: 41 }, scene: Scenes.Dungeon });
        const visit = at.visits.open('fishing');
        visit.roundStarted();
        at.signOut();
        visit.close();
        const guests = at.visits.open('fishing');
        guests.roundStarted();
        guests.close();
        expect(waiting()).toMatchObject([{ account: 41 }, { account: null, guest: true }]);
        expect(waiting()[0]).not.toHaveProperty('guest');
    });

    it('counts no time from before it, and holds each number to the message\'s limits', () => {
        const at = page({ scene: Scenes.Dungeon });
        const visit = at.visits.open('blackjack');
        at.credit(90);
        for (let round = 0; round <= PLAY_NUMBERS_LIMITS.maxRounds; round++) {
            visit.roundStarted(99);
            visit.roundEnded('done', 0);
        }
        visit.close();
        expect(waiting()).toMatchObject([{ sec: 0, rounds: PLAY_NUMBERS_LIMITS.maxRounds, players: PLAY_NUMBERS_LIMITS.maxPlayers }]);
    });

    it('a page that goes away closes it, once', () => {
        const at = page({ scene: Scenes.Dungeon });
        const visit = at.visits.open('cafe-shift');
        visit.roundStarted();
        window.dispatchEvent(new Event('pagehide'));
        visit.close();
        expect(waiting()).toMatchObject([{ game: 'cafe-shift', end: 'left' }]);
    });

    it('keeps fifty at most, the newest', () => {
        const at = page({ scene: Scenes.Dungeon });
        for (let n = 0; n < 60; n++) {
            const visit = at.visits.open('coin-toss');
            visit.roundStarted();
            visit.close();
        }
        expect(waiting()).toHaveLength(PLAY_NUMBERS_LIMITS.maxWaiting);
        expect(waiting().at(-1)).toMatchObject({ nth: 60 });
    });

    it('with Share play data off it notes nothing, and one under way is forgotten for good', async () => {
        const at = page();
        const visit = at.visits.open('colosseum');
        visit.roundStarted();
        at.sharing.setSharing(false);
        TestBed.tick();
        const off = at.visits.open('colosseum');
        off.roundStarted();
        at.sharing.setSharing(true);
        visit.close();
        off.close();
        expect(await at.sent()).toEqual([]);
        expect(waiting()).toEqual([]);
    });

    it('a build with no server notes nothing', () => {
        const visit = page({ online: false }).visits.open('chess');
        visit.roundStarted();
        visit.close();
        expect(localStorage.getItem(PLAY_NUMBERS_KEY)).toBeNull();
    });
});
