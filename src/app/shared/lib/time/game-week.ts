import { gameWeekKey, nextGameDayRollover } from '@singularity/pmd-contracts';

/**
 * The smallest instant after `instant` at which `gameWeekKey` changes: when
 * the week's raid rotates (Monday 02:00 New York, the game day's own
 * boundary, `game-day.ts` in pmd-contracts).
 *
 * It steps from rollover to rollover with `nextGameDayRollover`, so it is
 * exact across a clock change the way that is, and a week holds seven game
 * days, so it ends within seven steps. Which instant is "now" is the
 * caller's: `ServerClock.now()`, never a bare `new Date()`.
 */
export function nextGameWeekRollover(instant: Date): Date {
    const week = gameWeekKey(instant);
    let next = nextGameDayRollover(instant);
    // Eight is only a bound on a loop that always ends by the seventh step.
    for (let step = 1; step < 8 && gameWeekKey(next) === week; step++) next = nextGameDayRollover(next);
    return next;
}
