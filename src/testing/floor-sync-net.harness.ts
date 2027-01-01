import { Injector } from '@angular/core';
import { vi, type Mock } from 'vitest';
import { BALANCE } from '../app/shared/config/balance.config';
import type { FloorSimState } from '../app/features/multiplayer/lib/floor-state';
import type {
    FloorEvent,
    FloorHistoryPage,
    FloorHistoryRequest,
    IntentEnvelope,
} from '../app/features/multiplayer/lib/protocol';
import { FloorSyncService } from '../app/features/multiplayer/services/floor-sync.service';
import { PartySessionService } from '../app/features/multiplayer/services/party-session.service';
import { TurnEngine } from '../app/features/dungeon/lib/turn-system/turn-engine';
import { EntityGrid } from '../app/features/dungeon/lib/turn-system/entity-grid';
import { createEntityStats } from '../app/features/dungeon/lib/turn-system/entity-stats-factory';
import type { EntityAction } from '../app/features/dungeon/lib/turn-system/entity-types';
import { SILENT_MP_EVENT_LOG } from './mp-event-log.fake';

/**
 * FloorSync's fake wire, shared by the specs that drive one client against a
 * forged peer (floor-sync.service.spec.ts) and the ones that put two real
 * clients, each with a real turn engine, on one wire (coop-round-desync.spec.ts).
 * A spec that imports this also mocks 'phaser' (the turn engine reaches it).
 */

/** The id a lone `FakeSession` answers to. */
export const FAKE_SELF_ID = 'aaa-self';

export interface FakePresence {
    peerId: string;
    floor: number;
    location: 'dungeon' | 'hub';
    hp: number;
    maxHp: number;
    inCutscene?: number;
    /** The dungeon their run is in, as the real presence names it. */
    dungeonId?: string;
}

/**
 * Stubbed transport. Trystero is the thing under suspicion, so the fake keeps
 * the one property the fix rests on: the sender id is an ARGUMENT the
 * transport supplies, never a field inside the payload.
 */
export class FakeSession {
    readonly selfId: string = FAKE_SELF_ID;
    presence: FakePresence[] = [];
    /** Everything this client put on the wire, in order. */
    sent: FloorEvent[] = [];
    snapshotsSent: { state: FloorSimState; to: string }[] = [];
    snapshotRequests = 0;
    historyRequests: { request: FloorHistoryRequest; to: string }[] = [];
    historyPages: { page: FloorHistoryPage; to: string }[] = [];
    requestFloorHistory = (request: FloorHistoryRequest, to: string) =>
        void this.historyRequests.push({ request, to });
    sendFloorHistoryPage = (page: FloorHistoryPage, to: string) =>
        void this.historyPages.push({ page, to });
    onFloorHistoryRequest?: (request: FloorHistoryRequest, from: string) => void;
    onFloorHistoryPage?: (page: FloorHistoryPage, from: string) => void;

    peers = () => this.presence;
    peersOnFloor = (floor: number) =>
        this.presence.filter(p => p.location === 'dungeon' && p.floor === floor);
    /** Nobody here has a Long Toss: a drop lands within a throw's range. */
    throwReach = (): number => BALANCE.throwRange;
    broadcastFloorEvents = (events: FloorEvent[]) => void this.sent.push(...events);
    /** Intents this client put on the wire (non-host path). */
    intentsSent: IntentEnvelope[] = [];
    sendFloorIntent = (envelope: IntentEnvelope) => {
        this.intentsSent.push(envelope);
        return true;
    };
    requestSnapshot = () => void (this.snapshotRequests += 1);
    sendSnapshot = (state: FloorSimState, to: string) =>
        void this.snapshotsSent.push({ state, to });

    onFloorIntent?: (
        envelope: { from: string; intent: unknown; sentAt: number; seq?: number; floor?: number },
        from: string,
        place?: number,
    ) => void;
    onFloorEvent?: (event: FloorEvent, from: string, place?: number) => void;
    onSnapshot?: (state: FloorSimState, from: string, place?: number) => void;
    /** `PartySessionService.floorPlace`; the linked session sends it beside what the real one does. */
    floorPlace = 0;
    onSnapshotRequest?: (from: string) => void;
    onSparArenaState: Mock = vi.fn();
}

export function dungeonPresence(peerId: string, floor: number): FakePresence {
    return { peerId, floor, location: 'dungeon', hp: 20, maxHp: 20 };
}

/**
 * Doc 51 §3 B: two clients on one wire. Every send is queued and delivered by
 * `flush()`, deep-copied the way a data channel would, and stamped with the
 * sender's id by the transport — never read from the payload.
 */
export class FakeNet {
    private readonly sessions = new Map<string, LinkedSession>();
    private queue: { from: string; to: string; deliver: () => void }[] = [];
    /** Links that are down (`cut`): sends across them are lost, as a dead data channel loses them. */
    private readonly down = new Set<string>();

    client(selfId: string): { session: LinkedSession; sync: FloorSyncService } {
        const session = new LinkedSession(selfId, this);
        this.sessions.set(selfId, session);
        const injector = Injector.create({
            providers: [FloorSyncService, SILENT_MP_EVENT_LOG, { provide: PartySessionService, useValue: session }],
        });
        return { session, sync: injector.get(FloorSyncService) };
    }

    post(to: string | null, from: string, deliver: (session: LinkedSession) => void): void {
        for (const [peerId, session] of this.sessions) {
            if (peerId === from || (to !== null && peerId !== to)) continue;
            if (this.isCut(from, peerId)) continue;
            this.queue.push({ from, to: peerId, deliver: () => deliver(session) });
        }
    }

