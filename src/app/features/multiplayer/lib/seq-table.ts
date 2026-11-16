import type { MinigameDef, MinigameOutcome } from '../../../shared/lib/minigames/minigame-def';
import { hashSerializable, isLegalMove, moveKey } from '../../../shared/lib/minigames/minigame-def';
import { withSeededRng } from '../../../shared/lib/dungeon/rng';
import { record } from './intent-seen';
import { BALANCE } from '../../../shared/config/balance.config';

/**
 * `SeqTable` — the shared-table protocol (design doc 26 §2).
 *
 * A deliberate SIBLING of `floor-host.ts` / `floor-state.ts`, not a
 * generalisation of them. The dungeon floor protocol is guarded by
 * `combat-replay.golden.spec.ts` and carries a decade of combat-authority
 * decisions in its shape; a table is a much smaller problem (turn-based,
 * one board, no simulation) and refactoring the floor to serve both would
 * risk the golden for no gain. What it DOES copy, on purpose, is the
 * proven shape:
 *
 * - Non-hosts send INTENTS; the host validates and broadcasts ordered,
 *   seq-numbered EVENTS. Everyone — host included — applies events through
 *   the same pure reducer, so identical logs give identical states.
 * - The opener hosts. Migration is the same deterministic lowest-peerId
 *   election (`electHost` in `host-election.ts`), so a host leaving
 *   mid-game costs one event.
 * - A `stateHash` fingerprint every `BALANCE.yardHashEvery` moves catches
 *   divergence; a seq GAP triggers a snapshot request rather than a guess.
 * - Everything here is plain JSON, free of Angular, Phaser and the clock.
 *
 * The one thing it does NOT know is the game. Every rules question is
 * delegated to a `MinigameDef` handed in by the caller, and validation is
 * exactly "is this move in `def.legal(state, seat)`" — see contract rule 5.
 * That is why chess, Gummi Drop and Concentration need zero protocol code.
 *
 * Wall-clock lives OUTSIDE the state, same as the floor round timer: the
 * host observes a departure, waits out `BALANCE.yardLeaveGraceMs` on its own
 * clock, and only then emits an event. State stays hashable.
 *
 * ## Propose, veto, and a start that carries more than a seed (doc 45 §3.8)
 *
 * A lobby whose game needs a CONFIGURATION before the deal (Spinda's Café:
 * a layout, a palette, a menu, the assists) rides two generic intents rather
 * than a protocol of its own, so the dojo lobby and later tables can use them
 * too:
 *
 * - `propose { config }` — host only → `configured`. The config is OPAQUE
 *   here, like a move: the caller's `acceptConfig` is the judge, and every
 *   reader re-parses it before trusting it. A new proposal un-readies every
 *   seat, because ready means "I agree to THIS card".
 * - `veto` — any seated peer but the host, once per lobby → `vetoed`. When
 *   the vetoes against the live proposal reach `vetoThreshold(seated)`
 *   (⌈seated / 2⌉), the reducer clears the proposal and the host picks
 *   again. A veto is spent whether or not it carried; a re-proposal starts a
 *   fresh tally.
 * - `start { seed, setup? }` — `setup` is whatever the game needs at the
 *   deal beyond the seed (the café's chef roster with each chef's species),
 *   checked by the host's `acceptSetup` and stored on the state at
 *   `started`, so every peer reads the same start payload off the log.
 *
 * All four state fields are OPTIONAL and absent on a table that never
 * proposes, and `tableStateHash` skips undefined fields — so a chess
 * table's hash is exactly what it was before any of this existed.
 *
 * ## Intent delivery: seq, watermark, resend (doc 39 §2.10)
 *
 * A lost `tblIntent` used to stall a table forever with every detector
 * quiet: it produces no event, so there is no seq gap; both sides are
 * identically behind, so the hash agrees; and there is no round timer. So a
 * sender numbers its own intents (`TableIntentEnvelope.seq`, per sender, per
 * table, the host's own included) and holds each in the shared outbox
 * (`intent-outbox.ts`) until the host says it has heard it. The host's word
 * is an ordered `intentsSeen` event reduced into `TableState.intentSeen` —
 * the same watermark the floor keeps (`intent-seen.ts`) — so the ack rides
 * the reliable event log, survives a host migration and a snapshot, and is
 * in `tableStateHash`, which makes a divergence in the dedupe layer itself
 * visible. `TableHost.receive` is the host half: an intent is applied only
 * when it is exactly the next one, a duplicate is dropped (and never reaches
 * `validate`, so a resent move cannot land twice), and receipt is acked
 * whether or not the intent was accepted. An envelope with no `seq` is an
 * older build's: applied as before, never deduped, never acked.
 */

