import { InjectionToken, Injector, inject } from '@angular/core';

import type { RhythmMessage } from '../../../shared/lib/multiplayer/rhythm-protocol';
import { PartySessionService } from '../party/party-session.service';

/**
 * The Stadium's transport seam (doc 26 §10.6).
 *
 * `RhythmSessionService` speaks to exactly this, so the multi-client spec can
 * run several sessions over one fake room with its own latencies, and the
 * party service stays the one owner of the wire. Messages arrive TYPED —
 * `PartySessionService` has already put them through `parseRhythmMessage` —
 * and `from` is always the transport's sender, never a payload claim.
 */
export interface RhythmTransportHandlers {
    message(message: RhythmMessage, from: string): void;
    peerJoin(peerId: string): void;
    peerLeave(peerId: string): void;
    /** The party room itself went away. */
    sessionLeave(): void;
}

export interface RhythmTransport {
    readonly selfId: string;
    /** A party room is up — the only condition under which a run is shared. */
    active(): boolean;
    /** Peers connected right now (not including us). */
    peers(): readonly string[];
    /** Party display name for a peer, from its presence — never from a Stadium payload. */
    displayName(peerId: string): string | null;
    /** Broadcast, or targeted when `target` is given. Fire-and-forget. */
    send(message: RhythmMessage, target?: string): void;
    /** Take the party's Stadium slots. Returns the release. */
    attach(handlers: RhythmTransportHandlers): () => void;
}

/**
 * The session's sense of time: a MONOTONIC clock (never `Date.now()` — a
 * wall clock steps when the OS syncs, and a step mid-song is a jump in the
 * timeline), the timers it schedules on, and the one source of fresh run ids.
 * Injected so the spec can put every client on one fake timeline.
 */
export interface RhythmClock {
    now(): number;
    setTimeout(fn: () => void, ms: number): unknown;
    clearTimeout(handle: unknown): void;
    /** A fresh, unguessable run / request id. */
    id(): string;
}

export const RHYTHM_CLOCK = new InjectionToken<RhythmClock>('RHYTHM_CLOCK', {
    providedIn: 'root',
    factory: () => ({
        now: () => (typeof performance !== 'undefined' ? performance.now() : Date.now()),
        setTimeout: (fn, ms) => setTimeout(fn, ms),
        clearTimeout: handle => clearTimeout(handle as ReturnType<typeof setTimeout>),
        id: () =>
            typeof crypto !== 'undefined' && 'randomUUID' in crypto
                ? crypto.randomUUID()
                : `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 10)}`,
    }),
});

/**
 * The party room as a Stadium transport.
 *
 * `PartySessionService` is resolved LAZILY, on the first call that needs it:
 * `RhythmService` is injected by every spec that plays a solo run, and those
 * must not have to stand up the whole party service to do it.
 */
export const RHYTHM_TRANSPORT = new InjectionToken<RhythmTransport>('RHYTHM_TRANSPORT', {
    providedIn: 'root',
    factory: () => {
        const injector = inject(Injector);
        let party: PartySessionService | null = null;
        const get = (): PartySessionService => (party ??= injector.get(PartySessionService));
        return {
            get selfId() {
                return get().selfId;
            },
            active: () => get().isActive(),
            peers: () => get().peers().map(peer => peer.peerId),
            displayName: peerId => get().peers().find(peer => peer.peerId === peerId)?.name ?? null,
            send: (message, target) => get().sendRhythm(message, target),
            attach: handlers => {
                const session = get();
                const onMessage = (message: RhythmMessage, from: string) => handlers.message(message, from);
                const onJoin = (peerId: string) => handlers.peerJoin(peerId);
                const onLeave = (peerId: string) => handlers.peerLeave(peerId);
                const onSessionLeave = () => handlers.sessionLeave();
                session.onRhythmMessage = onMessage;
                session.onRhythmPeerJoin = onJoin;
                session.onRhythmPeerLeave = onLeave;
                session.onRhythmSessionLeave = onSessionLeave;
                return () => {
                    // Identity-checked: a newer attach owns the slots now.
                    if (session.onRhythmMessage === onMessage) session.onRhythmMessage = undefined;
                    if (session.onRhythmPeerJoin === onJoin) session.onRhythmPeerJoin = undefined;
                    if (session.onRhythmPeerLeave === onLeave) session.onRhythmPeerLeave = undefined;
                    if (session.onRhythmSessionLeave === onSessionLeave) session.onRhythmSessionLeave = undefined;
                };
            },
        };
    },
});
