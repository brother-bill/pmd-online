import { BALANCE } from '../../../shared/config/balance.config';
import { CrashReportService } from '../../../core/services/crash-report/crash-report.service';
import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { afterEach, beforeEach, describe, expect, it, vi, type MockInstance } from 'vitest';
import { FloorSyncService } from './floor-sync.service';
import { MpEventLogService } from './mp-event-log.service';

/**
 * Connectivity OUTCOME telemetry: the sampled `Party connection paired`, the
 * `no-peer` join failure, and link drops with recovery and host migration.
 * The party service's inputs are replayed as it makes them (`beginAttempt`,
 * `bindPeerConnection` and the `peerJoin` / `peerLeave` system entries), and
 * the links are fake `RTCPeerConnection`s built through the log's observer.
 */

/** Raw peer ids: real Trystero ids are 20 alphanumerics, and none may reach a tag. */
const ALICE = 'aliceAAAAAAAAAAAAAAA';
const BOB = 'bobBBBBBBBBBBBBBBBBB';
const CAROL = 'carolCCCCCCCCCCCCCCC';

/** Every value a tag must never carry (doc 49 §3). */
const SENTINELS = ['203.0.113.77', '198.51.100.9', '54321', 'turn.sentinel.example', 'SNTLufrag', ALICE, BOB, CAROL];

/** Just enough of `RTCPeerConnection` for the observer: two states, their events, `getStats`. */
class FakePeerConnection extends EventTarget {
    static built: FakePeerConnection[] = [];
    iceConnectionState: RTCIceConnectionState = 'new';
    connectionState: RTCPeerConnectionState = 'new';
    iceGatheringState: RTCIceGatheringState = 'new';
    signalingState: RTCSignalingState = 'stable';
    stats = new Map<string, unknown>();

    constructor() {
        super();
        FakePeerConnection.built.push(this);
    }

    setRemoteDescription(): Promise<void> { return Promise.resolve(); }
    addIceCandidate(): Promise<void> { return Promise.resolve(); }
    getStats(): Promise<Map<string, unknown>> { return Promise.resolve(this.stats); }

    ice(state: RTCIceConnectionState): void {
        this.iceConnectionState = state;
        this.dispatchEvent(new Event('iceconnectionstatechange'));
    }

    pc(state: RTCPeerConnectionState): void {
        this.connectionState = state;
        this.dispatchEvent(new Event('connectionstatechange'));
    }

    gather(types: string[]): void {
        this.iceGatheringState = 'gathering';
        this.dispatchEvent(new Event('icegatheringstatechange'));
        for (const type of types) {
            this.dispatchEvent(Object.assign(new Event('icecandidate'), {
                candidate: { type, candidate: `candidate:1 1 udp 2122 203.0.113.77 54321 typ ${type}`, address: '203.0.113.77' },
            }));
        }
        this.iceGatheringState = 'complete';
        this.dispatchEvent(new Event('icegatheringstatechange'));
    }
}

/** A stats report whose selected pair is `local`→`remote`, every address and URL present. */
function selectedPair(local: string, remote: string): Map<string, unknown> {
    const entries: Record<string, unknown>[] = [
        { id: 'L1', type: 'local-candidate', candidateType: local, address: '198.51.100.9', port: 54321,
            protocol: 'udp', url: 'turns:turn.sentinel.example:3478', usernameFragment: 'SNTLufrag' },
        { id: 'R1', type: 'remote-candidate', candidateType: remote, address: '203.0.113.77', port: 54321 },
        { id: 'CP1', type: 'candidate-pair', localCandidateId: 'L1', remoteCandidateId: 'R1' },
        { id: 'T1', type: 'transport', selectedCandidatePairId: 'CP1' },
    ];
    return new Map(entries.map(entry => [entry['id'] as string, entry]));
}

/** Let a `getStats` read land. */
const flush = () => vi.advanceTimersByTimeAsync(0);

/** Every value each outcome tag may take: enums and buckets, nothing else. */
const BUCKET = /^(<1s|1-3s|3-10s|10-30s|>30s)$/;
const TAG_VALUES: Record<string, RegExp> = {
    ttfp: BUCKET,
    route: /^(direct-lan|direct-nat|relayed|unknown)$/,
    turn: /^(ok|unconfigured|signed-out|timeout|error|none)$/,
    intent: /^(create|join)$/,
    relay_gathered: /^(yes|no)$/,
    local_types: /^(none|(host|prflx|relay|srflx)(,(host|prflx|relay|srflx))*)$/,
    sockets_open: /^(0|1\+)$/,
    recovered: /^(yes|no)$/,
    recover_ms: /^(none|<1s|1-3s|3-10s|10-30s|>30s)$/,
    was_host: /^(yes|no)$/,
    migration_ms: /^(none|<1s|1-3s|3-10s|10-30s|>30s)$/,
};

