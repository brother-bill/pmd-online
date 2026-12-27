import { signal } from '@angular/core';
import { HttpTestingController } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { FRIEND_BOARD_ERRORS, ONLINE_STANDING_ERRORS, type FriendBoardResponse } from '@singularity/pmd-contracts';
import { startPmdApiServer, type PmdApiAnswer } from '../../../../testing/pmd-api-testing';
import { PmdAuthService } from '../../../core/services/auth/pmd-auth.service';
import type { PmdProfile } from '../../../core/services/database/database.service';
import { StoryDevStateService } from '../../../core/services/dev-state/story-dev-state.service';
import { SaveService } from '../../../core/services/save/save.service';
import { SavePushedEvents } from '../../../core/services/sync/save-pushed';
import { SyncService } from '../../../core/services/sync/sync.service';
import { BALANCE } from '../../../shared/config/balance.config';
import { ONLINE_FEATURES } from '../../../shared/lib/http/online-features';
import { COLOSSEUM_DAILY_KEY, readDailyRecord, writeDailyRecord, type DailyRecord, type DailyResult } from '../lib/colosseum-daily';
import { ColosseumDailyBoardService } from './colosseum-daily-board.service';

/**
 * Sending the Daily Card's result (doc 64 §16.7.7) over a profile in memory
 * and a small api-time: once, after a landed save push and never before one,
 * again after no answer or a hold, and never for a guest or another account.
 */

const DAY = '2026-12-22';
const RESULT: DailyResult = { dayKey: DAY, code: 'C661', outcomes: ['W', 'W', 'L', 'W', 'W', 'W'], end: 'champion', paid: 4700 };
const BODY = { code: 'C661', outcomes: RESULT.outcomes, end: 'champion', paid: 4700 };
const PUT = `/api/pmd/friend-boards/colosseum-daily/${DAY}`;

const counted: PmdApiAnswer = { body: { counted: true, result: BODY } };
const other: PmdApiAnswer = { body: { counted: false, result: { ...BODY, paid: 1500 } } };
const held = (code: string): PmdApiAnswer => ({ status: 403, body: { code, message: 'a sentence for a log' } });

let stop: (() => void) | null = null;

function setup(opts: { record?: DailyRecord; online?: boolean } = {}) {
    let profile = {
        money: 5, updatedAt: 'played', settings: { kept: 'yes', [COLOSSEUM_DAILY_KEY]: writeDailyRecord(opts.record ?? { day: RESULT, best: RESULT }) },
    } as unknown as PmdProfile;
    const housekeeping: (boolean | undefined)[] = [];
    const signedIn = signal(true);
    const version = signal(1);
    const devActive = signal(false);
    const markDirty = vi.fn();
    const pushSnapshot = vi.fn(async () => {
        TestBed.inject(SavePushedEvents).emit();
        return true;
    });
    TestBed.configureTestingModule({
        providers: [
            {
                provide: SaveService,
                useValue: {
                    findProfile: async () => profile,
                    mutateProfile: async (fn: (p: PmdProfile) => { patch: Partial<PmdProfile>; result: unknown }, options?: { housekeeping?: boolean }) => {
                        const { patch, result } = fn(profile);
                        if (Object.keys(patch).length > 0) housekeeping.push(options?.housekeeping);
                        profile = { ...profile, ...patch };
                        return result;
                    },
                },
            },
            { provide: SyncService, useValue: { markDirty, pushSnapshot } },
            { provide: ONLINE_FEATURES, useValue: opts.online ?? true },
            { provide: StoryDevStateService, useValue: { active: devActive } },
            {
                provide: PmdAuthService,
                useValue: { isSignedIn: signedIn, get accountVersion() { return version(); }, renewSession: async () => false },
            },
        ],
    });
    const service = TestBed.inject(ColosseumDailyBoardService);
    service.start();
    const answers: (PmdApiAnswer | 'offline')[] = [];
    const log: { method: string; urlWithParams: string; body: unknown }[] = [];
    /** Set by a case that has something happen while a request is out. */
    const during = { run: () => undefined as void };
    stop?.();
    stop = startPmdApiServer(TestBed.inject(HttpTestingController), () => {
        during.run();
        return answers.shift() ?? 'offline';
    }, log as never).stop;
    return {
        service, answers, log, during, signedIn, version, devActive, markDirty, pushSnapshot, housekeeping,
        record: () => readDailyRecord(profile.settings),
        profile: () => profile,
        setRecord: (record: DailyRecord) => {
            profile = { ...profile, settings: { ...profile.settings, [COLOSSEUM_DAILY_KEY]: writeDailyRecord(record) } };
        },
        /** A save push lands, and what it sets off is over. */
        pushLands: async () => {
            TestBed.inject(SavePushedEvents).emit();
            await service.flush();
        },
    };
}

