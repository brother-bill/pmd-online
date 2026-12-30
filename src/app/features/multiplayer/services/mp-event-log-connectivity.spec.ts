import { BALANCE } from '../../../shared/config/balance.config';
import { CrashReportService } from '../../../core/services/crash-report/crash-report.service';
import { TestBed } from '@angular/core/testing';
import { afterEach, beforeEach, describe, expect, it, vi, type MockInstance } from 'vitest';
import type { MpLogEntry } from '../../../shared/lib/net/mp-event-log';
import { buildIssueReportSummary, exportJoinAttempts } from '../lib/issue-report';
import { MpEventLogService } from './mp-event-log.service';

/**
 * Connectivity into the multiplayer event log (doc 52 §4): a fake
 * `RTCPeerConnection` built through the class `joinRoom` is given as its
 * `rtcPolyfill`, driven through the states a real pairing goes through, and
 * read back as the log's entries and summary.
 */

/** Every value here is something the log must never carry (doc 49 §3). */
const SENTINELS = ['203.0.113.77', '198.51.100.9', '54321', '3478', 'turn.sentinel.example', 'SNTLufrag'];

/** A stats report as Chromium shapes it: every address, port, URL and ufrag present. */
function statsReport(remote: string[], selected: { local: string; remote: string; relayProtocol?: string } | null) {
    const entries: Record<string, unknown>[] = [
        {
            id: 'L1',
            type: 'local-candidate',
            candidateType: selected?.local ?? 'host',
            address: '198.51.100.9',
            ip: '198.51.100.9',
            port: 54321,
            protocol: 'udp',
            relayProtocol: selected?.relayProtocol,
            url: 'turns:turn.sentinel.example:3478',
            usernameFragment: 'SNTLufrag',
        },
        ...remote.map((candidateType, i) => ({
            id: `R${i}`,
            type: 'remote-candidate',
            candidateType,
            address: '203.0.113.77',
            port: 54321,
            relatedAddress: '198.51.100.9',
            relatedPort: 3478,
            usernameFragment: 'SNTLufrag',
        })),
    ];
    if (selected) {
        const remoteId = `R${remote.indexOf(selected.remote)}`;
        entries.push(
            { id: 'CP1', type: 'candidate-pair', localCandidateId: 'L1', remoteCandidateId: remoteId },
            { id: 'T1', type: 'transport', selectedCandidatePairId: 'CP1' },
        );
    }
    return new Map(entries.map(entry => [entry['id'] as string, entry]));
}

/** Just enough of `RTCPeerConnection` for the observer: three states, their events, `getStats`. */
class FakePeerConnection extends EventTarget {
    static built: FakePeerConnection[] = [];
    iceConnectionState: RTCIceConnectionState = 'new';
    connectionState: RTCPeerConnectionState = 'new';
    iceGatheringState: RTCIceGatheringState = 'new';
    stats = new Map<string, unknown>();
    signalingState: RTCSignalingState = 'stable';
    /** What `addIceCandidate` was handed, and whether the browser accepts the next one. */
    added: (RTCIceCandidateInit | null | undefined)[] = [];
    rejectCandidates = false;
    setRemoteDescription(): Promise<void> { return Promise.resolve(); }
    addIceCandidate(candidate?: RTCIceCandidateInit | null): Promise<void> {
        this.added.push(candidate);
        return this.rejectCandidates ? Promise.reject(new Error('OperationError')) : Promise.resolve();
    }

    constructor(readonly configuration?: RTCConfiguration) {
        super();
        FakePeerConnection.built.push(this);
    }

    getStats(): Promise<Map<string, unknown>> {
        return Promise.resolve(this.stats);
    }

    /** Gather these local candidate types, each a full candidate line with an address in it. */
    gather(types: string[]): void {
        this.setGathering('gathering');
        for (const type of types) {
            const event = Object.assign(new Event('icecandidate'), {
                candidate: {
                    type,
                    candidate: `candidate:1 1 udp 2122 203.0.113.77 54321 typ ${type}`,
                    address: '203.0.113.77',
                    port: 54321,
                    usernameFragment: 'SNTLufrag',
                },
            });
            this.dispatchEvent(event);
        }
        this.dispatchEvent(Object.assign(new Event('icecandidate'), { candidate: null }));
        this.setGathering('complete');
    }

    ice(state: RTCIceConnectionState): void {
        this.iceConnectionState = state;
        this.dispatchEvent(new Event('iceconnectionstatechange'));
    }

