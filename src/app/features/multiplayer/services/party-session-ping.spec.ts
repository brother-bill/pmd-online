import { TestBed } from '@angular/core/testing';
import { NEVER } from 'rxjs';
import type { joinRoom } from '../lib/room-transport';
import { JOIN_ROOM, PartySessionService } from './party-session.service';
import { SaveService } from '../../../core/services/save/save.service';
import type { PmdRosterEntry } from '../../../core/services/database/database.service';
import { BALANCE } from '../../../shared/config/balance.config';
import { createRosterStats } from '../../dungeon/lib/turn-system/entity-stats-factory';
import { buildPartyStatusRows } from '../lib/party-status';
import { TurnCredentialsService } from './turn-credentials.service';
import { NO_TURN } from '../../../../testing/turn-credentials.fixture';

type Handler = (payload: unknown, context: { peerId: string }) => void;

interface FakeRoom {
    peerId: string;
    handlers: Map<string, Handler>;
    sent: { action: string; payload: unknown; target?: string }[];
    onPeerJoin?: (peerId: string) => void;
    onPeerLeave?: (peerId: string) => void;
    /** What `getPeers` hands the OTHER rooms for this one: Trystero's connection. */
    connection: object;
}

/**
 * The transport, faked through `JOIN_ROOM` like every other party spec. Two
 * additions: a per-action delivery delay on the fake clock (so a round trip
 * has a length to measure), and a `deafen` that lets a room stop HEARING an
 * action — an older build that never registered `rttProbe`.
 */
function partyBus() {
    const rooms: FakeRoom[] = [];
    const delayMs = new Map<string, number>();
    const deaf = new Map<FakeRoom, Set<string>>();
    // A counter, not rooms.length: a disconnect shrinks the list, and a
    // newcomer must never inherit the departed peer's id.
    let joined = 0;
    const fake: typeof joinRoom = (() => {
        const room: FakeRoom = {
            peerId: `peer-${joined++}`,
            handlers: new Map(),
            sent: [],
            connection: {},
        };
        rooms.push(room);
        return {
            makeAction: (name: string) => {
                const action = {
                    send: (payload: unknown, options?: { target: string }) => {
                        room.sent.push({ action: name, payload, target: options?.target });
                        const deliver = () => {
                            for (const other of rooms) {
                                if (other === room) continue;
                                if (options && options.target !== other.peerId) continue;
                                if (deaf.get(other)?.has(name)) continue;
                                other.handlers.get(name)?.(payload, { peerId: room.peerId });
                            }
                        };
                        const delay = delayMs.get(name) ?? 0;
                        if (delay > 0) setTimeout(deliver, delay);
                        else deliver();
                        return Promise.resolve();
                    },
                    set onMessage(handler: Handler) {
                        room.handlers.set(name, handler);
                    },
                };
                return action;
            },
            getPeers: () =>
                Object.fromEntries(
                    rooms.filter(other => other !== room).map(other => [other.peerId, other.connection]),
                ),
            leave: () => Promise.resolve(),
            set onPeerJoin(handler: (peerId: string) => void) {
                room.onPeerJoin = handler;
                for (const other of rooms) {
                    if (other === room) continue;
                    handler(other.peerId);
                    other.onPeerJoin?.(room.peerId);
                }
            },
            set onPeerLeave(handler: (peerId: string) => void) {
                room.onPeerLeave = handler;
            },
        } as unknown as ReturnType<typeof joinRoom>;
    }) as unknown as typeof joinRoom;
    TestBed.overrideProvider(JOIN_ROOM, { useValue: fake });
    return {
        rooms,
        delay: (action: string, ms: number) => delayMs.set(action, ms),
        deafen: (index: number, action: string) =>
            deaf.set(rooms[index], new Set([...(deaf.get(rooms[index]) ?? []), action])),
        /** The transport drops a peer: it vanishes from everyone's mesh. */
        disconnect: (index: number) => {
            const [gone] = rooms.splice(index, 1);
            for (const other of rooms) other.onPeerLeave?.(gone.peerId);
        },
    };
}

const LEADER: PmdRosterEntry = {
    id: 'starter',
    species: 'Pikachu',
    dexNo: 25,
    level: 12,
    xp: 0,
    moves: [],
    partySlot: 0,
    isBossRecruit: false,
    recruitedAt: '2026-09-25T00:00:00.000Z',
};

/**
 * The co-op status screen's data, end to end through the real service:
 * probes, echoes, the stale and unavailable clocks, membership changes and
 * HP replication — on vitest's fake clock, so every state is reached by
 * advancing time rather than waiting for it.
 */
