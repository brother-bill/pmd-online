import { HttpTestingController } from '@angular/common/http/testing';
import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { BugReportRequestSchema, type BugReportConnection } from '@singularity/pmd-contracts';
import { TranslationService } from '@singularity/ngx-utils';
import { Subject } from 'rxjs';
import { answerPmdRequest, answerPmdRequestUnreadable, failPmdRequestOffline, sentPmdApi } from '../../../../../testing/pmd-api-testing';
import { PmdAuthService } from '../../../../core/services/auth/pmd-auth.service';
import { BuildVersionService } from '../../../../core/services/build-version/build-version.service';
import { CrashReportService } from '../../../../core/services/crash-report/crash-report.service';
import type { RecentClientError } from '../../../../core/services/crash-report/recent-errors';
import { SceneService } from '../../../../core/services/scene/scene.service';
import { SyncService } from '../../../../core/services/sync/sync.service';
import { ONLINE_FEATURES } from '../../../../shared/lib/http/online-features';
import { DungeonTurnStore } from '../../../dungeon/lib/turn-system/dungeon-turn.store';
import { DungeonRunService } from '../../../dungeon/services/dungeon-run.service';
import { IssueSummaryService } from '../../../multiplayer/services/issue-summary.service';
import { MpEventLogService } from '../../../multiplayer/services/mp-event-log.service';
import { PartySessionService } from '../../../multiplayer/services/party-session.service';
import type { MpLogEntry } from '../../../../shared/lib/net/mp-event-log';
import { PictureFactsService } from './picture-facts.service';
import { BugReportService, ISSUE_REPORT_NO_MESSAGE, type BugReportPreviewRow } from './bug-report.service';

/**
 * "Report a bug" (#6342): the REAL route definition against Angular's
 * testing backend, so what is sent is the contract's route and body; the
 * game state it reads through stand-ins.
 */
const URL = '/api/pmd/reports/bug';

type FeedbackOutcome = 'sent' | 'blocked' | 'unavailable';

/** A connection section as `IssueSummaryService.bugReportConnection` builds it: a party of two, relayed. */
function connectionSection(patch: Partial<BugReportConnection> = {}): BugReportConnection {
    return {
        reportTag: '0a1b2c3d',
        party: { active: true, size: 2 },
        inWorld: false,
        location: 'hub',
        floor: null,
        isHost: null,
        links: [{ room: 'party', peer: 'P1', samples: 3, medianMs: 90, jitterMs: 8, route: 'relayed', relayProtocol: 'udp', session: null }],
        hostChanges: 0,
        desyncs: 0,
        recoveries: 0,
        connectivity: { routes: [{ peer: 'P1', route: 'relayed' }], localCandidates: ['host', 'relay'], turn: true, rejoin: null },
        intentDelivery: null,
        turnClock: null,
        health: {
            rates: [],
            buffered: [],
            drops: { graceful: 0, 'ice-disconnected': 0, 'ice-failed': 0, unbound: 0, stalled: 0 },
            rejoins: { rejoining: 0, rejoined: 0, empty: 0, offline: 0, full: 0 },
            rejoinHistory: [],
            degraded: { tripped: [], active: [] },
        },
        world: { state: 'off', reason: null, unavailable: null, transitions: [] },
        attempts: [],
        log: { entries: 2, dropped: 0, sessionMs: 9_000, traffic: { party: { send: 1, recv: 1 }, world: { send: 0, recv: 0 } } },
        round: null,
        recentEvents: [{ t: 10, room: 'party', dir: 'recv', kind: 'presence', peer: 'P1' }],
        ...patch,
    };
}

