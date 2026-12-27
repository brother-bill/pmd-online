import { hashString } from '@singularity/pmd-contracts';

/**
 * Client-only player-trade wire contract (doc 54 §3). One party action, no
 * world relay message, no durable-save message: the ledger rows below are
 * local-only (`pmdTrades`, doc 54 §4.1).
 */
export const TRADE_VERSION = 1 as const;
/** Trystero caps an action name at 12 bytes; this is 5. */
export const TRADE_ACTIONS = { message: 'trade' } as const;

/** Wire shape bounds that are not tuning (the row count is `BALANCE.trade.maxRows`). */
export const TRADE_LIMITS = {
    /** A trade id: 128 random bits, base64url, unpadded. */
    idChars: 22,
    /** A reply key: 64 bits of SHA-256, base64url, unpadded. */
    keyChars: 11,
    rev: Number.MAX_SAFE_INTEGER,
    hash: Number.MAX_SAFE_INTEGER,
} as const;

const BASE64URL = /^[A-Za-z0-9_-]+$/;

/** A base64url string of exactly `chars` characters. */
export function isBase64Url(value: unknown, chars: number): value is string {
    return typeof value === 'string' && value.length === chars && BASE64URL.test(value);
}

/**
 * One row of a side: `[itemId, qty]`. A tuple rather than a record so an
 * offer of eight rows stays small on the wire.
 */
export type TradeRow = readonly [itemId: string, qty: number];

/** What both players press Ready on (doc 54 §3.2). Rows sorted by item id. */
export interface TradeTerms {
    readonly id: string;
    readonly requester: readonly TradeRow[];
    readonly partner: readonly TradeRow[];
}

/** Why no Ready while the other side's furniture is on the table: this game does not know a piece of it, or its home has space for no more kinds. */
export type TradeFurnitureStop = 'unknown' | 'full';

export type TradeRole = 'requester' | 'partner';
export type TradeAnswer = 'accept' | 'decline' | 'busy';
export const TRADE_ANSWERS: readonly TradeAnswer[] = ['accept', 'decline', 'busy'];

/**
 * Every payload is `{ k, id, … }` (doc 54 §3.2). `k` rather than `kind`
 * because the whole channel is small and `protocol-surface.spec.ts` pins
 * these kinds by that key.
 *
 * - `ask` (requester → partner): trade with me?
 * - `ans` (partner → requester): the answer to `ask`.
 * - `offer` (either): my side, whole, at revision `rev`.
 * - `ready` (either): I accept the terms hashing to `h`; `rk` is my reply key.
 * - `unready` (either): I withdrew my Ready.
 * - `cancel` (either): the trade is off. Only before escrow.
 * - `give` (requester → partner, or the party): my side is escrowed, commit.
 *   Carries no secret, so it may be broadcast.
 * - `take` (partner → sender of `give`): I committed. `rk` proves who I am.
 * - `void` (partner → sender of `give`): I have not committed and never will.
 * - `fin` (requester → sender of `take`): I credited your side.
 *
 * `room` on `ask`, `offer` and an accepting `ans` is how many more items the
 * sender may take from other players today (doc 100 §4.8), so both tables
 * can say why a trade is too big before anybody presses Ready. It is for
 * showing only: each side holds its own Ready to its own room. Absent from
 * a build that does not send it.
 *
 * `pf` on `ask` and an accepting `ans` says that the sender's game trades
 * the packs' furniture (doc 54 §12). Absent from a build that does not know
 * it, whose player is then offered none.
 *
 * Nothing on the wire names a sender: who a message is from is the
 * channel's to say, and the commit replies prove it with `rk` (§3.1).
 */
export type TradeMessage =
    | { k: 'ask'; id: string; v: typeof TRADE_VERSION; room?: number; pf?: 1 }
    | { k: 'ans'; id: string; r: TradeAnswer; room?: number; pf?: 1 }
    | { k: 'offer'; id: string; rev: number; rows: TradeRow[]; room?: number }
    | { k: 'ready'; id: string; h: number; rk: string }
    | { k: 'unready'; id: string }
    | { k: 'cancel'; id: string }
    | { k: 'give'; id: string; h: number }
    | { k: 'take'; id: string; h: number; rk: string }
    | { k: 'void'; id: string; rk: string }
    | { k: 'fin'; id: string };

export type TradeMessageKind = TradeMessage['k'];

/** Rows in canonical order: sorted by item id (ids are unique per side). */
export function sortTradeRows(rows: readonly TradeRow[]): TradeRow[] {
    return [...rows].sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0));
}

/**
 * The terms hash both sides press Ready on: FNV-1a (`hashString`) of the
 * canonical JSON — fixed key order, rows sorted by item id. Both sides
 * compute it from their own view; equal hashes mean equal terms.
 */
