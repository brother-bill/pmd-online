import { Injectable, computed, inject, signal } from '@angular/core';
import type { Mission } from '@singularity/pmd-contracts';
import { joinRoom, selfId } from 'trystero';
import type { Room } from 'trystero';
import { SaveService } from '../save/save.service';
import { rankForRp } from '../../../shared/lib/dungeon/progression';
import { generateShareCode } from './share-code';
import type { FloorEvent, IntentEnvelope } from '../../../shared/lib/multiplayer/protocol';
import type { FloorSimState } from '../../../shared/lib/multiplayer/floor-state';
import type { ChatPayload } from '../../../shared/lib/chat/chat-protocol';

/**
 * Where a peer's x/y live: 'dungeon' positions are grid tiles on `floor`,
 * 'hub' and 'plot' positions are scene pixels. Missing (older payloads)
 * reads as 'dungeon' to keep floor-ghost behavior.
 */
export type PresenceLocation = 'hub' | 'dungeon' | 'plot';

export interface PeerPresence {
    peerId: string;
    name: string;
    species: string;
    badge: string;
    location?: PresenceLocation;
    /**
     * Which plot this peer is standing on (doc 22 §6.1) — the OWNER's peer
     * id, so a player at home reports their own `selfId` and a visitor
     * reports whose home they walked into. Async and model visits use the
     * `async:<userId>` / `model:<id>` forms so a rendered copy never
     * collides with a live plot.
     *
     * Absent or '' means "not on a plot"; every plot-side filter treats it
     * that way, which is what keeps older peers from ghosting into a house
     * they were never in.
     */
    homeOwner?: string;
    floor: number;
    hp: number;
    maxHp: number;
    x: number;
    y: number;
    /** 8-way facing (Direction8) so ghosts mirror the real rotation. */
    dir?: string;
    /** 1 while the peer is actively walking — drives the ghost walk anim. */
    mv?: number;
    /** 1 while the peer is watching a scripted cutscene (0 otherwise). */
    inCutscene?: number;
    /** 1 while the peer is standing on the stairs waiting for the party —
     *  they're done with the floor, so mirrors drop off the combat grid. */
    atStairs?: number;
    /** Leader level — remote-peer grid mirrors derive plausible stats from it. */
    level?: number;
    /** Active status conditions, comma-joined StatusType names ('' = none).
     *  Owner-authoritative (doc 10 §2.1 bucket 2): mirrors + ghost glyphs
     *  read it so every screen shows a teammate's burn/sleep/poison. */
    st?: string;
    /** Non-neutral PMD stat stages, 'key:value' comma-joined ('' = none) —
     *  the host resolves enemy hits against the mirror's REAL stages. */
    stg?: string;
    /**
     * Live combat stats (2026-07-27). Owner-authoritative like hp/statuses:
     * the host resolves enemy attacks against our mirror, so the mirror must
     * carry the numbers we ACTUALLY fight with — species base stats at our
     * level miss vitamins, held bands, IQ boosts and mega formes entirely.
     * Absent on older peers: the mirror keeps its level-derived estimate.
     */
    atk?: number;
    def?: number;
    spa?: number;
    spd?: number;
    /** Mega forme suffix while mega-evolved ('' / absent = base forme). */
    mega?: string;
    /**
     * 1 while this peer has ALREADY claimed the live weekly raid's legendary.
     * Drives raid reward priority (pickRaidRecruit): every client needs the
     * same claimed/unclaimed picture to agree on who takes the prize home,
     * and there is no server to ask. Absent (older peers) reads as unclaimed,
     * which is the generous direction — worst case an extra candidate.
     */
    rc?: number;
    /**
     * Fishing pose (doc 27, T3): 0/absent = not fishing, 1 = line in the
     * water (cast/wait/reel), 2 = splash (bite or landing). Purely cosmetic
     * — party ghosts show the pose; nothing a peer asserts here writes any
     * local state (MP-1). Absent on older peers reads as not fishing.
     */
    fs?: number;
    lastSeen: number;
}

