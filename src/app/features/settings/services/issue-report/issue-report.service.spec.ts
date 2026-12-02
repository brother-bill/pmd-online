import { TestBed } from '@angular/core/testing';
import type { JoinAttemptDiagnostics, PartyConnectionDiagnostics } from '../../../multiplayer/lib/connection-diagnostics';
import { UNKNOWN_LINK } from '../../../multiplayer/lib/connection-diagnostics';
import { BuildVersionService } from '../../../../core/services/build-version/build-version.service';
import { CrashReportService } from '../../../../core/services/crash-report/crash-report.service';
import { FloorSyncService } from '../../../multiplayer/services/floor-sync.service';
import { MpEventLogService } from '../../../multiplayer/services/mp-event-log.service';
import { PartySessionService } from '../../../multiplayer/services/party-session.service';
import { WorldAvailabilityService } from '../../../multiplayer/services/world-availability.service';
import { IssueReportService } from './issue-report.service';

/**
 * Send a report carries the party connection attempts whether or not a
 * party is active — a failed or ended join is the case it exists for — and
 * the room identifier `connectionDiagnostics` holds for Party Status never
 * leaves in an attachment, the copy text or a tag.
 */

const CODE = 'K7MQ2Z';
const ROOM_ID = `party-${CODE}`;
const RELAY_URL = 'wss://relay.example.test/?token=RELAY-SENTINEL';
const T0 = Date.parse('2026-10-04T12:00:00.000Z');

function failedAttempt(ordinal = 1): JoinAttemptDiagnostics {
    return {
        ordinal,
        intent: 'join',
        startedAt: T0,
        endedAt: T0 + 30_000,
        measuredAt: T0 + 30_000,
        sockets: ['open'],
        turn: 'ok',
        connectedPeers: 0,
        failure: 'pairing',
        observerAvailable: true,
        connections: [
            {
                pc: 'pc1',
                pairing: true,
                measuredAt: T0 + 9_000,
                signalling: 'stable',
                gathering: 'complete',
                ice: 'failed',
                connection: 'failed',
                transitions: [],
                local: { host: 1, srflx: 1, prflx: 0, relay: 0 },
                remote: { host: 0, srflx: 0, prflx: 0, relay: 0 },
                remoteApplied: { host: 0, mdns: 0, srflx: 0, prflx: 0, relay: 0 },
                stats: 'unavailable',
                link: { ...UNKNOWN_LINK },
            },
        ],
    };
}

function diagnostics(attempts: JoinAttemptDiagnostics[]): PartyConnectionDiagnostics {
    return {
        roomId: ROOM_ID,
        attempts,
        measuredAt: new Date(T0 + 31_000).toISOString(),
        joinedBy: null,
        firstPeerAfterJoinMs: null,
        relays: [{ url: RELAY_URL, state: 'open' }],
        peers: [],
    };
}

const DELIVERY = { pending: 1, oldestAgeMs: 900, maxTries: 2, resends: 3, giveUps: 4, buffered: 0 };

function setup(opts: {
    active: boolean;
    read: () => Promise<PartyConnectionDiagnostics>;
    stored?: JoinAttemptDiagnostics[];
    where?: { location: 'hub' | 'dungeon'; floor: number };
}) {
    const session = {
        isActive: () => opts.active,
        peers: () => [],
        inWorld: () => false,
        localWhereabouts: () => opts.where ?? { location: 'hub' as const, floor: 0 },
        connectionDiagnostics: vi.fn(opts.read),
        worldState: () => ({ state: 'lost' as const, reason: 'lost' as const }),
        worldTransitions: () => [
            { at: Date.UTC(2026, 11, 2, 18, 40), state: 'in' as const, reason: null },
            { at: Date.UTC(2026, 11, 2, 18, 41), state: 'lost' as const, reason: 'lost' },
        ],
    };
    const eventLog = {
        summary: () => ({
            entries: 0,
            dropped: 0,
            sessionMs: 1,
            traffic: { party: { send: 0, recv: 0 }, world: { send: 0, recv: 0 } },
            rtt: [],
            host: null,
            hostChanges: 0,
            desyncs: 0,
            recoveries: 0,
        }),
        snapshot: () => [{ t: 1, room: 'party', dir: 'sys', kind: 'leave' }],
        alias: () => 'P1',
        attemptSnapshots: vi.fn(() => opts.stored ?? []),
    };
    const crashReports = { captureFeedback: vi.fn(async () => 'sent' as const) };
    const floorSync = {
        intentDeliveryStats: vi.fn(() => ({ ...DELIVERY })),
        roundDiagnostics: () => null,
        turnClocks: () => new Map<string, number>(),
    };
    TestBed.configureTestingModule({
        providers: [
            { provide: PartySessionService, useValue: session },
            { provide: MpEventLogService, useValue: eventLog },
            { provide: BuildVersionService, useValue: { version: () => 'dev' } },
            { provide: CrashReportService, useValue: crashReports },
            { provide: FloorSyncService, useValue: floorSync },
            { provide: WorldAvailabilityService, useValue: { cause: () => 'socket-lost' } },
        ],
    });
    return { service: TestBed.inject(IssueReportService), session, eventLog, crashReports };
}

