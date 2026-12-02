import type { RescueJob } from '@singularity/pmd-contracts';
import { isRescueGiftItemId } from '@singularity/pmd-contracts';
import { BALANCE } from '../../../shared/config/balance.config';
import { rescueClaimTime } from './rescue-claim-time';

/** When an SOS leaves the board, by the server's lifetime; null if its post time is unreadable. */
export function rescueSosDeadline(job: Pick<RescueJob, 'createdAt'>): number | null {
    const posted = Date.parse(job.createdAt);
    return Number.isFinite(posted) ? posted + BALANCE.rescueJobLifetimeMs : null;
}

/** "5h 12m" left on an SOS, or null when its post time is unreadable. */
export function rescueSosTimeLeft(job: Pick<RescueJob, 'createdAt'>, now: number): string | null {
    const deadline = rescueSosDeadline(job);
    return deadline === null ? null : rescueClaimTime(new Date(deadline).toISOString(), now);
}

/** Whether a rescuer would be paid an offered item for this SOS. */
export function rescueOffersItem(job: Pick<RescueJob, 'rewardItemId'>): boolean {
    return !!job.rewardItemId && isRescueGiftItemId(job.rewardItemId);
}

/**
 * The rescue tab's order (owner 2026-12-02): an SOS with a thank-you offer
 * first, then the shallower floor (a quicker rescue), then the one closest
 * to expiring, then the board's own order (newest first) for a tie.
 */
export function sortRescueJobs<T extends Pick<RescueJob, 'rewardItemId' | 'floor' | 'createdAt'>>(jobs: readonly T[]): T[] {
    const deadline = (job: T) => rescueSosDeadline(job) ?? Number.POSITIVE_INFINITY;
    return jobs
        .map((job, index) => ({ job, index }))
        .sort((a, b) =>
            Number(rescueOffersItem(b.job)) - Number(rescueOffersItem(a.job)) ||
            a.job.floor - b.job.floor ||
            deadline(a.job) - deadline(b.job) ||
            a.index - b.index)
        .map(entry => entry.job);
}
