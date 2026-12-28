import { HttpClient } from '@angular/common/http';
import { Injectable, effect, inject } from '@angular/core';
import { TranslationService } from '@singularity/ngx-utils';
import { pmdHome } from '@singularity/pmd-contracts';
import { z } from 'zod';
import { PmdAuthService } from '../../../core/services/auth/pmd-auth.service';
import { CrashReportService } from '../../../core/services/crash-report/crash-report.service';
import { SaveService } from '../../../core/services/save/save.service';
import { ScreenNoticeService } from '../../../core/services/screen-notice/screen-notice.service';
import { SyncService } from '../../../core/services/sync/sync.service';
import { BALANCE } from '../../../shared/config/balance.config';
import { pmdCall, type PmdCallSend } from '../../../shared/lib/http/pmd-call';
import type { PmdRequestResult, PmdResponseSchema } from '../../../shared/lib/http/pmd-request';
import { pmdRouteSend } from '../../../shared/lib/http/pmd-route';
import { PlotLoansService } from './plot-loans.service';

/**
 * `GET /pmd/plots/mine` as far as this reads it, looser than the contract on
 * purpose: a refund for a reason it does not name (the plots closed), or a
 * piece no build places any more, must not cost the player the whole answer.
 */
const RefundSchema = z.object({ id: z.number().int(), amount: z.number().int().nonnegative() });
const MineSchema = z.object({
    deeds: z.array(z.object({
        host: z.object({ userId: z.number().int(), teamName: z.string(), alias: z.string() }),
        slot: z.number().int(),
        placed: z.array(z.object({ furnitureId: z.string() })),
    })),
    refunds: z.array(RefundSchema),
});

interface Owner { version: number; userId: number | null; signedIn: boolean }

/**
 * What is left of the friend plots (doc 22 §6.4): players could buy a deed to
 * a plot beside a friend's home, until 2026-12-25. Nothing sells, shows or
 * decorates one any more. Two things of theirs are still settled here:
 *
 * - **Refunds.** The server lists what it owes a player. Each one is credited
 *   to the Poké they carry ONCE, by its id in the save's own ledger, and only
 *   then acknowledged: a crash in between reads it again and finds it paid.
 *   The player is told why the Poké came.
 * - **Pieces on a deed.** They never left the player's storeroom, so while
 *   the server lists the deed they stay counted as placed (`PlotLoansService`)
 *   and cannot be placed at home as well. Once it lists the deed no more they
 *   are free, by themselves.
 */
@Injectable({ providedIn: 'root' })
export class PlotRefundsService {
    private readonly auth = inject(PmdAuthService);
    private readonly save = inject(SaveService);
    private readonly sync = inject(SyncService);
    private readonly crashReports = inject(CrashReportService);
    private readonly loans = inject(PlotLoansService);
    private readonly notices = inject(ScreenNoticeService);
    private readonly translations = inject(TranslationService);
    private readonly http = inject(HttpClient);

    /** The refund pass under way: two at once would both read the same refund. */
    private refunds: Promise<void> = Promise.resolve();
    private asked = 0;

    constructor() {
        // Another account's pieces on its deeds are not this one's.
        effect(() => {
            const { signedIn, userId } = this.owner();
            this.loans.useAccount(signedIn ? userId : null);
        });
    }

    /** Ask what deeds and refunds the server still lists. Without an answer the loans stay as last heard. */
    async refresh(): Promise<void> {
        const owner = this.owner();
        this.loans.useAccount(owner.signedIn ? owner.userId : null);
        if (!owner.signedIn || owner.userId === null) return;
        const ask = ++this.asked;
        const answer = await this.call(pmdRouteSend(this.http, pmdHome.pmdListMyDeeds, {}), MineSchema);
        if (!this.current(owner)) return;
        if (!answer.ok) {
            // The route itself is gone with the last deed: a list kept from before must not hold pieces back for good.
            if (answer.status === 404 && ask === this.asked) this.loans.record(owner.userId, []);
            return;
        }
        const { deeds, refunds } = answer.data;
        if (ask === this.asked) this.loans.record(owner.userId, deeds);
        if (refunds.length) await this.settle(owner, refunds);
    }

    private settle(owner: Owner, refunds: readonly z.infer<typeof RefundSchema>[]): Promise<void> {
        const pass = this.refunds.then(async () => {
            let paid = 0;
            try {
                for (const refund of refunds) {
                    if (!this.current(owner)) return;
                    const credited = await this.save.creditPlotRefund(refund.id, refund.amount, () => this.current(owner));
                    if (credited === null) return;
                    if (credited === 'credited') {
                        paid += refund.amount;
                        this.sync.markDirty();
                    }
                    if (!this.current(owner)) return;
                    // One that does not arrive is sent again by the next refresh, which pays nothing twice.
                    await this.call(pmdRouteSend(this.http, pmdHome.pmdAckPlotRefund, { params: { id: String(refund.id) } }));
                }
            } finally {
                if (paid > 0) this.tell(paid);
            }
        }).catch(this.crashReports.reportRejection('PlotRefundsService.settle'));
        this.refunds = pass;
        return pass;
    }

    /** Stays until it is read: the Poké came for something the player did long ago. */
    private tell(amount: number): void {
        this.notices.show({
            text: this.translations.instant('story.home.plotRefund.text', { amount: amount.toLocaleString() }) as string,
            dismissLabel: this.translations.instant('story.home.plotRefund.ok') as string,
            stands: true,
        });
    }

    /** With the cookie session; never rejects. */
    private call<T = unknown>(send: PmdCallSend, schema?: PmdResponseSchema<T>): Promise<PmdRequestResult<T>> {
        return pmdCall(send, { schema, timeoutMs: BALANCE.homeApiTimeoutMs, session: this.auth });
    }

    private owner(): Owner {
        return { version: this.auth.accountVersion, userId: this.auth.user()?.id ?? null, signedIn: this.auth.isSignedIn() };
    }

    private current(owner: Owner): boolean {
        const now = this.owner();
        return owner.version === now.version && owner.userId === now.userId && owner.signedIn === now.signedIn;
    }
}
