import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting, type TestRequest } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { ConnectionHealthService } from '@singularity/ngx-ui';
import type { SeededTeamVerdict } from '@singularity/pmd-contracts';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { PmdAuthService } from '../../../core/services/auth/pmd-auth.service';
import { CrashReportService } from '../../../core/services/crash-report/crash-report.service';
import { SyncService } from '../../../core/services/sync/sync.service';
import { TownRecordsService } from '../../../core/services/town-ledger/town-records.service';
import { BALANCE } from '../../../shared/config/balance.config';
import { ONLINE_FEATURES } from '../../../shared/lib/http/online-features';
import {
    finishSeededAttempt,
    settleSeededEnd,
    type PmdSeededRecord,
    type SeededResult,
    type SeededResultRecording,
} from '../../../shared/lib/records/seeded-records';
import { GENERATOR_VERSION } from '../lib/dungeon-generator/generator-version';
import { SeededInputRecorder } from '../lib/seeded-input-log/seeded-input-recorder';
import { keepSeededLog, keptSeededLog } from '../lib/seeded-input-log/seeded-log-store';
import { SeededAttemptsService } from './seeded-attempts.service';
import { SeededReleaseStore } from './seeded-release.store';

/**
 * Seeded runs, phase 2 (doc 87 §5.2, SR-5): where an attempt takes its seed,
 * and what reaches the server. The offline path first: an attempt that gets
 * no answer plays as phase 1 and is never recorded.
 */

const ATTEMPT_KEY = '7d4c4a7e-9a0b-4c6d-8f7e-1a2b3c4d5e6f'; // gitleaks:allow (a test attemptKey uuid)
const DAY = '2026-12-15';
const WEEK = '2026-W51';

const RELEASE = (mode: 'daily' | 'weekly', seed: number) => ({
    mode,
    key: mode === 'daily' ? DAY : WEEK,
    generatorVersion: GENERATOR_VERSION,
    seed,
    releasedAt: '2026-12-15T07:00:00.000Z',
});

const TODAY = {
    daily: RELEASE('daily', 111),
    weekly: RELEASE('weekly', 222),
    nextDayAt: '2099-01-01T07:00:00.000Z',
};

const TICKET = {
    attemptKey: ATTEMPT_KEY,
    mode: 'daily',
    key: DAY,
    generatorVersion: GENERATOR_VERSION,
    seed: 4_000_000_000,
    startedAt: '2026-12-15T08:00:00.000Z',
    closesAt: '2026-12-16T07:00:00.000Z',
    team: 'held',
};

/** The save a daily brought its team from, as the last push stored it (SR-8). */
const SAVE = { slot: 1, revision: 42, blobHash: 'ab'.repeat(32) };

function setup(options: { online?: boolean; signedIn?: boolean; userId?: number | null } = {}) {
    const record = vi.fn();
    const worldTicketSave = vi.fn(async (): Promise<typeof SAVE | null> => null);
    const renewSession = vi.fn(async () => false);
    let seeded: PmdSeededRecord = {};
    const townRecords = {
        seeded: async () => seeded,
        settleSeededEnd: async (mode: 'daily' | 'weekly', recording: SeededResultRecording) => {
            seeded = settleSeededEnd(seeded, mode, recording);
            return seeded;
        },
    };
    TestBed.configureTestingModule({
        providers: [
            provideHttpClient(),
            provideHttpClientTesting(),
            { provide: ConnectionHealthService, useValue: { record } },
            { provide: ONLINE_FEATURES, useValue: options.online ?? true },
            { provide: PmdAuthService, useValue: {
                isSignedIn: () => options.signedIn ?? false,
                user: () => (options.userId === null ? null : { id: options.userId ?? 7, email: '' }),
                renewSession,
            } },
            { provide: SyncService, useValue: { worldTicketSave } },
            { provide: TownRecordsService, useValue: townRecords },
            { provide: CrashReportService, useValue: { reportRejection: () => () => undefined } },
        ],
    });
    return {
        attempts: TestBed.inject(SeededAttemptsService),
        http: TestBed.inject(HttpTestingController),
        record,
        worldTicketSave,
        renewSession,
        setRecord: (next: PmdSeededRecord) => (seeded = next),
        getRecord: () => seeded,
    };
}

/** The one request to `path` in flight, once the lazy chunk has sent it. */
async function next(http: HttpTestingController, path: string): Promise<TestRequest> {
    let found: TestRequest[] = [];
    await vi.waitFor(() => {
        found = http.match(req => req.url.endsWith(path));
        expect(found).toHaveLength(1);
    });
    return found[0];
}

afterEach(() => {
    vi.useRealTimers();
    TestBed.inject(HttpTestingController).verify();
    TestBed.resetTestingModule();
});