export function termsHash(terms: TradeTerms): number {
    return hashString(JSON.stringify({
        id: terms.id,
        requester: sortTradeRows(terms.requester),
        partner: sortTradeRows(terms.partner),
    }));
}

// ─── ids and keys (doc 54 §3.1) ───

/** Unpadded base64url of `bytes`. */
export function toBase64Url(bytes: Uint8Array): string {
    let binary = '';
    for (const byte of bytes) binary += String.fromCharCode(byte);
    return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

/** A fresh trade id: 128 random bits, 22 base64url characters. */
export function mintTradeId(bytes: Uint8Array = crypto.getRandomValues(new Uint8Array(16))): string {
    return toBase64Url(bytes);
}

/** A fresh per-install trade secret (`pmd.trade.secret`): also 128 bits. */
export const mintTradeSecret = mintTradeId;

/**
 * The reply key for one trade: the first 64 bits of
 * SHA-256(UTF-8 of `secret + ':' + tradeId`), base64url — 11 characters.
 *
 * SHA-256 because Web Crypto has it everywhere and FNV is not a digest: a
 * key has to be unguessable by a third party who saw the trade id in a
 * broadcast `give`. Derived, never stored, so a side that reloaded can still
 * prove which trade it is answering for.
 */
export async function deriveReplyKey(secret: string, tradeId: string): Promise<string> {
    const digest = await crypto.subtle.digest(
        'SHA-256',
        new TextEncoder().encode(`${secret}:${tradeId}`),
    );
    return toBase64Url(new Uint8Array(digest, 0, 8));
}

// ─── the ledger (doc 54 §4.1) ───

/** `escrowing → escrowed → done | refunded | reclaimed`. */
export type RequesterTradePhase = 'escrowing' | 'escrowed' | 'done' | 'refunded' | 'reclaimed';
/** `committing → committed → done | void`. `void`: a removal refused; it answers `void` for ever. */
export type PartnerTradePhase = 'committing' | 'committed' | 'done' | 'void';
export type TradeLedgerPhase = RequesterTradePhase | PartnerTradePhase;

interface TradeLedgerFields {
    /** The trade id (primary key). */
    id: string;
    /** The terms hash both sides pressed Ready on. */
    h: number;
    /** The rows I give. */
    out: TradeRow[];
    /** The rows I get. */
    in: TradeRow[];
    /** Display only: the "unfinished trades" line. */
    peerName: string;
    peerSpecies: string;
    createdAt: number;
    settledAt: number | null;
}

/**
 * The fields the trade machine decides. The ledger adds `expectOut` when it
 * writes, because only it can read the bag.
 */
export interface RequesterLedgerDraft extends TradeLedgerFields {
    role: 'requester';
    phase: RequesterTradePhase;
    /** The partner's `rk`: what a `take` or `void` must carry. */
    peerKey: string;
}

export interface PartnerLedgerDraft extends TradeLedgerFields {
    role: 'partner';
    phase: PartnerTradePhase;
}

/** Per item, my bag count once my side has left: what lets a reload read which removals landed. */
export type ExpectOut = Record<string, number>;

export interface RequesterLedgerRow extends RequesterLedgerDraft {
    expectOut: ExpectOut;
}

export interface PartnerLedgerRow extends PartnerLedgerDraft {
    expectOut: ExpectOut;
}

export type TradeLedgerDraft = RequesterLedgerDraft | PartnerLedgerDraft;
export type TradeLedgerRow = RequesterLedgerRow | PartnerLedgerRow;

/** A credit through `ItemGrantService`, exactly once by `id`. */
export interface TradeGrant {
    id: string;
    itemId: string;
    qty: number;
}

/** `trade:<id>:<itemId>` — the credit of the other side's row. */
export function tradeGrantId(tradeId: string, itemId: string): string {
    return `trade:${tradeId}:${itemId}`;
}

/** `trade:<id>:refund:<itemId>` — my own row coming back (refund or reclaim). */
export function tradeRefundGrantId(tradeId: string, itemId: string): string {
    return `trade:${tradeId}:refund:${itemId}`;
}

/** `trade:<id>:back:<itemId>`: my own row put back when a later row of the same trade was refused. */
export function tradePutBackId(tradeId: string, itemId: string): string {
    return `trade:${tradeId}:back:${itemId}`;
}

/** The trade a grant is of, and whether it is my own row coming back: `tradeGrantId` and `tradeRefundGrantId` read again. */
export function tradeOfGrant(grantId: string): { readonly trade: string; readonly back: boolean } {
    const [, trade, way] = grantId.split(':');
    return { trade, back: way === 'refund' };
}
