import { Injectable, inject } from '@angular/core';
import type { OnDestroy } from '@angular/core';
import { Subject } from 'rxjs';
import { PmdAuthService } from '../../../core/services/auth/pmd-auth.service';
import { BALANCE } from '../../../shared/config/balance.config';
import { RescueService, rescueRewardWon } from './rescue.service';
import type { RescueCompletionResult, RescueJob } from './rescue.service';

/**
 * How long the background retry waits after its `tries`-th request got no
 * answer at all: `retryMs`, doubled each time, never more than `maxRetryMs`.
 * No answer is most often a server that cannot be reached (offline, a 5xx),
 * and that can last: twelve retries twenty seconds apart gave up after four
 * minutes, and these keep asking for over an hour. api-time's `rescue-run`
 * throttle is no answer too, but a short one: it allows 60 completions a
 * minute, counted apart from starts and claims.
 */
export function rescueConfirmBackoffMs(tries: number): number {
    const { retryMs, maxRetryMs } = BALANCE.rescueConfirm;
    return Math.min(maxRetryMs, retryMs * 2 ** Math.max(0, tries - 1));
}

/**
 * Confirms board rescues with api-time, and keeps at it when the board says
 * it is too soon (owner 2026-12-06, dec7 review).
 *
 * api-time confirms a rescue at least a minute after its claim
 * (`rescue-too-soon`) and keeps the claim meanwhile. A rescuer who reached
 * the team inside that minute used to be told to turn the job in at the
 * board later, and the rescued player could not resume until they did
 * (#chat 2026-12-06: "cannot resume until the rescuer claims the reward").
 * Now the marker's completion goes through here: a `rescue-too-soon` is
 * asked again in the background every `BALANCE.rescueConfirm.retryMs`, so
 * the rescued team is home about a minute after the claim whatever the
 * rescuer does next, and `confirmed$` tells the square it can turn the job
 * in.
 *
 * api-time answers a repeated completion of a job this account already
 * rescued with the job again (`completeRescue`'s replay), so a confirmation
 * asked twice, here and at a turn-in, pays and credits once. The replay
 * carries the same `rewardWon`, so a cached answer and a fresh one name the
 * same reward (`reward: 'full' | 'points-only'`).
 *
 * Root-provided on purpose: the retry has to outlive the dungeon scene that
 * started it. It is per account: a sign-in as somebody else drops every
 * cached answer and pending retry.
 */
@Injectable({ providedIn: 'root' })
export class RescueConfirmService implements OnDestroy {
    private readonly rescue = inject(RescueService);
    private readonly auth = inject(PmdAuthService);

    private account = this.auth.accountVersion;
    /** Jobs the server has confirmed rescued, with its copy of each. */
    private readonly confirmedJobs = new Map<number, RescueJob>();
    /** A completion request in flight, shared by every caller. */
    private readonly inFlight = new Map<number, Promise<RescueCompletionResult>>();
    /** A background retry waiting for its turn. */
    private readonly retries = new Map<number, ReturnType<typeof setTimeout>>();
    private readonly confirmedSubject = new Subject<number>();

    /** A job id, each time a BACKGROUND retry got the server's confirmation. */
    readonly confirmed$ = this.confirmedSubject.asObservable();

    /**
     * Ask api-time to confirm a rescue. Answers at once from a confirmation
     * already had. A `rescue-too-soon` or an `unavailable` is returned to the
     * caller AND retried in the background; every other answer is the
     * caller's to act on, as `RescueService.complete`'s always were.
     */
    confirm(jobId: number): Promise<RescueCompletionResult> {
        this.checkAccount();
        const done = this.confirmedJobs.get(jobId);
        if (done) return Promise.resolve({ kind: 'success', job: done, reward: rescueRewardWon(done) });
        const flight = this.inFlight.get(jobId);
        if (flight) return flight;
        return this.attempt(jobId, 0);
    }

    /** Whether a background retry is still waiting on this job. */
    retrying(jobId: number): boolean {
        this.checkAccount();
        return this.retries.has(jobId);
    }

    ngOnDestroy(): void {
        this.stopAll();
        this.confirmedSubject.complete();
    }

    private attempt(jobId: number, tries: number): Promise<RescueCompletionResult> {
        const account = this.account;
        const run = this.rescue.complete(jobId).then(result => {
            if (this.inFlight.get(jobId) === run) this.inFlight.delete(jobId);
            if (account !== this.auth.accountVersion || account !== this.account) return result;
            if (result.kind === 'success') {
                this.confirmedJobs.set(jobId, result.job);
                this.cancelRetry(jobId);
                if (tries > 0) this.confirmedSubject.next(jobId);
                return result;
            }
            // Too soon is the server keeping the claim for a minute. A
            // dropped request is worth another try too, the first one
            // included: the marker records a rescue it could not confirm
            // (Discord 2026-12-10), and this retry is what turns it in
            // without the rescuer going back to the board. A refusal of any
            // other kind is final for this loop.
            //
            // A too-soon is asked again every `retryMs`: the minute is the
            // server's, and short. No answer is asked again further apart
            // each time (`rescueConfirmBackoffMs`): the server may be out of
            // reach for longer than twelve tries at `retryMs` would last. The
            // throttle is not the reason: api-time counts each route on its
            // own, and completing allows 60 a minute (`rescue-run`, as does
            // starting), so a 429 here clears within a minute.
            if (result.kind === 'refused' && result.code === 'rescue-too-soon') {
                this.scheduleRetry(jobId, tries + 1, BALANCE.rescueConfirm.retryMs);
            } else if (result.kind === 'unavailable') {
                this.scheduleRetry(jobId, tries + 1, rescueConfirmBackoffMs(tries + 1));
            } else {
                this.cancelRetry(jobId);
            }
            return result;
        });
        this.inFlight.set(jobId, run);
        return run;
    }

    private scheduleRetry(jobId: number, tries: number, delayMs: number): void {
        if (this.retries.has(jobId)) return;
        if (tries > BALANCE.rescueConfirm.attempts) return;
        const timer = setTimeout(() => {
            this.retries.delete(jobId);
            if (this.account !== this.auth.accountVersion) return;
            if (this.confirmedJobs.has(jobId) || this.inFlight.has(jobId)) return;
            void this.attempt(jobId, tries).catch(() => undefined);
        }, delayMs);
        this.retries.set(jobId, timer);
    }

    private cancelRetry(jobId: number): void {
        const timer = this.retries.get(jobId);
        if (timer !== undefined) clearTimeout(timer);
        this.retries.delete(jobId);
    }

    private checkAccount(): void {
        if (this.account === this.auth.accountVersion) return;
        this.stopAll();
        this.account = this.auth.accountVersion;
    }

    private stopAll(): void {
        for (const timer of this.retries.values()) clearTimeout(timer);
        this.retries.clear();
        this.inFlight.clear();
        this.confirmedJobs.clear();
    }
}
