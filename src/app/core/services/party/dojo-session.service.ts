import { DestroyRef, Injectable, computed, inject, signal } from '@angular/core';
import { SparBettingService } from './spar-betting.service';
import { PartySessionService } from './party-session.service';
import { ServerClock } from '../clock/server-clock.service';
import { TownRecordsService } from '../town-records/town-records.service';
import { CrashReportService } from '../crash-report/crash-report.service';
import { SparLobbyLinks } from './spar-lobby-link';
import type { SparLinkStamp, SparLobbyMessage, SparUndelivered } from './spar-lobby-link';
import type { DojoRuleset } from '../../../shared/lib/multiplayer/dojo-ruleset';
import {
    DOJO_DEFAULT_RULESET,
    normalizeRuleset,
    seatRangeForMode,
    teamsForSeats,
} from '../../../shared/lib/multiplayer/dojo-ruleset';
import type { DojoStartPayload } from '../../../shared/lib/multiplayer/protocol';
import { electHost } from '../../../shared/lib/multiplayer/host-election';
import {
    canSpendDojoTickets,
    emptyDojoRecord,
    ticketsEarnableToday,
} from '../../../shared/lib/economy/dojo-tickets';
import type { PmdDojoRecord } from '../../../shared/lib/economy/dojo-tickets';

/** Why the lobby will not start a match yet — each maps to a keyed line. */
export type SparBlockReason =
    | 'betting-host'
    | 'no-party'
    | 'seats'
    | 'seats-over'
    | 'opener'
    | 'not-ready'
    | 'tickets'
    | 'unattested';

/** How often the lobby links are swept; the resend interval itself is 2 s. */
const SPAR_LOBBY_SWEEP_MS = 500;

/** The widest seat list any mode allows (FFA). The lobby host caps takes here. */
const SPAR_MAX_SEATS = seatRangeForMode('ffa').max;

/**
 * How a start that already spent its ticket is called off (`abortStart`):
 * - `unacked` — sent, and a seat never acknowledged it or left first: tell
 *   the party to stand down;
 * - `left` — sent, and then WE left the party: there is nobody left to tell;
 * - `unsent` — spent, but nothing was sent: only the ticket comes back.
 */
type StartAbort = 'unacked' | 'left' | 'unsent';

/** A start the opener sent and the seats have not all acknowledged yet. */
interface StartInFlight {
    payload: DojoStartPayload;
    /** Seated peer → the seq its copy of `dojoStart` went out as. */
    awaiting: Map<string, number>;
}

/**
 * Sparring lobby (design doc 25 §6, doc 26 §3 seat list).
 *
 * This is the pre-match half: who is sitting down, which ruleset they agreed
 * on, and the one message (`dojoStart`) that turns all of that into an
 * arena. The match itself lives on the floor-sync spine — see
 * FloorSyncService.startFloor(floor, sparring).
 *
 * SEATING IS REPLICATED (audit F5). The seat list has one owner, the LOBBY
 * HOST — the lowest peer id in the party, the same deterministic election
 * the Play Yard tables (`electHost`) and the betting pool use, so every
 * client agrees on who it is without a message and a departure migrates it
 * for free. Taking or leaving a seat is a REQUEST to the host, which grants
 * or refuses it in arrival order and sends every peer its list; clients
 * render the host's list, never their own guess. Two peers racing for one
 * seat therefore get exactly one winner, on every screen.
 *
 * The OPENER is seat 0 of that list (doc 25 §4.3): the one peer who may press
 * Start, so exactly one ticket is ever spent for a match. With a betting
 * pool open the pool host starts instead, as before.
 *
 * DELIVERY IS RELIABLE (doc 39 §2.11). Every lobby message rides a
 * `SparLobbyLinks` link — stamped, acked by `sparAck`, resent by the shared
 * intent outbox at 2 s × 10. A `dojoStart` some seat never acknowledges
 * ABORTS the match: the ticket is credited back, the betting pool is
 * voided, the arena is torn down and NO result is written. A dropped packet
 * is never a forfeit.
 *
 * OFFLINE (doc 21 §6 OFF-1): nothing here reads the server. With the server
 * down the Spar tab still opens, still lists seats, still spends from the
 * local ticket ledger, and still refuses an unattested seat — the refusal is
 * a keyed line, never an error dialog or a spinner. The only thing a missing
 * server costs is the party itself, and that is the WebRTC signaling layer's
 * `unavailable()` flag, which the tab reports plainly.
 *
 * T7b's guild-register attestation is not on this branch yet.
 * `seatAttested` is the seam it lands on: it currently answers "yes" for
 * every seat and is the ONE place doc 28 §5 has to be wired in — an
 * unattested seat then refuses with Chansey's keyed line without a single
 * other change here.
 */
