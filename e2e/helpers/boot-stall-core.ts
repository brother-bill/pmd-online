/**
 * What a page boot was doing when `openApp` gave up on it: the requests
 * still pending, the code files that arrived (status and time), the failed
 * requests, the console errors and the boot screen's own words.
 *
 * Why (#7315, 2026-12-20): nightly tests that reload the page stalled on the
 * boot notice's "Downloading the game…" on the CI runner, a different test
 * each night (save-file-transfer, save-reopen, the quiz's reload,
 * colosseum-reload, story-act1, native-home-visitor). The report said only
 * "waiting for locator('app-root') to be visible, 529 × locator resolved to
 * hidden" and the test's timeout. The traces that would have shown the
 * network were 18-31 MB and fell outside the failure upload's 20 MB budget
 * (`scripts/playwright-failure-evidence.mjs` in the superproject). This
 * report is a few KB of text, attached to the test as `text/plain`, so the
 * list reporter prints it in the job log under the failure and no upload
 * budget can leave it out.
 *
 * This file is the part with no browser in it (Node builtins only, nothing
 * from Playwright), so `src/testing/boot-stall.spec.ts` can drive it with
 * plain objects. `boot-stall.ts` wires it to a `Page`.
 */

/** The slice of a Playwright `Request` the recorder reads. */
export interface BootRequest {
    url(): string;
    method(): string;
    resourceType(): string;
    failure(): { errorText: string } | null;
}

/** The slice of a Playwright `Response` the recorder reads. */
export interface BootResponse {
    status(): number;
    request(): BootRequest;
}

/** A JS or CSS file that came back while the page booted. */
export interface ArrivedFile {
    readonly url: string;
    /** `null` when the request finished with no response seen (a cache hit Playwright did not report). */
    readonly status: number | null;
    /** From the request leaving to its body finishing. */
    readonly ms: number;
}

export interface FailedRequest {
    readonly url: string;
    readonly type: string;
    readonly error: string;
    readonly ms: number;
}

export interface PendingRequest {
    readonly url: string;
    readonly method: string;
    readonly type: string;
    /** How long it has been out. */
    readonly ageMs: number;
}

/** What the page itself said, read from inside it when the wait failed. */
export interface BootScreen {
    readonly url: string;
    readonly readyState: string;
    /** `performance.now()`: how long this document has existed. */
    readonly documentAgeMs: number;
    /** The boot notice's visible text, `(hidden)`, or `(gone)` once the app took over. */
    readonly notice: string;
    /** `app-root`'s child elements: 0 until Angular renders into it. */
    readonly appRootChildren: number;
    /** `window.__pmdBoot`: the inline boot script's hook, removed at hand-over. */
    readonly bootHook: boolean;
    /** `window.__pmdTestApi`: what `openApp` waits for last. */
    readonly testApi: boolean;
}

export interface BootStallSnapshot {
    /** Why the report was written: the error `openApp` failed with. */
    readonly reason: string;
    /** How long the `openApp` call had been running. */
    readonly elapsedMs: number;
    /** The page's origin (from its first document request), whose URLs are shown as paths. */
    readonly origin: string | null;
    readonly pending: readonly PendingRequest[];
    readonly files: readonly ArrivedFile[];
    readonly failed: readonly FailedRequest[];
    readonly consoleErrors: readonly string[];
    /** The boot screen, or why it could not be read (the page already closed). */
    readonly screen: BootScreen | string;
}

/** Caps that keep a report to a few KB whatever the page did. */
export const REPORT_LIMITS = {
    pending: 30,
    files: 80,
    failed: 20,
    consoleErrors: 15,
    /** Any single line (a URL, a console message) is cut to this. */
    lineChars: 200,
    /** …except the error `openApp` failed with and the boot notice's words, which carry more. */
    reasonChars: 400,
    /** The whole report, as a last bound. */
    totalChars: 16_000,
} as const;

/** A JS or CSS file, by what the browser fetched it as or by its extension. */
export function isCodeFile(request: Pick<BootRequest, 'url' | 'resourceType'>): boolean {
    const type = request.resourceType();
    if (type === 'script' || type === 'stylesheet') return true;
    let pathname: string;
    try {
        pathname = new URL(request.url()).pathname;
    } catch {
        pathname = request.url();
    }
    return /\.(m?js|css)$/i.test(pathname);
}

/**
 * Hears one page's requests, responses and console for the length of one
 * `openApp` call. Fed by `boot-stall.ts`'s listeners; holds nothing but what
 * it was told.
 */
export class BootRecorder {
    private readonly openedAt: number;
    private readonly out = new Map<BootRequest, number>();
    private readonly statuses = new WeakMap<BootRequest, number>();
    private readonly files: ArrivedFile[] = [];
    private readonly failed: FailedRequest[] = [];
    private readonly consoleErrors: string[] = [];
    private origin: string | null = null;

    constructor(private readonly now: () => number = Date.now) {
        this.openedAt = now();
    }

    request(request: BootRequest): void {
        this.out.set(request, this.now());
        if (this.origin === null && request.resourceType() === 'document') this.origin = originOf(request.url());
    }

    response(response: BootResponse): void {
        this.statuses.set(response.request(), response.status());
    }