/** Humans hold a peerId; personas (doc 26 §4) hold their persona id. */
export type TableSeatKind = 'peer' | 'npc';

export interface TableSeat {
    /** peerId for `peer` seats, persona id for `npc` seats. */
    id: string;
    kind: TableSeatKind;
    /** Lobby readiness. NPC seats are always ready. */
    ready: boolean;
}

export interface TableState<S = unknown> {
    tableId: string;
    gameId: string;
    /** Last applied event seq — a gap means "ask the host for a snapshot". */
    seq: number;
    hostId: string;
    /** Table seed, fixed at `started`; the game's only randomness source. */
    seed: number;
    /** Seats in JOIN ORDER (doc 26 §2) — index IS the game's seat number. */
    seats: TableSeat[];
    /** Watching peers. They receive events and never send intents that stick. */
    spectators: string[];
    phase: 'lobby' | 'playing' | 'over';
    /** The `MinigameDef` state, null until `started`. */
    game: S | null;
    /** Moves applied this game (drives the hash cadence). */
    moveCount: number;
    /** Seat with a live draw offer, or null. */
    drawOfferSeat: number | null;
    outcome: MinigameOutcome | null;
    /** The host's live proposal (`propose`), opaque to the protocol. Absent = none. */
    config?: unknown;
    /** Seated ids who vetoed the live proposal. */
    vetoes?: string[];
    /** Seated ids who have spent their one veto this lobby. */
    vetoSpent?: string[];
    /** What `start` carried beyond the seed — the game's own start payload. */
    setup?: unknown;
    /**
     * Intent delivery watermarks (doc 39 §2.10): sender id → the highest seq
     * from that sender the host has received CONTIGUOUSLY, whatever it then
     * decided to do about it. Advanced only by the `intentsSeen` event, so
     * every peer — including whoever hosts next — holds the host's dedupe
     * table. Absent on a table (or an older host) that never sequenced.
     */
    intentSeen?: Record<string, number>;
}

// ─── intents (anyone → host) ───

export type TableIntent<M = unknown> =
    | { kind: 'sit' }
    | { kind: 'stand' }
    | { kind: 'spectate' }
    | { kind: 'ready'; ready: boolean }
    | { kind: 'addNpc'; personaId: string }
    | { kind: 'removeNpc'; personaId: string }
    | { kind: 'propose'; config: unknown }
    | { kind: 'veto' }
    | { kind: 'start'; seed: number; setup?: unknown }
    | { kind: 'move'; move: M }
    | { kind: 'resign' }
    | { kind: 'offerDraw' }
    | { kind: 'acceptDraw' }
    | { kind: 'leave' };

export interface TableIntentEnvelope<M = unknown> {
    tableId: string;
    from: string;
    intent: TableIntent<M>;
    /**
     * Per-sender, per-table counter (1-based) — doc 39 §2.10. The host
     * dedupes on it and acks it through `intentsSeen`. Absent = an older
     * build: applied as it arrives, never deduped, never acked.
     */
    seq?: number;
}

// ─── events (host → everyone, ordered) ───