    pc(state: RTCPeerConnectionState): void {
        this.connectionState = state;
        this.dispatchEvent(new Event('connectionstatechange'));
    }

    private setGathering(state: RTCIceGatheringState): void {
        this.iceGatheringState = state;
        this.dispatchEvent(new Event('icegatheringstatechange'));
    }
}

const connectivityKinds = ['ice-gather', 'ice-state', 'pc-state', 'ice-remote', 'ice-route'];

const iceEntries = (entries: MpLogEntry[]) =>
    entries
        .filter(entry => connectivityKinds.includes(entry.kind))
        .map(({ kind, peer, detail }) => ({ kind, peer, detail }));

/** Every value each failure tag may take (the tags are enums; anything else is a leak). */
const TAG_VALUES: Record<string, RegExp> = {
    turn: /^(ok|unconfigured|signed-out|timeout|error|none)$/,
    intent: /^(create|join)$/,
    relay_gathered: /^(yes|no)$/,
    local_types: /^(none|(host|prflx|relay|srflx)(,(host|prflx|relay|srflx))*)$/,
    sockets_open: /^(0|1\+)$/,
    // What the relays did, by position in the pinned list (`signalingTags`).
    relays_open: /^(none|unknown|\d+(,\d+)*)$/,
    relays_delivered: /^(none|unknown|\d+(,\d+)*)$/,
    relays_refused: /^(none|unknown|\d+(,\d+)*)$/,
    room_heard: /^(peer|own|none|unknown)$/,
    reason: /^(password|pairing|join-error|unavailable|no-peer)$/,
    peers: /^\d$/,
    transport: /^(turn|turn-not-gathered|stun-only)$/,
    stage: /^(signaling|announced|pairing|connected)$/,
    local_candidates: /^host:\d+ srflx:\d+ relay:\d+$/,
    remote_candidates: /^host:\d+ srflx:\d+ relay:\d+$/,
    relay_candidates: /^\d+$/,
    transports_tried: /^(stun|stun,turn)$/,
    turn_in_room: /^(yes|no|unknown)$/,
    // The four every party report shares (`turnReportTags`); a failed join made no link.
    turn_offered: /^(yes|no|unknown)$/,
    turn_used: /^none$/,
    party_role: /^(host|guest)$/,
    account: /^(signed-in|signed-out|unknown)$/,
};

/** Present only once the party has a report tag (a create mints one; a join hears it). */
const OPTIONAL_TAGS: Record<string, RegExp> = { party_tag: /^[0-9a-f]{8}$/ };

function expectEnumTags(tags: Record<string, string> | undefined): void {
    const keys = Object.keys(tags ?? {}).filter(key => !(key in OPTIONAL_TAGS));
    expect(keys.sort()).toEqual(Object.keys(TAG_VALUES).sort());
    for (const [key, pattern] of Object.entries(OPTIONAL_TAGS)) if (tags?.[key] !== undefined) expect(tags[key]).toMatch(pattern);
    for (const [key, value] of Object.entries(tags ?? {})) expect(value).toMatch(TAG_VALUES[key] ?? OPTIONAL_TAGS[key]);
}

/** Let a `getStats` read land. */
const flush = () => vi.advanceTimersByTimeAsync(0);

