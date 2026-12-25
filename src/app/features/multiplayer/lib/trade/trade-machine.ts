import { BALANCE } from '../../../../shared/config/balance.config';
import { isTradeableRow, wareOfRow } from '../../../../shared/lib/items/ware-trade';
import { INTENT_RESEND_INTERVAL_MS } from '../protocol';
import {
    sortTradeRows,
    termsHash,
    tradeGrantId,
    tradeRefundGrantId,
    type TradeFurnitureStop,
    type PartnerLedgerDraft,
    type RequesterLedgerDraft,
    type TradeGrant,
    type TradeLedgerDraft,
    type TradeLedgerPhase,
    type TradeMessage,
    type TradeRole,
    type TradeRow,
} from '../trade-protocol';

/**
 * One trade, from one side's view (doc 54 §3.3, §4.2). Pure: it never reads
 * a clock, a bag, a key store or the network. The caller hands it `now`,
 * its own reply key and each thing that happened, and gets back the next
 * state and a list of COMMANDS to carry out in order.
 *
 * The split of work:
 * - this machine decides WHAT happens and when (negotiation, who may
 *   escrow, which reply a `give` gets, resends, timeouts);
 * - the ledger (TR-2) does the writes a command names, in the write order
 *   doc 54 §4.2 gives, and reports `escrowed`/`escrowRefused` or
 *   `committed`/`commitRefused` back;
 * - the session (TR-4) routes messages by trade id, answers a `give` for an
 *   id it holds neither state nor a row for (`orphanGiveReply`), and turns
 *   `to: 'peer' | 'sender' | 'party'` into peer ids.
 *
 * Exactly-once rests on three rules, each enforced here:
 * 1. Only the requester escrows first, and only holding both Readys on the
 *    same `h`. Once escrowing, it cannot cancel: its exits are `take`,
 *    `void` or a reclaim.
 * 2. The partner commits only from live negotiation with its own Ready on
 *    the `give`'s `h` (the `give` itself is the requester's Ready). Any other
 *    `give` gets `void`, and a machine that has said `void` is terminal: it
 *    can never commit that id afterwards.
 * 3. A repeat is answered from the ledger row, and every credit carries a
 *    deterministic grant id, so a duplicate cannot pay twice.
 */

/**
 * - `asking`: requester, `ask` sent, waiting for `ans`.
 * - `asked`: partner, the prompt is open.
 * - `open`: both editing their sides.
 * - `escrowing` / `committing`: a ledger command is out; its result is next.
 * - `escrowed`: requester, `give` out, waiting for `take` or `void`.
 * - `committed`: partner, its side left and the other arrived; `fin` retires it.
 * - `done`: settled. `refunded`: the requester's side came back.
 * - `reclaimed`: taken back after `reclaimAfterDays` (doc 54 §4.4).
 * - `void`: partner, it answered `void` (or the bag refused its side).
 * - `cancelled` / `declined` / `busy`: over before anything moved.
 */
export type TradePhase =
    | 'asking'
    | 'asked'
    | 'open'
    | 'escrowing'
    | 'escrowed'
    | 'committing'
    | 'committed'
    | 'done'
    | 'refunded'
    | 'reclaimed'
    | 'void'
    | 'cancelled'
    | 'declined'
    | 'busy';

/** Phases after which nothing this machine does can move an item. */
export const TRADE_FINAL_PHASES: readonly TradePhase[] = [
    'done', 'refunded', 'reclaimed', 'void', 'cancelled', 'declined', 'busy',
];

/** Phases in which nothing has moved yet and either side may still walk away. */
const NEGOTIATING: readonly TradePhase[] = ['asking', 'asked', 'open'];

export interface TradePeer {
    name: string;
    species: string;
}

/** Live negotiation. Never persisted: a reload drops it, by design (§3.3). */
export interface TradeNegotiation {
    readonly mine: readonly TradeRow[];
    readonly myRev: number;
    readonly theirs: readonly TradeRow[];
    readonly theirRev: number;
    /** The terms hash I pressed Ready on, or null. */
    readonly myReady: number | null;
    /** The terms hash they pressed Ready on, or null; always the current hash when set. */
    readonly theirReady: number | null;
    /** Their reply key, from their `ready`. */
    readonly theirKey: string | null;
    /** When I pressed Ready: the `readyTimeoutMs` clock. */
    readonly readyAt: number | null;
    /** How many more items I may take from other players today (doc 100 §4.8). */
    readonly myRoom: number;
    /** The same for them, as they last said it; null from a build that never does. */
    readonly theirRoom: number | null;
    /** Whether my game trades the packs' furniture, and whether theirs said it does (doc 54 §12). */
    readonly myFurniture: boolean;
    readonly theirFurniture: boolean;
    /** Why their furniture cannot come to my home, or null. */
    readonly stop: TradeFurnitureStop | null;
}

