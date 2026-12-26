import { DAILY_JOBS_MAX } from '@singularity/pmd-contracts';
import { isRecord } from '../util/is-record';

/**
 * The daily jobs on this team's board today (doc 05 §2), so that both screens
 * that show them (the bulletin board and the Set Out gate) show the same ones
 * all day, and a dungeon reached at noon only adds jobs. Kept in
 * `townRecords.daily.board`, beside what came from other players, so it needs
 * no database version bump and travels with the cloud save.
 *
 * Its keeper is gameplay: `dailyJobsFor` answers at most `DAILY_JOBS_MAX`
 * jobs, and the next day's list replaces this one, so it never grows.
 * `save-list-keepers.spec.ts` holds that.
 */
export interface DailyBoardRecord {
    /** The game day `jobs` belongs to. */
    day: string;
    /** Job ids, in the board's order. */
    jobs: string[];
}

/** The ids posted on `day`, read defensively; none when the record is another day's. */
export function postedJobIds(raw: unknown, day: string): string[] {
    if (!isRecord(raw) || raw['day'] !== day || !Array.isArray(raw['jobs'])) return [];
    return raw['jobs'].filter((id): id is string => typeof id === 'string').slice(0, DAILY_JOBS_MAX);
}
