/**
 * What the party can spend inside a dungeon (owner 2026-12-06, split from
 * #5850): the Poké picked up on this run AND the home wallet brought in.
 *
 * The wallet is already at risk down there (a collapse empties it,
 * `BALANCE.collapseMoneyLossPct`, and the ground menu counts it as carried),
 * so a Kecleon shop or a bazaar keeper that read only run money told a
 * player with 3,000 Poké in their pocket that they had nothing. Spending
 * takes run money first, then the wallet: run money is the part that is
 * not yet the player's, and it is what a collapse would take anyway.
 */
export interface CarriedSpend {
    /** Taken from the Poké picked up on this run. */
    fromRun: number;
    /** Taken from the home wallet; the save has to be debited this much. */
    fromWallet: number;
}

/**
 * How `amount` splits over the two purses, or null when the two together
 * cannot cover it (and nothing is to change). A negative or fractional
 * purse counts as what it floors to, never as credit.
 */
export function splitCarriedSpend(
    runMoney: number,
    walletMoney: number,
    amount: number,
): CarriedSpend | null {
    const run = Math.max(0, Math.floor(runMoney));
    const wallet = Math.max(0, Math.floor(walletMoney));
    const cost = Math.max(0, Math.ceil(amount));
    if (run + wallet < cost) return null;
    const fromRun = Math.min(run, cost);
    return { fromRun, fromWallet: cost - fromRun };
}
