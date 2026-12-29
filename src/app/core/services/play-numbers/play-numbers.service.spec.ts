import { HttpTestingController, type TestRequest } from '@angular/common/http/testing';
import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { PLAY_NUMBERS_LIMITS, PlayRunMessageSchema, type PlayRunMessage } from '@singularity/pmd-contracts';
import { Subject } from 'rxjs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { answerPmdRequest, failPmdRequestOffline } from '../../../../testing/pmd-api-testing';
import { Scenes } from '../../../shared/enums/scenes';
import { ONLINE_FEATURES } from '../../../shared/lib/http/online-features';
import { PmdAuthService } from '../auth/pmd-auth.service';
import { PlaytimeService } from '../playtime/playtime.service';
import { SceneService } from '../scene/scene.service';
import { RUN_IN_PLAY } from '../sync/run-in-play';
import { PlayDataSharingService, SHARE_PLAY_DATA_KEY } from './play-data-sharing.service';
import { PLAY_NUMBERS_KEY, readPlayNumbers } from './play-numbers-state';
import { PlayNumbersService } from './play-numbers.service';
import type { RunStart } from './run-notes';

const URL = '/api/pmd/play-numbers';
const DAY_MS = 24 * 60 * 60 * 1000;

const RUN: RunStart = {
    runId: 'run-1', mode: 'expedition', dungeon: 'mt-thunder', seed: 77,
    floor: 1, boss: false, players: 1, team: 2, level: 9, first: true, resumed: false, bag: [],
};

/** One page of the game: a new one over the same storage is a reload. */
function page(options: { online?: boolean } = {}) {
    TestBed.resetTestingModule();
    const sessionSeconds = signal(0);
    const status = signal<'signed-in' | 'signed-out' | 'restoring'>('signed-out');
    const user = signal<{ id: number } | null>(null);
    const sessionStarted$ = new Subject<void>();
    let inPlay = false;
    TestBed.configureTestingModule({
        providers: [
            { provide: ONLINE_FEATURES, useValue: options.online ?? true },
            { provide: PlaytimeService, useValue: { sessionSeconds } },
            { provide: RUN_IN_PLAY, useValue: { inPlay: () => inPlay } },
            { provide: PmdAuthService, useValue: {
                status, user, sessionStarted$,
                accountId: () => user()?.id ?? null,
                renewSession: () => Promise.resolve(false),
            } },
        ],
    });
    const notes = TestBed.inject(PlayNumbersService);
    const http = TestBed.inject(HttpTestingController);
    const scenes = TestBed.inject(SceneService);
    notes.start();
    const goTo = (key: Scenes) => {
        scenes.setCurrentScene({ scene: { key } } as never);
        TestBed.tick();
    };
    const settle = () => vi.advanceTimersByTimeAsync(0);
    return {
        notes,
        http,
        settle,
        play: (seconds: number) => {
            vi.advanceTimersByTime(seconds * 1000);
            sessionSeconds.update(total => total + seconds);
        },
        credit: (seconds: number) => sessionSeconds.update(total => total + seconds),
        signIn: async (id: number) => {
            user.set({ id });
            status.set('signed-in');
            sessionStarted$.next();
            await settle();
        },
        signOut: () => {
            user.set(null);
            status.set('signed-out');
        },
        enter: (start: Partial<RunStart> = {}) => {
            inPlay = true;
            goTo(Scenes.Dungeon);
            notes.begin({ ...RUN, ...start });
        },
        town: async (key = Scenes.HubWorld) => {
            inPlay = false;
            goTo(key);
            await settle();
        },
        comeOnline: async () => {
            window.dispatchEvent(new Event('online'));
            await settle();
        },
        sent: (): TestRequest[] => http.match({ method: 'POST', url: URL }).filter(request => !request.cancelled),
        answer: async (request: TestRequest, code = 204) => {
            answerPmdRequest(request, { status: code, body: code === 204 ? null : {} });
            await settle();
        },
    };
}

type Page = ReturnType<typeof page>;

const messagesOf = (request: TestRequest): PlayRunMessage[] =>
    (request.request.body as { messages: unknown[] }).messages.map(message => PlayRunMessageSchema.strict().parse(message));

