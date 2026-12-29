import { DestroyRef, Injectable, computed, effect, inject, signal, untracked } from '@angular/core';
import { mirrorOf, toBase64 } from '@singularity/pmd-contracts';
import { SparBettingService } from './spar-betting.service';
import { PartySessionService } from './party-session.service';
import { ServerClock } from '../../../core/services/clock/server-clock.service';
import { ACCOUNT_RESTRICTION } from '../../../core/services/online/account-restriction';
import { TownRecordsService } from '../../../core/services/town-ledger/town-records.service';
import { CrashReportService } from '../../../core/services/crash-report/crash-report.service';
import { RegistryService } from '../../../core/services/registry/registry.service';
import { SaveService } from '../../../core/services/save/save.service';
import { SparLobbyLinks } from './spar-lobby-link';
import type { SparAbortCause, SparLinkStamp, SparLobbyMessage, SparUndelivered } from './spar-lobby-link';
import {
    admitSeal,
    attRef,
    declDigest,
    mintSparNonce,
    proofBytes,
    SealBook,
} from '../lib/dojo-seal';
import type {
    SealDeclaration,
    SealedSeat,
    SealStatus,
    SparRefuseReason,
    SparSeal,
} from '../lib/dojo-seal';
import type { DojoRuleset } from '../lib/dojo-ruleset';
import {
    DOJO_DEFAULT_RULESET,
    normalizeRuleset,
    seatRangeForMode,
    teamsForSeats,
} from '../lib/dojo-ruleset';
import type { DojoStartPayload } from '../lib/protocol';
import { electHost } from '../lib/host-election';
import {
    canSpendDojoTickets,
    emptyDojoRecord,
    ticketsEarnableToday,
} from '../../../shared/lib/records/dojo-tickets';
import type { PmdDojoRecord } from '../../../shared/lib/records/dojo-tickets';

/** Why the lobby will not start a match yet — each maps to a keyed line. */
export type SparBlockReason =
    | 'betting-host'
    | 'no-party'
    | 'seats'
    | 'seats-over'
    | 'opener'
    | 'not-ready'
    | 'tickets'
    | 'unattested'
    /** Our own fighter is not the one the Guild last synced (doc 62 §7). */
    | 'unsynced'
    /** No seal is possible on this client: signed out, no attestation, no key. */
    | 'seal-unavailable';

/** Why our OWN seat could not be sealed — the three lines doc 62 §7 gives a seat. */
type SelfRefusal = Extract<SparBlockReason, 'unattested' | 'unsynced' | 'seal-unavailable'>;

/**
 * What a failed self-check of our own seal says to the player (doc 62 §7).
 * A status missing here is not a self-refusal: `stale-nonce` means a newer
 * seat list is already re-sealing, and `duplicate-user` (a second tab on the
 * same account) is the book refusing BOTH seats, not this client's fault.
 */
const SELF_REFUSAL: Partial<Record<SealStatus, SelfRefusal>> = {
    // The fighter has no row: an unregistered Pokémon is Chansey's ledger line.
    'no-row': 'unattested',
    // The fighter changed since the last synced save (level, moves, item, evolution).
    'row-mismatch': 'unsynced',
    'unsynced-row': 'unsynced',
    'mirror-mismatch': 'unsynced',
    // Nothing here can prove anything: no key, no usable attestation.
    'no-key': 'seal-unavailable',
    malformed: 'seal-unavailable',
    'bad-signature': 'seal-unavailable',
    expired: 'seal-unavailable',
    'no-attestation': 'seal-unavailable',
    'legacy-attestation': 'seal-unavailable',
    'att-mismatch': 'seal-unavailable',
    'bad-proof': 'seal-unavailable',
};

/** Our last sent seal, and the digest the dedupe compares. */
interface OwnSeal {
    seal: SparSeal;
    declDigest: string;
}

/** `setTimeout`'s ceiling; a later expiry just re-arms when this fires. */
const MAX_TIMER_MS = 2 ** 31 - 1;

/** How often the lobby links are swept; the resend interval itself is 2 s. */
const SPAR_LOBBY_SWEEP_MS = 500;

/** The widest seat list any mode allows (FFA). The lobby host caps takes here. */
const SPAR_MAX_SEATS = seatRangeForMode('ffa').max;

/**
 * How a start that already spent its ticket is called off (`abortStart`):
 * - `unacked` — sent, and a seat never acknowledged it or left first: tell
 *   the party to stand down;
 * - `refused` — sent, and a seat answered that it will not enter (doc 62
 *   §10.5): the same, and the party is told why;
 * - `left` — sent, and then WE left the party: there is nobody left to tell;
 * - `unsent` — spent, but nothing was sent: only the ticket comes back.
 */
type StartAbort = 'unacked' | 'refused' | 'left' | 'unsent';

