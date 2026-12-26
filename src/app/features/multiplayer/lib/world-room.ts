import { signal, type Signal } from '@angular/core';
import {
    CAFE_ROOM,
    WORLD_ACTIONS,
    WORLD_FRIENDS_FRAME_MAX_BYTES,
    WORLD_MAX_FRAME_BYTES,
    WORLD_PROTOCOL_VERSION,
    WORLD_REGION_ROOMS,
    WORLD_TICK_MS,
    WORLD_TOWN_ROOMS,
    WorldAwaySchema,
    WorldCafeClientFrameSchema,
    WorldDmClientFrameSchema,
    WorldFriendsClientFrameSchema,
    WorldGuildClientFrameSchema,
    WorldPayloadSchema,
    WorldPeerIdSchema,
    WorldReportFrameSchema,
    parseWorldServerFrame,
    utf8,
    type WorldActionSpec,
    type WorldByeReason,
    type WorldCafeClientFrame,
    type WorldCafeServerFrame,
    type WorldCardServerFrame,
    type WorldClientFrame,
    type WorldGuildMate,
    type WorldNoticeFrame,
    type WorldPayload,
    type WorldPhase,
    type WorldRecentLine,
    type WorldRefuseReason,
    type WorldRoomKey,
    type WorldRosterEntry,
    type WorldServerFrame,
} from '@singularity/pmd-contracts';
import { BALANCE } from '../../../shared/config/balance.config';
import type { DataPayload, MessageAction, Room } from './room-transport';
import { TickClock } from './tick-clock';

/**
 * The game's `Room` (`room-transport.ts`) over one WebSocket to the Zosma relay
 * (design doc 50 §5.2, §7, §12, §13).
 *
 * `PartySessionService` is the only Trystero user and opens its rooms through
 * the `JOIN_ROOM` seam, so a room that answers the same calls lets its 33
 * consumers (ghosts, chat, sidebar, emote wheel) work in the world unedited.
 * What it implements is what that service uses: `makeAction` (send with an
 * optional target, receive with `{ peerId }`), `onPeerJoin`, `onPeerLeave`,
 * `getPeers`, `leave` and `ping`.
 *
 * What it adds on top of the `Room` shape:
 *
 *  - `setRoom(key, away?)`: the presence location as a relay room (§5.1).
 *    `null` is `dungeon`/`plot`: connected, sending and receiving nothing.
 *    `away` names the dungeon (#1114), and while it is set a dropped socket
 *    is PARKED rather than retried: reconnecting waits for the return to
 *    town (§7a.5), so no "Lost connection to Zosma" lands mid-fight.
 *  - `roster` (a signal) and `onRoster`: everyone in the world, whichever
 *    room they are in (§13 `roster`, #1114).
 *  - `status` (a signal) and `onStatus` (a callback): connecting, open,
 *    reconnecting, parked, closed with a reason.
 *  - `report(peer, line)`: the one client frame that is not room traffic
 *    (audit WORLD-03), a free-text line reported to the relay's log.
 *  - `cafe` (a signal) and `onCafe`, and `sendCafe(frame)`: the Zosma café
 *    (#4189, doc 75 §2), the one state the relay holds. Its `t: 'cafe'`
 *    frames ride only `CAFE_ROOM`, and only behind `BALANCE.worldCafe`.
 *  - `requestCard(peer)`: the relay's card token for a peer's player card
 *    (#4541, doc 50 §8), the one client frame the relay answers to us alone.
 *  - `onNotice`: the relay's restart notice (`t: 'notice'`, `kind: 'restart'`),
 *    "Zosma restarts in `ms`", before its `bye{restart}`. From the notice on,
 *    ANY close reads as the restart, a 1012 or not (`restartNoticed`).
 *  - `onRecent`: the room's last few chat lines (`t: 'recent'`), which the
 *    relay replays on entering a room, so a join or a reconnect picks the
 *    thread up (owner 2026-12-10). Our own lines are left out: the log
 *    already has them.
 *  - Friends chat (doc 84 §4): `sendFriends(token, open, guild)` hands the relay
 *    api-time's friends token and the player's two switches, `sendDm(to, d)`
 *    sends a direct message by account id, and `report` takes a `{ from }`
 *    for a line one arrived with. Coming back: `onDm`, `onDmUnreachable`
 *    (a `dmRe`), and `friendsOnline` (a signal) with `onFriendsOnline`,
 *    emptied whenever the socket drops, since the relay forgets a dropped
 *    session's `friends` frame and the next one is ours to send.
 *  - The Guild channel (doc 102 §4, idea 3): `sendGuild(d)` sends a line to
 *    the player's Guild, `onGuild` and `onGuildUnheard` (a `guildRe`) come
 *    back, and `guildAround` (a signal) with `onGuildAround` is who is
 *    around, `null` until this session's relay has said: a relay older than
 *    the channel strikes a `guild` frame, so none leaves before then.
 *
 * The phase allow-list (`WORLD_ACTIONS`) is enforced HERE, on send: an action
 * outside it is inert, so party-only traffic never reaches the socket. The
 * server drops it too, with a strike, which is why it must not get there.
 *
 * Presence is the one `state` action. On the way out only the keys that
 * changed since the last send go, plus the whole record every
 * `BALANCE.partyPresenceIntervalMs`; on the way in each peer's `peers`
 * record and `tick` deltas are merged back into a FULL record before the
 * `presence` receiver sees it, so `parsePresence` is untouched.
 */

/** One peer's full presence record, as `onPresenceBatch` hands it over. */
export interface WorldPresenceRecord {
    readonly peerId: string;
    readonly record: WorldPayload;
}

