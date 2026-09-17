import { Injectable, computed, inject, signal } from '@angular/core';
import { SparBettingService } from './spar-betting.service';
import { PartySessionService } from './party-session.service';
import { TownRecordsService } from '../town-records/town-records.service';
import type { DojoRuleset } from '../../../shared/lib/multiplayer/dojo-ruleset';
import {
    DOJO_DEFAULT_RULESET,
    normalizeRuleset,
    seatCountValid,
    seatRangeForMode,
    teamsForSeats,
} from '../../../shared/lib/multiplayer/dojo-ruleset';
import type { DojoStartPayload } from '../../../shared/lib/multiplayer/protocol';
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
    | 'not-ready'
    | 'tickets'
    | 'unattested';

/**
 * Sparring lobby (design doc 25 §6, doc 26 §3 seat list).
 *
 * This is the pre-match half: who is sitting down, which ruleset they agreed
 * on, and the one broadcast (`dojoStart`) that turns all of that into an
 * arena. The match itself lives on the floor-sync spine — see
 * FloorSyncService.startFloor(floor, sparring).
 *
 * OFFLINE (doc 21 §6 OFF-1): nothing here reads the network. With the server
 * down the Spar tab still opens, still lists seats, still spends from the
 * local ticket ledger, and still refuses an unattested seat — the refusal is
 * a keyed line, never an error dialog or a spinner. The only thing a missing
 * server costs is the party itself, and that is the WebRTC signaling layer's
 * `unavailable()` flag, which the tab reports plainly.
 *
 * T4's SeqTable lobby and T7b's guild-register attestation are not on this
 * branch yet. `seatAttested` is the seam both of them land on: it currently
 * answers "yes" for every seat and is the ONE place doc 28 §5 has to be
 * wired in — an unattested seat then refuses with Chansey's keyed line
 * without a single other change here.
 */
@Injectable({ providedIn: 'root' })
export class DojoSessionService {
    readonly betting = inject(SparBettingService);
    private starting = false;
    private readonly session = inject(PartySessionService);
    private readonly records = inject(TownRecordsService);

    private readonly _ruleset = signal<DojoRuleset>(DOJO_DEFAULT_RULESET);
    /** Seated peer ids in seat order. Seat 0 is the opener (always us). */
    private readonly _seats = signal<string[]>([]);
    private readonly _ready = signal<ReadonlySet<string>>(new Set());
    private readonly _tickets = signal<PmdDojoRecord>(emptyDojoRecord());
    /** The match the arena should build, set by dojoStart (ours or a peer's). */
    private readonly _pending = signal<DojoStartPayload | null>(null);

    readonly ruleset = this._ruleset.asReadonly();
    readonly seats = this._seats.asReadonly();
    readonly tickets = this._tickets.asReadonly();
    /** The agreed match waiting to be built into an arena floor. */
    readonly pendingStart = this._pending.asReadonly();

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
     * what moves it, exactly like the dojo dialog's own snapshot.
     */
    readonly ticketsEarnableToday = computed(() => ticketsEarnableToday(this._tickets()));

    /** Party peers with no seat — they watch, they never fight (doc 25 §6). */
    readonly spectators = computed(() => {
        const seated = new Set(this._seats());
        return this.session.peers().filter(peer => !seated.has(peer.peerId));
    });

    /** Seat → team id, derived from seat ORDER alone so everyone agrees. */
    readonly teams = computed(() => teamsForSeats(this._seats(), this._ruleset().mode));

    readonly seatRange = computed(() => seatRangeForMode(this._ruleset().mode));

    isReady(peerId: string): boolean {
        return this._ready().has(peerId);
    }

    isSeated(peerId: string): boolean {
        return this._seats().includes(peerId);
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
        this.session.onSparReady = (ready, fromPeerId) => {
            const next = new Set(this._ready());
            if (ready) next.add(fromPeerId);
            else next.delete(fromPeerId);
            this._ready.set(next);
        };
        this.session.onDojoStart = (payload, from) => {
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
            this._pending.set({
                bettingPoolId: payload.bettingPoolId,
                seed: Math.floor(payload.seed) || 1,
                ruleset: normalizeRuleset(payload.ruleset),
                seats: (payload.seats ?? []).filter(id => known.has(id)),
            });
        };
    }