/** No URL, no IPv4 or IPv6 address, no peer id, and only the known enum values. */
function expectPrivateTags(tags: Record<string, string> | undefined): void {
    for (const [key, value] of Object.entries(tags ?? {})) {
        expect(TAG_VALUES[key], `unexpected tag ${key}`).toBeDefined();
        expect(value).toMatch(TAG_VALUES[key]);
        expect(value).not.toMatch(/[a-z]+:\/\//i);
        expect(value).not.toMatch(/\b\d{1,3}(\.\d{1,3}){3}\b/);
        expect(value).not.toMatch(/[0-9a-f]{1,4}(:[0-9a-f]{0,4}){2,}/i);
        expect(value).not.toMatch(/[A-Za-z0-9]{16,}/);
        for (const sentinel of SENTINELS) expect(value).not.toContain(sentinel);
    }
}

describe('MpEventLogService — connectivity outcomes', () => {
    let log: MpEventLogService;
    let Observed: typeof RTCPeerConnection;
    let reports: MockInstance<CrashReportService['captureDegradation']>;
    const hostId = signal<string | null>(null);

    /** Every report with this message, as its tags. */
    const sent = (message: string): Record<string, string>[] =>
        reports.mock.calls.filter(([, text]) => text === message).map(([, , tags]) => tags ?? {});

    const openSockets = (...states: number[]): void =>
        log.watchRelaySockets(() =>
            Object.fromEntries(states.map((readyState, i) => [`wss://relay${i}.sentinel.example/party-SHARE7`, { readyState }])));

    /** A link that connects over `local`→`remote` and is named `peerId`, as `onPeerJoin` does. */
    const connect = async (peerId: string, route: [string, string] = ['host', 'host']): Promise<FakePeerConnection> => {
        new Observed();
        const pc = FakePeerConnection.built.at(-1)!;
        pc.stats = selectedPair(...route);
        pc.ice('checking');
        pc.ice('connected');
        pc.pc('connected');
        await flush();
        log.bindPeerConnection(peerId, pc);
        log.system('party', 'peerJoin', { peer: peerId });
        return pc;
    };

    const setHost = (id: string | null): void => {
        hostId.set(id);
        TestBed.tick();
    };

    beforeEach(() => {
        vi.useFakeTimers({ now: 1_000_000 });
        FakePeerConnection.built = [];
        hostId.set(null);
        TestBed.configureTestingModule({
            providers: [
                { provide: FloorSyncService, useValue: { hostId, desync: signal(null), recovering: signal(false) } },
            ],
        });
        log = TestBed.inject(MpEventLogService);
        Observed = log.peerConnectionClass(FakePeerConnection as unknown as typeof RTCPeerConnection)!;
        reports = vi.spyOn(TestBed.inject(CrashReportService), 'captureDegradation').mockImplementation(() => undefined);
    });

    afterEach(() => {
        vi.useRealTimers();
        vi.restoreAllMocks();
        TestBed.resetTestingModule();
    });

    describe('the sampled paired event', () => {
        it('is sent once, at info level, when the session samples in', async () => {
            const random = vi.spyOn(Math, 'random').mockReturnValue(BALANCE.connectivityOutcomeSampleRate - 0.01);
            log.turnCredentials('ok ttl=3600');
            log.beginAttempt('join');
            openSockets(1);
            vi.advanceTimersByTime(2_500);
            await connect(ALICE, ['relay', 'srflx']);
            await connect(BOB);
            log.beginAttempt('join');
            await connect(CAROL);

            expect(random).toHaveBeenCalledTimes(1);
            const paired = reports.mock.calls.filter(([, text]) => text === 'Party connection paired');
            expect(paired).toHaveLength(1);
            const [where, , tags, level] = paired[0];
            expect(where).toBe('party/connectivity');
            expect(level).toBe('info');
            expect(tags).toEqual({
                // The link's stats read counted its relay local candidate.
                ttfp: '1-3s', route: 'relayed', turn: 'ok', intent: 'join', relay_gathered: 'yes', local_types: 'relay',
            });
            expectPrivateTags(tags);
        });

        it('is never sent when the session samples out, and the draw is not taken again', async () => {
            const random = vi.spyOn(Math, 'random').mockReturnValue(BALANCE.connectivityOutcomeSampleRate);
            log.beginAttempt('create');
            await connect(ALICE);
            log.beginAttempt('join');
            await connect(BOB);
            expect(random).toHaveBeenCalledTimes(1);
            expect(sent('Party connection paired')).toEqual([]);
        });

        it('follows the configured rate', async () => {
            vi.spyOn(Math, 'random').mockReturnValue(0.5);
            const balance = BALANCE as { connectivityOutcomeSampleRate: number };
            const rate = balance.connectivityOutcomeSampleRate;
            balance.connectivityOutcomeSampleRate = 1;
            try {
                log.beginAttempt('create');
                await connect(ALICE);
            } finally {
                balance.connectivityOutcomeSampleRate = rate;
            }
            expect(sent('Party connection paired')).toHaveLength(1);
        });

        it.each([
            [0, '<1s'], [999, '<1s'],
            [1_000, '1-3s'], [2_999, '1-3s'],
            [3_000, '3-10s'], [9_999, '3-10s'],
            [10_000, '10-30s'], [29_999, '10-30s'],
            [30_000, '>30s'], [120_000, '>30s'],
        ])('reads a first peer %i ms after the attempt began as %s', async (ms, bucket) => {
            vi.spyOn(Math, 'random').mockReturnValue(0);
            log.beginAttempt('create');
            vi.advanceTimersByTime(ms);
            await connect(ALICE);
            expect(sent('Party connection paired').map(tags => tags['ttfp'])).toEqual([bucket]);
            expect(log.snapshot().find(entry => entry.kind === 'first-peer')).toMatchObject({ peer: 'P1', detail: `${ms}ms` });
        });

        it('times the attempt\'s FIRST peer, not the minimum over the peers connected now', async () => {
            vi.spyOn(Math, 'random').mockReturnValue(0);
            log.beginAttempt('join');
            openSockets(1);
            vi.advanceTimersByTime(12_000);
            await connect(ALICE);
            log.system('party', 'peerLeave', { peer: ALICE });
            await connect(BOB);
            expect(sent('Party connection paired').map(tags => tags['ttfp'])).toEqual(['10-30s']);
            expect(log.snapshot().filter(entry => entry.kind === 'first-peer')).toHaveLength(1);
        });

        it('waits one stats read for a route that has not been read yet', async () => {
            vi.spyOn(Math, 'random').mockReturnValue(0);
            log.beginAttempt('create');
            new Observed();
            const pc = FakePeerConnection.built.at(-1)!;
            let answer!: (stats: Map<string, unknown>) => void;
            vi.spyOn(pc, 'getStats').mockImplementation(() => new Promise(done => { answer = done; }));
            pc.ice('checking');
            pc.ice('connected');
            log.bindPeerConnection(ALICE, pc);
            log.system('party', 'peerJoin', { peer: ALICE });
            expect(sent('Party connection paired')).toEqual([]);
            answer(selectedPair('srflx', 'srflx'));
            await flush();
            expect(sent('Party connection paired').map(tags => tags['route'])).toEqual(['direct-nat']);
        });

        it('sends route unknown when no route arrives within a stats read', async () => {
            vi.spyOn(Math, 'random').mockReturnValue(0);
            log.beginAttempt('create');
            log.system('party', 'peerJoin', { peer: ALICE });
            expect(sent('Party connection paired')).toEqual([]);
            vi.advanceTimersByTime(BALANCE.mpDiagnosticStatsTimeoutMs);
            expect(sent('Party connection paired').map(tags => tags['route'])).toEqual(['unknown']);
        });
    });

    describe('the no-peer failure', () => {
        const noPeer = () => sent('Party connection failed: no-peer');

        it('is reported for a join that reached a relay and found nobody', () => {
            log.beginAttempt('join');
            openSockets(3, 1, 0);
            vi.advanceTimersByTime(BALANCE.partyJoinNoPeerMs - 1);
            expect(noPeer()).toEqual([]);
            vi.advanceTimersByTime(1);
            expect(noPeer()).toEqual([{
                turn: 'none', intent: 'join', relay_gathered: 'no', local_types: 'none', sockets_open: '1+',
            }]);
            expectPrivateTags(noPeer()[0]);
            // Telemetry only: the attempt the dialog shows records no failure.
            expect(log.attemptSnapshots()[0].failure).toBeNull();
        });

        it('is never reported for a create', () => {
            log.beginAttempt('create');
            openSockets(1);
            vi.advanceTimersByTime(BALANCE.partyJoinNoPeerMs * 2);
            expect(noPeer()).toEqual([]);
        });

        it('is not reported when no relay socket is open (0/N)', () => {
            log.beginAttempt('join');
            openSockets(0, 3, 3);
            vi.advanceTimersByTime(BALANCE.partyJoinNoPeerMs);
            expect(noPeer()).toEqual([]);
        });

        it('is not reported once a peer arrived, nor after the attempt ended', async () => {
            log.beginAttempt('join');
            openSockets(1);
            await connect(ALICE);
            vi.advanceTimersByTime(BALANCE.partyJoinNoPeerMs);
            log.beginAttempt('join');
            openSockets(1);
            log.endAttempt();
            vi.advanceTimersByTime(BALANCE.partyJoinNoPeerMs);
            expect(noPeer()).toEqual([]);
        });
    });

    describe('link drops', () => {
        const dropped = (cause: string) => sent(`Party link dropped: ${cause}`);
        const entries = (kind: string) => log.snapshot().filter(entry => entry.kind === kind).map(({ peer, detail }) => ({ peer, detail }));

        beforeEach(() => {
            log.turnCredentials('signed-out');
            log.beginAttempt('join');
            openSockets(1);
        });

        it('classifies a peer that left while connected as graceful', async () => {
            await connect(ALICE);
            log.system('party', 'peerLeave', { peer: ALICE });
            expect(entries('link-drop')).toEqual([{ peer: 'P1', detail: 'graceful' }]);
            expect(dropped('graceful')).toEqual([]);
            vi.advanceTimersByTime(BALANCE.partyLinkRecoverWindowMs);
            expect(dropped('graceful')).toEqual([{
                route: 'direct-lan', turn: 'signed-out', recovered: 'no', recover_ms: 'none', was_host: 'no',
            }]);
        });

        it('classifies connected→closed as graceful', async () => {
            const pc = await connect(ALICE);
            pc.ice('closed');
            pc.pc('closed');
            log.system('party', 'peerLeave', { peer: ALICE });
            expect(entries('link-drop')).toEqual([{ peer: 'P1', detail: 'graceful' }]);
        });

        it('classifies an ICE failure as ice-failed, and a lost link as ice-disconnected', async () => {
            const failed = await connect(ALICE, ['relay', 'relay']);
            failed.ice('disconnected');
            failed.ice('failed');
            failed.pc('failed');
            log.system('party', 'peerLeave', { peer: ALICE });
            const lost = await connect(BOB);
            lost.ice('disconnected');
            lost.pc('disconnected');
            log.system('party', 'peerLeave', { peer: BOB });
            expect(entries('link-drop')).toEqual([
                { peer: 'P1', detail: 'ice-failed' },
                { peer: 'P2', detail: 'ice-disconnected' },
            ]);
            vi.advanceTimersByTime(BALANCE.partyLinkRecoverWindowMs);
            expect(dropped('ice-failed').map(tags => tags['route'])).toEqual(['relayed']);
            expect(dropped('ice-disconnected')).toHaveLength(1);
        });

        it('a link that dropped and came back reads by its latest transitions', async () => {
            const pc = await connect(ALICE);
            pc.ice('disconnected');
            pc.ice('connected');
            log.system('party', 'peerLeave', { peer: ALICE });
            expect(entries('link-drop')).toEqual([{ peer: 'P1', detail: 'graceful' }]);
        });

        it('reports a recovery when the same peer id rejoins within the window', async () => {
            const pc = await connect(ALICE);
            pc.ice('failed');
            log.system('party', 'peerLeave', { peer: ALICE });
            vi.advanceTimersByTime(4_000);
            await connect(ALICE);
            expect(entries('link-recovered')).toEqual([{ peer: 'P1', detail: 'after=3-10s' }]);
            expect(dropped('ice-failed')).toEqual([]);
            vi.advanceTimersByTime(BALANCE.partyLinkRecoverWindowMs);
            expect(dropped('ice-failed')).toEqual([{
                route: 'direct-lan', turn: 'signed-out', recovered: 'yes', recover_ms: '3-10s', was_host: 'no',
            }]);
        });

        it('does not count a rejoin after the window closed', async () => {
            await connect(ALICE);
            log.system('party', 'peerLeave', { peer: ALICE });
            vi.advanceTimersByTime(BALANCE.partyLinkRecoverWindowMs);
            await connect(ALICE);
            expect(entries('link-recovered')).toEqual([]);
            expect(dropped('graceful').map(tags => tags['recovered'])).toEqual(['no']);
        });

        it('reports each cause once per session', async () => {
            for (const peer of [ALICE, BOB]) {
                await connect(peer);
                log.system('party', 'peerLeave', { peer });
            }
            vi.advanceTimersByTime(BALANCE.partyLinkRecoverWindowMs);
            // Both reached the dedupe path; `captureDegradation` sends the message once.
            expect(dropped('graceful')).toHaveLength(2);
            reports.mockRestore();
            const capture = vi.spyOn(TestBed.inject(CrashReportService), 'captureMessage').mockImplementation(() => undefined);
            for (const peer of [CAROL, ALICE]) {
                await connect(peer);
                log.system('party', 'peerLeave', { peer });
            }
            vi.advanceTimersByTime(BALANCE.partyLinkRecoverWindowMs);
            expect(capture.mock.calls.filter(([text]) => text === 'Party link dropped: graceful')).toHaveLength(1);
        });

        it('ignores a peer that never connected, a refused one, and our own leave', async () => {
            log.system('party', 'peerLeave', { peer: ALICE });
            await connect(BOB);
            log.system('party', 'leave');
            log.system('party', 'peerLeave', { peer: BOB });
            vi.advanceTimersByTime(BALANCE.partyLinkRecoverWindowMs);
            expect(entries('link-drop')).toEqual([]);
            expect(reports.mock.calls.filter(([, text]) => text.startsWith('Party link dropped'))).toEqual([]);
        });

        describe('of the floor host', () => {
            it('tags was_host and the time until a new host was named', async () => {
                await connect(ALICE);
                await connect(BOB);
                setHost(ALICE);
                log.system('party', 'peerLeave', { peer: ALICE });
                vi.advanceTimersByTime(1_500);
                setHost(null);
                vi.advanceTimersByTime(1_000);
                setHost(BOB);
                vi.advanceTimersByTime(BALANCE.partyLinkRecoverWindowMs);
                const [tags] = dropped('graceful');
                expect(tags).toEqual({
                    route: 'direct-lan', turn: 'signed-out', recovered: 'no', recover_ms: 'none',
                    was_host: 'yes', migration_ms: '1-3s',
                });
                expectPrivateTags(tags);
            });

            it('tags migration_ms none when no new host was named in the window', async () => {
                await connect(ALICE);
                setHost(ALICE);
                log.system('party', 'peerLeave', { peer: ALICE });
                setHost(null);
                vi.advanceTimersByTime(BALANCE.partyLinkRecoverWindowMs);
                expect(dropped('graceful').map(tags => [tags['was_host'], tags['migration_ms']])).toEqual([['yes', 'none']]);
            });

            it('does not count the departed host being named again as a migration', async () => {
                await connect(ALICE);
                setHost(ALICE);
                log.system('party', 'peerLeave', { peer: ALICE });
                setHost(null);
                vi.advanceTimersByTime(5_000);
                await connect(ALICE);
                setHost(ALICE);
                vi.advanceTimersByTime(BALANCE.partyLinkRecoverWindowMs);
                expect(dropped('graceful')).toEqual([{
                    route: 'direct-lan', turn: 'signed-out', recovered: 'yes', recover_ms: '3-10s',
                    was_host: 'yes', migration_ms: 'none',
                }]);
            });

            it('a guest\'s drop carries no migration tag', async () => {
                await connect(ALICE);
                await connect(BOB);
                setHost(ALICE);
                log.system('party', 'peerLeave', { peer: BOB });
                vi.advanceTimersByTime(BALANCE.partyLinkRecoverWindowMs);
                expect(dropped('graceful')).toEqual([{
                    route: 'direct-lan', turn: 'signed-out', recovered: 'no', recover_ms: 'none', was_host: 'no',
                }]);
            });
        });
    });

    it('no outcome tag carries a URL, an address or a peer id', async () => {
        vi.spyOn(Math, 'random').mockReturnValue(0);
        log.turnCredentials('ok ttl=3600');
        log.beginAttempt('join');
        openSockets(1);
        const pc = await connect(ALICE, ['relay', 'host']);
        pc.gather(['host', 'srflx', 'relay']);
        setHost(ALICE);
        pc.ice('failed');
        log.system('party', 'peerLeave', { peer: ALICE });
        await connect(BOB);
        setHost(BOB);
        log.beginAttempt('join');
        openSockets(1);
        vi.advanceTimersByTime(BALANCE.partyLinkRecoverWindowMs);
        const tagged = reports.mock.calls.map(([, , tags]) => tags);
        // The ICE failure on a pairing link is also the existing pairing warning.
        expect(reports.mock.calls.map(([, text]) => text).sort()).toEqual([
            'Party connection failed: no-peer',
            'Party connection failed: pairing',
            'Party connection paired',
            'Party link dropped: ice-failed',
        ]);
        for (const tags of tagged) expectPrivateTags(tags);
        for (const sentinel of SENTINELS) expect(JSON.stringify(reports.mock.calls)).not.toContain(sentinel);
    });
});
