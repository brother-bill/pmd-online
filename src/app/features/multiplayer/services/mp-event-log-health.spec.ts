import { TestBed } from '@angular/core/testing';
import { afterEach, beforeEach, describe, expect, it, vi, type MockInstance } from 'vitest';
import { BALANCE } from '../../../shared/config/balance.config';
import { CrashReportService } from '../../../core/services/crash-report/crash-report.service';
import type { DesyncCause } from '../lib/floor-desync';
import { MpEventLogService } from './mp-event-log.service';

/**
 * Link health in the event log (owner 2026-12-02, ticket 5337): the party's
 * report tag, each link's ping over the session, messages per second by
 * kind, each data channel's send buffer, drops and rejoins, and the one
 * automatic report per kind per session. Every input is something the party
 * already does; nothing here sends.
 */

const BOB = 'bobBBBBBBBBBBBBBBBBB';
const CAROL = 'carolCCCCCCCCCCCCCCC';

/** Just enough of a peer connection for the observer, with a data channel whose buffer a test sets. */
class FakePeerConnection extends EventTarget {
    static built: FakePeerConnection[] = [];
    iceConnectionState: RTCIceConnectionState = 'new';
    connectionState: RTCPeerConnectionState = 'new';
    iceGatheringState: RTCIceGatheringState = 'new';
    signalingState: RTCSignalingState = 'stable';
    stats = new Map<string, unknown>();
    /** An open channel: `sendBacklog` reads only an open one. */
    readonly channel = { bufferedAmount: 0, readyState: 'open' };

    constructor() {
        super();
        FakePeerConnection.built.push(this);
    }

    setRemoteDescription(): Promise<void> { return Promise.resolve(); }
    addIceCandidate(): Promise<void> { return Promise.resolve(); }
    getStats(): Promise<Map<string, unknown>> { return Promise.resolve(this.stats); }
    createDataChannel(): RTCDataChannel { return this.channel as unknown as RTCDataChannel; }

    ice(state: RTCIceConnectionState): void {
        this.iceConnectionState = state;
        this.dispatchEvent(new Event('iceconnectionstatechange'));
    }
}

/** A selected pair through a TURN relay reached over `relayProtocol`. */
function relayedPair(relayProtocol: 'udp' | 'tcp' | 'tls'): Map<string, unknown> {
    const entries: Record<string, unknown>[] = [
        { id: 'L1', type: 'local-candidate', candidateType: 'relay', protocol: 'udp', relayProtocol, address: '198.51.100.9' },
        { id: 'R1', type: 'remote-candidate', candidateType: 'srflx', address: '203.0.113.77' },
        { id: 'CP1', type: 'candidate-pair', localCandidateId: 'L1', remoteCandidateId: 'R1' },
        { id: 'T1', type: 'transport', selectedCandidatePairId: 'CP1' },
    ];
    return new Map(entries.map(entry => [entry['id'] as string, entry]));
}

