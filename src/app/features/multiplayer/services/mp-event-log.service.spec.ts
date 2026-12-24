import { effect, signal, untracked } from '@angular/core';
import { NEVER } from 'rxjs';
import { TestBed } from '@angular/core/testing';
import type { joinRoom } from '../lib/room-transport';
import { FakeWorldSocket } from '../../../../testing/fake-world-socket';
import { BALANCE } from '../../../shared/config/balance.config';
import { mplog, sid } from '../lib/mp-debug';
import type { MpLogEntry } from '../../../shared/lib/net/mp-event-log';
import { WorldRoom } from '../lib/world-room';
import { DungeonRunService } from '../../dungeon/services/dungeon-run.service';
import { SaveService } from '../../../core/services/save/save.service';
import { FloorSyncService } from './floor-sync.service';
import { MP_LOG_RELAY, MpEventLogService } from './mp-event-log.service';
import { MESSAGE_KINDS } from '../lib/link-health';
import { JOIN_ROOM, PartySessionService, WORLD_ROOM } from './party-session.service';
import { TurnCredentialsService } from './turn-credentials.service';
import { NO_TURN } from '../../../../testing/turn-credentials.fixture';

/**
 * The multiplayer event log fed by the real `PartySessionService` (doc 51
 * §5, §7): a recording party room through `JOIN_ROOM`, a real `WorldRoom`
 * over a `FakeWorldSocket` through `WORLD_ROOM` (the test plays the relay),
 * and a floor sync reduced to the three signals the log watches.
 */

interface PartyAction {
    send: (payload: unknown, options?: { target?: string }) => Promise<void>;
    onMessage?: (payload: unknown, context: { peerId: string }) => void;
}

const SENTINEL = 'SENTINEL-7f3a';
const CODE = 'K7MQ2Z';
const BOB = 'p-bob-Hh3Jk9Lm2Nn4';
const EVE = 'w-eve-Qq6Rr8Tt';

/** A party heartbeat, as a party-mate's session sends it. */
const MATE = {
    name: 'Team Bolt', species: 'Pikachu', badge: '⚪', floor: 0, hp: 20, maxHp: 20,
    x: 100, y: 80, location: 'hub',
};

const worldRecord = (name: string) => ({
    name, species: 'Squirtle', badge: '⚪', location: 'hub', x: 10, y: 20, dir: 'down', mv: 0,
});

