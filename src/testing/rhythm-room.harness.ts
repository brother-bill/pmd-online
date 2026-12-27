/**
 * A Stadium party on one fake timeline (doc 26 §10.6) — the multi-client
 * harness behind `rhythm-session.service.spec.ts` and
 * `rhythm-sync.service.spec.ts`.
 *
 * - `FakeTime` is the one true clock: every client's `RhythmClock.now()` is
 *   `time.now + offsetMs`, so clocks can be skewed by seconds while timers and
 *   message delivery stay deterministic.
 * - `FakeRhythmServerTime` is each client's `ServerClock`: the true server
 *   instant on the same fake time, plus that client's own sampling error, and
 *   its own trust flag. UNTRUSTED by default, so a spec that never touches it
 *   runs on clock samples exactly as before the server time base.
 * - `FakeRhythmRoom` delivers each message after a per-LINK latency (so the
 *   two legs of a clock exchange can be asymmetric) and through the real
 *   `parseRhythmMessage`, exactly as `PartySessionService` does. It can drop,
 *   duplicate or reorder on request.
 * - `FakeSyncedMusic` is the slice of `MusicService` a synchronized run uses,
 *   with an audio position that advances on the same fake time — and can be
 *   delayed, refused or stalled.
 */
import { EnvironmentInjector, createEnvironmentInjector, type Provider } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { vi } from 'vitest';

import { RhythmSessionService } from '../app/features/rhythm/services/rhythm-session.service';
import { RHYTHM_SERVER_TIME, type RhythmServerTime } from '../app/features/rhythm/services/rhythm-server-time';
import {
    RHYTHM_CLOCK,
    RHYTHM_TRANSPORT,
    type RhythmClock,
    type RhythmTransport,
    type RhythmTransportHandlers,
} from '../app/features/rhythm/services/rhythm-transport';
import type { SyncedHealth, SyncedPlayResult, SyncedPrepareResult } from '../app/core/services/music/music.service';
import { parseRhythmMessage } from '../app/features/multiplayer/lib/parse';
import type { RhythmMessage } from '../app/features/multiplayer/lib/rhythm-protocol';

export class FakeTime {
    now = 10_000;
    private seq = 0;
    private readonly timers = new Map<number, { at: number; order: number; fn: () => void }>();

    schedule(fn: () => void, ms: number): number {
        const id = ++this.seq;
        this.timers.set(id, { at: this.now + Math.max(0, ms), order: id, fn });
        return id;
    }

    cancel(id: unknown): void {
        this.timers.delete(id as number);
    }

    pending(): number {
        return this.timers.size;
    }

    /**
     * Move time forward by `ms`, firing every timer that falls due in order
     * and letting promises settle after each. `onFrame` runs every `frameMs`
     * — the stand-in for `requestAnimationFrame`.
     */
    async advance(ms: number, opts: { frameMs?: number; onFrame?: () => void } = {}): Promise<void> {
        const end = this.now + ms;
        const frameMs = opts.frameMs ?? 16;
        let nextFrame = opts.onFrame ? this.now + frameMs : Number.POSITIVE_INFINITY;
        for (;;) {
            const due = this.nextDue();
            const at = Math.min(due?.at ?? Number.POSITIVE_INFINITY, nextFrame);
            if (at > end) break;
            this.now = at;
            if (due && due.at === at) {
                this.timers.delete(due.id);
                due.fn();
            } else {
                nextFrame += frameMs;
                opts.onFrame?.();
            }
            await flushMicrotasks();
        }
        this.now = end;
        await flushMicrotasks();
    }

    private nextDue(): { id: number; at: number; fn: () => void } | null {
        let best: { id: number; at: number; order: number; fn: () => void } | null = null;
        for (const [id, timer] of this.timers) {
            if (!best || timer.at < best.at || (timer.at === best.at && timer.order < best.order)) {
                best = { id, ...timer };
            }
        }
        return best;
    }
}

/** Promise continuations only — cheap enough to run after every fake event. */
export async function flushMicrotasks(): Promise<void> {
    for (let i = 0; i < 20; i++) await Promise.resolve();
}

/** A real macrotask turn, for work that leaves the microtask queue (WebCrypto). */
export async function flushMacrotask(): Promise<void> {
    await new Promise<void>(resolve => setTimeout(resolve, 0));
    await flushMicrotasks();
}

/** The true server's epoch ms at `FakeTime.now === 0`. */
export const SERVER_EPOCH_MS = 1_790_000_000_000;

/**
 * One client's `ServerClock` on fake time. `errorMs` is how far its last sync
 * landed from the true server instant (±RTT/2 in life); `resync()` moves it,
 * which steps `nowMs()` exactly as a real re-sync does.
 */