    /**
     * Take the link between `a` and `b` down: every send across it is lost
     * from now on, and so is everything already queued on it.
     */
    cut(a: string, b: string): void {
        this.down.add(linkKey(a, b));
        this.queue = this.queue.filter(item => !this.isCut(item.from, item.to));
    }

    /** Bring the link between `a` and `b` back up. Nothing lost while it was down comes back. */
    heal(a: string, b: string): void {
        this.down.delete(linkKey(a, b));
    }

    private isCut(a: string, b: string): boolean {
        return this.down.has(linkKey(a, b));
    }

    flush(): void {
        for (let delivered = 0; this.queue.length > 0; delivered++) {
            if (delivered > 10_000) throw new Error('FakeNet: delivery never settles');
            this.queue.shift()!.deliver();
        }
    }
}

function linkKey(a: string, b: string): string {
    return a < b ? `${a}|${b}` : `${b}|${a}`;
}

export class LinkedSession extends FakeSession {
    override readonly selfId: string;

    constructor(selfId: string, private readonly net: FakeNet) {
        super();
        this.selfId = selfId;
    }

    override broadcastFloorEvents = (events: FloorEvent[]) => void this.broadcast(events);
    override sendFloorIntent = (envelope: IntentEnvelope) => {
        this.intentsSent.push(envelope);
        const place = this.floorPlace;
        this.net.post(null, this.selfId, peer => peer.onFloorIntent?.(structuredClone(envelope), this.selfId, place));
        return true;
    };
    override requestSnapshot = () => void this.askForSnapshot();
    override sendSnapshot = (state: FloorSimState, to: string) => void this.snapshotTo(state, to);
    override requestFloorHistory = (request: FloorHistoryRequest, to: string) => void this.historyRequestTo(request, to);
    override sendFloorHistoryPage = (page: FloorHistoryPage, to: string) => void this.historyPageTo(page, to);

    private broadcast(events: FloorEvent[]): void {
        this.sent.push(...events);
        const place = this.floorPlace;
        for (const event of events) {
            this.net.post(null, this.selfId, peer => peer.onFloorEvent?.(structuredClone(event), this.selfId, place));
        }
    }

    private askForSnapshot(): void {
        this.snapshotRequests += 1;
        this.net.post(null, this.selfId, peer => peer.onSnapshotRequest?.(this.selfId));
    }

    private snapshotTo(state: FloorSimState, to: string): void {
        this.snapshotsSent.push({ state, to });
        const place = this.floorPlace;
        this.net.post(to, this.selfId, peer => peer.onSnapshot?.(structuredClone(state), this.selfId, place));
    }

    private historyRequestTo(request: FloorHistoryRequest, to: string): void {
        this.historyRequests.push({ request, to });
        this.net.post(to, this.selfId, peer => peer.onFloorHistoryRequest?.(structuredClone(request), this.selfId));
    }

    private historyPageTo(page: FloorHistoryPage, to: string): void {
        this.historyPages.push({ page, to });
        this.net.post(to, this.selfId, peer => peer.onFloorHistoryPage?.(structuredClone(page), this.selfId));
    }
}

/**
 * A real turn engine on the far end of a client's round stream: the run
 * loop, its prompt and its world-round ledger (`requestExternalTick`), with
 * input, animation and rendering faked the way
 * turn-engine-external-ticks.spec.ts fakes them.
 */
export function roundEngine() {
    let active = true;
    let turns = 0;
    let prompts = 0;
    let prompt: ((action: EntityAction) => void) | undefined;
    const store = {
        dungeonActive: () => active,
        turnNumber: () => turns,
        advanceTurn: () => void turns++,
        belly: () => 100,
        depleteBelly: vi.fn(),
        currentWeather: () => null,
        tickWeather: vi.fn(() => null),
        floorNumber: () => 1,
        inventory: () => [],
        setMaxBelly: vi.fn(),
        markExplored: vi.fn(),
        setMinimapPois: vi.fn(),
        syncEntities: vi.fn(),
        setPhase: vi.fn(),
        addMessage: vi.fn(),
    };
    const player = {
        id: 'player', speciesName: 'Pikachu', pokemonId: '0025',
        position: { x: 1, y: 1 }, direction: 'down' as const,
        stats: createEntityStats('Pikachu', 10), moves: ['Tackle'],
        isPlayer: true, isAlly: false, statuses: [],
        setConfusionRedirect: vi.fn(),
        waitForAction: () => {
            prompts++;
            return new Promise<EntityAction>(resolve => { prompt = resolve; });
        },
        executeAction: () => Promise.resolve(),
        tickIdleWait: () => {
            if (!prompt) return false;
            prompt({ type: 'wait', synthetic: true });
            prompt = undefined;
            return true;
        },
        beginChainedAttack: () => undefined,
        lockInput: () => {
            prompt?.({ type: 'wait', synthetic: true });
            prompt = undefined;
        },
    };
    const engine = new TurnEngine(
        store as never, new EntityGrid(), { getTileAt: () => null } as never,
        player as never,
        { getStairLocations: () => [], getItemLocations: () => [], getTrapLocations: () => [], getBuriedItemLocations: () => [], getTileStateAt: () => undefined } as never,
    );
    engine.mpRoundMode = () => true;
    engine.puppetEnemyPhase = () => true;
    vi.spyOn(engine as unknown as { yieldFrame(): Promise<void> }, 'yieldFrame').mockResolvedValue();
    const run = engine.run();
    return {
        engine,
        /** World ticks the engine has run. */
        ticks: () => turns,
        /** Is the player at an open action prompt right now? */
        prompting: () => prompt !== undefined,
        prompts: () => prompts,
        stop: async () => {
            active = false;
            engine.halt();
            await run;
        },
    };
}