    /** Refresh the ledger from the save (Spar tab open, match end). */
    async refreshTickets(now = new Date()): Promise<void> {
        this._tickets.set(await this.records.dojo(now));
    }

    setRuleset(patch: Partial<DojoRuleset>): void {
        if (this.betting.active()) return;
        const next = normalizeRuleset({ ...this._ruleset(), ...patch });
        this._ruleset.set(next);
        // A mode change can invalidate the seating (1v1 ← 2v2): trim rather
        // than silently starting a match with the wrong number of fighters
        const { max } = seatRangeForMode(next.mode);
        if (this._seats().length > max) this._seats.set(this._seats().slice(0, max));
    }

    /** Take a seat (self or a peer). Refused when the seats are full. */
    takeSeat(peerId: string): boolean {
        if (this.betting.active()) return false;
        if (this.isSeated(peerId)) return false;
        if (this._seats().length >= this.seatRange().max) return false;
        this._seats.set([...this._seats(), peerId]);
        return true;
    }

    leaveSeat(peerId: string): void {
        if (this.betting.active()) return;
        this._seats.set(this._seats().filter(id => id !== peerId));
    }

    /** Toggle our own ready flag and tell the party. */
    setSelfReady(ready: boolean): void {
        const next = new Set(this._ready());
        if (ready) next.add(this.session.selfId);
        else next.delete(this.session.selfId);
        this._ready.set(next);
        this.session.sendSparReady(ready);
    }

    /**
     * Why Start is disabled, or null when it is good to go. Returned as a
     * reason rather than a boolean so the UI can say WHICH thing is missing
     * — a greyed-out button that will not explain itself is the failure mode
     * this replaces.
     */
    blockReason(): SparBlockReason | null {
        if (!this.session.isActive()) return 'no-party';
        if (
            this.starting ||
            (this.betting.active() &&
                (this.betting.pool()?.host !== this.session.selfId ||
                    this.betting.pool()?.phase !== 'open'))
        )
            return 'betting-host';
        const seats = this._seats();
        if (!seatCountValid(seats, this._ruleset().mode)) return 'seats';
        if (seats.some(id => !this.seatAttested(id))) return 'unattested';
        if (seats.some(id => !this.isReady(id))) return 'not-ready';
        if (!canSpendDojoTickets(this._tickets())) return 'tickets';
        return null;
    }

    /**
     * Open the match: spend one dojo ticket, then broadcast `dojoStart`.
     *
     * The ticket is spent FIRST and the broadcast only follows a successful
     * spend, so a match can never exist that a ticket did not pay for. The
     * ticket comes off the dojo's one balance — the same tickets the training
     * mazes mint — so sparring and the mazes finally share a pool instead of
     * sharing a constant.
     * `seed` comes from the caller (the hub passes the run seed it already
     * rolled) so this stays free of ambient randomness.
     */
    async start(seed: number): Promise<DojoStartPayload | null> {
        if (this.blockReason() !== null) return null;
        this.starting = true;
        const pool = this.betting.active() ? this.betting.pool() : null;
        try {
            const { record, spent } = await this.records.spendDojoTickets();
            this._tickets.set(record);
            if (!spent) return null;
            const bettingPoolId = pool ? this.betting.lock(this._seats(), this._ruleset()) : null;
            if (pool && !bettingPoolId) return null;
            const payload: DojoStartPayload = {
                ...(bettingPoolId ? { bettingPoolId } : {}),
                seed,
                ruleset: this._ruleset(),
                seats: [...this._seats()],
            };
            this.session.broadcastDojoStart(payload);
            this._pending.set(payload);
            return payload;
        } finally {
            this.starting = false;
        }
    }

    /** The arena consumed the pending start — clear it and the ready flags. */
    consumePendingStart(): DojoStartPayload | null {
        const pending = this._pending();
        this._pending.set(null);
        this._ready.set(new Set());
        return pending;
    }
}