describe('SeededAttemptsService: the offline path (phase 1)', () => {
    it('plays the public seed in a build with no server, and asks nothing', async () => {
        const { attempts, http } = setup({ online: false, signedIn: true });
        expect(await attempts.source('daily')).toEqual({ kind: 'public' });
        expect(attempts.boardOffered()).toBe(false);
        expect(await attempts.board('daily', DAY)).toEqual({ kind: 'unavailable' });
        await attempts.sendPendingEnds();
        http.expectNone(() => true);
    });

    it('plays the public seed when a signed-in open gets no answer, and never records it', async () => {
        const { attempts, http } = setup({ signedIn: true });
        const source = attempts.source('daily');
        (await next(http, '/pmd/seeded/attempts')).error(new ProgressEvent('error'));
        expect(await source).toEqual({ kind: 'public' });
    });

    it('plays the public seed on a 5xx or a server with no salt', async () => {
        const { attempts, http } = setup({ signedIn: true });
        for (const [status, body] of [
            [500, { message: 'boom' }],
            [503, { code: 'layout_salt_unconfigured', message: 'layout_salt_unconfigured' }],
        ] as const) {
            const source = attempts.source('weekly');
            (await next(http, '/pmd/seeded/attempts')).flush(body, { status, statusText: 'x' });
            expect(await source).toEqual({ kind: 'public' });
        }
    });

    it('plays the public seed when the open times out, and reports the slow link', async () => {
        const { attempts, http, record } = setup({ signedIn: true });
        vi.useFakeTimers();
        const source = attempts.source('daily');
        await vi.waitFor(() => expect(http.match(req => req.url.endsWith('/pmd/seeded/attempts'))).toHaveLength(1));
        await vi.advanceTimersByTimeAsync(60_000);
        expect(await source).toEqual({ kind: 'public' });
        expect(record).toHaveBeenCalledWith('timeout', expect.any(Number));
    });

    it('plays a guest\'s attempt on the public seed when today\'s seeds cannot be read', async () => {
        const { attempts, http } = setup({ signedIn: false });
        const source = attempts.source('daily');
        (await next(http, '/pmd/seeded/today')).error(new ProgressEvent('error'));
        expect(await source).toEqual({ kind: 'public' });
    });
});

