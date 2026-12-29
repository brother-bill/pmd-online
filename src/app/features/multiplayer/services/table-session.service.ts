import { Injectable, computed, inject, signal } from '@angular/core';
import { PLAY_MINIGAMES } from '@singularity/pmd-contracts';
import type { YardPersona } from '../../../shared/config/yard-personas';
import { personasFor } from '../../../shared/config/yard-personas';
import { getYardGame } from '../../../shared/lib/minigames/yard-games';
import { personaMoveById } from '../../../shared/lib/minigames/yard-games';
import type {
    MinigameDef,
    MinigameFocus,
    MinigameOutcome,
    MinigamePick,
    MinigameView,
} from '../../../shared/lib/minigames/minigame-def';
import type { YardAward } from '../../../shared/lib/minigames/yard-tickets';
import type {
    TableEvent,
    TableHostOptions,
    TableIntent,
    TableSnapshot,
    TableState,
} from '../lib/seq-table';
import {
    TableHost,
    applyTableEvent,
    hasTableGap,
    initialTableState,
    seatIndexOf,
    tableStateHash,
} from '../lib/seq-table';
import { electHost } from '../lib/host-election';
import {
    allocate,
    createOutbox,
    dueAt,
    giveUpAt,
    rebaseOutbox,
    retireThrough,
} from '../lib/intent-outbox';
import type { Outbox, OutboxEntry, OutboxTiming } from '../lib/intent-outbox';
import {
    INTENT_RESEND_INTERVAL_MS,
    INTENT_RESEND_MAX_TRIES,
} from '../lib/protocol';
import { mplog } from '../lib/mp-debug';
import { BALANCE } from '../../../shared/config/balance.config';
import { PartySessionService } from './party-session.service';
import { MINIGAME_VISITS, type MinigameVisit } from '../../../core/services/play-numbers/minigame-visits';
import { SaveService } from '../../../core/services/save/save.service';
import { ServerClock } from '../../../core/services/clock/server-clock.service';
import { freshSeed } from '../../../shared/lib/util/rng';

/**
 * Owns the ONE table this client is sitting at (design doc 26 §2).
 *
 * The service is the transport and lifecycle around `seq-table.ts`: host
 * election and migration, the leave-grace clock, gap-driven snapshots, NPC
 * turns, and paying out the result. All the rules live in the pure layer.
 *
 * **Offline is the normal case, not the fallback** (doc 19 §7 / doc 21 §6).
 * With no party session this client simply IS the host: it validates its own
 * intents, applies its own events, and fills the other seats with personas.
 * Nothing here awaits the network, and there is no path that shows an error
 * dialog because a table could not reach anyone — the authored offline face
 * of the Play Yard is a game against the townsfolk, which is a real game.
 *
 * **MP-1** holds here because of the economics, NOT because the result is
 * recomputed locally. The `ended` event's outcome is the HOST's word: the
 * reducer applies it verbatim and `payOut` records it, so a host can assert a
 * loss (your `played` count rises, no tickets) or a win — and any peer who
 * says `tblHello` is an election candidate, so becoming host is not hard.
 * What bounds that is doc 26 §5: a P2P result earns no more than an honest
 * solo game, and the daily ticket cap bounds even that; yard tickets buy only
 * cosmetics. A NEW payout on this channel that is worth more than its solo
 * equivalent has to validate the outcome itself (audit 2026-09-11 F10).
 *
 * **Delivery (doc 39 §2.10).** Every intent — the host's own included — is
 * numbered and held in `outbox` until the log's `intentsSeen` covers it; the
 * sweep resends what is unacked (the floor's 2 s × 10) and, past that,
 * drops it and asks for a snapshot, whose watermark `rebaseOutbox` then
 * continues from. A host that has never acked anybody (an older build: its
 * state carries no `intentSeen`) gets unsequenced intents and no resends,
 * because it would apply every resend.
 */
/** The floor's resend cadence and give-up bound (doc 39 §2.5, owner Q6). */
const TABLE_INTENT_TIMING: OutboxTiming = {
    intervalMs: INTENT_RESEND_INTERVAL_MS,
    maxTries: INTENT_RESEND_MAX_TRIES,
};

