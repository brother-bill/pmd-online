import { createEnvironmentInjector, EnvironmentInjector } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import type { FloorSimState } from '../app/features/multiplayer/lib/floor-state';
import {
    parseFloorEvent,
    parseFloorHistoryPage,
    parseFloorSnapshot,
    parseIntentEnvelope,
} from '../app/features/multiplayer/lib/parse';
import type {
    FloorEvent,
    FloorHistoryPage,
    FloorHistoryRequest,
    IntentEnvelope,
} from '../app/features/multiplayer/lib/protocol';
import { FloorSyncService } from '../app/features/multiplayer/services/floor-sync.service';
import { PartySessionService } from '../app/features/multiplayer/services/party-session.service';

/**
 * Several real `FloorSyncService`s on one floor, joined by a wire: every
 * message is JSON, goes through the receiver's own parser and lands a
 * microtask later. `old` is a build from before the Pit's wait (doc 97 §5.3):
 * its parser never heard of the new fields and its presence has no `md`.
 * `'restock'` is one with the wait, from before Kangaskhan's restock.
 */
export interface NetClient {
    readonly id: string;
    readonly old: boolean | 'restock';
    readonly sync: FloorSyncService;
    readonly session: NetSession;
    /** Presence as teammates see it; null once the connection is gone. */
    here: { floor: number; location: 'dungeon' | 'hub' } | null;
}

const RESTOCK_FIELDS = ['restock', 'restocking'];
const WAIT_FIELDS = ['deciding', 'leave', 'partyLeave', ...RESTOCK_FIELDS];

/** What of a message an older build keeps. */
function forOld<T>(message: T, unknown: readonly string[]): T {
    return JSON.parse(JSON.stringify(message), (key, value: unknown) => (unknown.includes(key) ? undefined : value)) as T;
}

export class NetSession {
    onFloorIntent?: (envelope: IntentEnvelope, from: string) => void;
    onFloorEvent?: (event: FloorEvent, from: string) => void;
    onSnapshot?: (state: FloorSimState, from: string) => void;
    onSnapshotRequest?: (from: string) => void;
    onFloorHistoryRequest?: (request: FloorHistoryRequest, from: string) => void;
    onFloorHistoryPage?: (page: FloorHistoryPage, from: string) => void;
    readonly onSparArenaState = undefined;
    /** Messages this client sent, by kind. */
    readonly intents: IntentEnvelope[] = [];
    snapshotRequests = 0;
    /** Drop everything this client sends (a link going down). */
    mute = false;

    constructor(readonly selfId: string, private readonly net: FloorNet) {}

    isActive = () => true;
    throwReach = () => 10;
    peers = () => this.net.others(this.selfId).filter(c => c.here).map(c => ({
        peerId: c.id, name: `Team ${c.id}`, hp: 20, maxHp: 20, ...c.here!, ...(c.old === true ? {} : { md: 0 }), ssv: 1, hsv: 1,
    }));
    peersOnFloor = (floor: number) => this.peers().filter(peer => peer.location === 'dungeon' && peer.floor === floor);

    private send(deliver: (to: NetClient) => void, only?: string): void {
        if (this.mute) return;
        for (const to of this.net.others(this.selfId)) {
            if (to.here && (only === undefined || to.id === only)) queueMicrotask(() => to.here && deliver(to));
        }
    }
    private wire<T>(message: T, to: NetClient): unknown {
        return to.old ? forOld(message, to.old === 'restock' ? RESTOCK_FIELDS : WAIT_FIELDS) : JSON.parse(JSON.stringify(message)) as unknown;
    }

    sendFloorIntent = (envelope: IntentEnvelope): boolean => {
        this.intents.push(envelope);
        this.send(to => {
            const parsed = parseIntentEnvelope(this.wire(envelope, to));
            if (parsed) to.session.onFloorIntent?.(parsed, this.selfId);
        });
        return true;
    };
    broadcastFloorEvents = (events: FloorEvent[]): void => {
        for (const event of events) {
            this.send(to => {
                const parsed = parseFloorEvent(this.wire(event, to));
                if (parsed) to.session.onFloorEvent?.(parsed, this.selfId);
            });
        }
    };
    requestSnapshot = (): void => {
        this.snapshotRequests++;
        this.send(to => to.session.onSnapshotRequest?.(this.selfId));
    };
    sendSnapshot = (state: FloorSimState, to: string): void => this.send(client => {
        const parsed = parseFloorSnapshot(this.wire(state, client));
        if (parsed) client.session.onSnapshot?.(parsed, this.selfId);
    }, to);
    requestFloorHistory = (request: FloorHistoryRequest, to: string): void =>
        this.send(client => client.session.onFloorHistoryRequest?.(request, this.selfId), to);
    sendFloorHistoryPage = (page: FloorHistoryPage, to: string): void => this.send(client => {
        const parsed = parseFloorHistoryPage(this.wire(page, client));
        if (parsed) client.session.onFloorHistoryPage?.(parsed, this.selfId);
    }, to);
}

export class FloorNet {
    readonly clients: NetClient[] = [];

    others(id: string): NetClient[] {
        return this.clients.filter(client => client.id !== id);
    }

    /** A client on `floor`, its shared floor not started yet (`start`). */
    add(id: string, floor: number, old: NetClient['old'] = false): NetClient {
        const session = new NetSession(id, this);
        const injector = createEnvironmentInjector(
            [FloorSyncService, { provide: PartySessionService, useValue: session }],
            TestBed.inject(EnvironmentInjector),
        );
        const client: NetClient = { id, old, session, sync: injector.get(FloorSyncService), here: { floor, location: 'dungeon' } };
        this.clients.push(client);
        return client;
    }

    /** Everybody builds the floor and is on its roster. */
    start(clients: readonly NetClient[] = this.clients, joining = false, place = 0): void {
        for (const { sync, here } of clients) {
            sync.startFloor(here!.floor, undefined, { joiningInProgress: joining, place });
            if (joining) continue;
            sync.seedExpectedPeers(this.clients.map(({ id }, i) => ({ peerId: id, pos: { x: 2 + i * 2, y: 2 }, roomIndex: 0 })));
        }
    }

    /** The connection is gone, for everybody at once. */
    drop(client: NetClient): void {
        client.session.mute = true;
        client.here = null;
    }

    stop(): void {
        for (const { sync } of this.clients) sync.stopFloor();
    }
}

/** A prompt open on this screen holds the floor's queue, as a round waiting for the engine does. Returns its release. */
export function holdQueue(client: NetClient): () => void {
    let release!: () => void;
    const effect = new Promise<void>(resolve => (release = resolve));
    (client.sync as unknown as { waitForEffect(effect: Promise<void>): void }).waitForEffect(effect);
    return release;
}

/** Let what is on the wire land. */
export async function deliver(): Promise<void> {
    for (let i = 0; i < 40; i++) await Promise.resolve();
}