/** Why a `WorldRoom` stopped for good. `restart` is absent: that one reconnects. */
export type WorldCloseReason =
    | WorldRefuseReason
    | Exclude<WorldByeReason, 'restart'>
    /** `worldReconnectMaxTries` attempts in a row never reached `welcome`. */
    | 'lost'
    /**
     * The relay said it was restarting (a 1012 close, or `bye{restart}`) and
     * no attempt reached `welcome` within `worldAvailability.restartWindowMs`.
     */
    | 'relay-restart'
    /** `leave()` was called. */
    | 'left'
    /**
     * api-time wants the online-play notice accepted, and the player declined
     * it (`WorldTicketRefusal`): they chose to stay offline, which is not a
     * failure to show.
     */
    | 'declined';

/**
 * A `getTicket` rejection that is an ANSWER rather than a failed attempt:
 * api-time will not mint this player a ticket (signed out → `auth`, not on
 * the beta allow-list → `closed`, doc 50 §7.3, §8; a ban from online play →
 * `banned`; the online-play notice declined → `declined`). The room stops
 * with that reason at once, the way a relay `refuse` does, instead of
 * spending `worldReconnectMaxTries` asking again and reading as "lost".
 */
export class WorldTicketRefusal extends Error {
    constructor(readonly reason: Extract<WorldRefuseReason, 'auth' | 'closed' | 'banned'> | 'declined') {
        super(`world ticket refused: ${reason}`);
    }
}

export type WorldRoomStatus =
    | { state: 'connecting' }
    | { state: 'open' }
    /** `attempt` counts from 1 up to `BALANCE.worldReconnectMaxTries`. */
    | { state: 'reconnecting'; attempt: number }
    /**
     * The relay is restarting (a 1012 close, or `bye{restart}`): trying
     * again after `worldAvailability.restartFirstRetryMs` (0.25–1 s), then
     * every `restartRetryMs` (2–2.5 s) until a `welcome`, or
     * until `restartWindowMs` has passed (then `closed{relay-restart}`).
     */
    | { state: 'restarting' }
    /**
     * The socket died while we were away in a dungeon, and stays down until
     * `setRoom` puts us back in a public room (§7a.5). The seat may be lost by
     * then; the reconnect finds out.
     */
    | { state: 'parked' }
    | { state: 'closed'; reason: WorldCloseReason };

/** `WorldRoom.linkFacts`: the socket side of a "Town world unavailable" report. */
export interface WorldLinkFacts {
    /** Connection attempts started, the first one included. */
    attempts: number;
    /** The last close code heard, or null before any close. */
    lastCloseCode: number | null;
}

/** The part of a browser `WebSocket` this room uses, so a spec can hand it a fake. */
export interface WorldSocket {
    readonly readyState: number;
    send(data: string): void;
    close(code?: number, reason?: string): void;
    onopen: ((event: Event) => void) | null;
    onmessage: ((event: MessageEvent) => void) | null;
    onclose: ((event: CloseEvent) => void) | null;
    onerror: ((event: Event) => void) | null;
}

export interface WorldRoomOptions {
    /** The relay, e.g. `wss://world.pmd-online.com`. */
    url: string;
    /**
     * api-time's 60 s world ticket (doc 50 §8). Asked for only when there is
     * no resume token. Rejecting with a `WorldTicketRefusal` ends the room
     * refused; any other rejection is one failed attempt.
     */
    getTicket: () => Promise<string>;
    /** `hello.build`: which client this is, for the server's logs. */
    build: string;
    /** `hello.world`: a world id, or `'auto'` (the default) for the fullest one with room. */
    world?: string;
    /** Which `WORLD_ACTIONS` row may ride the socket. */
    phase?: WorldPhase;
    createSocket?: (url: string) => WorldSocket;
    /** Reconnect jitter. Never the gameplay RNG: this must not consume seeded draws. */
    random?: () => number;
}

/**
 * The relay room a presence location and `zoneId` map to (doc 50 §5.1), or
 * `null` for a place that is in no room:
 *
 *  - a town location is its own room (`WORLD_TOWN_ROOMS`), whatever `zoneId`;
 *  - `zone` is a room only when `zoneId` is a region map's
 *    (`region:<id>`, `WORLD_REGION_ROOMS`, doc 68 §5); every other zone
 *    (the guild hall, a friend area) is in none;
 *  - `dungeon`, `plot` and anything the contract does not list are in none.
 */
export function worldRoomKeyFor(location: string, zoneId: string | undefined): WorldRoomKey | null {
    if (location === 'zone') return isRegionRoom(zoneId) ? zoneId : null;
    return (WORLD_TOWN_ROOMS as readonly string[]).includes(location) ? (location as WorldRoomKey) : null;
}

/** A region map's room key (`region:<id>`), as the contract lists them. */
function isRegionRoom(zoneId: string | undefined): zoneId is WorldRoomKey {
    return zoneId !== undefined && (WORLD_REGION_ROOMS as readonly string[]).includes(zoneId);
}

/** `WebSocket.OPEN` / `CONNECTING`, as numbers so a fake needs no WebSocket global. */
const SOCKET_CONNECTING = 0;
const SOCKET_OPEN = 1;
const NORMAL_CLOSURE = 1000;
/** WebSocket close code 1012, Service Restart: the relay going down for a deploy (owner 2026-12-02). */
const SERVICE_RESTART = 1012;

/** The contract's one `state` action (`WorldStateFrameSchema.a`). */
const STATE_ACTION = 'presence';

/**
 * What `getPeers()` maps each world peer to. The service reads the keys, and
 * `connectionDiagnostics` asks each value for `getStats()`, which it already
 * treats as unreadable when it rejects. There is no WebRTC link to describe.
 */
const NO_PEER_CONNECTION = {
    getStats: () => Promise.reject(new Error('WorldRoom: a world peer has no RTCPeerConnection')),
} as unknown as RTCPeerConnection;

/** A payload the relay can carry (a flat, bounded record), or `null`. */
function asPayload(data: DataPayload): WorldPayload | null {
    const parsed = WorldPayloadSchema.safeParse(data);
    return parsed.success ? parsed.data : null;
}