@Injectable({ providedIn: 'root' })
export class DojoSessionService {
    readonly betting = inject(SparBettingService);
    private starting = false;
    private readonly session = inject(PartySessionService);
    private readonly records = inject(TownRecordsService);
    private readonly clock = inject(ServerClock);
    private readonly crashReports = inject(CrashReportService);

    private readonly _ruleset = signal<DojoRuleset>(DOJO_DEFAULT_RULESET);
    /** Seated peer ids in seat order — the lobby host's list. Seat 0 opens. */
    private readonly _seats = signal<string[]>([]);
    private readonly _ready = signal<ReadonlySet<string>>(new Set());
    private readonly _tickets = signal<PmdDojoRecord>(emptyDojoRecord());
    /** The match the arena should build, set by dojoStart (ours or a peer's). */
    private readonly _pending = signal<DojoStartPayload | null>(null);
    /** Our own seat request still waiting for the host's answer. */
    private readonly _seatRequest = signal<'take' | 'leave' | null>(null);
    /** The last start that was called off (doc 39 §2.11 part 3). */
    private readonly _aborted = signal<{ seed: number } | null>(null);

    readonly ruleset = this._ruleset.asReadonly();
    readonly seats = this._seats.asReadonly();
    readonly tickets = this._tickets.asReadonly();
    /** The agreed match waiting to be built into an arena floor. */
    readonly pendingStart = this._pending.asReadonly();
    /** True while our take/leave is on its way to the lobby host. */
    readonly seatRequestPending = computed(() => this._seatRequest() !== null);
    /**
     * The last match that was aborted before it began — the arena watches it
     * to tear down, the lobby to say why. Only ever set for a start this
     * client actually received: a seat the start never reached sees nothing.
     */
    readonly abortedStart = this._aborted.asReadonly();

    private readonly links = new SparLobbyLinks({
        send: (to, message, stamp) => this.session.sendSparLobby(message, stamp, to),
        ack: (to, ack) => this.session.sendSparAck(ack, to),
    });
    private sweepTimer: ReturnType<typeof setInterval> | null = null;
    /**
     * Our injector is gone. The sweep timer is cleared with it, and nothing
     * may re-arm it: a timer outliving its service resends (and aborts) on
     * behalf of a lobby nobody owns any more.
     */
    private disposed = false;
    private inFlight: StartInFlight | null = null;
    /**
     * Bumped every time we leave the party, so a start whose spend was still
     * awaiting when we left can tell, once it resolves, that its lobby is gone.
     */
    private partyGeneration = 0;
    /** Seeds of starts we received, so an abort for one we never saw is ignored. */
    private readonly heardStarts = new Set<number>();
    /**
     * We have not published a seat list as host yet. A fresh host's list is
     * empty by construction, so it has nothing to hand a joiner; and a
     * joiner whose id sorts first becomes host holding NOTHING, so while
     * fresh it adopts the list the previous host hands it (`onPeerJoined`).
     */
    private freshHost = true;

    constructor() {
        // The sweep interval only stops itself once nothing is unacked, so an
        // injector torn down mid-handshake (a spec's TestBed reset, an app
        // teardown) left it firing against a dead session — which is how it
        // threw inside an unrelated spec file and held the pointer bump.
        // dispose() stops it and makes sure nothing re-arms it.
        inject(DestroyRef).onDestroy(() => this.dispose());
    }

    /**
     * Spendable tickets — the dojo's ONE balance, the same number the Mazes
     * tab shows. Sparring spends what the mazes earn: one ledger, one cap,
     * and `dojoTicketCapPerDay` is the earn ceiling on it and nothing else.
     */
    readonly ticketsLeft = computed(() => this._tickets().tickets);