@Injectable({ providedIn: 'root' })
export class TableSessionService {
    private readonly session = inject(PartySessionService);
    private readonly save = inject(SaveService);
    private readonly clock = inject(ServerClock);
    private readonly visits = inject(MINIGAME_VISITS);

    private def: MinigameDef<unknown, unknown> | null = null;
    private host: TableHost<unknown, unknown> | null = null;
    /** The open table's host hooks (a proposing lobby's, doc 45 §3.8); `{}` for the yard. */
    private hostOptions: TableHostOptions = {};
    /** Yard tables pay tickets at `over`; a table opened with `openCustom` pays its own way. */
    private paysYard = true;
    /** Peers who have said hello at this table (host election candidates). */
    private members = new Set<string>();
    /** peerId → first sweep that missed them; drives `BALANCE.yardLeaveGraceMs`. */
    private missingSince = new Map<string, number>();
    /**
     * This client means to hold a seat (it opened the table, or pressed Sit
     * since it last stood or spectated) — so a merge that hands us another
     * table's state without our seat in it sits us down again.
     */
    private wantsSeat = false;
    private sweep?: ReturnType<typeof setInterval>;
    /** Pending persona move (see maybeTakeNpcTurn) — cleared when the table closes. */
    private npcTimer?: ReturnType<typeof setTimeout>;
    private paidOut = false;
    /** This sitting at a yard table, for the player numbers. A table is one round. */
    private visit: MinigameVisit | null = null;
    /** Our sequenced intents the host has not acked yet (doc 39 §2.10). */
    private outbox: Outbox<TableIntent> = createOutbox();

    private readonly _state = signal<TableState | null>(null);
    private readonly _gameId = signal<string | null>(null);
    private readonly _award = signal<YardAward | null>(null);
    /** Last desync fingerprint mismatch, surfaced for the debug overlay. */
    private readonly _desynced = signal(false);

    readonly state = this._state.asReadonly();
    readonly gameId = this._gameId.asReadonly();
    /** Tickets from the last finished table (null until one finishes). */
    readonly award = this._award.asReadonly();
    readonly desynced = this._desynced.asReadonly();

    readonly selfId = () => this.session.selfId;
    readonly isOpen = computed(() => this._state() !== null);
    readonly isHost = computed(() => this._state()?.hostId === this.session.selfId);
    /** Our seat index, or -1 while spectating / in the lobby. */
    readonly mySeat = computed(() => {
        const state = this._state();
        return state ? seatIndexOf(state, this.session.selfId) : -1;
    });
    readonly outcome = computed<MinigameOutcome | null>(() => this._state()?.outcome ?? null);

    /**
     * Sit down at a table. `tableId` defaults to the yard's shared table for
     * that game, so two party members walking up to the same prop land at the
     * same board without any discovery handshake.
     */
    open(gameId: string, tableId = `yard:${gameId}`): void {
        const game = getYardGame(gameId);
        if (!game) return;
        this.openWith(game.def as unknown as MinigameDef<unknown, unknown>, gameId, tableId, {}, true);
    }

    /**
     * Sit down at a table that is not a yard game — Spinda's chef's table
     * (doc 45 §3.8) is the first. Same transport, same election, same grace;
     * the caller brings the def and the host hooks for its lobby, and the
     * result is the caller's to pay (no yard tickets).
     */
    openCustom<S, M>(
        def: MinigameDef<S, M>,
        gameId: string,
        tableId: string,
        options: TableHostOptions<S> = {},
    ): void {
        this.openWith(
            def as unknown as MinigameDef<unknown, unknown>,
            gameId,
            tableId,
            options as TableHostOptions,
            false,
        );
    }