interface PresencePayload {
    [key: string]: string | number;
    name: string;
    species: string;
    badge: string;
    location: PresenceLocation;
    /** Whose plot this peer is on ('' = none) — see PeerPresence.homeOwner. */
    homeOwner: string;
    floor: number;
    hp: number;
    maxHp: number;
    x: number;
    y: number;
    /** 8-way facing (Direction8) so ghosts mirror the real player's rotation. */
    dir: string;
    /** 1 while the peer is actively walking — drives the ghost walk anim. */
    mv: number;
    inCutscene: number;
    /** 1 while the peer waits on the stairs (done with the floor). */
    atStairs: number;
    /** Leader level — remote-peer grid mirrors derive plausible stats from it. */
    level: number;
    /** Active statuses (comma-joined StatusType names, '' = none). */
    st: string;
    /** Non-neutral stat stages ('key:value' comma-joined, '' = none). */
    stg: string;
    /** Live combat stats — the host's mirror fights with these (see PeerPresence). */
    atk: number;
    def: number;
    spa: number;
    spd: number;
    /** Mega forme suffix while mega-evolved ('' = base forme). */
    mega: string;
    /** 1 = already claimed this week's raid legendary (see PeerPresence). */
    rc: number;
    /** Fishing pose: 0 none, 1 line in the water, 2 splash (see PeerPresence). */
    fs: number;
}

// Plain JSON on the wire; cast at the transport boundary like intents/events
interface RunStartPayload {
    dungeonId: string;
    runSeed: number;
    /** Resume floor — followers must land where the resumer parked (doc 05 §4). */
    floor?: number;
    /** The run starter's accepted missions here — the party's shared missions. */
    missions?: Mission[];
    /**
     * Raid runs only: the ISO week the STARTER resolved. A follower whose own
     * resolution disagrees (offline fallback, skewed clock) must sit out —
     * same seed + different boss is a split-brain fight.
     */
    raidWeekKey?: string;
}

/** Stair vote messages (doc 10 §3): which floor's stairs opened the window. */
interface StairsVotePayload {
    [key: string]: number;
    floor: number;
}

const APP_ID = 'pmd-online';
// Up to 8 players per session including self. Trystero is a full WebRTC
// mesh, so connection count grows quadratically — 8 is the practical top.
const MAX_PEERS = 7;
const PRESENCE_INTERVAL_MS = 3000;

/**
 * Trystero party session (design doc 10 §2): serverless WebRTC rooms keyed
 * by a short share code. This layer covers create/join, presence, position
 * broadcast, and shared-seed run starts; floor-host arbitration and the
 * room combat lock build on top of it.
 */
@Injectable({ providedIn: 'root' })
export class PartySessionService {
    private readonly save = inject(SaveService);

    private room: Room | null = null;
    private sendPresenceAction?: (payload: PresencePayload) => void;
    private sendRunStartAction?: (payload: RunStartPayload) => void;
    private heartbeat?: ReturnType<typeof setInterval>;
    private localStatus: PresencePayload = {
        name: 'Rescue Team',
        species: 'Unknown',
        badge: '⚪',
        location: 'hub',
        homeOwner: '',
        floor: 0,
        hp: 0,
        maxHp: 0,
        x: 0,
        y: 0,
        dir: 'down',
        mv: 0,
        inCutscene: 0,
        atStairs: 0,
        level: 1,
        st: '',
        stg: '',
        atk: 0,
        def: 0,
        spa: 0,
        spd: 0,
        mega: '',
        rc: 0,
        fs: 0,
    };

    private readonly _shareCode = signal<string | null>(null);
    private readonly _peers = signal<ReadonlyMap<string, PeerPresence>>(new Map());
    private readonly _unavailable = signal(false);

    readonly shareCode = this._shareCode.asReadonly();
    readonly isActive = computed(() => this._shareCode() !== null);
    /** Signaling infra unreachable → MP degrades gracefully (doc 10 §4). */
    readonly unavailable = this._unavailable.asReadonly();
    readonly peers = computed(() => [...this._peers().values()]);
    readonly selfId = selfId;