    /**
     * Tickets still earnable today, so the Spar tab shows the SAME pair of
     * numbers as the Mazes tab instead of a second "12" that means something
     * else. As fresh as the record it is derived from — `refreshTickets` is
     * what moves it, exactly like the dojo dialog's own snapshot — and
     * re-read when the game day rolls over (the `gameDay()` read is the
     * dependency; the count itself is taken at `now()`).
     */
    readonly ticketsEarnableToday = computed(() => {
        this.clock.gameDay();
        return ticketsEarnableToday(this._tickets(), this.clock.now());
    });

    /** Party peers with no seat — they watch, they never fight (doc 25 §6). */
    readonly spectators = computed(() => {
        const seated = new Set(this._seats());
        return this.session.peers().filter(peer => !seated.has(peer.peerId));
    });

    /** Seat → team id, derived from seat ORDER alone so everyone agrees. */
    readonly teams = computed(() => teamsForSeats(this._seats(), this._ruleset().mode));

    isReady(peerId: string): boolean {
        return this._ready().has(peerId);
    }

    isSeated(peerId: string): boolean {
        return this._seats().includes(peerId);
    }

    /** The peer whose seat list everyone renders. */
    lobbyHost(): string {
        return electHost([this.session.selfId, ...this.session.peers().map(p => p.peerId)]);
    }

    /**
     * Doc 28 §5 attestation seam: only server-minted (registered) Pokémon
     * spar. T7b #175 supplies the verify/cache this will call; until it
     * lands every seat passes, so the lobby is fully usable and the refusal
     * path is already wired and keyed (see `blockReason`).
     */
    seatAttested(_peerId: string): boolean {
        return true;
    }

    /** Wire the lobby channels. Safe to call repeatedly (idempotent). */
    listen(): void {
        if (this.disposed) return;
        this.session.onSparLobby = this.onLobby;
        this.session.onSparAck = this.onAck;
        this.session.onSparLobbyPeer = this.onLobbyPeer;
    }

    private readonly onLobby: NonNullable<PartySessionService['onSparLobby']> = (message, stamp, from) =>
        this.receive(message, stamp, from);
    private readonly onAck: NonNullable<PartySessionService['onSparAck']> = (ack, from) =>
        this.acked(from, ack);
    private readonly onLobbyPeer: NonNullable<PartySessionService['onSparLobbyPeer']> = (peerId, joined) => {
        if (peerId === this.session.selfId) this.leftParty();
        else if (joined) this.onPeerJoined(peerId);
        else this.onPeerLeft(peerId);
    };

    /** Refresh the ledger from the save (Spar tab open, match end). */
    async refreshTickets(): Promise<void> {
        this._tickets.set(await this.records.dojo());
    }

    setRuleset(patch: Partial<DojoRuleset>): void {
        if (this.betting.active()) return;
        // No seat trimming here any more: the seat list is the lobby host's,
        // and a list too long for the mode is a keyed refusal instead
        // (`seats-over`) until somebody stands up.
        this._ruleset.set(normalizeRuleset({ ...this._ruleset(), ...patch }));
    }

    /**
     * Ask for a seat. Only ever OUR seat: a seat is a promise to fight, and
     * nobody makes it for somebody else. The host answers with its list.
     * Returns false when the request is refused before it leaves.
     */
    takeSeat(): boolean {
        if (this.betting.active() || this.isSeated(this.session.selfId)) return false;
        if (this._seatRequest() !== null) return false;
        return this.requestSeat(true);
    }

    /** Stand up (and stop being ready — ready means "ready in this seat"). */
    leaveSeat(): void {
        if (this.betting.active() || this._seatRequest() !== null) return;
        if (!this.isSeated(this.session.selfId)) return;
        this.requestSeat(false);
        if (this.isReady(this.session.selfId)) this.setSelfReady(false);
    }

    /** Toggle our own ready flag and tell the party. */
    setSelfReady(ready: boolean): void {
        this.applyReady(this.session.selfId, ready);
        for (const peer of this.session.peers()) this.sendTo(peer.peerId, { k: 'rdy', ready });
    }

