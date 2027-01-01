/**
 * One of the client's latest errors or handled warnings, as the bug report
 * shows it (#6342): when, where it was caught (the report's `where`) and the
 * error's name and message, or the warning's own message, cut to
 * `BALANCE.bugReport.recentErrorMessageChars`. Never a stack, never the
 * report's tags, extra or context objects.
 */
export interface RecentClientError {
    /** ISO time it was recorded; for a repeated warning, the latest time. */
    readonly at: string;
    readonly where: string;
    readonly message: string;
}

/** "name: message" for an Error, the string itself for a string, the type otherwise. */
export function recentErrorMessage(error: unknown, maxChars: number): string {
    const text = error instanceof Error ? `${error.name}: ${error.message}` : typeof error === 'string' ? error : typeof error;
    return text.length > maxChars ? text.slice(0, maxChars) : text;
}

/** A row and which of the two it is; `list()` leaves `warning` out. */
interface RingEntry extends RecentClientError {
    readonly warning: boolean;
}

/**
 * The newest `capacity` errors and handled warnings, oldest first. An error
 * outranks a warning: a full ring drops its oldest warning before any error,
 * so a warning that meets a ring full of errors is not kept. Memory only:
 * one ring per `CrashReportService` instance, never module state (the unit
 * suite shares module singletons across spec files).
 */
export class RecentErrorRing {
    private readonly entries: RingEntry[] = [];

    constructor(private readonly limits: { readonly capacity: number; readonly messageChars: number }) {}

    record(error: unknown, where: string, now: Date = new Date()): void {
        this.add({ at: now.toISOString(), where, message: recentErrorMessage(error, this.limits.messageChars), warning: false });
    }

    /**
     * A handled warning. The same one again (`where` and message) moves its
     * row to the end with the new time, so the list stays oldest first.
     */
    recordWarning(message: string, where: string, now: Date = new Date()): void {
        const entry = { at: now.toISOString(), where, message: recentErrorMessage(message, this.limits.messageChars), warning: true };
        const earlier = this.entries.findIndex(row => row.warning && row.where === where && row.message === entry.message);
        if (earlier !== -1) this.entries.splice(earlier, 1);
        this.add(entry);
    }

    private add(entry: RingEntry): void {
        this.entries.push(entry);
        while (this.entries.length > this.limits.capacity) {
            const oldestWarning = this.entries.findIndex(row => row.warning);
            this.entries.splice(Math.max(oldestWarning, 0), 1);
        }
    }

    /** A copy: the caller cannot change the ring. */
    list(): readonly RecentClientError[] {
        return this.entries.map(({ at, where, message }) => ({ at, where, message }));
    }
}

/** An error nobody caught, as it reached the window, and when (`performance.now()`). */
export interface UncaughtError {
    readonly at: number;
    readonly error: unknown;
}

/**
 * The newest uncaught error at or before `at` (`performance.now()`): what was
 * thrown just before something stopped. Null when nothing was.
 */
export function uncaughtBefore(errors: readonly UncaughtError[], at: number): UncaughtError | null {
    return errors.filter(entry => entry.at <= at).at(-1) ?? null;
}