/** What the live region announces (doc 54 §6.3). */
export type TradeChange =
    | { c: 'theirOffer'; delta: TradeRowDelta[]; clearedReady: boolean }
    | { c: 'readyCleared' }
    | { c: 'theirReady' }
    | { c: 'theirUnready' }
    | { c: 'phase'; phase: TradePhase };

/** One item's quantity on their side before and after an offer (0 = absent). */
export interface TradeRowDelta {
    itemId: string;
    from: number;
    to: number;
}

export interface TradeState {
    readonly id: string;
    readonly role: TradeRole;
    readonly phase: TradePhase;
    /** When `phase` began: the `askTimeoutMs` clock. */
    readonly phaseAt: number;
    /** My reply key for this trade (`deriveReplyKey`). */
    readonly myKey: string;
    readonly peer: TradePeer;
    /**
     * Whether the counterparty's current peer id is known. False after a
     * restore or a peer leave: a `give` is then broadcast, and a reply goes
     * only to whoever sent the message it answers.
     */
    readonly peerPresent: boolean;
    readonly neg: TradeNegotiation | null;
    /** What the ledger holds for this trade, as this machine last decided it. */
    readonly ledger: TradeLedgerDraft | null;
    readonly lastGiveAt: number | null;
    readonly changeSeq: number;
    readonly change: TradeChange | null;
}

/**
 * Who a `send` goes to: the counterparty's current peer id, whoever sent the
 * message being answered, or the whole party (a `give` whose partner's peer
 * id is unknown, doc 54 §3.4).
 */
export type TradeTarget = 'peer' | 'sender' | 'party';

/**
 * - `send`: put `msg` on the `trade` action.
 * - `escrow`: requester. Insert `row` (`escrowing`, plus `expectOut`), take
 *   `row.out` from the bag, patch to `escrowed`; report `escrowed`. A removal
 *   the bag refuses puts back what was taken, leaves the row `refunded` and
 *   reports `escrowRefused`.
 * - `commit`: partner. Insert `row` (`committing`), take `row.out` from the
 *   bag, credit `grants`, patch to `committed`; report `committed`. A refused
 *   removal puts back what was taken, leaves the row `void` and reports
 *   `commitRefused`.
 * - `grant`: credit through `ItemGrantService` under each grant's id.
 * - `mark`: patch the ledger row's phase (and `settledAt`). Always AFTER the
 *   `grant` it follows, so a crash between the two re-runs the grant, which
 *   its id refuses.
 * - `log`: an outcome the protocol detects but cannot prevent; `mp-event-log`.
 */
export type TradeCommand =
    | { c: 'send'; to: TradeTarget; msg: TradeMessage }
    | { c: 'escrow'; row: RequesterLedgerDraft }
    | { c: 'commit'; row: PartnerLedgerDraft; grants: TradeGrant[] }
    | { c: 'grant'; grants: TradeGrant[] }
    | { c: 'mark'; id: string; phase: TradeLedgerPhase; settledAt: number | null }
    | { c: 'log'; id: string; note: TradeAnomaly };

/**
 * - `take-after-reclaim`: the partner HAD committed; the reclaim duplicated
 *   the requester's side (the §4.4 risk the owner accepted).
 * - `take-after-refund`: a partner committed after answering `void`. The
 *   protocol forbids it, so only a modified client produces it.
 */
export type TradeAnomaly = 'take-after-reclaim' | 'take-after-refund';

/**
 * - `recv`: a parsed message from the counterparty (or, for a broadcast
 *   `give`'s replies, from whoever answered).
 * - `accept` / `decline` / `offer` / `ready` / `unready` / `cancel` /
 *   `reclaim`: the local player.
 * - `room`: how many items I may take from others today moved.
 * - `stop`: whether their furniture can come to my home was looked at.
 * - `tick`: time passed. Drives timeouts and the `give` resend.
 * - `peerLeft`: the counterparty's peer id left the party.
 * - `peerJoined`: SOMEONE joined the party (a reloaded partner has a new id).
 * - `escrowed` / `escrowRefused` / `committed` / `commitRefused`: the ledger's
 *   answer to `escrow` / `commit`.
 */