export class WorldRoom implements Room {
    onPeerJoin: ((peerId: string) => void) | null = null;
    onPeerLeave: ((peerId: string) => void) | null = null;
    /** Called on every status change, after `status` has moved. */
    onStatus: ((status: WorldRoomStatus) => void) | null = null;
    /** Called after every `roster` frame has been applied. */
    onRoster: ((roster: readonly WorldRosterEntry[]) => void) | null = null;
    /** Called with every café frame kept, and with `null` when the café is forgotten. */
    onCafe: ((cafe: WorldCafeServerFrame | null) => void) | null = null;
    /** Called with every restart notice the relay sends this session (after `welcome`). */
    onNotice: ((notice: WorldNoticeFrame) => void) | null = null;
    /**
     * Called with the room's recent chat when the relay replays it on our
     * entering the room we are in now, oldest first, our own lines left out.
     * The `chat` action's receiver never sees these: they are history, not
     * lines said now.
     */
    onRecent: ((lines: readonly WorldRecentLine[]) => void) | null = null;
    /**
     * Every presence record one frame brought (a `peers` join, a `tick`),
     * merged full, delivered ONCE per frame instead of once per peer through
     * the `presence` action's `onMessage`: with 30+ peers in a room, a
     * receiver that copies its peer map per call did 30 copies of a 30-entry
     * map ten times a second (owner 2026-12-03). `at` is the frame's time:
     * a tick's is its place on the relay's 100 ms grid (`TickClock`), a
     * join's its arrival. While unset, each record goes to `onMessage`.
     */
    onPresenceBatch: ((batch: readonly WorldPresenceRecord[], at: number) => void) | null = null;
    /**
     * A friend's direct message (doc 84 §4, the server's `dm`): their account
     * id and the payload as the contract let it through, still to be parsed
     * as chat. Whether the sender is a friend at all is the listener's check.
     */
    onDm: ((from: string, payload: WorldPayload) => void) | null = null;
    /** A `dm` we sent to `to` was not delivered (the server's `dmRe`, one reason only: unreachable). */
    onDmUnreachable: ((to: string) => void) | null = null;
    /** Called after every change of `friendsOnline`, the drop to empty included. */
    onFriendsOnline: ((ids: readonly string[]) => void) | null = null;
    /** A guildmate's line in the Guild channel (doc 102): their account id and the payload, still to be parsed as chat. */
    onGuild: ((from: string, payload: WorldPayload) => void) | null = null;
    /** The last `guild` line we sent reached nobody (the server's `guildRe`). */
    onGuildUnheard: (() => void) | null = null;
    /** Called after every change of `guildAround`, the drop to `null` included. */
    onGuildAround: ((mates: readonly WorldGuildMate[] | null) => void) | null = null;

    private readonly _status = signal<WorldRoomStatus>({ state: 'connecting' });
    readonly status: Signal<WorldRoomStatus> = this._status.asReadonly();
    private readonly _roster = signal<readonly WorldRosterEntry[]>([]);
    /** The world roster (§13): every peer in this world, ourselves included, in arrival order. */
    readonly roster: Signal<readonly WorldRosterEntry[]> = this._roster.asReadonly();
    private readonly rosterEntries = new Map<string, WorldRosterEntry>();
    private readonly _cafe = signal<WorldCafeServerFrame | null>(null);
    /**
     * The café's latest state (doc 75 §2.1), or `null`: not in `CAFE_ROOM`,
     * `BALANCE.worldCafe` off, or a relay that has sent none (off, or older
     * than the café). Every server frame carries the whole state, so the
     * latest one IS the café; it is kept across a reconnect (the relay sends
     * a fresh one on re-entering the room) and forgotten on a room change.
     */
    readonly cafe: Signal<WorldCafeServerFrame | null> = this._cafe.asReadonly();
    private readonly _friendsOnline = signal<readonly string[]>([]);
    /**
     * The friends a `dm` would reach right now, by account id (the server's
     * `friendsOnline`): empty until the relay answers a `friends` frame, and
     * again whenever the socket drops, since the relay holds a `friends`
     * frame for the session that sent it and no longer.
     */
    readonly friendsOnline: Signal<readonly string[]> = this._friendsOnline.asReadonly();
    private readonly _guildAround = signal<readonly WorldGuildMate[] | null>(null);
    /**
     * The guildmates a `guild` line would reach right now and the word for
     * where each is (the server's `guildAround`). `null` until the relay has
     * sent one on this socket, which is also what says it has the channel.
     */
    readonly guildAround: Signal<readonly WorldGuildMate[] | null> = this._guildAround.asReadonly();

    private readonly kinds: ReadonlyMap<string, WorldActionSpec>;
    private readonly createSocket: (url: string) => WorldSocket;
    private readonly random: () => number;
    private readonly actions = new Map<string, MessageAction>();
    /** Each peer in our room, with its merged FULL presence record. */
    private readonly members = new Map<string, WorldPayload>();
    /** Where each `tick` sits on the relay's grid (see `onPresenceBatch`). */
    private readonly tickClock = new TickClock(WORLD_TICK_MS);

    private socket: WorldSocket | null = null;
    /** Bumped by every connection attempt and by `finish`, so a stale one stops. */
    private epoch = 0;
    /** Attempts since the last `welcome` that ended without one. */
    private failures = 0;
    /** Connection attempts this room has started, the first one included (`linkFacts`). */
    private attemptsMade = 0;
    /** The code of the last socket close this room heard, or null before any (`linkFacts`). */
    private lastCloseCode: number | null = null;
    /** When the relay said it was restarting, until the next `welcome`; null otherwise. */
    private restartSince: number | null = null;
    /**
     * The relay sent a restart notice on this session, so the close that ends
     * it is the restart whatever its code: a pod killed before its `bye` (a
     * 1006) still gets the restart window, not `worldReconnectMaxTries`
     * attempts (~13 s) that run out inside the relay's ~10 s recreate gap.
     * Cleared by the next `welcome` and by parking.
     */
    private restartNoticed = false;
    /**
     * The next restart retry is the window's first (#5546): `relayRestarting`
     * set it as the window opened, and `retryRestart` spends it on the short
     * `restartFirstRetryMs` wait. With a standby relay up, that first attempt
     * is usually the one that lands. Cleared by parking.
     */
    private restartFirstRetry = false;
    private closed = false;
    private welcomed = false;
    /** The first `peers` after a reconnect is a full snapshot: members it omits left while we were away. */
    private reconciling = false;
    private resumeToken: string | null = null;
    /** When `resumeToken` arrived, so a long-parked reconnect knows it has expired. */
    private resumeAt = 0;
    /** Whether the hello on the current socket carried `resume` (a refused one falls back to a ticket). */
    private helloResumed = false;
    private worldChoice: string;
    private self: string | null = null;
    private worldInfo: { id: string; name: string; capacity: number } | null = null;
    private room: WorldRoomKey | null = null;
    /** The dungeon we are away in (`room { key: null, away }`), or null. Meaningful only with no room. */
    private away: string | null = null;
    /** A dropped socket waiting for the return to town (see `WorldRoomStatus` 'parked'). */
    private parked = false;