    /** Hub registers this to react to a party member starting a run. */
    onRunStart?: (payload: RunStartPayload) => void;
    /** Floor host handler: validate incoming intents (doc 10 §2). */
    onFloorIntent?: (envelope: IntentEnvelope) => void;
    /** Everyone applies ordered floor events through the pure reducer. */
    onFloorEvent?: (event: FloorEvent) => void;
    /** Host answers snapshot requests (seq-gap / desync resync, doc 10 §4). */
    onSnapshotRequest?: (fromPeerId: string) => void;
    /** Requester applies the host's authoritative snapshot. */
    onSnapshot?: (state: FloorSimState) => void;
    /** A party member stepped on stairs — the 30s wait window opened (doc 10 §3). */
    onStairsVote?: (payload: StairsVotePayload, fromPeerId: string) => void;
    /** A party member reached the stairs during the window. */
    onStairsReady?: (payload: StairsVotePayload, fromPeerId: string) => void;
    /** A party member flourished a move in the hub — animate their ghost. */
    onEmote?: (moveName: string, fromPeerId: string) => void;
    /**
     * An owner sent us their house to walk through (doc 22 §6.1). The
     * payload is UNTRUSTED: it goes through `sanitizeHomeSnapshot` before
     * anything draws it, and it never reaches a save (MP-1).
     */
    onHomeSnap?: (payload: unknown, fromPeerId: string) => void;
    /** A party member sent chat (doc 23) — ChatService validates + logs it. */
    onChat?: (payload: ChatPayload, fromPeerId: string) => void;

    private sendIntentAction?: (payload: IntentEnvelope) => void;
    private sendEventAction?: (payload: FloorEvent) => void;
    private sendStairsVoteAction?: (payload: StairsVotePayload) => void;
    private sendStairsReadyAction?: (payload: StairsVotePayload) => void;
    private sendSnapshotRequestAction?: (payload: { floor: number }) => void;
    private sendSnapshotAction?: (payload: FloorSimState, to: string) => void;
    private sendEmoteAction?: (payload: { move: string }) => void;
    private sendHomeSnapAction?: (payload: unknown, to: string) => void;
    private sendChatAction?: (payload: ChatPayload) => void;

    createParty(): string | null {
        const code = generateShareCode();
        return this.joinParty(code) ? code : null;
    }

