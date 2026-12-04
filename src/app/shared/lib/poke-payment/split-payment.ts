/**
 * How a town price is paid between the bag and the Persian Bank (phearow's
 * list, owner-approved 2026-12-04: "town shops can grab money directly from
 * bank").
 *
 * The rule, in one place, so the save's debit and the till's confirm line
 * can never disagree about it:
 *
 *  - carried Poké pays first, all of it if it covers the price;
 *  - only the SHORTFALL comes out of the bank, never more;
 *  - when the two together are short, nothing is paid (null).
 *
 * Town shops only. A dungeon stall (a Kecleon shop on a floor, a secret
 * room) is paid from the run's own money (`checkoutSheet` in
 * `features/dungeon/lib/kecleon-shop.ts`) and never sees this: the bank is
 * in town, and a collapse must not be able to reach it.
 */

/** Where a payment's Poké came from. `carried + bank` is the price paid. */
export interface PokePayment {
    /** Taken from the bag (`profile.money`). */
    readonly carried: number;
    /** Taken from the Persian Bank (`profile.bankMoney`). */
    readonly bank: number;
}

/** A price nothing pays: no Poké moved. */
export const NOTHING_PAID: PokePayment = Object.freeze({ carried: 0, bank: 0 });

/**
 * The split for `price` against these balances, or null when the bag and
 * the bank together cannot cover it. A price is a whole number of Poké
 * (floored); a negative or non-finite one pays nothing (null), and so does a
 * balance that is not a number, which is read as empty.
 */
export function splitPayment(price: number, carried: number, banked: number): PokePayment | null {
    if (!Number.isFinite(price)) return null;
    const cost = Math.floor(price);
    if (cost < 0) return null;
    const bag = wholeOrZero(carried);
    const bank = wholeOrZero(banked);
    if (bag >= cost) return { carried: cost, bank: 0 };
    if (bag + bank < cost) return null;
    return { carried: bag, bank: cost - bag };
}

/** What the bag and the bank hold together: the most a town till can take. */
export function spendable(carried: number, banked: number): number {
    return wholeOrZero(carried) + wholeOrZero(banked);
}

function wholeOrZero(value: number): number {
    return Number.isFinite(value) && value > 0 ? Math.floor(value) : 0;
}