afterEach(() => TestBed.resetTestingModule());

describe('IssueReportService', () => {
    it('reads the attempts after the party has ended, and reports them', async () => {
        const { service, session } = setup({ active: false, read: async () => diagnostics([failedAttempt()]) });
        const report = await service.prepare('could not join');
        expect(session.connectionDiagnostics).toHaveBeenCalledTimes(1);
        expect(report.summary.party).toEqual({ active: false, size: 1 });
        expect(report.summary.attempts).toHaveLength(1);
        expect(report.summary.attempts[0]).toMatchObject({ state: 'ended', failure: 'pairing', turn: 'ok' });
        expect(report.summary.attempts[0].connections[0]).toMatchObject({ role: 'attempt', ice: 'failed', selected: null });
    });

    it('carries the world state, why Zosma reads unavailable and its last changes (owner 2026-12-02)', async () => {
        const { service } = setup({ active: false, read: async () => diagnostics([]) });
        const report = await service.prepare('Zosma said unavailable');
        expect(report.summary.world).toEqual({
            state: 'lost',
            reason: 'lost',
            unavailable: 'socket-lost',
            transitions: [
                { at: '2026-12-02T18:40:00.000Z', state: 'in', reason: null },
                { at: '2026-12-02T18:41:00.000Z', state: 'lost', reason: 'lost' },
            ],
        });
    });

    it('falls back to the event log\'s copy when the live read fails', async () => {
        const { service, eventLog } = setup({
            active: true,
            read: async () => {
                throw new Error('getStats exploded');
            },
            stored: [failedAttempt(4)],
        });
        const report = await service.prepare('');
        expect(eventLog.attemptSnapshots).toHaveBeenCalled();
        expect(report.summary.attempts.map(a => a.ordinal)).toEqual([4]);
    });

    it('sends the attempts in issue-summary.json beside the untouched event log, and copies the same', async () => {
        const { service, crashReports } = setup({ active: false, read: async () => diagnostics([failedAttempt()]) });
        const report = await service.prepare('');
        await service.send(report);
        const sent = crashReports.captureFeedback.mock.calls[0] as unknown as [
            { attachments: { filename: string; data: string }[]; tags: Record<string, string> },
        ];
        const { attachments, tags } = sent[0];
        expect(attachments.map(file => file.filename)).toEqual(['issue-summary.json', 'mp-event-log.json']);
        expect(JSON.parse(attachments[1].data)).toEqual(report.log);
        const attached = JSON.parse(attachments[0].data).attempts;
        expect(attached).toEqual(report.summary.attempts);
        expect(JSON.parse(service.text(report)).summary.attempts).toEqual(attached);

        for (const out of [...attachments.map(file => file.data), service.text(report), JSON.stringify(tags)]) {
            expect(out).not.toContain(ROOM_ID);
            expect(out).not.toContain(CODE);
            expect(out).not.toContain('RELAY-SENTINEL');
        }
    });

    it('on a floor, reports the upstream intent delivery counts and tags the give-ups', async () => {
        const { service, crashReports } = setup({
            active: true,
            read: async () => diagnostics([]),
            where: { location: 'dungeon', floor: 3 },
        });
        const report = await service.prepare('');
        expect(report.summary.intentDelivery).toEqual(DELIVERY);
        await service.send(report);
        const sent = crashReports.captureFeedback.mock.calls[0] as unknown as [{ tags: Record<string, string> }];
        expect(sent[0].tags['intent.giveups']).toBe('3+');
    });

    it('off a floor, carries no intent delivery counts', async () => {
        const { service } = setup({ active: true, read: async () => diagnostics([]) });
        const report = await service.prepare('');
        expect(report.summary.intentDelivery).toBeNull();
    });
});
