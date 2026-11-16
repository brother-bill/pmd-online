import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { NEVER } from 'rxjs';
import { TestBed } from '@angular/core/testing';
import type { JoinRoomConfig, joinRoom } from 'trystero';
import { JOIN_ROOM, PartySessionService } from './party-session.service';
import { SaveService } from '../../../core/services/save/save.service';
import { PmdAuthService } from '../../../core/services/auth/pmd-auth.service';
import { BALANCE } from '../../../shared/config/balance.config';
import { SAMPLE_TURN } from '../../../../testing/turn-credentials.fixture';

/**
 * TURN credentials into the party room (doc 52 §2.4). The real
 * `TurnCredentialsService` runs behind a stubbed `fetch` and a stubbed
 * session, and `JOIN_ROOM` records the config each room was opened with.
 *
 * What has to hold: a signed-in join carries `turnConfig`; a signed-out
 * one, a 503 and a timeout join STUN-only exactly as before TURN existed;
 * the join never waits past `turnCredentialsTimeoutMs`; and a refreshed set
 * reaches the open links through `setConfiguration`.
 */

const STUN = { urls: 'stun:stun.l.google.com:19302' };

function json(body: unknown, status = 200): Response {
    return { ok: status < 400, status, json: async () => body } as unknown as Response;
}

/** A connected peer's `RTCPeerConnection`, as far as a refresh touches it. */
function fakeConnection(iceServers: RTCIceServer[]) {
    let config: RTCConfiguration = { iceServers, bundlePolicy: 'max-bundle' };
    const setConfiguration = vi.fn((next: RTCConfiguration) => {
        config = next;
    });
    return {
        getConfiguration: () => config,
        setConfiguration,
        getStats: async () => [],
    };
}

function fakeTransport() {
    const configs: JoinRoomConfig[] = [];
    const peers: Record<string, ReturnType<typeof fakeConnection>> = {};
    const fake = ((config: JoinRoomConfig) => {
        configs.push(config);
        return {
            makeAction: () => ({
                send: () => Promise.resolve(),
                set onMessage(_handler: unknown) {
                    // not exercised here
                },
            }),
            getPeers: () => peers,
            leave: () => Promise.resolve(),
            set onPeerJoin(_handler: unknown) {
                // not exercised here
            },
            set onPeerLeave(_handler: unknown) {
                // not exercised here
            },
        } as unknown as ReturnType<typeof joinRoom>;
    }) as unknown as typeof joinRoom;
    TestBed.overrideProvider(JOIN_ROOM, { useValue: fake });
    return { configs, peers };
}

