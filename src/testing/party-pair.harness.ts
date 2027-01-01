import { AsyncLocalStorage } from 'node:async_hooks';
import { createEnvironmentInjector, EnvironmentInjector } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { NEVER } from 'rxjs';
import { vi } from 'vitest';
import { SaveService } from '../app/core/services/save/save.service';
import type { joinRoom } from '../app/features/multiplayer/lib/room-transport';
import { FloorSyncService } from '../app/features/multiplayer/services/floor-sync.service';
import { MpEventLogService } from '../app/features/multiplayer/services/mp-event-log.service';
import { PartyRejoinService } from '../app/features/multiplayer/services/party-rejoin.service';
import { OWN_PEER_ID, PartySelfService } from '../app/features/multiplayer/services/party-self.service';
import { JOIN_ROOM, PartySessionService, RELAY_SOCKETS } from '../app/features/multiplayer/services/party-session.service';
import { TurnCredentialsService } from '../app/features/multiplayer/services/turn-credentials.service';
import { OnlineConsentService } from '../app/features/online-consent/services/online-consent.service';
import { NO_TURN } from './turn-credentials.fixture';

/**
 * The real players of one party (two, or more), on a fake Trystero: each has its own party
 * session, event log, rejoin and floor sync, so what one of them sees of
 * another is decided by the game's own code. A spec that imports this also mocks
 * 'phaser'.
 *
 * What the fake keeps of the real transport:
 *
 * - a page that is FROZEN runs no timers and hears nothing, while the browser
 *   keeps its link up: the far side's `RTCPeerConnection` reads connected for
 *   as long as it lasts. On waking, overdue timers run once each and
 *   everything queued arrives.
 * - a link can lose ONE direction with both ends still reading connected
 *   (what an ICE restart left behind on some links).
 * - closing a connection ends it on this side at once, and on the far side as
 *   soon as that page can hear it.
 * - two open rooms without a link find each other over signaling after
 *   `PAIR_MS`, while both pages are awake and the network is there. Every two
 *   players have a link of their own, so one can go and the others stay.
 */

const LATENCY_MS = 20;
/** About what a pairing takes (doc 49 §4: 3.0 s was the slowest measured). */
export const PAIR_MS = 3_000;
/** A page that cannot hear the close finds out from ICE: the drop's hold and Trystero's 5 s (doc 49 §6 item 5). */
const ICE_NOTICES_MS = 13_000;

type Handler = (payload: unknown, context: { peerId: string }) => void;

class FakeConnection extends EventTarget {
    connectionState: RTCPeerConnectionState = 'connected';
    iceConnectionState: RTCIceConnectionState = 'connected';
    constructor(private readonly onClose: () => void, private readonly echoes: () => boolean) { super(); }
    /** The link's own probe channel (`peer-link-upkeep.ts`), which waits behind nothing. */
    probeRoundTrip(timeoutMs: number): Promise<number | null> {
        const heard = this.echoes();
        return new Promise(resolve => setTimeout(() => resolve(heard ? 2 * LATENCY_MS : null), heard ? 2 * LATENCY_MS : timeoutMs));
    }
    close(): void {
        if (this.connectionState === 'closed') return;
        this.connectionState = 'closed';
        this.onClose();
    }
    /** ICE lost the far side, which is what the event log tells a drop from a goodbye by. */
    loseIce(): void {
        this.iceConnectionState = 'disconnected';
        this.dispatchEvent(new Event('iceconnectionstatechange'));
    }
}

interface Room {
    owner: PairClient;
    handlers: Map<string, Handler>;
    links: Map<string, FakeConnection>;
    onPeerJoin: ((peerId: string) => void) | null;
    onPeerLeave: ((peerId: string) => void) | null;
}

/** Two players, whichever is named first. */
const pairKey = (a: string, b: string): string => [a, b].sort().join('|');

export interface PairClient {
    readonly id: string;
    readonly session: PartySessionService;
    readonly sync: FloorSyncService;
    readonly rejoin: PartyRejoinService;
    readonly log: MpEventLogService;
    readonly self: PartySelfService;
    /** Actions this client sent, by channel. */
    readonly sent: string[];
    /** Run `fn` as this page. */
    act<T>(fn: () => T): T;
}

export class PartyPair {
    /** Whose page is running: its timers stop with it, across awaits as well. */
    private readonly page = new AsyncLocalStorage<string>();
    private readonly rooms = new Map<string, Room>();
    private readonly clients = new Map<string, PairClient>();
    private readonly frozen = new Map<string, (() => void)[]>();
    private readonly injectors: EnvironmentInjector[] = [];
    /** `from>to` directions that lose everything. */
    private readonly lost = new Set<string>();
    /** `from>to` directions whose messages all wait behind one long transfer. */
    private readonly queued = new Set<string>();
    /** Since when two rooms could have paired and have not, by `pairKey`. */
    private readonly unlinkedSince = new Map<string, number>();
    /** Pairs signaling does not bring together (`keepApart`), by `pairKey`. */
    private readonly apart = new Set<string>();
    private readonly restoreTimers: () => void;
    /** False: signaling is out, so a lost pair does not find each other. */
    signaling = true;

