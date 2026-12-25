import { HttpClient } from '@angular/common/http';
import { Injectable, computed, inject, makeEnvironmentProviders, provideAppInitializer, signal, type EnvironmentProviders } from '@angular/core';
import { ConnectionHealthService } from '@singularity/ngx-ui';
import type { FriendBoardResponse } from '@singularity/pmd-contracts';
import { PmdAuthService } from '../../../core/services/auth/pmd-auth.service';
import { CrashReportService } from '../../../core/services/crash-report/crash-report.service';
import { StoryDevStateService } from '../../../core/services/dev-state/story-dev-state.service';
import { SaveService } from '../../../core/services/save/save.service';
import { SavePushedEvents } from '../../../core/services/sync/save-pushed';
import { SyncService } from '../../../core/services/sync/sync.service';
import { BALANCE } from '../../../shared/config/balance.config';
import type { AccountHold } from '../../../shared/lib/http/account-hold';
import { ONLINE_FEATURES } from '../../../shared/lib/http/online-features';
import {
    COLOSSEUM_DAILY_KEY,
    markDailySent,
    readDailyRecord,
    unsentDaily,
    writeDailyRecord,
    type DailyDayResult,
    type DailyRecord,
    type DailyResult,
    type DailySent,
} from '../lib/colosseum-daily';
import { dailyBoardResult, dailyStanding, type DailyStanding } from '../lib/colosseum-daily-board';
import type * as BoardFetch from './colosseum-daily-board-fetch';

type Fetch = typeof BoardFetch;

/** A read of the ranking: the rows, or why there are none to show. */
export type DailyBoardAnswer =
    | { readonly kind: 'board'; readonly board: FriendBoardResponse }
    | { readonly kind: 'signed-out' }
    | { readonly kind: 'unavailable' };

/**
 * The Daily Card's friends ranking (doc 64 §16.7): sending the day's result,
 * and reading the ranking.
 *
 * - **Sending rides a landed save push** (`SavePushedEvents`), as the lantern
 *   does: that PUT has already proved a live session, a reachable server and a
 *   save that is this account's, so a guest's save, or another account's, is
 *   never sent as this one's. One request at most, never awaited by the push.
 * - **The answer is kept on the day's row** (`sent`, `colosseum-daily.ts`),
 *   without marking the save dirty: it is the server's own word, and a push
 *   for it would only set off the next look here. A hold, or no answer, leaves
 *   the row unsent, and the next landed push sends it again.
 * - **The ranking's own opening** asks for that push first (`sendOwed`).
 *
 * It listens from boot, because a result can outlive the visit (and the page)
 * it was won on. The run service, which only the arena builds, hears about a
 * written answer through `onRecord`. The requests are their own chunk.
 *
 * Not behind the online-play consent gate, as the seeded runs' friends board
 * is not: nobody can say anything to anyone through it.
 */
@Injectable({ providedIn: 'root' })
export class ColosseumDailyBoardService {
    private readonly http = inject(HttpClient);
    private readonly auth = inject(PmdAuthService);
    private readonly crashReports = inject(CrashReportService);
    private readonly health = inject(ConnectionHealthService);
    private readonly online = inject(ONLINE_FEATURES);
    private readonly pushed = inject(SavePushedEvents);
    private readonly save = inject(SaveService);
    private readonly storyDev = inject(StoryDevStateService);
    private readonly sync = inject(SyncService);

    /** Collapses concurrent sends into one (`flush`). */
    private inFlight: Promise<void> | null = null;
    /** How many sends have begun: tells `sendOwed` whether its push set one off. */
    private passes = 0;
    private stopListening: (() => void) | null = null;
    private readonly recordListeners = new Set<(record: DailyRecord) => void>();

    /** The hold the last send met, and the account session it met it in. */
    private readonly _held = signal<{ readonly hold: AccountHold; readonly session: number } | null>(null);
    /** Why the account's results are refused, as far as this page has been told; null for none. */
    readonly hold = computed<AccountHold | null>(() => {
        const held = this._held();
        return held && this.auth.isSignedIn() && held.session === this.auth.accountVersion ? held.hold : null;
    });

    /** Listen for landed save pushes. Called once at boot (`provideColosseumDailyBoard`). */
    start(): void {
        this.stopListening ??= this.pushed.listen(() => void this.flush());
    }

    /** Hear the day's record each time an answer is written on it. Returns the unsubscribe. */
    onRecord(listener: (record: DailyRecord) => void): () => void {
        this.recordListeners.add(listener);
        return () => { this.recordListeners.delete(listener); };
    }

    /** Where a finished day's result stands, or null in a build with no server, which has no ranking. */
    standing(result: DailyDayResult): DailyStanding | null {
        return this.online ? dailyStanding(result, this.auth.isSignedIn(), this.hold()) : null;
    }