afterEach(() => {
    stop?.();
    stop = null;
    TestBed.resetTestingModule();
    vi.useRealTimers();
});

describe('ColosseumDailyBoardService: sending', () => {
    it('sends a finished day after a landed save push, once, and keeps the answer without marking the save dirty', async () => {
        const h = setup();
        const heard: DailyRecord[] = [];
        h.service.onRecord(record => heard.push(record));
        expect(h.service.standing(RESULT)).toBe('waiting');
        h.answers.push(counted);
        await h.pushLands();
        expect(h.log.map(r => [r.method, r.urlWithParams, r.body])).toEqual([['PUT', PUT, BODY]]);
        expect(h.record()).toEqual({ day: { ...RESULT, sent: 'counted' }, best: RESULT });
        expect(heard).toEqual([h.record()]);
        expect(h.profile()).toMatchObject({ money: 5, settings: { kept: 'yes' } });
        expect(h.markDirty).not.toHaveBeenCalled();
        // The game's own write: the save does not read as played now.
        expect(h.housekeeping).toEqual([true]);
        await h.pushLands();
        expect(h.log).toHaveLength(1);
    });

    it('keeps that another result was there first, and that the day had closed', async () => {
        for (const [answer, sent] of [
            [other, 'other'],
            [{ status: 409, body: { message: FRIEND_BOARD_ERRORS.closed } }, 'late'],
        ] as const) {
            TestBed.resetTestingModule();
            const h = setup();
            h.answers.push(answer);
            await h.pushLands();
            expect(h.record().day, sent).toEqual({ ...RESULT, sent });
            await h.pushLands();
            expect(h.log, sent).toHaveLength(1);
        }
    });

    it.each([
        ['no answer', 'offline' as const],
        ['a 500', { status: 500, body: {} }],
        ['a 429', { status: 429, body: {} }],
        ['a 401 the session could not renew', { status: 401, body: {} }],
        ['a 200 that is not the shape', { body: { nope: true } }],
        ['a 409 about something else', { status: 409, body: { message: 'other' } }],
        ['a server a release behind on the rules', { status: 400, body: { message: FRIEND_BOARD_ERRORS.impossible } }],
    ])('%s leaves it unsent, and the next landed push sends it again', async (_name, answer) => {
        const h = setup();
        h.answers.push(answer, counted);
        await h.pushLands();
        expect(h.record().day).toEqual(RESULT);
        expect(h.service.standing(RESULT)).toBe('waiting');
        await h.pushLands();
        expect(h.log).toHaveLength(2);
        expect(h.record().day!.sent).toBe('counted');
    });

    it.each([
        ['banned', ONLINE_STANDING_ERRORS.banned],
        ['frozen', 'frozen'],
    ] as const)('an account %s keeps its result, is told why, and sends it once the hold has ended', async (hold, code) => {
        const h = setup();
        h.answers.push(held(code), counted);
        await h.pushLands();
        expect(h.record().day).toEqual(RESULT);
        expect(h.service.hold()).toBe(hold);
        expect(h.service.standing(RESULT)).toBe(hold);
        await h.pushLands();
        expect(h.service.hold()).toBeNull();
        expect(h.record().day!.sent).toBe('counted');
    });

    it('a hold is the account\'s that met it, not the next one\'s', async () => {
        const h = setup();
        h.answers.push(held('frozen'));
        await h.pushLands();
        h.version.set(2);
        expect(h.service.hold()).toBeNull();
    });

    it('sends nothing for a guest, in a build with no server, from the story browser, or for a card still in play', async () => {
        for (const block of ['guest', 'offline-build', 'dev-slot', 'playing', 'none'] as const) {
            TestBed.resetTestingModule();
            const day = block === 'playing' ? { dayKey: DAY, code: 'C661', outcomes: ['W' as const] } : block === 'none' ? null : RESULT;
            const h = setup({ online: block !== 'offline-build', record: { day, best: null } });
            if (block === 'guest') h.signedIn.set(false);
            if (block === 'dev-slot') h.devActive.set(true);
            h.answers.push(counted);
            await h.pushLands();
            await h.service.sendOwed();
            expect(h.log, block).toEqual([]);
            expect(h.pushSnapshot, block).not.toHaveBeenCalled();
            expect(h.record().day, block).toEqual(day);
        }
        // A guest is told why; a build with no server has no ranking to speak of.
        TestBed.resetTestingModule();
        const guest = setup();
        guest.signedIn.set(false);
        expect(guest.service.standing(RESULT)).toBe('guest');
        TestBed.resetTestingModule();
        expect(setup({ online: false }).service.standing(RESULT)).toBeNull();
    });

    it('sends nothing when the account changed between the push and the send', async () => {
        const h = setup();
        h.answers.push(counted);
        TestBed.inject(SavePushedEvents).emit();
        h.version.set(2);
        await h.service.flush();
        expect(h.log).toEqual([]);
        expect(h.record().day).toEqual(RESULT);
    });

    it('writes no answer onto another account\'s save, or onto a card started meanwhile', async () => {
        const switched = setup();
        switched.answers.push(counted);
        switched.during.run = () => switched.version.set(2);
        await switched.pushLands();
        expect(switched.log).toHaveLength(1);
        expect(switched.record().day).toEqual(RESULT);

        TestBed.resetTestingModule();
        const next = { dayKey: '2026-12-23', code: 'C661', outcomes: [] };
        const h = setup();
        h.answers.push(counted);
        h.during.run = () => h.setRecord({ day: next, best: RESULT });
        await h.pushLands();
        expect(h.record()).toEqual({ day: next, best: RESULT });
    });
});