export type TableEventBody<M = unknown> =
    | { kind: 'seated'; id: string; seatKind: TableSeatKind }
    | { kind: 'stood'; id: string }
    | { kind: 'spectating'; id: string }
    | { kind: 'readySet'; id: string; ready: boolean }
    | { kind: 'configured'; config: unknown }
    | { kind: 'vetoed'; id: string }
    | { kind: 'started'; seed: number; setup?: unknown }
    | { kind: 'moved'; seat: number; move: M }
    | { kind: 'drawOffered'; seat: number }
    | { kind: 'drawCleared' }
    | { kind: 'ended'; outcome: MinigameOutcome }
    | { kind: 'hostChanged'; hostId: string }
    | { kind: 'stateHash'; hash: number }
    /**
     * "I have heard you through here" (doc 39 §2.10). `0` forgets a sender
     * who said goodbye, so the same client re-opening the table numbers
     * from 1 again without being taken for its own old resends.
     */
    | { kind: 'intentsSeen'; through: Record<string, number> };

export interface TableEvent<M = unknown> {
    tableId: string;
    seq: number;
    body: TableEventBody<M>;
}

/** Host → one requester: everything needed to resume mid-game. */
export interface TableSnapshot<S = unknown> {
    tableId: string;
    state: TableState<S>;
}

export function initialTableState<S>(
    tableId: string,
    gameId: string,
    hostId: string,
): TableState<S> {
    return {
        tableId,
        gameId,
        seq: 0,
        hostId,
        seed: 0,
        seats: [],
        spectators: [],
        phase: 'lobby',
        game: null,
        moveCount: 0,
        drawOfferSeat: null,
        outcome: null,
    };
}

/**
 * Vetoes that reject a proposal: ⌈seated / 2⌉ (doc 45 §3.8). Two chefs — the
 * other one's word is enough; four — two of the three who are not the host.
 */
export function vetoThreshold(seated: number): number {
    return Math.max(1, Math.ceil(seated / 2));
}

/** Every peer seat stands un-readied — the card they agreed to changed. */
function unready(seats: readonly TableSeat[]): TableSeat[] {
    return seats.map(seat => (seat.kind === 'peer' && seat.ready ? { ...seat, ready: false } : seat));
}

export function seatIndexOf(state: TableState, id: string): number {
    return state.seats.findIndex(seat => seat.id === id);
}

/** True when `event` skips ahead of our state — request a snapshot, don't guess. */
export function hasTableGap(state: TableState, event: TableEvent): boolean {
    // A hash carries the last ordered seq, not a new one (protocol.ts header).
    if (event.body.kind === 'stateHash') return false;
    return event.seq > state.seq + 1;
}

/**
 * The pure reducer. Every peer runs this over the same ordered log.
 *
 * Out-of-order and already-applied events are dropped rather than merged:
 * a table that quietly applied a stale `moved` would diverge silently, and
 * the seq gap is exactly the signal the caller needs to ask for a snapshot.
 */
