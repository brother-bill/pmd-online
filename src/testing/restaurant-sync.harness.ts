import { CAFE_ORDER_STATES, mulberry32, type CafeOrderState } from '@singularity/pmd-contracts';
import { CafeKitchenDriver } from '../app/features/restaurant/services/cafe-kitchen-driver';
import type { CafeState } from '../app/features/restaurant/lib/kitchen/zosma-cafe';
import { fakeCafeState } from './fake-world-socket';
import type { KitchenMessage, KitchenTransport } from '../app/features/restaurant/services/kitchen-transport';
import { parseKitchenMessage } from '../app/features/restaurant/services/kitchen-transport';
import type { KitchenSessionOptions } from '../app/features/restaurant/services/restaurant-session';
import { KitchenSession } from '../app/features/restaurant/services/restaurant-session';
import type { KitchenState } from '../app/features/restaurant/lib/kitchen/kitchen-machine';
import { gridOf } from '../app/features/restaurant/lib/kitchen/kitchen-machine';
import type { CkFramePayload, KitchenDir, KitchenHostInput } from '../app/features/restaurant/lib/kitchen/kitchen-protocol';

/**
 * A lossy, seeded fake party room for the café's sync spec (doc 45 §8.2) —
 * several `KitchenSession`s on one virtual clock, every message JSON-encoded
 * and put back through `kitchen-parse.ts` exactly as the party service does,
 * dropped per action at a fixed rate and delivered after a random latency
 * (which is what reorders them). Nothing here reads a real clock or
 * `Math.random`: one seed, one run.
 *
 * `src/testing/trystero.mock.ts` is the per-worker `joinRoom` double for
 * specs that drive `PartySessionService` itself; the session never sees
 * Trystero, only `KitchenTransport`, so the sync spec fakes at that seam and
 * spends its time on the protocol rather than on DI.
 */

export interface FakeRoomOptions {
    seed: number;
    /** Chance each delivery of an action is lost, 0…1. */
    drop?: Partial<Record<KitchenMessage['a'], number>>;
    /** One-way latency range, ms. The spread is what reorders. */
    latencyMs?: [number, number];
}

interface InFlight {
    at: number;
    order: number;
    from: string;
    to: string;
    action: KitchenMessage['a'];
    raw: string;
}

export class FakeKitchenRoom {
    now = 0;
    readonly clock = () => this.now;
    /** Every frame each peer broadcast, in send order. */
    readonly framesBy = new Map<string, CkFramePayload[]>();
    /** Bytes offered to the wire per action (before loss). */
    readonly bytes = new Map<string, number>();
    private readonly rng: () => number;
    /** Connected now. */
    private readonly members = new Map<string, FakeKitchenTransport>();
    /** Every transport ever made — a reconnect reuses its peer's, handlers and all. */
    private readonly transports = new Map<string, FakeKitchenTransport>();
    /**
     * In flight, kept in delivery order — `at`, then send order — by
     * inserting each one in its place. The rig steps every 10 ms and most
     * steps deliver nothing, so `advance` reads the head instead of
     * filtering and sorting the whole queue every step.
     */
    private queue: InFlight[] = [];
    private order = 0;

    constructor(private readonly options: FakeRoomOptions) {
        this.rng = mulberry32(options.seed);
    }

    /** Connect `id` (again). Everyone already here, and `id` itself, hear the join. */
    join(id: string): FakeKitchenTransport {
        const transport = this.transports.get(id) ?? new FakeKitchenTransport(id, this);
        this.transports.set(id, transport);
        const others = [...this.members.keys()].filter(peer => peer !== id);
        this.members.set(id, transport);
        for (const peer of others) {
            this.members.get(peer)!.fireJoin(id);
            transport.fireJoin(peer);
        }
        return transport;
    }

    /** Drop `id`'s connection: nothing in flight to or from it arrives; everyone else hears the leave. */
    leave(id: string): void {
        if (!this.members.delete(id)) return;
        this.queue = this.queue.filter(m => m.from !== id && m.to !== id);
        for (const peer of this.members.values()) peer.fireLeave(id);
    }