    /** The latest presence record the service handed us, and the last one the server has. */
    private localRecord: WorldPayload | null = null;
    private sentRecord: WorldPayload | null = null;
    private heartbeat: ReturnType<typeof setInterval> | null = null;
    private retryTimer: ReturnType<typeof setTimeout> | null = null;

    /** Each peer's card token request still waiting for the relay's `card` answer. */
    private readonly cardRequests = new Map<string, {
        promise: Promise<string | null>;
        settle: (token: string | null) => void;
    }>();

    /** When the request whose answer times `ping` went out, and the last such round trip. */
    private rttSince: number | null = null;
    private rttMs: number | null = null;

    constructor(private readonly options: WorldRoomOptions) {
        this.kinds = new Map<string, WorldActionSpec>(Object.entries(WORLD_ACTIONS[options.phase ?? 1]));
        this.createSocket = options.createSocket ?? (url => new WebSocket(url));
        this.random = options.random ?? Math.random;
        this.worldChoice = options.world ?? 'auto';
        void this.connect();
    }

    /** This connection's peer id from `welcome`, or `null` before the first one. */
    get selfId(): string | null {
        return this.self;
    }

    /**
     * What a "Town world unavailable" report says about the socket (owner
     * 2026-12-02): how many connections this room started and the code of
     * the last close it heard (1006 is a drop with no close frame). Numbers
     * only; never the URL or a token.
     */
    get linkFacts(): WorldLinkFacts {
        return { attempts: this.attemptsMade, lastCloseCode: this.lastCloseCode };
    }

    /** The world `welcome` placed us in. */
    get world(): { id: string; name: string; capacity: number } | null {
        return this.worldInfo;
    }

    /**
     * Move to a relay room, or to none. The server answers with a `peers`
     * frame: everyone in the old room leaves, everyone in the new one joins.
     * Remembered across reconnects and re-sent after each `welcome`.
     *
     * `away` (a dungeon id, `WORLD_AWAY_RE`) goes with `key: null` only: the
     * roster then reads "away — Tiny Woods" and the seat is held (§5.1). An
     * id the contract would refuse is sent as a plain `null` ("at home")
     * rather than costing the whole frame. Coming back to a public room
     * reconnects a socket that was parked while away.
     */
    setRoom(key: WorldRoomKey | null, away?: string): void {
        if (this.closed) return;
        const nextAway = key === null && away !== undefined && WorldAwaySchema.safeParse(away).success
            ? away
            : null;
        if (key === this.room && nextAway === this.away) return;
        // The café belongs to its room: leaving it forgets the state at once.
        if (key !== this.room) this.setCafe(null);
        this.room = key;
        this.away = nextAway;
        if (this.welcomed) {
            this.announceRoom();
        } else if (nextAway !== null && this.retryTimer !== null) {
            // Lost just before the run began: the retry waits for town too.
            this.park();
        } else if (key !== null && this.parked) {
            this.parked = false;
            void this.connect();
        }
    }

    /**
     * Report one free-text line a world peer said (audit WORLD-03, doc 50
     * §10.4): `peer` is the line's `from`, `line` its text as received or as
     * shown (the relay trims and filters both the same way before hashing).
     * A friend's direct message is named `{ from }`, their account id as the
     * server's `dm` carried it (doc 84 §4.2).
     * The relay never answers, so true means only that the frame left: the
     * socket was open and welcomed, and the frame passed the contract.
     *
     * Behind `BALANCE.worldChatReport`, because a relay older than WORLD-03
     * strikes the frame as malformed. Never for our own peer id: the relay
     * drops a self-report anyway.
     */
    report(peer: string | { from: string }, line: string): boolean {
        if (!BALANCE.worldChatReport || this.closed || !this.welcomed || peer === this.self) return false;
        // `{ from }`: a friend's direct message (doc 84 §4.2), named by their account id.
        const who = typeof peer === 'string' ? { peer } : { from: peer.from };
        const parsed = WorldReportFrameSchema.safeParse({ t: 'report', ...who, line: line.trim() });
        return parsed.success && this.sendFrame(parsed.data);
    }

    /**
     * Hand the relay the player's friends token and their own switches (doc
     * 84 §4.1, the `friends` frame): `open` for "Friends can message me",
     * `guild` for the Guild channel (doc 102). Each one replaces the last;
     * the relay answers with `friendsOnline` and `guildAround`. True means
     * only that the frame left: welcomed, and the frame passed the contract
     * within `WORLD_FRIENDS_FRAME_MAX_BYTES`, the one client frame allowed
     * past `WORLD_MAX_FRAME_BYTES`. The token is opaque here.
     *
     * No flag: `FriendMessagesService` sends one only for a player who
     * turned one of the two on, which needs a relay that reads it. A relay
     * older than the Guild channel strips `guild`.
     */
    sendFriends(token: string, open: boolean, guild: boolean): boolean {
        if (this.closed || !this.welcomed) return false;
        const parsed = WorldFriendsClientFrameSchema.safeParse({ t: 'friends', token, open: open ? 1 : 0, guild: guild ? 1 : 0 });
        return parsed.success && this.sendFrame(parsed.data, WORLD_FRIENDS_FRAME_MAX_BYTES);
    }