/** Everything the page sends now, each request answered 204. */
async function received(at: Page): Promise<PlayRunMessage[]> {
    const all: PlayRunMessage[] = [];
    for (let requests = at.sent(); requests.length > 0; requests = at.sent()) {
        for (const request of requests) {
            all.push(...messagesOf(request));
            await at.answer(request);
        }
    }
    return all;
}

describe('PlayNumbersService', () => {
    beforeEach(() => {
        vi.useFakeTimers();
        vi.setSystemTime(new Date('2026-12-29T18:00:00Z'));
        localStorage.clear();
    });

    afterEach(() => {
        vi.restoreAllMocks();
        TestBed.resetTestingModule();
        vi.useRealTimers();
    });

    describe('how a run ends', () => {
        it('cleared: the whole message, and nothing in it says whose it is', async () => {
            const at = page();
            await at.signIn(41);
            at.enter({ team: 3, level: 12 });
            at.play(300);
            at.notes.floorReached(2, false, 1);
            at.play(200);
            at.notes.floorReached(9, true, 1);
            at.play(100);
            at.notes.closed('clear', 9);
            vi.advanceTimersByTime(40_000);
            await at.town();
            const [message, ...rest] = await received(at);
            expect(rest).toEqual([]);
            expect(message).toEqual({
                id: expect.any(String), ago: 40, sec: 600, players: 1, nth: 1,
                mode: 'expedition', dungeon: 'mt-thunder', end: 'cleared', floor: 9, boss: true, team: 3, level: 12, first: true,
            });
            expect(readPlayNumbers()).toMatchObject({ open: [], waiting: [] });
        });

        it('done: left after finishing a request', async () => {
            const at = page();
            at.enter();
            at.notes.requestFinished();
            at.notes.closed('escape', 3);
            await at.town();
            expect(await received(at)).toMatchObject([{ end: 'done', floor: 3 }]);
        });

        it('done, too, when the request was finished before a Rest', async () => {
            const at = page();
            at.enter();
            at.notes.requestFinished();
            at.notes.closed(null, 3);
            await at.town();
            at.enter({ runId: 'run-2', resumed: true });
            at.notes.closed('escape', 4);
            await at.town();
            expect(await received(at)).toMatchObject([{ end: 'done' }]);
        });

        it('lost: a finished request does not make a faint a success', async () => {
            const at = page();
            at.enter();
            at.notes.requestFinished();
            at.notes.closed('defeat', 6);
            await at.town();
            expect(await received(at)).toMatchObject([{ end: 'lost', floor: 6 }]);
        });

        it('gave-up: an Escape Orb, and walking out of a run that closes as a defeat', async () => {
            const at = page();
            at.enter();
            at.notes.closed('escape', 2);
            at.enter({ runId: 'run-2', mode: 'dojo', dungeon: 'bidoof-gang', first: false });
            at.notes.walkedOut();
            at.notes.closed('defeat', 1);
            await at.town();
            expect(await received(at)).toMatchObject([
                { mode: 'expedition', end: 'gave-up' },
                { mode: 'dojo', dungeon: 'bidoof-gang', end: 'gave-up' },
            ]);
        });

        it('gave-up: a parked run ended from town', async () => {
            const at = page();
            at.enter();
            at.notes.closed(null, 4);
            await at.town();
            expect(at.sent()).toEqual([]);
            at.notes.endedFromTown('mt-thunder', 78);
            at.notes.endedFromTown('mt-thunder', 77);
            await at.settle();
            expect(await received(at)).toMatchObject([{ end: 'gave-up', floor: 4 }]);
        });

        it('left: not picked up for seven days, and it ended then', async () => {
            const at = page();
            at.enter();
            at.notes.floorReached(5, false, 1);
            at.notes.closed(null, 5);
            vi.advanceTimersByTime(7 * DAY_MS - 1);
            await at.town();
            expect(at.sent()).toEqual([]);
            vi.advanceTimersByTime(60_001);
            await at.town(Scenes.Plot);
            expect(await received(at)).toMatchObject([{ end: 'left', floor: 5, ago: 60 }]);
        });
    });

    describe('what dealt the last hit', () => {
        const BLOW = { source: 'Zapdos', move: 'Thunder Shock' };

        it('is said of a lost run only', async () => {
            const at = page();
            at.enter();
            at.notes.closed('defeat', 6, BLOW);
            at.enter({ runId: 'run-2' });
            at.notes.closed('escape', 2, BLOW);
            at.enter({ runId: 'run-3' });
            at.notes.walkedOut();
            at.notes.closed('defeat', 3, BLOW);
            at.enter({ runId: 'run-4' });
            at.notes.closed('defeat', 4, null);
            await at.town();
            const messages = await received(at);
            expect(messages.map(({ end, hit }) => [end, hit])).toEqual([
                ['lost', ['Zapdos', 'Thunder Shock']], ['gave-up', undefined], ['gave-up', undefined], ['lost', undefined],
            ]);
        });

        it('is the blow said before the close when the close names none, for that close only', async () => {
            const at = page();
            at.enter();
            at.notes.felledBy(BLOW);
            at.notes.closed('defeat', 6, null);
            at.enter({ runId: 'run-2' });
            at.notes.closed('defeat', 6, null);
            await at.town();
            expect((await received(at)).map(({ hit }) => hit)).toEqual([['Zapdos', 'Thunder Shock'], undefined]);
        });

        it('is forgotten when a revive takes the loss back', async () => {
            const at = page();
            at.enter();
            at.notes.closed('defeat', 6, BLOW);
            at.notes.reopened();
            at.notes.closed('defeat', 7, { source: 'wind' });
            await at.town();
            expect(await received(at)).toMatchObject([{ floor: 7, hit: ['wind'] }]);
        });

        it('a dex that cannot be read loses the number, and the run still closes', async () => {
            const at = page();
            at.enter();
            const unreadable = { get source(): string { throw new Error('no dex'); } };
            expect(() => at.notes.closed('defeat', 6, unreadable)).not.toThrow();
        });
    });

    describe('common items', () => {
        const items = async (at: Page) => (await received(at)).map(message => message.items);

        it('carried in and used, the 24 only, and only those that were either', async () => {
            const at = page();
            at.enter({ bag: [{ itemKey: 'oran_berry', count: 5 }, { itemKey: 'oran_berry', count: 3 }, { itemKey: 'apple_red', count: 1 }, { itemKey: 'stick', count: 9 }] });
            for (let use = 0; use < 6; use++) at.notes.itemUsed('oran_berry');
            at.notes.itemUsed('stick');
            at.notes.itemUsed('blast_seed');
            at.notes.itemUsed('warp_seed');
            at.notes.itemReturned('warp_seed');
            at.notes.itemReturned('sleep_seed');
            at.notes.closed('clear', 9);
            await at.town();
            expect(await items(at)).toEqual([{ oran_berry: [8, 6], apple_red: [1, 0], blast_seed: [0, 1] }]);
        });

        it('a run with none says nothing of them', async () => {
            const at = page();
            at.enter({ bag: [{ itemKey: 'stick', count: 9 }] });
            at.notes.closed('clear', 9);
            await at.town();
            expect(await items(at)).toEqual([undefined]);
        });

        it('a use reads and writes no storage; the next floor keeps it', () => {
            const at = page();
            at.enter();
            const write = vi.spyOn(Storage.prototype, 'setItem');
            const read = vi.spyOn(Storage.prototype, 'getItem');
            at.notes.itemUsed('oran_berry');
            at.notes.itemUsed('oran_berry');
            at.notes.itemReturned('oran_berry');
            expect(write).not.toHaveBeenCalled();
            expect(read).not.toHaveBeenCalled();
            expect(readPlayNumbers().open).toMatchObject([{ used: {} }]);
            at.notes.floorReached(2, false, 1);
            expect(readPlayNumbers().open).toMatchObject([{ used: { oran_berry: 1 } }]);
        });

        it('a Rest keeps what was carried in at the start, and the uses go on', async () => {
            const first = page();
            first.enter({ bag: [{ itemKey: 'oran_berry', count: 4 }] });
            first.notes.itemUsed('oran_berry');
            first.notes.closed(null, 3);
            await first.town();
            const later = page();
            later.enter({ runId: 'run-2', resumed: true, bag: [{ itemKey: 'oran_berry', count: 9 }] });
            later.notes.itemUsed('oran_berry');
            later.notes.closed('clear', 9);
            await later.town();
            expect(await items(later)).toEqual([{ oran_berry: [4, 2] }]);
        });

        it('counts nothing outside a run, and nothing after its end', async () => {
            const at = page();
            at.notes.itemUsed('oran_berry');
            at.enter();
            at.notes.closed('clear', 9);
            at.notes.itemUsed('oran_berry');
            await at.town();
            expect(await items(at)).toEqual([undefined]);
        });

        it('a count past the message\'s limit is held to it', async () => {
            const at = page();
            at.enter({ bag: [{ itemKey: 'gravelerock', count: 5000 }] });
            at.notes.closed('clear', 9);
            await at.town();
            expect(await items(at)).toEqual([{ gravelerock: [PLAY_NUMBERS_LIMITS.maxItemCount, 0] }]);
        });

        it('a note from before they were kept still goes', async () => {
            const at = page();
            at.enter();
            at.notes.closed(null, 3);
            const state = JSON.parse(localStorage.getItem(PLAY_NUMBERS_KEY)!) as { open: Record<string, unknown>[] };
            for (const note of state.open) for (const added of ['carried', 'used', 'hit']) delete note[added];
            localStorage.setItem(PLAY_NUMBERS_KEY, JSON.stringify(state));
            const later = page();
            later.enter({ runId: 'run-2', resumed: true });
            later.notes.itemUsed('oran_berry');
            later.notes.closed('clear', 9);
            await later.town();
            const messages = await received(later);
            expect(messages).toMatchObject([{ end: 'cleared', items: { oran_berry: [0, 1] } }]);
            expect(messages[0]).not.toHaveProperty('again');
        });
    });

    describe('one run, more than one sitting', () => {
        it('a Rest ends nothing: the run picked up later is the same run', async () => {
            const first = page();
            first.enter();
            first.play(120);
            first.notes.closed(null, 3);
            await first.town();
            expect(first.sent()).toEqual([]);

            const later = page();
            await later.town(Scenes.Title);
            expect(later.sent()).toEqual([]);
            later.enter({ runId: 'run-2', floor: 3, team: 4, first: false, resumed: true });
            later.play(30);
            later.notes.closed('clear', 9);
            await later.town();
            const messages = await received(later);
            expect(messages).toMatchObject([{ end: 'cleared', sec: 150, team: 2, first: true }]);
            expect(messages[0]).not.toHaveProperty('again');
        });

        it('a Rest is found by its own dungeon, seed and slot only', async () => {
            const at = page();
            at.enter();
            at.notes.closed(null, 3);
            at.enter({ runId: 'run-2', seed: 78, resumed: true });
            at.notes.closed('clear', 9);
            await at.town();
            expect(await received(at)).toMatchObject([{ end: 'cleared', again: true }]);
            expect(readPlayNumbers().open).toHaveLength(1);
        });

        it('a loss is counted at once when an SOS is posted, and the rescued run again', async () => {
            const at = page();
            at.enter();
            at.notes.closed('defeat', 6);
            await at.town();
            expect(await received(at)).toMatchObject([{ end: 'lost', nth: 1 }]);
            at.enter({ runId: 'run-2', floor: 6, resumed: true });
            at.notes.closed('clear', 9);
            await at.town();
            expect(await received(at)).toMatchObject([{ end: 'cleared', again: true, nth: 2 }]);
        });

        it('a run picked up after it was left counts again', async () => {
            const at = page();
            at.enter();
            at.notes.closed(null, 3);
            vi.advanceTimersByTime(8 * DAY_MS);
            at.enter({ runId: 'run-2', resumed: true });
            at.notes.closed('clear', 9);
            await at.town();
            expect(await received(at)).toMatchObject([{ end: 'left' }, { end: 'cleared', again: true }]);
        });

        it('a revive after the loss takes it back', async () => {
            const at = page();
            at.enter({ players: 3 });
            at.play(60);
            at.notes.closed('defeat', 6);
            at.notes.reopened();
            at.play(60);
            at.notes.floorReached(7, false, 2);
            at.notes.closed('clear', 9);
            await at.town();
            const messages = await received(at);
            expect(messages).toMatchObject([{ end: 'cleared', sec: 120, players: 3 }]);
            expect(messages[0]).not.toHaveProperty('again');
        });

        it('a crash still knows its floor: resumed it goes on, left alone it is left', async () => {
            const crashed = page();
            crashed.enter();
            crashed.play(90);
            crashed.notes.floorReached(4, false, 1);

            const resumed = page();
            await resumed.town(Scenes.Title);
            expect(resumed.sent()).toEqual([]);
            resumed.enter({ runId: 'run-2', floor: 4, resumed: true });
            resumed.notes.floorReached(5, false, 1);

            const again = page();
            vi.advanceTimersByTime(7 * DAY_MS + 1000);
            await again.town();
            expect(await received(again)).toMatchObject([{ end: 'left', floor: 5, sec: 90 }]);
        });

        it('counts no time from before the run, which the first input in it is credited with', async () => {
            const at = page();
            at.enter();
            at.credit(90);
            at.play(20);
            at.notes.floorReached(2, false, 1);
            at.play(10);
            at.notes.closed('escape', 2);
            await at.town();
            expect(await received(at)).toMatchObject([{ sec: 30 }]);
        });

        it('the same floor built twice is one run', async () => {
            const at = page();
            at.enter();
            at.notes.begin(RUN);
            at.notes.closed('escape', 1);
            await at.town();
            expect(await received(at)).toHaveLength(1);
        });

        it('counts this device\'s runs of one dungeon by the game day', async () => {
            const at = page();
            const run = (runId: string, dungeon = 'mt-thunder') => {
                at.enter({ runId, dungeon });
                at.notes.closed('escape', 1);
            };
            run('a');
            run('b');
            run('c', 'tiny-woods');
            await at.town();
            expect((await received(at)).map(({ dungeon, nth }) => [dungeon, nth])).toEqual([
                ['mt-thunder', 1], ['mt-thunder', 2], ['tiny-woods', 1],
            ]);
            vi.advanceTimersByTime(DAY_MS);
            run('d');
            await at.town();
            expect(await received(at)).toMatchObject([{ nth: 1 }]);
        });
    });

    describe('rule 1: nothing is sent and no storage is written during a turn', () => {
        it('a finished request is memory only, and no trigger sends from a dungeon', async () => {
            const at = page();
            at.enter();
            at.notes.closed('escape', 1);
            at.enter({ runId: 'run-2' });
            const write = vi.spyOn(Storage.prototype, 'setItem');
            const read = vi.spyOn(Storage.prototype, 'getItem');
            at.notes.requestFinished();
            expect(read).not.toHaveBeenCalled();
            await at.comeOnline();
            await at.signIn(41);
            expect(write).not.toHaveBeenCalled();
            expect(at.sent()).toEqual([]);
        });
    });

    describe('rule 2: nothing waits for it', () => {
        it('a request with no answer holds up neither the scenes nor the next run', async () => {
            const at = page();
            at.enter();
            at.notes.closed('escape', 1);
            await at.town();
            const [held] = at.sent();
            expect(held).toBeDefined();
            await at.town(Scenes.Plot);
            at.enter({ runId: 'run-2' });
            expect(at.notes.closed('clear', 9)).toBeUndefined();
            expect(readPlayNumbers().open).toMatchObject([{ end: 'cleared' }]);
            await at.answer(held);
            expect(at.sent()).toEqual([]);
        });
    });

    it('rule 3: it writes one key of its own', async () => {
        const at = page();
        const write = vi.spyOn(Storage.prototype, 'setItem');
        at.enter();
        at.notes.floorReached(2, false, 1);
        at.notes.closed('clear', 9);
        await at.town();
        await received(at);
        expect(new Set(write.mock.calls.map(([key]) => key))).toEqual(new Set([PLAY_NUMBERS_KEY]));
    });

    describe('rule 4: a storage or an error loses the number and nothing else', () => {
        const wholeRun = async (at: Page) => {
            at.enter();
            at.notes.floorReached(2, false, 1);
            at.notes.requestFinished();
            at.notes.closed('defeat', 2);
            at.notes.reopened();
            at.notes.closed('clear', 9);
            at.notes.endedFromTown('mt-thunder', 77);
            await at.town();
        };

        it('full', async () => {
            const at = page();
            vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw new DOMException('full', 'QuotaExceededError'); });
            await expect(wholeRun(at)).resolves.toBeUndefined();
            expect(at.sent()).toEqual([]);
        });

        it('blocked', async () => {
            const at = page();
            vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => { throw new DOMException('no', 'SecurityError'); });
            await expect(wholeRun(at)).resolves.toBeUndefined();
            expect(at.sent()).toEqual([]);
        });

        it('unreadable', async () => {
            localStorage.setItem(PLAY_NUMBERS_KEY, '{"open":[7,{"id":1}],"waiting":[{"account":null,"endedAt":1766000000000,"message":{}}],"counts":[]');
            await wholeRun(page());
            localStorage.setItem(PLAY_NUMBERS_KEY, JSON.stringify({ open: [7, { id: 1 }], waiting: [{ account: 'x' }, null], counts: { today: 3 } }));
            const at = page();
            await wholeRun(at);
            expect(await received(at)).toMatchObject([{ end: 'cleared' }]);
        });

        it('an error of its own', async () => {
            const at = page();
            vi.spyOn(crypto, 'randomUUID').mockImplementation(() => { throw new Error('no crypto here'); });
            await expect(wholeRun(at)).resolves.toBeUndefined();
            expect(at.sent()).toEqual([]);
        });

        it('a storage that keeps what it was told to drop does not send it for ever', async () => {
            const at = page();
            at.enter();
            at.notes.closed('escape', 1);
            await at.town();
            vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw new DOMException('full', 'QuotaExceededError'); });
            expect(await received(at)).toHaveLength(1);
            await at.town(Scenes.Plot);
            expect(at.sent()).toEqual([]);
        });
    });

    describe('rule 5: a run belongs to whoever was signed in', () => {
        it('waits while nobody is, and goes when that account is back', async () => {
            const at = page();
            await at.signIn(41);
            at.enter();
            at.notes.closed('clear', 9);
            at.signOut();
            await at.town();
            expect(at.sent()).toEqual([]);
            await at.signIn(41);
            const messages = await received(at);
            expect(messages).toHaveLength(1);
            expect(messages[0]).not.toHaveProperty('guest');
        });

        it('is deleted when another account signs in, its open notes too', async () => {
            const at = page();
            await at.signIn(41);
            at.enter();
            at.notes.closed('clear', 9);
            at.enter({ runId: 'run-2', dungeon: 'tiny-woods' });
            at.notes.closed(null, 2);
            await at.signIn(42);
            await at.town();
            expect(at.sent()).toEqual([]);
            expect(readPlayNumbers()).toMatchObject({ open: [], waiting: [] });
        });

        it('a guest\'s goes in a request of its own, whoever is signed in, and a refusal of one holds back neither', async () => {
            const at = page();
            at.enter();
            at.notes.closed('clear', 9);
            await at.signIn(41);
            at.enter({ runId: 'run-2', dungeon: 'tiny-woods' });
            at.notes.closed('defeat', 2);
            await at.town();
            const [guests, ...none] = at.sent();
            expect(none).toEqual([]);
            expect(messagesOf(guests)).toMatchObject([{ dungeon: 'mt-thunder', guest: true }]);
            await at.answer(guests, 503);
            const [own] = at.sent();
            expect(messagesOf(own)).toMatchObject([{ dungeon: 'tiny-woods' }]);
            expect(messagesOf(own)[0]).not.toHaveProperty('guest');
            await at.answer(own);
            expect(readPlayNumbers().waiting).toMatchObject([{ account: null }]);
        });
    });

    describe('rule 6: no retry loop', () => {
        it.each([401, 404, 500, 503])('keeps the message on a %i until the next visit to town, under the same id', async code => {
            const at = page();
            at.enter();
            at.notes.closed('escape', 1);
            await at.town();
            const [first] = at.sent();
            const [{ id }] = messagesOf(first);
            await at.answer(first, code);
            await vi.advanceTimersByTimeAsync(60 * 60 * 1000);
            expect(at.sent()).toEqual([]);
            await at.town(Scenes.Plot);
            expect(await received(at)).toMatchObject([{ id, ago: 3600 }]);
        });

        it('tries again when the browser is back online, and when the game opens', async () => {
            const at = page();
            at.enter();
            at.notes.closed('escape', 1);
            await at.town();
            failPmdRequestOffline(at.sent()[0]);
            await at.settle();
            expect(at.sent()).toEqual([]);
            await at.comeOnline();
            failPmdRequestOffline(at.sent()[0]);
            await at.settle();
            const later = page();
            expect(later.sent()).toEqual([]);
            await later.town(Scenes.Title);
            expect(await received(later)).toHaveLength(1);
        });

        it('drops what the server says it can never read', async () => {
            const at = page();
            at.enter();
            at.notes.closed('escape', 1);
            await at.town();
            await at.answer(at.sent()[0], 400);
            expect(readPlayNumbers().waiting).toEqual([]);
        });

        it('sends ten at a time, oldest first, and stops at the first refusal', async () => {
            const at = page();
            for (let run = 0; run < 25; run++) {
                at.enter({ runId: `run-${run}`, floor: 1 });
                at.notes.closed('escape', run + 1);
                vi.advanceTimersByTime(1000);
            }
            await at.town();
            const [first] = at.sent();
            expect(messagesOf(first).map(({ floor }) => floor)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
            await at.answer(first);
            const [second] = at.sent();
            await at.answer(second, 503);
            expect(at.sent()).toEqual([]);
            expect(readPlayNumbers().waiting).toHaveLength(15);
        });

        it('keeps fifty at most, the newest, and none for longer than seven days', async () => {
            const at = page();
            for (let run = 0; run < 60; run++) {
                at.enter({ runId: `run-${run}` });
                at.notes.closed('escape', run + 1);
                vi.advanceTimersByTime(1000);
            }
            await at.town();
            const { waiting } = readPlayNumbers();
            expect(waiting).toHaveLength(PLAY_NUMBERS_LIMITS.maxWaiting);
            expect(waiting[0].message).toMatchObject({ floor: 11 });
            expect(localStorage.getItem(PLAY_NUMBERS_KEY)!.length).toBeLessThan(20_000);
            failPmdRequestOffline(at.sent()[0]);
            vi.advanceTimersByTime(7 * DAY_MS + 60_000);
            await at.town(Scenes.Plot);
            expect(at.sent()).toEqual([]);
            expect(readPlayNumbers().waiting).toEqual([]);
        });
    });

    it('rule 7: a build with no server notes and sends nothing', async () => {
        const at = page({ online: false });
        at.enter();
        at.notes.closed('clear', 9);
        await at.town();
        expect(at.sent()).toEqual([]);
        expect(localStorage.getItem(PLAY_NUMBERS_KEY)).toBeNull();
    });

    describe('Share play data', () => {
        const share = (on: boolean) => TestBed.inject(PlayDataSharingService).setSharing(on);

        it('off deletes what waits, calls back what is on its way and notes nothing more', async () => {
            const at = page();
            at.enter();
            at.notes.closed('escape', 1);
            await at.town();
            const [request] = at.sent();
            share(false);
            TestBed.tick();
            await at.settle();
            expect(request.cancelled).toBe(true);
            expect(localStorage.getItem(PLAY_NUMBERS_KEY)).toBeNull();
            at.enter({ runId: 'run-2' });
            at.notes.closed('clear', 9);
            await at.town();
            expect(at.sent()).toEqual([]);
            expect(localStorage.getItem(PLAY_NUMBERS_KEY)).toBeNull();
        });

        it('off and on again in the middle of a run forgets that run', async () => {
            const at = page();
            at.enter();
            share(false);
            share(true);
            at.notes.floorReached(2, false, 1);
            at.notes.closed('clear', 9);
            await at.town();
            expect(at.sent()).toEqual([]);
            expect(readPlayNumbers()).toEqual({ open: [], waiting: [], counts: {} });
        });

        it('is on until turned off, remembered, and follows another tab', () => {
            page();
            expect(TestBed.inject(PlayDataSharingService).sharing()).toBe(true);
            share(false);
            page();
            const sharing = TestBed.inject(PlayDataSharingService);
            expect(sharing.sharing()).toBe(false);
            localStorage.setItem(SHARE_PLAY_DATA_KEY, 'on');
            window.dispatchEvent(new StorageEvent('storage', { key: SHARE_PLAY_DATA_KEY }));
            expect(sharing.sharing()).toBe(true);
        });

        it('starts off where the browser asks not to be tracked, and the player\'s own choice wins', () => {
            Object.defineProperty(navigator, 'globalPrivacyControl', { configurable: true, value: true });
            try {
                page();
                expect(TestBed.inject(PlayDataSharingService).sharing()).toBe(false);
                share(true);
                page();
                expect(TestBed.inject(PlayDataSharingService).sharing()).toBe(true);
            } finally {
                delete (navigator as { globalPrivacyControl?: boolean }).globalPrivacyControl;
            }
        });
    });
});
