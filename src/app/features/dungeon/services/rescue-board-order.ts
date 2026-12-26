import type { RescueJob } from '@singularity/pmd-contracts';
import { isRescueGiftItem } from '../../../shared/lib/items/rescue-gift';
import { BALANCE } from '../../../shared/config/balance.config';
import { rescueClaimTime } from './rescue-claim-time';

/**
 * When an SOS leaves the board: the server's `closesAt` when it sends one
 * (a shared SOS stays up after its first rescue, and the server owns that
 * window), otherwise the post time plus the 48-hour lifetime. Null when
 * neither is readable.
 */
export function rescueSosDeadline(job: Pick<RescueJob, 'createdAt' | 'closesAt'>): number | null {
    const closes = job.closesAt ? Date.parse(job.closesAt) : Number.NaN;
    if (Number.isFinite(closes)) return closes;
    const posted = Date.parse(job.createdAt);
    return Number.isFinite(posted) ? posted + BALANCE.rescueJobLifetimeMs : null;
}

/** "5h 12m" left on an SOS, or null when its deadline is unreadable. */
export function rescueSosTimeLeft(job: Pick<RescueJob, 'createdAt' | 'closesAt'>, now: number): string | null {
    const deadline = rescueSosDeadline(job);
    return deadline === null ? null : rescueClaimTime(new Date(deadline).toISOString(), now);
}

/**
 * Whether a first rescue already took this SOS's reward (shared SOS): a
 * rescuer now earns the rescue points alone. Absent from an older server,
 * meaning the reward is still there.
 */
export function rescueRewardClaimed(job: Pick<RescueJob, 'rewardClaimed'>): boolean {
    return job.rewardClaimed === true;
}

/**
 * How many other rescuers hold a live claim on this SOS (shared SOS), from
 * the server's `rescuersOnTheWay`. Absent (an older server) means none.
 */
export function rescuersOnTheWay(job: Pick<RescueJob, 'rescuersOnTheWay'>): number {
    const count = job.rescuersOnTheWay;
    return typeof count === 'number' && Number.isInteger(count) && count > 0 ? count : 0;
}

/**
 * Whether a member of the player's own guild posted this SOS (doc 102 §4
 * idea 4). Absent from an older server, meaning no.
 */
export function rescueFromGuildmate(job: Pick<RescueJob, 'fromGuildmate'>): boolean {
    return job.fromGuildmate === true;
}

/** Whether a rescuer would be paid an offered item for this SOS. */
export function rescueOffersItem(job: Pick<RescueJob, 'rewardItemId' | 'rewardClaimed'>): boolean {
    return !rescueRewardClaimed(job) && !!job.rewardItemId && isRescueGiftItem(job.rewardItemId);
}

/**
 * The rescue tab's order: a guildmate's SOS before everybody else's (doc 102
 * §4 idea 4, owner 2026-12-24), and within each of the two groups the board's
 * own order (owner 2026-12-02): an SOS whose reward is still
 * there first (a shared SOS a first rescue already paid out comes after,
 * parent #6019), then one with a thank-you offer, then the shallower floor
 * (a quicker rescue), then the one closest to closing, then the board's own
 * order (newest first) for a tie.
 */
export function sortRescueJobs<T extends Pick<RescueJob, 'rewardItemId' | 'rewardClaimed' | 'floor' | 'createdAt' | 'closesAt' | 'fromGuildmate'>>(
    jobs: readonly T[],
): T[] {
    const deadline = (job: T) => rescueSosDeadline(job) ?? Number.POSITIVE_INFINITY;
    return jobs
        .map((job, index) => ({ job, index }))
        .sort((a, b) =>
            Number(rescueFromGuildmate(b.job)) - Number(rescueFromGuildmate(a.job)) ||
            Number(rescueRewardClaimed(a.job)) - Number(rescueRewardClaimed(b.job)) ||
            Number(rescueOffersItem(b.job)) - Number(rescueOffersItem(a.job)) ||
            a.job.floor - b.job.floor ||
            deadline(a.job) - deadline(b.job) ||
            a.index - b.index)
        .map(entry => entry.job);
}
