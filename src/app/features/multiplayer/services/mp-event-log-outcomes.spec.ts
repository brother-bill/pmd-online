import { BALANCE } from '../../../shared/config/balance.config';
import { CrashReportService } from '../../../core/services/crash-report/crash-report.service';
import { TestBed } from '@angular/core/testing';
import { afterEach, beforeEach, describe, expect, it, vi, type MockInstance } from 'vitest';
import { PARTY_SIGNALING_RELAYS } from '../config/signaling.config';
import { LINK_HELD_MESSAGE, MpEventLogService } from './mp-event-log.service';

/**
 * Connectivity OUTCOME telemetry: the `paired` breadcrumb, the `no-peer`
 * join failure and its notice, and link drops with recovery and host
 * migration. A pairing and a graceful drop are breadcrumbs, never issues
 * (PMD-ONLINE-H, PMD-ONLINE-K); every other drop, a stall included
 * (PMD-ONLINE-1K), is an issue tagged with its reason, peers and transport.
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
    relays_open: /^(none|unknown|\d(,\d)*)$/,
    relays_delivered: /^(none|unknown|\d(,\d)*)$/,
    relays_refused: /^(none|unknown|\d(,\d)*)$/,
    room_heard: /^(peer|own|none|unknown)$/,
    recovered: /^(yes|no)$/,
    recover_ms: /^(none|<1s|1-3s|3-10s|10-30s|>30s)$/,
    was_host: /^(yes|no)$/,
    migration_ms: /^(none|<1s|1-3s|3-10s|10-30s|>30s)$/,
    reason: /^(password|pairing|join-error|unavailable|no-peer|no-signaling|graceful|ice-disconnected|ice-failed|unbound|stalled)$/,
    stage: /^(signaling|announced|pairing|connected)$/,
    local_candidates: /^host:\d+ srflx:\d+ relay:\d+$/,
    remote_candidates: /^host:\d+ srflx:\d+ relay:\d+$/,
    relay_candidates: /^\d+$/,
    transports_tried: /^(stun|stun,turn)$/,
    turn_in_room: /^(yes|no|unknown)$/,
    turn_offered: /^(yes|no|unknown)$/,
    turn_used: /^(yes|no|none|unknown)$/,
    party_role: /^(host|guest|unknown)$/,
    account: /^(signed-in|signed-out|unknown)$/,
    cause: /^graceful$/,
    peers: /^\d$/,
    transport: /^(turn|p2p|turn-not-gathered|stun-only|unknown)$/,
    party_tag: /^[0-9a-f]{8}$/,
    restart: /^(tried|none)$/,
    page: /^(hidden|visible)$/,
    down_ms: BUCKET,
    past_close: /^(yes|no)$/,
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
    let breadcrumbs: MockInstance<CrashReportService['connectivityBreadcrumb']>;

    /** Every report with this message, as its tags. */
    const sent = (message: string): Record<string, string>[] =>
        reports.mock.calls.filter(([, text]) => text === message).map(([, , tags]) => tags ?? {});

    /** Every connectivity breadcrumb of this event, as its facts. */
    const crumbs = (event: string): Record<string, string>[] =>
        breadcrumbs.mock.calls.filter(([crumb]) => crumb.event === event).map(([crumb]) => crumb.facts ?? {});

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

    /** What floor sync reports when its host changes (`FloorSyncService`'s effect). */
    const setHost = (id: string | null): void => log.noteFloor(id, null, false);

    beforeEach(() => {
        vi.useFakeTimers({ now: 1_000_000 });
        FakePeerConnection.built = [];
        TestBed.configureTestingModule({});
        log = TestBed.inject(MpEventLogService);
        Observed = log.peerConnectionClass(FakePeerConnection as unknown as typeof RTCPeerConnection)!;
        reports = vi.spyOn(TestBed.inject(CrashReportService), 'captureDegradation').mockImplementation(() => undefined);
        breadcrumbs = vi.spyOn(TestBed.inject(CrashReportService), 'connectivityBreadcrumb');
    });

    afterEach(() => {
        vi.useRealTimers();
        vi.restoreAllMocks();
        TestBed.resetTestingModule();
    });

    describe('the paired breadcrumb', () => {
        const paired = () => crumbs('paired');

        it('is a breadcrumb for each attempt\'s first peer, and never an issue', async () => {
            log.turnCredentials('ok ttl=3600');
            log.beginAttempt('join');
            openSockets(1);
            vi.advanceTimersByTime(2_500);
            await connect(ALICE, ['relay', 'srflx']);
            await connect(BOB);
            log.beginAttempt('join');
            await connect(CAROL);

            expect(paired()).toEqual([
                // The link's stats read counted its relay local candidate.
                { ttfp: '1-3s', route: 'relayed', turn: 'ok', intent: 'join', relay_gathered: 'yes', local_types: 'relay' },
                { ttfp: '<1s', route: 'direct-lan', turn: 'ok', intent: 'join', relay_gathered: 'no', local_types: 'host' },
            ]);
            expect(breadcrumbs.mock.calls.filter(([crumb]) => crumb.event === 'paired').map(([crumb]) => crumb.attempt))
                .toEqual([1, 2]);
            for (const facts of paired()) expectPrivateTags(facts);
            // PMD-ONLINE-H: nothing about a pairing opens an issue.
            expect(reports).not.toHaveBeenCalled();
        });

        it.each([
            [0, '<1s'], [999, '<1s'],
            [1_000, '1-3s'], [2_999, '1-3s'],
            [3_000, '3-10s'], [9_999, '3-10s'],
            [10_000, '10-30s'], [29_999, '10-30s'],
            [30_000, '>30s'], [120_000, '>30s'],
        ])('reads a first peer %i ms after the attempt began as %s', async (ms, bucket) => {
            log.beginAttempt('create');
            vi.advanceTimersByTime(ms);
            await connect(ALICE);
            expect(paired().map(facts => facts['ttfp'])).toEqual([bucket]);
            expect(log.snapshot().find(entry => entry.kind === 'first-peer')).toMatchObject({ peer: 'P1', detail: `${ms}ms` });
        });

        it('times the attempt\'s FIRST peer, not the minimum over the peers connected now', async () => {
            log.beginAttempt('join');
            openSockets(1);
            vi.advanceTimersByTime(12_000);
            await connect(ALICE);
            log.system('party', 'peerLeave', { peer: ALICE });
            await connect(BOB);
            expect(paired().map(facts => facts['ttfp'])).toEqual(['10-30s']);
            expect(log.snapshot().filter(entry => entry.kind === 'first-peer')).toHaveLength(1);
        });

        it('waits one stats read for a route that has not been read yet', async () => {
            log.beginAttempt('create');
            new Observed();
            const pc = FakePeerConnection.built.at(-1)!;
            let answer!: (stats: Map<string, unknown>) => void;
            vi.spyOn(pc, 'getStats').mockImplementation(() => new Promise(done => { answer = done; }));
            pc.ice('checking');
            pc.ice('connected');
            log.bindPeerConnection(ALICE, pc);
            log.system('party', 'peerJoin', { peer: ALICE });
            expect(paired()).toEqual([]);
            answer(selectedPair('srflx', 'srflx'));
            await flush();
            expect(paired().map(facts => facts['route'])).toEqual(['direct-nat']);
        });

        it('sends route unknown when no route arrives within a stats read', () => {
            log.beginAttempt('create');
            log.system('party', 'peerJoin', { peer: ALICE });
            expect(paired()).toEqual([]);
            vi.advanceTimersByTime(BALANCE.mpDiagnosticStatsTimeoutMs);
            expect(paired().map(facts => facts['route'])).toEqual(['unknown']);
        });

        it('keeps its facts when it reaches the real breadcrumb buffer', async () => {
            const added = vi.spyOn(TestBed.inject(CrashReportService), 'addBreadcrumb');
            log.beginAttempt('create');
            await connect(ALICE);
            expect(added.mock.calls.map(([crumb]) => crumb).find(crumb => crumb.message === 'paired')).toEqual({
                category: 'connectivity',
                message: 'paired',
                timestamp: expect.any(Number),
                data: {
                    attempt: 1, ttfp: '<1s', route: 'direct-lan', turn: 'none', intent: 'create',
                    relay_gathered: 'no', local_types: 'host',
                    // The party's report tag, minted by the creator (owner 2026-12-02).
                    party_tag: log.reportTag(),
                },
            });
        });
    });

    describe('the counted paired outcome (doc 49 §7.6.4 (b))', () => {
        let counted: MockInstance<CrashReportService['countPairedOutcome']>;
        beforeEach(() => {
            counted = vi.spyOn(TestBed.inject(CrashReportService), 'countPairedOutcome').mockImplementation(() => undefined);
        });
        const outcomes = () => counted.mock.calls.map(([facts]) => facts);

        it('counts each attempt\'s first link once its first pings answered: route, account and the median as a bucket', async () => {
            log.turnCredentials('ok ttl=3600');
            log.beginAttempt('join');
            await connect(ALICE, ['relay', 'srflx']);
            await connect(BOB);
            log.rtt('party', ALICE, 240);
            // Another peer's pings, and the world's, are not the first link's.
            log.rtt('party', BOB, 20);
            log.rtt('world', null, 20);
            log.rtt('party', ALICE, 900);
            expect(outcomes()).toEqual([]);
            log.rtt('party', ALICE, 210);
            expect(outcomes()).toEqual([{ route: 'relayed', account: 'signed-in', rtt: '200-300ms' }]);
            // Once: later pings, a drop and the attempt's end add nothing.
            log.rtt('party', ALICE, 30);
            log.system('party', 'peerLeave', { peer: ALICE });
            log.endAttempt();
            expect(outcomes()).toHaveLength(1);
            expect(sent('Party connection paired')).toEqual([]);
        });

        it.each([
            ['the link drops', () => log.system('party', 'peerLeave', { peer: ALICE })],
            ['the party is left', () => log.endAttempt()],
            ['the next attempt begins', () => log.beginAttempt('join')],
            ['the page goes away', () => log.page('pagehide persisted=false')],
        ] as const)('counts with the pings it has when %s first', async (_when, end) => {
            log.turnCredentials('signed-out');
            log.beginAttempt('join');
            await connect(ALICE, ['srflx', 'srflx']);
            log.rtt('party', ALICE, 45);
            end();
            expect(outcomes()).toEqual([{ route: 'direct-nat', account: 'signed-out', rtt: '<50ms' }]);
        });

        it('counts rtt none and account unknown when no ping answered and no TURN fetch ran, at the wait', async () => {
            log.beginAttempt('create');
            await connect(ALICE);
            vi.advanceTimersByTime(BALANCE.pairedOutcomeWaitMs - 1);
            expect(outcomes()).toEqual([]);
            vi.advanceTimersByTime(1);
            expect(outcomes()).toEqual([{ route: 'direct-lan', account: 'unknown', rtt: 'none' }]);
        });

        it('a hidden page is not a page going away, and an attempt with no peer counts nothing', async () => {
            log.beginAttempt('join');
            log.page('hidden');
            log.endAttempt();
            expect(outcomes()).toEqual([]);
            log.beginAttempt('join');
            await connect(ALICE);
            log.page('hidden');
            log.page('visible');
            expect(outcomes()).toEqual([]);
        });

        it('a log torn down counts nothing still waiting', async () => {
            log.beginAttempt('create');
            await connect(ALICE);
            TestBed.resetTestingModule();
            vi.advanceTimersByTime(BALANCE.pairedOutcomeWaitMs);
            expect(outcomes()).toEqual([]);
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
                reason: 'no-peer', peers: '0', transport: 'stun-only', stage: 'announced',
                local_candidates: 'host:0 srflx:0 relay:0', remote_candidates: 'host:0 srflx:0 relay:0',
                relay_candidates: '0', transports_tried: 'stun', turn_in_room: 'unknown',
                turn_offered: 'unknown', turn_used: 'none', party_role: 'guest', account: 'unknown',
                relays_open: '8', relays_delivered: 'unknown', relays_refused: 'unknown', room_heard: 'unknown',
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
            expect(log.joinUnanswered()).toBeNull();
        });

        it('is not reported when no relay socket is open (0/N): that is no signaling', () => {
            log.beginAttempt('join');
            openSockets(0, 3, 3);
            vi.advanceTimersByTime(BALANCE.partyJoinNoPeerMs);
            expect(noPeer()).toEqual([]);
            expect(log.joinUnanswered()).toBe('no-signaling');
        });

        it('turns the join notice from waiting to what to do, until a peer arrives (PMD-ONLINE-Y)', async () => {
            log.beginAttempt('join');
            openSockets(1);
            vi.advanceTimersByTime(BALANCE.partyJoinNoPeerMs - 1);
            expect(log.joinUnanswered()).toBeNull();
            vi.advanceTimersByTime(1);
            expect(log.joinUnanswered()).toBe('no-peer');
            // The room stays open: a teammate who arrives late still connects.
            await connect(ALICE);
            expect(log.joinUnanswered()).toBeNull();
        });

        it('clears the notice with the attempt', () => {
            log.beginAttempt('join');
            openSockets(1);
            vi.advanceTimersByTime(BALANCE.partyJoinNoPeerMs);
            expect(log.joinUnanswered()).toBe('no-peer');
            log.endAttempt();
            expect(log.joinUnanswered()).toBeNull();
            log.beginAttempt('join');
            expect(log.joinUnanswered()).toBeNull();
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

    describe('the pairing failure (Sentry 2026-12-02)', () => {
        const pairing = () => sent('Party connection failed: pairing');

        it('says whether TURN was in play: the turn-creds outcome, the relay candidates, the stage reached', async () => {
            log.turnCredentials('ok ttl=3600');
            log.beginAttempt('join');
            log.noteTurn(true);
            openSockets(1);
            const stuck = vi.fn();
            log.onJoinStuck = stuck;
            new Observed();
            const pc = FakePeerConnection.built.at(-1)!;
            pc.gather(['host', 'srflx', 'relay', 'relay']);
            pc.ice('checking');
            pc.ice('failed');
            await flush();
            const [tags] = pairing();
            expect(tags).toMatchObject({
                turn: 'ok', turn_in_room: 'yes', transports_tried: 'stun,turn', transport: 'turn',
                relay_gathered: 'yes', relay_candidates: '2', local_candidates: 'host:1 srflx:1 relay:2',
                stage: 'pairing', reason: 'pairing',
                turn_offered: 'yes', turn_used: 'none', party_role: 'guest', account: 'signed-in',
            });
            expectPrivateTags(tags);
            // The player hears it now, and the session gets its one retry.
            expect(log.joinUnanswered()).toBe('no-route');
            expect(stuck).toHaveBeenCalledExactlyOnceWith('no-route');
            // …and the no-peer wait does not overwrite it later.
            vi.advanceTimersByTime(BALANCE.partyJoinNoPeerMs);
            expect(log.joinUnanswered()).toBe('no-route');
        });

        it('a guest on a guest TURN set (owner 2026-12-06) reads as signed out with TURN offered', () => {
            log.turnCredentials('ok ttl=900 guest');
            log.beginAttempt('join');
            log.noteTurn(true);
            openSockets(1);
            log.pairingFailure('pairing');
            expect(pairing()[0]).toMatchObject({
                turn: 'ok', turn_in_room: 'yes', transports_tried: 'stun,turn',
                turn_offered: 'yes', turn_used: 'none', party_role: 'guest', account: 'signed-out',
            });
            expect(log.turnInRoom()).toBe(true);
        });

        it('an api-time that refused a guest (its 401, logged signed-out) reads as STUN only, with no relay candidate', async () => {
            log.turnCredentials('signed-out');
            log.beginAttempt('join');
            log.noteTurn(false);
            openSockets(1);
            log.pairingFailure('pairing');
            expect(pairing()[0]).toMatchObject({
                turn: 'signed-out', turn_in_room: 'no', transports_tried: 'stun', transport: 'stun-only',
                relay_candidates: '0', stage: 'pairing',
            });
        });

        it('is no join failure for the notice once a teammate is linked', async () => {
            log.beginAttempt('join');
            openSockets(1);
            await connect(ALICE);
            const stuck = vi.fn();
            log.onJoinStuck = stuck;
            log.pairingFailure('pairing');
            expect(log.joinUnanswered()).toBeNull();
            expect(stuck).not.toHaveBeenCalled();
        });

        it('relays that cannot be reached ask for no retry: Trystero reconnects them itself', () => {
            log.beginAttempt('join');
            openSockets(0, 3);
            const stuck = vi.fn();
            log.onJoinStuck = stuck;
            vi.advanceTimersByTime(BALANCE.partyJoinNoPeerMs);
            expect(log.joinUnanswered()).toBe('no-signaling');
            expect(stuck).not.toHaveBeenCalled();
        });
    });

    describe('no signaling (doc 49 §6 item 5)', () => {
        const ROOM = 'sentinelTOPICsentinelTOPIC';
        const ME = 'selfSELFselfSELFself';

        /** A pinned relay's socket: what goes out is kept, what comes back is the test's to say. */
        class RelaySocket extends EventTarget {
            readyState = 1;
            send(_data: string): void { /* the relay */ }
            receive(message: unknown[]): void {
                this.dispatchEvent(Object.assign(new Event('message'), { data: JSON.stringify(message) }));
            }
        }
        const announcement = (peerId: string) => ({ kind: 21234, tags: [['x', ROOM]], content: JSON.stringify({ peerId, nonce: 'n' }) });
        const signal = (payload: Record<string, string>) => ({ kind: 21235, tags: [['x', 'mine']], content: JSON.stringify({ peerId: ALICE, ...payload }) });

        let relays: RelaySocket[];
        const silent = () => sent('Party connection failed: no-signaling');
        const noPeer = () => sent('Party connection failed: no-peer');
        const signalingLines = () => log.snapshot().filter(({ kind }) => kind === 'signaling').map(({ detail }) => detail);

        /** A room as Trystero opens it: every relay open, and our announcement out on each. */
        const openRoom = (intent: 'create' | 'join' = 'join'): void => {
            relays = PARTY_SIGNALING_RELAYS.map(() => new RelaySocket());
            log.beginAttempt(intent);
            log.watchRelaySockets(() => Object.fromEntries(PARTY_SIGNALING_RELAYS.map((url, i) => [url, relays[i]])));
            for (const relay of relays) relay.send(JSON.stringify(['EVENT', announcement(ME)]));
        };
        /** The relay does its job: our own announcement comes back to us. */
        const echo = (relay: number): void => relays[relay - 1].receive(['EVENT', 'sub', announcement(ME)]);

        it('relays that are open and deliver nothing: the player is told, and it is reported with which ones', () => {
            openRoom();
            relays[5].receive(['AUTH', 'challenge']);
            relays[3].receive(['OK', 'id', false, 'blocked: no']);
            relays[1].readyState = 3;
            vi.advanceTimersByTime(BALANCE.partyNoSignalingMs - 1);
            expect(log.joinUnanswered()).toBeNull();
            vi.advanceTimersByTime(1);
            expect(log.joinUnanswered()).toBe('no-signaling');
            expect(silent()).toHaveLength(1);
            expect(silent()[0]).toMatchObject({
                reason: 'no-signaling', intent: 'join', sockets_open: '1+', peers: '0',
                relays_open: '1,3,4,5,6', relays_delivered: 'none', relays_refused: '4', room_heard: 'none',
            });
            expectPrivateTags(silent()[0]);
            expect(signalingLines()).toEqual(['none delivered (open 1,3,4,5,6, refused 4)']);
            // It never turns into "nobody is there", which nobody can know.
            vi.advanceTimersByTime(BALANCE.partyJoinNoPeerMs * 2);
            expect(log.joinUnanswered()).toBe('no-signaling');
            expect(silent()).toHaveLength(1);
            expect(noPeer()).toEqual([]);
            // The room is still open, so the attempt records no failure; the facts are on it.
            const [attempt] = log.attemptSnapshots();
            expect(attempt.failure).toBeNull();
            expect(attempt.signaling?.relays[3]).toEqual({ relay: 4, state: 'open', announced: true, delivered: false, refused: true });
        });

        it('an empty room hears itself: nobody there, not no signaling', () => {
            openRoom();
            vi.advanceTimersByTime(400);
            echo(3);
            vi.advanceTimersByTime(BALANCE.partyNoSignalingMs);
            expect(log.joinUnanswered()).toBeNull();
            vi.advanceTimersByTime(BALANCE.partyJoinNoPeerMs);
            expect(log.joinUnanswered()).toBe('no-peer');
            expect(silent()).toEqual([]);
            expect(noPeer()[0]).toMatchObject({ relays_delivered: '3', room_heard: 'own' });
            expect(signalingLines()).toEqual(['relay 3 delivered after <1s']);
        });

        it('a teammate whose signals arrive and never pairs is no route, not no signaling', () => {
            openRoom();
            relays[0].receive(['EVENT', 'sub', signal({ offerId: 'o1', offer: 'sealed' })]);
            vi.advanceTimersByTime(BALANCE.partyNoSignalingMs);
            expect(log.joinUnanswered()).toBeNull();
            log.pairingFailure('pairing');
            expect(log.joinUnanswered()).toBe('no-route');
            vi.advanceTimersByTime(BALANCE.partyJoinNoPeerMs);
            expect(log.joinUnanswered()).toBe('no-route');
            expect(silent()).toEqual([]);
            expect(sent('Party connection failed: pairing')[0]).toMatchObject({ relays_delivered: '1', room_heard: 'peer' });
        });

        it('says it of a party we created too, which is never told nobody is there', () => {
            openRoom('create');
            vi.advanceTimersByTime(BALANCE.partyNoSignalingMs);
            expect(log.joinUnanswered()).toBe('no-signaling');
            expect(silent()[0]).toMatchObject({ intent: 'create', party_role: 'host' });
            echo(1);
            expect(log.joinUnanswered()).toBeNull();
            vi.advanceTimersByTime(BALANCE.partyJoinNoPeerMs * 2);
            expect(log.joinUnanswered()).toBeNull();
        });

        it('takes the notice back when a relay delivers, and gives the room its full wait from then', () => {
            openRoom();
            vi.advanceTimersByTime(BALANCE.partyJoinNoPeerMs + 5_000);
            expect(log.joinUnanswered()).toBe('no-signaling');
            echo(2);
            expect(log.joinUnanswered()).toBeNull();
            vi.advanceTimersByTime(BALANCE.partyJoinNoPeerMs - 1);
            expect(log.joinUnanswered()).toBeNull();
            vi.advanceTimersByTime(1);
            expect(log.joinUnanswered()).toBe('no-peer');
        });

        it('never judges a room a teammate is linked in, even over a silent relay', async () => {
            openRoom();
            await connect(ALICE);
            vi.advanceTimersByTime(BALANCE.partyNoSignalingMs * 4);
            expect(log.joinUnanswered()).toBeNull();
            expect(silent()).toEqual([]);
        });

        it('does not judge silence while the page is hidden, and waits again once it is shown', () => {
            openRoom();
            log.page('hidden');
            vi.advanceTimersByTime(BALANCE.partyJoinNoPeerMs * 2);
            expect(log.joinUnanswered()).toBeNull();
            log.page('visible');
            vi.advanceTimersByTime(BALANCE.partyNoSignalingMs - 1);
            expect(log.joinUnanswered()).toBeNull();
            vi.advanceTimersByTime(1);
            expect(log.joinUnanswered()).toBe('no-signaling');
        });

        it('a device that says it is offline is told, and not reported', () => {
            const online = vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
            openRoom();
            vi.advanceTimersByTime(BALANCE.partyNoSignalingMs);
            expect(log.joinUnanswered()).toBe('no-signaling');
            expect(silent()).toEqual([]);
            online.mockRestore();
        });

        it('a new attempt is judged on its own: what the last room heard does not count', () => {
            openRoom();
            echo(1);
            log.endAttempt();
            openRoom();
            vi.advanceTimersByTime(BALANCE.partyNoSignalingMs);
            expect(log.joinUnanswered()).toBe('no-signaling');
        });
    });

    describe('link drops', () => {
        const dropped = (cause: string) => sent(`Party link dropped: ${cause}`);
        const graceful = () => crumbs('link-drop');
        const entries = (kind: string) => log.snapshot().filter(entry => entry.kind === kind).map(({ peer, detail }) => ({ peer, detail }));

        beforeEach(() => {
            log.turnCredentials('signed-out');
            log.beginAttempt('join');
            openSockets(1);
        });

        it('classifies a peer that left while connected as graceful, a breadcrumb and never an issue', async () => {
            await connect(ALICE);
            log.system('party', 'peerLeave', { peer: ALICE });
            expect(entries('link-drop')).toEqual([{ peer: 'P1', detail: 'graceful' }]);
            expect(graceful()).toEqual([]);
            vi.advanceTimersByTime(BALANCE.partyLinkRecoverWindowMs);
            expect(graceful()).toEqual([{
                turn_offered: 'unknown', turn_used: 'no', party_role: 'guest', account: 'signed-out',
                route: 'direct-lan', turn: 'signed-out', recovered: 'no', recover_ms: 'none', was_host: 'no',
                peers: '0', restart: 'none', page: 'visible', cause: 'graceful',
            }]);
            // PMD-ONLINE-K: a teammate leaving is how a party ends, not a fault.
            expect(dropped('graceful')).toEqual([]);
            expect(reports.mock.calls.filter(([, text]) => text.startsWith('Party link dropped'))).toEqual([]);
        });

        it('classifies a peer the party let go for a stalled send as stalled, an issue with its tags', async () => {
            const pc = await connect(ALICE);
            await connect(BOB);
            log.noteSendStall(ALICE, 'intent');
            // Closing the connection is what lets it go; closed alone reads graceful.
            pc.ice('closed');
            pc.pc('closed');
            log.system('party', 'peerLeave', { peer: ALICE });
            expect(entries('send-stall')).toEqual([{ peer: 'P1', detail: 'intent' }]);
            expect(entries('link-drop')).toEqual([{ peer: 'P1', detail: 'stalled' }]);
            vi.advanceTimersByTime(BALANCE.partyLinkRecoverWindowMs);
            const [tags] = dropped('stalled');
            expect(tags).toEqual({
                turn_offered: 'unknown', turn_used: 'no', party_role: 'guest', account: 'signed-out',
                route: 'direct-lan', turn: 'signed-out', recovered: 'no', recover_ms: 'none', was_host: 'no',
                peers: '1', restart: 'none', page: 'visible', reason: 'stalled', transport: 'p2p',
            });
            expectPrivateTags(tags);
            expect(graceful()).toEqual([]);
        });

        it('a stall noted for a peer that is not linked marks nothing', async () => {
            log.noteSendStall(ALICE, 'intent');
            await connect(ALICE);
            log.system('party', 'peerLeave', { peer: ALICE });
            expect(entries('send-stall')).toEqual([]);
            expect(entries('link-drop')).toEqual([{ peer: 'P1', detail: 'graceful' }]);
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

        it('a connection the observer was not watching still gets a cause (was "unknown", Sentry 2026-12-02)', async () => {
            // A Trystero shared peer carried over a leave and rejoin: built
            // before this attempt, so nothing observes it.
            const pc = new FakePeerConnection();
            pc.iceConnectionState = 'connected';
            pc.connectionState = 'connected';
            log.bindPeerConnection(ALICE, pc);
            log.system('party', 'peerJoin', { peer: ALICE });
            const lost = vi.fn();
            log.onLinkLost = lost;
            pc.ice('disconnected');
            log.system('party', 'peerLeave', { peer: ALICE });
            expect(entries('link-drop')).toEqual([{ peer: 'P1', detail: 'ice-disconnected' }]);
            expect(lost).toHaveBeenCalledExactlyOnceWith({ cause: 'ice-disconnected', peersLeft: 0, restart: 'none' });
        });

        it('a peer Trystero listed no connection for is unbound, never unknown', () => {
            log.system('party', 'peerJoin', { peer: ALICE });
            log.system('party', 'peerLeave', { peer: ALICE });
            expect(entries('link-drop')).toEqual([{ peer: 'P1', detail: 'unbound' }]);
            vi.advanceTimersByTime(BALANCE.partyLinkRecoverWindowMs);
            expect(dropped('unbound')).toHaveLength(1);
            expect(dropped('unknown')).toEqual([]);
        });

        it('a teammate leaving is no lost link: the rejoin path is not asked', async () => {
            const lost = vi.fn();
            log.onLinkLost = lost;
            await connect(ALICE);
            log.system('party', 'peerLeave', { peer: ALICE });
            expect(lost).not.toHaveBeenCalled();
        });

        describe('our own page slept, and the far side closed the link meanwhile', () => {
            /** The heartbeat runs, stops for `ms`, and the link's close is heard `after` ms past waking. */
            async function wake(ms: number, after: number, beatFirst = true): Promise<ReturnType<typeof vi.fn>> {
                const lost = vi.fn();
                log.onLinkLost = lost;
                await connect(ALICE);
                log.pageBeat();
                vi.advanceTimersByTime(ms);
                if (beatFirst) log.pageBeat();
                vi.advanceTimersByTime(after);
                log.system('party', 'peerLeave', { peer: ALICE });
                return lost;
            }
            const SLEPT = BALANCE.partyPingStaleMs + 1_000;

            it.each([['the beat', true], ['the close', false]])('is a lost link, counted as before, whichever wakes first: %s', async (_first, beatFirst) => {
                expect(await wake(SLEPT, 0, beatFirst)).toHaveBeenCalledExactlyOnceWith({ cause: 'graceful', peersLeft: 0, restart: 'none', slept: true });
                expect(entries('link-drop')).toEqual([{ peer: 'P1', detail: 'graceful page-slept' }]);
                vi.advanceTimersByTime(BALANCE.partyLinkRecoverWindowMs);
                expect(graceful()).toHaveLength(1);
                expect(dropped('graceful')).toEqual([]);
            });

            it('is a teammate leaving after a sleep too short to be let go for, or once the link outlived it', async () => {
                expect(await wake(BALANCE.partyPingStaleMs, 0)).not.toHaveBeenCalled();
                expect(await wake(SLEPT, BALANCE.partyPingProbeMs + 1)).not.toHaveBeenCalled();
            });

            it('says our page slept when only our own pings notice, up to 20 s after waking', async () => {
                const lost = vi.fn();
                log.onLinkLost = lost;
                await connect(ALICE);
                log.pageBeat();
                vi.advanceTimersByTime(SLEPT);
                log.pageBeat();
                vi.advanceTimersByTime(BALANCE.partyPingStaleMs + BALANCE.partyPingProbeMs);
                log.noteLinkSilent(ALICE);
                log.system('party', 'peerLeave', { peer: ALICE });
                expect(lost).toHaveBeenCalledExactlyOnceWith({ cause: 'stalled', peersLeft: 0, restart: 'none', slept: true });
            });

            it('is forgotten with the party: the next one starts awake', async () => {
                log.pageBeat();
                log.system('party', 'leave');
                vi.advanceTimersByTime(SLEPT);
                expect(await wake(1_000, 0)).not.toHaveBeenCalled();
            });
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
                turn_offered: 'unknown', turn_used: 'no', party_role: 'guest', account: 'signed-out',
                route: 'direct-lan', turn: 'signed-out', recovered: 'yes', recover_ms: '3-10s', was_host: 'no',
                peers: '0', restart: 'none', page: 'visible', reason: 'ice-failed', transport: 'p2p',
            }]);
        });

        it('does not count a rejoin after the window closed', async () => {
            await connect(ALICE);
            log.system('party', 'peerLeave', { peer: ALICE });
            vi.advanceTimersByTime(BALANCE.partyLinkRecoverWindowMs);
            await connect(ALICE);
            expect(entries('link-recovered')).toEqual([]);
            expect(graceful().map(facts => facts['recovered'])).toEqual(['no']);
        });

        it('reports each failing cause once per session', async () => {
            // An expected-network kind: only a sampled device's day sends it
            // (`expected-network.ts`), and this one is. The day is drawn at
            // its first record, which is the first link's paired count.
            const random = vi.spyOn(Math, 'random').mockReturnValue(0);
            for (const peer of [ALICE, BOB]) {
                (await connect(peer)).ice('failed');
                log.system('party', 'peerLeave', { peer });
            }
            vi.advanceTimersByTime(BALANCE.partyLinkRecoverWindowMs);
            // Both reached the dedupe path; `captureDegradation` sends the message once.
            expect(dropped('ice-failed')).toHaveLength(2);
            reports.mockRestore();
            const capture = vi.spyOn(TestBed.inject(CrashReportService), 'captureMessage').mockImplementation(() => undefined);
            for (const peer of [CAROL, ALICE]) {
                (await connect(peer)).ice('failed');
                log.system('party', 'peerLeave', { peer });
            }
            vi.advanceTimersByTime(BALANCE.partyLinkRecoverWindowMs);
            random.mockRestore();
            expect(capture.mock.calls.filter(([text]) => text === 'Party link dropped: ice-failed')).toHaveLength(1);
        });

        it('ignores a peer that never connected, a refused one, and our own leave', async () => {
            log.system('party', 'peerLeave', { peer: ALICE });
            await connect(BOB);
            log.system('party', 'leave');
            log.system('party', 'peerLeave', { peer: BOB });
            vi.advanceTimersByTime(BALANCE.partyLinkRecoverWindowMs);
            expect(entries('link-drop')).toEqual([]);
            expect(reports.mock.calls.filter(([, text]) => text.startsWith('Party link dropped'))).toEqual([]);
            expect(graceful()).toEqual([]);
        });

        describe('when an ICE restart was tried on the dropped link (doc 49 §7.2 item 5)', () => {
            const held = () => sent(LINK_HELD_MESSAGE);

            it('reports a link the restart held on its own, with how long it was down, and records no drop', async () => {
                const pc = await connect(ALICE);
                await connect(BOB);
                const sink = log.linkUpkeepSink;
                sink.dropRestart!(pc as unknown as RTCPeerConnection, { kind: 'tried', by: 'offer' });
                sink.dropRestart!(pc as unknown as RTCPeerConnection, { kind: 'held', downMs: 6_200 });
                expect(entries('link-restart')).toEqual([{ peer: 'P1', detail: 'tried by=offer' }]);
                expect(entries('link-held')).toEqual([{ peer: 'P1', detail: 'down=3-10s past-close' }]);
                const [tags] = held();
                expect(tags).toEqual({
                    turn_offered: 'unknown', turn_used: 'no', party_role: 'guest', account: 'signed-out',
                    route: 'direct-lan', turn: 'signed-out', down_ms: '3-10s', past_close: 'yes', page: 'visible',
                    peers: '2', transport: 'p2p',
                });
                expectPrivateTags(tags);
                vi.advanceTimersByTime(BALANCE.partyLinkRecoverWindowMs);
                expect(reports.mock.calls.filter(([, text]) => text.startsWith('Party link dropped'))).toEqual([]);
            });

            it('says when a held link was down for less than Trystero’s close, which the last read never counted', async () => {
                const pc = await connect(ALICE);
                log.linkUpkeepSink.dropRestart!(pc as unknown as RTCPeerConnection, { kind: 'tried', by: 'ask' });
                log.linkUpkeepSink.dropRestart!(pc as unknown as RTCPeerConnection, { kind: 'held', downMs: 2_000 });
                expect(held().map(tags => [tags['down_ms'], tags['past_close']])).toEqual([['1-3s', 'no']]);
            });

            it('tags the drop of a link the restart did not hold restart:tried, and tells the rejoin path', async () => {
                const lost = vi.fn();
                log.onLinkLost = lost;
                const pc = await connect(ALICE, ['srflx', 'srflx']);
                log.linkUpkeepSink.dropRestart!(pc as unknown as RTCPeerConnection, { kind: 'tried', by: 'offer' });
                pc.ice('disconnected');
                pc.pc('disconnected');
                log.system('party', 'peerLeave', { peer: ALICE });
                expect(lost).toHaveBeenCalledExactlyOnceWith({ cause: 'ice-disconnected', peersLeft: 0, restart: 'tried' });
                vi.advanceTimersByTime(BALANCE.partyLinkRecoverWindowMs);
                const [tags] = dropped('ice-disconnected');
                expect(tags).toMatchObject({ route: 'direct-nat', restart: 'tried', recovered: 'no', page: 'visible' });
                expect(held()).toEqual([]);
            });

            it('marks the next link to the same peer afresh, and tags a drop on a hidden page', async () => {
                const first = await connect(ALICE);
                log.linkUpkeepSink.dropRestart!(first as unknown as RTCPeerConnection, { kind: 'tried', by: 'offer' });
                first.ice('failed');
                log.system('party', 'peerLeave', { peer: ALICE });
                const second = await connect(ALICE);
                log.page('hidden');
                second.ice('failed');
                log.system('party', 'peerLeave', { peer: ALICE });
                vi.advanceTimersByTime(BALANCE.partyLinkRecoverWindowMs);
                // The first drop is reported when the second comes, recovered by the second link.
                expect(dropped('ice-failed').map(tags => [tags['restart'], tags['recovered']])).toEqual([['tried', 'yes'], ['none', 'no']]);
                expect(dropped('ice-failed').map(tags => tags['page'])).toEqual(['visible', 'hidden']);
            });

            it('logs a step on a connection no admitted peer holds, and reports nothing for it', () => {
                new Observed();
                const pc = FakePeerConnection.built.at(-1)!;
                log.linkUpkeepSink.dropRestart!(pc as unknown as RTCPeerConnection, { kind: 'held', downMs: 7_000 });
                expect(held()).toEqual([]);
                expect(log.snapshot().filter(entry => entry.kind === 'link-held')).toHaveLength(1);
            });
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
                const [tags] = graceful();
                expect(tags).toEqual({
                    turn_offered: 'unknown', turn_used: 'no', party_role: 'guest', account: 'signed-out',
                    route: 'direct-lan', turn: 'signed-out', recovered: 'no', recover_ms: 'none',
                    was_host: 'yes', migration_ms: '1-3s', peers: '1', restart: 'none', page: 'visible', cause: 'graceful',
                });
                expectPrivateTags(tags);
            });

            it('tags migration_ms none when no new host was named in the window', async () => {
                await connect(ALICE);
                setHost(ALICE);
                log.system('party', 'peerLeave', { peer: ALICE });
                setHost(null);
                vi.advanceTimersByTime(BALANCE.partyLinkRecoverWindowMs);
                expect(graceful().map(facts => [facts['was_host'], facts['migration_ms']])).toEqual([['yes', 'none']]);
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
                expect(graceful()).toEqual([{
                    turn_offered: 'unknown', turn_used: 'no', party_role: 'guest', account: 'signed-out',
                    route: 'direct-lan', turn: 'signed-out', recovered: 'yes', recover_ms: '3-10s',
                    was_host: 'yes', migration_ms: 'none', peers: '0', restart: 'none', page: 'visible', cause: 'graceful',
                }]);
            });

            it('a guest\'s drop carries no migration tag', async () => {
                await connect(ALICE);
                await connect(BOB);
                setHost(ALICE);
                log.system('party', 'peerLeave', { peer: BOB });
                vi.advanceTimersByTime(BALANCE.partyLinkRecoverWindowMs);
                expect(graceful()).toEqual([{
                    turn_offered: 'unknown', turn_used: 'no', party_role: 'guest', account: 'signed-out',
                    route: 'direct-lan', turn: 'signed-out', recovered: 'no', recover_ms: 'none', was_host: 'no',
                    peers: '1', restart: 'none', page: 'visible', cause: 'graceful',
                }]);
            });
        });
    });

    it('no outcome tag or breadcrumb fact carries a URL, an address or a peer id', async () => {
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
            'Party link dropped: ice-failed',
        ]);
        for (const tags of tagged) expectPrivateTags(tags);
        for (const sentinel of SENTINELS) expect(JSON.stringify(reports.mock.calls)).not.toContain(sentinel);
        for (const [crumb] of breadcrumbs.mock.calls) expectPrivateTags(crumb.facts);
        for (const sentinel of SENTINELS) expect(JSON.stringify(breadcrumbs.mock.calls)).not.toContain(sentinel);
    });
});
