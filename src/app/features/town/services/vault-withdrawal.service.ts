import { Injectable, inject } from '@angular/core';
import type { Withdrawal } from '@singularity/pmd-contracts';
import { MARKET } from '../../../shared/config/balance.config';
import { PmdAuthService } from '../../../core/services/auth/pmd-auth.service';
import { SaveService } from '../../../core/services/save/save.service';
import type { VaultWithdrawalOutcome } from '../../../core/services/save/save.service';
import { SyncService } from '../../../core/services/sync/sync.service';
import { MarketService } from './market.service';
import type { WithdrawalAck } from './market.service';

/** One withdrawal taken the whole way: into the save, then confirmed to the Post. */
export interface WithdrawalDelivery {
    withdrawal: Withdrawal;
    outcome: VaultWithdrawalOutcome;
    /**
     * Null when nothing was acked because nothing is in the save — a good this
     * build cannot place, or gated Poké. The row stays `claimed` and comes
     * back on the recovery list, which is how it reaches a build that can
     * place it.
     */
    ack: WithdrawalAck | null;
}

/**
 * Both halves of the Trade Post's one-way door (doc 24 §5, §3.5), and the
 * client's side of the contract spelled out over api-time's
 * `POST /pmd/vault/withdrawals/:id/ack`:
 *
 *  1. **Apply, then ack.** `deliver` writes the goods through
 *     `SaveService.applyVaultWithdrawal` (its mutation queue, deduped by
 *     withdrawal id in `collectedIds`) and only once that has committed tells
 *     the Post so. The other order is a lost item every time a tab closes in
 *     between: the Post would call the goods delivered and never offer them
 *     again.
 *  2. **Recover on entry.** `recover` reads the Post's claimed-but-unacked
 *     list and delivers each row. A row this save already holds (the apply
 *     landed, the ack did not) comes back from the save as `duplicate` and is
 *     acked WITHOUT being applied again — the local dedup is what makes the
 *     recovery safe to run on every visit, and the ack is what takes the row
 *     off the list.
 *
 * It lives apart from `MarketService` on purpose: that service is forbidden
 * the save (`market-save-isolation.spec.ts`), this one is the one place a
 * market answer and a save write meet, and the only save call it makes is
 * the inbound door.
 */
@Injectable({ providedIn: 'root' })
export class VaultWithdrawalService {
    private readonly market = inject(MarketService);
    private readonly save = inject(SaveService);
    private readonly sync = inject(SyncService);
    private readonly auth = inject(PmdAuthService);

    /** The recovery pass in flight, so boot and a Post entry share one. */
    private recovering: Promise<WithdrawalDelivery[]> | null = null;

    /**
     * Put a claimed withdrawal into the save and ack it. Never throws; the
     * caller narrates `outcome` and, when it is not `acked`, the ack's refusal.
     */
    async deliver(withdrawal: Withdrawal): Promise<WithdrawalDelivery> {
        const outcome = await this.save.applyVaultWithdrawal(withdrawal);
        if (outcome.applied) {
            // Checkpoint, never a push: markDirty coalesces into the ordinary
            // save cadence (doc 09 §2). The market never pushes the save itself.
            this.sync.markDirty();
        } else if (outcome.reason !== 'duplicate') {
            return { withdrawal, outcome, ack: null };
        }
        // Applied now, or applied here before and the ack was what got lost:
        // either way the goods are in this save, which is all an ack says.
        return { withdrawal, outcome, ack: await this.market.ackWithdrawal(withdrawal.id) };
    }

    /**
     * Finish every withdrawal whose phase two never landed — a reply lost in
     * flight, a tab closed between the claim and the ack. Returns what it
     * delivered, applied or merely re-acked, so the Post can say so.
     *
     * Waits for the save's own reconciliation first and does nothing while a
     * restore offer stands: goods written into a save the player is about to
     * swap for the cloud one would be acked and then discarded with it.
     */
    recover(): Promise<WithdrawalDelivery[]> {
        this.recovering ??= this.recoverNow().finally(() => (this.recovering = null));
        return this.recovering;
    }

    /** The boot half: once the restored session is known, recover in the background. */
    recoverOnBoot(): void {
        void this.auth.sessionReady.then(() => this.recover());
    }

    private async recoverNow(): Promise<WithdrawalDelivery[]> {
        try {
            if (!this.market.signedIn || !(await this.sync.settled())) return [];
            const rows = (await this.market.pendingWithdrawals()).filter(
                row => row.status === 'claimed',
            );
            const deliveries: WithdrawalDelivery[] = [];
            for (const row of rows.slice(0, MARKET.recoveryPerPass)) {
                const delivery = await this.deliver(row);
                deliveries.push(delivery);
                // Out of write budget: the rest keep until the next visit.
                if (delivery.ack?.acked === false && delivery.ack.refusal?.code === 'rate-limited') {
                    break;
                }
            }
            return deliveries;
        } catch (error) {
            // Recovery is a background courtesy; it must never reject into the hub.
            console.warn('[Market] withdrawal recovery failed', error);
            return [];
        }
    }
}
