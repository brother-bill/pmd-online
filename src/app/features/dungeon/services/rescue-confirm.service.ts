import { Injectable, inject } from '@angular/core';
import type { OnDestroy } from '@angular/core';
import { Subject } from 'rxjs';
import { PmdAuthService } from '../../../core/services/auth/pmd-auth.service';
import { CrashReportService } from '../../../core/services/crash-report/crash-report.service';
import { SaveService } from '../../../core/services/save/save.service';
import { BALANCE } from '../../../shared/config/balance.config';
import { RESCUE_CLAIM_LAPSED, rescueClaimLapsed } from '../../../shared/lib/mission-ledger/rescue-mission-ids';
import { RescueService, rescueMissionId, rescueRewardWon } from './rescue.service';
import type { RescueCompletionResult, RescueJob } from './rescue.service';

/**
 * How long the background retry waits after its `tries`-th request got no
 * usable answer: `retryMs`, doubled each time, never more than `maxRetryMs`.
 * Twelve retries twenty seconds apart would give up after four minutes of a
 * dropped connection or an api-time outage; spread out, they last over an
 * hour. A 429 is retried the same way, but api-time's `rescue-run` throttle
 * (60 a minute, for starts and completions) clears in a minute, so the first
 * few retries outlast it.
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
 * A `claim-expired` is written on the job's own save row
 * (`RESCUE_CLAIM_LAPSED`), so it outlives a reload: the same completion can
 * only be refused again until there is a new claim, and the square, which
 * asks on every visit, reads the row and does not send it (2026-12-27: one
 * client had sent four such completions every few minutes for hours). An
 * answer that proves a live claim, or a job claimed again (`reclaimed`),
 * takes it off.
 *
 * Root-provided on purpose: the retry has to outlive the dungeon scene that
 * started it. It is per account: a sign-in as somebody else drops every
 * cached answer and pending retry.
 */
@Injectable({ providedIn: 'root' })
export class RescueConfirmService implements OnDestroy {
    private readonly rescue = inject(RescueService);
    private readonly auth = inject(PmdAuthService);
    private readonly save = inject(SaveService);
    private readonly crashReports = inject(CrashReportService);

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

    /**
     * The rescuer holds the job again after a `claim-expired`: its completion
     * may be sent once more. The new claim is too new to confirm, so this
     * first ask starts the background retry that turns it in.
     */
    async reclaimed(jobId: number): Promise<RescueCompletionResult> {
        await this.writeClaimLapsed(jobId, false);
        return this.confirm(jobId);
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
        const run = this.rescue.complete(jobId).then(async result => {
            if (account === this.auth.accountVersion && account === this.account) await this.recordClaim(jobId, result);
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
            // each time (`rescueConfirmBackoffMs`): it may be an outage,
            // which a retry every twenty seconds would give up on in four
            // minutes. A 429 from the `rescue-run` throttle lands here too,
            // and clears in a minute.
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

    /** Write what an answer says about the claim; one that says nothing of it changes nothing. */
    private async recordClaim(jobId: number, result: RescueCompletionResult): Promise<void> {
        if (result.kind === 'unavailable') return;
        if (result.kind === 'refused' && result.code === 'rescue-withdrawn') return;
        await this.writeClaimLapsed(jobId, result.kind === 'refused' && result.code === 'claim-expired');
    }

    /** A write that fails is reported and costs one more refused request, never the answer. */
    private async writeClaimLapsed(jobId: number, lapsed: boolean): Promise<void> {
        const id = rescueMissionId(jobId);
        try {
            const doc = (await this.save.getMissions()).find(mission => mission.id === id);
            if (!doc || rescueClaimLapsed(doc) === lapsed) return;
            await this.save.updateMissionProgress(id, { [RESCUE_CLAIM_LAPSED]: lapsed });
        } catch (error) {
            this.crashReports.reportRejection('rescue/claim-lapsed')(error);
        }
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
