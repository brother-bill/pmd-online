import { InjectionToken, Injector, inject } from '@angular/core';

import type { RhythmMessage } from '../../../shared/lib/multiplayer/rhythm-protocol';
import { ChatService } from '../chat/chat.service';
import { PartySessionService } from '../party/party-session.service';

/**
 * The Stadium's transport seam (doc 26 §10.6).
 *
 * `RhythmSessionService` speaks to exactly this, so the multi-client spec can
 * run several sessions over one fake room with its own latencies, and the
 * party service stays the one owner of the wire. Messages arrive TYPED —
 * `PartySessionService` has already put them through `parseRhythmMessage` —
 * and `from` is always the transport's sender, never a payload claim.
 *
 * "The room" is one room to the session even where the wire is two: the
 * party room and the Zosma world's `club` room (`RHYTHM_TRANSPORT`).
 */
export interface RhythmTransportHandlers {
    message(message: RhythmMessage, from: string): void;
    peerJoin(peerId: string): void;
    peerLeave(peerId: string): void;
    /** Every room we shared runs through went away. */
    sessionLeave(): void;
}

export interface RhythmTransport {
    readonly selfId: string;
    /** A party room or a world is up — the only condition under which a run is shared. */
    active(): boolean;
    /** Peers connected right now (not including us). */
    peers(): readonly string[];
    /** Display name for a peer, from its presence — never from a Stadium payload. */
    displayName(peerId: string): string | null;
    /** Broadcast, or targeted when `target` is given. Fire-and-forget. */
    send(message: RhythmMessage, target?: string): void;
    /** Take the rooms' Stadium slots. Returns the release. */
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
 * The slice of `PartySessionService` the Stadium rides: both rooms' Stadium
 * slots and senders, and what tells a party-mate from a stranger. Its own
 * type so `rhythm-transport.spec.ts` can stand up a fake party and a fake
 * world without the whole service.
 */
export interface RhythmRooms {
    /** Our PARTY peer id. */
    readonly selfId: string;
    hasCompany(): boolean;
    isActive(): boolean;
    inWorld(): boolean;
    worldSelfId(): string | null;
    peers(): readonly { peerId: string; name: string; wid?: string }[];
    worldRhythmPeers(): readonly string[] | null;
    worldPeerName(worldPeerId: string): string | null;
    sendRhythm(message: RhythmMessage, target?: string): void;
    sendWorldRhythm(message: RhythmMessage, target?: string): void;
    onRhythmMessage?: (message: RhythmMessage, fromPeerId: string) => void;
    onRhythmPeerJoin?: (peerId: string) => void;
    onRhythmPeerLeave?: (peerId: string) => void;
    onRhythmSessionLeave?: () => void;
    onWorldRhythmMessage?: (message: RhythmMessage, fromWorldPeerId: string) => void;
    onWorldRhythmPeerJoin?: (worldPeerId: string) => void;
    onWorldRhythmPeerLeave?: (worldPeerId: string) => void;
    onWorldRhythmSessionLeave?: () => void;
}

/** How to reach one canonical id: its party-room id (if a mate) and whether the world carries it. */
interface Route {
    partyId: string | null;
    world: boolean;
}

/** Who is in the Stadium with us right now, in one id space. */
interface Roster {
    self: string;
    /** We stand in a world's `club` room: broadcasts go there too. */
    inClub: boolean;
    /** Canonical id → its route; every peer we would play with. */
    routes: Map<string, Route>;
    /** Party id → canonical id, ourselves included. */
    fromParty: Map<string, string>;
}

/** A room that has just gone, and must not count while the rooms finish tearing down. */
type Gone = 'party' | 'world' | null;

/**
 * Both rooms as one Stadium transport (doc 26 §10.6, doc 50 §7.1).
 *
 * **One canonical id per person.** `electHost` compares ids, so every client
 * has to name everyone the same way or two of them elect two coordinators.
 * While we stand in a world's `club` room, everyone there goes by their WORLD
 * id — ourselves (`selfId`) and a party-mate there too (their presence `wid`),
 * whose party-room copies of Stadium messages are dropped so the world copy
 * wins. A party-mate who is not there keeps their party id, and so do we
 * outside a world. The one id inside a payload, `authority.coordinatorId`,
 * is rewritten into the party room's id space on the way out and back on the
 * way in, so a party-only mate reads a coordinator by the id it hears from.
 *
 * Still mixed, and accepted: a member who is NOT in the world (or in another
 * world) names the rest of the party by party ids while they name each other
 * by world ids, and cannot hear the strangers at all. Such a room may elect
 * two coordinators and play two runs; the session already steps down on a
 * split generation, and a shared server-time base (ticket 4) puts both runs
 * on one timeline.
 *
 * A stranger the player has muted (doc 50 §10.3, mute & hide) is neither a
 * peer nor heard; a party-mate never is muted here, as in `visibleTownPeers`.
 *
 * Peer joins and leaves are a DIFF of that roster, taken on every event from
 * either room, so a mate whose `wid` lands, a world that drops while the
 * party stays, or a party that goes while the world stays each read as the
 * ids that really left and arrived — never one person twice.
 */
export function createRhythmTransport(rooms: () => RhythmRooms, isMuted: (name: string) => boolean): RhythmTransport {
    const roster = (gone: Gone = null): Roster => {
        const r = rooms();
        const club = gone === 'world' ? null : r.worldRhythmPeers();
        const worldSelf = club ? r.worldSelfId() : null;
        const here = new Set(worldSelf !== null ? (club ?? []) : []);
        const self = worldSelf ?? r.selfId;
        const routes = new Map<string, Route>();
        const fromParty = new Map<string, string>([[r.selfId, self]]);
        const mates = gone === 'party' ? [] : r.peers();
        const mateWids = new Set<string>();
        for (const mate of mates) {
            const viaWorld = !!mate.wid && here.has(mate.wid);
            const id = viaWorld ? mate.wid! : mate.peerId;
            if (viaWorld) mateWids.add(id);
            fromParty.set(mate.peerId, id);
            routes.set(id, { partyId: mate.peerId, world: viaWorld });
        }
        for (const id of here) {
            if (mateWids.has(id) || id === self) continue;
            const name = r.worldPeerName(id);
            if (name !== null && isMuted(name)) continue;
            routes.set(id, { partyId: null, world: true });
        }
        return { self, inClub: worldSelf !== null, routes, fromParty };
    };

    /** The coordinator id a payload names, mapped from one id space into the other. */
    const withCoordinator = (message: RhythmMessage, map: (id: string) => string): RhythmMessage => {
        if (message.kind !== 'state' && message.kind !== 'end') return message;
        const coordinatorId = map(message.authority.coordinatorId);
        if (coordinatorId === message.authority.coordinatorId) return message;
        return { ...message, authority: { ...message.authority, coordinatorId } };
    };
    const toParty = (message: RhythmMessage, now: Roster): RhythmMessage =>
        withCoordinator(message, id =>
            id === now.self ? rooms().selfId : (now.routes.get(id)?.partyId ?? id),
        );
    const fromPartyRoom = (message: RhythmMessage, now: Roster): RhythmMessage =>
        withCoordinator(message, id => now.fromParty.get(id) ?? id);

    return {
        get selfId() {
            return roster().self;
        },
        active: () => rooms().hasCompany(),
        peers: () => [...roster().routes.keys()],
        displayName: peerId => {
            const r = rooms();
            const mate = r.peers().find(peer => peer.peerId === peerId || (!!peer.wid && peer.wid === peerId));
            return mate?.name ?? r.worldPeerName(peerId);
        },
        send: (message, target) => {
            const r = rooms();
            const now = roster();
            if (target === undefined) {
                r.sendRhythm(toParty(message, now));
                if (now.inClub) r.sendWorldRhythm(message);
                return;
            }
            const route = now.routes.get(target);
            if (route?.world) r.sendWorldRhythm(message, target);
            // A party peer whose presence has not landed yet has no route,
            // but did speak to us, over the party room.
            else r.sendRhythm(toParty(message, now), route?.partyId ?? target);
        },
        attach: handlers => {
            const r = rooms();
            let known = new Set(roster().routes.keys());
            /** Announce the difference between who we knew and who is here. */
            const reconcile = (gone: Gone = null): Roster => {
                const now = roster(gone);
                const before = known;
                known = new Set(now.routes.keys());
                for (const id of before) if (!known.has(id)) handlers.peerLeave(id);
                for (const id of known) if (!before.has(id)) handlers.peerJoin(id);
                return now;
            };
            /** One room went. With the other still up only its peers leave; with neither, the session does. */
            const roomGone = (gone: 'party' | 'world', otherUp: boolean): void => {
                if (otherUp) {
                    reconcile(gone);
                    return;
                }
                known = new Set(roster(gone).routes.keys());
                handlers.sessionLeave();
            };

            const slots: Pick<
                RhythmRooms,
                | 'onRhythmMessage' | 'onRhythmPeerJoin' | 'onRhythmPeerLeave' | 'onRhythmSessionLeave'
                | 'onWorldRhythmMessage' | 'onWorldRhythmPeerJoin' | 'onWorldRhythmPeerLeave' | 'onWorldRhythmSessionLeave'
            > = {
                onRhythmMessage: (message, from) => {
                    const now = reconcile();
                    // A mate the world carries goes by their world id, and
                    // that copy wins: this one is the duplicate.
                    const id = now.fromParty.get(from);
                    if (id !== undefined && id !== from) return;
                    handlers.message(fromPartyRoom(message, now), from);
                },
                onRhythmPeerJoin: () => void reconcile(),
                onRhythmPeerLeave: () => void reconcile(),
                onRhythmSessionLeave: () => roomGone('party', rooms().inWorld()),
                onWorldRhythmMessage: (message, from) => {
                    const now = reconcile();
                    // Muted, or not on the floor with us: not heard.
                    if (!now.routes.get(from)?.world) return;
                    handlers.message(message, from);
                },
                onWorldRhythmPeerJoin: () => void reconcile(),
                onWorldRhythmPeerLeave: () => void reconcile(),
                onWorldRhythmSessionLeave: () => roomGone('world', rooms().isActive()),
            };
            Object.assign(r, slots);
            return () => {
                // Identity-checked: a newer attach owns the slots now.
                for (const [key, slot] of Object.entries(slots) as [keyof typeof slots, unknown][]) {
                    if (r[key] === slot) r[key] = undefined;
                }
            };
        },
    };
}

/**
 * The party room and the world's Stadium floor as one transport — see
 * `createRhythmTransport`.
 *
 * `PartySessionService` is resolved LAZILY, on the first call that needs it:
 * `RhythmService` is injected by every spec that plays a solo run, and those
 * must not have to stand up the whole party service to do it. The mute list
 * is read the same way, and only when a stranger is in the room:
 * `ChatService` injects the party service, so an eager read would be a cycle.
 */
export const RHYTHM_TRANSPORT = new InjectionToken<RhythmTransport>('RHYTHM_TRANSPORT', {
    providedIn: 'root',
    factory: () => {
        const injector = inject(Injector);
        let party: PartySessionService | null = null;
        let chat: ChatService | null = null;
        return createRhythmTransport(
            () => (party ??= injector.get(PartySessionService)),
            name => (chat ??= injector.get(ChatService)).isMuted(name),
        );
    },
});