describe('party session — TURN credentials into joinRoom (doc 52 §2.4)', () => {
    const sessions: PartySessionService[] = [];
    let signedIn: boolean;
    let fetchMock: ReturnType<typeof vi.fn>;

    beforeEach(() => {
        vi.useFakeTimers({ now: 5_000_000 });
        signedIn = true;
        fetchMock = vi.fn(async () => json(SAMPLE_TURN));
        vi.stubGlobal('fetch', fetchMock);
        TestBed.configureTestingModule({
            providers: [
                {
                    provide: SaveService,
                    useValue: {
                        profileChanges: () => NEVER,
                        getProfile: async () => ({ teamName: 'Team', rankPoints: 0 }),
                        getLeader: async () => null,
                    },
                },
                { provide: PmdAuthService, useValue: { isSignedIn: () => signedIn, renewSession: async () => false } },
            ],
        });
    });

    afterEach(async () => {
        await Promise.all(sessions.splice(0).map(session => session.leaveParty()));
        TestBed.resetTestingModule();
        vi.unstubAllGlobals();
        vi.useRealTimers();
    });

    function newSession(): PartySessionService {
        const session = TestBed.runInInjectionContext(() => new PartySessionService());
        sessions.push(session);
        return session;
    }

    it('passes the credentials as turnConfig, and nothing that would replace STUN or force the relay', async () => {
        const transport = fakeTransport();
        expect(await newSession().joinParty('ABCDEF')).toBe(true);
        expect(transport.configs).toHaveLength(1);
        const [config] = transport.configs;
        expect(config.turnConfig).toEqual([
            { urls: SAMPLE_TURN.urls, username: SAMPLE_TURN.username, credential: SAMPLE_TURN.credential },
        ]);
        expect(config.rtcConfig).toBeUndefined();
        expect(JSON.stringify(config)).not.toContain('iceTransportPolicy');
    });

    it('joins STUN-only when signed out, with no request made', async () => {
        signedIn = false;
        const transport = fakeTransport();
        expect(await newSession().joinParty('ABCDEF')).toBe(true);
        expect('turnConfig' in transport.configs[0]).toBe(false);
        expect(fetchMock).not.toHaveBeenCalled();
    });

    it('joins STUN-only on the 503 of a deployment with no TURN server', async () => {
        fetchMock.mockImplementation(async () => json({ code: 'turn_unconfigured' }, 503));
        const transport = fakeTransport();
        expect(await newSession().joinParty('ABCDEF')).toBe(true);
        expect('turnConfig' in transport.configs[0]).toBe(false);
    });

    it('does not wait past the bound for a request that never answers, and joins STUN-only', async () => {
        fetchMock.mockImplementation(() => new Promise<Response>(() => undefined));
        const transport = fakeTransport();
        let joined: boolean | 'pending' = 'pending';
        void newSession()
            .joinParty('ABCDEF')
            .then(result => (joined = result));
        await vi.advanceTimersByTimeAsync(BALANCE.turnCredentialsTimeoutMs - 1);
        expect(joined).toBe('pending');
        expect(transport.configs).toHaveLength(0);
        await vi.advanceTimersByTimeAsync(1);
        expect(joined).toBe(true);
        expect('turnConfig' in transport.configs[0]).toBe(false);
    });

    it('applies a set that lands after the bound to the room it missed', async () => {
        let answer!: (response: Response) => void;
        fetchMock.mockImplementation(() => new Promise<Response>(resolve => (answer = resolve)));
        const transport = fakeTransport();
        const joining = newSession().joinParty('ABCDEF');
        await vi.advanceTimersByTimeAsync(BALANCE.turnCredentialsTimeoutMs);
        expect(await joining).toBe(true);
        const connection = fakeConnection([STUN]);
        transport.peers['peer-b'] = connection;

        answer(json(SAMPLE_TURN));
        await vi.advanceTimersByTimeAsync(0);
        // The object Trystero was given, which it reads for every new connection.
        expect(transport.configs[0].turnConfig?.[0]?.username).toBe(SAMPLE_TURN.username);
        expect(connection.setConfiguration).toHaveBeenCalledTimes(1);
    });

    it('refresh: the open links get the new set through setConfiguration, STUN kept', async () => {
        const transport = fakeTransport();
        await newSession().joinParty('ABCDEF');
        const stale = { urls: SAMPLE_TURN.urls, username: SAMPLE_TURN.username, credential: SAMPLE_TURN.credential };
        const a = fakeConnection([STUN, stale]);
        const b = fakeConnection([STUN, stale]);
        transport.peers['peer-a'] = a;
        transport.peers['peer-b'] = b;

        const fresh = { ...SAMPLE_TURN, username: '1790003600:user-42', credential: 'bmV3LWhtYWM=' };
        fetchMock.mockImplementation(async () => json(fresh));
        const refreshMs = SAMPLE_TURN.ttlSeconds * 1000 * BALANCE.turnCredentialsRefreshFraction;
        await vi.advanceTimersByTimeAsync(refreshMs - 1);
        expect(a.setConfiguration).not.toHaveBeenCalled();
        await vi.advanceTimersByTimeAsync(1);

        const freshServer = { urls: fresh.urls, username: fresh.username, credential: fresh.credential };
        for (const connection of [a, b]) {
            expect(connection.setConfiguration).toHaveBeenCalledTimes(1);
            expect(connection.setConfiguration).toHaveBeenCalledWith({
                iceServers: [STUN, freshServer],
                bundlePolicy: 'max-bundle',
            });
        }
        expect(transport.configs[0].turnConfig).toEqual([freshServer]);
    });

    it('refresh: a connection that refuses the new set does not stop the others', async () => {
        const transport = fakeTransport();
        await newSession().joinParty('ABCDEF');
        const closed = fakeConnection([STUN]);
        closed.setConfiguration.mockImplementation(() => {
            throw new DOMException('closed', 'InvalidStateError');
        });
        const open = fakeConnection([STUN]);
        transport.peers['peer-a'] = closed;
        transport.peers['peer-b'] = open;
        await vi.advanceTimersByTimeAsync(SAMPLE_TURN.ttlSeconds * 1000 * BALANCE.turnCredentialsRefreshFraction);
        expect(open.setConfiguration).toHaveBeenCalledTimes(1);
    });

    it('a room that was left follows no refresh, and nothing refreshes with no room open', async () => {
        const transport = fakeTransport();
        const session = newSession();
        await session.joinParty('ABCDEF');
        const connection = fakeConnection([STUN]);
        transport.peers['peer-a'] = connection;
        await session.leaveParty();
        await vi.advanceTimersByTimeAsync(SAMPLE_TURN.ttlSeconds * 1000 * 2);
        expect(connection.setConfiguration).not.toHaveBeenCalled();
        expect(fetchMock).toHaveBeenCalledTimes(1);
    });

    it('a join superseded while the credentials are pending opens nothing', async () => {
        let answer!: (response: Response) => void;
        fetchMock.mockImplementation(() => new Promise<Response>(resolve => (answer = resolve)));
        const transport = fakeTransport();
        const session = newSession();
        const first = session.joinParty('AAAAAA');
        const second = session.joinParty('BBBBBB');
        await vi.advanceTimersByTimeAsync(0);
        answer(json(SAMPLE_TURN));
        expect(await first).toBe(false);
        expect(await second).toBe(true);
        expect(transport.configs).toHaveLength(1);
        expect(transport.configs[0].turnConfig).toHaveLength(1);
        // One request served both.
        expect(fetchMock).toHaveBeenCalledTimes(1);
    });

    it('a test relay (e2e) replaces every ICE server, forces relay, and the credential refresh leaves it alone', async () => {
        const relay = { urls: 'turn:127.0.0.1:3478?transport=udp', username: 'e2e', credential: 'secret' };
        const transport = fakeTransport();
        const session = newSession();
        session.useTestIceServers({ iceServers: [relay], iceTransportPolicy: 'relay' });
        expect(await session.joinParty('ABCDEF')).toBe(true);
        const [config] = transport.configs;
        expect(config.rtcConfig).toEqual({ iceServers: [relay], iceTransportPolicy: 'relay' });
        expect('turnConfig' in config).toBe(false);
        const connection = fakeConnection([relay]);
        transport.peers['peer-a'] = connection;
        await vi.advanceTimersByTimeAsync(SAMPLE_TURN.ttlSeconds * 1000 * 2);
        expect(connection.setConfiguration).not.toHaveBeenCalled();
    });
});