describe('MpEventLogService — connectivity (doc 52 §4)', () => {
    let log: MpEventLogService;
    let Observed: typeof RTCPeerConnection;

    const build = (): FakePeerConnection => {
        new Observed({ iceServers: [] });
        return FakePeerConnection.built.at(-1)!;
    };

    beforeEach(() => {
        vi.useFakeTimers({ now: 1_000_000 });
        // A pairing is a breadcrumb, never a `captureDegradation` call
        // (PMD-ONLINE-H), so these specs' failure counts need no pinned roll.
        FakePeerConnection.built = [];
        TestBed.configureTestingModule({});
        log = TestBed.inject(MpEventLogService);
        Observed = log.peerConnectionClass(FakePeerConnection as unknown as typeof RTCPeerConnection)!;
    });

    afterEach(() => {
        vi.restoreAllMocks();
        vi.useRealTimers();
        vi.restoreAllMocks();
        TestBed.resetTestingModule();
    });

    it('retains a failed pairing without a peer join, separately from pooled offers, with safe exports', async () => {
        const failure = vi.spyOn(TestBed.inject(CrashReportService), 'captureDegradation').mockImplementation(() => undefined);
        log.beginAttempt('join');
        for (let i = 0; i < 20; i++) build().gather(['host']);
        const pc = build();
        pc.stats = statsReport(['relay'], { local: 'relay', remote: 'relay', relayProtocol: 'tls' });
        pc.ice('checking');
        pc.ice('failed');
        await flush();
        const attempt = log.attemptSnapshots()[0];
        expect(attempt.connectedPeers).toBe(0);
        expect(attempt.connections.filter(c => c.pairing)).toHaveLength(1);
        expect(attempt.connections.at(-1)).toMatchObject({ stats: 'available', remote: { relay: 1 }, link: { route: 'relayed' } });
        expect(failure).toHaveBeenCalledTimes(1);
        for (const value of SENTINELS) expect(JSON.stringify([attempt, failure.mock.calls])).not.toContain(value);
        expectEnumTags(failure.mock.calls[0][2]);
        log.endAttempt();
        expect(log.attemptSnapshots()[0].endedAt).not.toBeNull();
        log.beginAttempt('create');
        expect(log.attemptSnapshots()).toHaveLength(2);
        expect(failure).toHaveBeenCalledTimes(1);
    });

    describe('the pairing failure warning\'s tags', () => {
        let failure: MockInstance<CrashReportService['captureDegradation']>;
        const tags = (): Record<string, string> => {
            expect(failure).toHaveBeenCalledTimes(1);
            const [where, , sent] = failure.mock.calls[0];
            expect(where).toBe('party/connectivity');
            expectEnumTags(sent);
            return sent!;
        };
        /** A pairing that gathers `types` and then fails, which is what raises the warning. */
        const failPairing = async (types: string[]): Promise<void> => {
            const pc = build();
            pc.gather(types);
            pc.stats = statsReport(['srflx'], null);
            pc.ice('checking');
            pc.ice('failed');
            await flush();
        };
        const openSockets = (...states: number[]) =>
            log.watchRelaySockets(() =>
                Object.fromEntries(states.map((readyState, i) => [`wss://relay${i}.sentinel.example/party-SHARE7`, { readyState }])));

        beforeEach(() => {
            failure = vi.spyOn(TestBed.inject(CrashReportService), 'captureDegradation').mockImplementation(() => undefined);
        });

        it('a signed-out create that gathered no relay', async () => {
            log.turnCredentials('signed-out');
            log.beginAttempt('create');
            openSockets(0, 3);
            await failPairing(['srflx', 'host', 'host']);
            expect(tags()).toEqual({
                turn: 'signed-out', intent: 'create', relay_gathered: 'no', local_types: 'host,srflx', sockets_open: '0',
                relays_open: 'none', relays_delivered: 'none', relays_refused: 'none', room_heard: 'none',
                reason: 'pairing', peers: '0', transport: 'stun-only',
                stage: 'pairing', local_candidates: 'host:2 srflx:1 relay:0', remote_candidates: 'host:0 srflx:0 relay:0',
                relay_candidates: '0', transports_tried: 'stun', turn_in_room: 'unknown',
                turn_offered: 'unknown', turn_used: 'none', party_role: 'host', account: 'signed-out',
                // A create mints the party's report tag (owner 2026-12-02).
                party_tag: log.reportTag(),
            });
            expect(log.reportTag()).toMatch(/^[0-9a-f]{8}$/);
        });

        it('a join with TURN credentials that DID gather a relay candidate', async () => {
            log.beginAttempt('join');
            log.turnCredentials('ok ttl=3600');
            openSockets(1, 0, 1);
            for (let i = 0; i < 3; i++) build().gather(['host', 'relay']);
            await failPairing(['host', 'srflx', 'relay']);
            expect(tags()).toEqual({
                turn: 'ok', intent: 'join', relay_gathered: 'yes', local_types: 'host,relay,srflx', sockets_open: '1+',
                relays_open: '7,9', relays_delivered: 'unknown', relays_refused: 'unknown', room_heard: 'unknown',
                reason: 'pairing', peers: '0', transport: 'turn',
                stage: 'pairing', local_candidates: 'host:4 srflx:1 relay:4', remote_candidates: 'host:0 srflx:0 relay:0',
                relay_candidates: '4', transports_tried: 'stun,turn', turn_in_room: 'unknown',
                turn_offered: 'unknown', turn_used: 'none', party_role: 'guest', account: 'signed-in',
            });
        });

        it('a join with TURN credentials that gathered NO relay candidate', async () => {
            log.beginAttempt('join');
            log.turnCredentials('ok ttl=3600');
            openSockets(1);
            await failPairing(['host', 'srflx']);
            expect(tags()).toEqual({
                turn: 'ok', intent: 'join', relay_gathered: 'no', local_types: 'host,srflx', sockets_open: '1+',
                relays_open: '7', relays_delivered: 'unknown', relays_refused: 'unknown', room_heard: 'unknown',
                reason: 'pairing', peers: '0', transport: 'turn-not-gathered',
                stage: 'pairing', local_candidates: 'host:1 srflx:1 relay:0', remote_candidates: 'host:0 srflx:0 relay:0',
                relay_candidates: '0', transports_tried: 'stun,turn', turn_in_room: 'unknown',
                turn_offered: 'unknown', turn_used: 'none', party_role: 'guest', account: 'signed-in',
            });
        });

        it('a join error before any fetch or gather reads as none, and an earlier attempt\'s relay does not count', async () => {
            log.beginAttempt('create');
            build().gather(['relay']);
            log.endAttempt();
            log.beginAttempt('join');
            log.pairingFailure('join-error');
            expect(tags()).toEqual({
                turn: 'none', intent: 'join', relay_gathered: 'no', local_types: 'none', sockets_open: '0',
                relays_open: 'unknown', relays_delivered: 'unknown', relays_refused: 'unknown', room_heard: 'unknown',
                reason: 'join-error', peers: '0', transport: 'stun-only',
                stage: 'signaling', local_candidates: 'host:0 srflx:0 relay:0', remote_candidates: 'host:0 srflx:0 relay:0',
                relay_candidates: '0', transports_tried: 'stun', turn_in_room: 'unknown',
                turn_offered: 'unknown', turn_used: 'none', party_role: 'guest', account: 'unknown',
            });
        });

        it('carries no URL, address, peer id or share code', async () => {
            // The connected peer below is this attempt's first: its "paired"
            // is a breadcrumb (mp-event-log-outcomes.spec), so the one
            // capture is the warning.
            log.beginAttempt('join');
            log.turnCredentials('ok ttl=3600');
            openSockets(1);
            const ok = build();
            ok.gather(['host', 'relay']);
            ok.ice('checking');
            ok.stats = statsReport(['relay'], { local: 'relay', remote: 'relay', relayProtocol: 'tls' });
            ok.ice('connected');
            log.bindPeerConnection('peer-bob-Hh3Jk9Lm2Nn4', ok);
            await failPairing(['host', 'srflx', 'relay']);
            const serialized = JSON.stringify(tags());
            for (const value of [...SENTINELS, 'wss:', 'relay0', 'SHARE7', 'peer-bob', 'Hh3Jk9Lm2Nn4', 'P1', 'pc']) {
                expect(serialized).not.toContain(value);
            }
        });
    });

    it('binds aliases, records signalling, and bounds connection and transition retention', () => {
        log.beginAttempt('join');
        const pc = build();
        pc.ice('checking');
        log.bindPeerConnection('private-peer-identifier', pc);
        for (let i = 0; i < BALANCE.mpDiagnosticTransitionCap + 10; i++) {
            pc.signalingState = i % 2 ? 'stable' : 'have-local-offer';
            pc.dispatchEvent(new Event('signalingstatechange'));
        }
        const record = log.attemptSnapshots()[0].connections[0];
        expect(record.peer).toBe('P1');
        expect(record.transitions).toHaveLength(BALANCE.mpDiagnosticTransitionCap);
        expect(JSON.stringify(record)).not.toContain('private-peer-identifier');
        for (let i = 0; i < BALANCE.mpDiagnosticConnectionCap + 10; i++) build();
        expect(log.attemptSnapshots()[0].connections).toHaveLength(BALANCE.mpDiagnosticConnectionCap);
        expect(log.attemptSnapshots()[0].connections[0].peer).toBe('P1');
    });

    it('ignores late stats and old callbacks after replacement, and adopts an unused pooled offer', async () => {
        log.beginAttempt('join');
        const pooled = build();
        const old = build();
        let resolve!: (stats: Map<string, unknown>) => void;
        vi.spyOn(old, 'getStats').mockImplementation(() => new Promise(done => { resolve = done; }));
        old.ice('connected');
        log.beginAttempt('join');
        const ended = log.attemptSnapshots()[0];
        resolve(statsReport(['relay'], null));
        old.ice('failed');
        await flush();
        expect(log.attemptSnapshots()[0]).toEqual(ended);
        expect(log.attemptSnapshots()[1].connections).toEqual([]);
        await pooled.setRemoteDescription();
        pooled.ice('checking');
        expect(log.attemptSnapshots()[1].connections).toHaveLength(1);
        expect(log.attemptSnapshots()[1].connections[0].pairing).toBe(true);
        log.endAttempt();
        log.beginAttempt('create');
        expect(log.attemptSnapshots().map(a => a.ordinal)).toEqual([2, 3]);
    });

    it('watches a pooled offer again when retention evicted it before checkout', async () => {
        log.beginAttempt('join');
        const pooled = build();
        for (let i = 0; i < BALANCE.mpDiagnosticConnectionCap; i++) build();
        await pooled.setRemoteDescription();
        pooled.ice('checking');
        expect(log.attemptSnapshots()[0].connections.filter(c => c.pairing)).toHaveLength(1);
        expect(log.attemptSnapshots()[0].connections).toHaveLength(BALANCE.mpDiagnosticConnectionCap);
    });

    it('marks rejected, absent and timed-out browser statistics unavailable', async () => {
        vi.spyOn(TestBed.inject(CrashReportService), 'captureDegradation').mockImplementation(() => undefined);
        log.beginAttempt('join');
        const rejected = build();
        vi.spyOn(rejected, 'getStats').mockRejectedValue(new Error('private error'));
        rejected.ice('failed');
        const absent = build();
        Object.defineProperty(absent, 'getStats', { value: undefined });
        absent.ice('failed');
        const delayed = build();
        vi.spyOn(delayed, 'getStats').mockImplementation(() => new Promise(() => undefined));
        delayed.ice('connected');
        await vi.advanceTimersByTimeAsync(BALANCE.mpDiagnosticStatsTimeoutMs);
        expect(log.attemptSnapshots()[0].connections.map(c => c.stats)).toEqual(['unavailable', 'unavailable', 'unavailable']);
    });

    it('observes relay events and replacement maps without retaining URLs or listeners after leave', () => {
        log.beginAttempt('join');
        const socket = Object.assign(new EventTarget(), { readyState: 0 });
        const remove = vi.spyOn(socket, 'removeEventListener');
        log.watchRelaySockets(() => ({ 'wss://private-relay.example': socket }));
        expect(log.attemptSnapshots()[0].sockets).toEqual(['connecting']);
        socket.readyState = 1;
        socket.dispatchEvent(new Event('open'));
        expect(log.attemptSnapshots()[0].sockets).toEqual(['open']);
        socket.readyState = 2;
        vi.advanceTimersByTime(BALANCE.mpDiagnosticSocketPollMs);
        expect(log.attemptSnapshots()[0].sockets).toEqual(['closing']);
        log.endAttempt();
        expect(remove).toHaveBeenCalledTimes(3);
        socket.readyState = 3;
        socket.dispatchEvent(new Event('close'));
        expect(log.attemptSnapshots()[0].sockets).toEqual(['closing']);
        expect(JSON.stringify(log.attemptSnapshots())).not.toContain('private-relay');
    });

    it('builds the real class underneath, with the configuration it was given, once per base class', () => {
        const pc = new Observed({ iceServers: [{ urls: 'stun:stun.example' }] });
        expect(pc).toBeInstanceOf(FakePeerConnection);
        expect((pc as unknown as FakePeerConnection).configuration).toEqual({
            iceServers: [{ urls: 'stun:stun.example' }],
        });
        expect(log.peerConnectionClass(FakePeerConnection as unknown as typeof RTCPeerConnection)).toBe(Observed);
    });

    it('logs a pairing that FAILS: its gather, every transition, and the remote candidates the checks saw', async () => {
        const pc = build();
        pc.gather(['host', 'srflx']);
        pc.stats = statsReport(['host', 'srflx'], null);
        pc.ice('checking');
        pc.pc('connecting');
        pc.ice('failed');
        await flush();
        pc.pc('failed');

        expect(iceEntries(log.snapshot())).toEqual([
            { kind: 'ice-gather', peer: 'pc1', detail: 'host:1 srflx:1 relay:0' },
            { kind: 'ice-state', peer: 'pc1', detail: 'new→checking' },
            { kind: 'pc-state', peer: 'pc1', detail: 'new→connecting' },
            { kind: 'ice-state', peer: 'pc1', detail: 'checking→failed' },
            { kind: 'ice-remote', peer: 'pc1', detail: 'host:1 srflx:1 relay:0' },
            { kind: 'pc-state', peer: 'pc1', detail: 'connecting→failed' },
        ]);
        // No route: it never connected, and nobody ever named its peer.
        expect(log.summary().connectivity.routes).toEqual([]);
        expect(log.summary().connectivity.localCandidates).toEqual(['host', 'srflx']);
    });

    it('logs a pairing that CONNECTS once: the remote candidates and the route, then its peer’s alias', async () => {
        const pc = build();
        pc.gather(['host', 'srflx', 'relay', 'relay']);
        pc.ice('checking');
        pc.stats = statsReport(['host', 'prflx', 'relay'], { local: 'relay', remote: 'prflx', relayProtocol: 'tls' });
        pc.ice('connected');
        await flush();
        pc.pc('connecting');
        pc.pc('connected');
        // A consent blip and back: logged, but the stats are not read twice.
        pc.ice('disconnected');
        pc.ice('connected');
        await flush();

        const before = iceEntries(log.snapshot());
        expect(before).toEqual([
            { kind: 'ice-gather', peer: 'pc1', detail: 'host:1 srflx:1 relay:2' },
            { kind: 'ice-state', peer: 'pc1', detail: 'new→checking' },
            { kind: 'ice-state', peer: 'pc1', detail: 'checking→connected' },
            { kind: 'ice-remote', peer: 'pc1', detail: 'host:1 srflx:0 prflx:1 relay:1' },
            { kind: 'ice-route', peer: 'pc1', detail: 'relayed tls relay↔prflx' },
            { kind: 'pc-state', peer: 'pc1', detail: 'new→connecting' },
            { kind: 'pc-state', peer: 'pc1', detail: 'connecting→connected' },
            { kind: 'ice-state', peer: 'pc1', detail: 'connected→disconnected' },
            { kind: 'ice-state', peer: 'pc1', detail: 'disconnected→connected' },
        ]);
        expect(log.summary().connectivity.routes).toEqual([{ peer: 'pc1', route: 'relayed' }]);

        // Trystero names the peer on `onPeerJoin`: what was `pc1` is P1's.
        log.bindPeerConnection('peer-bob-Hh3Jk9Lm2Nn4', pc);
        expect(iceEntries(log.snapshot())).toEqual(before.map(entry => ({ ...entry, peer: 'P1' })));
        expect(log.entries().filter(entry => entry.peer === 'pc1')).toEqual([]);
        expect(log.summary().connectivity.routes).toEqual([{ peer: 'P1', route: 'relayed' }]);

        // …and whatever it reports from here on goes under P1 directly.
        pc.pc('disconnected');
        expect(log.snapshot().at(-1)).toMatchObject({ kind: 'pc-state', peer: 'P1', detail: 'connected→disconnected' });
    });

    it('keeps a pooled offer that never pairs out of the entries, but counts its candidates for the summary', () => {
        for (let i = 0; i < 20; i++) build().gather(['host', 'relay']);
        expect(iceEntries(log.snapshot())).toEqual([]);
        expect(log.summary().connectivity.localCandidates).toEqual(['host', 'relay']);
    });

    it('gives each connection its own counter, and leaves a failed one under it after another is named', async () => {
        const failed = build();
        const ok = build();
        failed.ice('checking');
        ok.ice('checking');
        ok.stats = statsReport(['host'], { local: 'host', remote: 'host' });
        ok.ice('connected');
        failed.ice('failed');
        await flush();
        log.bindPeerConnection('peer-eve-Qq6Rr8Tt0000', ok);

        expect(iceEntries(log.snapshot())).toEqual([
            { kind: 'ice-state', peer: 'pc1', detail: 'new→checking' },
            { kind: 'ice-state', peer: 'P1', detail: 'new→checking' },
            { kind: 'ice-state', peer: 'P1', detail: 'checking→connected' },
            { kind: 'ice-state', peer: 'pc1', detail: 'checking→failed' },
            { kind: 'ice-remote', peer: 'P1', detail: 'host:1 srflx:0 relay:0' },
            { kind: 'ice-route', peer: 'P1', detail: 'direct-lan host↔host' },
            { kind: 'ice-remote', peer: 'pc1', detail: 'host:0 srflx:0 relay:0' },
        ]);
    });

    it('reads a stats report that cannot be read as `unreadable`, never throwing', async () => {
        const pc = build();
        pc.getStats = () => Promise.reject(new Error('closed'));
        pc.ice('checking');
        pc.ice('failed');
        await flush();
        expect(log.snapshot().at(-1)).toMatchObject({ kind: 'ice-remote', detail: 'unreadable' });
    });

    it('carries the TURN presence, the last rejoin outcome and the relay counts, never a URL', () => {
        log.turnCredentials('ok ttl=3600');
        log.noteTurn(true);
        log.relaySockets(() => ({
            'wss://relay.sentinel.example': { readyState: 1 },
            'wss://b.example': { readyState: 0 },
            'wss://c.example': { readyState: 2 },
        }));
        // A map that cannot be read (Trystero not loaded) logs nothing, and throws nothing.
        log.relaySockets(() => {
            throw new Error('no relays');
        });
        log.page('hidden');
        log.rejoin('rejoining');
        log.rejoin('rejoined');
        log.rejoin('follow blocked:sos');
        log.rejoin('idle');

        expect(
            log
                .snapshot()
                .filter(entry => ['turn-creds', 'relay-sockets', 'page', 'rejoin'].includes(entry.kind))
                .map(({ kind, detail }) => `${kind} ${detail}`),
        ).toEqual([
            'turn-creds ok ttl=3600',
            'relay-sockets open:1 connecting:1 closed:1',
            'page hidden',
            'rejoin rejoining',
            'rejoin rejoined',
            'rejoin follow blocked:sos',
            'rejoin idle',
        ]);
        expect(log.summary().connectivity).toMatchObject({ turn: true, rejoin: 'follow blocked:sos' });
        expect(JSON.stringify(log.snapshot())).not.toContain('wss://');
    });

    describe('remote candidates as they are applied', () => {
        /** Remote candidate lines as WebKit sends them (doc 1406's probe): addresses, an mDNS name, a ufrag. */
        const MDNS = '6f1c2a4e-5b3d-4c1e-9a7f-SNTLmdns.local';
        const remoteLine = (address: string, type: string): RTCIceCandidateInit => ({
            candidate: `candidate:842163049 1 udp 2122260223 ${address} 54321 typ ${type} raddr 198.51.100.9 rport 3478 generation 0 ufrag SNTLufrag`,
            sdpMid: '0',
            sdpMLineIndex: 0,
            usernameFragment: 'SNTLufrag',
        });
        const LINE_SENTINELS = [...SENTINELS, 'SNTLmdns', '.local', 'typ ', 'candidate:', 'raddr'];

        it('counts them by type with mDNS hosts apart, when the stats read none, and never keeps a line', async () => {
            log.beginAttempt('join');
            const pc = build();
            pc.gather(['host', 'srflx']);
            await pc.setRemoteDescription();
            const lines = [
                remoteLine(MDNS, 'host'), remoteLine(MDNS.replace('6f', '7a'), 'host'),
                ...['203.0.113.77', '203.0.113.78', '203.0.113.79', '203.0.113.80'].map(address => remoteLine(address, 'srflx')),
                remoteLine('198.51.100.9', 'host'),
            ];
            for (const candidate of lines) await pc.addIceCandidate(candidate);
            // End of candidates, then a candidate the browser refused: neither was applied.
            await pc.addIceCandidate({ candidate: '', sdpMid: '0' });
            await pc.addIceCandidate(null);
            pc.rejectCandidates = true;
            await expect(pc.addIceCandidate(remoteLine('203.0.113.81', 'relay'))).rejects.toThrow('OperationError');
            // A real failure, with stats that list no remote candidate (WebKit's case).
            pc.ice('checking');
            pc.ice('failed');
            await flush();

            // The browser still got every candidate, as it was given.
            expect(pc.added).toHaveLength(lines.length + 3);
            expect(pc.added[0]).toBe(lines[0]);
            const [connection] = log.attemptSnapshots()[0].connections;
            expect(connection).toMatchObject({
                stats: 'available',
                remote: { host: 0, srflx: 0, prflx: 0, relay: 0 },
                remoteApplied: { host: 1, mdns: 2, srflx: 4, prflx: 0, relay: 0 },
            });
            const [exported] = exportJoinAttempts(log.attemptSnapshots());
            expect(exported.connections[0].remoteAppliedCandidates).toEqual({ host: 1, mdns: 2, srflx: 4, prflx: 0, relay: 0 });

            const serialized = JSON.stringify({
                attempts: log.attemptSnapshots(),
                exported,
                log: log.snapshot(),
                summary: log.summary(),
            });
            for (const sentinel of LINE_SENTINELS) expect(serialized).not.toContain(sentinel);
        });

        it('counts none for a connection the attempt no longer watches', async () => {
            log.beginAttempt('join');
            const pc = build();
            await pc.setRemoteDescription();
            log.beginAttempt('join');
            const ended = structuredClone(log.attemptSnapshots()[0]);
            await pc.addIceCandidate(remoteLine(MDNS, 'host'));
            expect(log.attemptSnapshots()[0]).toEqual(ended);
            expect(ended.connections[0].remoteApplied.mdns).toBe(0);
        });
    });

    it('counts an answered connection whose ICE stays `new` as pairing, and its failure as a pairing failure', async () => {
        const failure = vi.spyOn(TestBed.inject(CrashReportService), 'captureDegradation').mockImplementation(() => undefined);
        log.beginAttempt('join');
        for (let i = 0; i < 3; i++) build().gather(['host']);
        const answered = build();
        answered.gather(['host', 'srflx']);
        expect(log.attemptSnapshots()[0].connections.filter(c => c.pairing)).toEqual([]);

        await answered.setRemoteDescription();
        await flush();
        expect(log.attemptSnapshots()[0].connections.filter(c => c.pairing)).toEqual([
            expect.objectContaining({ pc: 'pc4', ice: 'new', connection: 'new' }),
        ]);
        // Its held gather is reported the moment it was answered.
        expect(iceEntries(log.snapshot())).toEqual([{ kind: 'ice-gather', peer: 'pc4', detail: 'host:1 srflx:1 relay:0' }]);

        // The connection fails without ICE ever checking.
        answered.pc('failed');
        expect(failure).toHaveBeenCalledTimes(1);
        expect(failure.mock.calls[0][1]).toBe('Party connection failed: pairing');
        const attempt = log.attemptSnapshots()[0];
        expect(attempt.failure).toBe('pairing');
        expect(exportJoinAttempts([attempt])[0].connections.map(c => c.role)).toEqual(['pooled', 'pooled', 'pooled', 'attempt']);
    });

    it('reports an answered connection Trystero closes without ICE leaving `new` under its counter', async () => {
        log.beginAttempt('join');
        const answered = build();
        await answered.setRemoteDescription();
        await flush();
        // Trystero's post-SDP give-up: its join error, then the close it destroys the peer with.
        log.pairingFailure('pairing');
        answered.pc('closed');
        expect(log.attemptSnapshots()[0]).toMatchObject({ failure: 'pairing', connections: [{ pc: 'pc1', pairing: true, ice: 'new' }] });
        expect(iceEntries(log.snapshot())).toEqual([{ kind: 'pc-state', peer: 'pc1', detail: 'new→closed' }]);
    });

    it('does not count a connection as pairing when its remote description is refused', async () => {
        log.beginAttempt('join');
        const pc = build();
        vi.spyOn(FakePeerConnection.prototype, 'setRemoteDescription').mockRejectedValueOnce(new Error('InvalidStateError'));
        await expect(pc.setRemoteDescription()).rejects.toThrow('InvalidStateError');
        await flush();
        expect(log.attemptSnapshots()[0].connections[0].pairing).toBe(false);
    });

    it('never lets an address, port, URL or ufrag from a stats report reach the log, the summary or the report', async () => {
        const failed = build();
        failed.gather(['host', 'srflx', 'relay']);
        failed.stats = statsReport(['srflx', 'relay'], null);
        failed.ice('checking');
        failed.ice('failed');
        const ok = build();
        ok.gather(['host', 'relay']);
        ok.ice('checking');
        ok.stats = statsReport(['host', 'relay'], { local: 'relay', remote: 'relay', relayProtocol: 'udp' });
        ok.ice('connected');
        await flush();
        log.bindPeerConnection('peer-bob-Hh3Jk9Lm2Nn4', ok);

        const report = buildIssueReportSummary({
            build: 'dev',
            inParty: true,
            connectedPeers: 1,
            inWorld: false,
            location: 'hub',
            floor: 0,
            chat: { unlocked: true, ui: 'show' },
            log: log.summary(),
            diagnostics: null,
            alias: id => log.alias(id),
        });
        // The sentinel stats really were read: the route came out of them.
        expect(report.connectivity.routes).toEqual([{ peer: 'P1', route: 'relayed' }]);
        const serialized = JSON.stringify({ log: log.snapshot(), summary: log.summary(), report });
        for (const sentinel of SENTINELS) expect(serialized).not.toContain(sentinel);
    });
});
