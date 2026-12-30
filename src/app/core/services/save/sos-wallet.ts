import type { PmdProfile, PmdRunState } from '../database/database.service';

/**
 * The wallet of a team that sent an SOS (owner decisions 2026-12-23, #7710),
 * or that the player left with Save & leave (owner 2026-12-27). Every case is
 * a row of doc 05 section 4's tables, each with its spec.
 *
 * The Poké a team carries goes down with it: when an SOS goes up the whole
 * wallet moves into the frozen run (`PmdRunState.walletAtCollapse`), beside
 * its bag, and it stays there after a rescue too, until one of these:
 *
 * - the player RESUMES the rescued run (`SaveService.resumeSosWallet`): the
 *   purse of that moment goes to the bank and the purse becomes the held
 *   Poké, so only what went down with the team is at risk again;
 * - the run ends from town, or cannot come back, with its goods sent home
 *   (`SaveService.creditParkedRunMoney`): the held Poké goes to the purse
 *   beside the run's own;
 * - the SOS is given up, withdrawn or expires
 *   (`SaveService.settleFrozenCollapse`): it is lost with the run, and
 *   neither the purse nor the bank is touched.
 *
 * A run left with Save & leave holds the wallet by the same fields, receipts
 * and steps, and comes out by the first two ways alone: it is `active`, never
 * `awaiting-rescue`, so nothing that settles an SOS reads it. Only that
 * choice names a wallet (`DatabaseService.saveRunState`'s `leaving`); the
 * floor saves name none. `walletAtCollapse` on an active run therefore means
 * "this run holds the wallet", not "this team fell".
 *
 * The run and the profile are two documents, so each crossing leaves a
 * receipt in the profile, in the SAME write as its money, under the frozen
 * run's settlement id. The run names the amount before the wallet is debited,
 * so a tab closed in between is finished by the next `holdSosWallets`.
 *
 * `walletAtCollapse` absent is an SOS from before v23, whose wallet never
 * moved. 0 is a wallet that was empty, or that has already come out.
 */

/** Receipt: this frozen run's `walletAtCollapse` has left the wallet. */
export function sosWalletHeldFlag(settlementId: string): string {
    return `sos.wallet.held.${settlementId}`;
}

/** Receipt: this frozen run's `walletAtCollapse` is the player's again. */
export function sosWalletBackFlag(settlementId: string): string {
    return `sos.wallet.back.${settlementId}`;
}

/**
 * Receipt: the player typed the all-clear for this frozen run, whose SOS is on
 * the board too. Written before the board is asked to take the SOS down, so
 * one it took down is never read as given up (`RescueCodeService.finishAllClear`).
 */
export function sosAllClearFlag(settlementId: string): string {
    return `sos.allclear.${settlementId}`;
}

/** Is this run's wallet in the run and nowhere else: out of the purse, not back, not lost? */
export function sosWalletIsAway(flags: PmdProfile['storyFlags'], settlementId: string): boolean {
    return flags[sosWalletHeldFlag(settlementId)] === true &&
        flags[sosWalletBackFlag(settlementId)] !== true &&
        // Given up already, the row not yet cleared: that Poké is lost.
        flags[`collapse.penalty.${settlementId}`] !== true;
}

/** Is `flag` a receipt above of a settlement id that no run in `live` carries? Nothing reads it again. */
export function isSpentSosReceipt(flag: string, live: ReadonlySet<string | undefined>): boolean {
    const prefix = [sosWalletHeldFlag(''), sosWalletBackFlag(''), sosAllClearFlag('')].find(start => flag.startsWith(start));
    return prefix !== undefined && !live.has(flag.slice(prefix.length));
}

/**
 * Poké of `profile` that sits in its runs. `readings` are the parked runs as
 * read before AND after the profile, because a freeze writes the run first
 * and every way out writes the profile first: one reading beside a profile
 * could miss a wallet on the move, and the two together never do. Each
 * wallet counts once, by its settlement id.
 */
export function sosWalletAway(profile: Pick<PmdProfile, 'storyFlags'>, ...readings: (readonly PmdRunState[])[]): number {
    const held = new Map<string, number>();
    for (const run of readings.flat()) {
        const id = run.collapseSettlementId;
        if (id && run.walletAtCollapse && sosWalletIsAway(profile.storyFlags, id)) held.set(id, run.walletAtCollapse);
    }
    return [...held.values()].reduce((sum, amount) => sum + amount, 0);
}

/** Every Poké a parked run brings home when it ends from town: what it found, and the wallet it holds. */
export function parkedRunPoke(run: Pick<PmdRunState, 'money' | 'walletAtCollapse'>): number {
    return Math.max(0, run.money ?? 0) + Math.max(0, run.walletAtCollapse ?? 0);
}

/**
 * The Poké an SOS loses when it is given up, withdrawn or expires, for the
 * lines that name it; the purse at home is safe. 0 is an SOS with nothing to
 * name: an empty one, or one from before v23, whose loss is still the purse.
 */
export function sosPokeAtStake(run: Pick<PmdRunState, 'money' | 'walletAtCollapse'> | undefined): number {
    return run?.walletAtCollapse === undefined ? 0 : parkedRunPoke(run);
}
