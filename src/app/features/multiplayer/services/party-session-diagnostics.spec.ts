import { BALANCE } from '../../../shared/config/balance.config';
import { NEVER } from 'rxjs';
import { CrashReportService } from '../../../core/services/crash-report/crash-report.service';
import { TestBed } from '@angular/core/testing';
import type { joinRoom } from '../lib/room-transport';
import { JOIN_ROOM, PartySessionService, RELAY_SOCKETS } from './party-session.service';
import { SaveService } from '../../../core/services/save/save.service';
import { PARTY_SIGNALING_RELAYS } from '../config/signaling.config';
import { TurnCredentialsService } from './turn-credentials.service';
import { NO_TURN } from '../../../../testing/turn-credentials.fixture';

type Handler = (payload: unknown, context: { peerId: string }) => void;

/**
 * One room, with the far side played by the spec: it decides which peers
 * the mesh holds, what their `getStats()` returns and when an `rttProbe` is
 * answered. The shared `trystero` module mock is not used; both transport
 * seams (`JOIN_ROOM`, `RELAY_SOCKETS`) are overridden here.
 */
function fakeTransport() {
    const configs: unknown[] = [];
    const callbacks: NonNullable<Parameters<typeof joinRoom>[2]>[] = [];
    const handlers = new Map<string, Handler>();
    const probes: { payload: { id: number }; target?: string }[] = [];
    const peers: Record<string, { getStats: () => Promise<unknown> }> = {};
    let onPeerJoin: ((peerId: string) => void) | undefined;
    const fake = ((config: unknown, _room: string, callback: NonNullable<Parameters<typeof joinRoom>[2]>) => {
        callbacks.push(callback);
        configs.push(config);
        return {
            makeAction: (name: string) => ({
                send: (payload: unknown, options?: { target: string }) => {
                    if (name === 'rttProbe') probes.push({ payload: payload as { id: number }, target: options?.target });
                    return Promise.resolve();
                },
                set onMessage(handler: Handler) {
                    handlers.set(name, handler);
                },
            }),
            getPeers: () => peers,
            leave: () => Promise.resolve(),
            set onPeerJoin(handler: (peerId: string) => void) {
                onPeerJoin = handler;
            },
            set onPeerLeave(_handler: (peerId: string) => void) {
                // not exercised here
            },
        } as unknown as ReturnType<typeof joinRoom>;
    }) as unknown as typeof joinRoom;
    const sockets: Record<string, { readyState: number }> = {
        [PARTY_SIGNALING_RELAYS[0]]: { readyState: 1 },
        [PARTY_SIGNALING_RELAYS[1]]: { readyState: 0 },
        [PARTY_SIGNALING_RELAYS[2]]: { readyState: 3 },
    };
    TestBed.overrideProvider(JOIN_ROOM, { useValue: fake });
    TestBed.overrideProvider(RELAY_SOCKETS, { useValue: () => sockets });
    return {
        configs,
        callbacks,
        /** A peer's data channel opens, with this stats report behind it. */
        connect(peerId: string, getStats: () => Promise<unknown>) {
            peers[peerId] = { getStats };
            onPeerJoin?.(peerId);
        },
        /** Answer the newest probe sent to `peerId`. */
        answer(peerId: string) {
            const probe = probes.filter(p => p.target === peerId).at(-1);
            if (probe) handlers.get('rttReply')?.({ id: probe.payload.id }, { peerId });
        },
    };
}

const directReport = async () => [
    { id: 'T', type: 'transport', selectedCandidatePairId: 'P' },
    {
        id: 'P',
        type: 'candidate-pair',
        localCandidateId: 'L',
        remoteCandidateId: 'R',
        currentRoundTripTime: 0.061,
        requestsSent: 12,
        responsesReceived: 12,
    },
    { id: 'L', type: 'local-candidate', candidateType: 'srflx', protocol: 'udp', address: '203.0.113.7', port: 50000 },
    { id: 'R', type: 'remote-candidate', candidateType: 'host', protocol: 'udp', address: '192.168.4.2', port: 50001 },
];

