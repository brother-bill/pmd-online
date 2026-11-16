import { parseDayKey } from '@singularity/pmd-contracts';
import { formatDayKey } from '../../../../shared/lib/time/day-key';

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