export class FakeRhythmServerTime implements RhythmServerTime {
    errorMs = 0;
    isTrusted = false;
    /** `ensureSynced()` calls, for asserting discovery asks for a sync. */
    syncRequests = 0;

    constructor(private readonly time: FakeTime) {}

    nowMs(): number {
        return SERVER_EPOCH_MS + this.time.now + this.errorMs;
    }

    trusted(): boolean {
        return this.isTrusted;
    }

    ensureSynced(): Promise<boolean> {
        this.syncRequests++;
        return Promise.resolve(this.isTrusted);
    }

    /** A re-sync: a new sample, with a new error. */
    resync(errorMs: number): void {
        this.errorMs = errorMs;
    }
}

export interface RoomClient {
    readonly id: string;
    readonly transport: RhythmTransport;
    readonly clock: RhythmClock;
    readonly server: FakeRhythmServerTime;
    /** Every message this client put on the wire, in order, stamped with the true time it went. */
    readonly sent: { message: RhythmMessage; target?: string; atMs: number }[];
    connected: boolean;
    handlers: RhythmTransportHandlers | null;
    offsetMs: number;
}

export class FakeRhythmRoom {
    readonly clients = new Map<string, RoomClient>();
    /** One-way delay from → to, ms (per message). Default 20 both ways. */
    latency: (from: string, to: string, message: RhythmMessage) => number = () => 20;
    /** Return true to drop a delivery. */
    drop: (message: RhythmMessage, from: string, to: string) => boolean = () => false;
    /** Deliver every message twice (the second copy 1ms later). */
    duplicate = false;

    constructor(readonly time: FakeTime) {}

    /** A client in the party room, with its clock `offsetMs` from true time. */
    join(id: string, offsetMs = 0): RoomClient {
        let n = 0;
        const time = this.time;
        const client: RoomClient = {
            id,
            sent: [],
            connected: true,
            handlers: null,
            offsetMs,
            server: new FakeRhythmServerTime(time),
            clock: {
                now: () => time.now + client.offsetMs,
                setTimeout: (fn, ms) => time.schedule(fn, ms),
                clearTimeout: handle => time.cancel(handle),
                id: () => `${id}-${++n}`,
            },
            transport: {
                selfId: id,
                active: () => client.connected,
                peers: () => [...this.clients.values()].filter(c => c !== client && c.connected && client.connected).map(c => c.id),
                displayName: peerId => (this.clients.has(peerId) ? `Name ${peerId}` : null),
                send: (message, target) => this.send(client, message, target),
                attach: handlers => {
                    client.handlers = handlers;
                    return () => {
                        if (client.handlers === handlers) client.handlers = null;
                    };
                },
            },
        };
        for (const other of this.clients.values()) {
            if (other.connected) other.handlers?.peerJoin(id);
        }
        this.clients.set(id, client);
        return client;
    }

    /** `id` drops out of the party: everyone else sees it leave; it sees the room go. */
    disconnect(id: string): void {
        const client = this.clients.get(id);
        if (!client || !client.connected) return;
        client.connected = false;
        for (const other of this.clients.values()) {
            if (other !== client && other.connected) other.handlers?.peerLeave(id);
        }
        client.handlers?.sessionLeave();
    }

    /** Deliver a raw payload as if `from` had sent it — for forged/malformed traffic. */
    inject(from: string, to: string, raw: unknown, delayMs = 0): void {
        this.time.schedule(() => {
            const target = this.clients.get(to);
            const parsed = parseRhythmMessage(JSON.parse(JSON.stringify(raw)));
            if (target?.connected && parsed) target.handlers?.message(parsed, from);
        }, delayMs);
    }

    private send(from: RoomClient, message: RhythmMessage, target?: string): void {
        if (!from.connected) return;
        from.sent.push({ message, target, atMs: this.time.now });
        const wire = JSON.stringify(message);
        for (const to of this.clients.values()) {
            if (to === from || !to.connected) continue;
            if (target !== undefined && target !== to.id) continue;
            if (this.drop(message, from.id, to.id)) continue;
            const deliver = () => {
                if (!to.connected || !from.connected) return;
                const parsed = parseRhythmMessage(JSON.parse(wire));
                if (parsed) to.handlers?.message(parsed, from.id);
            };
            const delay = this.latency(from.id, to.id, message);
            this.time.schedule(deliver, delay);
            if (this.duplicate) this.time.schedule(deliver, delay + 1);
        }
    }
}