    /**
     * A direct message to the friend whose account id is `to` (doc 84 §4.1,
     * the `dm` frame), wherever they are: from any room, away, or no room,
     * since it is routed by account, not by room. Quick Chat or free text
     * only (`WORLD_DM_KINDS`). True means only that the frame left; a line
     * that could not be delivered comes back as `onDmUnreachable`.
     */
    sendDm(to: string, payload: DataPayload): boolean {
        if (this.closed || !this.welcomed) return false;
        const parsed = WorldDmClientFrameSchema.safeParse({ t: 'dm', to, d: payload });
        return parsed.success && this.sendFrame(parsed.data);
    }

    /**
     * A line to the player's Guild (doc 102 §4, idea 3, the `guild` frame),
     * from any room, away, or no room, as `sendDm`. Quick Chat or free text
     * only. Never before this socket's first `guildAround`: a relay older
     * than the channel strikes the frame. True means only that it left; one
     * that reached nobody comes back as `onGuildUnheard`.
     */
    sendGuild(payload: DataPayload): boolean {
        if (this.closed || !this.welcomed || this._guildAround() === null) return false;
        const parsed = WorldGuildClientFrameSchema.safeParse({ t: 'guild', d: payload });
        return parsed.success && this.sendFrame(parsed.data);
    }

    /**
     * Send one café request (doc 75 §2, `WorldCafeClientFrameSchema`). The
     * relay answers with the café's next state, never with a reply, so true
     * means only that the frame left: welcomed, standing in `CAFE_ROOM`, and
     * the frame passed the contract. Who may send which op is the relay's
     * rule; the caller (`ZosmaCafeService`) gates on its own role first.
     *
     * Behind `BALANCE.worldCafe`, because a relay older than the café strikes
     * the frame as malformed (the same deploy order as `report`).
     */
    sendCafe(frame: WorldCafeClientFrame): boolean {
        if (!BALANCE.worldCafe || this.closed || !this.welcomed || this.room !== CAFE_ROOM) return false;
        const parsed = WorldCafeClientFrameSchema.safeParse(frame);
        return parsed.success && this.sendFrame(parsed.data);
    }

    /**
     * Ask the relay for a card token opening `peer`'s player card (#4541,
     * doc 50 §8). The token is opaque here: `PlayerProfileService` trades it
     * with api-time for the card, or `FriendsService` for a friend request,
     * and the peer's account id never reaches this client.
     *
     * One request per peer: a second ask while one is out gets the same
     * promise. It resolves with the relay's `card` answer, which is `null`
     * when the peer is not in our room (or world), or with `null` after
     * `BALANCE.playerCard.tokenTimeoutMs` (the relay drops a frame past its
     * `card` bucket unanswered), when the socket drops, or at once when no
     * frame can leave: not welcomed, ourselves, or not a peer id. Never
     * rejects.
     *
     * No flag: the relay that answers `card` ships first (an older one
     * strikes the frame as malformed), so the client build that sends it
     * merges after that deploy.
     */
    requestCard(peer: string): Promise<string | null> {
        const pending = this.cardRequests.get(peer);
        if (pending) return pending.promise;
        if (this.closed || !this.welcomed || peer === this.self || !WorldPeerIdSchema.safeParse(peer).success) {
            return Promise.resolve(null);
        }
        if (!this.sendFrame({ t: 'card', peer })) return Promise.resolve(null);
        let settle!: (token: string | null) => void;
        const promise = new Promise<string | null>(resolve => {
            const timer = setTimeout(() => settle(null), BALANCE.playerCard.tokenTimeoutMs);
            settle = token => {
                clearTimeout(timer);
                if (this.cardRequests.get(peer)?.promise === promise) this.cardRequests.delete(peer);
                resolve(token);
            };
        });
        this.cardRequests.set(peer, { promise, settle });
        return promise;
    }

    makeAction<T = DataPayload>(name: string): MessageAction<T> {
        const existing = this.actions.get(name);
        if (existing) return existing as unknown as MessageAction<T>;
        const action: MessageAction = {
            send: (data, options) => {
                this.sendAction(name, data, options?.target);
                return Promise.resolve();
            },
            onMessage: null,
        };
        this.actions.set(name, action);
        // `T` is what the caller will parse; the relay carries a flat record whatever it is.
        return action as unknown as MessageAction<T>;
    }

    /**
     * The world has one link, to the relay, so every peer reports the same
     * figure: the latest request/answer round trip the protocol has
     * (`hello`→`welcome`, `room`→`peers`). Rejects for a peer not in our
     * room, or before anything has been timed.
     */
    ping(id: string): Promise<number> {
        if (!this.members.has(id) || this.rttMs === null) {
            return Promise.reject(new Error(`WorldRoom: no round trip to ${id}`));
        }
        return Promise.resolve(this.rttMs);
    }

    leave(): Promise<void> {
        this.finish('left');
        return Promise.resolve();
    }

    getPeers(): Record<string, RTCPeerConnection> {
        return Object.fromEntries([...this.members.keys()].map(id => [id, NO_PEER_CONNECTION]));
    }

    // ── Connection ───────────────────────────────────────────────────────────