describe('SeededAttemptsService: recorded attempts', () => {
    it('opens a signed-in attempt with its generator and an idempotency key, and plays the ticket', async () => {
        const { attempts, http } = setup({ signedIn: true });
        const source = attempts.source('daily');
        const open = await next(http, '/pmd/seeded/attempts');
        expect(open.request.method).toBe('POST');
        expect(open.request.body).toEqual({ mode: 'daily', generator: GENERATOR_VERSION });
        expect(open.request.headers.get('Idempotency-Key')).toMatch(/^[0-9a-f-]{36}$/i);
        expect(open.request.withCredentials).toBe(true);
        open.flush(TICKET, { status: 201, statusText: 'Created' });
        expect(await source).toEqual({ kind: 'recorded', ticket: TICKET });
    });

    it('refuses today\'s daily when the account already spent it, and an out-of-date generator', async () => {
        const { attempts, http } = setup({ signedIn: true });
        for (const code of ['seeded.daily-spent', 'seeded.generator-mismatch'] as const) {
            const source = attempts.source('daily');
            (await next(http, '/pmd/seeded/attempts')).flush({ statusCode: 409, message: code }, { status: 409, statusText: 'Conflict' });
            expect(await source).toEqual({ kind: 'refused', code });
        }
    });

    it('gives a guest the released seed, unrecorded, and reads today once for the day', async () => {
        const { attempts, http } = setup({ signedIn: false });
        const store = TestBed.inject(SeededReleaseStore);
        attempts.prepareToday();
        (await next(http, '/pmd/seeded/today')).flush(TODAY);
        await vi.waitFor(() => expect(store.today()).toEqual(TODAY));
        expect(await attempts.source('weekly')).toEqual({ kind: 'released', release: TODAY.weekly });
        // Kept until its day ends: no second read.
        attempts.prepareToday();
        http.expectNone(req => req.url.endsWith('/pmd/seeded/today'));
    });

    it('asks again while this build does not play what was released, and once the server says it moved (doc 87 §12)', async () => {
        const { attempts, http } = setup({ signedIn: true });
        const store = TestBed.inject(SeededReleaseStore);
        const read = async (answer: object) => {
            const asked = attempts.releasedNow();
            (await next(http, '/pmd/seeded/today')).flush(answer);
            return asked;
        };
        const before = { ...TODAY, weekly: { ...TODAY.weekly, generatorVersion: GENERATOR_VERSION - 1 } };
        await read(before);
        // This build's floors are not in use yet: an offline practice is not played on the ones that are.
        expect(attempts.unrecordedSource('weekly')).toEqual({ kind: 'public' });
        const restarted = { ...TODAY, weekly: { ...TODAY.weekly, restartedAt: '2026-12-15T15:00:00.000Z' } };
        expect(await read(restarted)).toEqual(restarted);
        expect(await attempts.releasedNow()).toEqual(restarted);

        const source = attempts.source('weekly');
        (await next(http, '/pmd/seeded/attempts')).flush({ statusCode: 409, message: 'seeded.generator-mismatch' }, { status: 409, statusText: 'Conflict' });
        await source;
        expect(store.today()).toBeNull();
        await read(before);
    });

    it('reports a floor, and says whether the server holds it', async () => {
        const { attempts, http } = setup({ signedIn: true });
        const path = `/pmd/seeded/attempts/${ATTEMPT_KEY}/checkpoints`;
        const refused = attempts.checkpoint(ATTEMPT_KEY, 12);
        const checkpoint = await next(http, path);
        expect(checkpoint.request.body).toEqual({ floor: 12 });
        // A pace refusal is just a floor the server does not hold.
        checkpoint.flush({ statusCode: 409, message: 'seeded.pace' }, { status: 409, statusText: 'Conflict' });
        expect(await refused).toBe(false);
        const held = attempts.checkpoint(ATTEMPT_KEY, 13);
        (await next(http, path)).flush({ attemptKey: ATTEMPT_KEY, floor: 13, receivedAt: '2026-12-15T08:10:00.000Z' }, { status: 201, statusText: 'Created' });
        expect(await held).toBe(true);
    });

    it('records an end with the server\'s time, and keeps a refusal\'s code', async () => {
        const { attempts, http } = setup({ signedIn: true });
        const ended = attempts.end(ATTEMPT_KEY, { floor: 47, turns: 2210, end: 'fainted' });
        const end = await next(http, `/pmd/seeded/attempts/${ATTEMPT_KEY}/end`);
        expect(end.request.body).toEqual({ floor: 47, turns: 2210, outcome: 'fainted' });
        end.flush(
            {
                attemptKey: ATTEMPT_KEY,
                mode: 'daily',
                key: DAY,
                generatorVersion: GENERATOR_VERSION,
                floor: 47,
                turns: 2210,
                outcome: 'fainted',
                startedAt: '2026-12-15T08:00:00.000Z',
                floorAt: '2026-12-15T08:38:40.000Z',
                endedAt: '2026-12-15T08:39:00.000Z',
            },
            { status: 201, statusText: 'Created' },
        );
        expect(await ended).toEqual({ attemptKey: ATTEMPT_KEY, state: 'recorded', timeMs: (38 * 60 + 40) * 1000 });

        const closed = attempts.end(ATTEMPT_KEY, { floor: 47, turns: 2210, end: 'gave-up' });
        (await next(http, `/pmd/seeded/attempts/${ATTEMPT_KEY}/end`)).flush(
            { statusCode: 410, message: 'seeded.attempt-closed' },
            { status: 410, statusText: 'Gone' },
        );
        expect(await closed).toEqual({ attemptKey: ATTEMPT_KEY, state: 'refused', code: 'seeded.attempt-closed' });
    });

    it('keeps an unanswered end pending, and sends it again later until it lands', async () => {
        const { attempts, http, setRecord, getRecord } = setup({ signedIn: true });
        const result: SeededResult = {
            key: DAY,
            floor: 9,
            turns: 300,
            elapsedMs: 600_000,
            end: 'cleared',
            team: ['Pikachu'],
            at: 'x',
            recording: { attemptKey: ATTEMPT_KEY, state: 'pending' },
        };
        setRecord(finishSeededAttempt({}, 'daily', result).record);

        const ended = attempts.end(ATTEMPT_KEY, result);
        (await next(http, `/pmd/seeded/attempts/${ATTEMPT_KEY}/end`)).flush(null, { status: 502, statusText: 'Bad Gateway' });
        expect(await ended).toEqual({ attemptKey: ATTEMPT_KEY, state: 'pending' });

        const sent = attempts.sendPendingEnds();
        const retry = await next(http, `/pmd/seeded/attempts/${ATTEMPT_KEY}/end`);
        expect(retry.request.body).toEqual({ floor: 9, turns: 300, outcome: 'cleared' });
        retry.flush({ statusCode: 400, message: 'seeded.clear-short' }, { status: 400, statusText: 'Bad Request' });
        await sent;
        expect(getRecord().daily?.result?.recording).toEqual({ attemptKey: ATTEMPT_KEY, state: 'refused', code: 'seeded.clear-short' });
        // Settled: nothing is owed now.
        await attempts.sendPendingEnds();
        http.expectNone(() => true);
    });

    it('carries the kept input log with the end, and drops it once the server answered (SR-6)', async () => {
        const { attempts, http } = setup({ signedIn: true });
        const recorder = new SeededInputRecorder(ATTEMPT_KEY);
        recorder.arrive(1, false);
        recorder.hear({ kind: 'action', action: { type: 'move', direction: 'right' } });
        recorder.hear({ kind: 'action', action: { type: 'attack', direction: 'right', moveName: 'Ember' } });
        recorder.hear({ kind: 'choice', prompt: 'stairs', answer: true });
        keepSeededLog(ATTEMPT_KEY, recorder.log());

        // No answer: the log stays for the resend.
        const first = attempts.end(ATTEMPT_KEY, { floor: 2, turns: 40, end: 'fainted' });
        const unanswered = await next(http, `/pmd/seeded/attempts/${ATTEMPT_KEY}/end`);
        expect(unanswered.request.body).toEqual({
            floor: 2,
            turns: 40,
            outcome: 'fainted',
            log: { v: 1, names: ['Ember'], stream: '#1s2a2.0S1', truncated: false },
        });
        unanswered.flush(null, { status: 502, statusText: 'Bad Gateway' });
        expect(await first).toEqual({ attemptKey: ATTEMPT_KEY, state: 'pending' });
        expect(keptSeededLog(ATTEMPT_KEY)).toEqual(recorder.log());

        // Answered (a refusal counts): the log has gone as far as it ever will.
        const second = attempts.end(ATTEMPT_KEY, { floor: 2, turns: 40, end: 'fainted' });
        const refused = await next(http, `/pmd/seeded/attempts/${ATTEMPT_KEY}/end`);
        expect(refused.request.body).toEqual(unanswered.request.body);
        refused.flush({ statusCode: 410, message: 'seeded.attempt-closed' }, { status: 410, statusText: 'Gone' });
        expect(await second).toEqual({ attemptKey: ATTEMPT_KEY, state: 'refused', code: 'seeded.attempt-closed' });
        expect(keptSeededLog(ATTEMPT_KEY)).toBeNull();
    });

    it('sends the end without a kept log the route would refuse', async () => {
        const { attempts, http } = setup({ signedIn: true });
        keepSeededLog(ATTEMPT_KEY, { v: 1, names: [], stream: 'a2.0', truncated: false });
        const ended = attempts.end(ATTEMPT_KEY, { floor: 2, turns: 40, end: 'fainted' });
        const end = await next(http, `/pmd/seeded/attempts/${ATTEMPT_KEY}/end`);
        expect(end.request.body).toEqual({ floor: 2, turns: 40, outcome: 'fainted' });
        end.flush(null, { status: 502, statusText: 'Bad Gateway' });
        await ended;
    });

    it('sends nothing owed while signed out: the end waits for its account', async () => {
        const { attempts, http, setRecord } = setup({ signedIn: false });
        setRecord(
            finishSeededAttempt({}, 'daily', {
                key: DAY, floor: 3, turns: 1, elapsedMs: 1, end: 'fainted', team: [], at: 'x',
                recording: { attemptKey: ATTEMPT_KEY, state: 'pending' },
            }).record,
        );
        await attempts.sendPendingEnds();
        http.expectNone(() => true);
    });
});

