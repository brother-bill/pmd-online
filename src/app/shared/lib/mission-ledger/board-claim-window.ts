import { parseDayKey } from '@singularity/pmd-contracts';
import { formatDayKey } from '../time/day-key';

/**
 * How long a daily board job can be turned in: on the game day of the board
 * it was posted on, and the day after.
 *
 * This is api-time's window, not ours to choose. `POST /pmd/board/complete`
 * accepts only today's game day and yesterday's (`pmdClaimableBoardDates`,
 * api-time #549, audit APISEC-10 / PMD-01) and answers 400 for any other
 * `boardDate`, because every completion mints vault Poké and the completion
 * row caps that only per (user, boardDate, missionId). The day of grace is
 * for a job accepted just before the 02:00 America/New_York rollover.
 *
 * Before this module the client let an accepted job live forever: a job
 * accepted on day D and turned in on D+2 paid its money and RP here while
 * the server refused the vault credit in silence. So a board job whose
 * window has closed is taken off the list (`SaveService.expireBoardMissions`)
 * and a turn-in outside it pays nothing.
 *
 * Pure calendar arithmetic on the `YYYY-MM-DD` labels, like the server's
 * `pmdPreviousDay`: "now minus 24 hours" would break on the 23- and 25-hour
 * game days that hold a DST change. Which day it IS comes from the caller
 * (`ServerClock.gameDay()`).
 */

/** The day key before `dayKey`, or null for a malformed key. */
export function previousDayKey(dayKey: string): string | null {
    const date = parseDayKey(dayKey);
    if (!date) return null;
    date.setUTCDate(date.getUTCDate() - 1);
    return formatDayKey(date);
}

/**
 * May a job from the `boardDate` board still be turned in on game day
 * `today`? True for a job that is not a board job at all (`boardDate` empty:
 * a side quest or a rescue, which have windows of their own) and, so that a
 * clock we cannot read never takes a job away, for a malformed `today`.
 *
 * Only a job OLDER than the window is closed. A board dated after `today`
 * stays open: `today` is this device's word for the game day, and while
 * `ServerClock` has not synced a device clock a day behind reads a job taken
 * from the server's board today as tomorrow's. That job is one the server
 * still pays, so it must not come off the list or be refused here; the
 * server's own out-of-window answer (`board-completion.ts`) is what refuses
 * a date that really is outside the window. A malformed `boardDate` is
 * closed: no window could ever take it.
 */
export function isBoardClaimOpen(boardDate: string, today: string): boolean {
    if (!boardDate) return true;
    const yesterday = previousDayKey(today);
    if (yesterday === null) return true;
    if (parseDayKey(boardDate) === null) return false;
    // `YYYY-MM-DD` labels order as strings do.
    return boardDate >= yesterday;
}

/** The fields of a mission doc the window reads. */
export interface BoardJobLike {
    id: string;
    boardDate: string;
    status: string;
}

/**
 * The board jobs on the list whose turn-in window closed by `today`.
 * A claimed job is history, not a job, so it is never one of them.
 */
export function expiredBoardJobs<D extends BoardJobLike>(docs: readonly D[], today: string): D[] {
    return docs.filter(doc => doc.status !== 'claimed' && !isBoardClaimOpen(doc.boardDate, today));
}

/**
 * How many game days a CLAIMED daily board job stays in the ledger. Its
 * window closed a day after the posting, and a board id carries its date, so
 * a claimed job can never be taken or paid again once the window is past:
 * keeping it only fills the save. The ledger is capped at
 * `SAVE_LIMITS.missionsMax` (256) docs, and a player who turned in a dozen
 * jobs a day reached it, after which every cloud push was refused as "too
 * large" and the save stayed on one device (2026-12-10). A week keeps the
 * recent history the board and the log read.
 */
export const CLAIMED_BOARD_JOB_KEEP_DAYS = 7;

/** The day key `days` before `dayKey`, or null for a malformed key. */
function dayKeyBefore(dayKey: string, days: number): string | null {
    let key: string | null = dayKey;
    for (let step = 0; step < days && key !== null; step++) key = previousDayKey(key);
    return key;
}

/**
 * The claimed daily board jobs older than `keepDays` game days by `today`:
 * history nothing reads any more (`CLAIMED_BOARD_JOB_KEEP_DAYS`). A claimed
 * job that is not a board job (`boardDate` empty: a side quest or a rescue)
 * is never one of them, since its id is not dated and the claim is what stops
 * it being taken again. A clock we cannot read removes nothing.
 */
export function staleClaimedBoardJobs<D extends BoardJobLike>(
    docs: readonly D[],
    today: string,
    keepDays: number = CLAIMED_BOARD_JOB_KEEP_DAYS,
): D[] {
    const oldest = dayKeyBefore(today, keepDays);
    if (oldest === null) return [];
    return docs.filter(
        doc => doc.status === 'claimed' && doc.boardDate !== '' && doc.boardDate < oldest,
    );
}