    post(from: string, message: KitchenMessage, to?: string): void {
        if (!this.members.has(from)) return;
        const raw = JSON.stringify(message.p);
        this.bytes.set(message.a, (this.bytes.get(message.a) ?? 0) + raw.length);
        if (message.a === 'ckFrame') {
            const log = this.framesBy.get(from) ?? [];
            log.push(message.p);
            this.framesBy.set(from, log);
        }
        const targets = to !== undefined ? [to] : [...this.members.keys()].filter(peer => peer !== from);
        const [lo, hi] = this.options.latencyMs ?? [20, 120];
        const drop = this.options.drop?.[message.a] ?? 0;
        for (const target of targets) {
            if (this.rng() < drop) continue;
            const at = this.now + lo + Math.floor(this.rng() * (hi - lo + 1));
            this.enqueue({ at, order: this.order++, from, to: target, action: message.a, raw });
        }
    }

    /** After every entry due no later than it: `order` only grows, so that is its place in (at, order). */
    private enqueue(m: InFlight): void {
        const queue = this.queue;
        let i = queue.length;
        while (i > 0 && queue[i - 1].at > m.at) i--;
        queue.splice(i, 0, m);
    }

    /** Move the clock and deliver everything now due, oldest first. */
    advance(ms: number): void {
        this.now += ms;
        let n = 0;
        while (n < this.queue.length && this.queue[n].at <= this.now) n++;
        if (n === 0) return;
        // Taken off before delivery: whatever a delivery sends lands in the
        // queue for a later step, even at a zero latency.
        const due = this.queue.splice(0, n);
        for (const m of due) {
            const target = this.members.get(m.to);
            if (!target || !this.members.has(m.from)) continue;
            const message = parseKitchenMessage(m.action, JSON.parse(m.raw));
            if (message) target.fireMessage(message, m.from);
        }
    }
}

export class FakeKitchenTransport implements KitchenTransport {
    private readonly messageHandlers = new Set<(message: KitchenMessage, from: string) => void>();
    private readonly leaveHandlers = new Set<(peer: string) => void>();
    private readonly joinHandlers = new Set<(peer: string) => void>();

    constructor(
        readonly selfId: string,
        private readonly room: FakeKitchenRoom,
    ) {}

    send(message: KitchenMessage, to?: string): void {
        this.room.post(this.selfId, message, to);
    }

    onMessage(handler: (message: KitchenMessage, from: string) => void): () => void {
        this.messageHandlers.add(handler);
        return () => this.messageHandlers.delete(handler);
    }

    onPeerLeave(handler: (peer: string) => void): () => void {
        this.leaveHandlers.add(handler);
        return () => this.leaveHandlers.delete(handler);
    }

    onPeerJoin(handler: (peer: string) => void): () => void {
        this.joinHandlers.add(handler);
        return () => this.joinHandlers.delete(handler);
    }

    fireMessage(message: KitchenMessage, from: string): void {
        for (const h of [...this.messageHandlers]) h(message, from);
    }

    fireLeave(peer: string): void {
        for (const h of [...this.leaveHandlers]) h(peer);
    }

    fireJoin(peer: string): void {
        for (const h of [...this.joinHandlers]) h(peer);
    }
}

/** Something that presses buttons for one client, called every rig step. */
export type ChefDriver = (session: KitchenSession, now: number) => void;

export interface RigClient {
    id: string;
    session: KitchenSession;
    driver?: ChefDriver;
    /** False while its tab is "closed" (left the room): not stepped. */
    live: boolean;
}

/** A room plus its clients, stepped together at `stepMs`. */
export class SyncRig {
    readonly clients = new Map<string, RigClient>();

    constructor(
        readonly room: FakeKitchenRoom,
        readonly stepMs = 10,
    ) {}

    add(id: string, options: Omit<KitchenSessionOptions, 'transport' | 'clock'>, driver?: ChefDriver): KitchenSession {
        const session = new KitchenSession({ ...options, transport: this.room.join(id), clock: this.room.clock });
        this.clients.set(id, { id, session, driver, live: true });
        session.start();
        return session;
    }

    session(id: string): KitchenSession {
        return this.clients.get(id)!.session;
    }