    /**
     * Send the day's result if the ranking has had no answer for it. Only a
     * landed save push may call this (`start`, `sendOwed`). Never rejects.
     */
    flush(): Promise<void> {
        this.inFlight ??= this.send()
            .catch(this.crashReports.reportRejection('colosseum/daily-board-send'))
            .finally(() => {
                this.inFlight = null;
            });
        return this.inFlight;
    }

    /**
     * Before the ranking is read: with a result still unsent, push the save,
     * which sends it. Waits `pushWaitMs` at most, and a slower push still
     * sends it. Never rejects.
     */
    async sendOwed(): Promise<void> {
        let timer: ReturnType<typeof setTimeout> | undefined;
        const late = new Promise<void>(resolve => (timer = setTimeout(resolve, BALANCE.colosseumDailyBoard.pushWaitMs)));
        const work = this.pushOwed().catch(this.crashReports.reportRejection('colosseum/daily-board-push'));
        await Promise.race([work, late]);
        clearTimeout(timer);
    }

    /** The ranking for one game day. Never rejects. */
    async board(dayKey: string): Promise<DailyBoardAnswer> {
        if (!this.online) return { kind: 'unavailable' };
        if (!this.auth.isSignedIn()) return { kind: 'signed-out' };
        const fetch = await this.fetch();
        if (!fetch) return { kind: 'unavailable' };
        const startedAt = Date.now();
        const reply = await fetch.fetchDailyBoard(this.http, this.auth, dayKey, BALANCE.colosseumDailyBoard.readTimeoutMs);
        if (reply.kind !== 'unanswered') return reply;
        if (reply.timedOut) this.health.record('timeout', Date.now() - startedAt);
        return { kind: 'unavailable' };
    }

    private async pushOwed(): Promise<void> {
        // One already on its way may be all there is to wait for.
        if (this.inFlight) await this.inFlight;
        if (!(await this.owed())) return;
        const passes = this.passes;
        if (!(await this.sync.pushSnapshot())) return;
        // The PUT set the send off. A push that found the server already
        // holding this save sent no PUT, and has proved the same things.
        await (this.passes === passes ? this.flush() : this.inFlight);
    }

    /** The result this save still owes the ranking; null when it owes none, or may not send it. */
    private async owed(): Promise<DailyResult | null> {
        // The story browser's dev slot holds a save nobody played.
        if (!this.online || !this.auth.isSignedIn() || this.storyDev.active()) return null;
        return unsentDaily(readDailyRecord((await this.save.findProfile())?.settings));
    }

    private async send(): Promise<void> {
        this.passes++;
        // The push that set this off was this session's. One that has changed
        // since is another account, or another save, that nothing has proved.
        const session = this.auth.accountVersion;
        const result = await this.owed();
        const body = result && dailyBoardResult(result);
        if (!result || !body) return;
        const fetch = await this.fetch();
        if (!fetch || session !== this.auth.accountVersion) return;
        const startedAt = Date.now();
        const reply = await fetch.sendDailyBoardResult(this.http, this.auth, result.dayKey, body, BALANCE.colosseumDailyBoard.sendTimeoutMs);
        if (session !== this.auth.accountVersion) return;
        if (reply.kind === 'unanswered') {
            if (reply.timedOut) this.health.record('timeout', Date.now() - startedAt);
            return;
        }
        this._held.set(reply.kind === 'held' ? { hold: reply.hold, session } : null);
        if (reply.kind !== 'held') await this.keepAnswer(result, reply.kind);
    }

    private async keepAnswer(result: DailyResult, sent: DailySent): Promise<void> {
        const written = await this.save.mutateProfile<DailyRecord | null>(
            profile => {
                const record = markDailySent(readDailyRecord(profile.settings), result, sent);
                return record
                    ? { patch: { settings: { ...profile.settings, [COLOSSEUM_DAILY_KEY]: writeDailyRecord(record) } }, result: record }
                    : { patch: {}, result: null };
            },
            { housekeeping: true },
        );
        if (written) for (const listener of [...this.recordListeners]) listener(written);
    }

    /** The request chunk; null when it would not load (no answer, as a network error is). */
    private async fetch(): Promise<Fetch | null> {
        try {
            return await import('./colosseum-daily-board-fetch');
        } catch {
            return null;
        }
    }
}

/** The sender listens from boot (`ColosseumDailyBoardService.start`). Provided once, in `app.config.ts`. */
export function provideColosseumDailyBoard(): EnvironmentProviders {
    return makeEnvironmentProviders([provideAppInitializer(() => inject(ColosseumDailyBoardService).start())]);
}