export type TradeEvent =
    | { e: 'recv'; msg: TradeMessage }
    | { e: 'accept' }
    | { e: 'decline' }
    | { e: 'offer'; rows: readonly TradeRow[] }
    | { e: 'ready' }
    | { e: 'unready' }
    | { e: 'cancel' }
    | { e: 'reclaim' }
    | { e: 'room'; room: number }
    | { e: 'stop'; stop: TradeFurnitureStop | null }
    | { e: 'tick' }
    | { e: 'peerLeft' }
    | { e: 'peerJoined' }
    | { e: 'escrowed' }
    | { e: 'escrowRefused' }
    | { e: 'committed' }
    | { e: 'commitRefused' };

export interface TradeStep {
    state: TradeState;
    commands: TradeCommand[];
}

const DAY_MS = 86_400_000;

const EMPTY_NEGOTIATION: Omit<TradeNegotiation, 'myRoom' | 'myFurniture'> = {
    mine: [], myRev: 0, theirs: [], theirRev: 0,
    myReady: null, theirReady: null, theirKey: null, readyAt: null, theirRoom: null,
    theirFurniture: false, stop: null,
};

interface TradeOpening {
    id: string;
    myKey: string;
    peer: TradePeer;
    now: number;
    /** How many more items I may take from other players today. */
    room: number;
    /** Whether my game trades the packs' furniture. */
    furniture?: boolean;
}

function fresh(role: TradeRole, phase: TradePhase, o: TradeOpening): TradeState {
    return {
        id: o.id, role, phase, phaseAt: o.now, myKey: o.myKey, peer: o.peer,
        peerPresent: true, neg: { ...EMPTY_NEGOTIATION, myRoom: o.room, myFurniture: o.furniture === true }, ledger: null, lastGiveAt: null,
        changeSeq: 0, change: null,
    };
}

/** The requester starts a trade: the state, and the `ask` to send. */
export function openTrade(o: TradeOpening): TradeStep {
    return {
        state: fresh('requester', 'asking', o),
        commands: [send('peer', { k: 'ask', id: o.id, v: 1, room: o.room, ...(o.furniture && { pf: 1 }) })],
    };
}

/**
 * The partner heard an `ask` it will prompt for. Refusing one (busy, muted,
 * a seen id, the rate limit) is the session's, before this is called.
 * `theirRoom` and `theirFurniture` are the `ask`'s own `room` and `pf`.
 */
export function receiveTrade(o: TradeOpening, theirRoom: number | null = null, theirFurniture = false): TradeState {
    const state = fresh('partner', 'asked', o);
    return state.neg === null ? state : { ...state, neg: { ...state.neg, theirRoom, theirFurniture } };
}

/**
 * A machine rebuilt from a ledger row after a reload. Live negotiation is
 * gone for good; the counterparty's peer id is unknown. An `escrowing` or
 * `committing` row is waiting on the ledger's roll-forward, which reports
 * its result as an event like any other.
 */
export function restoreTrade(row: TradeLedgerDraft, myKey: string, now: number): TradeState {
    return {
        id: row.id, role: row.role, phase: row.phase, phaseAt: now, myKey,
        peer: { name: row.peerName, species: row.peerSpecies },
        peerPresent: false, neg: null, ledger: row, lastGiveAt: null,
        changeSeq: 0, change: null,
    };
}

/**
 * The reply to a `give` for a trade id this side holds no state and no row
 * for: `void`, with this side's key for that id. True for ever, because live
 * state is never rebuilt for an id once lost (doc 54 §3.3). A third party
 * hearing a broadcast `give` answers the same way, and its key does not
 * match, so the requester ignores it.
 */
export function orphanGiveReply(give: Extract<TradeMessage, { k: 'give' }>, myKey: string): TradeCommand {
    return send('sender', { k: 'void', id: give.id, rk: myKey });
}

/** The current terms hash, from either side's view. */
export function currentTermsHash(state: TradeState): number | null {
    const neg = state.neg;
    if (neg === null) return state.ledger?.h ?? null;
    const [requester, partner] = state.role === 'requester'
        ? [neg.mine, neg.theirs]
        : [neg.theirs, neg.mine];
    return termsHash({ id: state.id, requester, partner });
}