    finished(request: BootRequest): void {
        const ms = this.settle(request);
        if (ms === null || !isCodeFile(request)) return;
        this.files.push({ url: request.url(), status: this.statuses.get(request) ?? null, ms });
    }

    failedRequest(request: BootRequest): void {
        const ms = this.settle(request);
        if (ms === null) return;
        this.failed.push({
            url: request.url(),
            type: request.resourceType(),
            error: request.failure()?.errorText ?? 'failed',
            ms,
        });
    }

    /** A console message: only errors are kept. */
    console(type: string, text: string): void {
        if (type === 'error') this.consoleErrors.push(text);
    }

    /** An uncaught exception in the page. */
    pageError(message: string): void {
        this.consoleErrors.push(`uncaught: ${message}`);
    }

    snapshot(reason: string, screen: BootScreen | string): BootStallSnapshot {
        const now = this.now();
        return {
            reason,
            elapsedMs: now - this.openedAt,
            origin: this.origin,
            pending: [...this.out].map(([request, at]) => ({
                url: request.url(),
                method: request.method(),
                type: request.resourceType(),
                ageMs: now - at,
            })),
            files: [...this.files],
            failed: [...this.failed],
            consoleErrors: [...this.consoleErrors],
            screen,
        };
    }

    /** Takes a request off the pending list; `null` for one this recorder never saw leave. */
    private settle(request: BootRequest): number | null {
        const at = this.out.get(request);
        if (at === undefined) return null;
        this.out.delete(request);
        return this.now() - at;
    }
}

function seconds(ms: number): string {
    return ms < 1000 ? `${Math.round(ms)}ms` : `${(ms / 1000).toFixed(1)}s`;
}

function cut(text: string, max: number = REPORT_LIMITS.lineChars): string {
    const flat = text.replace(/\s+/g, ' ').trim();
    return flat.length <= max ? flat : `${flat.slice(0, max - 1)}…`;
}

/** A same-origin URL as its path; anything else whole. Cut to a line. */
export function shortUrl(url: string, origin: string | null): string {
    let shown = url;
    try {
        const parsed = new URL(url);
        if (origin && parsed.origin === origin) shown = `${parsed.pathname}${parsed.search}`;
    } catch {
        // Not a URL (a data: or blob: one parses; anything else is shown as is).
    }
    return cut(shown);
}

function section<T>(title: string, rows: readonly T[], limit: number, line: (row: T) => string): string[] {
    const lines = [`${title} (${rows.length}):`];
    if (rows.length === 0) lines.push('  none');
    for (const row of rows.slice(0, limit)) lines.push(`  ${line(row)}`);
    if (rows.length > limit) lines.push(`  … and ${rows.length - limit} more`);
    return lines;
}

/** The report attached to the failed test: plain text, a few KB. */
export function formatBootStall(snapshot: BootStallSnapshot): string {
    const screen = snapshot.screen;
    const origin = snapshot.origin ?? (typeof screen === 'string' ? null : originOf(screen.url));
    const lines: string[] = [
        `openApp failed after ${seconds(snapshot.elapsedMs)}: ${cut(snapshot.reason, REPORT_LIMITS.reasonChars)}`,
        '',
    ];
    if (typeof screen === 'string') {
        lines.push(`Boot screen: ${screen}`);
    } else {
        lines.push(
            `Boot screen: ${screen.notice ? cut(screen.notice, REPORT_LIMITS.reasonChars) : '(empty)'}`,
            `  ${shortUrl(screen.url, null)} · document ${screen.readyState}, ${seconds(screen.documentAgeMs)} old` +
                ` · app-root children ${screen.appRootChildren}` +
                ` · __pmdBoot ${screen.bootHook ? 'present' : 'gone'}` +
                ` · __pmdTestApi ${screen.testApi ? 'present' : 'absent'}`,
        );
    }
    lines.push('');
    const pending = [...snapshot.pending].sort((a, b) => b.ageMs - a.ageMs);
    lines.push(
        ...section('Still pending, oldest first', pending, REPORT_LIMITS.pending, row =>
            `${seconds(row.ageMs).padStart(6)}  ${row.method} ${row.type.padEnd(10)} ${shortUrl(row.url, origin)}`,
        ),
    );
    lines.push('');
    lines.push(
        ...section('JS and CSS that arrived, in order', snapshot.files, REPORT_LIMITS.files, row =>
            `${String(row.status ?? '???')}  ${seconds(row.ms).padStart(6)}  ${shortUrl(row.url, origin)}`,
        ),
    );
    lines.push('');
    lines.push(
        ...section('Failed requests', snapshot.failed, REPORT_LIMITS.failed, row =>
            `${seconds(row.ms).padStart(6)}  ${row.type.padEnd(10)} ${shortUrl(row.url, origin)}  ${cut(row.error, 80)}`,
        ),
    );
    lines.push('');
    lines.push(...section('Console errors', snapshot.consoleErrors, REPORT_LIMITS.consoleErrors, text => cut(text)));
    const report = lines.join('\n');
    return report.length <= REPORT_LIMITS.totalChars
        ? report
        : `${report.slice(0, REPORT_LIMITS.totalChars)}\n… (report cut at ${REPORT_LIMITS.totalChars} characters)`;
}

function originOf(url: string): string | null {
    try {
        return new URL(url).origin;
    } catch {
        return null;
    }
}
