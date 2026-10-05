import { gameCivilMinutes } from '@singularity/pmd-contracts';

/**
 * The instant at which New York's wall clock reads the given civil time —
 * what the town lighting and the lake read (#1453). A spec that means "21:00"
 * writes `newYorkTime(2026, 9, 3, 21)`, where `new Date(2026, 9, 3, 21)`
 * would mean 21:00 in whatever zone the test process happens to run in.
 * Month is 0-based, as `Date`'s. A time New York skips (02:30 on a
 * spring-forward Sunday) lands an hour either side of it.
 */
export function newYorkTime(year: number, monthIndex: number, day: number, hour = 0, minute = 0, second = 0): Date {
    const target = hour * 60 + minute + second / 60;
    // EST first; New York is never more than an hour off it.
    let at = Date.UTC(year, monthIndex, day, hour + 5, minute, second);
    for (let pass = 0; pass < 2; pass++) {
        let diff = gameCivilMinutes(new Date(at)) - target;
        if (diff > 720) diff -= 1440;
        if (diff <= -720) diff += 1440;
        at -= Math.round(diff * 60_000);
    }
    return new Date(at);
}

/**
 * Run `body` with the process in IANA zone `zone`, then put `TZ` back.
 *
 * Node re-reads `process.env.TZ` on assignment, so a `Date`'s local getters
 * follow it at once. Restored in `finally`: specs share a worker
 * (`isolate: false`), and a zone left behind would move every later spec's
 * local clock.
 *
 * The body is handed the zone's offset at `probe` (minutes, as
 * `getTimezoneOffset` reports it) so a spec can assert the switch took
 * effect rather than pass vacuously on a host already in that zone.
 */
export function inProcessTimezone<T>(zone: string, probe: Date, body: (offsetMinutes: number) => T): T {
    const previous = process.env['TZ'];
    process.env['TZ'] = zone;
    try {
        return body(probe.getTimezoneOffset());
    } finally {
        if (previous === undefined) delete process.env['TZ'];
        else process.env['TZ'] = previous;
    }
}