    private async connect(): Promise<void> {
        if (this.closed) return;
        const epoch = ++this.epoch;
        this.attemptsMade += 1;
        // Past its lifetime (a long run while parked): a fresh ticket, not a refusal.
        if (this.resumeToken !== null && Date.now() - this.resumeAt > BALANCE.worldResumeTtlMs) {
            this.resumeToken = null;
        }
        const resume = this.resumeToken;
        let credential: { resume: string } | { ticket: string };
        if (resume !== null) {
            credential = { resume };
        } else {
            try {
                credential = { ticket: await this.options.getTicket() };
            } catch (error) {
                if (epoch !== this.epoch) return;
                if (error instanceof WorldTicketRefusal) this.finish(error.reason);
                else this.connectionLost();
                return;
            }
            if (epoch !== this.epoch) return;
        }
        let socket: WorldSocket;
        try {
            socket = this.createSocket(this.options.url);
        } catch {
            this.connectionLost();
            return;
        }
        this.socket = socket;
        this.helloResumed = resume !== null;
        const current = (): boolean => this.socket === socket;
        socket.onopen = () => {
            if (!current()) return;
            this.rttSince = Date.now();
            this.sendFrame({
                t: 'hello',
                v: WORLD_PROTOCOL_VERSION,
                ...credential,
                world: this.worldChoice,
                build: this.options.build,
            });
        };
        socket.onmessage = event => {
            if (current() && typeof event.data === 'string') this.receive(event.data);
        };
        // An error is always followed by a close, which is where it is handled.
        socket.onclose = event => {
            if (!current()) return;
            const code: unknown = (event as Partial<CloseEvent> | undefined)?.code;
            this.lastCloseCode = typeof code === 'number' && Number.isSafeInteger(code) ? code : null;
            if (this.lastCloseCode === SERVICE_RESTART || this.restartNoticed) this.relayRestarting();
            else this.connectionLost();
        };
    }

    /**
     * The socket is gone without a terminal reason: an unexpected close, a
     * `bye{restart}`, or an attempt that never reached `welcome`. Try again
     * after a jittered wait, or give up after `worldReconnectMaxTries`.
     */
    private connectionLost(): void {
        this.dropSocket();
        if (this.away !== null) {
            this.park();
            return;
        }
        if (this.restartSince !== null) {
            this.retryRestart();
            return;
        }
        if (this.failures >= BALANCE.worldReconnectMaxTries) {
            this.finish('lost');
            return;
        }
        const n = this.failures++;
        this.setStatus({ state: 'reconnecting', attempt: this.failures });
        // Its listener may have left the room (a world move gives up a room
        // lost before `welcome`): a closed room never tries again.
        if (this.closed) return;
        const base = BALANCE.worldReconnectBaseMs;
        const ceiling = Math.min(BALANCE.worldReconnectMaxMs, base * 2 ** (n + 1));
        const delay = base + this.random() * (ceiling - base);
        this.retryTimer = setTimeout(() => {
            this.retryTimer = null;
            void this.connect();
        }, delay);
    }

    /**
     * The relay said it is restarting (a 1012 close, Service Restart, or
     * `bye{restart}`; owner 2026-12-02): the window starts at the first word
     * of it. Its first retry waits only `restartFirstRetryMs` (#5546), and
     * every attempt that fails inside it after that `restartRetryMs`
     * (`retryRestart`).
     */
    private relayRestarting(): void {
        if (this.restartSince === null) {
            this.restartSince = Date.now();
            this.restartFirstRetry = true;
        }
        this.connectionLost();
    }

    /**
     * Inside the restart window: "restarting", and again soon. The window's
     * first attempt waits `restartFirstRetryMs` plus up to
     * `restartFirstJitterMs` (0.25–1 s), since a standby relay is usually
     * already serving; every later one `restartRetryMs` plus up to
     * `restartJitterMs` (2–2.5 s). Past the window: closed for good.
     */
    private retryRestart(): void {
        const a = BALANCE.worldAvailability;
        if (this.restartSince !== null && Date.now() - this.restartSince >= a.restartWindowMs) {
            this.finish('relay-restart');
            return;
        }
        const first = this.restartFirstRetry;
        this.restartFirstRetry = false;
        const delay = first
            ? a.restartFirstRetryMs + this.random() * a.restartFirstJitterMs
            : a.restartRetryMs + this.random() * a.restartJitterMs;
        this.setStatus({ state: 'restarting' });
        if (this.closed) return;
        if (this.retryTimer !== null) clearTimeout(this.retryTimer);
        this.retryTimer = setTimeout(() => {
            this.retryTimer = null;
            void this.connect();
        }, delay);
    }

    /**
     * Away in a dungeon with no socket: no retry until `setRoom` returns us to
     * a public room. Nobody in the room is shown while away anyway (§5.1).
     */
    private park(): void {
        if (this.retryTimer !== null) clearTimeout(this.retryTimer);
        this.retryTimer = null;
        this.epoch++;
        this.dropSocket();
        this.parked = true;
        // The return to town is long after any restart: a plain reconnect then.
        this.restartSince = null;
        this.restartNoticed = false;
        this.restartFirstRetry = false;
        this.setStatus({ state: 'parked' });
    }

    /** Stop for good. Peers still shown are told they left, unless the caller is the one leaving. */
    private finish(reason: WorldCloseReason): void {
        if (this.closed) return;
        this.closed = true;
        this.epoch++;
        if (this.retryTimer !== null) clearTimeout(this.retryTimer);
        this.retryTimer = null;
        this.dropSocket();
        this.parked = false;
        if (reason !== 'left') for (const id of [...this.members.keys()]) this.dropMember(id);
        this.members.clear();
        this.rosterEntries.clear();
        this._roster.set([]);
        this.setCafe(null);
        this.setStatus({ state: 'closed', reason });
    }

    /** Detach and close the current socket, and forget the session state that rode it. */
    private dropSocket(): void {
        const socket = this.socket;
        this.socket = null;
        this.welcomed = false;
        this.rttSince = null;
        if (this.heartbeat !== null) clearInterval(this.heartbeat);
        this.heartbeat = null;
        // A request asked on this socket is answered on it or not at all.
        for (const { settle } of [...this.cardRequests.values()]) settle(null);
        // The relay forgets this session's `friends` frame with it.
        this.setFriendsOnline([]);
        this.setGuildAround(null);
        if (!socket) return;
        socket.onopen = socket.onmessage = socket.onclose = socket.onerror = null;
        if (socket.readyState === SOCKET_CONNECTING || socket.readyState === SOCKET_OPEN) {
            socket.close(NORMAL_CLOSURE);
        }
    }

