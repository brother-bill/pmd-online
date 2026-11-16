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