describe('BugReportService (#6342)', () => {
    let http: HttpTestingController;
    let signedIn: ReturnType<typeof signal<boolean>>;
    let user: ReturnType<typeof signal<{ id: number } | null>>;
    let version: ReturnType<typeof signal<number>>;
    let sessionStarted: Subject<void>;
    let sessionElsewhere: Subject<void>;
    let captureFeedback: ReturnType<typeof vi.fn<() => Promise<FeedbackOutcome>>>;
    let recentErrors: RecentClientError[];
    let runActive: boolean;
    let connection: () => Promise<BugReportConnection | null>;
    let eventLog: MpLogEntry[];
    let facts: RecentClientError[];
    let reported: { where: string; error: unknown }[];

    function setup(online = true): BugReportService {
        TestBed.configureTestingModule({
            providers: [
                { provide: ONLINE_FEATURES, useValue: online },
                {
                    provide: PmdAuthService,
                    useValue: {
                        user,
                        isSignedIn: signedIn,
                        get accountVersion() { return version(); },
                        renewSession: async () => false,
                        sessionStarted$: sessionStarted,
                        sessionChangedElsewhere$: sessionElsewhere,
                    },
                },
                { provide: BuildVersionService, useValue: { version: () => '2026.12.12+abc1234', runningMain: () => 'main-ABC.js', revision: () => ({ singularity: 'a'.repeat(40), app: 'b'.repeat(40) }) } },
                { provide: PictureFactsService, useValue: { read: async () => facts } },
                {
                    provide: CrashReportService,
                    useValue: {
                        captureFeedback,
                        recentErrors: () => recentErrors,
                        reportRejection: (where: string) => (error: unknown) => reported.push({ where, error }),
                    },
                },
                { provide: IssueSummaryService, useValue: { bugReportConnection: () => connection(), chat: () => ({ unlocked: false, ui: 'show' }) } },
                { provide: MpEventLogService, useValue: { snapshot: () => eventLog } },
                { provide: SceneService, useValue: { getCurrentScene: () => ({ scene: { key: runActive ? 'DungeonScene' : 'HubWorldScene' } }) } },
                { provide: SyncService, useValue: { pendingLocalChanges: () => true } },
                { provide: PartySessionService, useValue: { localWhereabouts: () => ({ location: runActive ? 'dungeon' : 'hub', floor: runActive ? 2 : 0 }) } },
                {
                    provide: DungeonRunService,
                    useValue: {
                        isActive: () => runActive,
                        dungeon: () => (runActive ? { id: 'tiny-woods' } : null),
                        runInstanceId: () => 'run-abc',
                        partyRun: () => false,
                    },
                },
                { provide: DungeonTurnStore, useValue: { floorNumber: () => 2, inventorySlots: () => 6 } },
                { provide: TranslationService, useValue: { getCurrentLang: () => 'es' } },
            ],
        });
        http = TestBed.inject(HttpTestingController);
        return TestBed.inject(BugReportService);
    }

    beforeEach(() => {
        facts = [];
        signedIn = signal(false);
        user = signal(null);
        version = signal(1);
        sessionStarted = new Subject();
        sessionElsewhere = new Subject();
        captureFeedback = vi.fn(async (): Promise<FeedbackOutcome> => 'sent');
        recentErrors = [];
        runActive = false;
        connection = async () => null;
        eventLog = [];
        reported = [];
    });
    afterEach(() => {
        http.verify();
        TestBed.resetTestingModule();
    });

    const row = (rows: readonly BugReportPreviewRow[], field: BugReportPreviewRow['field']) => rows.find(r => r.field === field)?.value;

    it('the guest preview says guest, and the body names no one', async () => {
        const report = await setup().prepare('bug', 'stuck in a wall');
        expect(row(report.preview, 'account')).toBe('guest');
        expect(row(report.preview, 'text')).toBe('stuck in a wall');
        expect(JSON.stringify(report.request)).not.toMatch(/userId|"user"/);
        expect(report.request.diagnostics.sync).toEqual({ signedIn: false, lastUploadAt: null, pendingLocalChanges: true });
        expect(report.request.diagnostics.run).toBeNull();
        expect(report.request.diagnostics.device.language).toBe('es');
        expect(BugReportRequestSchema.safeParse(report.request).success).toBe(true);
    });

    it('a signed-in preview names the account, which the body still does not carry', async () => {
        signedIn.set(true);
        user.set({ id: 4242 });
        const report = await setup().prepare('idea', '');
        expect(row(report.preview, 'account')).toBe('4242');
        expect(JSON.stringify(report.request)).not.toContain('4242');
        expect(report.request.diagnostics.sync.signedIn).toBe(true);
    });

    it('reads the run on a floor, and scrubs the recent errors it carries', async () => {
        runActive = true;
        recentErrors = [{ at: '2026-12-12T10:00:00.000Z', where: 'save-sync', message: 'Error: GET /pmd/save?token=SENTINEL by me@example.com' }];
        const report = await setup().prepare('bug', 'x');
        expect(report.request.diagnostics.run).toEqual({ dungeonId: 'tiny-woods', floor: 2, runId: 'run-abc', itemsCarried: 6, inParty: false });
        expect(report.request.diagnostics.screen).toEqual({ scene: 'DungeonScene (chat locked, log show)', location: 'dungeon' });
        expect(report.request.diagnostics.errors[0].message).toBe('Error: GET /pmd/save by [email]');
        expect(row(report.preview, 'errors')).not.toContain('SENTINEL');
    });

    describe('the connection section (#6942)', () => {
        it('is null, and the row says so, when the session had nothing online', async () => {
            const report = await setup().prepare('bug', 'x');
            expect(report.request.diagnostics.connection).toBeNull();
            expect(row(report.preview, 'connection')).toBe('null');
            expect(BugReportRequestSchema.safeParse(report.request).success).toBe(true);
        });

        it('carries the section, and the row is exactly what is sent', async () => {
            connection = async () => connectionSection();
            const report = await setup().prepare('bug', 'x');
            expect(report.request.diagnostics.connection).toEqual(connectionSection());
            expect(JSON.parse(row(report.preview, 'connection') ?? '')).toEqual(report.request.diagnostics.connection);
            expect(BugReportRequestSchema.safeParse(report.request).success).toBe(true);
        });

        it('waits for the section, which reads the party\'s links', async () => {
            let answer!: (value: BugReportConnection) => void;
            connection = () => new Promise(resolve => (answer = resolve));
            const pending = setup().prepare('bug', 'x');
            answer(connectionSection());
            await expect(pending).resolves.toMatchObject({ request: { diagnostics: { connection: { party: { size: 2 } } } } });
        });

        it('a section the contract would refuse is left out and reported, and the report still files', async () => {
            connection = async () => connectionSection({ links: [{ ...connectionSection().links[0], peer: 'p-bob-Hh3Jk9Lm2Nn4' }] });
            const report = await setup().prepare('bug', 'x');
            expect(report.request.diagnostics.connection).toBeNull();
            expect(reported).toEqual([{ where: 'bug-report-connection', error: expect.any(Error) }]);
            expect(String((reported[0].error as Error).message)).not.toContain('p-bob');
        });

        it('a read that throws is no section, reported', async () => {
            connection = async () => { throw new Error('stats'); };
            const report = await setup().prepare('bug', 'x');
            expect(report.request.diagnostics.connection).toBeNull();
            expect(reported.map(r => r.where)).toEqual(['bug-report-connection']);
        });

        it('the Sentry fallback attaches the event log beside the report', async () => {
            connection = async () => connectionSection();
            eventLog = [{ t: 10, room: 'party', dir: 'recv', kind: 'presence', peer: 'P1' }];
            const service = setup();
            const outcome = service.send(await service.prepare('bug', 'x'));
            answerPmdRequest(await sentPmdApi(http, 'POST', URL), { status: 500 });
            await expect(outcome).resolves.toEqual({ outcome: 'fallback-sent' });
            const [{ attachments }] = captureFeedback.mock.calls[0] as unknown as [{ attachments: { filename: string; data: string }[] }];
            expect(attachments.map(file => file.filename)).toEqual(['bug-report.json', 'mp-event-log.json']);
            expect(JSON.parse(attachments[1].data)).toEqual(eventLog);
            expect(JSON.parse(attachments[0].data).diagnostics.connection).toEqual(connectionSection());
        });
    });

    it('files the report and answers the ticket id; a signed-in send goes on the session cookies', async () => {
        signedIn.set(true);
        user.set({ id: 7 });
        const service = setup();
        const report = await service.prepare('bug', 'it broke');
        const outcome = service.send(report);
        expect(service.send(report)).toBe(outcome);
        const sent = answerPmdRequest(await sentPmdApi(http, 'POST', URL), { status: 201, body: { ticketId: 6400 } });
        await expect(outcome).resolves.toEqual({ outcome: 'sent', ticketId: 6400 });
        expect(sent.request.body).toEqual(report.request);
        expect(sent.request.withCredentials).toBe(true);
        expect(captureFeedback).not.toHaveBeenCalled();
    });

    it('a 2xx it cannot read was still filed, and is not sent again', async () => {
        const service = setup();
        const outcome = service.send(await service.prepare('bug', 'x'));
        answerPmdRequestUnreadable(await sentPmdApi(http, 'POST', URL), '<html>', 201);
        await expect(outcome).resolves.toEqual({ outcome: 'sent', ticketId: null });
        expect(captureFeedback).not.toHaveBeenCalled();
    });

    it('an old server\'s 404 falls back to Sentry feedback with the same text and diagnostics', async () => {
        const service = setup();
        const report = await service.prepare('bug', 'the stairs vanished');
        const outcome = service.send(report);
        answerPmdRequest(await sentPmdApi(http, 'POST', URL), { status: 404, body: { message: 'Cannot POST /api/pmd/reports/bug' } });
        await expect(outcome).resolves.toEqual({ outcome: 'fallback-sent' });
        expect(captureFeedback).toHaveBeenCalledTimes(1);
        expect(captureFeedback).toHaveBeenCalledWith({
            message: 'the stairs vanished',
            tags: { report: 'bug-report', kind: 'bug', fallback: 'no-route', build: '2026.12.12+abc1234' },
            attachments: [
                { filename: 'bug-report.json', data: JSON.stringify(report.request), contentType: 'application/json' },
                { filename: 'mp-event-log.json', data: '[]', contentType: 'application/json' },
            ],
        });
    });

    it.each<[FeedbackOutcome]>([['blocked'], ['unavailable']])('then to copy when the feedback is %s', async feedback => {
        captureFeedback.mockResolvedValueOnce(feedback);
        const service = setup();
        const outcome = service.send(await service.prepare('bug', 'the stairs vanished'));
        answerPmdRequest(await sentPmdApi(http, 'POST', URL), { status: 404 });
        const result = await outcome;
        expect(result.outcome).toBe('fallback-copy');
        expect(result).toMatchObject({ text: expect.stringContaining('text: the stairs vanished') });
    });

    it('a tracker that throws is the copy fallback too, never a rejection', async () => {
        captureFeedback.mockRejectedValueOnce(new Error('sdk'));
        const service = setup();
        const outcome = service.send(await service.prepare('bug', 'x'));
        answerPmdRequest(await sentPmdApi(http, 'POST', URL), { status: 405 });
        await expect(outcome).resolves.toMatchObject({ outcome: 'fallback-copy' });
    });

    it.each<[string, { status: number; body?: unknown }, string]>([
        ['405', { status: 405 }, 'no-route'],
        ['503 reports-closed', { status: 503, body: { message: 'reports-closed' } }, 'reports-closed'],
        ['500', { status: 500 }, 'server-error'],
        ['400', { status: 400, body: { message: ['diagnostics: unknown key'] } }, 'refused'],
    ])('%s falls back, tagged %s', async (_name, reply, reason) => {
        const service = setup();
        const outcome = service.send(await service.prepare('question', ''));
        answerPmdRequest(await sentPmdApi(http, 'POST', URL), reply);
        await expect(outcome).resolves.toEqual({ outcome: 'fallback-sent' });
        expect(captureFeedback).toHaveBeenCalledWith(expect.objectContaining({
            message: ISSUE_REPORT_NO_MESSAGE,
            tags: expect.objectContaining({ fallback: reason, kind: 'question' }),
        }));
    });

    it('a 429 report-limit is not a fallback, and neither is the throttle', async () => {
        const service = setup();
        const limited = service.send(await service.prepare('bug', 'x'));
        answerPmdRequest(await sentPmdApi(http, 'POST', URL), { status: 429, body: { message: 'report-limit' } });
        await expect(limited).resolves.toEqual({ outcome: 'report-limit' });

        const throttled = service.send(await service.prepare('bug', 'x'));
        answerPmdRequest(await sentPmdApi(http, 'POST', URL), { status: 429, body: { message: 'ThrottlerException: Too Many Requests' } });
        await expect(throttled).resolves.toEqual({ outcome: 'rate-limited' });
        expect(captureFeedback).not.toHaveBeenCalled();
    });

    it('no answer at all is offline, and not a fallback', async () => {
        const service = setup();
        const outcome = service.send(await service.prepare('bug', 'x'));
        failPmdRequestOffline(await sentPmdApi(http, 'POST', URL));
        await expect(outcome).resolves.toEqual({ outcome: 'offline' });
        expect(captureFeedback).not.toHaveBeenCalled();
    });

    it('a build with no server asks nothing of anyone, and offers the copy', async () => {
        const service = setup(false);
        const result = await service.send(await service.prepare('bug', 'x'));
        expect(result.outcome).toBe('fallback-copy');
        http.expectNone({ method: 'POST', url: URL });
        expect(captureFeedback).not.toHaveBeenCalled();
    });

    describe('the account changing', () => {
        it('before Send: nothing is sent, and the dialog is told to prepare again', async () => {
            const service = setup();
            const report = await service.prepare('bug', 'x');
            signedIn.set(true);
            user.set({ id: 9 });
            version.set(2);
            await expect(service.send(report)).resolves.toEqual({ outcome: 'account-changed' });
            http.expectNone({ method: 'POST', url: URL });
            expect(captureFeedback).not.toHaveBeenCalled();
        });

        it.each<[string, () => Subject<void>]>([
            ['a new session here', () => sessionStarted],
            ['another tab switching accounts', () => sessionElsewhere],
        ])('mid-send (%s): the request is dropped and nothing falls back', async (_name, announce) => {
            signedIn.set(true);
            user.set({ id: 7 });
            const service = setup();
            const outcome = service.send(await service.prepare('bug', 'x'));
            const sent = await sentPmdApi(http, 'POST', URL);
            user.set({ id: 8 });
            version.set(2);
            announce().next();
            await expect(outcome).resolves.toEqual({ outcome: 'account-changed' });
            expect(sent.cancelled).toBe(true);
            expect(captureFeedback).not.toHaveBeenCalled();
        });

        it('mid-send with no announcement: a refusal after the switch is not filed elsewhere', async () => {
            signedIn.set(true);
            user.set({ id: 7 });
            const service = setup();
            const outcome = service.send(await service.prepare('bug', 'x'));
            const sent = await sentPmdApi(http, 'POST', URL);
            signedIn.set(false);
            user.set(null);
            version.set(2);
            answerPmdRequest(sent, { status: 503 });
            await expect(outcome).resolves.toEqual({ outcome: 'account-changed' });
            expect(captureFeedback).not.toHaveBeenCalled();
        });

        it('a report api-time filed before the switch stays filed', async () => {
            signedIn.set(true);
            user.set({ id: 7 });
            const service = setup();
            const outcome = service.send(await service.prepare('bug', 'x'));
            const sent = await sentPmdApi(http, 'POST', URL);
            version.set(2);
            answerPmdRequest(sent, { status: 201, body: { ticketId: 12 } });
            await expect(outcome).resolves.toEqual({ outcome: 'sent', ticketId: 12 });
        });
    });
});