/**
 * The slice of `MusicService` a synchronized run drives, on fake time. The
 * audio position advances with `time.now` at `rate`; `stall()` freezes it
 * (health `buffering`), `refuseNextPlay` makes the next start/seek `blocked`.
 */
export class FakeSyncedMusic {
    track: string | null;
    paused = true;
    rate = 1;
    synced = false;
    stalled = false;
    prepareDelayMs = 0;
    metadataDelayMs = 0;
    refuseNextPlay: 'blocked' | 'failed' | null = null;
    private op = 0;
    private basePos = 0;
    private baseAt = 0;
    readonly seeks: number[] = [];
    readonly stop = vi.fn(async () => {
        this.op++;
        this.synced = false;
        this.track = null;
        this.paused = true;
    });
    readonly play = vi.fn(async (track: string) => {
        if (this.track === track && !this.paused) return 'playing' as const;
        this.op++;
        this.synced = false;
        this.track = track;
        this.setPosition(0);
        this.paused = false;
        return 'playing' as const;
    });

    constructor(
        private readonly time: FakeTime,
        /** The club's ambience, already looping on the chart's own track. */
        ambience: string | null,
    ) {
        this.track = ambience;
        if (ambience) {
            this.paused = false;
            this.setPosition(37_000);
        }
    }

    current(): string | null {
        return this.track;
    }

    /** The element's position, ms — what a test reads as "where the audio is". */
    audioMs(): number {
        if (this.paused || this.stalled) return this.basePos;
        return this.basePos + (this.time.now - this.baseAt) * this.rate;
    }

    positionMs(): number | null {
        return this.track === null || this.paused ? null : this.audioMs();
    }

    prepareSynced(_track: string): Promise<SyncedPrepareResult> {
        const op = this.op;
        return new Promise(resolve =>
            this.time.schedule(() => resolve(op === this.op ? 'ready' : 'superseded'), this.prepareDelayMs),
        );
    }

    startSynced(track: string, positionMs: () => number): Promise<SyncedPlayResult> {
        const op = ++this.op;
        this.track = track;
        this.synced = true;
        this.rate = 1;
        return this.seekAndPlay(op, positionMs);
    }

    seekSynced(positionMs: () => number): Promise<SyncedPlayResult> {
        if (!this.synced) return Promise.resolve('failed');
        return this.seekAndPlay(++this.op, positionMs);
    }

    setSyncedRate(rate: number): void {
        if (!this.synced) return;
        this.setPosition(this.audioMs());
        this.rate = rate;
    }

    syncedHealth(): SyncedHealth | null {
        if (!this.synced) return null;
        if (this.paused) return 'paused';
        return this.stalled ? 'buffering' : 'playing';
    }

    releaseSynced(): void {
        this.op++;
        this.synced = false;
        this.rate = 1;
    }

    /** The page went to the background: `AudioGraphService` paused the element, and leaves its start to the run. */
    pausedByPage(): void {
        this.setPosition(this.audioMs());
        this.paused = true;
    }

    /** The stream runs dry: position frozen until `resume()`. */
    stall(): void {
        this.setPosition(this.audioMs());
        this.stalled = true;
    }

    resume(): void {
        this.stalled = false;
        this.baseAt = this.time.now;
    }

    private seekAndPlay(op: number, positionMs: () => number): Promise<SyncedPlayResult> {
        return new Promise(resolve =>
            this.time.schedule(() => {
                if (op !== this.op) {
                    resolve('superseded');
                    return;
                }
                const position = Math.max(0, positionMs());
                this.seeks.push(position);
                this.setPosition(position);
                const refusal = this.refuseNextPlay;
                if (refusal && this.paused) {
                    this.refuseNextPlay = null;
                    resolve(refusal);
                    return;
                }
                if (refusal) {
                    // A refusal only bites on a PAUSED element; a playing one
                    // was already allowed.
                    this.refuseNextPlay = null;
                }
                this.paused = false;
                this.stalled = false;
                resolve('playing');
            }, this.metadataDelayMs),
        );
    }

    private setPosition(ms: number): void {
        this.basePos = ms;
        this.baseAt = this.time.now;
    }
}

/** A child injector per client, so several sessions share one TestBed. */
export function clientInjector(client: RoomClient, providers: Provider[] = []): EnvironmentInjector {
    return createEnvironmentInjector(
        [
            { provide: RHYTHM_TRANSPORT, useValue: client.transport },
            { provide: RHYTHM_CLOCK, useValue: client.clock },
            { provide: RHYTHM_SERVER_TIME, useValue: client.server },
            RhythmSessionService,
            ...providers,
        ],
        TestBed.inject(EnvironmentInjector),
    );
}