/** One step. Never mutates `state`. */
export function stepTrade(state: TradeState, event: TradeEvent, now: number): TradeStep {
    switch (event.e) {
        case 'recv': return receive(state, event.msg, now);
        case 'accept':
            return state.phase === 'asked'
                ? step(
                    phase(state, 'open', now),
                    send('peer', { k: 'ans', id: state.id, r: 'accept', ...(state.neg ? { room: state.neg.myRoom } : {}), ...(state.neg?.myFurniture && { pf: 1 }) }),
                )
                : step(state);
        case 'decline':
            return state.phase === 'asked'
                ? step(phase(state, 'declined', now), send('peer', { k: 'ans', id: state.id, r: 'decline' }))
                : step(state);
        case 'offer': return setOffer(state, event.rows);
        case 'ready': return pressReady(state, now);
        case 'unready': {
            const neg = state.neg;
            if (state.phase !== 'open' || neg === null || neg.myReady === null) return step(state);
            return step(
                { ...state, neg: { ...neg, myReady: null, readyAt: null } },
                send('peer', { k: 'unready', id: state.id }),
            );
        }
        case 'cancel':
            if (state.phase === 'asked') return stepTrade(state, { e: 'decline' }, now);
            return NEGOTIATING.includes(state.phase)
                ? step(phase(state, 'cancelled', now), send('peer', { k: 'cancel', id: state.id }))
                : step(state);
        case 'reclaim': return reclaim(state, now);
        case 'room': return step(withMyRoom(state, event.room));
        case 'stop':
            return step(state.neg === null || state.neg.stop === event.stop ? state : { ...state, neg: { ...state.neg, stop: event.stop } });
        case 'tick': return tick(state, now);
        case 'peerLeft':
            return NEGOTIATING.includes(state.phase)
                ? step(phase(state, 'cancelled', now))
                : step({ ...state, peerPresent: false });
        case 'peerJoined':
            return state.phase === 'escrowed' && !state.peerPresent
                ? sendGive(state, now)
                : step(state);
        case 'escrowed':
            return state.phase === 'escrowing' && state.ledger?.role === 'requester'
                ? sendGive(phase({ ...state, ledger: { ...state.ledger, phase: 'escrowed' } }, 'escrowed', now), now)
                : step(state);
        case 'escrowRefused':
            if (state.phase !== 'escrowing' || state.ledger?.role !== 'requester') return step(state);
            return step(
                phase({ ...state, ledger: { ...state.ledger, phase: 'refunded', settledAt: now } }, 'refunded', now),
                ...(state.peerPresent ? [send('peer', { k: 'cancel', id: state.id })] : []),
            );
        case 'committed':
        case 'commitRefused': {
            if (state.phase !== 'committing' || state.ledger?.role !== 'partner') return step(state);
            const ok = event.e === 'committed';
            const next = phase(
                { ...state, ledger: { ...state.ledger, phase: ok ? 'committed' : 'void', settledAt: ok ? null : now } },
                ok ? 'committed' : 'void',
                now,
            );
            if (!state.peerPresent) return step(next);
            return step(next, send('peer', ok
                ? { k: 'take', id: state.id, h: state.ledger.h, rk: state.myKey }
                : { k: 'void', id: state.id, rk: state.myKey }));
        }
    }
}

function receive(state: TradeState, msg: TradeMessage, now: number): TradeStep {
    if (msg.id !== state.id) return step(state);
    switch (msg.k) {
        case 'ask': return step(state);
        case 'ans':
            if (state.role !== 'requester' || state.phase !== 'asking') return step(state);
            return step(phase(
                withTheirFurniture(withTheirRoom(state, msg.room), msg.pf === 1),
                msg.r === 'accept' ? 'open' : msg.r === 'decline' ? 'declined' : 'busy',
                now,
            ));
        case 'offer': return theirOffer(withTheirRoom(state, msg.room), msg.rev, msg.rows);
        case 'ready': return theirReady(state, msg.h, msg.rk, now);
        case 'unready': {
            const neg = state.neg;
            if (state.phase !== 'open' || neg === null || neg.theirReady === null) return step(state);
            return step(announce({ ...state, neg: { ...neg, theirReady: null, theirKey: null } }, { c: 'theirUnready' }));
        }
        case 'cancel':
            return NEGOTIATING.includes(state.phase) ? step(phase(state, 'cancelled', now)) : step(state);
        case 'give': return state.role === 'partner' ? give(state, msg.h, now) : step(state);
        case 'take': return state.role === 'requester' ? take(state, msg.h, msg.rk, now) : step(state);
        case 'void': return state.role === 'requester' ? voided(state, msg.rk, now) : step(state);
        case 'fin': {
            const ledger = state.ledger;
            if (state.role !== 'partner' || ledger?.role !== 'partner' || ledger.phase !== 'committed') {
                return step(state);
            }
            return step(
                phase({ ...state, ledger: { ...ledger, phase: 'done', settledAt: now } }, 'done', now),
                { c: 'mark', id: state.id, phase: 'done', settledAt: now },
            );
        }
    }
}