/** The last start the opener sent. */
interface SentStart {
    payload: DojoStartPayload;
    /**
     * Seated peer → the seq its copy of `dojoStart` went out as, until that
     * peer acks it. Empty once every seat has it — but the start is kept: a
     * seat's `refuse` rides behind its ack, so it lands after this empties.
     */
    awaiting: Map<string, number>;
}

/**
 * What a start stands on (doc 62 §10.5): the room, the lobby nonce, the seat
 * list and every seat's verified seal, read at one instant. The opener
 * captures it before the spend and requires it unchanged after.
 */
interface StartBacking {
    epoch: number;
    n: string;
    seats: readonly string[];
    sealed: Readonly<Record<string, SealedSeat>>;
}

const sameBacking = (a: StartBacking, b: StartBacking | null): boolean =>
    b !== null &&
    a.epoch === b.epoch &&
    a.n === b.n &&
    a.seats.length === b.seats.length &&
    a.seats.every((id, i) => id === b.seats[i] && a.sealed[id].declDigest === b.sealed[id]?.declDigest);

/** Each seat's declaration, copied: nothing the book does afterwards reaches it. */
const freezeFighters = (
    sealed: Readonly<Record<string, SealedSeat>>,
): Readonly<Record<string, SealDeclaration>> =>
    Object.freeze(
        Object.fromEntries(
            Object.entries(sealed).map(([id, seat]) => [id, Object.freeze(structuredClone(seat.decl))]),
        ),
    );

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
 * THE SEAT SEAL (doc 62 §10.5). `seatAttested` reads one `SealBook`,
 * synchronously. Every seat proves itself with a seal: the server's
 * attestation naming its device key, and that key's signature over this
 * lobby's nonce, the sender's peer id and the one Pokémon it fields. The
 * lobby host mints the nonce inside every `publishSeats`, so any seat change
 * voids every seal and each seat re-seals over the new one. A seal that
 * arrives over a nonce we have not adopted yet is parked until the seat
 * list carrying it lands.
 *
 * Presence `dsv: 1` is the capability. `seal` (and lane 5's `refuse`) go
 * only to peers advertising it, so an older build never decodes a kind it
 * would drop unacked; and a peer without it never holds a seal, so its seat
 * fails closed as `unattested`. A legacy host sends no nonce at all, so in
 * its lobby nobody can seal and every dsv client shows `unattested`.
 *
 * Ready is gated on the book: we will not set ready, and drop the ready we
 * hold, while any seat lacks a verified seal. That is what stops a legacy
 * opener (whose `seatAttested` is still always true) spending a ticket on a
 * match with a dsv seat in it.
 *
 * START FRESHNESS (doc 62 §10.5, lane 5). The opener checks every seal
 * before it spends, and again after the spend's await; the start carries
 * the nonce and each seat's `declDigest`. A receiver enters only a start its
 * OWN book backs, seat for seat, at receipt; otherwise it stays in the lobby
 * and, if it is a seat and the opener speaks the seal, sends `refuse`, which
 * the opener treats exactly like a seat that never got the start. Either
 * side freezes the fighters it backed (`frozenFighters`) at that moment.
 *
 * Nothing outside the Spar lobby reads the book: solo mazes, the solo dojo,
 * the roster, cooperative dungeons, menus and the offline save never ask.
 */
@Injectable({ providedIn: 'root' })
export class DojoSessionService {
    readonly betting = inject(SparBettingService);
    private starting = false;
    private readonly session = inject(PartySessionService);
    private readonly records = inject(TownRecordsService);
    private readonly clock = inject(ServerClock);
    private readonly crashReports = inject(CrashReportService);
    private readonly registry = inject(RegistryService);
    private readonly save = inject(SaveService);
    private readonly restriction = inject(ACCOUNT_RESTRICTION);

    private readonly _ruleset = signal<DojoRuleset>(DOJO_DEFAULT_RULESET);
    /** Seated peer ids in seat order — the lobby host's list. Seat 0 opens. */
    private readonly _seats = signal<string[]>([]);
    private readonly _ready = signal<ReadonlySet<string>>(new Set());
    private readonly _tickets = signal<PmdDojoRecord>(emptyDojoRecord());
    /** The match the arena should build, set by dojoStart (ours or a peer's). */
    private readonly _pending = signal<DojoStartPayload | null>(null);
    /** Our own seat request still waiting for the host's answer. */
    private readonly _seatRequest = signal<'take' | 'leave' | null>(null);
    /** The last start that was called off, and why (doc 39 §2.11 part 3, doc 62 §7). */
    private readonly _aborted = signal<{ seed: number; why: SparAbortCause } | null>(null);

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
    /** The last start we sent, until the next one, a refusal, or we leave. */
    private sent: SentStart | null = null;
    /** The fighters the last start sent or entered froze, by its seed (`frozenFighters`). */
    private frozen: { seed: number; fighters: Readonly<Record<string, SealDeclaration>> } | null = null;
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

    // ─── the seat seal (doc 62 §10.5) ───

    /** Who holds a verified seal over the current nonce. */
    private readonly book = new SealBook();
    /** Moves with every change to the book, so a computed over `blockReason` follows it. */
    private readonly _bookRev = signal(0);
    /** The `connectionEpoch` the book belongs to; a move clears it. */
    private bookEpoch: number;
    /** Per peer, its newest seal over a nonce we have not adopted yet. */
    private readonly parked = new Map<string, SparSeal>();
    /** Peers whose `dsv` we have already answered with our seal. */
    private readonly dsvSeen = new Set<string>();
    /** What we last sent; null when we stand behind no seal. */
    private ownSeal: OwnSeal | null = null;
    /** Bumped by every seal attempt and every reset; only the newest attempt may write. */
    private sealAttempt = 0;
    private readonly _selfRefusal = signal<SelfRefusal | null>(null);
    private expiryTimer: ReturnType<typeof setTimeout> | null = null;
    /**
     * The fighter as our presence describes it. A cheap prompt to re-check,
     * never the proof — the re-check reads the save. A leader swap or an
     * evolution re-announces the species; a level-up in a maze patches the
     * level; moves ride `mvs`.
     */
    private readonly fielded = computed(() => {
        const self = this.session.localPresence();
        return [self.species, self.shiny, self.level, self.mvs].join('|');
    });

    constructor() {
        // The sweep interval only stops itself once nothing is unacked, so an
        // injector torn down mid-handshake (a spec's TestBed reset, an app
        // teardown) left it firing against a dead session — which is how it
        // threw inside an unrelated spec file and held the pointer bump.
        // dispose() stops it and makes sure nothing re-arms it.
        inject(DestroyRef).onDestroy(() => this.dispose());
        this.bookEpoch = this.session.connectionEpoch();
        this.book.setEpoch(this.bookEpoch);
        // A peer's first dsv: it can read seals now, so it gets ours (§10.5).
        effect(() => {
            const capable = this.session.peers().filter(peer => peer.dsv === 1).map(peer => peer.peerId);
            untracked(() => this.onSealCapable(capable));
        });
        // Our fighter changed while seated, or the attestation did (a save
        // push landed, a sign-in): re-sign over it, or refuse it.
        effect(() => {
            this.fielded();
            this.registry.attestationPayload();
            untracked(() => {
                if (this.holdsSeat()) this.resealSelf();
            });
        });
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
     * Doc 62 §4: does this seat hold a verified seal over the current nonce,
     * unexpired NOW? A synchronous read of the book — a verification still
     * running counts as no. A peer without `dsv` never does (it fails closed).
     */
    seatAttested(peerId: string): boolean {
        this._bookRev();
        if (this.session.connectionEpoch() !== this.bookEpoch) return false;
        if (peerId !== this.session.selfId && !this.speaksSeal(peerId)) return false;
        return this.book.isEligible(peerId, Date.now());
    }

    /**
     * The fighters the start with this seed froze (doc 62 §10.6 lane 6):
     * each seat's verified declaration, copied when the start was sent or
     * received. A later seal, withdrawal or expiry in the book never alters
     * it. Null for a start this client did not send or enter.
     */
    frozenFighters(seed: number): Readonly<Record<string, SealDeclaration>> | null {
        return this.frozen?.seed === seed ? this.frozen.fighters : null;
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
        this.syncEpoch();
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
     * Returns false when the request is refused before it leaves, as it is
     * while our account is restricted: the server signs no fighter for one,
     * and a signature from before lasts out its day.
     */
    takeSeat(): boolean {
        if (this.restriction.restricted()) return false;
        if (this.betting.active() || this.isSeated(this.session.selfId)) return false;
        if (this._seatRequest() !== null) return false;
        return this.requestSeat(true);
    }

    /** Stand up (and stop being ready — ready means "ready in this seat"). */
    leaveSeat(): void {
        if (this.betting.active() || this._seatRequest() !== null) return;
        if (!this.isSeated(this.session.selfId)) return;
        // Withdraw before the request: no seal of ours may outlive the seat.
        this.sealAttempt++;
        this._selfRefusal.set(null);
        this.withdrawSelf();
        this.requestSeat(false);
        if (this.isReady(this.session.selfId)) this.setSelfReady(false);
    }

    /**
     * Toggle our own ready flag and tell the party. Ready is refused while
     * any seat lacks a verified seal (doc 62 §10.5). Pressing it re-checks
     * our own fighter against the save first: a fighter that changed since
     * the seal drops the ready again, and a seal that failed gets another try.
     */
    setSelfReady(ready: boolean): void {
        // A seat taken before the restriction does not fight under it.
        if (ready && this.restriction.restricted()) return;
        if (ready && this.holdsSeat()) this.resealSelf();
        if (ready && !this.everySeatSealed()) return;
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
        // Before the opener check: ready is gated on every seal, so an
        // unsealed seat is what holds up EVERY seat, not just the opener.
        const sealed = this.sealBlock(seats);
        if (sealed !== null) return sealed;
        // One opener, so one ticket: two seated peers pressing Start at once
        // would otherwise both pay (audit F5). A pool's host starts a pool.
        if (!betting && seats[0] !== this.session.selfId) return 'opener';
        if (seats.some(id => !this.isReady(id))) return 'not-ready';
        if (!canSpendDojoTickets(this._tickets())) return 'tickets';
        return null;
    }

    /**
     * Open the match (doc 62 §10.5 "Start"): check every seal, spend one dojo
     * ticket, check again, then send `dojoStart`.
     *
     * 1. `blockReason()`, then the self-check (our fighter re-read from the
     *    save), then every seat's verified seal over the current nonce. That
     *    is captured — room epoch, nonce, seat list, each `declDigest`.
     * 2. Only then the spend, so a match can never exist that a ticket did
     *    not pay for, and a ticket is never spent on seals already stale.
     * 3. The capture again after the spend's await: any seat change, new or
     *    withdrawn seal, expiry or room change in between and nothing is sent.
     * 4. The betting lock.
     * 5. The send, carrying the nonce and the seals, so every seat can tell
     *    whether its own book backs the same fighters.
     *
     * Every failure after a successful spend credits it back through
     * `abortStart`: anything in 3 or 4, leaving the party while the spend was
     * still awaiting (nothing is sent then), a seat that never acknowledges
     * the start or refuses it, and leaving with it in flight. The ticket
     * comes off the dojo's one balance, the same tickets the training mazes
     * mint. `seed` comes from the caller (the hub passes the run seed it
     * already rolled) so this stays free of ambient randomness.
     */
    async start(seed: number, now = Date.now()): Promise<DojoStartPayload | null> {
        // One start at a time: a second press while the first is still
        // waiting for its acks would spend a second ticket on the same seats.
        if (this.blockReason() !== null || this.inFlight() !== null) return null;
        this.starting = true;
        const pool = this.betting.active() ? this.betting.pool() : null;
        const generation = this.partyGeneration;
        /** A ticket came off the ledger and no `dojoStart` has gone out for it yet. */
        let unsent = false;
        try {
            const backing = await this.verifyBeforeSpend();
            if (!backing || this.partyGeneration !== generation) return null;
            const { record, spent } = await this.records.spendDojoTickets();
            this._tickets.set(record);
            if (!spent) return null;
            unsent = true;
            // We left the party while the spend was awaiting: these seats are gone.
            if (this.partyGeneration !== generation) return null;
            // Nothing the seals stand on may have moved across the await.
            this.syncEpoch();
            if (!sameBacking(backing, this.startBacking(Date.now()))) return null;
            const bettingPoolId = pool ? this.betting.lock(this._seats(), this._ruleset()) : null;
            if (pool && !bettingPoolId) return null;
            const payload: DojoStartPayload = {
                ...(bettingPoolId ? { bettingPoolId } : {}),
                seed,
                ruleset: this._ruleset(),
                seats: [...backing.seats],
                n: backing.n,
                seals: Object.fromEntries(backing.seats.map(id => [id, backing.sealed[id].declDigest])),
            };
            const awaiting = new Map<string, number>();
            for (const peer of this.session.peers()) {
                const seq = this.sendTo(peer.peerId, { k: 'start', start: payload }, now);
                // A spectator's copy is resent like any other, but only a SEAT
                // missing the start can make the match impossible.
                if (seq !== null && payload.seats.includes(peer.peerId)) awaiting.set(peer.peerId, seq);
            }
            this.sent = { payload, awaiting };
            unsent = false;
            this.frozen = { seed, fighters: freezeFighters(backing.sealed) };
            this._aborted.set(null);
            this._pending.set(payload);
            return payload;
        } finally {
            this.starting = false;
            if (unsent) this.abortStart('unsent');
        }
    }

    /**
     * Start step 1 past `blockReason()`: our own fighter against the save,
     * then every seat's seal. Null refuses the start before anything is
     * spent — including when the self-check had to re-seal, because every
     * peer must verify that new seal before it can back a start.
     */
    private async verifyBeforeSpend(): Promise<StartBacking | null> {
        if (this.isSeated(this.session.selfId)) {
            const before = this.ownSeal;
            if (!(await this.sealSelf()) || this.ownSeal !== before) return null;
        }
        this.syncEpoch();
        return this.startBacking(Date.now());
    }

    /**
     * The current seat list's backing, or null if any seat lacks a verified,
     * unexpired seal at `now` (or ours is self-refused).
     */
    private startBacking(now: number): StartBacking | null {
        const n = this.book.currentNonce;
        if (n === null) return null;
        if (this.isSeated(this.session.selfId) && this._selfRefusal() !== null) return null;
        const seats = [...this._seats()];
        const sealed = this.sealedSeats(seats, now);
        return sealed && { epoch: this.bookEpoch, n, seats, sealed };
    }

    /**
     * Every seat's verified seal at `now`, or null if any seat has none: a
     * pending verification, an expired or withdrawn seal and a peer without
     * `dsv` all count as none. Synchronous — the book as it stands.
     */
    private sealedSeats(seats: readonly string[], now: number): Record<string, SealedSeat> | null {
        if (seats.length === 0 || this.session.connectionEpoch() !== this.bookEpoch) return null;
        const sealed: Record<string, SealedSeat> = {};
        for (const id of seats) {
            if (id !== this.session.selfId && !this.speaksSeal(id)) return null;
            const seat = this.book.sealOf(id, now);
            if (!seat) return null;
            sealed[id] = seat;
        }
        return sealed;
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
        this.syncEpoch();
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
                this.adoptSeats(message.seats, message.n ?? null, from);
                return;
            case 'start':
                this.receiveStart(message.start, from);
                return;
            case 'abort':
                this.receiveAbort(message.seed, message.why ?? 'unacked');
                return;
            case 'seal':
                this.admit(from, message.seal);
                return;
            case 'refuse':
                this.receiveRefuse(message.seed, from);
                return;
        }
    }

    private acked(from: string, ack: { ep: number; seq: number }): void {
        this.links.acked(from, ack);
        // Every seat that has the start stops counting toward an unacked
        // abort. Once none is left the arena owns the match; only a seat's
        // refusal can still call it off.
        const awaiting = this.sent?.awaiting ?? new Map<string, number>();
        for (const [peerId, seq] of awaiting) {
            if (!this.links.isPending(peerId, seq)) awaiting.delete(peerId);
        }
        if (!this.links.hasPending()) this.stopSweep();
    }

    /** The start we sent, while some seat has not acknowledged it yet. */
    private inFlight(): SentStart | null {
        return this.sent !== null && this.sent.awaiting.size > 0 ? this.sent : null;
    }

    private applyReady(peerId: string, ready: boolean): void {
        const next = new Set(this._ready());
        if (ready) next.add(peerId);
        else next.delete(peerId);
        this._ready.set(next);
    }

    /**
     * A peer's start. It is entered only when OUR book backs it at receipt
     * (doc 62 §10.5): every seat holds a verified, unexpired seal — a
     * verification still running does not — and the start's nonce and
     * `seals` are exactly ours. Otherwise nothing is entered. A seat tells a
     * dsv opener with `refuse`, which calls the match off and refunds; a
     * legacy opener could not decode one, so it is sent nothing, and its
     * ticket is lost on its own build (the one residual §10.5 names). A
     * spectator never refuses: it is not a seat the match waits on.
     */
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
        const seats = Array.isArray(payload.seats) ? payload.seats : [];
        const backed = this.backs(payload, seats, Date.now());
        if (!backed.ok) {
            if (seats.includes(this.session.selfId) && this.speaksSeal(from)) {
                // Heard, so the opener's abort for it is shown when it lands.
                this.heardStarts.add(seed);
                this.sendTo(from, { k: 'refuse', seed: payload.seed, reason: backed.reason });
            }
            return;
        }
        this.heardStarts.add(seed);
        this.frozen = { seed, fighters: freezeFighters(backed.sealed) };
        this._pending.set({
            bettingPoolId: payload.bettingPoolId,
            seed,
            ruleset: normalizeRuleset(payload.ruleset),
            seats: seats.filter(id => known.has(id)),
            n: payload.n,
            seals: payload.seals,
        });
    }

    /**
     * Does our book back this start, now? `unattested`: some seat has no
     * verified seal here. `stale`: every seat has one, but the start names a
     * different nonce or a different fighter than ours — or, from a legacy
     * opener, none at all. The reason is a diagnostic only.
     */
    private backs(
        start: DojoStartPayload,
        seats: readonly string[],
        now: number,
    ): { ok: true; sealed: Record<string, SealedSeat> } | { ok: false; reason: SparRefuseReason } {
        this.syncEpoch();
        const sealed = this.sealedSeats(seats, now);
        if (!sealed) return { ok: false, reason: 'unattested' };
        const seals = start.seals ?? {};
        const fresh =
            start.n !== undefined &&
            start.n === this.book.currentNonce &&
            Object.keys(seals).length === new Set(seats).size &&
            seats.every(id => seals[id] === sealed[id].declDigest);
        return fresh ? { ok: true, sealed } : { ok: false, reason: 'stale' };
    }

    /**
     * The opener called its start off. A start we never heard needs nothing
     * — we never left the lobby — so it is not even announced.
     */
    private receiveAbort(seed: number, why: SparAbortCause): void {
        if (!this.heardStarts.has(seed)) return;
        if (this._pending()?.seed === seed) this._pending.set(null);
        this._aborted.set({ seed, why });
    }

    /** A seat will not enter our start: called off exactly like a seat that never got it. */
    private receiveRefuse(seed: number, from: string): void {
        const sent = this.sent;
        if (sent?.payload.seed !== seed || !sent.payload.seats.includes(from)) return;
        this.abortStart('refused');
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
        // The unchanged list, under the CURRENT nonce: a refusal mints nothing.
        else if (peerId !== this.session.selfId) this.sendTo(peerId, this.seatsMessage(seats));
    }

    /** The one place a lobby nonce is minted (doc 62 §10.2b): every list we publish. */
    private publishSeats(seats: string[]): void {
        this.freshHost = false;
        this._seats.set(seats);
        this.adoptNonce(mintSparNonce());
        const message = this.seatsMessage(seats);
        for (const peer of this.session.peers()) this.sendTo(peer.peerId, message);
    }

    /** The host's list as it goes out, with the nonce we hold (none in a legacy host's lobby). */
    private seatsMessage(seats: string[]): SparLobbyMessage {
        const n = this.book.currentNonce;
        return n === null ? { k: 'seats', seats } : { k: 'seats', seats, n };
    }

    /**
     * Render the host's list. A list is taken from the peer we elect host,
     * or from anyone whose id sorts below it — that is a host we have not
     * seen the presence of yet, and will elect the moment we do. A fresh
     * host (a joiner that sorted first) adopts the previous host's handover
     * and republishes it as its own.
     */
    private adoptSeats(seats: string[], n: string | null, from: string): void {
        const host = this.lobbyHost();
        const iAmHost = host === this.session.selfId;
        if (iAmHost ? !this.freshHost : from > host) return;
        this._seatRequest.set(null);
        if (iAmHost) {
            this.publishSeats(seats);
            return;
        }
        this._seats.set(seats);
        this.adoptNonce(n);
    }

    // ─── membership ───

    private onPeerJoined(peerId: string): void {
        // Presence has not arrived yet, so the election here is still the
        // pre-join one: the host we were is the host that hands over.
        if (this.lobbyHost() === this.session.selfId && !this.freshHost) {
            this.sendTo(peerId, this.seatsMessage(this._seats()));
        }
        if (this.isReady(this.session.selfId)) this.sendTo(peerId, { k: 'rdy', ready: true });
    }

    private onPeerLeft(peerId: string): void {
        const undelivered = this.links.forget(peerId);
        const next = new Set(this._ready());
        next.delete(peerId);
        this._ready.set(next);
        // Its record and its attestation bytes; a rejoin is a new peer id.
        this.parked.delete(peerId);
        this.dsvSeen.delete(peerId);
        this.book.peerLeft(peerId);
        this.onBookMoved();
        if (this.sent?.awaiting.has(peerId)) {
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
        // A start every seat already has is the arena's, and is left alone.
        if (this.inFlight()) this.abortStart('left');
        this.sent = null;
        this.frozen = null;
        this.heardStarts.clear();
        this.freshHost = true;
        this._seats.set([]);
        this._ready.set(new Set());
        this._seatRequest.set(null);
        this.resetSeal();
    }

    // ─── delivery ───

    private sendTo(to: string, message: SparLobbyMessage, now = Date.now()): number | null {
        if (this.disposed) return null;
        // An older build's decoder drops these unacked and stalls the link (doc 62 §5.1).
        if ((message.k === 'seal' || message.k === 'refuse') && !this.speaksSeal(to)) return null;
        const seq = this.links.send(to, message, now);
        if (seq !== null) this.startSweep();
        return seq;
    }

    private handleUndelivered(undelivered: SparUndelivered[]): void {
        for (const entry of undelivered) {
            if (entry.message.k === 'seat') this._seatRequest.set(null);
            if (
                entry.message.k === 'start' &&
                this.sent?.payload.seed === entry.message.start.seed &&
                this.sent.awaiting.has(entry.to)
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
     * For a start that went out (`unacked`, `refused`, `left`) the sent
     * record is what makes it exactly once: it is taken here, so a second
     * call — a refusal after a give-up, a give-up after a refusal — finds
     * nothing. The betting pool locked for it is voided and our own arena is
     * told to stand down; on `unacked` and `refused` every peer is told too
     * (reliably), with the cause. On `left` nobody is — the links are
     * already reset, and a send would re-arm the sweep for a lobby we no
     * longer belong to.
     *
     * `unsent` is the spend `start()` could not follow with a send. Nothing
     * reached a peer and no pool was locked, so only the ticket comes back;
     * `start()` calls it once, from its `finally`.
     */
    private abortStart(how: StartAbort = 'unacked'): void {
        if (how !== 'unsent') {
            const flight = this.sent;
            if (!flight) return;
            this.sent = null;
            const { seed, bettingPoolId } = flight.payload;
            const why: SparAbortCause = how === 'refused' ? 'refused' : 'unacked';
            if (how !== 'left') {
                const abort: SparLobbyMessage =
                    how === 'refused' ? { k: 'abort', seed, why: 'refused' } : { k: 'abort', seed };
                for (const peer of this.session.peers()) this.sendTo(peer.peerId, abort);
            }
            if (bettingPoolId && this.betting.pool()?.id === bettingPoolId) this.betting.cancel();
            if (this._pending()?.seed === seed) this._pending.set(null);
            this._aborted.set({ seed, why });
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
        this.sent = null;
        // A verification resolving after this finds its record gone and writes nothing.
        this.resetSeal();
        if (this.session.onSparLobby === this.onLobby) this.session.onSparLobby = undefined;
        if (this.session.onSparAck === this.onAck) this.session.onSparAck = undefined;
        if (this.session.onSparLobbyPeer === this.onLobbyPeer) this.session.onSparLobbyPeer = undefined;
    }

    // ─── the seat seal ───

    /** Does this peer's presence advertise the seal protocol? */
    private speaksSeal(peerId: string): boolean {
        return this.session.peers().some(peer => peer.peerId === peerId && peer.dsv === 1);
    }

    /** Seated, and not on our way out of the seat. */
    private holdsSeat(): boolean {
        return this.isSeated(this.session.selfId) && this._seatRequest() !== 'leave';
    }

    private everySeatSealed(): boolean {
        return this._seats().every(id => this.seatAttested(id));
    }

    /**
     * The seal half of `blockReason`. Our own refusal first, when we are
     * seated, because it names the one fix that is ours to make; then any
     * seat without a verified seal (copied, legacy, bad, pending, expired).
     */
    private sealBlock(seats: readonly string[]): SparBlockReason | null {
        const own = this.isSeated(this.session.selfId) ? this._selfRefusal() : null;
        if (own !== null) return own;
        return seats.some(id => !this.seatAttested(id)) ? 'unattested' : null;
    }

    /** `connectionEpoch` moved under us: the book is another room's. */
    private syncEpoch(): void {
        const epoch = this.session.connectionEpoch();
        if (epoch === this.bookEpoch) return;
        this.bookEpoch = epoch;
        this.book.setEpoch(epoch);
        this.parked.clear();
        this.ownSeal = null;
        this.sealAttempt++;
        this.onBookMoved();
    }

    /** Leaving the party, or disposed: nothing of the seal survives. */
    private resetSeal(): void {
        this.sealAttempt++;
        this.ownSeal = null;
        this.parked.clear();
        this.dsvSeen.clear();
        this.book.setNonce(null);
        this.book.clear();
        this.bookEpoch = this.session.connectionEpoch();
        this.book.setEpoch(this.bookEpoch);
        this._selfRefusal.set(null);
        this.onBookMoved();
    }

    /**
     * A seat list was adopted or published. A new nonce voids every seal
     * (the book's own rule), lets in the seals parked for it, and re-seals
     * ours over it. The same nonce again (a refusal's resend) changes nothing.
     */
    private adoptNonce(n: string | null): void {
        if (n === this.book.currentNonce) {
            this.enforceReady();
            return;
        }
        this.book.setNonce(n);
        this.onBookMoved();
        for (const [peerId, seal] of [...this.parked]) {
            if (seal.n !== n) continue;
            this.parked.delete(peerId);
            this.admit(peerId, seal);
        }
        this.resealSelf();
    }

    /** A peer's `seal` (or its withdrawal): verify it, writing only under a current token. */
    private admit(from: string, seal: SparSeal | null): void {
        this.parked.delete(from);
        if (seal !== null && seal.n !== this.book.currentNonce) {
            // Over a seat list still on its way to us. Its older statement is
            // superseded either way; this one waits for the list.
            this.parked.set(from, seal);
            this.book.withdraw(from);
            this.onBookMoved();
            return;
        }
        const admitted = admitSeal(this.book, from, seal, { publicKey: this.registry.attestationPublicKey() });
        // `admitSeal` voids the old record synchronously, before any hashing.
        this.onBookMoved();
        admitted
            .then(() => {
                if (!this.disposed) this.onBookMoved();
            })
            .catch(this.crashReports.reportRejection('DojoSessionService.admit'));
    }

    /** Every peer that has just shown `dsv` gets the seal we stand behind. */
    private onSealCapable(capable: readonly string[]): void {
        if (this.disposed) return;
        for (const peerId of capable) {
            if (this.dsvSeen.has(peerId)) continue;
            this.dsvSeen.add(peerId);
            if (this.ownSeal) this.sendTo(peerId, { k: 'seal', seal: this.ownSeal.seal });
        }
    }

    private resealSelf(): void {
        this.sealSelf().catch(this.crashReports.reportRejection('DojoSessionService.sealSelf'));
    }

    /**
     * Our own seal (doc 62 §10.5): ticket 4's material, the save leader read
     * NOW and `mirrorOf` it, signed over the current nonce, then put through
     * the same checks a peer runs. Only a seal that passes is sent. The same
     * seal again (nonce, attestation and fighter all unchanged) sends nothing.
     *
     * Resolves true only when this attempt ran to the end and we stand behind
     * a seal for the fighter the save holds now — `start()`'s self-check. A
     * refusal, a newer attempt or a nonce that moved underneath is false.
     */
    private async sealSelf(): Promise<boolean> {
        if (this.disposed) return false;
        this.syncEpoch();
        const attempt = ++this.sealAttempt;
        const self = this.session.selfId;
        const n = this.book.currentNonce;
        // Not seated, or a legacy host that mints no nonce: nothing to seal over.
        if (!this.holdsSeat() || n === null) {
            this._selfRefusal.set(null);
            this.withdrawSelf();
            return false;
        }
        const current = () => !this.disposed && attempt === this.sealAttempt && n === this.book.currentNonce;
        const [material, leader] = await Promise.all([this.registry.sealMaterial(), this.save.getLeader()]);
        if (!current()) return false;
        if (!material.ok || !leader) return this.refuseSelf('seal-unavailable');
        const decl: SealDeclaration = {
            pokemonId: leader.id,
            species: leader.species,
            dexNo: leader.dexNo,
            shiny: leader.shiny === true,
            mirror: mirrorOf(leader),
        };
        const [ref, digest] = await Promise.all([attRef(material.response.payload), declDigest(decl)]);
        if (!current()) return false;
        const sent = this.ownSeal;
        const standing = this.book.statusOf(self, Date.now());
        if (
            sent?.seal.n === n &&
            sent.seal.attRef === ref &&
            sent.declDigest === digest &&
            (standing === 'eligible' || standing === 'duplicate-user')
        ) {
            return true;
        }
        let proof: string;
        try {
            proof = toBase64(await material.sign(proofBytes({ peer: self, n, att: ref, decl: digest })));
        } catch {
            // The account or its stored key moved on while we signed.
            return current() && this.refuseSelf('seal-unavailable');
        }
        if (!current()) return false;
        const seal: SparSeal = { n, attRef: ref, att: material.response, decl, proof };
        // The self-check: the same checks every peer will run, under our own id.
        const admitted = admitSeal(this.book, self, seal, { publicKey: this.registry.attestationPublicKey() });
        this.onBookMoved();
        await admitted;
        if (!current()) return false;
        this.onBookMoved();
        const status = this.book.statusOf(self, Date.now());
        // A registered fighter missing from the attestation was filed after it was signed.
        const refusal = status === 'no-row' && leader.registered === true ? 'unsynced' : SELF_REFUSAL[status];
        if (refusal) return this.refuseSelf(refusal);
        if (status !== 'eligible' && status !== 'duplicate-user') return false;
        this._selfRefusal.set(null);
        this.ownSeal = { seal, declDigest: digest };
        for (const peer of this.session.peers()) this.sendTo(peer.peerId, { k: 'seal', seal });
        return true;
    }

    /** A failed self-check: withdraw, drop ready, and say which line applies. Always false. */
    private refuseSelf(reason: SelfRefusal): false {
        this._selfRefusal.set(reason);
        this.withdrawSelf();
        this.enforceReady();
        return false;
    }

    /** We no longer stand behind a seal: `seal: null` to whoever had one from us. */
    private withdrawSelf(): void {
        const had = this.ownSeal !== null;
        this.ownSeal = null;
        this.book.withdraw(this.session.selfId);
        this.onBookMoved();
        if (!had) return;
        for (const peer of this.session.peers()) this.sendTo(peer.peerId, { k: 'seal', seal: null });
    }

    /** Ready is held only while every seat is sealed. */
    private enforceReady(): void {
        if (this.isReady(this.session.selfId) && !this.everySeatSealed()) this.setSelfReady(false);
    }

    /** The book moved: re-render, re-arm the expiry timer, re-judge our ready. */
    private onBookMoved(): void {
        this._bookRev.update(rev => rev + 1);
        this.armExpiry();
        this.enforceReady();
    }

    /** ONE timer, at the book's earliest `expiresAt`; reads re-check it anyway. */
    private armExpiry(): void {
        if (this.expiryTimer !== null) clearTimeout(this.expiryTimer);
        this.expiryTimer = null;
        const at = this.book.earliestExpiry();
        if (this.disposed || at === null) return;
        const wait = Math.min(Math.max(0, at - Date.now()), MAX_TIMER_MS);
        this.expiryTimer = setTimeout(() => this.onExpiry(), wait);
    }

    private onExpiry(): void {
        this.expiryTimer = null;
        if (this.disposed) return;
        const lapsed = this.book.expire(Date.now());
        this.onBookMoved();
        // Ours lapsed: a fresher attestation re-seals; none withdraws it.
        if (lapsed.includes(this.session.selfId)) this.resealSelf();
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
