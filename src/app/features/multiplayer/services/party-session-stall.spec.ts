import { TestBed } from '@angular/core/testing';
import { NEVER } from 'rxjs';
import type { joinRoom } from '../lib/room-transport';
import { JOIN_ROOM, PartySessionService } from './party-session.service';
import { MpEventLogService } from './mp-event-log.service';
import { SaveService } from '../../../core/services/save/save.service';
import { CrashReportService } from '../../../core/services/crash-report/crash-report.service';
import { TurnCredentialsService } from './turn-credentials.service';
import { NO_TURN } from '../../../../testing/turn-credentials.fixture';

/**
 * A send to a peer whose data channel never drains (PMD-ONLINE-1K, launch
 * day 2026-12-02: "Error: Trystero: data channel stopped draining", from
 * `send < Promise.all < send` in the Trystero chunk).
 *
 * The fake room below sends the way Trystero 0.27's action wire does
 * (`@trystero-p2p/core`, `action-wire.mjs`): a broadcast is one `Promise.all`
 * over the active peers, and a frame for a peer whose channel stays over its
 * `bufferedAmountLowThreshold` waits `backpressureWaitTimeoutMs` (10 s) and
 * then rejects with `kind: 'disconnected'`, "data channel stopped draining".
 * Its peers' connections are closed the way Trystero notices: a
 * `connectionstatechange` that reads `closed` exits the peer and fires
 * `onPeerLeave`.
 *
 * Before the fix, every party send was `void channel.send(…)` over that
 * `Promise.all`: the rejection reached the window unhandled ten seconds
 * later, named nobody, and the stalled peer stayed seated.
 */

/** Trystero 0.27's `backpressureWaitTimeoutMs`. */
const TRYSTERO_DRAIN_WAIT_MS = 10_000;

const ALICE = 'aliceAAAAAAAAAAAAAAA';
const BOB = 'bobBBBBBBBBBBBBBBBBB';
const CAROL = 'carolCCCCCCCCCCCCCCC';

/** Trystero's own error for a frame that never drained (`transferError`). */
function stoppedDraining(): Error {
    return Object.assign(new Error('data channel stopped draining'), { kind: 'disconnected' });
}

/** The two parts of an `RTCPeerConnection` the session touches to let a peer go. */
class FakeConnection extends EventTarget {
    connectionState: RTCPeerConnectionState = 'connected';
    readonly close = vi.fn(() => {
        // Like the real one, `close()` fires nothing by itself.
        this.connectionState = 'closed';
    });
}

interface FakePeer {
    connection: FakeConnection;
    /** False: the channel's buffer never falls under its threshold. */
    drains: boolean;
    /** Messages that reached this peer, by channel. */
    received: { name: string; payload: unknown }[];
}

/** The room the next `joinParty` opens (`JOIN_ROOM` is provided once, before anything is injected). */
let nextRoom: unknown = null;
const joinNextRoom = (() => nextRoom) as unknown as typeof joinRoom;

function stallingRoom(options: { trysteroNoticesClose?: boolean } = {}) {
    const peers = new Map<string, FakePeer>();
    const sends: { name: string; target: string | undefined }[] = [];
    const room = {
        onPeerJoin: null as ((peerId: string) => void) | null,
        onPeerLeave: null as ((peerId: string) => void) | null,
        makeAction: (name: string) => ({
            onMessage: null,
            send: (payload: unknown, opts?: { target?: string }) => {
                sends.push({ name, target: opts?.target });
                const ids = opts?.target ? [opts.target] : [...peers.keys()];
                return Promise.all(ids.map(async id => {
                    const peer = peers.get(id);
                    if (!peer) return;
                    if (!peer.drains) {
                        await new Promise(resolve => setTimeout(resolve, TRYSTERO_DRAIN_WAIT_MS));
                        throw stoppedDraining();
                    }
                    peer.received.push({ name, payload });
                })).then(() => undefined);
            },
        }),
        getPeers: () => Object.fromEntries([...peers].map(([id, peer]) => [id, peer.connection])),
        leave: () => Promise.resolve(),
    };
    nextRoom = room;

    const connect = (id: string, drains = true): FakePeer => {
        const peer: FakePeer = { connection: new FakeConnection(), drains, received: [] };
        if (options.trysteroNoticesClose !== false) {
            // Trystero's `handleConnectionStateChange` → `emitClose` → `exitPeer`.
            peer.connection.addEventListener('connectionstatechange', () => {
                if (peer.connection.connectionState !== 'closed' || peers.get(id) !== peer) return;
                peers.delete(id);
                room.onPeerLeave?.(id);
            });
        }
        peers.set(id, peer);
        room.onPeerJoin?.(id);
        return peer;
    };
    return { room, peers, sends, connect };
}