export function applyTableEvent<S, M>(
    def: MinigameDef<S, M>,
    state: TableState<S>,
    event: TableEvent<M>,
): TableState<S> {
    if (event.tableId !== state.tableId) return state;
    // A fingerprint, not a state change, and it consumes no seq (protocol.ts header)
    if (event.body.kind === 'stateHash') return state;
    if (event.seq !== state.seq + 1) return state;

    const next: TableState<S> = { ...state, seq: event.seq };
    const body = event.body;

    switch (body.kind) {
        case 'seated': {
            if (next.phase !== 'lobby') return next;
            if (seatIndexOf(next, body.id) >= 0) return next;
            if (next.seats.length >= def.maxSeats) return next;
            next.seats = [
                ...next.seats,
                { id: body.id, kind: body.seatKind, ready: body.seatKind === 'npc' },
            ];
            next.spectators = next.spectators.filter(id => id !== body.id);
            return next;
        }

        case 'stood': {
            if (next.phase !== 'lobby') return next;
            next.seats = next.seats.filter(seat => seat.id !== body.id);
            if (next.vetoes) next.vetoes = next.vetoes.filter(id => id !== body.id);
            return next;
        }

        case 'spectating': {
            if (next.spectators.includes(body.id)) return next;
            next.seats = next.seats.filter(seat => seat.id !== body.id);
            next.spectators = [...next.spectators, body.id];
            if (next.vetoes) next.vetoes = next.vetoes.filter(id => id !== body.id);
            return next;
        }

        case 'configured': {
            if (next.phase !== 'lobby') return next;
            next.config = body.config;
            next.vetoes = [];
            next.seats = unready(next.seats);
            return next;
        }

        case 'vetoed': {
            if (next.phase !== 'lobby' || next.config === undefined) return next;
            if (seatIndexOf(next, body.id) < 0) return next;
            if (next.vetoSpent?.includes(body.id)) return next;
            next.vetoSpent = [...(next.vetoSpent ?? []), body.id];
            next.vetoes = [...(next.vetoes ?? []), body.id];
            if (next.vetoes.length >= vetoThreshold(next.seats.length)) {
                // Rejected: the host picks again, and nobody is ready for a card that is gone.
                next.config = undefined;
                next.vetoes = [];
                next.seats = unready(next.seats);
            }
            return next;
        }

        case 'readySet': {
            next.seats = next.seats.map(seat =>
                seat.id === body.id ? { ...seat, ready: body.ready } : seat,
            );
            return next;
        }

        case 'started': {
            next.phase = 'playing';
            next.seed = body.seed;
            // Seeded scope, not a global re-seed: the deal must be identical
            // on every peer without disturbing a parked run's RNG stream.
            next.game = withSeededRng(body.seed, () => def.init(body.seed, next.seats.length));
            next.moveCount = 0;
            next.drawOfferSeat = null;
            next.outcome = null;
            if (body.setup !== undefined) next.setup = body.setup;
            // The lobby is over: the next one starts with every veto unspent.
            if (next.vetoSpent) next.vetoSpent = [];
            if (next.vetoes) next.vetoes = [];
            return next;
        }

        case 'moved': {
            if (next.phase !== 'playing' || next.game === null) return next;
            next.game = def.apply(next.game, body.seat, body.move);
            next.moveCount = next.moveCount + 1;
            // Any move retracts a pending offer — the position changed.
            next.drawOfferSeat = null;
            const outcome = def.terminal(next.game);
            if (outcome) {
                next.phase = 'over';
                next.outcome = outcome;
            }
            return next;
        }

        case 'drawOffered':
            next.drawOfferSeat = body.seat;
            return next;

        case 'drawCleared':
            next.drawOfferSeat = null;
            return next;

        case 'ended':
            next.phase = 'over';
            next.outcome = body.outcome;
            next.drawOfferSeat = null;
            return next;

        case 'hostChanged':
            next.hostId = body.hostId;
            return next;

        case 'intentsSeen': {
            const seen = { ...(next.intentSeen ?? {}) };
            for (const [id, through] of Object.entries(body.through)) {
                if (through > 0) seen[id] = through;
                else delete seen[id];
            }
            next.intentSeen = seen;
            return next;
        }
    }
}

/**
 * Desync fingerprint over everything two peers must agree on. Deliberately
 * excludes `hostId` (migration is local news) and the spectator list (a
 * watcher joining is not a state divergence).
 */
export function tableStateHash(state: TableState): number {
    return hashSerializable({
        seq: state.seq,
        seed: state.seed,
        seats: state.seats.map(seat => [seat.id, seat.kind, seat.ready]),
        phase: state.phase,
        moveCount: state.moveCount,
        drawOfferSeat: state.drawOfferSeat,
        outcome: state.outcome,
        game: state.game,
        // Absent (undefined) on tables that never propose, and skipped by the
        // canonical form — which is what keeps every existing table's hash put.
        config: state.config,
        vetoes: state.vetoes?.length ? state.vetoes : undefined,
        vetoSpent: state.vetoSpent?.length ? state.vetoSpent : undefined,
        setup: state.setup,
        // Mixed only once somebody has sequenced (doc 39 §2.10), so a table
        // with an older host hashes as it always did. Keys are sorted by the
        // canonical form, so two peers' insertion orders cannot differ.
        intentSeen:
            state.intentSeen && Object.keys(state.intentSeen).length > 0
                ? state.intentSeen
                : undefined,
    });
}