    private setStatus(status: WorldRoomStatus): void {
        this._status.set(status);
        this.onStatus?.(status);
    }

    // ── Inbound ──────────────────────────────────────────────────────────────

    private receive(text: string): void {
        // Lenient by contract (audit LIB-32): a newer relay's unknown room,
        // refuse or bye reason costs one roster/peers entry or reads as a
        // known reason, never the whole frame. See `parseWorldServerFrame`.
        const frame = parseWorldServerFrame(text);
        if (!frame) return;
        switch (frame.t) {
            case 'welcome':
                this.welcome(frame);
                return;
            case 'refuse':
                this.refused(frame.reason);
                return;
            case 'bye':
                if (frame.reason === 'restart') this.relayRestarting();
                else this.finish(frame.reason);
                return;
        }
        // Room traffic before `welcome` has no session to belong to.
        if (!this.welcomed) return;
        switch (frame.t) {
            case 'peers':
                this.peers(frame);
                return;
            case 'tick':
                this.tick(frame);
                return;
            case 'msg':
                this.message(frame);
                return;
            case 'roster':
                this.rosterFrame(frame);
                return;
            case 'cafe':
                this.cafeFrame(frame);
                return;
            case 'card':
                this.cardFrame(frame);
                return;
            case 'notice':
                this.noticeFrame(frame);
                return;
            case 'recent':
                this.recentFrame(frame);
                return;
            case 'dm':
                this.onDm?.(frame.from, frame.d);
                return;
            case 'dmRe':
                this.onDmUnreachable?.(frame.to);
                return;
            case 'friendsOnline':
                this.setFriendsOnline(frame.ids);
                return;
            case 'guild':
                this.onGuild?.(frame.from, frame.d);
                return;
            case 'guildRe':
                this.onGuildUnheard?.();
                return;
            case 'guildAround':
                this.setGuildAround(frame.mates);
                return;
        }
    }

    private setFriendsOnline(ids: readonly string[]): void {
        const now = this._friendsOnline();
        if (ids.length === now.length && ids.every((id, i) => id === now[i])) return;
        this._friendsOnline.set(ids);
        this.onFriendsOnline?.(ids);
    }

    private setGuildAround(mates: readonly WorldGuildMate[] | null): void {
        if (mates === null && this._guildAround() === null) return;
        this._guildAround.set(mates);
        this.onGuildAround?.(mates);
    }

    /**
     * The room's recent chat: only for the room we are in (a replay of one
     * we already left is stale), and never our own lines, which the log
     * holds already. `chat` is the one action it can carry.
     */
    private recentFrame(frame: Extract<WorldServerFrame, { t: 'recent' }>): void {
        if (frame.room !== this.room || this.kinds.get('chat')?.kind !== 'msg') return;
        const lines = frame.lines.filter(line => line.from !== this.self);
        if (lines.length > 0) this.onRecent?.(lines);
    }

    /** "Zosma restarts in `ms`": remembered for the close that follows, and handed on. */
    private noticeFrame(frame: WorldNoticeFrame): void {
        if (frame.kind === 'restart') this.restartNoticed = true;
        this.onNotice?.(frame);
    }

    /** The relay's answer to our `card`: settles that peer's request. One nobody asked for is dropped. */
    private cardFrame(frame: WorldCardServerFrame): void {
        this.cardRequests.get(frame.peer)?.settle(frame.token);
    }

    private welcome(frame: Extract<WorldServerFrame, { t: 'welcome' }>): void {
        if (this.welcomed) return;
        this.welcomed = true;
        this.failures = 0;
        this.restartSince = null;
        this.restartNoticed = false;
        this.self = frame.self;
        this.worldInfo = frame.world;
        this.worldChoice = frame.world.id;
        this.resumeToken = frame.resume;
        this.resumeAt = Date.now();
        // A new socket, perhaps a new relay process: its ticks keep their own grid.
        this.tickClock.reset();
        this.stopRtt();
        // Peers still shown from before a reconnect: kept (ghosts freeze, then
        // return), and reconciled against the snapshot the room frame brings.
        this.reconciling = this.members.size > 0;
        this.announceRoom();
        this.heartbeat = setInterval(() => this.flushPresence(true), BALANCE.partyPresenceIntervalMs);
        this.setStatus({ state: 'open' });
    }

    private refused(reason: WorldRefuseReason): void {
        // A resume token outlives its 10 minutes when the tab sleeps; a fresh
        // ticket may still get in. Any other refusal is final.
        if (reason === 'auth' && this.helloResumed) {
            this.resumeToken = null;
            this.connectionLost();
            return;
        }
        this.finish(reason);
    }

    private peers(frame: Extract<WorldServerFrame, { t: 'peers' }>): void {
        this.stopRtt();
        const leaving = new Set(frame.leave);
        if (frame.room === null) for (const id of this.members.keys()) leaving.add(id);
        if (this.reconciling) {
            this.reconciling = false;
            const present = new Set(frame.join.map(peer => peer.id));
            for (const id of this.members.keys()) if (!present.has(id)) leaving.add(id);
        }
        // Leaves first: a room change reads as the old room going, then the new one arriving.
        for (const id of leaving) this.dropMember(id);
        const joined: string[] = [];
        for (const { id, d } of frame.join) {
            if (id === this.self) continue;
            const known = this.members.has(id);
            this.members.set(id, d);
            if (!known) this.onPeerJoin?.(id);
            if (this.onPresenceBatch) joined.push(id);
            else this.deliverPresence(id);
        }
        this.deliverBatch(joined, Date.now());
    }

    private tick(frame: Extract<WorldServerFrame, { t: 'tick' }>): void {
        const at = this.tickClock.stamp(Date.now());
        const changed: string[] = [];
        for (const [id, delta] of Object.entries(frame.s)) {
            const record = this.members.get(id);
            // No full record to merge into: not in our room, or ourselves.
            if (!record) continue;
            this.members.set(id, { ...record, ...delta });
            if (this.onPresenceBatch) changed.push(id);
            else this.deliverPresence(id);
        }
        this.deliverBatch(changed, at);
    }