// ─── the daily limit on goods from others (doc 100 §4.8) ───

const copies = (rows: readonly TradeRow[]): number => rows.reduce((sum, [, qty]) => sum + qty, 0);

function withMyRoom(state: TradeState, room: number): TradeState {
    return state.neg === null || state.neg.myRoom === room ? state : { ...state, neg: { ...state.neg, myRoom: room } };
}

function withTheirRoom(state: TradeState, room: number | undefined): TradeState {
    return state.neg === null || room === undefined ? state : { ...state, neg: { ...state.neg, theirRoom: room } };
}

function withTheirFurniture(state: TradeState, theirFurniture: boolean): TradeState {
    return state.neg === null ? state : { ...state, neg: { ...state.neg, theirFurniture } };
}

/** What stands in the way of Ready: one side would take in more items than it may today. */
export interface TradeOverLimit {
    /** `mine`: I would take too many. `theirs`: they would, by their own word. */
    readonly side: 'mine' | 'theirs';
    /** Items the trade would bring that side. */
    readonly items: number;
    /** How many more that side may take today. */
    readonly room: number;
}

function overLimit(neg: TradeNegotiation): TradeOverLimit | null {
    const getting = copies(neg.theirs);
    if (getting > neg.myRoom) return { side: 'mine', items: getting, room: neg.myRoom };
    const giving = copies(neg.mine);
    return neg.theirRoom !== null && giving > neg.theirRoom
        ? { side: 'theirs', items: giving, room: neg.theirRoom }
        : null;
}

// ─── negotiation ───

/** Rows a local offer may carry: tradeable, positive whole quantities, each id once. */
function validOffer(rows: readonly TradeRow[]): boolean {
    return rows.length <= BALANCE.trade.maxRows &&
        new Set(rows.map(([itemId]) => itemId)).size === rows.length &&
        rows.every(([itemId, qty]) => isTradeableRow(itemId) && Number.isInteger(qty) && qty >= 1);
}

const sameRows = (a: readonly TradeRow[], b: readonly TradeRow[]): boolean =>
    a.length === b.length && a.every(([itemId, qty], i) => b[i][0] === itemId && b[i][1] === qty);

/** My side changed: bump `rev`, and BOTH Readys clear (the anti-swap rule, §3.2). */
function setOffer(state: TradeState, raw: readonly TradeRow[]): TradeStep {
    const neg = state.neg;
    if (state.phase !== 'open' || neg === null || !validOffer(raw)) return step(state);
    // A game that never said it knows furniture would drop the whole offer unread.
    if (raw.some(([row]) => wareOfRow(row) !== null) && !(neg.myFurniture && neg.theirFurniture)) return step(state);
    const rows = sortTradeRows(raw);
    if (sameRows(rows, neg.mine)) return step(state);
    const cleared = neg.myReady !== null || neg.theirReady !== null;
    const myRev = neg.myRev + 1;
    const next: TradeState = {
        ...state,
        neg: { ...neg, mine: rows, myRev, myReady: null, readyAt: null, theirReady: null, theirKey: null },
    };
    return step(
        cleared ? announce(next, { c: 'readyCleared' }) : next,
        send('peer', { k: 'offer', id: state.id, rev: myRev, rows: [...rows], room: neg.myRoom }),
    );
}

/** Their side changed. A stale or repeated `rev` is ignored; a newer one clears both Readys. */
function theirOffer(state: TradeState, rev: number, raw: readonly TradeRow[]): TradeStep {
    const neg = state.neg;
    if (state.phase !== 'open' || neg === null || rev <= neg.theirRev) return step(state);
    const rows = sortTradeRows(raw);
    const clearedReady = neg.myReady !== null;
    return step(announce(
        {
            ...state,
            neg: { ...neg, theirs: rows, theirRev: rev, myReady: null, readyAt: null, theirReady: null, theirKey: null, stop: null },
        },
        { c: 'theirOffer', delta: rowDelta(neg.theirs, rows), clearedReady },
    ));
}

function rowDelta(before: readonly TradeRow[], after: readonly TradeRow[]): TradeRowDelta[] {
    const from = new Map(before);
    const to = new Map(after);
    const ids = [...new Set([...from.keys(), ...to.keys()])].sort();
    return ids
        .map(itemId => ({ itemId, from: from.get(itemId) ?? 0, to: to.get(itemId) ?? 0 }))
        .filter(d => d.from !== d.to);
}