/** What `TableHost.receive` made of one envelope. */
export type TableReceiptVerdict =
    /** No `seq` (an older build): validated as it arrived, not acked. */
    | 'unsequenced'
    /** Exactly the next seq: validated, then acked — accepted or refused. */
    | 'applied'
    /** Already applied: nothing to do but tell the sender again. */
    | 'duplicate'
    /** Past a hole: dropped unapplied. The sender resends in seq order. */
    | 'early';

export interface TableReceipt<M = unknown> {
    verdict: TableReceiptVerdict;
    /** Ordered events to broadcast — the intent's effects, then the ack. */
    events: TableEvent<M>[];
}

/** Host-side hooks for a table whose lobby proposes a configuration (doc 45 §3.8). */
export interface TableHostOptions<S = unknown> {
    /** Refuse `ready: true` and `start` until a proposal is live, and let only the host start. */
    requireConfig?: boolean;
    /** Is this proposal one the game can be dealt from? Default: anything defined. */
    acceptConfig?: (config: unknown) => boolean;
    /**
     * Is this the start payload the live lobby implies? Absent = the table
     * takes none, and a `setup` on the intent is dropped rather than stored.
     */
    acceptSetup?: (state: TableState<S>, setup: unknown, seed: number) => boolean;
    /**
     * May this peer take a seat? Default: anyone. Read live on every `sit`,
     * so the rule can follow something outside the table (the Zosma café's
     * crew, doc 75 §3.2). A peer it refuses can still spectate.
     */
    maySit?: (peer: string) => boolean;
}

/**
 * Host-side intent validation. Pure: the transport layer owns clocks,
 * sending and the leave-grace timer, exactly as `FloorHost` does.
 */
export class TableHost<S, M> {
    private nextSeq: number;

    constructor(
        private readonly def: MinigameDef<S, M>,
        private readonly tableId: string,
        startSeq = 0,
        private readonly options: TableHostOptions<S> = {},
    ) {
        this.nextSeq = startSeq + 1;
    }

    /** Resume issuing after host migration. */
    resumeFrom(seq: number): void {
        this.nextSeq = seq + 1;
    }

    private emit(body: TableEventBody<M>): TableEvent<M> {
        return { tableId: this.tableId, seq: this.nextSeq++, body };
    }

    /**
     * Receive one intent envelope (doc 39 §2.10): dedupe, validate, ack.
     *
     * The watermark is `state.intentSeen` itself — the host acks in the same
     * batch as the effects, so its own book and the shared one never differ,
     * and a migrated host inherits the dedupe table with the log. Nothing is
     * buffered past a hole (`record`'s ahead bound is 0): the channel is
     * ordered, so an early seq only follows a lost one, and the sender's
     * outbox resends both, oldest first.
     *
     * The ack comes LAST, after any `stateHash` `validate` emitted, because
     * that fingerprint was taken before the ack and every peer checks it at
     * the same point in the log.
     */
    receive(state: TableState<S>, from: string, intent: TableIntent<M>, seq?: number): TableReceipt<M> {
        if (seq === undefined) return { verdict: 'unsequenced', events: this.validate(state, from, intent) };
        const seen = record(state.intentSeen ?? {}, {}, from, seq, 0);
        if (seen.verdict === 'duplicate') return { verdict: 'duplicate', events: [] };
        if (seen.verdict !== 'next') return { verdict: 'early', events: [] };
        const events = this.validate(state, from, intent);
        events.push(this.intentsSeen({ [from]: seq }));
        return { verdict: 'applied', events };
    }

    /** The ordered ack (or, at `0`, the goodbye) for `receive`'s watermark. */
    intentsSeen(through: Record<string, number>): TableEvent<M> {
        return this.emit({ kind: 'intentsSeen', through });
    }