describe('MpEventLogService — link health (owner 2026-12-02)', () => {
    let log: MpEventLogService;
    let Observed: typeof RTCPeerConnection;
    let breadcrumbs: MockInstance<CrashReportService['connectivityBreadcrumb']>;

    /** A link to `peerId` whose offering side made its data channel, connected and named. */
    const connect = async (peerId: string, relayProtocol?: 'udp' | 'tcp' | 'tls'): Promise<FakePeerConnection> => {
        const pc = new Observed() as unknown as FakePeerConnection;
        pc.createDataChannel();
        if (relayProtocol) pc.stats = relayedPair(relayProtocol);
        pc.ice('checking');
        pc.ice('connected');
        await vi.advanceTimersByTimeAsync(0);
        log.bindPeerConnection(peerId, pc);
        log.system('party', 'peerJoin', { peer: peerId });
        return pc;
    };

    beforeEach(() => {
        vi.useFakeTimers({ now: 1_000_000 });
        FakePeerConnection.built = [];
        TestBed.configureTestingModule({});
        log = TestBed.inject(MpEventLogService);
        Observed = log.peerConnectionClass(FakePeerConnection as unknown as typeof RTCPeerConnection)!;
        vi.spyOn(TestBed.inject(CrashReportService), 'captureDegradation').mockImplementation(() => undefined);
        breadcrumbs = vi.spyOn(TestBed.inject(CrashReportService), 'connectivityBreadcrumb');
    });

    afterEach(() => {
        vi.useRealTimers();
        vi.restoreAllMocks();
        TestBed.resetTestingModule();
    });

    describe('the report tag', () => {
        it('is minted by a create, held by nobody on a join until it is heard, and rides every breadcrumb', () => {
            log.beginAttempt('create');
            const tag = log.reportTag();
            expect(tag).toMatch(/^[0-9a-f]{8}$/);
            expect(breadcrumbs.mock.calls.at(-1)?.[0]).toMatchObject({ event: 'attempt-start', facts: { party_tag: tag } });
            expect(log.summary().health.reportTag).toBe(tag);

            log.beginAttempt('join');
            expect(log.reportTag()).toBeNull();
            expect(breadcrumbs.mock.calls.at(-1)?.[0].facts).toBeUndefined();
            log.hearReportTag('0000beef');
            expect(log.reportTag()).toBe('0000beef');
            // Two tags meet: every member keeps the lower.
            log.hearReportTag('ffff0000');
            expect(log.reportTag()).toBe('0000beef');
            log.hearReportTag('00000001');
            expect(log.reportTag()).toBe('00000001');
            // Not a tag: ignored.
            log.hearReportTag('K7MQ2Z');
            expect(log.reportTag()).toBe('00000001');
            expect(log.snapshot().filter(entry => entry.kind === 'report-tag').map(entry => entry.detail))
                .toEqual([tag, '0000beef', '00000001']);
        });

        it('is kept after the party ends, so a report sent just after leaving still matches', () => {
            log.beginAttempt('create');
            const tag = log.reportTag();
            log.system('party', 'leave');
            log.endAttempt();
            expect(log.reportTag()).toBe(tag);
        });
    });

    it('keeps each link\'s game ping over the whole session, not the last twelve', () => {
        for (let i = 0; i < 100; i++) log.rtt('party', BOB, i === 50 ? 1_500 : 60 + (i % 5));
        log.rtt('world', null, 40);
        const pings = log.summary().health.pings;
        expect(pings).toEqual([
            { room: 'party', peer: 'P1', samples: 100, minMs: 60, medianMs: expect.any(Number), maxMs: 1_500 },
            { room: 'world', peer: 'relay', samples: 1, minMs: 40, medianMs: 40, maxMs: 40 },
        ]);
        expect(Math.abs(pings[0].medianMs! - 62)).toBeLessThanOrEqual(5);
        // The last-twelve figures are unchanged.
        expect(log.summary().rtt.find(link => link.room === 'party')?.samples).toBe(12);
    });

    it('counts messages per second by kind over the last 30 s, sent and received', () => {
        for (let s = 0; s < 30; s++) {
            if (s > 0) vi.advanceTimersByTime(1_000);
            log.send('party', 'presence', { x: 1 });
            log.recv('party', 'presence', { x: 1 }, BOB);
            log.recv('party', 'presence', { x: 1 }, CAROL);
        }
        expect(log.summary().health.rates).toEqual([{ room: 'party', kind: 'presence', sendPerS: 1, recvPerS: 2 }]);
    });

    it('reads each link\'s send buffer: the largest this session, and what it holds now', async () => {
        const pc = await connect(BOB);
        pc.channel.bufferedAmount = 70_000;
        log.send('party', 'event', {});
        pc.channel.bufferedAmount = 1_200;
        vi.advanceTimersByTime(1_000);
        log.send('party', 'event', {});
        expect(log.summary().health.buffered).toEqual([{ peer: 'P1', currentBytes: 1_200, maxBytes: 70_000 }]);
        // Reading a buffer sends nothing.
        expect(breadcrumbs.mock.calls.some(([crumb]) => crumb.event === 'socket-change')).toBe(false);
    });

    it('reads the answering side\'s buffer too, whose channel arrives on `datachannel`', async () => {
        const pc = new Observed() as unknown as FakePeerConnection;
        const channel = { bufferedAmount: 4_096, readyState: 'open' };
        pc.dispatchEvent(Object.assign(new Event('datachannel'), { channel }));
        log.bindPeerConnection(BOB, pc);
        log.system('party', 'peerJoin', { peer: BOB });
        expect(log.summary().health.buffered).toEqual([{ peer: 'P1', currentBytes: 4_096, maxBytes: 4_096 }]);
    });

    it('counts link drops by cause, and the rejoin statuses with their history', async () => {
        await connect(BOB);
        log.system('party', 'peerLeave', { peer: BOB });
        await connect(CAROL);
        log.noteSendStall(CAROL, 'event');
        log.system('party', 'peerLeave', { peer: CAROL });
        log.rejoin('rejoining');
        vi.advanceTimersByTime(2_500);
        log.rejoin('rejoined');
        log.rejoin('follow dungeon');
        log.rejoin('idle');
        const health = log.summary().health;
        expect(health.drops).toEqual({ graceful: 1, 'ice-disconnected': 0, 'ice-failed': 0, unbound: 0, stalled: 1 });
        expect(health.rejoins).toEqual({ rejoining: 1, rejoined: 1 });
        expect(health.rejoinHistory.map(step => step.state)).toEqual(['rejoining', 'rejoined', 'follow dungeon', 'idle']);
        expect(health.rejoinHistory[1].t - health.rejoinHistory[0].t).toBe(2_500);
    });

    it('keeps the rejoin history to its cap, newest last', () => {
        for (let i = 0; i < BALANCE.partyLinkHealth.rejoinHistoryCap + 5; i++) log.rejoin(i % 2 ? 'rejoined' : 'rejoining');
        expect(log.summary().health.rejoinHistory).toHaveLength(BALANCE.partyLinkHealth.rejoinHistoryCap);
    });

    describe('a floor desync (2026-12-29)', () => {
        const desync = (cause: DesyncCause, floor: number, round: number, stopped = true) =>
            log.noteFloorDesync('desync', round, undefined, { cause, floor, stopped });
        const lines = (kind: string) => log.snapshot().filter(entry => entry.kind === kind).map(entry => entry.detail);

        it('names its cause, and how its resync ended, on the log line and the breadcrumb', () => {
            log.beginAttempt('create');
            const attempt = breadcrumbs.mock.calls.at(-1)![0].attempt;
            desync('round-gap', 3, 12);
            log.noteFloorResync('yes', 240);
            expect(lines('floor-desync')).toEqual(['cause=desync desync_cause=round-gap floor=3 stopped=yes round=12']);
            expect(lines('floor-resync')).toEqual(['desync_cause=round-gap floor=3 resynced=yes resync_ms=240']);
            expect(breadcrumbs.mock.calls.slice(-2).map(([crumb]) => crumb)).toEqual([
                { event: 'floor-desync', attempt, facts: { cause: 'desync', desync_cause: 'round-gap', floor: '3', stopped: 'yes', round: '12' } },
                { event: 'floor-resync', attempt, facts: { desync_cause: 'round-gap', floor: '3', resynced: 'yes', resync_ms: '240' } },
            ]);
        });

        it('keeps the last few with their floor and round, whatever floor comes after', () => {
            for (let floor = 1; floor <= BALANCE.mpDesyncHistoryCap + 2; floor++) desync('own-gap', floor, floor * 10);
            log.noteFloorResync('no', 10_000);
            desync('history-gone', 9, 4, false);
            // The floor is left: its host and its desync go, the history stays.
            log.noteFloor(null, null, false);
            const kept = log.summary().recentDesyncs;
            expect(kept).toHaveLength(BALANCE.mpDesyncHistoryCap);
            expect(kept.slice(-2)).toEqual([
                { cause: 'own-gap', floor: 7, round: 70, stopped: true, resync: { outcome: 'no', ms: 10_000 } },
                { cause: 'history-gone', floor: 9, round: 4, stopped: false, resync: null },
            ]);
        });
    });

    describe('the automatic report', () => {
        it('fires once per kind per session, the first time a link stays bad, and logs it', async () => {
            const degraded = vi.fn();
            log.onLinkDegraded = degraded;
            const pc = await connect(BOB);
            pc.channel.bufferedAmount = BALANCE.partyLinkHealth.bufferedBytes + 1;
            for (let s = 0; s <= 30; s++) {
                log.send('party', 'event', {});
                vi.advanceTimersByTime(1_000);
            }
            for (let i = 0; i < 6; i++) log.rejoin('rejoining');
            log.noteFloorDesync('hash-mismatch', 7, 8);
            log.noteFloorDesync('hash-mismatch', 9, 10);
            // A desync that is not a hash mismatch is not this kind.
            log.noteFloorDesync('desync', 9);
            expect(degraded.mock.calls).toEqual([['buffer'], ['rejoins'], ['hash']]);
            expect(log.snapshot().filter(entry => entry.kind === 'link-degraded').map(entry => entry.detail))
                .toEqual(['buffer', 'rejoins', 'hash']);
            expect(log.summary().health.degraded).toEqual({
                tripped: ['buffer', 'rejoins', 'hash'],
                active: ['buffer', 'rejoins', 'hash'],
            });
        });

        it('trips on a high game ping that lasts the window, and not on one bad ping', async () => {
            const degraded = vi.fn();
            log.onLinkDegraded = degraded;
            await connect(BOB);
            log.rtt('party', BOB, 3_000);
            for (let i = 0; i < 6; i++) {
                vi.advanceTimersByTime(BALANCE.partyPingProbeMs);
                log.rtt('party', BOB, 80);
            }
            expect(degraded).not.toHaveBeenCalled();
            for (let i = 0; i <= 6; i++) {
                vi.advanceTimersByTime(BALANCE.partyPingProbeMs);
                log.rtt('party', BOB, BALANCE.partyLinkHealth.pingMedianMs + 200);
            }
            expect(degraded.mock.calls).toEqual([['ping']]);
            expect(log.linkHint().kinds).toEqual(['ping']);
        });
    });

    it('tells the Co-op hint whether a live link is relayed over TCP', async () => {
        await connect(BOB, 'udp');
        expect(log.linkHint()).toEqual({ kinds: [], relayedOverTcp: false });
        await connect(CAROL, 'tcp');
        expect(log.linkHint().relayedOverTcp).toBe(true);
        expect(log.summary().connectivity.relayProtocols).toEqual([
            { peer: 'P1', protocol: 'udp' },
            { peer: 'P2', protocol: 'tcp' },
        ]);
        log.system('party', 'peerLeave', { peer: CAROL });
        expect(log.linkHint().relayedOverTcp).toBe(false);
    });

    it('keeps a link\'s TURN transport across an ICE restart whose reports name no protocol (#5342)', async () => {
        const pc = await connect(BOB, 'tcp');
        expect(log.linkHint().relayedOverTcp).toBe(true);
        const restart = pc as unknown as RTCPeerConnection;
        // The restart's steps (`peer-link-upkeep.ts`): relayed before and after,
        // with no relay protocol read on either.
        log.linkUpkeepSink.report(restart, 'start from relayed', 'relayed');
        log.linkUpkeepSink.report(restart, 'answered');
        log.linkUpkeepSink.report(restart, 'relayed → relayed', 'relayed');
        expect(log.linkHint()).toEqual({ kinds: [], relayedOverTcp: true });
        expect(log.summary().connectivity.relayProtocols).toEqual([{ peer: 'P1', protocol: 'tcp' }]);

        // A restart that names a new transport replaces it; one that leaves the relay clears it.
        log.linkUpkeepSink.report(restart, 'relayed tcp → relayed udp', 'relayed', 'udp');
        expect(log.linkHint().relayedOverTcp).toBe(false);
        log.linkUpkeepSink.report(restart, 'relayed udp → relayed tls', 'relayed', 'tls');
        expect(log.linkHint().relayedOverTcp).toBe(true);
        log.linkUpkeepSink.report(restart, 'relayed tls → direct-nat', 'direct-nat');
        expect(log.linkHint().relayedOverTcp).toBe(false);
        expect(log.summary().connectivity.relayProtocols).toEqual([]);
    });
});