    /** Close a client's connection without a goodbye (a crash, a lost link). */
    drop(id: string): void {
        this.room.leave(id);
        this.clients.get(id)!.live = false;
    }

    /** Reconnect a dropped client, same peer id, same session. */
    reconnect(id: string): void {
        this.clients.get(id)!.live = true;
        this.room.join(id);
    }

    step(): void {
        this.room.advance(this.stepMs);
        for (const client of this.clients.values()) {
            if (!client.live) continue;
            client.driver?.(client.session, this.room.now);
            client.session.tick();
        }
    }

    /** Step until `done` or `maxMs` of virtual time; returns whether `done` came true. */
    runUntil(done: () => boolean, maxMs: number): boolean {
        const until = this.room.now + maxMs;
        while (this.room.now < until) {
            if (done()) return true;
            this.step();
        }
        return done();
    }
}

/** The host's-eye tick (the furthest any live client has got). */
export function hostTick(rig: SyncRig): number {
    let tick = 0;
    for (const client of rig.clients.values()) {
        if (client.live) tick = Math.max(tick, client.session.current()?.tick ?? 0);
    }
    return tick;
}

export interface RandomChefTally {
    ia: number;
}

/**
 * A seeded button-masher: changes direction now and then, presses interact
 * at a cell in reach, starts and stops work. It plays nothing well — it is
 * there to put a steady, varied stream of every intent kind on the wire.
 * Stops pressing `quietTicks` before the service ends, so every press has
 * time to be acked while the host still frames.
 */
export function randomChef(seed: number, tally: RandomChefTally, quietTicks = 100): ChefDriver {
    const rng = mulberry32(seed);
    return session => {
        const state = session.current();
        const me = session.me;
        if (!state || me < 0 || state.phase === 'ended') return;
        if (state.tick >= state.clock.end - quietTicks) {
            session.move(0);
            return;
        }
        const roll = rng();
        if (roll < 0.03) {
            session.move(Math.floor(rng() * 9) as KitchenDir);
        } else if (roll < 0.05) {
            const target = cellNear(state, me, Math.floor(rng() * 3) - 1, Math.floor(rng() * 3) - 1);
            session.interact(target);
            tally.ia += 1;
        } else if (roll < 0.055) {
            session.work(rng() < 0.5 ? 1 : 0, cellNear(state, me, 0, -1));
        }
    };
}

/** The grid index `(dx, dy)` from chef `me`'s cell, clamped to the room. */
export function cellNear(state: KitchenState, me: number, dx: number, dy: number): number {
    const grid = gridOf(state);
    const chef = state.chefs[me];
    const U = 256;
    const x = Math.max(0, Math.min(grid.w - 1, Math.floor(chef.x / U) + dx));
    const y = Math.max(0, Math.min(grid.h - 1, Math.floor(chef.y / U) + dy));
    return y * grid.w + x;
}

/**
 * Walk up to the stations' row, then left along it pressing interact on the
 * cell above until the chef holds something (a stove's pot, a crate's
 * ingredient), one acked press at a time. Then stand still. For the "held item survives a drop" case.
 */
export function fetchSomething(): ChefDriver {
    let steps = 0;
    return session => {
        const state = session.current();
        const me = session.me;
        if (!state || me < 0 || state.phase === 'countdown') return;
        const chef = state.chefs[me];
        if (chef.held >= 0) {
            session.move(0);
            return;
        }
        steps += 1;
        if (steps < 40) {
            session.move(1);
            return;
        }
        session.move(7);
        // One press at a time: our view is an RTT behind, and a second press
        // before the first shows up would put down what the first picked up.
        if (steps % 12 === 0 && session.pending === 0) session.interact(cellNear(state, me, 0, -1));
    };
}

/** Every `ia` entry, by chef, in a chain of frames. */
export function iaCount(frames: readonly CkFramePayload[], chef: number): number {
    let n = 0;
    for (const frame of frames) {
        for (const input of frame.in) {
            if ('c' in input && input.c === chef && input.i.kind === 'ia') n += 1;
        }
    }
    return n;
}

// ─── the Zosma café (doc 75 §3.5) ───

/** A party peer's world id in the café rigs: `w-` and the party id. */
export const widOf = (peer: string): string => `w-${peer}`;

