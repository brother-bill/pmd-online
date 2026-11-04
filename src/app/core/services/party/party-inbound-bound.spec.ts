import { realpathSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { TestBed } from '@angular/core/testing';
import { NEVER } from 'rxjs';
import type { JoinRoomConfig, joinRoom } from 'trystero';
import type { Mock } from 'vitest';
import { JOIN_ROOM, PartySessionService } from './party-session.service';
import { MpEventLogService } from './mp-event-log.service';
import { SaveService } from '../save/save.service';
import { BALANCE } from '../../../shared/config/balance.config';
import { MAX_SEAL_ATTESTATION_B64 } from '../../../shared/lib/multiplayer/protocol';

/**
 * The inbound size bound (audit 2026-11-01 F1, `BALANCE.partyMaxInboundBytes`).
 *
 * Trystero before 0.26 reassembled a message from 16 KB chunks for as long as
 * the sender kept the last-chunk bit clear, so one modified client could grow
 * a teammate's heap until the tab died. Two lines hold it now. The party room
 * passes the bound to Trystero as `maxReceiveBytes`, and Trystero 0.26 refuses
 * an offer past it from the size the sender declares, before it allocates a
 * buffer or takes a chunk (this spec drives the installed wire to prove it).
 * Behind that, `admittedOnly` refuses the sender of any assembled message past
 * the bound. The fake room below hands a payload straight to the session's
 * gated handler, the way a transport without the bound would.
 */

const BOUND = BALANCE.partyMaxInboundBytes;
const CODE = 'ABCDEF';

const nodeProcess = (globalThis as { process?: { cwd(): string } }).process;
const ROOT = nodeProcess?.cwd() ?? '';

/**
 * The `@trystero-p2p/core` directory this app actually runs: resolved the way
 * Node does from `trystero` (it re-exports `@trystero-p2p/nostr`, which
 * imports the core).
 */
function installedTrysteroCore(): string {
    const trystero = realpathSync(join(ROOT, 'node_modules/trystero'));
    const nostr = realpathSync(join(dirname(trystero), '@trystero-p2p/nostr'));
    return realpathSync(join(dirname(nostr), 'core'));
}

/** The slice of the installed `dist/action-wire.mjs` this spec drives (not public API). */
interface WirePeer {
    channel: null;
    sendData(bytes: Uint8Array): void;
}
interface WireManager {
    makeInternalAction(type: string): {
        send(data: unknown, targets: string): Promise<void>;
        onMessage(handler: ((payload: unknown, peerId: string) => void) | null): void;
    };
    handleData(peerId: string, data: ArrayBuffer): void;
}
type CreateActionWireManager = (options: {
    getPeer(id: string): WirePeer | undefined;
    getPeerIds(): string[];
    canReceiveFromPeer(): boolean;
    onPeerError(id: string, error: Error): void;
    maxReceiveBytes?: number;
}) => WireManager;

/**
 * Two of the installed Trystero's action wires joined back to back, the
 * receiver bounded the way the party room bounds it. Every frame the sender
 * puts on the wire is recorded by kind (the low nibble of byte 1: 0 inline,
 * 1 offer, 2 chunk), so a test can see that nothing was sent past an offer.
 */
async function wirePair(maxReceiveBytes: number) {
    const url = pathToFileURL(join(installedTrysteroCore(), 'dist/action-wire.mjs')).href;
    const { createActionWireManager } = (await import(/* @vite-ignore */ url)) as {
        createActionWireManager: CreateActionWireManager;
    };
    const sentKinds: number[] = [];
    const peerErrors: string[] = [];
    let sender: WireManager | undefined = undefined;
    let receiver: WireManager | undefined = undefined;
    const toReceiver: WirePeer = {
        channel: null,
        sendData: bytes => {
            sentKinds.push(bytes[1] & 0x0f);
            receiver!.handleData('sender', bytes.slice().buffer);
        },
    };
    const toSender: WirePeer = { channel: null, sendData: bytes => sender!.handleData('receiver', bytes.slice().buffer) };
    const onPeerError = (id: string, error: Error) => peerErrors.push(`${id}: ${error.message}`);
    sender = createActionWireManager({
        getPeer: id => (id === 'receiver' ? toReceiver : undefined),
        getPeerIds: () => ['receiver'],
        canReceiveFromPeer: () => true,
        onPeerError,
    });
    receiver = createActionWireManager({
        getPeer: id => (id === 'sender' ? toSender : undefined),
        getPeerIds: () => ['sender'],
        canReceiveFromPeer: () => true,
        onPeerError,
        maxReceiveBytes,
    });
    const received: unknown[] = [];
    receiver.makeInternalAction('emote').onMessage(payload => received.push(payload));
    const send = sender.makeInternalAction('emote').send;
    return { send, received, sentKinds, peerErrors };
}

interface Action {
    send: Mock<(payload: unknown, options?: { target: string }) => Promise<void>>;
    onMessage?: (payload: unknown, context: { peerId: string }) => void;
}

interface FakeRoom {
    peerId: string;
    config: JoinRoomConfig;
    actions: Map<string, Action>;
    connected: Set<string>;
    onPeerJoin?: (peerId: string) => void;
    onPeerLeave?: (peerId: string) => void;
}

/** `party-session-full.spec.ts`'s bus: broadcast, targets, and a connect step. */
function partyBus() {
    const rooms: FakeRoom[] = [];
    const fake: typeof joinRoom = ((config: JoinRoomConfig) => {
        const room: FakeRoom = { peerId: `peer-${rooms.length}`, config, actions: new Map(), connected: new Set() };
        rooms.push(room);
        return {
            makeAction: (name: string) => {
                const action: Action = {
                    send: vi.fn((payload: unknown, options?: { target: string }) => {
                        for (const other of rooms) {
                            if (other === room || !room.connected.has(other.peerId)) continue;
                            if (options && options.target !== other.peerId) continue;
                            other.actions.get(name)?.onMessage?.(payload, { peerId: room.peerId });
                        }
                        return Promise.resolve();
                    }),
                };
                room.actions.set(name, action);
                return action;
            },
            getPeers: () => Object.fromEntries([...room.connected].map(id => [id, {}])),
            leave: () => {
                for (const other of rooms) {
                    if (!room.connected.delete(other.peerId)) continue;
                    other.connected.delete(room.peerId);
                    other.onPeerLeave?.(room.peerId);
                }
                return Promise.resolve();
            },
            set onPeerJoin(handler: (peerId: string) => void) {
                room.onPeerJoin = handler;
            },
            set onPeerLeave(handler: (peerId: string) => void) {
                room.onPeerLeave = handler;
            },
        } as unknown as ReturnType<typeof joinRoom>;
    }) as unknown as typeof joinRoom;
    TestBed.overrideProvider(JOIN_ROOM, { useValue: fake });
    const linkPeers = (a: FakeRoom, b: FakeRoom): void => {
        a.connected.add(b.peerId);
        b.connected.add(a.peerId);
        a.onPeerJoin?.(b.peerId);
        b.onPeerJoin?.(a.peerId);
    };
    return { rooms, linkPeers };
}

async function settle(): Promise<void> {
    for (let i = 0; i < 5; i++) await Promise.resolve();
}

describe('party inbound size bound (BALANCE.partyMaxInboundBytes)', () => {
    it('clears the largest message an honest build sends, a full-roster spar seal', () => {
        expect(BOUND).toBeGreaterThan(MAX_SEAL_ATTESTATION_B64 + 16 * 1024);
    });

    describe('the installed Trystero, bounded as the party room bounds it', () => {
        const OFFER = 1;
        const CHUNK = 2;

        it('assembles and delivers a message of exactly the bound', async () => {
            const wire = await wirePair(BOUND);
            const payload = 'x'.repeat(BOUND);

            await wire.send(payload, 'receiver');

            expect(wire.received).toEqual([payload]);
            expect(wire.sentKinds.filter(kind => kind === CHUNK).length).toBeGreaterThan(0);
            expect(wire.peerErrors).toEqual([]);
        });

        it('refuses a message one byte past the bound at its offer, before a single chunk is sent', async () => {
            const wire = await wirePair(BOUND);

            await expect(wire.send('x'.repeat(BOUND + 1), 'receiver')).rejects.toThrow(
                'payload exceeds receiver size limit',
            );

            expect(wire.received).toEqual([]);
            expect(wire.sentKinds).toEqual([OFFER]);
            // A refusal, not a protocol fault: the link stays up for honest traffic.
            expect(wire.peerErrors).toEqual([]);
            await wire.send('Tackle', 'receiver');
            expect(wire.received).toEqual(['Tackle']);
        });
    });

    describe('in a session', () => {
        const sessions: PartySessionService[] = [];

        beforeEach(() => {
            vi.useFakeTimers({ toFake: ['Date'] });
            vi.setSystemTime(1_000_000);
            TestBed.configureTestingModule({
                providers: [
                    {
                        provide: SaveService,
                        useValue: {
                            profileChanges: () => NEVER,
                            getProfile: async () => ({ teamName: 'Team', rankPoints: 0 }),
                            getLeader: async () => ({ species: 'Pikachu' }),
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

        /** A settled two-player party: the host's room, the guest's session and its peer id. */
        async function pair() {
            const bus = partyBus();
            const open = async (joinedBy: 'create' | 'join') => {
                const session = TestBed.runInInjectionContext(() => new PartySessionService());
                sessions.push(session);
                await session.joinParty(CODE, joinedBy);
                return session;
            };
            const host = await open('create');
            const guest = await open('join');
            bus.linkPeers(bus.rooms[0], bus.rooms[1]);
            vi.setSystemTime(Date.now() + BALANCE.partyFullRefusalWindowMs);
            await settle();
            const guestId = bus.rooms[1].peerId;
            /** What the guest's transport would hand the host on `name`. */
            const deliver = (name: string, payload: unknown) =>
                bus.rooms[0].actions.get(name)!.onMessage!(payload, { peerId: guestId });
            return { host, guest, guestId, deliver, rooms: bus.rooms, log: TestBed.inject(MpEventLogService) };
        }

        const peerIds = (session: PartySessionService) => session.peers().map(peer => peer.peerId);

        it('hands Trystero the bound for both ends of the party', async () => {
            const { rooms } = await pair();

            expect(rooms.map(room => room.config.maxReceiveBytes)).toEqual([BOUND, BOUND]);
        });

        it('refuses a teammate whose message passes the bound, and hears nothing more from it', async () => {
            const { host, guest, guestId, deliver, log } = await pair();
            host.onEmote = vi.fn();
            host.onSparLobbyPeer = vi.fn();
            expect(peerIds(host)).toContain(guestId);

            const payload = { move: 'Tackle', pad: 'x'.repeat(BOUND) };
            deliver('emote', payload);

            expect(host.onEmote).not.toHaveBeenCalled();
            expect(log.snapshot()).toContainEqual(expect.objectContaining({
                room: 'party',
                dir: 'sys',
                kind: 'oversize',
                peer: log.alias(guestId),
                detail: `emote bytes=${JSON.stringify(payload).length}`,
            }));
            // Let go as if its link had left: no presence row, no live link,
            // and the spar lobby (one of the seating systems) told so.
            expect(peerIds(host)).not.toContain(guestId);
            expect(host.hasLivePeers()).toBe(false);
            expect(host.onSparLobbyPeer).toHaveBeenCalledWith(guestId, false);

            // Still connected at the transport, and nothing it sends lands.
            guest.sendEmote('Tackle');
            expect(host.onEmote).not.toHaveBeenCalled();
            expect(peerIds(host)).not.toContain(guestId);

            // Its real departure has nothing left to undo.
            await guest.leaveParty();
            await settle();
            expect(host.onSparLobbyPeer).toHaveBeenCalledTimes(1);
        });

        it('delivers a message of exactly the bound, and keeps its sender', async () => {
            const { host, guest, guestId, deliver, log } = await pair();
            host.onEmote = vi.fn();

            deliver('emote', 'x'.repeat(BOUND - 2));

            expect(log.snapshot()).toContainEqual(expect.objectContaining({
                dir: 'recv', kind: 'emote', bytes: BOUND, peer: log.alias(guestId),
            }));
            expect(log.snapshot().some(entry => entry.kind === 'oversize')).toBe(false);
            expect(peerIds(host)).toContain(guestId);
            guest.sendEmote('Tackle');
            expect(host.onEmote).toHaveBeenCalledWith('Tackle', guestId);
        });
    });
});
