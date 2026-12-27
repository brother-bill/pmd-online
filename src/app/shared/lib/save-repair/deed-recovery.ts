import { YARD_PLOTS, yardHolds } from '../../config/home/yard-plots.config';
import type { YardPlotId } from '../../config/home/yard-plots.config';

/**
 * What to do about a home deed nobody finished paying for (doc 22 §1.1).
 *
 * Buying a deed is two writes in two RxDB documents: the bank debit on
 * `pmdProfile`, then the tier + grown layout on `pmdHome`. `SaveService`
 * already refunds a layout write that REFUSES, but a process killed between
 * the two — a closed tab, an OOM, a phone taking the app away — lands in the
 * window the compensating write never reaches: the vault is short the loan
 * and the player still lives in the old house. Money, silently gone.
 *
 * So the debit carries a RECEIPT written in the same patch, in the same
 * document, as the debit itself: `pmdProfile.deedPurchase`. One document
 * write is atomic, so "the money left the vault for tier N" is a fact the
 * save either holds or does not — never half. That is what makes this a
 * READ rather than a guess, and it is why the receipt lives on the profile
 * instead of in a ledger collection of its own the way
 * `pmdFurnitureTransfers` does: a separate collection could only ever be a
 * THIRD document to be interrupted between, and the furniture transfer's
 * two halves (home + bag) had no shared document to stamp.
 *
 * The other half of the read is the home itself: the tier the player
 * actually has. Those two facts name one of two states, and each has exactly
 * one repair.
 *
 * Pure on purpose, like `transfer-recovery`: the decision is the part worth
 * testing exhaustively, and it is separable from the writes that carry it.
 */

/**
 * The receipt, as `pmdProfile.deedPurchase` holds it while a purchase is in
 * flight. Written with the debit, cleared after the home write lands.
 */
export interface DeedPurchaseReceipt {
    /** The tier that was paid for — the one the home write should stamp. */
    tier: number;
    /** What was actually taken out of the vault, so a refund is exact. */
    price: number;
    /** When the purchase started, for the line in the log. */
    startedAt?: string;
}

/**
 * - `clear`  — the deed landed; only the receipt is outstanding.
 * - `refund` — the deed did not land; put the loan back in the vault.
 */
export interface DeedRepair {
    action: 'clear' | 'refund';
    outcome: 'completed' | 'refunded';
}

/** The state of the save a resumed purchase is read against. */
export interface DeedWorldState {
    /** Highest tier owned right now; -1 before Persian grants the plot. */
    ownedTier: number;
}

/**
 * Read a stored receipt back, or `undefined` if there is nothing in flight.
 *
 * The stored field is a free-form object (a typed sub-schema would cost a
 * profile version for every field it ever grows), and it is cleared to `{}`
 * rather than removed — `mutateProfile` merges patches, so a field can be
 * overwritten but never deleted. Both of those arrive here as "no receipt",
 * and so does anything malformed: a repair credits real money, so a record
 * this build cannot read is one it must not act on.
 */
export function readDeedReceipt(stored: unknown): DeedPurchaseReceipt | undefined {
    const record = stored as Partial<DeedPurchaseReceipt> | null | undefined;
    if (!record || typeof record !== 'object') return undefined;
    const { tier, price, startedAt } = record;
    if (!Number.isInteger(tier) || !Number.isFinite(price) || (price as number) < 0) {
        return undefined;
    }
    return {
        tier: tier as number,
        price: price as number,
        ...(typeof startedAt === 'string' ? { startedAt } : {}),
    };
}

/**
 * The deed was paid for. Did the player get it?
 *
 * `ownedTier >= receipt.tier` is the whole test, and it reads "at least",
 * not "exactly": the only writer that can raise the tier past this one is a
 * LATER purchase, which cannot start while this receipt is outstanding (a
 * purchase settles the one it finds before minting its own). So a tier at or
 * above the one paid for means this purchase's home write landed and only
 * the receipt was lost — nothing is owed, and refunding there would hand the
 * player a free upgrade.
 *
 * Below it, the home write never happened. The money went and the house did
 * not grow, so it goes back. Refunding is safe to repeat and safe to be
 * wrong about in only one direction, which is the direction we chose: the
 * refund is guarded by the receipt itself, so a second pass over an
 * already-refunded purchase finds nothing to refund.
 */
export function decideDeedRepair(
    receipt: DeedPurchaseReceipt,
    state: DeedWorldState,
): DeedRepair {
    return state.ownedTier >= receipt.tier
        ? { action: 'clear', outcome: 'completed' }
        : { action: 'refund', outcome: 'refunded' };
}

// ─── yard upgrades (#4606) ───