    joinParty(code: string): boolean {
        this.leaveParty();
        try {
            this.room = joinRoom({ appId: APP_ID }, `party-${code}`);
        } catch {
            this._unavailable.set(true);
            return false;
        }

        const presence = this.room.makeAction<PresencePayload>('presence');
        const runStart = this.room.makeAction('runStart');
        this.sendPresenceAction = payload => void presence.send(payload);
        this.sendRunStartAction = payload => void runStart.send(payload as never);

        presence.onMessage = (payload, context) => {
            const next = new Map(this._peers());
            next.set(context.peerId, { ...payload, peerId: context.peerId, lastSeen: Date.now() });
            this._peers.set(next);
        };

        runStart.onMessage = payload => {
            this.onRunStart?.(payload as unknown as RunStartPayload);
        };

        // Floor-host arbitration channels (doc 10 §2): intents up, events down.
        // Envelopes are plain JSON; cast at this one transport boundary.
        const intents = this.room.makeAction('intent');
        const events = this.room.makeAction('event');
        this.sendIntentAction = payload => void intents.send(payload as never);
        this.sendEventAction = payload => void events.send(payload as never);
        intents.onMessage = payload => this.onFloorIntent?.(payload as unknown as IntentEnvelope);
        events.onMessage = payload => this.onFloorEvent?.(payload as unknown as FloorEvent);

        // Stair vote (doc 10 §3): stepping stairs opens a wait-for-party window
        const stairsVote = this.room.makeAction<StairsVotePayload>('stairsVote');
        const stairsReady = this.room.makeAction<StairsVotePayload>('stairsRdy');
        this.sendStairsVoteAction = payload => void stairsVote.send(payload);
        this.sendStairsReadyAction = payload => void stairsReady.send(payload);
        stairsVote.onMessage = (payload, context) =>
            this.onStairsVote?.(payload, context.peerId);
        stairsReady.onMessage = (payload, context) =>
            this.onStairsReady?.(payload, context.peerId);

        // Hub move flourish (doc 08): cosmetic, fire-and-forget
        const emote = this.room.makeAction<{ [key: string]: string; move: string }>('emote');
        this.sendEmoteAction = payload => void emote.send(payload);
        emote.onMessage = (payload, context) => {
            this.onEmote?.(payload.move, context.peerId);
        };

        // Home visiting (doc 22 §6.1): the owner sends their layout to the
        // ONE peer who walked onto their plot. Targeted like `snap`, and for
        // the same reason — a house is 12 KB and only the visitor wants it.
        const homeSnap = this.room.makeAction('homeSnap');
        this.sendHomeSnapAction = (payload, to) =>
            void homeSnap.send(payload as never, { target: to } as never);
        homeSnap.onMessage = (payload, context) => this.onHomeSnap?.(payload, context.peerId);
        // Party chat (doc 23): Quick Chat phrase ids + opt-in Team Talk on
        // one action. Payloads are UNTRUSTED — ChatService's receive path
        // validates, filters and rate-shapes; this layer only transports.
        const chat = this.room.makeAction<ChatPayload>('chat');
        this.sendChatAction = payload => void chat.send(payload);
        chat.onMessage = (payload, context) => {
            this.onChat?.(payload, context.peerId);
        };

        const snapshotRequests = this.room.makeAction('snapReq');
        const snapshots = this.room.makeAction('snap');
        this.sendSnapshotRequestAction = payload => void snapshotRequests.send(payload as never);
        this.sendSnapshotAction = (payload, to) =>
            void snapshots.send(payload as never, { target: to } as never);
        snapshotRequests.onMessage = (_payload, context) =>
            this.onSnapshotRequest?.(context.peerId);
        snapshots.onMessage = payload => this.onSnapshot?.(payload as unknown as FloorSimState);

        this.room.onPeerJoin = () => {
            // A newcomer needs our state immediately, not on the next beat
            this.broadcastPresence();
        };

        this.room.onPeerLeave = peerId => {
            const next = new Map(this._peers());
            next.delete(peerId);
            this._peers.set(next);
        };

        this._shareCode.set(code);
        void this.loadLocalIdentity();
        this.heartbeat = setInterval(() => this.broadcastPresence(), PRESENCE_INTERVAL_MS);
        return true;
    }

    leaveParty(): void {
        if (this.heartbeat) {
            clearInterval(this.heartbeat);
            this.heartbeat = undefined;
        }
        void this.room?.leave();
        this.room = null;
        this.sendPresenceAction = undefined;
        this.sendRunStartAction = undefined;
        this.sendIntentAction = undefined;
        this.sendEventAction = undefined;
        this.sendStairsVoteAction = undefined;
        this.sendStairsReadyAction = undefined;
        this.sendSnapshotRequestAction = undefined;
        this.sendSnapshotAction = undefined;
        this.sendEmoteAction = undefined;
        this.sendHomeSnapAction = undefined;
        this.sendChatAction = undefined;
        this._shareCode.set(null);
        this._peers.set(new Map());
    }

    /** True when the session is full (self + MAX_PEERS). */
    isFull(): boolean {
        return this._peers().size >= MAX_PEERS;
    }

    /**
     * Deterministic floor-host election (doc 10 §2): lowest peer id among
     * everyone on the floor, self included.
     */
    isFloorHost(floor: number): boolean {
        // peersOnFloor excludes hub peers — a teammate idling in the square
        // with a stale floor number must not win (or split) the election
        const candidates = this.peersOnFloor(floor).map(p => p.peerId);
        candidates.push(selfId);
        return candidates.sort()[0] === selfId;
    }

    /** Scene pushes live status (location/floor/HP/position); heartbeat carries it. */
    updateLocalStatus(
        patch: Partial<
            Pick<
                PresencePayload,
                | 'location'
                | 'homeOwner'
                | 'floor'
                | 'hp'
                | 'maxHp'
                | 'x'
                | 'y'
                | 'dir'
                | 'mv'
                | 'inCutscene'
                | 'atk'
                | 'def'
                | 'spa'
                | 'spd'
                | 'mega'
                | 'atStairs'
                | 'level'
                | 'st'
                | 'stg'
                | 'rc'
                | 'fs'
            >
        >,
    ): void {
        const next: PresencePayload = { ...this.localStatus };
        for (const [key, value] of Object.entries(patch)) {
            if (value !== undefined) next[key] = value;
        }
        this.localStatus = next;
        this.broadcastPresence();
    }