function pressReady(state: TradeState, now: number): TradeStep {
    const neg = state.neg;
    const h = currentTermsHash(state);
    if (state.phase !== 'open' || neg === null || h === null || neg.myReady === h) return step(state);
    // Nothing on the table at all is not a trade; it would write two ledger rows for nothing.
    if (neg.mine.length === 0 && neg.theirs.length === 0) return step(state);
    // My own game's rule (doc 100 §4.8): no Ready on more than I may take
    // today, and so no commit either, since both need it. Theirs is asked
    // too, so nobody is left waiting on a Ready that cannot come.
    if (overLimit(neg) !== null || neg.stop !== null) return step(state);
    const next: TradeState = { ...state, neg: { ...neg, myReady: h, readyAt: now } };
    const ready = send('peer', { k: 'ready', id: state.id, h, rk: state.myKey });
    return state.role === 'requester' && neg.theirReady === h
        ? escrow(next, now, ready)
        : step(next, ready);
}

/**
 * Their Ready counts only on the CURRENT terms hash. One on an older hash
 * is a message that crossed an offer change, and the change already cleared
 * it on their side.
 *
 * A Ready carrying MY reply key is from this same install (`isSameInstall`),
 * and calls the trade off before anything moves.
 */
function theirReady(state: TradeState, h: number, rk: string, now: number): TradeStep {
    const neg = state.neg;
    if (state.phase !== 'open' || neg === null) return step(state);
    if (isSameInstall(state, rk)) {
        return step(phase(state, 'cancelled', now), send('peer', { k: 'cancel', id: state.id }));
    }
    if (h !== currentTermsHash(state)) return step(state);
    if (neg.theirReady === h && neg.theirKey === rk) return step(state);
    const next = announce({ ...state, neg: { ...neg, theirReady: h, theirKey: rk } }, { c: 'theirReady' });
    return state.role === 'requester' && neg.myReady === h ? escrow(next, now) : step(next);
}

/**
 * Whether the counterparty's reply key is my own. Both keys are
 * `deriveReplyKey(secret, id)` over one trade id, so they are equal only when
 * both sides hold the same `pmd.trade.secret`: two tabs of one browser, which
 * also share one save and one `pmdTrades` ledger. Such a "trade" would move
 * items within a single bag, and the partner's commit would find the
 * requester's escrow row under its own id (Sentry PMD-ONLINE-AV). The
 * requester always hears the partner's Ready before it escrows, so checking
 * every Ready received stops it before any write.
 */
export function isSameInstall(state: TradeState, rk: string): boolean {
    return rk === state.myKey;
}

// ─── commit (§3.3, §4.2) ───

/** Requester, holding both Readys on one `h`: hand the ledger its side. */
function escrow(state: TradeState, now: number, ...before: TradeCommand[]): TradeStep {
    const neg = state.neg;
    const h = currentTermsHash(state);
    if (neg === null || h === null || neg.theirKey === null) return step(state, ...before);
    const row: RequesterLedgerDraft = {
        id: state.id, role: 'requester', phase: 'escrowing', h,
        out: [...neg.mine], in: [...neg.theirs], peerKey: neg.theirKey,
        peerName: state.peer.name, peerSpecies: state.peer.species,
        createdAt: now, settledAt: null,
    };
    return step(phase({ ...state, ledger: row }, 'escrowing', now), ...before, { c: 'escrow', row });
}

function sendGive(state: TradeState, now: number): TradeStep {
    const h = state.ledger?.h;
    if (h === undefined) return step(state);
    return step(
        { ...state, lastGiveAt: now },
        send(state.peerPresent ? 'peer' : 'party', { k: 'give', id: state.id, h }),
    );
}

/** Partner: a `give` arrived. Commit, answer from the row, or say `void` for good. */
function give(state: TradeState, h: number, now: number): TradeStep {
    const ledger = state.ledger;
    if (ledger?.role === 'partner') {
        if (ledger.phase === 'committing') return step(state);
        if (ledger.phase === 'void') return step(state, send('sender', { k: 'void', id: state.id, rk: state.myKey }));
        return ledger.h === h
            ? step(state, send('sender', { k: 'take', id: state.id, h, rk: state.myKey }))
            : step(state);
    }
    const neg = state.neg;
    if (state.phase === 'open' && neg !== null && neg.myReady === h && currentTermsHash(state) === h) {
        const row: PartnerLedgerDraft = {
            id: state.id, role: 'partner', phase: 'committing', h,
            out: [...neg.mine], in: [...neg.theirs],
            peerName: state.peer.name, peerSpecies: state.peer.species,
            createdAt: now, settledAt: null,
        };
        const grants = neg.theirs.map(([itemId, qty]) => ({ id: tradeGrantId(state.id, itemId), itemId, qty }));
        return step(phase({ ...state, ledger: row }, 'committing', now), { c: 'commit', row, grants });
    }
    // Not on these terms, or not negotiating at all: `void`, and never commit this id afterwards.
    const settled = NEGOTIATING.includes(state.phase) ? phase(state, 'void', now) : state;
    return step(settled, send('sender', { k: 'void', id: state.id, rk: state.myKey }));
}