describe('SeededAttemptsService: the friends board', () => {
    it('reads the board for one mode and key, and says a guest needs an account', async () => {
        const guest = setup({ signedIn: false });
        expect(guest.attempts.boardOffered()).toBe(false);
        expect(await guest.attempts.board('daily', DAY)).toEqual({ kind: 'signed-out' });
        TestBed.inject(HttpTestingController).verify();
        TestBed.resetTestingModule();

        const { attempts, http } = setup({ signedIn: true });
        expect(attempts.boardOffered()).toBe(true);
        const board = attempts.board('weekly', WEEK);
        const read = await next(http, '/pmd/seeded/board');
        expect(read.request.params.get('mode')).toBe('weekly');
        expect(read.request.params.get('key')).toBe(WEEK);
        read.flush({ mode: 'weekly', key: WEEK, rows: [] });
        expect(await board).toEqual({ kind: 'board', board: { mode: 'weekly', key: WEEK, rows: [] } });
    });

    it('says the board is unavailable when it cannot be read', async () => {
        const { attempts, http } = setup({ signedIn: true });
        const board = attempts.board('daily', DAY);
        (await next(http, '/pmd/seeded/board')).flush(null, { status: 503, statusText: 'Unavailable' });
        expect(await board).toEqual({ kind: 'unavailable' });
    });
});