    /** Stair-stepper → everyone: open the 30s wait-for-party window (doc 10 §3). */
    proposeStairsVote(floor: number): void {
        this.sendStairsVoteAction?.({ floor });
    }

    /** Peer → everyone: I reached the stairs too — count me ready. */
    signalStairsReady(floor: number): void {
        this.sendStairsReadyAction?.({ floor });
    }

    /** Hub flourish: my leader played a move animation — mirror it on my ghost. */
    sendEmote(moveName: string): void {
        this.sendEmoteAction?.({ move: moveName });
    }

    /**
     * Owner → one visitor: the house they walked into (doc 22 §6.1).
     * Targeted, so a party of eight does not carry seven copies of a home
     * nobody is standing in.
     */
    sendHomeSnap(snapshot: unknown, toPeerId: string): void {
        this.sendHomeSnapAction?.(snapshot, toPeerId);
    }

    /** Party chat broadcast (doc 23) — ChatService owns validation/throttle. */
    sendChat(payload: ChatPayload): void {
        this.sendChatAction?.(payload);
    }

    /** Non-host → host: submit an intent for validation (doc 10 §2). */
    sendFloorIntent(envelope: IntentEnvelope): void {
        this.sendIntentAction?.(envelope);
    }

    /** Host → everyone: broadcast validated, ordered events. */
    broadcastFloorEvents(events: FloorEvent[]): void {
        for (const event of events) {
            this.sendEventAction?.(event);
        }
    }

    /** Ask the current floor host for an authoritative snapshot (doc 10 §4). */
    requestSnapshot(floor: number): void {
        this.sendSnapshotRequestAction?.({ floor });
    }

    /** Host → one requester: the authoritative floor state. */
    sendSnapshot(state: FloorSimState, toPeerId: string): void {
        this.sendSnapshotAction?.(state, toPeerId);
    }

    /** Broadcast a shared-seed run start so the party generates identical floors. */
    broadcastRunStart(
        dungeonId: string,
        runSeed: number,
        extras?: { floor?: number; missions?: Mission[]; raidWeekKey?: string },
    ): void {
        this.sendRunStartAction?.({ dungeonId, runSeed, ...extras });
    }

    /** Peers currently on the given dungeon floor (ghost rendering). */
    peersOnFloor(floor: number): PeerPresence[] {
        return this.peers().filter(
            p => (p.location ?? 'dungeon') === 'dungeon' && p.floor === floor,
        );
    }

    /** Peers currently in the hub world (hub ghost rendering); x/y are pixels. */
    peersInHub(): PeerPresence[] {
        return this.peers().filter(p => p.location === 'hub');
    }

    /**
     * Peers standing on ONE plot (doc 22 §6.1 ghost rule): two teammates
     * visiting two different homes do not see each other, because the plot
     * they are on is part of their presence, not an assumption.
     */
    peersOnPlot(homeOwner: string): PeerPresence[] {
        return this.peers().filter(
            p => p.location === 'plot' && (p.homeOwner ?? '') === homeOwner,
        );
    }

    /**
     * Party members who have walked onto MY plot — the owner's cue to send
     * a `homeSnap` (doc 22 §6.1).
     */
    visitorsOnMyPlot(): PeerPresence[] {
        return this.peersOnPlot(selfId);
    }

    private broadcastPresence(): void {
        this.sendPresenceAction?.(this.localStatus);
    }

    private async loadLocalIdentity(): Promise<void> {
        try {
            const [profile, leader] = await Promise.all([
                this.save.getProfile(),
                this.save.getLeader(),
            ]);
            this.localStatus = {
                ...this.localStatus,
                name: profile.teamName,
                species: leader?.species ?? 'Unknown',
                badge: rankForRp(profile.rankPoints).badge,
            };
            this.broadcastPresence();
        } catch {
            /* identity stays default */
        }
    }
}