/** Requester: `take` from the key holder settles; a repeat gets the same `fin`. */
function take(state: TradeState, h: number, rk: string, now: number): TradeStep {
    const ledger = state.ledger;
    if (ledger?.role !== 'requester' || ledger.peerKey !== rk || ledger.h !== h) return step(state);
    const fin = send('sender', { k: 'fin', id: state.id });
    switch (ledger.phase) {
        case 'escrowed': {
            const grants = ledger.in.map(([itemId, qty]) => ({ id: tradeGrantId(state.id, itemId), itemId, qty }));
            return step(
                phase({ ...state, ledger: { ...ledger, phase: 'done', settledAt: now } }, 'done', now),
                { c: 'grant', grants },
                { c: 'mark', id: state.id, phase: 'done', settledAt: now },
                fin,
            );
        }
        case 'done': return step(state, fin);
        case 'reclaimed': return step(state, { c: 'log', id: state.id, note: 'take-after-reclaim' }, fin);
        case 'refunded': return step(state, { c: 'log', id: state.id, note: 'take-after-refund' });
        case 'escrowing': return step(state);
    }
}

/** Requester: `void` from the key holder refunds an open escrow. */
function voided(state: TradeState, rk: string, now: number): TradeStep {
    const ledger = state.ledger;
    if (ledger?.role !== 'requester' || ledger.phase !== 'escrowed' || ledger.peerKey !== rk) return step(state);
    return giveBack(state, ledger, 'refunded', now);
}

/** Requester: an escrow old enough may be taken back (owner, Q5). */
function reclaim(state: TradeState, now: number): TradeStep {
    const ledger = state.ledger;
    if (ledger?.role !== 'requester' || ledger.phase !== 'escrowed' || !mayReclaim(ledger, now)) return step(state);
    return giveBack(state, ledger, 'reclaimed', now);
}

function giveBack(
    state: TradeState,
    ledger: RequesterLedgerDraft,
    to: 'refunded' | 'reclaimed',
    now: number,
): TradeStep {
    const grants = ledger.out.map(([itemId, qty]) => ({ id: tradeRefundGrantId(state.id, itemId), itemId, qty }));
    return step(
        phase({ ...state, ledger: { ...ledger, phase: to, settledAt: now } }, to, now),
        { c: 'grant', grants },
        { c: 'mark', id: state.id, phase: to, settledAt: now },
    );
}

function tick(state: TradeState, now: number): TradeStep {
    const elapsed = now - state.phaseAt;
    switch (state.phase) {
        case 'asking':
            return elapsed >= BALANCE.trade.askTimeoutMs
                ? step(phase(state, 'cancelled', now), send('peer', { k: 'cancel', id: state.id }))
                : step(state);
        case 'asked':
            return elapsed >= BALANCE.trade.askTimeoutMs
                ? stepTrade(state, { e: 'decline' }, now)
                : step(state);
        case 'open': {
            const readyAt = state.neg?.readyAt ?? null;
            return readyAt !== null && now - readyAt >= BALANCE.trade.readyTimeoutMs
                ? step(phase(state, 'cancelled', now), send('peer', { k: 'cancel', id: state.id }))
                : step(state);
        }
        case 'escrowed': {
            const every = state.peerPresent ? INTENT_RESEND_INTERVAL_MS : BALANCE.trade.orphanResendMs;
            return state.lastGiveAt === null || now - state.lastGiveAt >= every
                ? sendGive(state, now)
                : step(state);
        }
        default:
            return step(state);
    }
}

// ─── ledger questions the session and the dialog ask ───

/** An escrow is open while the requester's side is out of its bag and unresolved. */
export function isOpenEscrow(row: TradeLedgerDraft): boolean {
    return row.role === 'requester' && (row.phase === 'escrowing' || row.phase === 'escrowed');
}