    private openWith(
        def: MinigameDef<unknown, unknown>,
        gameId: string,
        tableId: string,
        options: TableHostOptions,
        paysYard: boolean,
    ): void {
        this.close();

        this.def = def;
        this.hostOptions = options;
        this.paysYard = paysYard;
        this._gameId.set(gameId);
        this.paidOut = false;
        const yardGame = paysYard && PLAY_MINIGAMES.find(id => id === gameId);
        this.visit = yardGame ? this.visits.open(yardGame) : null;
        this._award.set(null);
        this._desynced.set(false);
        this.members = new Set([this.session.selfId]);

        // The opener hosts. If someone with a lower peer id is already here,
        // their hello migrates us in a single event (doc 26 §2).
        const state = initialTableState(tableId, gameId, this.session.selfId);
        this._state.set(state);
        this.host = new TableHost(this.def, tableId, 0, this.hostOptions);

        this.installHandlers();
        this.session.announceTable(tableId, gameId, this.session.selfId, 0);
        this.wantsSeat = true;
        this.submit({ kind: 'sit' });
        this.startSweep();
    }

    close(): void {
        // Before our own leave, which ends a game under way as a resignation.
        this.visit?.close();
        this.visit = null;
        const state = this._state();
        if (state) {
            this.submit({ kind: 'leave' });
            this.session.leaveTable(state.tableId);
        }
        if (this.sweep) {
            clearInterval(this.sweep);
            this.sweep = undefined;
        }
        if (this.npcTimer) {
            clearTimeout(this.npcTimer);
            this.npcTimer = undefined;
        }
        this.clearHandlers();
        this.outbox = createOutbox();
        this.def = null;
        this.host = null;
        this.hostOptions = {};
        this.paysYard = true;
        this.members.clear();
        this.missingSince.clear();
        this.wantsSeat = false;
        this._state.set(null);
        this._gameId.set(null);
    }

    // ─── player actions ───

    sit(): void {
        this.wantsSeat = true;
        this.submit({ kind: 'sit' });
    }
    stand(): void {
        this.wantsSeat = false;
        this.submit({ kind: 'stand' });
    }
    spectate(): void {
        this.wantsSeat = false;
        this.submit({ kind: 'spectate' });
    }
    setReady(ready: boolean): void {
        this.submit({ kind: 'ready', ready });
    }
    addNpc(personaId: string): void {
        this.submit({ kind: 'addNpc', personaId });
    }
    removeNpc(personaId: string): void {
        this.submit({ kind: 'removeNpc', personaId });
    }
    resign(): void {
        this.submit({ kind: 'resign' });
    }
    offerDraw(): void {
        this.submit({ kind: 'offerDraw' });
    }
    acceptDraw(): void {
        this.submit({ kind: 'acceptDraw' });
    }
    play(move: unknown): void {
        this.submit({ kind: 'move', move });
    }
    /** Host: put a configuration on the table (doc 45 §3.8). */
    propose(config: unknown): void {
        this.submit({ kind: 'propose', config });
    }
    /** Seated, not the host: reject the live proposal (once per lobby). */
    veto(): void {
        this.submit({ kind: 'veto' });
    }

    /** A fresh table seed — outside every reducer, so the platform RNG is fine here. */
    static drawSeed(): number {
        return freshSeed();
    }

    /**
     * Start the game. The seed is drawn here, once, by whoever presses Start
     * and then travels in the `started` event — so it is part of the ordered
     * log like everything else and every peer deals the same board. A lobby
     * whose game needs more than a seed passes both (`setup`, doc 45 §3.8).
     */
    start(seed = TableSessionService.drawSeed(), setup?: unknown): void {
        this.submit(setup === undefined ? { kind: 'start', seed } : { kind: 'start', seed, setup });
    }

    /** True when the lobby is startable (seat count + everyone ready). */
    canStart(): boolean {
        const state = this._state();
        return !!state && !!this.host && this.host.canStart(state);
    }

    // ─── protocol plumbing ───

    private submit(intent: TableIntent): void {
        const state = this._state();
        if (!state) return;
        if (!this.sequenced(state)) {
            // An older host: it would apply a resend as a second intent.
            this.session.sendTableIntent({ tableId: state.tableId, from: this.session.selfId, intent });
            return;
        }
        const allocated = allocate(this.outbox, intent, Date.now());
        this.outbox = allocated.box;
        this.deliver(allocated.entry);
    }