/**
 * The receipt for a yard upgrade bought at Persian's counter, in the SAME
 * `pmdProfile.deedPurchase` field as a house deed's, for the same reason: a
 * yard upgrade is a bank debit on the profile and a grown yard on the home,
 * two documents again, and the debit and its receipt have to be one write.
 *
 * One field holds one purchase. The two never overlap, because every
 * purchase settles whatever receipt it finds, of either kind, before it
 * stamps its own (`SaveService.settleDeedPurchase`).
 *
 * `kind: 'yard'` and NO `tier` key. That is what keeps it out of
 * `readDeedReceipt`, in this build and in every build already shipped: that
 * reader wants an integer `tier`, so it reads a yard receipt as "nothing in
 * flight" and can never refund one as a deed (`deed-recovery.spec.ts` pins
 * it). A yard receipt must never grow a `tier` field.
 */
export interface YardPurchaseReceipt {
    kind: 'yard';
    /** The `YARD_PLOTS` row paid for. */
    plot: YardPlotId;
    /** What was actually taken out of the vault, so a refund is exact. */
    price: number;
    /** When the purchase started, for the line in the log. */
    startedAt?: string;
}

/**
 * Read a stored yard receipt back, or `undefined`. Like `readDeedReceipt`,
 * anything this build cannot read (an unknown row, a bad price, a house
 * receipt) is not one to act on: a repair credits real money.
 */
export function readYardReceipt(stored: unknown): YardPurchaseReceipt | undefined {
    if (!stored || typeof stored !== 'object') return undefined;
    const { kind, plot, price, startedAt } = stored as Record<string, unknown>;
    if (kind !== 'yard') return undefined;
    const row = YARD_PLOTS.find(entry => entry.id === plot);
    if (!row || typeof price !== 'number' || !Number.isFinite(price) || price < 0) return undefined;
    return {
        kind: 'yard',
        plot: row.id,
        price,
        ...(typeof startedAt === 'string' ? { startedAt } : {}),
    };
}

/** The state of the save a resumed yard purchase is read against. */
export interface YardWorldState {
    /** The saved yard room's `w`×`h`, or null when the home has no yard room. */
    yard: { w: number; h: number } | null;
}

/**
 * The yard upgrade was paid for. Did the yard grow?
 *
 * Complete when the saved yard holds the row's whole size: the home write
 * landed and only the receipt was lost, so nothing is owed. Anything else,
 * a yard still the old size or no yard room at all, means the write never
 * happened, and the money goes back. "Holds", not "equals", for the reason
 * `decideDeedRepair` reads "at least": nothing can grow a yard past this row
 * while the receipt stands, since every purchase settles it first.
 */
export function decideYardRepair(receipt: YardPurchaseReceipt, state: YardWorldState): DeedRepair {
    const row = YARD_PLOTS.find(entry => entry.id === receipt.plot);
    const landed = row !== undefined && state.yard !== null && yardHolds(state.yard, row);
    return landed
        ? { action: 'clear', outcome: 'completed' }
        : { action: 'refund', outcome: 'refunded' };
}

// ─── a room's furniture, bought whole (Sudowoodo's shop) ───

/**
 * The receipt for a list of furniture bought in one press, in the same
 * `pmdProfile.deedPurchase` field and for the same reason: the money is on the
 * profile, the furniture on the home. It is paid from what the player carries
 * (`money`), not from the bank, so that is where a refund goes.
 *
 * `kind: 'wares'` and no `tier`, as a yard receipt has none: no build that
 * does not know it takes it for a deed's.
 */
export interface WaresPurchaseReceipt {
    kind: 'wares';
    /** This purchase and no other; the home's record keeps it once the furniture is in it (`waresLanded`). */
    mark: string;
    price: number;
    startedAt?: string;
}

/** Read one back, or `undefined` for anything this build cannot act on. */
export function readWaresReceipt(stored: unknown): WaresPurchaseReceipt | undefined {
    if (!stored || typeof stored !== 'object') return undefined;
    const { kind, mark, price, startedAt } = stored as Record<string, unknown>;
    if (kind !== 'wares' || typeof mark !== 'string' || !mark) return undefined;
    if (typeof price !== 'number' || !Number.isFinite(price) || price < 0) return undefined;
    return { kind, mark, price, ...(typeof startedAt === 'string' ? { startedAt } : {}) };
}

/**
 * Whether the furniture paid for is in the home: the write that brought it
 * put the purchase's mark in the same record. Every purchase settles the
 * receipt before it, so the last mark is the only one ever asked for.
 */
export function waresLanded(placed: readonly Record<string, unknown>[] | undefined, mark: string): boolean {
    return (placed ?? []).some(record => record['bought'] === mark);
}