describe('SeededAttemptsService: the public board and Report (doc 87 §5.3, SR-7)', () => {
    const PUBLIC = {
        mode: 'weekly',
        key: WEEK,
        heldRows: 10,
        rows: [
            { rank: 1, entryId: 4, you: false, alias: 'Misty', aliasAvatar: 'staryu', floor: 47, outcome: 'gave-up', timeMs: 1_000, review: 'pending' },
        ],
        own: { rank: 60, entryId: 9, you: true, alias: 'Ash', aliasAvatar: 'pikachu', floor: 3, outcome: 'fainted', timeMs: 9_000, review: null },
    };

    it('reads the public board for a guest too, and asks nothing in a build with no server', async () => {
        const offline = setup({ online: false });
        expect(await offline.attempts.publicBoard('weekly', WEEK)).toEqual({ kind: 'unavailable' });
        expect(offline.attempts.reportOffered()).toBe(false);
        offline.http.expectNone(() => true);
        TestBed.resetTestingModule();

        const { attempts, http } = setup({ signedIn: false });
        expect(attempts.reportOffered()).toBe(false);
        const board = attempts.publicBoard('weekly', WEEK);
        const read = await next(http, '/pmd/seeded/board/public');
        expect(read.request.params.get('mode')).toBe('weekly');
        expect(read.request.params.get('key')).toBe(WEEK);
        expect(read.request.withCredentials).toBe(true);
        read.flush(PUBLIC);
        expect(await board).toEqual({ kind: 'board', board: PUBLIC, ownTeam: null });
    });

    it('says the public board is unavailable on a 5xx or an answer it cannot read', async () => {
        const { attempts, http } = setup({ signedIn: true });
        const failed = attempts.publicBoard('weekly', WEEK);
        (await next(http, '/pmd/seeded/board/public')).flush(null, { status: 503, statusText: 'Unavailable' });
        expect(await failed).toEqual({ kind: 'unavailable' });
        const odd = attempts.publicBoard('weekly', WEEK);
        (await next(http, '/pmd/seeded/board/public')).flush({ mode: 'weekly', key: WEEK, rows: 'nope' });
        expect(await odd).toEqual({ kind: 'unavailable' });
    });

    it('tells a guest Report needs an account, without a request', async () => {
        const { attempts, http } = setup({ signedIn: false });
        expect(await attempts.reportEntry(4, 'odd')).toBe('signed-out');
        http.expectNone(() => true);
    });

    it('files a report with its trimmed note, and none when the note is blank', async () => {
        const { attempts, http } = setup({ signedIn: true });
        expect(attempts.reportOffered()).toBe(true);
        const sent = attempts.reportEntry(4, '  too fast  ');
        const post = await next(http, '/pmd/seeded/board/reports');
        expect(post.request.method).toBe('POST');
        expect(post.request.body).toEqual({ entryId: 4, note: 'too fast' });
        post.flush(null, { status: 204, statusText: 'No Content' });
        expect(await sent).toBe('sent');

        const bare = attempts.reportEntry(5, '   ');
        const plain = await next(http, '/pmd/seeded/board/reports');
        expect(plain.request.body).toEqual({ entryId: 5 });
        plain.flush(null, { status: 204, statusText: 'No Content' });
        expect(await bare).toBe('sent');
    });

    it.each([
        [404, 'seeded.entry-unknown', 'entry-unknown'],
        [400, 'seeded.self-report', 'self-report'],
        [409, 'seeded.already-reported', 'already-reported'],
        [429, 'seeded.report-limit', 'report-limit'],
        [429, 'Too many requests', 'rate-limited'],
        [400, 'invalid body', 'unavailable'],
        [500, 'boom', 'unavailable'],
        [401, 'Unauthorized', 'signed-out'],
    ] as const)('reads a %i %s as %s', async (status, message, outcome) => {
        const { attempts, http } = setup({ signedIn: true });
        const sent = attempts.reportEntry(4, '');
        (await next(http, '/pmd/seeded/board/reports')).flush({ statusCode: status, message }, { status, statusText: 'No' });
        expect(await sent).toBe(outcome);
    });

    it('reads a network error as offline', async () => {
        const { attempts, http } = setup({ signedIn: true });
        const sent = attempts.reportEntry(4, '');
        (await next(http, '/pmd/seeded/board/reports')).error(new ProgressEvent('error'));
        expect(await sent).toBe('offline');
    });
});