    /**
     * Validate an intent against the authoritative state; returns the ordered
     * events to broadcast, or [] when rejected. Rejection is silent by
     * design — a table intent that loses arbitration has no optimistic local
     * effect to roll back (unlike a dungeon step), so there is nothing to
     * tell the sender. Rejection is silent; RECEIPT is not — `receive` acks
     * a refused intent like any other, so its sender stops resending.
     */
    validate(state: TableState<S>, from: string, intent: TableIntent<M>): TableEvent<M>[] {
        switch (intent.kind) {
            case 'sit': {
                if (state.phase !== 'lobby') return [];
                if (seatIndexOf(state, from) >= 0) return [];
                if (state.seats.length >= this.def.maxSeats) return [];
                if (this.options.maySit && !this.options.maySit(from)) return [];
                return [this.emit({ kind: 'seated', id: from, seatKind: 'peer' })];
            }

            case 'stand': {
                if (state.phase !== 'lobby') return [];
                if (seatIndexOf(state, from) < 0) return [];
                return [this.emit({ kind: 'stood', id: from })];
            }

            case 'spectate': {
                if (!this.def.spectators) return [];
                if (state.spectators.includes(from)) return [];
                return [this.emit({ kind: 'spectating', id: from })];
            }

            case 'ready': {
                if (state.phase !== 'lobby') return [];
                const seat = state.seats[seatIndexOf(state, from)];
                if (!seat || seat.kind !== 'peer') return [];
                if (seat.ready === intent.ready) return [];
                // Ready means "I agree to the card" — there has to be one.
                if (intent.ready && this.options.requireConfig && state.config === undefined) return [];
                return [this.emit({ kind: 'readySet', id: from, ready: intent.ready })];
            }

            case 'propose': {
                if (state.phase !== 'lobby') return [];
                if (from !== state.hostId) return [];
                if (intent.config === undefined) return [];
                if (this.options.acceptConfig && !this.options.acceptConfig(intent.config)) return [];
                // Re-proposing the live card would un-ready everyone for nothing.
                if (state.config !== undefined && moveKey(state.config) === moveKey(intent.config)) {
                    return [];
                }
                return [this.emit({ kind: 'configured', config: intent.config })];
            }

            case 'veto': {
                if (state.phase !== 'lobby' || state.config === undefined) return [];
                if (from === state.hostId) return [];
                const seat = state.seats[seatIndexOf(state, from)];
                if (!seat || seat.kind !== 'peer') return [];
                if (state.vetoSpent?.includes(from)) return [];
                return [this.emit({ kind: 'vetoed', id: from })];
            }

            case 'addNpc': {
                if (state.phase !== 'lobby') return [];
                if (state.seats.length >= this.def.maxSeats) return [];
                if (seatIndexOf(state, intent.personaId) >= 0) return [];
                return [this.emit({ kind: 'seated', id: intent.personaId, seatKind: 'npc' })];
            }

            case 'removeNpc': {
                if (state.phase !== 'lobby') return [];
                const seat = state.seats[seatIndexOf(state, intent.personaId)];
                if (!seat || seat.kind !== 'npc') return [];
                return [this.emit({ kind: 'stood', id: intent.personaId })];
            }

            case 'start': {
                if (!this.canStart(state)) return [];
                if (this.options.requireConfig && from !== state.hostId) return [];
                const seed = intent.seed | 0;
                const accept = this.options.acceptSetup;
                if (!accept) return [this.emit({ kind: 'started', seed })];
                if (!accept(state, intent.setup, seed)) return [];
                return [this.emit({ kind: 'started', seed, setup: intent.setup })];
            }

            case 'move': {
                if (state.phase !== 'playing' || state.game === null) return [];
                const seat = seatIndexOf(state, from);
                if (seat < 0) return [];
                // Contract rule 5: the def's own legal list is the only judge.
                if (!isLegalMove(this.def, state.game, seat, intent.move)) return [];
                const events = [this.emit({ kind: 'moved', seat, move: intent.move })];
                const after = this.def.apply(state.game, seat, intent.move);
                const moveCount = state.moveCount + 1;
                if (!this.def.terminal(after) && moveCount % BALANCE.yardHashEvery === 0) {
                    events.push(
                        this.hashEvent(
                            tableStateHash({
                                ...state,
                                seq: events[events.length - 1].seq,
                                game: after,
                                moveCount,
                                drawOfferSeat: null,
                            }),
                        ),
                    );
                }
                return events;
            }

            case 'resign': {
                if (state.phase !== 'playing') return [];
                const seat = seatIndexOf(state, from);
                if (seat < 0) return [];
                return [this.emit({ kind: 'ended', outcome: this.resignOutcome(state, seat) })];
            }

            case 'offerDraw': {
                if (state.phase !== 'playing') return [];
                const seat = seatIndexOf(state, from);
                if (seat < 0 || state.drawOfferSeat === seat) return [];
                return [this.emit({ kind: 'drawOffered', seat })];
            }

            case 'acceptDraw': {
                if (state.phase !== 'playing' || state.drawOfferSeat === null) return [];
                const seat = seatIndexOf(state, from);
                if (seat < 0 || seat === state.drawOfferSeat) return [];
                return [
                    this.emit({
                        kind: 'ended',
                        outcome: { winner: null, reasonKey: 'story.yard.end.agreed-draw' },
                    }),
                ];
            }

            case 'leave':
                return this.seatLeft(state, from);
        }
    }

