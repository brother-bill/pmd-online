import type { PmdProfile, PmdRunState } from '../database/database.service';

/**
 * The wallet of a team waiting on an SOS (owner decision 2026-12-23, #7710).
 *
 * The Poké a team carries goes down with it: when an SOS goes up the whole
 * wallet moves into the frozen run (`PmdRunState.walletAtCollapse`), beside its bag.
 *
 * - rescued: all of it comes back to the wallet (`SaveService.returnSosWallet`);
 * - given up, withdrawn or expired: the collapse takes it with the run
 *   (`SaveService.settleFrozenCollapse`), and nothing from the wallet at
 *   home, which holds only what was earned since.
 *
 * The run and the profile are two documents, so each crossing leaves a
 * receipt in the profile, in the SAME write as its money, under the frozen
 * run's settlement id. The run names the amount before the wallet is debited,
 * so a tab closed in between is finished by the next `holdSosWallets`.
 *
 * `walletAtCollapse` absent is an SOS from before v23, whose wallet never moved.
 * 0 is a wallet that was empty, or that has already come back.
 */

/** Receipt: this frozen run's `walletAtCollapse` has left the wallet. */
export function sosWalletHeldFlag(settlementId: string): string {
    return `sos.wallet.held.${settlementId}`;
}

/** Receipt: this frozen run's `walletAtCollapse` is back in the wallet. */
export function sosWalletBackFlag(settlementId: string): string {
    return `sos.wallet.back.${settlementId}`;
}

/** Poké of `profile` that sits in frozen runs right now: out of the wallet, and not back. */
export function sosWalletAway(profile: Pick<PmdProfile, 'storyFlags'>, runs: readonly PmdRunState[]): number {
    return runs.reduce((sum, run) => {
        const id = run.collapseSettlementId;
        const away = run.status === 'awaiting-rescue' && !!id &&
            profile.storyFlags[sosWalletHeldFlag(id)] === true &&
            profile.storyFlags[sosWalletBackFlag(id)] !== true &&
            // Given up already, the row not yet cleared: that Poké is lost.
            profile.storyFlags[`collapse.penalty.${id}`] !== true;
        return sum + (away ? (run.walletAtCollapse ?? 0) : 0);
    }, 0);
}