function harness() {
    const sockets: FakeWorldSocket[] = [];
    const openWorld = (world: string): WorldRoom =>
        new WorldRoom({
            url: 'wss://world.test',
            getTicket: () => Promise.resolve('ticket-1'),
            build: 'test-build',
            world,
            createSocket: () => {
                const socket = new FakeWorldSocket();
                sockets.push(socket);
                return socket;
            },
            random: () => 0.5,
        });

    const party = {
        actions: new Map<string, PartyAction>(),
        sent: [] as { name: string; payload: unknown; target?: string }[],
        linked: {} as Record<string, unknown>,
        room: null as null | { onPeerJoin?: (peerId: string) => void },
        /** What the last `joinRoom` was given. */
        config: null as null | { rtcPolyfill?: typeof RTCPeerConnection },
    };
    const fakeJoin: typeof joinRoom = ((config: { rtcPolyfill?: typeof RTCPeerConnection }) => {
        party.config = config;
        party.actions.clear();
        const room: {
            onPeerJoin?: (peerId: string) => void;
            makeAction: (name: string) => PartyAction;
            getPeers: () => Record<string, unknown>;
            leave: () => Promise<void>;
        } = {
            makeAction: (name: string) => {
                const action: PartyAction = {
                    send: (payload, options) => {
                        party.sent.push({ name, payload, target: options?.target });
                        return Promise.resolve();
                    },
                };
                party.actions.set(name, action);
                return action;
            },
            getPeers: () => party.linked,
            leave: () => Promise.resolve(),
        };
        party.room = room;
        return room;
    }) as unknown as typeof joinRoom;

    /** A party-mate's link comes up (once) and their message lands. */
    const deliver = (name: string, payload: unknown, peerId: string) => {
        if (!(peerId in party.linked)) {
            party.linked[peerId] = {};
            party.room?.onPeerJoin?.(peerId);
        }
        party.actions.get(name)?.onMessage?.(payload, { peerId });
    };

    const floor = {
        hostId: signal<string | null>(null),
        desync: signal<string | null>(null),
        recovering: signal(false),
    };

    TestBed.configureTestingModule({
        providers: [{ provide: TurnCredentialsService, useValue: NO_TURN }, 
            {
                provide: SaveService,
                useValue: {
                    profileChanges: () => NEVER,
                    getProfile: async () => ({ teamName: 'Team Me', rankPoints: 0 }),
                    getLeader: async () => ({ species: 'Eevee' }),
                },
            },
            {
                provide: DungeonRunService,
                useValue: {
                    describeForParty: () => null,
                    dungeon: () => null,
                    notePartyPresence: () => undefined,
                },
            },
            { provide: FloorSyncService, useValue: floor },
            { provide: WORLD_ROOM, useValue: openWorld },
            { provide: JOIN_ROOM, useValue: fakeJoin },
        ],
    });
    const session = TestBed.inject(PartySessionService);
    const log = TestBed.inject(MpEventLogService);
    // What the real `FloorSyncService` does with its three signals.
    TestBed.runInInjectionContext(() => effect(() => {
        const host = floor.hostId(), desync = floor.desync(), recovering = floor.recovering();
        untracked(() => log.noteFloor(host, desync, recovering));
    }));
    const socket = (): FakeWorldSocket => sockets.at(-1)!;

    async function enterWorld(peers: { id: string; d: object }[]) {
        session.updateLocalStatus({ location: 'hub' });
        expect(session.joinWorld('auto')).toBe(true);
        await vi.advanceTimersByTimeAsync(0);
        socket().open();
        socket().frame({
            t: 'welcome',
            self: 'w-me-Zz1Yy2Xx3',
            world: { id: 'zosma', name: 'Zosma', capacity: 50 },
            resume: 'r.tok',
        });
        await vi.advanceTimersByTimeAsync(30);
        socket().frame({ t: 'peers', room: 'hub', join: peers, leave: [] });
        await vi.advanceTimersByTimeAsync(0);
    }

    return { session, log, party, deliver, floor, socket, enterWorld };
}

const find = (entries: MpLogEntry[], match: Partial<MpLogEntry>): MpLogEntry | undefined =>
    entries.find(entry => Object.entries(match).every(([key, value]) => entry[key as keyof MpLogEntry] === value));