/** One `orderState` the fake relay was sent, and whether it took it. */
export interface CafeMoveRecord {
    from: string;
    order: string;
    st: CafeOrderState;
    taken: boolean;
}

/**
 * The relay's café, as far as the kitchen reads it (`apps/pmd-world`'s
 * `cafe.ts` and `cafe-orders.ts`): a head chef, a crew, an order book. It
 * keeps the rules the kitchen leans on: `orderState` from the crew only and
 * forward only, and a cancelled order simply missing from the next state.
 * Every client reads the same `cafe` at once; the relay's own latency is
 * not this spec's subject.
 */
export class FakeCafeRelay {
    cafe: CafeState;
    readonly moves: CafeMoveRecord[] = [];
    private nextId = 0;

    constructor(chef: string, cooks: readonly string[], menu: readonly string[]) {
        this.cafe = fakeCafeState({
            status: 'held',
            chef: { peer: chef, since: 0 },
            crew: [chef, ...cooks],
            settings: { name: "Spinda's Café", menu: [...menu], theme: 'classic', open: 1 },
        });
    }

    /** A visitor orders `dish`: the relay's id for it. */
    place(from: string, dish: string): string {
        const id = (++this.nextId).toString(36);
        this.cafe = { ...this.cafe, orders: [...this.cafe.orders, { id, from, dish, st: 'placed' }] };
        return id;
    }

    /** The visitor cancelled, or left the room: the order is gone from the next state. */
    cancel(id: string): void {
        this.cafe = { ...this.cafe, orders: this.cafe.orders.filter(order => order.id !== id) };
    }

    /** The café passes to `to`, who takes a crew seat; the outgoing head chef becomes a visitor (§2.3). */
    handOver(to: string): void {
        const from = this.cafe.chef?.peer;
        const crew = this.cafe.crew.filter(peer => peer !== from && peer !== to);
        this.cafe = { ...this.cafe, chef: { peer: to, since: 1 }, crew: [to, ...crew] };
    }

    /** A cook leaves the crew (or the room). */
    leaveCrew(peer: string): void {
        this.cafe = { ...this.cafe, crew: this.cafe.crew.filter(member => member !== peer) };
    }

    mark(from: string, order: string, st: Exclude<CafeOrderState, 'placed'>): boolean {
        const found = this.cafe.orders.find(o => o.id === order);
        const taken =
            this.cafe.crew.includes(from) &&
            found !== undefined &&
            CAFE_ORDER_STATES.indexOf(st) > CAFE_ORDER_STATES.indexOf(found.st);
        this.moves.push({ from, order, st, taken });
        if (taken) {
            this.cafe = { ...this.cafe, orders: this.cafe.orders.map(o => (o.id === order ? { ...o, st } : o)) };
        }
        return true;
    }

    stateOf(id: string): CafeOrderState | null {
        return this.cafe.orders.find(order => order.id === id)?.st ?? null;
    }
}

/**
 * Each client's `CafeKitchenDriver` (the app's own), stepped with the rig:
 * the kitchen host injects, the marker marks, over the lossy room.
 */
export function cafeKitchen(rig: SyncRig, relay: FakeCafeRelay): ChefDriver {
    const drivers = new Map<string, CafeKitchenDriver>();
    return session => {
        let driver = drivers.get(session.selfId);
        if (!driver) {
            const self = widOf(session.selfId);
            driver = new CafeKitchenDriver({
                cafe: () => relay.cafe,
                widOf,
                present: peer => rig.clients.get(peer)?.live ?? false,
                speciesOf: peer => `sp-${peer}`,
                mark: mark => relay.mark(self, mark.order, mark.st),
                clock: rig.room.clock,
            });
            drivers.set(session.selfId, driver);
        }
        driver.step(session);
    };
}

/** Every `guest` / `guestGone` host input in a chain of frames, in order. */
export function guestInputs(frames: readonly CkFramePayload[]): KitchenHostInput[] {
    return frames.flatMap(frame =>
        frame.in.flatMap(input =>
            'h' in input && (input.h.kind === 'guest' || input.h.kind === 'guestGone') ? [input.h] : [],
        ),
    );
}