    /** One frame's records to `onPresenceBatch`, in one call. */
    private deliverBatch(ids: readonly string[], at: number): void {
        const receive = this.onPresenceBatch;
        if (!receive || ids.length === 0) return;
        const batch: WorldPresenceRecord[] = [];
        for (const peerId of ids) {
            const record = this.members.get(peerId);
            if (record) batch.push({ peerId, record: { ...record } });
        }
        if (batch.length > 0) receive(batch, at);
    }

    /**
     * Room traffic comes from our room's members only. A targeted action
     * (the party invite pair, doc 50 §7a.2) is the exception: the relay
     * delivers it from anywhere in our world — another room, or someone away
     * in a dungeon answering `busy` — and it has already refused a sender
     * outside the world, so after `welcome` its `from` is enough.
     */
    private message(frame: Extract<WorldServerFrame, { t: 'msg' }>): void {
        const spec = this.kinds.get(frame.a);
        if (spec?.kind !== 'msg') return;
        const fromOk = spec.targeted
            ? this.welcomed && frame.from !== this.self
            : this.members.has(frame.from);
        if (!fromOk) return;
        void this.actions.get(frame.a)?.onMessage?.(frame.d, { peerId: frame.from });
    }

    /** A `full` roster replaces ours (it follows every `welcome`); otherwise `set` then `drop`. */
    private rosterFrame(frame: Extract<WorldServerFrame, { t: 'roster' }>): void {
        if (frame.full === 1) this.rosterEntries.clear();
        for (const entry of frame.set) this.rosterEntries.set(entry.id, entry);
        for (const id of frame.drop) this.rosterEntries.delete(id);
        const roster = [...this.rosterEntries.values()];
        this._roster.set(roster);
        this.onRoster?.(roster);
    }

    /**
     * The café's state, kept only while we stand in its room with the flag
     * on: a frame for a room we have just left (in flight across the `room`
     * change) is not the café we are in.
     */
    private cafeFrame(frame: WorldCafeServerFrame): void {
        if (!BALANCE.worldCafe || this.room !== CAFE_ROOM) return;
        this.setCafe(frame);
    }

    private setCafe(cafe: WorldCafeServerFrame | null): void {
        if (cafe === null && this._cafe() === null) return;
        this._cafe.set(cafe);
        this.onCafe?.(cafe);
    }

    private deliverPresence(id: string): void {
        const record = this.members.get(id);
        const action = this.actions.get(STATE_ACTION);
        if (record && action?.onMessage) void action.onMessage({ ...record }, { peerId: id });
    }

    private dropMember(id: string): void {
        if (this.members.delete(id)) this.onPeerLeave?.(id);
    }

    private stopRtt(): void {
        if (this.rttSince === null) return;
        this.rttMs = Date.now() - this.rttSince;
        this.rttSince = null;
    }

    // ── Outbound ─────────────────────────────────────────────────────────────

    private sendAction(name: string, data: DataPayload, target: string | string[] | null | undefined): void {
        const spec = this.kinds.get(name);
        // Not on this phase's allow-list: the socket never hears of it.
        if (spec === undefined || this.closed) return;
        // A targeted action (the party invite) is never broadcast: the server
        // strikes one without `to`, and its payload is not for the room.
        if (spec.targeted && (target === null || target === undefined)) return;
        const d = asPayload(data);
        if (!d) return;
        if (spec.kind === 'state') {
            // State has no addressee; the relay fans it out to the room.
            this.localRecord = d;
            this.flushPresence(false);
            return;
        }
        // Room traffic needs a room; a targeted action goes world-wide, so
        // it leaves from no room too (away in a dungeon, or at home).
        if (!this.welcomed || (this.room === null && !spec.targeted)) return;
        const targets = target === null || target === undefined ? [undefined] : [target].flat();
        for (const to of targets) {
            this.sendFrame(to === undefined ? { t: 'msg', a: name, d } : { t: 'msg', a: name, d, to });
        }
    }

    /**
     * Send our presence: the whole record when `full`, when the server has
     * nothing from this session yet, or when a key was removed (a delta can
     * only add or change keys); otherwise only what changed, or nothing.
     */
    private flushPresence(full: boolean): void {
        const record = this.localRecord;
        if (!record || !this.welcomed || this.room === null) return;
        const sent = this.sentRecord;
        let frame: WorldClientFrame;
        if (full || sent === null || Object.keys(sent).some(key => !Object.prototype.hasOwnProperty.call(record, key))) {
            frame = { t: 'state', a: STATE_ACTION, d: record, full: 1 };
        } else {
            const delta: WorldPayload = {};
            for (const [key, value] of Object.entries(record)) {
                if (sent[key] !== value) delta[key] = value;
            }
            if (Object.keys(delta).length === 0) return;
            frame = { t: 'state', a: STATE_ACTION, d: delta };
        }
        if (this.sendFrame(frame)) this.sentRecord = record;
    }

    /** Tell the server where we are, and hand it our whole record for the room we arrive in. */
    private announceRoom(): void {
        const frame: WorldClientFrame =
            this.away === null ? { t: 'room', key: this.room } : { t: 'room', key: null, away: this.away };
        if (this.sendFrame(frame)) this.rttSince ??= Date.now();
        this.sentRecord = null;
        this.flushPresence(true);
    }

    /** Send one frame if the socket is open and the frame is within the relay's byte cap (`maxBytes`). */
    private sendFrame(frame: WorldClientFrame, maxBytes = WORLD_MAX_FRAME_BYTES): boolean {
        const socket = this.socket;
        if (!socket || socket.readyState !== SOCKET_OPEN) return false;
        const text = JSON.stringify(frame);
        if (utf8(text).length > maxBytes) return false;
        socket.send(text);
        return true;
    }
}
