/**
 * The rows of the six local-only records (doc 74): what each retired
 * collection held, and what each `pmdLocal` kind stores verbatim. Their own
 * file so `local-rows.ts` can name them without importing
 * `database.service.ts`, which imports it; `database.service.ts` re-exports
 * every one, so callers import them from there as before.
 */

/** One answer to the personality quiz (kind `quiz`). */
export interface QuizAnswer {
    id: string;
    questionId: string;
    selectedOption: number;
    timestamp: string;
}

/** How a settled grant ended (pmdPendingGrants, 2026-09-12). */
export type PmdGrantOutcome = 'bag' | 'storage' | 'declined';

/**
 * One owed item grant. Written before the item is credited so a reload
 * mid-delivery re-offers it instead of losing it; see pmdPendingGrantSchema
 * for why the ledger leads and the credit follows.
 */
export interface PmdPendingGrant {
    /** Deterministic, caller-minted: `mission:<docId>:reward`, `rank:6:joy_ribbon`. */
    id: string;
    itemId: string;
    qty: number;
    /** i18n key suffix under `story.grant.source.*` — the "from where" line. */
    source?: string;
    /**
     * `delivering` is the crash window made readable: the row is claimed and
     * the item write is in flight. On resume `expectQty` says whether it
     * landed. See PendingGrantStore.markDelivering.
     */
    status: 'queued' | 'delivering' | 'settled';
    /** While `delivering`, the destination; once settled, how it ended. */
    outcome?: PmdGrantOutcome;
    /** What the destination stack should read once the write has landed. */
    expectQty?: number;
    createdAt: string;
    settledAt?: string;
}

/**
 * One queued unlock, waiting for api-time (owner 2026-09-21). See
 * `pmdUnlockLedgerSchema` for why this is its own collection and why the
 * `id` is minted at grant time rather than at send time.
 *
 * `snapshot` is the contracts' `UnlockPrereqSnapshot`, typed structurally
 * rather than imported so this module keeps its zero dependencies on the
 * shared lib — `UnlockLedgerStore` is the one place that reconciles the two,
 * and the wire schema is what validates the shape on the way out.
 */
export interface PmdUnlockLedgerRow {
    /** The eventId the server deduplicates on. */
    id: string;
    kind: string;
    unlockId: string;
    /** This device's clock at grant time. */
    occurredAt: string;
    snapshot: Record<string, unknown>;
    /** 'queued' = not yet accepted; 'sent' = the server holds it. */
    status: 'queued' | 'sent';
    sentAt?: string;
}

/** Which way a furniture transfer was moving (pmdFurnitureTransfers). */
export type PmdFurnitureTransferDirection = 'to-home' | 'to-inventory';

/**
 * How an unfinished transfer was closed out on the next load:
 * - `completed`  — both halves had landed; only the settle was missing.
 * - `rolled-back`— neither half had landed; nothing to repair.
 * - `debited`    — the piece was placed but never taken out of the player's
 *                  things; the missing debit was applied.
 * - `credited`   — the piece had left the home but was never handed back;
 *                  the missing credit was applied.
 * - `unplaced`   — the piece was handed back AND still placed; the stale
 *                  placement was removed.
 * - `abandoned`  — the repair itself could not be applied (the copy to debit
 *                  is stuck/locked, or the home write failed). Recorded, not
 *                  retried forever.
 */
export type PmdFurnitureTransferOutcome =
    | 'completed'
    | 'rolled-back'
    | 'debited'
    | 'credited'
    | 'unplaced'
    | 'abandoned';

/**
 * One in-flight furniture transfer. Written before the first of the
 * transfer's two writes and settled after the second, so a row left `open`
 * names a transfer that was interrupted between them; see
 * pmdFurnitureTransferSchema for why neither half can be assumed.
 */
/** This install's id (#3524); see pmdInstallSchema. */
export interface PmdInstall {
    id: 'main';
    installId: string;
    createdAt: string;
    /** When api-time acknowledged it; null until then. */
    sentAt?: string | null;
}

export interface PmdFurnitureTransfer {
    /** `furniture:<direction>:<instanceId>` — one row per placement moved. */
    id: string;
    itemId: string;
    direction: PmdFurnitureTransferDirection;
    /** The placement being created ('to-home') or removed ('to-inventory'). */
    instanceId: string;
    /** Owned count across bag + storage once the inventory half has landed. */
    expectOwned: number;
    status: 'open' | 'settled';
    outcome?: PmdFurnitureTransferOutcome;
    createdAt: string;
    settledAt?: string;
}

/**
 * One trade this side has put items behind (doc 54 §4.1). Written before
 * any item moves; see pmdTradeSchema for what each fact lets a reload read.
 *
 * Typed structurally, with `phase` a plain string, so this module keeps no
 * dependency on the shared lib: `TradeLedgerService` is the one place that
 * turns a stored row into the trade machine's `TradeLedgerRow`, and it
 * leaves a row it cannot read alone.
 */
export interface PmdTrade {
    /** The requester-minted trade id. */
    id: string;
    role: 'requester' | 'partner';
    phase: string;
    /** The terms hash both sides pressed Ready on. */
    h: number;
    /** `[itemId, qty]` pairs: what I give. */
    out: [string, number][];
    /** `[itemId, qty]` pairs: what I get. */
    in: [string, number][];
    /** Per item of `out`, my bag stack once that row has left. */
    expectOut: Record<string, number>;
    /** Every removal of `out` landed; the next step is the grants. */
    outTaken?: boolean;
    /** Requester only: the partner's reply key. */
    peerKey?: string;
    peerName: string;
    peerSpecies: string;
    /** Epoch ms. */
    createdAt: number;
    settledAt: number | null;
}
