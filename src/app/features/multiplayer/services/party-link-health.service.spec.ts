import { TestBed } from '@angular/core/testing';
import { CrashReportService } from '../../../core/services/crash-report/crash-report.service';
import type { IssueReportSummary } from '../lib/issue-report';
import type { LinkDegradedKind } from '../lib/link-health';
import { IssueSummaryService } from './issue-summary.service';
import { MpEventLogService } from './mp-event-log.service';
import { LINK_HEALTH_WHERE, PartyLinkHealthService } from './party-link-health.service';

/**
 * The automatic "Party link degraded" report (owner 2026-12-02): one Sentry
 * warning per trip, with the same anonymised summary and tags Send a report
 * carries. The once-per-session limit is the monitor's (`link-health.spec`,
 * `mp-event-log-health.spec`); this is what a trip sends.
 */

const SUMMARY = {
    build: '2026.12.02+abc1234',
    reportTag: '3fa9c2e1',
    party: { active: true, size: 2 },
    inWorld: false,
    location: 'dungeon',
    floor: 3,
    isHost: false,
    links: [{ room: 'party', peer: 'P1', samples: 6, medianMs: 420, jitterMs: 40, route: 'relayed', relayProtocol: 'tcp', session: null }],
    chat: { unlocked: true, ui: 'show' },
    hostChanges: 0,
    desyncs: 0,
    recentDesyncs: [],
    recoveries: 0,
    connectivity: { routes: [], relayProtocols: [], localCandidates: ['relay'], turn: true, rejoin: null },
    intentDelivery: null,
    turnClock: null,
    health: {
        rates: [],
        buffered: [],
        drops: { graceful: 0, 'ice-disconnected': 0, 'ice-failed': 0, unbound: 0, stalled: 0 },
        rejoins: { rejoining: 0, rejoined: 0, empty: 0, offline: 0, full: 0 },
        rejoinHistory: [],
        degraded: { tripped: ['ping'], active: ['ping'] },
    },
    world: { state: 'off', reason: null, unavailable: null, transitions: [] },
    attempts: [],
    log: { entries: 0, dropped: 0, sessionMs: 0, traffic: { party: { send: 0, recv: 0 }, world: { send: 0, recv: 0 } } },
} satisfies IssueReportSummary;

function setup(admitted: Record<string, string> | null = { budget_kind: 'link-degraded:ping', sample_rate: '0.1' }) {
    const eventLog: { onLinkDegraded?: (kind: LinkDegradedKind) => void } = {};
    const summary = vi.fn(async (): Promise<IssueReportSummary> => SUMMARY);
    const crashReports = {
        captureMessage: vi.fn(),
        admitDegradation: vi.fn((_where: string, _message: string) => admitted),
        reportRejection: vi.fn(() => () => undefined),
    };
    TestBed.configureTestingModule({
        providers: [
            { provide: MpEventLogService, useValue: eventLog },
            { provide: IssueSummaryService, useValue: { summary } },
            { provide: CrashReportService, useValue: crashReports },
        ],
    });
    return { service: TestBed.inject(PartyLinkHealthService), eventLog, summary, crashReports };
}

afterEach(() => TestBed.resetTestingModule());

describe('PartyLinkHealthService', () => {
    it('arms nothing until started, and starts once', () => {
        const { service, eventLog } = setup();
        expect(eventLog.onLinkDegraded).toBeUndefined();
        service.start();
        const listener = eventLog.onLinkDegraded;
        service.start();
        expect(eventLog.onLinkDegraded).toBe(listener);
    });

    it('sends one warning per trip, grouped by kind, with the summary\'s tags and the summary itself', async () => {
        const { service, eventLog, summary, crashReports } = setup();
        service.start();
        eventLog.onLinkDegraded!('ping');
        await vi.waitFor(() => expect(crashReports.captureMessage).toHaveBeenCalledTimes(1));
        expect(summary).toHaveBeenCalledTimes(1);
        const [message, context] = crashReports.captureMessage.mock.calls[0] as unknown as [string, {
            tags: Record<string, string>; extra: { summary: string }; fingerprint: string[]; level: string;
        }];
        expect(message).toBe('Party link degraded: ping');
        expect(context.level).toBe('warning');
        expect(context.fingerprint).toEqual([LINK_HEALTH_WHERE, 'ping']);
        expect(crashReports.admitDegradation).toHaveBeenCalledWith(LINK_HEALTH_WHERE, 'Party link degraded: ping');
        expect(context.tags).toMatchObject({
            kind: 'ping',
            where: LINK_HEALTH_WHERE,
            budget_kind: 'link-degraded:ping',
            sample_rate: '0.1',
            party_tag: '3fa9c2e1',
            relay_protocol: 'tcp',
            'route.worst': 'relayed',
        });
        for (const value of Object.values(context.tags)) expect(typeof value).toBe('string');
        expect(JSON.parse(context.extra.summary)).toEqual(SUMMARY);
    });

    it('a trip the crash reporter\'s budget withholds sends nothing and builds no summary (owner 2026-12-03)', async () => {
        const { service, eventLog, summary, crashReports } = setup(null);
        service.start();
        eventLog.onLinkDegraded!('hash');
        await vi.waitFor(() => expect(crashReports.admitDegradation).toHaveBeenCalledWith(LINK_HEALTH_WHERE, 'Party link degraded: hash'));
        await Promise.resolve();
        expect(summary).not.toHaveBeenCalled();
        expect(crashReports.captureMessage).not.toHaveBeenCalled();
    });

    it('lets go of the event log when the app is torn down', () => {
        const { service, eventLog } = setup();
        service.start();
        TestBed.resetTestingModule();
        expect(eventLog.onLinkDegraded).toBeUndefined();
    });
});