describe('PartySessionService — a peer whose sends never drain (PMD-ONLINE-1K)', () => {
    let session: PartySessionService;
    let reports: { rejection: ReturnType<typeof vi.fn>; unhandled: ReturnType<typeof vi.spyOn> };

    beforeEach(() => {
        vi.useFakeTimers({ now: 1_000_000 });
        TestBed.configureTestingModule({
            providers: [{ provide: TurnCredentialsService, useValue: NO_TURN }, { provide: JOIN_ROOM, useValue: joinNextRoom }, {
                provide: SaveService,
                useValue: {
                    profileChanges: () => NEVER,
                    getProfile: async () => ({ teamName: 'Team', rankPoints: 0 }),
                    getLeader: async () => ({ species: 'Pikachu' }),
                },
            }],
        });
        const crash = TestBed.inject(CrashReportService);
        const rejection = vi.fn();
        vi.spyOn(crash, 'reportRejection').mockImplementation(where => error => rejection(where, error));
        reports = { rejection, unhandled: vi.spyOn(crash, 'captureUnhandled').mockImplementation(() => undefined) };
        vi.spyOn(crash, 'captureDegradation').mockImplementation(() => undefined);
    });

    afterEach(async () => {
        await session?.leaveParty();
        TestBed.resetTestingModule();
        vi.useRealTimers();
        vi.restoreAllMocks();
    });

    async function party(options?: { trysteroNoticesClose?: boolean }) {
        const bus = stallingRoom(options);
        session = TestBed.runInInjectionContext(() => new PartySessionService());
        await session.joinParty('ABCDEF', 'join');
        const alice = bus.connect(ALICE);
        const bob = bus.connect(BOB, false);
        bus.sends.length = 0;
        alice.received.length = 0;
        return { ...bus, alice, bob };
    }

    it('delivers to the healthy peer at once: the stalled one holds nobody up', async () => {
        const { alice, sends } = await party();
        session.sendEmote('tackle');
        await vi.advanceTimersByTimeAsync(0);
        // One targeted send per peer, so each settles on its own.
        expect(sends.filter(send => send.name === 'emote')).toEqual([
            { name: 'emote', target: ALICE },
            { name: 'emote', target: BOB },
        ]);
        expect(alice.received.filter(m => m.name === 'emote')).toEqual([{ name: 'emote', payload: { move: 'tackle' } }]);
        expect(session.connectionFor(BOB).state).not.toBe('disconnected');
    });

    it('times the stalled send out cleanly and lets that peer go through the drop path', async () => {
        const { alice, bob, peers } = await party();
        session.sendEmote('tackle');
        await vi.advanceTimersByTimeAsync(TRYSTERO_DRAIN_WAIT_MS);

        // Nothing reached the window or the error reports: it was handled.
        expect(reports.unhandled).not.toHaveBeenCalled();
        expect(reports.rejection).not.toHaveBeenCalled();
        // The stalled peer was let go the way a lost link is.
        expect(bob.connection.close).toHaveBeenCalledOnce();
        expect(peers.has(BOB)).toBe(false);
        expect(session.connectionFor(BOB).state).toBe('disconnected');
        // …and the party plays on with the others.
        expect(session.connectionFor(ALICE).state).not.toBe('disconnected');
        expect(session.hasLivePeers()).toBe(true);
        alice.received.length = 0;
        session.sendEmote('growl');
        await vi.advanceTimersByTimeAsync(0);
        expect(alice.received.map(m => m.payload)).toEqual([{ move: 'growl' }]);

        // The event log says why: a stall (the first to time out was the
        // round-trip probe sent when Bob's link came up), then the drop.
        const log = TestBed.inject(MpEventLogService).snapshot();
        expect(log.filter(entry => entry.kind === 'send-stall').map(entry => entry.detail)).toEqual(['rttProbe']);
        expect(log.filter(entry => entry.kind === 'link-drop').map(entry => entry.detail)).toEqual(['stalled']);
    });

    it('lets a peer go once however many sends were waiting on it', async () => {
        const { bob } = await party();
        for (let i = 0; i < 5; i++) session.sendEmote('tackle');
        await vi.advanceTimersByTimeAsync(TRYSTERO_DRAIN_WAIT_MS);
        expect(bob.connection.close).toHaveBeenCalledOnce();
        const log = TestBed.inject(MpEventLogService).snapshot();
        expect(log.filter(entry => entry.kind === 'link-drop')).toHaveLength(1);
        expect(reports.unhandled).not.toHaveBeenCalled();
    });

    it('still lets the peer go when the transport never reports the close', async () => {
        const { peers } = await party({ trysteroNoticesClose: false });
        session.sendEmote('tackle');
        await vi.advanceTimersByTimeAsync(TRYSTERO_DRAIN_WAIT_MS);
        // The transport still lists it, but the session does not count it.
        expect(peers.has(BOB)).toBe(true);
        expect(session.connectionFor(BOB).state).toBe('disconnected');
        expect(session.connectionFor(ALICE).state).not.toBe('disconnected');
    });

    it('a targeted send to the stalled peer is let go the same way', async () => {
        const { bob } = await party();
        session.sendHomeSnap({} as never, BOB);
        await vi.advanceTimersByTimeAsync(TRYSTERO_DRAIN_WAIT_MS);
        expect(bob.connection.close).toHaveBeenCalledOnce();
        expect(session.connectionFor(BOB).state).toBe('disconnected');
    });

    it('a stall in a one-peer room names that peer without splitting the broadcast', async () => {
        const bus = stallingRoom();
        session = TestBed.runInInjectionContext(() => new PartySessionService());
        await session.joinParty('ABCDEF', 'join');
        const carol = bus.connect(CAROL, false);
        bus.sends.length = 0;
        session.sendEmote('tackle');
        await vi.advanceTimersByTimeAsync(TRYSTERO_DRAIN_WAIT_MS);
        expect(bus.sends.filter(send => send.name === 'emote')).toEqual([{ name: 'emote', target: undefined }]);
        expect(carol.connection.close).toHaveBeenCalledOnce();
        expect(session.hasLivePeers()).toBe(false);
        expect(reports.unhandled).not.toHaveBeenCalled();
    });
});