describe('SeededAttemptsService: the daily and its team (doc 87 §5.3.1, SR-8)', () => {
    const OPEN = '/pmd/seeded/attempts';
    const END = `/pmd/seeded/attempts/${ATTEMPT_KEY}/end`;
    const PUBLIC_BOARD = '/pmd/seeded/board/public';
    const created = { status: 201, statusText: 'Created' };

    const ended = (extra: object = {}) => ({
        attemptKey: ATTEMPT_KEY,
        mode: 'daily',
        key: DAY,
        generatorVersion: GENERATOR_VERSION,
        floor: 9,
        turns: 300,
        outcome: 'fainted',
        startedAt: '2026-12-15T08:00:00.000Z',
        floorAt: '2026-12-15T08:10:00.000Z',
        endedAt: '2026-12-15T08:11:00.000Z',
        ...extra,
    });

    const played = (team?: SeededTeamVerdict, key = DAY): PmdSeededRecord => ({
        daily: {
            result: {
                key, floor: 9, turns: 300, elapsedMs: 1, end: 'fainted', team: [], at: 'x',
                recording: { attemptKey: ATTEMPT_KEY, state: 'recorded', timeMs: 600_000, ...(team ? { team } : {}) },
            },
        },
    });

    const row = (rank: number, entryId: number, you = false) => ({
        rank, entryId, you, alias: `P${entryId}`, aliasAvatar: 'pikachu', floor: Math.max(1, 50 - rank), outcome: 'fainted', timeMs: 1_000, review: null,
    });
    const boardOf = (rows: ReturnType<typeof row>[], own: ReturnType<typeof row> | null = null) => ({ mode: 'daily', key: DAY, heldRows: 10, rows, own });

    it('pushes the save, then names its slot, revision and hash on a daily\'s open', async () => {
        const { attempts, http, worldTicketSave } = setup({ signedIn: true });
        worldTicketSave.mockResolvedValue(SAVE);
        const source = attempts.source('daily');
        const open = await next(http, OPEN);
        expect(worldTicketSave).toHaveBeenCalledTimes(1);
        expect(open.request.body).toEqual({ mode: 'daily', generator: GENERATOR_VERSION, save: SAVE });
        open.flush(TICKET, created);
        expect(await source).toEqual({ kind: 'recorded', ticket: TICKET });
    });

    it('names no save on a weekly: its team is the server\'s', async () => {
        const { attempts, http, worldTicketSave } = setup({ signedIn: true });
        const source = attempts.source('weekly');
        const open = await next(http, OPEN);
        expect(open.request.body).toEqual({ mode: 'weekly', generator: GENERATOR_VERSION });
        expect(worldTicketSave).not.toHaveBeenCalled();
        open.flush({ ...TICKET, mode: 'weekly', key: WEEK, team: null }, created);
        expect(await source).toMatchObject({ kind: 'recorded', ticket: { team: null } });
    });

    it('still opens, naming none, when the push is too slow or fails', async () => {
        const { attempts, http, worldTicketSave } = setup({ signedIn: true });
        vi.useFakeTimers();
        worldTicketSave.mockReturnValueOnce(new Promise(() => undefined));
        const slow = attempts.source('daily');
        await vi.waitFor(() => expect(worldTicketSave).toHaveBeenCalled());
        await vi.advanceTimersByTimeAsync(BALANCE.seededSaveTimeoutMs - 1_000);
        http.expectNone(req => req.url.endsWith(OPEN));
        await vi.advanceTimersByTimeAsync(1_000);
        vi.useRealTimers();
        const open = await next(http, OPEN);
        expect(open.request.body).toEqual({ mode: 'daily', generator: GENERATOR_VERSION });
        open.flush({ ...TICKET, team: 'unnamed' }, created);
        expect(await slow).toMatchObject({ kind: 'recorded', ticket: { team: 'unnamed' } });

        worldTicketSave.mockRejectedValueOnce(new Error('no database'));
        const failed = attempts.source('daily');
        const second = await next(http, OPEN);
        expect(second.request.body).toEqual({ mode: 'daily', generator: GENERATOR_VERSION });
        second.flush(TICKET, created);
        expect((await failed).kind).toBe('recorded');
    });

    it('records an attempt whose open and end carry no verdict, or one it does not know', async () => {
        const { attempts, http } = setup({ signedIn: true });
        const { team: _team, ...before } = TICKET;
        for (const ticket of [before, { ...TICKET, team: 'a-later-word' }]) {
            const source = attempts.source('daily');
            (await next(http, OPEN)).flush(ticket, created);
            expect(await source).toEqual({ kind: 'recorded', ticket: { ...TICKET, team: null } });
        }
        for (const result of [ended(), ended({ team: 'a-later-word' }), ended({ team: null })]) {
            const end = attempts.end(ATTEMPT_KEY, { floor: 9, turns: 300, end: 'fainted' });
            (await next(http, END)).flush(result, created);
            expect(await end).toEqual({ attemptKey: ATTEMPT_KEY, state: 'recorded', timeMs: 600_000 });
        }
    });

    it('keeps the verdict with the recorded result', async () => {
        const { attempts, http } = setup({ signedIn: true });
        const end = attempts.end(ATTEMPT_KEY, { floor: 9, turns: 300, end: 'fainted' });
        (await next(http, END)).flush(ended({ team: 'team-flag' }), created);
        expect(await end).toEqual({ attemptKey: ATTEMPT_KEY, state: 'recorded', timeMs: 600_000, team: 'team-flag' });
    });

    it('answers the public daily board with the player\'s own verdict, listed or not', async () => {
        const { attempts, http, setRecord, renewSession } = setup({ signedIn: true });
        const read = async (body: object) => {
            const board = attempts.publicBoard('daily', DAY);
            const request = await next(http, PUBLIC_BOARD);
            expect(request.request.params.get('mode')).toBe('daily');
            request.flush(body);
            return board;
        };
        setRecord(played('held'));
        expect(await read(boardOf([row(1, 4), row(2, 5, true)]))).toMatchObject({ ownTeam: { verdict: 'held', listed: true } });
        expect(await read(boardOf([row(1, 4)], row(60, 5, true)))).toMatchObject({ ownTeam: { verdict: 'held', listed: true } });
        setRecord(played('lineage'));
        expect(await read(boardOf([row(1, 4)]))).toMatchObject({ ownTeam: { verdict: 'lineage', listed: false } });
        // Nothing to tell: no verdict, another day's attempt, or none at all.
        for (const record of [played(), played('held', '2026-12-14'), {}]) {
            setRecord(record);
            expect(await read(boardOf([row(1, 4)]))).toMatchObject({ kind: 'board', ownTeam: null });
        }
        expect(renewSession).not.toHaveBeenCalled();
    });

    it('calls a held result gone only once a renewed session\'s read leaves it out too', async () => {
        const { attempts, http, setRecord, renewSession } = setup({ signedIn: true });
        setRecord(played('held'));
        const asGuest = boardOf([row(1, 4), row(2, 5)]);

        // The token had run out: the first read was a guest's.
        renewSession.mockResolvedValue(true);
        const stale = attempts.publicBoard('daily', DAY);
        (await next(http, PUBLIC_BOARD)).flush(asGuest);
        (await next(http, PUBLIC_BOARD)).flush(boardOf([row(1, 4), row(2, 5, true)]));
        expect(await stale).toMatchObject({ ownTeam: { verdict: 'held', listed: true } });

        // Left out for real: the fresh read's rows are the ones answered.
        const gone = attempts.publicBoard('daily', DAY);
        (await next(http, PUBLIC_BOARD)).flush(asGuest);
        (await next(http, PUBLIC_BOARD)).flush(boardOf([row(1, 4)]));
        expect(await gone).toEqual({ kind: 'board', board: boardOf([row(1, 4)]), ownTeam: { verdict: 'held', listed: false } });

        // The second read failed, or the session would not renew: the board, and no claim.
        const failed = attempts.publicBoard('daily', DAY);
        (await next(http, PUBLIC_BOARD)).flush(asGuest);
        (await next(http, PUBLIC_BOARD)).flush(null, { status: 503, statusText: 'Unavailable' });
        expect(await failed).toEqual({ kind: 'board', board: asGuest, ownTeam: null });
        renewSession.mockResolvedValue(false);
        const offline = attempts.publicBoard('daily', DAY);
        (await next(http, PUBLIC_BOARD)).flush(asGuest);
        expect(await offline).toEqual({ kind: 'board', board: asGuest, ownTeam: null });
    });
});