describe('ColosseumDailyBoardService: the ranking', () => {
    const board: FriendBoardResponse = {
        board: 'colosseum-daily', key: DAY, friends: 1,
        rows: [{ rank: 1, userId: 7, you: false, alias: 'Misty', aliasAvatar: 'staryu', code: 'C661', outcomes: ['W'], end: 'cashOut', paid: 50 }],
    };

    it('asks for a save push first while a result is unsent, and waits for the send it sets off', async () => {
        const h = setup();
        h.answers.push(counted);
        await h.service.sendOwed();
        expect(h.pushSnapshot).toHaveBeenCalledTimes(1);
        expect(h.log).toHaveLength(1);
        expect(h.record().day!.sent).toBe('counted');
        // Nothing owed: no push.
        await h.service.sendOwed();
        expect(h.pushSnapshot).toHaveBeenCalledTimes(1);
    });

    it('sends after a push that found nothing to store, and not after one that did not land', async () => {
        const h = setup();
        h.answers.push(counted);
        h.pushSnapshot.mockImplementationOnce(async () => false);
        await h.service.sendOwed();
        expect(h.log).toEqual([]);
        h.pushSnapshot.mockImplementationOnce(async () => true);
        await h.service.sendOwed();
        expect(h.record().day!.sent).toBe('counted');
    });

    it('does not wait on a push for longer than its bound', async () => {
        const h = setup();
        h.pushSnapshot.mockImplementationOnce(() => new Promise(() => undefined));
        vi.useFakeTimers();
        const done = vi.fn();
        void h.service.sendOwed().then(done);
        await vi.advanceTimersByTimeAsync(BALANCE.colosseumDailyBoard.pushWaitMs - 1);
        expect(done).not.toHaveBeenCalled();
        await vi.advanceTimersByTimeAsync(1);
        expect(done).toHaveBeenCalled();
    });

    it('reads a day, and says why when there is nothing to read', async () => {
        const h = setup();
        h.answers.push({ body: board }, 'offline', { body: { rows: 'x' } }, { status: 401, body: {} });
        expect(await h.service.board(DAY)).toEqual({ kind: 'board', board });
        expect(h.log[0]).toMatchObject({ method: 'GET', urlWithParams: `/api/pmd/friend-boards/colosseum-daily?key=${DAY}` });
        expect(await h.service.board(DAY)).toEqual({ kind: 'unavailable' });
        expect(await h.service.board(DAY)).toEqual({ kind: 'unavailable' });
        expect(await h.service.board(DAY)).toEqual({ kind: 'signed-out' });
        h.signedIn.set(false);
        expect(await h.service.board(DAY)).toEqual({ kind: 'signed-out' });
        expect(h.log).toHaveLength(4);
    });
});