    /**
     * Why Start is disabled, or null when it is good to go. Returned as a
     * reason rather than a boolean so the UI can say WHICH thing is missing
     * — a greyed-out button that will not explain itself is the failure mode
     * this replaces.
     */
    blockReason(): SparBlockReason | null {
        if (!this.session.isActive()) return 'no-party';
        const betting = this.betting.active();
        if (
            this.starting ||
            (betting &&
                (this.betting.pool()?.host !== this.session.selfId ||
                    this.betting.pool()?.phase !== 'open'))
        )
            return 'betting-host';
        const seats = this._seats();
        const { min, max } = seatRangeForMode(this._ruleset().mode);
        if (seats.length < min) return 'seats';
        if (seats.length > max) return 'seats-over';
        // One opener, so one ticket: two seated peers pressing Start at once
        // would otherwise both pay (audit F5). A pool's host starts a pool.
        if (!betting && seats[0] !== this.session.selfId) return 'opener';
        if (seats.some(id => !this.seatAttested(id))) return 'unattested';
        if (seats.some(id => !this.isReady(id))) return 'not-ready';
        if (!canSpendDojoTickets(this._tickets())) return 'tickets';
        return null;
    }

    /**
     * Open the match: spend one dojo ticket, then send `dojoStart`.
     *
     * The ticket is spent FIRST and the send only follows a successful
     * spend, so a match can never exist that a ticket did not pay for. The
     * ticket comes off the dojo's one balance — the same tickets the training
     * mazes mint — so sparring and the mazes finally share a pool instead of
     * sharing a constant. Every failure after a successful spend credits it
     * back through `abortStart`: a betting lock that comes back null, leaving
     * the party while the spend was still awaiting (nothing is sent then), a
     * seat that never acknowledges the start, and leaving with it in flight.
     * `seed` comes from the caller (the hub passes the run seed it already
     * rolled) so this stays free of ambient randomness.
     */
    async start(seed: number, now = Date.now()): Promise<DojoStartPayload | null> {
        // One start at a time: a second press while the first is still
        // waiting for its acks would spend a second ticket on the same seats.
        if (this.blockReason() !== null || this.inFlight !== null) return null;
        this.starting = true;
        const pool = this.betting.active() ? this.betting.pool() : null;
        const generation = this.partyGeneration;
        /** A ticket came off the ledger and no `dojoStart` has gone out for it yet. */
        let unsent = false;
        try {
            const { record, spent } = await this.records.spendDojoTickets();
            this._tickets.set(record);
            if (!spent) return null;
            unsent = true;
            // We left the party while the spend was awaiting: these seats are gone.
            if (this.partyGeneration !== generation) return null;
            const bettingPoolId = pool ? this.betting.lock(this._seats(), this._ruleset()) : null;
            if (pool && !bettingPoolId) return null;
            const payload: DojoStartPayload = {
                ...(bettingPoolId ? { bettingPoolId } : {}),
                seed,
                ruleset: this._ruleset(),
                seats: [...this._seats()],
            };
            const awaiting = new Map<string, number>();
            for (const peer of this.session.peers()) {
                const seq = this.sendTo(peer.peerId, { k: 'start', start: payload }, now);
                // A spectator's copy is resent like any other, but only a SEAT
                // missing the start can make the match impossible.
                if (seq !== null && payload.seats.includes(peer.peerId)) awaiting.set(peer.peerId, seq);
            }
            this.inFlight = awaiting.size > 0 ? { payload, awaiting } : null;
            unsent = false;
            this._aborted.set(null);
            this._pending.set(payload);
            return payload;
        } finally {
            this.starting = false;
            if (unsent) this.abortStart('unsent');
        }
    }

    /** The arena consumed the pending start — clear it and the ready flags. */
    consumePendingStart(): DojoStartPayload | null {
        const pending = this._pending();
        this._pending.set(null);
        this._ready.set(new Set());
        return pending;
    }

    /**
     * Resend what is due; give up on what has run out of tries. Driven by the
     * lobby's own timer while anything is unacked — public so a spec can
     * drive it with its own clock.
     */
    sweep(now = Date.now()): void {
        if (this.disposed) return;
        this.handleUndelivered(this.links.sweep(now));
        if (!this.links.hasPending()) this.stopSweep();
    }

    // ─── receiving ───

    private receive(message: SparLobbyMessage, stamp: SparLinkStamp | null, from: string): void {
        for (const next of this.links.receive(from, message, stamp)) this.apply(next, from);
    }

    private apply(message: SparLobbyMessage, from: string): void {
        switch (message.k) {
            case 'rdy':
                this.applyReady(from, message.ready);
                return;
            case 'seat':
                if (this.lobbyHost() === this.session.selfId) this.decideSeat(from, message.take);
                return;
            case 'seats':
                this.adoptSeats(message.seats, from);
                return;
            case 'start':
                this.receiveStart(message.start, from);
                return;
            case 'abort':
                this.receiveAbort(message.seed);
                return;
        }
    }

