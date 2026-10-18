/**
 * How long the running test has left on its own clock (the config's 90s, or
 * three times that under `test.slow()`), for helpers that loop.
 *
 * A loop that is still going when the test times out takes its evidence with
 * it: Playwright closes the page, and every read after that is "Target page,
 * context or browser has been closed" (`fixtures.ts`). So a walk or a story
 * wait checks this between steps and, with `REPORT_RESERVE_MS` left, stops
 * and throws what the floor says about itself while the page can still
 * answer. That turns "Test timeout of 90000ms exceeded" into a failure that
 * says whether the loop was slow (turns kept landing) or stalled (one
 * stopped). It is not a pace check: nothing here fails a test any sooner
 * than its own timeout would have, bar the reserve the report needs.
 *
 * The `game` fixture starts the clock (`startTestClock`) with the time its
 * warm reset already spent, and stops it when the test ends. A boot on the
 * fixture's own clock is not counted, as the config does not count it.
 */

interface RunningTest {
    /** The test's live timeout: `test.slow()` raises it mid-test. */
    readonly timeout: number;
}

let clock: { test: RunningTest; startedAt: number } | null = null;

/** Begin the running test's clock, `spentMs` ago. */
export function startTestClock(test: RunningTest, spentMs = 0): void {
    clock = { test, startedAt: Date.now() - spentMs };
}

export function stopTestClock(): void {
    clock = null;
}

/**
 * What a loop keeps back for its report. A `takeTurn` prompt wait gives up
 * on a stalled loop after 10s (`STALL_MS` in pmd-capture), and the report is
 * one evaluate, so a loop that checks between turns still gets its account
 * out before the test's own timeout.
 */
export const REPORT_RESERVE_MS = 12_000;

/** Milliseconds the running test has left; Infinity with no clock (or no timeout). */
export function testTimeLeft(): number {
    if (!clock || clock.test.timeout <= 0) return Infinity;
    return clock.startedAt + clock.test.timeout - Date.now();
}

/** Is it time to stop and report? */
export function testBudgetSpent(): boolean {
    return testTimeLeft() < REPORT_RESERVE_MS;
}

/** How long a wait may take and still leave the report its reserve (at least 1ms). */
export function waitBudget(): number {
    const left = testTimeLeft() - REPORT_RESERVE_MS;
    return Number.isFinite(left) ? Math.max(1, Math.floor(left)) : 0;
}
