import type { RescueJob } from '@singularity/pmd-contracts';
import { rescueShortTime } from './rescue-claim-time';

type Translate = (key: string, params?: Record<string, string | null | undefined>) => string;
type ClaimFields = Pick<RescueJob, 'claimedByName' | 'claimExpiresAt'> & Partial<Pick<RescueJob, 'startedAt'>>;

/**
 * `20m left`, off the server's deadline: the board's "refresh" line once it
 * has passed, and its "unavailable" line when there is none to read.
 */
function timeLeft(deadline: string | null | undefined, now: number, t: Translate): string {
    const time = rescueShortTime(deadline, now);
    return t(time === '0m' ? 'story.rescue.revalidate' : time ? 'story.rescue.time-left' : 'story.rescue.time-unavailable', { time });
}

/**
 * A claimed SOS as its POSTER reads it (the bulletin board's My SOS row,
 * the expedition board): "Waiting for Bree to set out · 18m left" until the
 * claimer enters the dungeon (`startedAt`), then "Bree is on the way".
 * Every time is the server's (`claimExpiresAt` is the start-by time until
 * set-out); nothing here knows how long a window is.
 */
export function posterClaimText(job: ClaimFields, now: number, t: Translate): string {
    const name = job.claimedByName;
    if (job.startedAt) return t(name ? 'story.rescue.on-the-way' : 'story.rescue.on-the-way-unnamed', { name });
    return `${t(name ? 'story.rescue.waiting-set-out' : 'story.rescue.waiting-set-out-unnamed', { name })} · ` +
        timeLeft(job.claimExpiresAt, now, t);
}

/**
 * A claimed rescue as the RESCUER reads it (the Accepted tab): "Enter the
 * dungeon within 18m" before set-out, then "On the way · 5h 59m left" to
 * the claim's cap.
 */
export function rescuerClaimText(job: ClaimFields, now: number, t: Translate): string {
    if (job.startedAt) return `${t('story.rescue.you-on-the-way')} · ${timeLeft(job.claimExpiresAt, now, t)}`;
    const time = rescueShortTime(job.claimExpiresAt, now);
    return time && time !== '0m' ? t('story.rescue.set-out-within', { time }) : timeLeft(job.claimExpiresAt, now, t);
}