describe('party session — signaling relays and connection diagnostics', () => {
    const sessions: PartySessionService[] = [];

    beforeEach(() => {
        // Keep the clock distinct from the port sentinels below.
        vi.useFakeTimers({ now: 1_000_000 });
        TestBed.configureTestingModule({
            providers: [
                { provide: TurnCredentialsService, useValue: NO_TURN },
                {
                    provide: SaveService,
                    useValue: {
                        profileChanges: () => NEVER,
                        getProfile: async () => ({ teamName: 'Team', rankPoints: 0 }),
                        getLeader: async () => null,
                    },
                },
            ],
        });
    });

    afterEach(async () => {
        await Promise.all(sessions.splice(0).map(session => session.leaveParty()));
        TestBed.resetTestingModule();
        vi.useRealTimers();
    });

    function newSession(): PartySessionService {
        const session = TestBed.runInInjectionContext(() => new PartySessionService());
        sessions.push(session);
        return session;
    }

    it('categorizes join errors without exporting identifiers and ignores callbacks from replaced rooms', async () => {
        const transport = fakeTransport();
        const failure = vi.spyOn(TestBed.inject(CrashReportService), 'captureDegradation').mockImplementation(() => undefined);
        const session = newSession();
        await session.joinParty('ABCDEF');
        // Trystero's own error names the peer, the room and the app; only the code is read.
        const details = { roomId: 'party-ABCDEF', peerId: 'secret-peer', appId: 'secret-app', code: 'peer-connect-failed' as const, message: 'could not connect to peer secret-peer after exchanging SDP; private-url' };
        transport.callbacks[0].onJoinError?.(details);
        const first = await session.connectionDiagnostics();
        expect(first.roomId).toBe('party-ABCDEF');
        expect(first.attempts?.[0]).toMatchObject({ failure: 'pairing', connectedPeers: 0 });
        expect(JSON.stringify([first.attempts, failure.mock.calls])).not.toMatch(/ABCDEF|secret-peer|secret-app|private-url/);
        await session.joinParty('GHJKLM');
        transport.callbacks[0].onJoinError?.({ ...details, code: 'decrypt-failed' });
        expect((await session.connectionDiagnostics()).attempts?.[1].failure).toBeNull();
        expect(failure).toHaveBeenCalledTimes(1);
        await session.leaveParty();
        transport.callbacks[1].onJoinError?.(details);
        expect(failure).toHaveBeenCalledTimes(1);
    });

    it('closes a room whose keys could not be made, and says multiplayer is unavailable (Trystero 0.27)', async () => {
        const transport = fakeTransport();
        const session = newSession();
        await session.joinParty('ABCDEF');
        transport.callbacks[0].onJoinError?.({ code: 'identity-failed' });
        expect(session.isActive()).toBe(false);
        expect(session.unavailable()).toBe(true);
    });

    it('hears a page of the previous build trying the party, and lets it go once it stops announcing', async () => {
        const transport = fakeTransport();
        class Relay extends EventTarget {
            readyState = 1;
            sent: string[] = [];
            send = (data: string) => void this.sent.push(data);
        }
        const relay = new Relay();
        TestBed.overrideProvider(RELAY_SOCKETS, { useValue: () => ({ 'wss://relay.test': relay }) });
        const session = newSession();
        await session.joinParty('ABCDEF');
        expect(transport.configs).toHaveLength(1);
        const asked = await vi.waitFor(() => {
            const frame = relay.sent.map(data => JSON.parse(data) as unknown[]).find(([type]) => type === 'REQ');
            expect(frame).toBeDefined();
            return frame!;
        });
        const announce = () => relay.dispatchEvent(new MessageEvent('message', {
            data: JSON.stringify(['EVENT', asked[1], { content: JSON.stringify({ peerId: 'older-page' }) }]),
        }));
        expect(session.olderPageHere()).toBe(false);
        announce();
        expect(session.olderPageHere()).toBe(true);
        await vi.advanceTimersByTimeAsync(BALANCE.partyOlderPageStaleMs - 1_000);
        announce();
        await vi.advanceTimersByTimeAsync(BALANCE.partyOlderPageStaleMs - 1_000);
        expect(session.olderPageHere()).toBe(true);
        await vi.advanceTimersByTimeAsync(1_000);
        expect(session.olderPageHere()).toBe(false);
        announce();
        await session.leaveParty();
        expect(session.olderPageHere()).toBe(false);
        expect(relay.sent.at(-1)).toBe(JSON.stringify(['CLOSE', asked[1]]));
    });

    it('bounds an unreadable stats request and discards results from a replaced room', async () => {
        const transport = fakeTransport();
        const session = newSession();
        await session.joinParty('ABCDEF');
        let resolve!: (value: unknown) => void;
        transport.connect('old-peer', () => new Promise(done => { resolve = done; }));
        const pending = session.connectionDiagnostics();
        await session.leaveParty();
        resolve(await directReport());
        expect((await pending).peers).toEqual([]);
        await session.joinParty('GHJKLM');
        transport.connect('old-peer', () => new Promise(() => undefined));
        const unreadable = session.connectionDiagnostics();
        await vi.advanceTimersByTimeAsync(BALANCE.mpDiagnosticStatsTimeoutMs);
        expect((await unreadable).peers[0].route).toBe('unknown');
    });

    it('signals on the pinned relay list, not on Trystero’s app-id-derived default', async () => {
        const transport = fakeTransport();
        await newSession().joinParty('ABCDEF');
        expect(transport.configs).toEqual([
            {
                appId: 'pmd-online',
                relayConfig: { urls: [...PARTY_SIGNALING_RELAYS] },
                maxReceiveBytes: BALANCE.partyMaxInboundBytes,
                // Candidates ride in the offer and answer, never trickled after
                // (e2e/network/README.md, "Why rtt-150 could end on two pairs").
                trickleIce: false,
            },
        ]);
    });

    it('reports route, both round trips, join time and relay sockets, with no address in it', async () => {
        const transport = fakeTransport();
        const session = newSession();
        await session.joinParty('ABCDEF');
        await vi.advanceTimersByTimeAsync(1_200);
        // Three app-level pings, answered after 40, 90 and 50 ms: the join
        // probe at t=1200, then the ping ticks at t=5000 and t=10000.
        transport.connect('peer-a', directReport);
        await vi.advanceTimersByTimeAsync(40);
        transport.answer('peer-a');
        await vi.advanceTimersByTimeAsync(5_000 - 1_240);
        await vi.advanceTimersByTimeAsync(90);
        transport.answer('peer-a');
        await vi.advanceTimersByTimeAsync(10_000 - 5_090);
        await vi.advanceTimersByTimeAsync(50);
        transport.answer('peer-a');

        const report = await session.connectionDiagnostics();
        expect(report.joinedBy).toBe('join');
        expect(report.firstPeerAfterJoinMs).toBe(1_200);
        expect(report.relays).toEqual([
            { url: PARTY_SIGNALING_RELAYS[0], state: 'open' },
            { url: PARTY_SIGNALING_RELAYS[1], state: 'connecting' },
            { url: PARTY_SIGNALING_RELAYS[2], state: 'closed' },
        ]);
        expect(report.peers).toEqual([
            {
                peerId: 'peer-a',
                route: 'direct-nat',
                localCandidate: 'srflx',
                remoteCandidate: 'host',
                protocol: 'udp',
                relayProtocol: null,
                iceRttMs: 61,
                consentChecks: { sent: 12, answered: 12 },
                pingRttMs: 50,
                // No probe channel on a fake connection: the ping is the queued one.
                queuedPingRttMs: 50,
                pingPath: 'channel',
                pingSpread: { samples: 3, medianMs: 50, jitterMs: 45 },
                connectedAfterJoinMs: 1_200,
            },
        ]);
        const text = JSON.stringify(report);
        for (const leak of ['203.0.113.7', '192.168.4.2', '50000', '50001']) expect(text).not.toContain(leak);
    });

    it('marks a room we created, and reads a peer whose stats fail as unknown', async () => {
        const transport = fakeTransport();
        const session = newSession();
        await session.createParty();
        transport.connect('peer-b', () => Promise.reject(new Error('closed')));
        const report = await session.connectionDiagnostics();
        expect(report.joinedBy).toBe('create');
        expect(report.peers[0]).toMatchObject({ peerId: 'peer-b', route: 'unknown', iceRttMs: null });
    });

    it('forgets the join clock and ping samples on leave', async () => {
        const transport = fakeTransport();
        const session = newSession();
        await session.joinParty('ABCDEF');
        transport.connect('peer-a', directReport);
        transport.answer('peer-a');
        await session.leaveParty();
        const report = await session.connectionDiagnostics();
        expect(report).toMatchObject({ joinedBy: null, firstPeerAfterJoinMs: null, peers: [] });
    });
});
