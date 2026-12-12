/**
 * One of the client's latest errors, as the bug report shows it (#6342):
 * when, where it was caught (the report's `where` tag) and the error's name
 * and message, cut to `BALANCE.bugReport.recentErrorMessageChars`. Never a
 * stack, never the report's extra or context objects.
 */
export interface RecentClientError {
    /** ISO time it was recorded. */
    readonly at: string;
    readonly where: string;
    readonly message: string;
}

/** "name: message" for an Error, the string itself for a string, the type otherwise. */
export function recentErrorMessage(error: unknown, maxChars: number): string {
    const text = error instanceof Error ? `${error.name}: ${error.message}` : typeof error === 'string' ? error : typeof error;
    return text.length > maxChars ? text.slice(0, maxChars) : text;
}

/**
 * The newest `capacity` errors, oldest first. Memory only: one ring per
 * `CrashReportService` instance, never module state (the unit suite shares
 * module singletons across spec files).
 */
export class RecentErrorRing {
    private readonly entries: RecentClientError[] = [];

    constructor(private readonly limits: { readonly capacity: number; readonly messageChars: number }) {}

    record(error: unknown, where: string, now: Date = new Date()): void {
        this.entries.push({ at: now.toISOString(), where, message: recentErrorMessage(error, this.limits.messageChars) });
        while (this.entries.length > this.limits.capacity) this.entries.shift();
    }

    /** A copy: the caller cannot change the ring. */
    list(): readonly RecentClientError[] {
        return this.entries.map(entry => ({ ...entry }));
    }
}