/** A new trade is refused while `maxPending` escrows are outstanding (§3.3). */
export function mayOpenTrade(rows: readonly TradeLedgerDraft[]): boolean {
    return rows.filter(isOpenEscrow).length < BALANCE.trade.maxPending;
}

/** "Take them back" is offered once an escrow is `reclaimAfterDays` old (§4.4). */
export function mayReclaim(row: TradeLedgerDraft, now: number): boolean {
    return row.role === 'requester' && row.phase === 'escrowed' &&
        now - row.createdAt >= BALANCE.trade.reclaimAfterDays * DAY_MS;
}

/**
 * A row the ledger may delete: a settled requester row, or a partner row
 * past `tombstoneDays`. A partner `committed` row (no `fin` yet) counts from
 * `createdAt`, so a lost `fin` costs only a longer tombstone (§3.4).
 */
export function isExpiredTradeRow(row: TradeLedgerDraft, now: number): boolean {
    const keep = BALANCE.trade.tombstoneDays * DAY_MS;
    if (row.role === 'requester') {
        return !isOpenEscrow(row) && row.settledAt !== null && now - row.settledAt >= keep;
    }
    if (row.phase === 'committing') return false;
    return now - (row.settledAt ?? row.createdAt) >= keep;
}

// ─── the view model (doc 54 §6.3) ───

export interface TradeView {
    readonly id: string;
    readonly role: TradeRole;
    readonly phase: TradePhase;
    readonly peer: TradePeer;
    readonly mine: readonly TradeRow[];
    readonly theirs: readonly TradeRow[];
    readonly myReady: boolean;
    readonly theirReady: boolean;
    /** Whether my side, Ready and Cancel are live (only while `open`; Cancel also while asking). */
    readonly canEdit: boolean;
    readonly canCancel: boolean;
    /** Items are moving or waiting to: "Handing over…", and no Cancel. */
    readonly handingOver: boolean;
    /** When my Ready gives up (`readyTimeoutMs`), or null. */
    readonly readyDeadline: number | null;
    /** Why Ready is off for the day's limit on goods from others, or null. */
    readonly overLimit: TradeOverLimit | null;
    /** Whether furniture can be put on this table; `theirs` is the side whose game does not know it. */
    readonly furniture: 'yes' | 'mine' | 'theirs';
    /** Why Ready is off for their furniture, or null. */
    readonly stop: TradeFurnitureStop | null;
    /** The newest announcement; `seq` changes on every one, so a repeat re-announces. */
    readonly lastChange: { readonly seq: number; readonly change: TradeChange } | null;
}

export function tradeView(state: TradeState): TradeView {
    const neg = state.neg;
    const h = currentTermsHash(state);
    const moving = state.phase === 'escrowing' || state.phase === 'escrowed' || state.phase === 'committing';
    const settled = state.ledger !== null && !moving;
    return {
        id: state.id,
        role: state.role,
        phase: state.phase,
        peer: state.peer,
        mine: neg?.mine ?? state.ledger?.out ?? [],
        theirs: neg?.theirs ?? state.ledger?.in ?? [],
        myReady: moving || settled || (neg !== null && neg.myReady !== null && neg.myReady === h),
        theirReady: moving || settled || (neg !== null && neg.theirReady !== null && neg.theirReady === h),
        canEdit: state.phase === 'open',
        canCancel: NEGOTIATING.includes(state.phase),
        handingOver: moving,
        readyDeadline: state.phase === 'open' && neg?.readyAt != null
            ? neg.readyAt + BALANCE.trade.readyTimeoutMs
            : null,
        overLimit: state.phase === 'open' && neg !== null ? overLimit(neg) : null,
        furniture: !neg?.myFurniture ? 'mine' : neg.theirFurniture || state.phase === 'asking' ? 'yes' : 'theirs',
        stop: state.phase === 'open' ? neg?.stop ?? null : null,
        lastChange: state.change === null ? null : { seq: state.changeSeq, change: state.change },
    };
}

// ─── helpers ───

function step(state: TradeState, ...commands: TradeCommand[]): TradeStep {
    return { state, commands };
}

function send(to: TradeTarget, msg: TradeMessage): TradeCommand {
    return { c: 'send', to, msg };
}

function announce(state: TradeState, change: TradeChange): TradeState {
    return { ...state, change, changeSeq: state.changeSeq + 1 };
}

function phase(state: TradeState, next: TradePhase, now: number): TradeState {
    if (state.phase === next) return state;
    return announce({ ...state, phase: next, phaseAt: now }, { c: 'phase', phase: next });
}