    /**
     * Does this table's host ack intents? Ours does; another host has acked
     * its own `sit` by the time anyone can see its table, so an empty book
     * means a host that never will.
     */
    private sequenced(state: TableState): boolean {
        return state.hostId === this.session.selfId || Object.keys(state.intentSeen ?? {}).length > 0;
    }

    /**
     * One send of an outbox entry — the first or a resend. A resend is a
     * network event, never a game one (doc 39 Q4): it goes to the transport,
     * or, when we host, straight to our own receipt.
     */
    private deliver(entry: OutboxEntry<TableIntent>): void {
        const state = this._state();
        if (!state) return;
        if (state.hostId === this.session.selfId) {
            this.hostReceive(this.session.selfId, entry.payload, entry.seq);
        } else {
            this.session.sendTableIntent({
                tableId: state.tableId,
                from: this.session.selfId,
                intent: entry.payload,
                seq: entry.seq,
            });
        }
    }

    /**
     * Host path: dedupe, validate, broadcast, and apply locally through the
     * reducer. `seq` absent = an older peer's intent, or a persona's move the
     * host makes itself — neither is acked.
     */
    private hostReceive(from: string, intent: TableIntent, seq?: number): void {
        const state = this._state();
        if (!state || !this.host) return;
        const receipt = this.host.receive(state, from, intent, seq);
        if (receipt.verdict === 'duplicate' && from !== this.session.selfId) {
            // Heard before: our ack went missing, or the sender's count
            // restarted under our memory of it. The snapshot carries our
            // watermark, which settles either (`rebaseOutbox`).
            mplog('table', `duplicate #${seq} from ${from}: answering with a snapshot`);
            this.session.sendTableSnapshot({ tableId: state.tableId, state }, from);
        }
        if (receipt.events.length === 0) return;
        this.session.broadcastTableEvents(receipt.events);
        for (const event of receipt.events) this.applyLocal(event);
        this.maybeTakeNpcTurn();
    }

    /** The log says the host has heard us through `through`. */
    private retireAcked(through: number | undefined): void {
        // Above our own count it is a previous incarnation's watermark, which
        // is the snapshot's to reconcile, not a reason to retire fresh entries.
        if (through === undefined || through > this.outbox.seq) return;
        this.outbox = retireThrough(this.outbox, through);
    }

    /**
     * Continue the outbox from an adopted state's watermark. Entries whose
     * numbers moved are sent again at once (the host drops the old numbers);
     * `resendAll` sends every one, for a newly elected host receiving its own.
     */
    private rebase(state: TableState, resendAll = false): void {
        if (!this.sequenced(state)) {
            this.outbox = createOutbox();
            return;
        }
        const before = this.outbox.seq;
        this.outbox = rebaseOutbox(this.outbox, state.intentSeen?.[this.session.selfId] ?? 0);
        if (!resendAll && this.outbox.seq === before) return;
        for (const entry of this.outbox.entries) this.deliver(entry);
    }

    /** Resend what is due; drop what has run out of tries and resync. */
    private sweepOutbox(now: number): void {
        const state = this._state();
        if (!state || this.outbox.entries.length === 0) return;
        this.retireAcked(state.intentSeen?.[this.session.selfId]);
        const retry = dueAt(this.outbox, now, TABLE_INTENT_TIMING);
        this.outbox = retry.box;
        for (const entry of retry.due) this.deliver(entry);
        const expired = giveUpAt(this.outbox, now, TABLE_INTENT_TIMING);
        if (expired.given.length === 0) return;
        // The snapshot shows the board as the host has it — a move that never
        // landed is simply still to be made — and its watermark renumbers
        // whatever is still queued past the hole this leaves.
        this.outbox = expired.box;
        mplog('table', `gave up on ${expired.given.length} unacked intent(s): requesting a snapshot`);
        this.session.requestTableSnapshot(state.tableId);
    }

    /** Host: a sender left — its next count starts at 1, so forget the last one. */
    private forgetSender(peerId: string): void {
        const state = this._state();
        if (!state || !this.host || state.hostId !== this.session.selfId) return;
        if (state.intentSeen?.[peerId] === undefined) return;
        const event = this.host.intentsSeen({ [peerId]: 0 });
        this.session.broadcastTableEvents([event]);
        this.applyLocal(event);
    }