describe('MpEventLogService — the party room, the world room and floor sync on one log', () => {
    beforeEach(() => vi.useFakeTimers({ now: 1_000_000 }));
    afterEach(async () => {
        const session = TestBed.inject(PartySessionService);
        session.leaveWorld();
        await session.leaveParty();
        vi.useRealTimers();
        TestBed.resetTestingModule();
    });

    it('records send and recv for both rooms, on one clock', async () => {
        const h = harness();
        const start = Date.now();
        await h.session.joinParty(CODE);
        h.deliver('presence', MATE, BOB);
        await vi.advanceTimersByTimeAsync(100);
        const partySendAt = Date.now() - start;
        h.session.sendChat({ k: 't', p: '', t: 'hello', ts: 1, seq: 1 });

        await vi.advanceTimersByTimeAsync(250);
        await h.enterWorld([{ id: EVE, d: worldRecord('Calm Oddish #0007') }]);
        h.socket().frame({ t: 'msg', a: 'emote', from: EVE, d: { move: 'Tackle' } });
        const worldSendAt = Date.now() - start;
        h.session.sendEmote('Growl');

        const entries = h.log.snapshot();
        const bob = find(entries, { room: 'party', dir: 'recv', kind: 'presence' })!.peer;
        expect(bob).toMatch(/^P\d+$/);
        expect(find(entries, { room: 'party', dir: 'sys', kind: 'peerJoin' })?.peer).toBe(bob);
        const partySend = find(entries, { room: 'party', dir: 'send', kind: 'chat' })!;
        expect(partySend).toMatchObject({ detail: 'k=t' });
        expect(partySend.bytes).toBeGreaterThan(0);

        const eve = find(entries, { room: 'world', dir: 'recv', kind: 'presence' })!.peer;
        expect(eve).toMatch(/^P\d+$/);
        expect(eve).not.toBe(bob);
        expect(find(entries, { room: 'world', dir: 'recv', kind: 'emote' })?.peer).toBe(eve);
        const worldSend = find(entries, { room: 'world', dir: 'send', kind: 'emote' })!;
        expect(worldSend).toBeDefined();

        // One clock: session-relative ms, both rooms, in the order it happened.
        expect(partySend.t).toBe(partySendAt);
        expect(worldSend.t).toBe(worldSendAt);
        expect(worldSend.t - partySend.t).toBeGreaterThanOrEqual(280);
        const times = entries.map(entry => entry.t);
        expect(times).toEqual([...times].sort((a, b) => a - b));
        expect(find(entries, { room: 'world', dir: 'sys', kind: 'status', detail: 'open' })).toBeDefined();

        expect(h.log.summary().traffic.party.send).toBeGreaterThan(0);
        expect(h.log.summary().traffic.world.recv).toBeGreaterThan(0);
        expect(h.log.entries()).toEqual(entries);
    });

    it('records a party round trip and the relay\'s', async () => {
        const h = harness();
        await h.session.joinParty(CODE);
        h.deliver('presence', MATE, BOB);
        const probe = h.party.sent.find(sent => sent.name === 'rttProbe' && sent.target === BOB)!;
        expect(probe).toBeDefined();
        await vi.advanceTimersByTimeAsync(42);
        h.deliver('rttReply', probe.payload, BOB);

        await h.enterWorld([{ id: EVE, d: worldRecord('Calm Oddish #0007') }]);

        const entries = h.log.snapshot();
        const bob = find(entries, { room: 'party', dir: 'recv', kind: 'rttReply' })!.peer;
        expect(find(entries, { room: 'party', dir: 'sys', kind: 'rtt' })).toMatchObject({ peer: bob, detail: '42ms' });
        expect(find(entries, { room: 'world', dir: 'sys', kind: 'rtt' })).toMatchObject({
            peer: MP_LOG_RELAY,
            detail: '30ms',
        });
        expect(h.log.summary().rtt).toEqual([
            { room: 'party', peer: bob, samples: 1, medianMs: 42, jitterMs: 0 },
            { room: 'world', peer: MP_LOG_RELAY, samples: 1, medianMs: 30, jitterMs: 0 },
        ]);
    });

    it('records a floor host change, a desync and a recovery', async () => {
        const h = harness();
        await h.session.joinParty(CODE);
        h.deliver('presence', MATE, BOB);
        TestBed.tick();

        h.floor.hostId.set(BOB);
        TestBed.tick();
        h.floor.hostId.set(h.session.selfId);
        h.floor.recovering.set(true);
        TestBed.tick();
        h.floor.recovering.set(false);
        h.floor.desync.set(`Host ${BOB} did not reconcile unacknowledged actions`);
        TestBed.tick();

        const entries = h.log.snapshot();
        const bob = find(entries, { room: 'party', dir: 'recv', kind: 'presence' })!.peer!;
        const hosts = entries.filter(entry => entry.kind === 'host').map(entry => entry.peer);
        expect(hosts).toEqual([bob, 'me']);
        expect(find(entries, { kind: 'recovering', detail: 'start' })).toBeDefined();
        expect(find(entries, { kind: 'recovering', detail: 'end' })).toBeDefined();
        expect(find(entries, { kind: 'desync' })?.detail).toBe(`Host ${bob} did not reconcile unacknowledged actions`);
        expect(h.log.summary()).toMatchObject({ host: 'me', hostChanges: 1, desyncs: 1, recoveries: 1 });
    });

    it('keeps every mplog line as a sys entry, with sid() rewritten to aliases', async () => {
        const h = harness();
        await h.session.joinParty(CODE);
        h.deliver('presence', MATE, BOB);
        const bob = find(h.log.snapshot(), { dir: 'recv', kind: 'presence' })!.peer;

        mplog('resync', `state hash mismatch — adopted ${sid(BOB)}'s floor at seq=12`, { secret: SENTINEL });
        mplog('host', `rejoining party ${CODE}…`);

        const entries = h.log.snapshot();
        expect(find(entries, { dir: 'sys', kind: 'resync' })?.detail).toBe(
            `state hash mismatch — adopted ${bob}'s floor at seq=12`,
        );
        expect(find(entries, { dir: 'sys', kind: 'host' })?.detail).toBe('rejoining party [code]…');
    });

    it('never stores chat text, a phrase id, a name, a share code, a peer id or the relay', async () => {
        const h = harness();
        await h.session.joinParty(CODE);
        h.deliver('presence', MATE, BOB);
        h.session.sendChat({ k: 't', p: '', t: `${SENTINEL} said by me`, ts: 1, seq: 1 });
        h.session.sendChat({ k: 'q', p: `${SENTINEL}-phrase`, t: '', ts: 2, seq: 2 });
        h.deliver('chat', { k: 't', p: '', t: `${SENTINEL} said by Bob`, ts: 3, seq: 1 }, BOB);
        await h.enterWorld([{ id: EVE, d: worldRecord('Calm Oddish #0007') }]);
        h.session.sendChat({ k: 'q', p: `${SENTINEL}-world`, t: '', ts: 4, seq: 3 });
        h.socket().frame({ t: 'msg', a: 'chat', from: EVE, d: { k: 'q', p: `${SENTINEL}-eve`, t: '', ts: 5, seq: 1 } });

        const entries = h.log.snapshot();
        expect(entries.filter(entry => entry.kind === 'chat').length).toBeGreaterThanOrEqual(5);
        const serialized = JSON.stringify(h.log.snapshot());
        const summary = JSON.stringify(h.log.summary());
        for (const secret of [SENTINEL, 'Team Bolt', 'Calm Oddish', CODE, BOB, EVE, h.session.selfId, 'wss://', 'zosma']) {
            expect(serialized).not.toContain(secret);
            expect(summary).not.toContain(secret);
        }
    });

    it('hands joinRoom a watched RTCPeerConnection, and names its entries on onPeerJoin (doc 52 §4)', async () => {
        class BrowserPeerConnection extends EventTarget {
            iceConnectionState: RTCIceConnectionState = 'new';
            connectionState: RTCPeerConnectionState = 'new';
            iceGatheringState: RTCIceGatheringState = 'new';
            getStats = async () => new Map();
        }
        vi.stubGlobal('RTCPeerConnection', BrowserPeerConnection);
        try {
            const h = harness();
            await h.session.joinParty(CODE);
            const Polyfill = h.party.config?.rtcPolyfill;
            expect(Polyfill).toBeDefined();
            const pc = new Polyfill!() as unknown as BrowserPeerConnection;
            expect(pc).toBeInstanceOf(BrowserPeerConnection);

            pc.iceConnectionState = 'checking';
            pc.dispatchEvent(new Event('iceconnectionstatechange'));
            expect(find(h.log.snapshot(), { kind: 'ice-state' })).toMatchObject({ peer: 'pc1', detail: 'new→checking' });

            // Trystero's `getPeers()` hands back the very connection it built.
            h.party.linked[BOB] = pc;
            h.party.room?.onPeerJoin?.(BOB);
            const bob = find(h.log.snapshot(), { kind: 'peerJoin' })!.peer;
            expect(bob).toMatch(/^P\d+$/);
            expect(find(h.log.snapshot(), { kind: 'ice-state' })?.peer).toBe(bob);
            // Signed out in this harness: the room has no TURN, and says so.
            expect(h.log.summary().connectivity.turn).toBe(false);
        } finally {
            vi.unstubAllGlobals();
        }
    });

    it('stays inside its bound', async () => {
        const h = harness();
        await h.session.joinParty(CODE);
        // Ten a second: inside the default receive budget, so every one is
        // admitted and logged. Chat lines, not presence: presence is a
        // heartbeat, and heartbeats fold into one line per burst (below).
        for (let i = 0; i < BALANCE.mpEventLogCap + 50; i++) {
            vi.setSystemTime(Date.now() + 1_100);
            h.deliver('chat', { k: 'q', p: 'hello' }, BOB);
        }
        expect(h.log.snapshot()).toHaveLength(BALANCE.mpEventLogCap);
        expect(h.log.summary().dropped).toBeGreaterThanOrEqual(50);
    });

    it('rates every party channel by its own name: each one the session makes is a known message kind', async () => {
        const h = harness();
        await h.session.joinParty(CODE);
        const made = [...h.party.actions.keys()];
        expect(made.length).toBeGreaterThan(40);
        expect(made.filter(name => !MESSAGE_KINDS.includes(name))).toEqual([]);
    });

    it('hands the party report tag to each teammate once, as it is admitted, and a joiner takes the one it hears', async () => {
        const creator = harness();
        await creator.session.joinParty(CODE, 'create');
        const tag = creator.log.reportTag();
        expect(tag).toMatch(/^[0-9a-f]{8}$/);
        creator.deliver('presence', MATE, BOB);
        creator.deliver('presence', MATE, BOB);
        expect(creator.party.sent.filter(sent => sent.name === 'diagTag')).toEqual([
            { name: 'diagTag', payload: { t: tag }, target: BOB },
        ]);
        // Nothing but the tag: no code, no name, no id.
        expect(JSON.stringify(creator.party.sent.filter(sent => sent.name === 'diagTag'))).not.toContain(CODE);
        TestBed.resetTestingModule();

        const joiner = harness();
        await joiner.session.joinParty(CODE);
        expect(joiner.log.reportTag()).toBeNull();
        joiner.deliver('presence', MATE, BOB);
        // A joiner holds no tag yet, so it hands none on.
        expect(joiner.party.sent.some(sent => sent.name === 'diagTag')).toBe(false);
        joiner.deliver('diagTag', { t: '0000beef' }, BOB);
        expect(joiner.log.reportTag()).toBe('0000beef');
        joiner.deliver('diagTag', { t: `${SENTINEL}` }, BOB);
        joiner.deliver('diagTag', { t: 'ffffffff', name: 'Team Bolt' }, BOB);
        expect(joiner.log.reportTag()).toBe('0000beef');
        // …and hands it on to whoever arrives next.
        joiner.deliver('presence', MATE, 'p-cy-Zz8Yy7Xx6Ww5');
        expect(joiner.party.sent.filter(sent => sent.name === 'diagTag')).toEqual([
            { name: 'diagTag', payload: { t: '0000beef' }, target: 'p-cy-Zz8Yy7Xx6Ww5' },
        ]);
    });

    it('folds a presence burst into one line, so a walk does not push the real events out', async () => {
        const h = harness();
        await h.session.joinParty(CODE);
        h.log.system('party', 'desync', { detail: 'the event this report is about' });
        // A walk: 20 Hz presence for well over the ring's length.
        for (let i = 0; i < BALANCE.mpEventLogCap * 2; i++) {
            vi.setSystemTime(Date.now() + 50);
            h.deliver('presence', MATE, BOB);
        }
        const snapshot = h.log.snapshot();
        expect(h.log.summary().dropped).toBe(0);
        expect(find(snapshot, { kind: 'desync' })).toBeDefined();
        const bursts = snapshot.filter(entry => entry.kind === 'presence' && entry.dir === 'recv');
        // 1024 messages over 51 s: one burst line until its span, then the next.
        expect(bursts.length).toBeLessThanOrEqual(2);
        expect(bursts.reduce((sum, entry) => sum + (entry.count ?? 1), 0)).toBe(BALANCE.mpEventLogCap * 2);
        expect(bursts[0].spanMs).toBeGreaterThan(0);
        // Every message is still counted in the traffic and the rate window.
        expect(h.log.summary().traffic.party.recv).toBeGreaterThanOrEqual(BALANCE.mpEventLogCap * 2);
    });
});