    /** Lobby is startable: seat count in range and every human seat ready. */
    canStart(state: TableState<S>): boolean {
        if (state.phase !== 'lobby') return false;
        if (this.options.requireConfig && state.config === undefined) return false;
        if (state.seats.length < this.def.minSeats) return false;
        if (state.seats.length > this.def.maxSeats) return false;
        return state.seats.every(seat => seat.kind === 'npc' || seat.ready);
    }

    /**
     * The grace window expired (or the peer said goodbye). In the lobby they
     * simply lose the seat; mid-game it resolves exactly like a resignation,
     * because from every other screen it is one.
     */
    seatLeft(state: TableState<S>, id: string): TableEvent<M>[] {
        const seat = seatIndexOf(state, id);
        if (seat < 0) {
            if (!state.spectators.includes(id)) return [];
            // Spectators leaving is not table state anyone must agree on.
            return [];
        }
        if (state.phase === 'lobby') return [this.emit({ kind: 'stood', id })];
        if (state.phase !== 'playing') return [];
        return [this.emit({ kind: 'ended', outcome: this.resignOutcome(state, seat) })];
    }

    announceHost(hostId: string): TableEvent<M> {
        return this.emit({ kind: 'hostChanged', hostId });
    }

    /**
     * Fingerprint event. Consumes no seq, like `FloorHost.stateHashEvent` —
     * see `protocol.ts`'s header ("a fingerprint consumes no seq").
     */
    hashEvent(hash: number): TableEvent<M> {
        return { tableId: this.tableId, seq: this.nextSeq - 1, body: { kind: 'stateHash', hash } };
    }

    /**
     * Who wins when `seat` walks away. Two-seat games hand it to the other
     * player. Larger tables (Concentration) end on the spot and award by the
     * score the def already tracks — a three-way memory game with one player
     * gone is not a game, and freezing the survivors in it is worse than
     * calling it.
     */
    private resignOutcome(state: TableState<S>, seat: number): MinigameOutcome {
        const others = state.seats.map((_, index) => index).filter(index => index !== seat);
        if (others.length === 1) {
            return { winner: others[0], reasonKey: 'story.yard.end.resigned' };
        }
        const scores = state.game ? this.def.score?.(state.game) : undefined;
        const best = others.reduce(
            (top, index) => ((scores?.[index] ?? 0) > (scores?.[top] ?? 0) ? index : top),
            others[0] ?? 0,
        );
        return {
            winner: others.length > 0 ? best : null,
            reasonKey: 'story.yard.end.resigned',
            scores,
        };
    }
}