describe('party status — ping lifecycle, membership and HP replication', () => {
    const sessions: PartySessionService[] = [];

    beforeEach(() => {
        vi.useFakeTimers({ now: 1_000_000 });
        TestBed.configureTestingModule({
            providers: [
                { provide: TurnCredentialsService, useValue: NO_TURN },
                {
                    provide: SaveService,
                    useValue: {
                        profileChanges: () => NEVER,
                        getProfile: async () => ({ teamName: 'Team', rankPoints: 0 }),
                        getLeader: async () => LEADER,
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

    async function connect(): Promise<PartySessionService> {
        const session = TestBed.runInInjectionContext(() => new PartySessionService());
        sessions.push(session);
        await session.joinParty('ABCDEF');
        // Let `loadLocalIdentity`'s two save reads settle
        await vi.advanceTimersByTimeAsync(0);
        return session;
    }

    const probesFrom = (room: FakeRoom) => room.sent.filter(entry => entry.action === 'rttProbe');

    it('measures a round trip on join, on the local clock, and refreshes it every probe tick', async () => {
        const bus = partyBus();
        // 40 ms each way on the wire: the measured figure is the whole trip
        bus.delay('rttProbe', 40);
        bus.delay('rttReply', 40);
        const a = await connect();
        const b = await connect();
        const peerB = bus.rooms[1].peerId;

        expect(a.connectionFor(peerB)).toEqual({ state: 'measuring', rttMs: null });
        await vi.advanceTimersByTimeAsync(80);
        expect(a.connectionFor(peerB)).toEqual({ state: 'connected', rttMs: 80 });
        // …and B, which probed A on its own join, measured the same link itself
        expect(b.connectionFor(bus.rooms[0].peerId)).toEqual({ state: 'connected', rttMs: 80 });

        const before = probesFrom(bus.rooms[0]).length;
        bus.delay('rttReply', 10);
        await vi.advanceTimersByTimeAsync(BALANCE.partyPingProbeMs);
        // One targeted probe per peer per tick — modest, and never a broadcast
        expect(probesFrom(bus.rooms[0]).length).toBe(before + 1);
        expect(probesFrom(bus.rooms[0]).at(-1)?.target).toBe(peerB);
        expect(a.connectionFor(peerB)).toEqual({ state: 'connected', rttMs: 50 });
    });

    it('reads the game ping off the link’s probe channel, and keeps the queued ping beside it (ticket 5337 follow-up)', async () => {
        const bus = partyBus();
        // The ordered channel is backed up: its ping takes 300 ms.
        bus.delay('rttProbe', 150);
        bus.delay('rttReply', 150);
        const a = await connect();
        await connect();
        const peerB = bus.rooms[1].peerId;
        // The probe channel (`peer-link-upkeep.ts`) on A's connection to B: 44 ms.
        bus.rooms[1].connection = {
            probeRoundTrip: () => new Promise<number>(resolve => setTimeout(() => resolve(44), 44)),
        };
        await vi.advanceTimersByTimeAsync(300);
        // Through the queue the link reads as poor…
        expect(a.connectionFor(peerB)).toEqual({ state: 'poor', rttMs: 300 });
        await vi.advanceTimersByTimeAsync(BALANCE.partyPingProbeMs - 300 + 44);
        // …and the probe says what the link itself does.
        expect(a.connectionFor(peerB)).toEqual({ state: 'connected', rttMs: 44 });
        // The queued echo lands after, and does not overwrite it.
        await vi.advanceTimersByTimeAsync(300);
        expect(a.connectionFor(peerB)).toEqual({ state: 'connected', rttMs: 44 });
        const [peer] = (await a.connectionDiagnostics()).peers;
        expect(peer).toMatchObject({ peerId: peerB, pingRttMs: 44, queuedPingRttMs: 300, pingPath: 'probe' });
    });

    it('reports 0 ms as a measurement, not as missing', async () => {
        const bus = partyBus();
        const a = await connect();
        await connect();
        // Synchronous fake wire: the echo lands in the same millisecond
        expect(a.connectionFor(bus.rooms[1].peerId)).toEqual({ state: 'connected', rttMs: 0 });
    });

    it('goes stale when echoes stop, and ignores an echo that arrives after a newer probe', async () => {
        const bus = partyBus();
        bus.delay('rttReply', 20);
        const a = await connect();
        await connect();
        const peerB = bus.rooms[1].peerId;
        await vi.advanceTimersByTimeAsync(20);
        expect(a.connectionFor(peerB)).toEqual({ state: 'connected', rttMs: 20 });

        // Replies now take longer than the tick: every one is superseded
        bus.delay('rttReply', BALANCE.partyPingProbeMs + 1);
        await vi.advanceTimersByTimeAsync(BALANCE.partyPingStaleMs);
        expect(a.connectionFor(peerB)).toEqual({ state: 'stale', rttMs: 20 });
    });

    it('says "unavailable" for a peer that never answers probes (an older build)', async () => {
        const bus = partyBus();
        const a = await connect();
        bus.deafen(0, 'rttReply');
        await connect();
        const peerB = bus.rooms[1].peerId;
        expect(a.connectionFor(peerB).state).toBe('measuring');
        await vi.advanceTimersByTimeAsync(BALANCE.partyPingStaleMs);
        expect(a.connectionFor(peerB)).toEqual({ state: 'unavailable', rttMs: null });
    });

    it('rate-limits echoes, so a peer cannot make us reply faster than the minimum gap', async () => {
        const bus = partyBus();
        await connect();
        await connect();
        const replies = () => bus.rooms[1].sent.filter(entry => entry.action === 'rttReply').length;
        const before = replies();
        const probe = bus.rooms[1].handlers.get('rttProbe')!;
        for (let id = 100; id < 110; id++) probe({ id }, { peerId: bus.rooms[0].peerId });
        expect(replies()).toBe(before);
        await vi.advanceTimersByTimeAsync(BALANCE.partyPingReplyMinGapMs);
        probe({ id: 200 }, { peerId: bus.rooms[0].peerId });
        expect(replies()).toBe(before + 1);
        // Malformed probes are never echoed
        await vi.advanceTimersByTimeAsync(BALANCE.partyPingReplyMinGapMs);
        probe({ id: 'x' }, { peerId: bus.rooms[0].peerId });
        probe([1], { peerId: bus.rooms[0].peerId });
        expect(replies()).toBe(before + 1);
    });

    it('replicates HP and conditions through presence, and marks them last-known when it stops', async () => {
        const bus = partyBus();
        const a = await connect();
        const b = await connect();
        const peerB = bus.rooms[1].peerId;
        const rows = () =>
            buildPartyStatusRows({
                self: a.localPresence(),
                peers: a.peers(),
                departed: a.departedPeers(),
                connectionFor: id => a.connectionFor(id),
                now: Date.now(),
            });

        b.updateLocalStatus({ location: 'dungeon', floor: 2, hp: 13, maxHp: 37, st: 'burn,sleep' });
        // Presence is paced: a change inside the gap goes at its end.
        await vi.advanceTimersByTimeAsync(BALANCE.partyPresenceMinGapMs);
        expect(rows()[1]).toMatchObject({
            peerId: peerB,
            hp: 13,
            maxHp: 37,
            statuses: ['burn', 'sleep'],
            hpFreshness: 'live',
        });

        // B's page freezes: no presence, but the link is still up
        bus.deafen(0, 'presence');
        b.updateLocalStatus({ hp: 5 });
        await vi.advanceTimersByTimeAsync(BALANCE.partyPresenceStaleMs);
        expect(rows()[1]).toMatchObject({ hp: 13, hpFreshness: 'stale' });
    });

    it('carries full town HP from the roster, and never overwrites live dungeon HP on a re-announce', async () => {
        partyBus();
        const a = await connect();
        const full = createRosterStats(LEADER).maxHp;
        expect(a.localPresence()).toMatchObject({ hp: full, maxHp: full });

        a.updateLocalStatus({ location: 'dungeon', floor: 1, hp: 3, maxHp: full, st: 'poison' });
        await a.reannounceIdentity();
        expect(a.localPresence()).toMatchObject({ hp: 3, st: 'poison' });

        // Back in town the leader is whole again and the floor's statuses stay behind
        a.updateLocalStatus({ location: 'hub' });
        expect(a.localPresence()).toMatchObject({ hp: full, maxHp: full, st: '', stg: '' });
    });

    it('turns a departed peer into a disconnected row, drops it later, and re-measures a return', async () => {
        const bus = partyBus();
        const a = await connect();
        await connect();
        const peerB = bus.rooms[1].peerId;
        expect(a.peers().map(p => p.peerId)).toEqual([peerB]);

        bus.disconnect(1);
        // Membership proper forgets them at once…
        expect(a.peers()).toEqual([]);
        // …the status screen keeps the last word, labelled
        expect(a.departedPeers().map(entry => entry.presence.peerId)).toEqual([peerB]);
        expect(a.connectionFor(peerB)).toEqual({ state: 'disconnected', rttMs: 0 });
        const probes = probesFrom(bus.rooms[0]).length;
        await vi.advanceTimersByTimeAsync(BALANCE.partyPingProbeMs);
        // No probe goes to someone who is gone
        expect(probesFrom(bus.rooms[0]).length).toBe(probes);

        await vi.advanceTimersByTimeAsync(BALANCE.partyDepartedVisibleMs);
        expect(a.departedPeers()).toEqual([]);

        // A newcomer is measured from scratch
        bus.delay('rttReply', 30);
        await connect();
        const peerC = bus.rooms[1].peerId;
        expect(a.connectionFor(peerC).state).toBe('measuring');
        await vi.advanceTimersByTimeAsync(30);
        expect(a.connectionFor(peerC)).toEqual({ state: 'connected', rttMs: 30 });
    });

    it('stops probing and forgets every link on leave', async () => {
        const bus = partyBus();
        const a = await connect();
        await connect();
        const peerB = bus.rooms[1].peerId;
        await a.leaveParty();
        const probes = probesFrom(bus.rooms[0]).length;
        await vi.advanceTimersByTimeAsync(BALANCE.partyPingProbeMs * 3);
        expect(probesFrom(bus.rooms[0]).length).toBe(probes);
        expect(a.connectionFor(peerB).state).toBe('disconnected');
        expect(a.departedPeers()).toEqual([]);
    });
});