    private applyLocal(event: TableEvent): void {
        const state = this._state();
        if (!state || !this.def) return;
        if (event.body.kind === 'stateHash') {
            this._desynced.set(tableStateHash(state) !== event.body.hash);
            return;
        }
        const next = applyTableEvent(this.def, state, event);
        if (next === state) return;
        this._state.set(next);
        this.noteRound(next);
        if (event.body.kind === 'intentsSeen') this.retireAcked(event.body.through[this.session.selfId]);
        if (next.phase === 'over' && this.paysYard) void this.payOut(next);
    }

    private installHandlers(): void {
        this.session.onTableEvent = (event, from) => {
            const state = this._state();
            if (!state || event.tableId !== state.tableId) return;
            // Only the host issues events; ignore anything else so a stale
            // ex-host cannot keep writing into a migrated table.
            if (from !== state.hostId) return;
            if (hasTableGap(state, event)) {
                this.session.requestTableSnapshot(state.tableId);
                return;
            }
            this.applyLocal(event);
        };

        this.session.onTableIntent = (envelope, from) => {
            const state = this._state();
            if (!state || envelope.tableId !== state.tableId) return;
            if (state.hostId !== this.session.selfId) return;
            // `from` is the transport's identity, not the envelope's claim —
            // otherwise any peer could act as any seat.
            this.hostReceive(from, envelope.intent, envelope.seq);
        };

        this.session.onTableHello = (payload, from) => {
            const state = this._state();
            if (!state || payload.tableId !== state.tableId) return;
            const fresh = !this.members.has(from);
            this.members.add(from);
            this.missingSince.delete(from);
            // A hello is broadcast once, at open — so whoever opened the table
            // FIRST never heard it from anybody who came later, and both went
            // on hosting a table of one (two cafés each showing "Chefs 1",
            // doc 45 R6b). Answer a stranger's hello with ours: each side
            // then knows the other, and the election below agrees.
            if (fresh) this.session.announceTable(state.tableId, state.gameId, state.hostId, state.seq);
            this.reelectHost();
            // A newcomer needs the board, not just the news that we exist.
            const now = this._state()!;
            if (now.hostId === this.session.selfId && payload.seq < now.seq) {
                this.session.sendTableSnapshot({ tableId: now.tableId, state: now }, from);
            }
        };

        this.session.onTableBye = (payload, from) => {
            const state = this._state();
            if (!state || payload.tableId !== state.tableId) return;
            this.members.delete(from);
            this.missingSince.delete(from);
            if (state.hostId === this.session.selfId) {
                this.releaseSeat(from);
                this.forgetSender(from);
            } else this.reelectHost();
        };

        this.session.onTableSnapshotRequest = (tableId, from) => {
            const state = this._state();
            if (!state || tableId !== state.tableId) return;
            if (state.hostId !== this.session.selfId) return;
            this.session.sendTableSnapshot({ tableId, state }, from);
        };

        this.session.onTableSnapshot = (snapshot: TableSnapshot, from: string) => {
            const state = this._state();
            if (!state || snapshot.tableId !== state.tableId) return;
            // The host's word — so only from the host. Same rule as tblEvent
            // above, and it matters more here: a snapshot is adopted WHOLESALE,
            // so without this any peer could hand us a finished game.
            if (from !== state.hostId) return;
            // A snapshot is the host's word on everything; adopt it wholesale
            // rather than trying to reconcile a log we know has a hole in it.
            this._state.set(snapshot.state);
            this.noteRound(snapshot.state);
            this._desynced.set(false);
            this.host?.resumeFrom(snapshot.state.seq);
            this.rebase(snapshot.state);
            // A merge: the host's table did not have us in it (we were
            // sitting at a table of our own until we heard of theirs).
            const self = this.session.selfId;
            if (
                this.wantsSeat &&
                snapshot.state.phase === 'lobby' &&
                seatIndexOf(snapshot.state, self) < 0 &&
                !snapshot.state.spectators.includes(self)
            ) {
                this.submit({ kind: 'sit' });
            }
        };
    }

