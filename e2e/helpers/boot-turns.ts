/**
 * One cold page load at a time, for a spec that boots several players at once.
 *
 * Why (nightly 2026-11-29, `dojo-seal`): the two players were booted with
 * `Promise.all`, so both pages loaded the bundle, compiled it and bootstrapped
 * Angular on the same CPUs at the same moment. That stretch is all CPU: every
 * script has arrived within ~2s of `load`, and what is left is parsing,
 * compiling and running ~11 MiB of JavaScript in a fresh context (a new
 * browser context shares no code cache with any other), then the test API's
 * chunk. Measured on the fleet box with CDP's 4x CPU throttle and the unit
 * suite running beside it, the two pages took 12.3s and 13.4s from `load` to
 * `__pmdTestApi`, against `openApp`'s 15s window. On a CI worker's two CPUs,
 * with three other workers on the box, the second page ran out of it.
 *
 * So each player's `openApp` takes a turn: the next page starts loading only
 * once the one before it has its test API. Everything after (`playFromMenu`,
 * the attestation, the party) still overlaps. It is not a wider timeout: each
 * page gets the CPUs to itself for the window `openApp` bounds, which is the
 * condition that window was sized for (one page booting).
 *
 *   const turn = bootTurns();
 *   await Promise.all(specs.map(spec => bootPlayer(..., turn)));
 *   // inside bootPlayer:  await turn(() => openApp(page));
 *
 * A failed turn does not block the next: the queue moves on either way, and
 * the failure is the caller's to report.
 */
export type BootTurn = <T>(boot: () => Promise<T>) => Promise<T>;

export function bootTurns(): BootTurn {
    let queue: Promise<unknown> = Promise.resolve();
    return <T>(boot: () => Promise<T>): Promise<T> => {
        const mine = queue.then(boot);
        queue = mine.catch(() => undefined);
        return mine;
    };
}