describe('SeededAttemptsService: the week\'s one rewarded attempt (doc 87 §10.3)', () => {
    const WEEKLY = { ...TICKET, mode: 'weekly', key: WEEK, team: null, rewarded: true };
    const OPEN = '/pmd/seeded/attempts';
    const READ = '/pmd/seeded/weekly-reward';
    const keyOf = (open: TestRequest) => open.request.headers.get('Idempotency-Key');
    const ask = (attempts: SeededAttemptsService) => attempts.source('weekly', { rewarded: WEEK });

    afterEach(() => localStorage.clear());

    it('opens it marked, and plays the ticket the server marked', async () => {
        const { attempts, http } = setup({ signedIn: true });
        const source = ask(attempts);
        const open = await next(http, OPEN);
        expect(open.request.body).toEqual({ mode: 'weekly', generator: GENERATOR_VERSION, rewarded: true });
        open.flush(WEEKLY, { status: 201, statusText: 'Created' });
        expect(await source).toEqual({ kind: 'recorded', ticket: WEEKLY });
    });

    it('a practice weekly names no reward', async () => {
        const { attempts, http } = setup({ signedIn: true });
        const source = attempts.source('weekly');
        const open = await next(http, OPEN);
        expect(open.request.body).toEqual({ mode: 'weekly', generator: GENERATOR_VERSION });
        open.flush({ ...WEEKLY, rewarded: false }, { status: 201, statusText: 'Created' });
        await source;
    });

    it('never falls back to an unrecorded run: no answer is said, and asking again uses the same key, a reload included', async () => {
        const first = setup({ signedIn: true });
        const lost = ask(first.attempts);
        const open = await next(first.http, OPEN);
        const key = keyOf(open);
        open.error(new ProgressEvent('error'));
        expect(await lost).toEqual({ kind: 'no-answer' });
        const again = ask(first.attempts);
        const retry = await next(first.http, OPEN);
        expect(keyOf(retry)).toBe(key);
        retry.flush(null, { status: 502, statusText: 'Bad Gateway' });
        expect(await again).toEqual({ kind: 'no-answer' });

        // The reload: a new service, the same device.
        TestBed.resetTestingModule();
        const { attempts, http } = setup({ signedIn: true });
        // The server opened it after all: the gate still offers it, because this device can have it back.
        const read = attempts.readWeeklyReward();
        (await next(http, READ)).flush({ weekKey: WEEK, state: 'in-play', attemptKey: ATTEMPT_KEY });
        expect(await read).toEqual({ kind: 'unspent', weekKey: WEEK });
        const back = ask(attempts);
        const reopened = await next(http, OPEN);
        expect(keyOf(reopened)).toBe(key);
        reopened.flush(WEEKLY, { status: 201, statusText: 'Created' });
        expect(await back).toEqual({ kind: 'recorded', ticket: WEEKLY });

        // In the save: the key is done with, and the week reads as spent.
        attempts.rewardedAttemptSaved();
        const after = attempts.readWeeklyReward();
        (await next(http, READ)).flush({ weekKey: WEEK, state: 'in-play', attemptKey: ATTEMPT_KEY });
        expect(await after).toEqual({ kind: 'spent', weekKey: WEEK, paid: null });
    });

    it('never sends another account\'s key, or last week\'s', async () => {
        const one = setup({ signedIn: true, userId: 7 });
        const lost = ask(one.attempts);
        const open = await next(one.http, OPEN);
        const key = keyOf(open);
        open.error(new ProgressEvent('error'));
        await lost;
        const later = one.attempts.source('weekly', { rewarded: '2026-W52' });
        const nextWeek = await next(one.http, OPEN);
        expect(keyOf(nextWeek)).not.toBe(key);
        nextWeek.error(new ProgressEvent('error'));
        await later;

        TestBed.resetTestingModule();
        const two = setup({ signedIn: true, userId: 8 });
        const other = two.attempts.source('weekly', { rewarded: '2026-W52' });
        const theirs = await next(two.http, OPEN);
        expect(keyOf(theirs)).not.toBe(keyOf(nextWeek));
        theirs.error(new ProgressEvent('error'));
        await other;
    });

    it('says the reward is spent on a second open, and drops the key', async () => {
        const { attempts, http } = setup({ signedIn: true });
        const keys: (string | null)[] = [];
        for (let i = 0; i < 2; i += 1) {
            const source = ask(attempts);
            const open = await next(http, OPEN);
            keys.push(keyOf(open));
            open.flush({ statusCode: 409, message: 'seeded.reward-spent' }, { status: 409, statusText: 'x' });
            expect(await source).toEqual({ kind: 'refused', code: 'seeded.reward-spent' });
        }
        expect(new Set(keys).size).toBe(2);
    });

    it('a key kept from before an update is replaced, and the server says where the week stands now (doc 87 §12)', async () => {
        const { attempts, http } = setup({ signedIn: true });
        const source = ask(attempts);
        const kept = await next(http, OPEN);
        kept.flush({ statusCode: 422, message: 'idempotency-mismatch' }, { status: 422, statusText: 'x' });
        const fresh = await next(http, OPEN);
        expect(keyOf(fresh)).not.toBe(keyOf(kept));
        fresh.flush(WEEKLY, { status: 201, statusText: 'Created' });
        expect(await source).toEqual({ kind: 'recorded', ticket: WEEKLY });
    });

    it('an attempt the server did not mark is not the rewarded one: nothing starts', async () => {
        const { attempts, http } = setup({ signedIn: true });
        const source = ask(attempts);
        const { rewarded: _unmarked, ...older } = WEEKLY;
        (await next(http, OPEN)).flush(older, { status: 201, statusText: 'Created' });
        expect(await source).toEqual({ kind: 'no-answer' });
    });

    it('asks nothing for a player with no account, a build with no server, or an account not named yet', async () => {
        for (const options of [{ signedIn: false }, { signedIn: true, online: false }, { signedIn: true, userId: null }]) {
            const { attempts, http } = setup(options);
            expect(await ask(attempts)).toEqual({ kind: 'no-answer' });
            http.expectNone(() => true);
            TestBed.resetTestingModule();
        }
        setup();
    });

    it('practices offline on the week\'s own floors when the gate has read them, else the public ones, asking nothing', async () => {
        const { attempts, http } = setup({ signedIn: true });
        expect(attempts.unrecordedSource('weekly')).toEqual({ kind: 'public' });
        attempts.prepareToday();
        (await next(http, '/pmd/seeded/today')).flush(TODAY);
        await vi.waitFor(() => expect(attempts.today()).toEqual(TODAY));
        expect(attempts.unrecordedSource('weekly')).toEqual({ kind: 'released', release: TODAY.weekly });
    });

    it('reads where the week stands: unspent, what it paid, no such route, no answer, a guest, no server', async () => {
        const { attempts, http } = setup({ signedIn: true });
        expect(attempts.weeklyReward()).toEqual({ kind: 'asking' });
        const reward = { seal: 2, vaultPoke: 800, items: [], badges: [], eggSteps: true };
        for (const [body, status, stand] of [
            [{ weekKey: WEEK, state: 'unspent' }, 200, { kind: 'unspent', weekKey: WEEK }],
            [{ weekKey: WEEK, state: 'granted', attemptKey: ATTEMPT_KEY, reward }, 200, { kind: 'spent', weekKey: WEEK, paid: { seal: 2, vaultPoke: 800 } }],
            [{ weekKey: WEEK, state: 'granted', attemptKey: ATTEMPT_KEY, reward, again: true }, 200, { kind: 'again', weekKey: WEEK, paid: { seal: 2, vaultPoke: 800 } }],
            [{ message: 'Cannot GET' }, 404, { kind: 'off' }],
            [{ message: 'boom' }, 500, { kind: 'unanswered' }],
        ] as const) {
            const read = attempts.readWeeklyReward();
            (await next(http, READ)).flush(body, { status, statusText: 'x' });
            expect(await read).toEqual(stand);
            expect(attempts.weeklyReward()).toEqual(stand);
        }
        TestBed.resetTestingModule();
        expect(await setup({ signedIn: false }).attempts.readWeeklyReward()).toEqual({ kind: 'guest' });
        TestBed.resetTestingModule();
        expect(await setup({ signedIn: true, online: false }).attempts.readWeeklyReward()).toEqual({ kind: 'off' });
    });

    it('sends an end still owed before it reads, and keeps what the end paid', async () => {
        const { attempts, http, setRecord, getRecord } = setup({ signedIn: true });
        const owed: SeededResult = {
            key: WEEK, floor: 26, turns: 900, elapsedMs: 1, end: 'fainted', team: [], at: 'x', rewarded: true,
            recording: { attemptKey: ATTEMPT_KEY, state: 'pending' },
        };
        setRecord(finishSeededAttempt({}, 'weekly', owed).record);
        const read = attempts.readWeeklyReward();
        const end = await next(http, `/pmd/seeded/attempts/${ATTEMPT_KEY}/end`);
        http.expectNone(req => req.url.endsWith(READ));
        const reward = { seal: 2, vaultPoke: 800, items: [], badges: ['trial-explorer'], eggSteps: true };
        end.flush(
            {
                attemptKey: ATTEMPT_KEY, mode: 'weekly', key: WEEK, generatorVersion: GENERATOR_VERSION, floor: 26, turns: 900, outcome: 'fainted',
                startedAt: '2026-12-15T08:00:00.000Z', floorAt: '2026-12-15T08:30:00.000Z', endedAt: '2026-12-15T08:31:00.000Z', team: null, reward,
            },
            { status: 201, statusText: 'Created' },
        );
        (await next(http, READ)).flush({ weekKey: WEEK, state: 'granted', attemptKey: ATTEMPT_KEY, reward });
        await read;
        expect(getRecord().weekly?.result?.recording).toEqual({
            attemptKey: ATTEMPT_KEY,
            state: 'recorded',
            timeMs: 30 * 60 * 1000,
            reward: { seal: 2, vaultPoke: 800, items: [], badges: ['trial-explorer'] },
        });
    });
});