    private clearHandlers(): void {
        this.session.onTableEvent = undefined;
        this.session.onTableIntent = undefined;
        this.session.onTableHello = undefined;
        this.session.onTableBye = undefined;
        this.session.onTableSnapshotRequest = undefined;
        this.session.onTableSnapshot = undefined;
    }

    /**
     * Deterministic migration: lowest peer id among everyone who has said
     * hello, us included. A new host resumes the seq counter where the log
     * left off, so nobody sees a gap on the handover.
     */
    private reelectHost(): void {
        const state = this._state();
        if (!state) return;
        const elected = electHost([...this.members, this.session.selfId]);
        if (elected === state.hostId) return;
        const wasHost = state.hostId === this.session.selfId;
        this._state.set({ ...state, hostId: elected });
        if (elected === this.session.selfId && this.def) {
            this.host = new TableHost(this.def, state.tableId, state.seq, this.hostOptions);
            const announce = this.host.announceHost(elected);
            this.session.broadcastTableEvents([announce]);
            this.applyLocal(announce);
            // What we sent the old host and never heard back about is ours
            // to receive now; the log's watermark says which of it landed.
            this.rebase(this._state()!, true);
            this.maybeTakeNpcTurn();
        } else if (wasHost || seatIndexOf(state, elected) < 0) {
            // We were hosting a table of our own until we heard of this one,
            // or the one elected never sat at ours: they opened a table of
            // their own after us. Either way the elected host's log is the
            // table now, so take its state (and our seat back, in the
            // snapshot handler) rather than keep a log nobody else is
            // reducing.
            this.session.requestTableSnapshot(state.tableId);
        }
    }

    /** Host-side: a peer is gone for good — free their seat (or end the game). */
    private releaseSeat(peerId: string): void {
        const state = this._state();
        if (!state || !this.host || state.hostId !== this.session.selfId) return;
        const events = this.host.seatLeft(state, peerId);
        if (events.length === 0) return;
        this.session.broadcastTableEvents(events);
        for (const event of events) this.applyLocal(event);
    }

    /**
     * The table's one timer: the intent outbox (doc 39 §2.10), then the
     * presence sweep. A peer who vanishes keeps their seat for
     * `BALANCE.yardLeaveGraceMs` — long enough to survive a refresh, short enough
     * that the table isn't hostage to someone who closed the tab.
     */
    private startSweep(): void {
        this.sweep = setInterval(() => {
            const now = Date.now();
            this.sweepOutbox(now);
            const state = this._state();
            if (!state) return;
            if (state.hostId !== this.session.selfId) return;
            const present = new Set([
                this.session.selfId,
                ...this.session.peers().map(peer => peer.peerId),
            ]);
            for (const seat of state.seats) {
                if (seat.kind === 'npc' || present.has(seat.id)) {
                    this.missingSince.delete(seat.id);
                    continue;
                }
                const since = this.missingSince.get(seat.id) ?? now;
                this.missingSince.set(seat.id, since);
                if (now - since >= BALANCE.yardLeaveGraceMs) {
                    this.missingSince.delete(seat.id);
                    this.members.delete(seat.id);
                    this.releaseSeat(seat.id);
                    this.forgetSender(seat.id);
                }
            }
        }, BALANCE.yardTableSweepMs);
    }