    private acked(from: string, ack: { ep: number; seq: number }): void {
        this.links.acked(from, ack);
        const flight = this.inFlight;
        if (flight) {
            for (const [peerId, seq] of flight.awaiting) {
                if (!this.links.isPending(peerId, seq)) flight.awaiting.delete(peerId);
            }
            // Every seat has the start: from here on the arena owns the match.
            if (flight.awaiting.size === 0) this.inFlight = null;
        }
        if (!this.links.hasPending()) this.stopSweep();
    }

    private applyReady(peerId: string, ready: boolean): void {
        const next = new Set(this._ready());
        if (ready) next.add(peerId);
        else next.delete(peerId);
        this._ready.set(next);
    }

    private receiveStart(payload: DojoStartPayload, from: string): void {
        const pool = this.betting.pool();
        if (this.betting.active() && (from !== pool?.host || payload.bettingPoolId !== pool.id))
            return;
        // A peer's payload is untrusted JSON: normalize the ruleset and
        // keep only seats we can actually see, so a malformed opener
        // cannot seat a ghost or smuggle an out-of-range level cap
        const known = new Set([
            this.session.selfId,
            ...this.session.peers().map(p => p.peerId),
        ]);
        const seed = Math.floor(payload.seed) || 1;
        this.heardStarts.add(seed);
        this._pending.set({
            bettingPoolId: payload.bettingPoolId,
            seed,
            ruleset: normalizeRuleset(payload.ruleset),
            seats: (Array.isArray(payload.seats) ? payload.seats : []).filter(id => known.has(id)),
        });
    }

    /**
     * The opener called its start off. A start we never heard needs nothing
     * — we never left the lobby — so it is not even announced.
     */
    private receiveAbort(seed: number): void {
        if (!this.heardStarts.has(seed)) return;
        if (this._pending()?.seed === seed) this._pending.set(null);
        this._aborted.set({ seed });
    }

    // ─── the seat list ───

    private requestSeat(take: boolean): boolean {
        const host = this.lobbyHost();
        if (host === this.session.selfId) {
            this.decideSeat(host, take);
            return this.isSeated(host) === take;
        }
        this._seatRequest.set(take ? 'take' : 'leave');
        this.sendTo(host, { k: 'seat', take });
        return true;
    }

    /**
     * Lobby host only: grant or refuse one request, in arrival order. Either
     * way the requester is sent the list, so a refusal is an answer too.
     */
    private decideSeat(peerId: string, take: boolean): void {
        const seats = this._seats();
        let next = seats;
        if (take && !seats.includes(peerId) && seats.length < SPAR_MAX_SEATS && !this.betting.active()) {
            next = [...seats, peerId];
        } else if (!take && seats.includes(peerId) && !this.betting.active()) {
            next = seats.filter(id => id !== peerId);
        }
        if (next !== seats) this.publishSeats(next);
        else if (peerId !== this.session.selfId) this.sendTo(peerId, { k: 'seats', seats });
    }

    private publishSeats(seats: string[]): void {
        this.freshHost = false;
        this._seats.set(seats);
        for (const peer of this.session.peers()) this.sendTo(peer.peerId, { k: 'seats', seats });
    }

    /**
     * Render the host's list. A list is taken from the peer we elect host,
     * or from anyone whose id sorts below it — that is a host we have not
     * seen the presence of yet, and will elect the moment we do. A fresh
     * host (a joiner that sorted first) adopts the previous host's handover
     * and republishes it as its own.
     */
    private adoptSeats(seats: string[], from: string): void {
        const host = this.lobbyHost();
        const iAmHost = host === this.session.selfId;
        if (iAmHost ? !this.freshHost : from > host) return;
        this._seatRequest.set(null);
        if (iAmHost) this.publishSeats(seats);
        else this._seats.set(seats);
    }

    // ─── membership ───

    private onPeerJoined(peerId: string): void {
        // Presence has not arrived yet, so the election here is still the
        // pre-join one: the host we were is the host that hands over.
        if (this.lobbyHost() === this.session.selfId && !this.freshHost) {
            this.sendTo(peerId, { k: 'seats', seats: this._seats() });
        }
        if (this.isReady(this.session.selfId)) this.sendTo(peerId, { k: 'rdy', ready: true });
    }