    /** After `vi.useFakeTimers()`: the pages' timers are the fake ones, stopped while their page is. */
    constructor() {
        const { setTimeout: timeout, setInterval: interval } = globalThis;
        const gated = (schedule: typeof timeout | typeof interval) => (fn: () => void, ms?: number, ...args: []) => {
            const owner = this.page.getStore();
            if (owner === undefined) return schedule(fn, ms, ...args);
            let waiting = false;
            const run = () => this.page.run(owner, fn);
            return schedule(() => {
                const asleep = this.frozen.get(owner);
                if (!asleep) return run();
                if (waiting) return undefined;
                waiting = true;
                asleep.push(() => { waiting = false; run(); });
                return undefined;
            }, ms);
        };
        globalThis.setTimeout = gated(timeout) as unknown as typeof timeout;
        globalThis.setInterval = gated(interval) as unknown as typeof interval;
        this.restoreTimers = () => {
            globalThis.setTimeout = timeout;
            globalThis.setInterval = interval;
        };
    }

    /** One player. Nobody is in a party yet. */
    async client(id: string): Promise<PairClient> {
        const act = <T>(fn: () => T): T => this.page.run(id, fn);
        const sent: string[] = [];
        const client = act(() => {
            const injector = createEnvironmentInjector([
                { provide: OWN_PEER_ID, useValue: () => Promise.resolve(id) },
                { provide: JOIN_ROOM, useValue: (() => this.open(id)) as unknown as typeof joinRoom },
                { provide: RELAY_SOCKETS, useValue: () => ({}) },
                { provide: TurnCredentialsService, useValue: { ...NO_TURN, ensureFresh: async () => 'fresh' } },
                { provide: OnlineConsentService, useValue: { allowedNow: () => true } },
                {
                    provide: SaveService,
                    useValue: {
                        profileChanges: () => NEVER,
                        getProfile: async () => ({ teamName: id, rankPoints: 0 }),
                        getLeader: async () => null,
                    },
                },
                PartySelfService, MpEventLogService, PartySessionService, PartyRejoinService, FloorSyncService,
            ], TestBed.inject(EnvironmentInjector));
            this.injectors.push(injector);
            const rejoin = injector.get(PartyRejoinService);
            rejoin.start();
            return { id, act, sent, rejoin, self: injector.get(PartySelfService), session: injector.get(PartySessionService), sync: injector.get(FloorSyncService), log: injector.get(MpEventLogService) };
        });
        this.clients.set(id, client);
        await client.self.resolve();
        return client;
    }

    private open(id: string): unknown {
        const owner = this.clients.get(id)!;
        const room: Room = { owner, handlers: new Map(), links: new Map(), onPeerJoin: null, onPeerLeave: null };
        this.rooms.set(id, room);
        return {
            makeAction: (name: string) => ({
                send: (payload: unknown, options?: { target?: string }) => {
                    owner.sent.push(name);
                    for (const to of room.links.keys()) {
                        if (options?.target === undefined || options.target === to) this.carry(room, to, name, payload);
                    }
                    return Promise.resolve();
                },
                set onMessage(handler: Handler) { room.handlers.set(name, handler); },
            }),
            getPeers: () => Object.fromEntries(room.links),
            leave: () => {
                for (const connection of [...room.links.values()]) connection.close();
                if (this.rooms.get(id) === room) this.rooms.delete(id);
                return Promise.resolve();
            },
            get onPeerJoin() { return room.onPeerJoin; },
            set onPeerJoin(handler) { room.onPeerJoin = handler; },
            get onPeerLeave() { return room.onPeerLeave; },
            set onPeerLeave(handler) { room.onPeerLeave = handler; },
        };
    }

    private carry(from: Room, to: string, name: string, payload: unknown): void {
        const connection = from.links.get(to);
        if (this.lost.has(`${from.owner.id}>${to}`) || this.queued.has(`${from.owner.id}>${to}`)) return;
        const wire = JSON.stringify(payload);
        this.outside(() => setTimeout(() => this.onPage(to, () => {
            const room = this.rooms.get(to);
            // The link it came over, not a later one.
            if (!room?.links.has(from.owner.id) || from.links.get(to) !== connection) return;
            room.handlers.get(name)?.(JSON.parse(wire), { peerId: from.owner.id });
        }), LATENCY_MS));
    }

    /** Run `fn` on that page now, or as it wakes. */
    private onPage(id: string, fn: () => void): void {
        const asleep = this.frozen.get(id);
        if (asleep) asleep.push(() => this.page.run(id, fn));
        else this.page.run(id, fn);
    }

    /** The network's own timers belong to no page. */
    private outside(fn: () => void): void {
        this.page.exit(fn);
    }