    /**
     * The host plays for every persona seat, one move per tick.
     *
     * The delay is what makes an all-persona table watchable: recursing
     * synchronously would resolve a whole chess game inside one call stack
     * and the board would snap from the opening straight to the result. A
     * persona with no legal move simply stops, which reads in the UI as
     * "waiting" rather than as a frozen board.
     */
    private maybeTakeNpcTurn(): void {
        if (this.npcTimer) return;
        const state = this._state();
        if (!state || !this.def || state.phase !== 'playing' || state.game === null) return;
        if (state.hostId !== this.session.selfId) return;
        const seat = state.seats.findIndex(
            (entry, index) =>
                entry.kind === 'npc' && this.def!.legal(state.game, index).length > 0,
        );
        if (seat < 0) return;

        this.npcTimer = setTimeout(() => {
            this.npcTimer = undefined;
            // The table can have moved on (or closed) during the pause.
            const current = this._state();
            if (!current || !this.def || current.phase !== 'playing' || current.game === null) return;
            if (current.hostId !== this.session.selfId) return;
            const persona = current.seats[seat];
            if (!persona || persona.kind !== 'npc') return;
            if (this.def.legal(current.game, seat).length === 0) return;
            const move = personaMoveById(
                persona.id,
                this.def,
                current.game,
                seat,
                current.seed,
                current.moveCount,
            );
            if (move === null) return;
            this.hostReceive(persona.id, { kind: 'move', move });
        }, BALANCE.yardNpcMoveDelayMs);
    }

    /** Tell the player numbers how our own game stands. A spectator has none. */
    private noteRound(state: TableState): void {
        const seat = seatIndexOf(state, this.session.selfId);
        if (seat < 0) return;
        const players = state.seats.filter(({ kind }) => kind === 'peer').length;
        if (state.phase === 'playing') this.visit?.roundStarted(players);
        else if (state.phase === 'over' && state.outcome) {
            const { winner } = state.outcome;
            this.visit?.roundEnded(winner === seat ? 'won' : winner === null ? 'drawn' : 'lost', players);
        }
    }

    /**
     * Pay for a finished table, exactly once. Losses are recorded too — the
     * yard's records are a count of what you played, not a highlight reel.
     */
    private async payOut(state: TableState): Promise<void> {
        if (this.paidOut) return;
        this.paidOut = true;
        const seat = seatIndexOf(state, this.session.selfId);
        // Spectators watched; they didn't play.
        if (seat < 0 || !state.outcome) return;
        const result =
            state.outcome.winner === seat ? 'win' : state.outcome.winner === null ? 'draw' : 'loss';
        try {
            // One serialised town-records mutation: the ledger is read and
            // paid inside the same critical section, so a yard win and a dojo
            // win in the same session cannot clobber each other.
            //
            // The day key is the game day of `ServerClock.now()` (#1453):
            // the server's clock once synced, and the device's before that
            // or whenever api-time is unreachable — never a block.
            const now = this.clock.now();
            this._award.set(await this.save.recordYardTable(state.gameId, result, now));
        } catch {
            // A save failure must not eat the result the player just watched.
            this._award.set(null);
        }
    }

    // ─── projections for the UI (the dialog never touches a def directly) ───

    /** Rendered board for the open table, or null when there is no game yet. */
    view(focus: MinigameFocus): MinigameView | null {
        const state = this._state();
        if (!state || !this.def || state.game === null) return null;
        return this.def.view(state.game, focus);
    }

    /** Translate a board interaction into a move or a selection change. */
    pickCell(seat: number, cell: number, selected: number | null): MinigamePick<unknown> | null {
        const state = this._state();
        if (!state || !this.def || state.game === null) return null;
        return this.def.pick?.(state.game, seat, cell, selected) ?? null;
    }

    /** True when `seat` has something it may legally do right now. */
    canAct(seat: number): boolean {
        const state = this._state();
        if (!state || !this.def || state.game === null || state.phase !== 'playing') return false;
        return this.def.legal(state.game, seat).length > 0;
    }

    /** Draw claims currently on offer for `seat` (threefold / fifty-move). */
    claims(seat: number): { claim: string }[] {
        const state = this._state();
        if (!state || !this.def || state.game === null || state.phase !== 'playing') return [];
        return this.def
            .legal(state.game, seat)
            .filter(
                (move): move is { claim: string } =>
                    typeof move === 'object' && move !== null && 'claim' in move,
            );
    }

    /** Personas that play this game and are not already at the table. */
    availablePersonas(): YardPersona[] {
        const gameId = this._gameId();
        if (!gameId) return [];
        const state = this._state();
        return personasFor(gameId).filter(
            persona => !state || seatIndexOf(state, persona.id) < 0,
        );
    }
}