    private onPeerLeft(peerId: string): void {
        const undelivered = this.links.forget(peerId);
        const next = new Set(this._ready());
        next.delete(peerId);
        this._ready.set(next);
        if (this.inFlight?.awaiting.has(peerId)) {
            // A seat left before its start landed: that match cannot happen.
            this.abortStart();
        }
        const seats = this._seats().filter(id => id !== peerId);
        if (this.lobbyHost() === this.session.selfId) {
            if (seats.length !== this._seats().length || this.freshHost) this.publishSeats(seats);
        } else {
            this._seats.set(seats);
        }
        // Our seat request went to a host that is gone: ask the new one.
        const request = undelivered.find(entry => entry.message.k === 'seat');
        if (request?.message.k === 'seat') {
            this._seatRequest.set(null);
            this.requestSeat(request.message.take);
        }
    }

    private leftParty(): void {
        this.partyGeneration++;
        this.links.reset();
        this.stopSweep();
        // Before the seats go: the match they were starting cannot happen now.
        this.abortStart('left');
        this.heardStarts.clear();
        this.freshHost = true;
        this._seats.set([]);
        this._ready.set(new Set());
        this._seatRequest.set(null);
    }

    // ─── delivery ───

    private sendTo(to: string, message: SparLobbyMessage, now = Date.now()): number | null {
        if (this.disposed) return null;
        const seq = this.links.send(to, message, now);
        if (seq !== null) this.startSweep();
        return seq;
    }

    private handleUndelivered(undelivered: SparUndelivered[]): void {
        for (const entry of undelivered) {
            if (entry.message.k === 'seat') this._seatRequest.set(null);
            if (
                entry.message.k === 'start' &&
                this.inFlight?.payload.seed === entry.message.start.seed &&
                this.inFlight.awaiting.has(entry.to)
            ) {
                this.abortStart();
            }
        }
    }

    /**
     * The one compensation path for a ticket that was spent on a match that
     * will not happen (doc 39 §2.11 part 3, doc 62 §10.5). The ticket is
     * credited back exactly once and NO result is written anywhere.
     *
     * For a start that went out (`unacked`, `left`) the in-flight record is
     * what makes it exactly once: it is taken here, so a second call finds
     * nothing. The betting pool locked for it is voided and our own arena is
     * told to stand down; on `unacked` every peer is told too (reliably). On
     * `left` nobody is — the links are already reset, and a send would re-arm
     * the sweep for a lobby we no longer belong to.
     *
     * `unsent` is the spend `start()` could not follow with a send. Nothing
     * reached a peer and no pool was locked, so only the ticket comes back;
     * `start()` calls it once, from its `finally`.
     */
    private abortStart(how: StartAbort = 'unacked'): void {
        if (how !== 'unsent') {
            const flight = this.inFlight;
            if (!flight) return;
            this.inFlight = null;
            const { seed, bettingPoolId } = flight.payload;
            if (how === 'unacked') {
                for (const peer of this.session.peers()) this.sendTo(peer.peerId, { k: 'abort', seed });
            }
            if (bettingPoolId && this.betting.pool()?.id === bettingPoolId) this.betting.cancel();
            if (this._pending()?.seed === seed) this._pending.set(null);
            this._aborted.set({ seed });
        }
        void this.records
            .refundDojoTickets()
            .then(record => this._tickets.set(record))
            .catch(this.crashReports.reportRejection('DojoSessionService.abortStart'));
    }

    /**
     * Our injector was destroyed: stop the timer, drop the outbox and let go
     * of the session's lobby channels (only if they are still ours — a newer
     * lobby may have taken them).
     */
    private dispose(): void {
        this.disposed = true;
        this.stopSweep();
        this.links.reset();
        this.inFlight = null;
        if (this.session.onSparLobby === this.onLobby) this.session.onSparLobby = undefined;
        if (this.session.onSparAck === this.onAck) this.session.onSparAck = undefined;
        if (this.session.onSparLobbyPeer === this.onLobbyPeer) this.session.onSparLobbyPeer = undefined;
    }

    private startSweep(): void {
        if (this.disposed) return;
        this.sweepTimer ??= setInterval(() => this.sweep(), SPAR_LOBBY_SWEEP_MS);
    }

    private stopSweep(): void {
        if (this.sweepTimer === null) return;
        clearInterval(this.sweepTimer);
        this.sweepTimer = null;
    }
}
