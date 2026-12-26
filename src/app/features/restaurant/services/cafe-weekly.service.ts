import { HttpClient } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { ConnectionHealthService } from '@singularity/ngx-ui';
import type { CafeWeeklyBoardResponse } from '@singularity/pmd-contracts';
import { PmdAuthService } from '../../../core/services/auth/pmd-auth.service';
import { ServerClock } from '../../../core/services/clock/server-clock.service';
import { CrashReportService } from '../../../core/services/crash-report/crash-report.service';
import { settledSaveOwner } from '../../../core/services/sync/save-owner';
import { BALANCE } from '../../../shared/config/balance.config';
import { ONLINE_FEATURES } from '../../../shared/lib/http/online-features';
import { weeklyBestToSend } from '../lib/economy/restaurant-records';
import type * as CafeWeeklyFetch from './cafe-weekly-fetch';
import { RestaurantRecordsService } from './restaurant-records.service';

/** A friends board read: the board, or why there is none to show. */
export type CafeWeeklyBoardAnswer =
    | { readonly kind: 'board'; readonly board: CafeWeeklyBoardResponse }
    | { readonly kind: 'signed-out' }
    | { readonly kind: 'unavailable' };

/**
 * Where the save's weekly best stands with the friends board: on it, still to
 * be sent, waiting for the player to sign in, or too late for its week.
 */
export type CafeWeeklyStanding = 'sent' | 'waiting' | 'guest' | 'closed';

/**
 * The Weekly Shift's friends board, client side (doc 45 §20.4, #6476).
 *
 * - **Sending** (`sendBest`): the best the save has not had answered yet
 *   (`PmdRestaurantRecord.weekly`), while its week is the one being played.
 *   Asked for when a shift is settled, when the café's title card opens and
 *   when the board does; nobody but the board waits on it. No answer leaves
 *   the best to be sent the next time.
 * - **Whose best it is.** Only the account the save belongs to sends it, and
 *   never one that another account set on that save (`weeklyBestToSend`): the
 *   server files a result under whoever is signed in.
 * - **The board** (`board`): the player's and their friends' bests for one
 *   week, ranked by api-time.
 *
 * The requests are their own chunk (`cafe-weekly-fetch.ts`), loaded on the
 * first one.
 */
@Injectable({ providedIn: 'root' })
export class CafeWeeklyService {
    private readonly http = inject(HttpClient);
    private readonly auth = inject(PmdAuthService);
    private readonly health = inject(ConnectionHealthService);
    private readonly online = inject(ONLINE_FEATURES);
    private readonly records = inject(RestaurantRecordsService);
    private readonly clock = inject(ServerClock);
    private readonly crashReports = inject(CrashReportService);

    private sending: Promise<void> | null = null;

    /**
     * Send the week's best if api-time has not answered for it yet. One pass
     * at a time; a second caller waits on the one running, which sends a
     * better try settled meanwhile too. Never rejects.
     */
    sendBest(): Promise<void> {
        if (!this.online || !this.auth.isSignedIn()) return Promise.resolve();
        this.sending ??= this.sendWaiting()
            .catch(this.crashReports.reportRejection('restaurant/weekly-send'))
            .finally(() => (this.sending = null));
        return this.sending;
    }

    /** The friends board of game week `week`. Never rejects. */
    async board(week: string): Promise<CafeWeeklyBoardAnswer> {
        if (!this.online) return { kind: 'unavailable' };
        if (!this.auth.isSignedIn()) return { kind: 'signed-out' };
        const fetch = await this.fetch();
        if (!fetch) return { kind: 'unavailable' };
        const startedAt = Date.now();
        const reply = await fetch.fetchCafeWeeklyBoard(this.http, this.auth, week, BALANCE.cafeWeeklyTimeoutMs);
        if (reply.kind !== 'unanswered') return reply;
        if (reply.timedOut) this.health.record('timeout', Date.now() - startedAt);
        return { kind: 'unavailable' };
    }

    /** Where the save's weekly best stands; null with none, or in a build with no server. Reads signals. */
    standing(): CafeWeeklyStanding | null {
        const weekly = this.records.record().weekly;
        if (!this.online || !weekly) return null;
        if (weekly.board === 'sent') return 'sent';
        if (weekly.board === 'closed' || weekly.week !== this.clock.gameWeek()) return 'closed';
        return this.auth.isSignedIn() ? 'waiting' : 'guest';
    }

    /** The signed-in account, when the save on this device is known to be its own; else null. */
    private account(): number | null {
        const id = this.auth.isSignedIn() ? (this.auth.user()?.id ?? null) : null;
        return id !== null && id === settledSaveOwner() ? id : null;
    }

    private async sendWaiting(): Promise<void> {
        const fetch = await this.fetch();
        if (!fetch) return;
        for (;;) {
            const account = this.account();
            const record = await this.records.load();
            // Another save may have been loaded here while this one was read.
            if (account === null || this.account() !== account) return;
            const week = this.clock.gameWeek();
            const best = weeklyBestToSend(record, week, account);
            if (!best) return;
            const startedAt = Date.now();
            const reply = await fetch.sendCafeWeeklyBest(this.http, this.auth, { weekKey: week, ...best }, BALANCE.cafeWeeklyTimeoutMs);
            if (reply.kind === 'unanswered') {
                if (reply.timedOut) this.health.record('timeout', Date.now() - startedAt);
                return;
            }
            // The same again: the answer is not about another save's best.
            if (this.account() !== account) return;
            await this.records.answerWeeklyBest(week, best, account, reply.kind);
        }
    }

    /** The request chunk; null when it would not load (no answer, as a network error is). */
    private async fetch(): Promise<typeof CafeWeeklyFetch | null> {
        try {
            return await import('./cafe-weekly-fetch');
        } catch {
            return null;
        }
    }
}