    /** The two pair over signaling, as they do when both are in the room. */
    private pair(a: Room, b: Room): void {
        const link = (here: Room, there: Room): void => {
            const ways = [`${here.owner.id}>${there.owner.id}`, `${there.owner.id}>${here.owner.id}`];
            const connection: FakeConnection = new FakeConnection(
                () => this.closed(here, there, connection),
                () => !this.frozen.has(there.owner.id) && !ways.some(way => this.lost.has(way)),
            );
            here.links.set(there.owner.id, connection);
        };
        link(a, b);
        link(b, a);
        this.onPage(a.owner.id, () => a.onPeerJoin?.(b.owner.id));
        this.onPage(b.owner.id, () => b.onPeerJoin?.(a.owner.id));
    }

    private closed(here: Room, there: Room, connection: FakeConnection): void {
        const gone = (room: Room, peerId: string, own?: FakeConnection) => () => {
            if (own && room.links.get(peerId) !== own) return;
            if (room.links.delete(peerId)) room.onPeerLeave?.(peerId);
        };
        this.onPage(here.owner.id, gone(here, there.owner.id, connection));
        const far = there.links.get(here.owner.id);
        if (!far || far.connectionState === 'closed') return;
        const hear = () => this.onPage(there.owner.id, () => {
            if (far.connectionState === 'closed') return;
            far.connectionState = 'closed';
            gone(there, here.owner.id, far)();
        });
        if (this.lost.has(`${here.owner.id}>${there.owner.id}`)) this.outside(() => setTimeout(hear, ICE_NOTICES_MS));
        else hear();
    }

    /** The network between everybody goes, or between `only` these two: both ends close, as each page can hear it. */
    drop(...only: [] | [PairClient, PairClient]): void {
        const ids = only.map(client => client.id);
        const ends = [...this.rooms.values()].flatMap(room => [...room.links]
            .filter(([to]) => ids.length === 0 || (ids.includes(to) && ids.includes(room.owner.id)))
            .map(([, connection]) => ({ room, connection })));
        for (const { room, connection } of ends) this.onPage(room.owner.id, () => connection.loseIce());
        for (const { room, connection } of ends) this.onPage(room.owner.id, () => connection.close());
    }

    /** Their link goes, and they do not find each other again until the returned call. */
    keepApart(a: PairClient, b: PairClient): () => void {
        const key = pairKey(a.id, b.id);
        this.apart.add(key);
        this.drop(a, b);
        return () => void this.apart.delete(key);
    }

    /** Everything from `from` is lost from now on, with both ends still reading connected. */
    loseFrom(from: PairClient, to: PairClient): void {
        this.lost.add(`${from.id}>${to.id}`);
    }

    /** Nothing of `from`'s is delivered while a long transfer of its is under way; the link itself is well. */
    transferFrom(from: PairClient, to: PairClient): void {
        this.queued.add(`${from.id}>${to.id}`);
    }

    freeze(client: PairClient): void {
        this.frozen.set(client.id, []);
    }

    thaw(client: PairClient): void {
        const waiting = this.frozen.get(client.id) ?? [];
        this.frozen.delete(client.id);
        for (const run of waiting) run();
    }

    linked(): boolean {
        return [...this.rooms.values()].some(room => room.links.size > 0);
    }

    /** `ms` of play, a second at a time: the scenes' presence tick, then `each`. */
    async pass(ms: number, each?: (second: number) => void): Promise<void> {
        for (let second = 1; second * 1_000 <= ms; second++) {
            await vi.advanceTimersByTimeAsync(1_000);
            this.signal();
            TestBed.tick();
            for (const client of this.clients.values()) {
                if (!this.frozen.has(client.id)) client.act(() => client.sync.reevaluateHost());
            }
            each?.(second);
            await vi.advanceTimersByTimeAsync(0);
        }
    }

    private signal(): void {
        const rooms = [...this.rooms.values()];
        for (const [at, a] of rooms.entries()) {
            for (const b of rooms.slice(at + 1)) this.signalPair(a, b);
        }
    }

    private signalPair(a: Room, b: Room): void {
        const ids = [a.owner.id, b.owner.id];
        const key = pairKey(ids[0], ids[1]);
        const ready = this.signaling && !this.apart.has(key) && !ids.some(id => this.frozen.has(id)) &&
            !a.links.has(ids[1]) && !b.links.has(ids[0]);
        if (!ready) {
            this.unlinkedSince.delete(key);
            return;
        }
        const since = this.unlinkedSince.get(key) ?? Date.now();
        this.unlinkedSince.set(key, since);
        if (Date.now() - since < PAIR_MS) return;
        this.unlinkedSince.delete(key);
        // A new link is a fresh route: what the old one lost, it does not.
        this.lost.delete(`${ids[0]}>${ids[1]}`);
        this.lost.delete(`${ids[1]}>${ids[0]}`);
        this.pair(a, b);
    }

    async end(): Promise<void> {
        for (const client of this.clients.values()) {
            this.frozen.delete(client.id);
            client.act(() => client.sync.stopFloor());
            await client.act(() => client.session.leaveParty());
        }
        for (const injector of this.injectors) injector.destroy();
        this.restoreTimers();
    }
}
