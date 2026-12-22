import { test } from '@playwright/test';
import type { ConsoleMessage, Page, Request, Response } from '@playwright/test';
import { openApp as captureOpenApp } from '@singularity/pmd-capture/automation';
import { BootRecorder, formatBootStall, type BootScreen } from './boot-stall-core';

/**
 * The library's `openApp`, bounded, with a report of what the boot was doing
 * when it failed (`boot-stall-core.ts` says why, #7315).
 *
 * The library's own wait for `app-root` has no timeout of its own, so a boot
 * that never finished used to run until the TEST's timeout. Playwright then
 * closes the page before anything can read it, and the report said only
 * that the page was gone. So the whole call is bounded here, comfortably
 * under the 90s test timeout, and the report is written while the page is
 * still open to be asked.
 *
 * The library stays as it is: the wrapper calls it, listening to the page
 * around the call. Every e2e caller already takes `openApp` from
 * `helpers/boot.ts`, which re-exports this one.
 */

/**
 * How long the page load through `__pmdTestApi` may take before the boot is
 * judged stalled. A whole worker boot (page load, Play and the first reset)
 * took 9-23s on the CI runner in nightly 50605872222 (`bootMs` in
 * `e2e-timings.json`, 18 boots), and the boot notice itself calls a load
 * stuck at 30s (`BALANCE.bootWatch.stuckAfterMs`). Sixty seconds is past
 * both and still leaves a test that reloads some way in its 90s.
 */
export const OPEN_APP_DEADLINE_MS = 60_000;

/** How long reading the boot screen may take; a page this sick may not answer. */
const SCREEN_READ_MS = 3_000;

export class BootStallError extends Error {
    constructor(ms: number) {
        super(
            `openApp: the game had not booted ${Math.round(ms / 1000)}s after the page load began ` +
                '(the boot-stall attachment lists what was still pending)',
        );
        this.name = 'BootStallError';
    }
}

/** `openApp` from `@singularity/pmd-capture/automation`, bounded and reported. */
export async function openApp(page: Page, params: Record<string, string> = {}): Promise<void> {
    const recorder = new BootRecorder();
    const stopListening = listen(page, recorder);
    const open = captureOpenApp(page, params);
    let timer: ReturnType<typeof setTimeout> | undefined;
    const late = new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new BootStallError(OPEN_APP_DEADLINE_MS)), OPEN_APP_DEADLINE_MS);
    });
    try {
        await Promise.race([open, late]);
    } catch (error) {
        // The library's wait goes on after a deadline; it ends when the
        // page closes, and that rejection is nobody's to report.
        open.catch(() => undefined);
        await reportBootStall(page, recorder, error);
        throw error;
    } finally {
        clearTimeout(timer);
        stopListening();
    }
}

function listen(page: Page, recorder: BootRecorder): () => void {
    const onRequest = (request: Request): void => recorder.request(request);
    const onResponse = (response: Response): void => recorder.response(response);
    const onFinished = (request: Request): void => recorder.finished(request);
    const onFailed = (request: Request): void => recorder.failedRequest(request);
    const onConsole = (message: ConsoleMessage): void => recorder.console(message.type(), message.text());
    const onPageError = (error: Error): void => recorder.pageError(error.message);
    page.on('request', onRequest);
    page.on('response', onResponse);
    page.on('requestfinished', onFinished);
    page.on('requestfailed', onFailed);
    page.on('console', onConsole);
    page.on('pageerror', onPageError);
    return () => {
        page.off('request', onRequest);
        page.off('response', onResponse);
        page.off('requestfinished', onFinished);
        page.off('requestfailed', onFailed);
        page.off('console', onConsole);
        page.off('pageerror', onPageError);
    };
}

async function reportBootStall(page: Page, recorder: BootRecorder, error: unknown): Promise<void> {
    const reason = error instanceof Error ? error.message : String(error);
    const screen = await readBootScreen(page);
    const report = formatBootStall(recorder.snapshot(reason, screen));
    let attached = false;
    try {
        // Throws outside a test (the worker fixture's first boot).
        await test.info().attach('boot-stall', { body: report, contentType: 'text/plain' });
        attached = true;
    } catch {
        // Printed below instead.
    }
    // A closed page here means the test's own timeout fired first, and an
    // attachment made after that may never reach the report, so the log
    // gets it too.
    if (!attached || typeof screen === 'string') console.log(`[boot-stall]\n${report}`);
}

async function readBootScreen(page: Page): Promise<BootScreen | string> {
    if (page.isClosed()) return 'the page was already closed (the test timed out first)';
    let timer: ReturnType<typeof setTimeout> | undefined;
    const slow = new Promise<string>(resolve => {
        timer = setTimeout(() => resolve(`the page did not answer within ${SCREEN_READ_MS}ms`), SCREEN_READ_MS);
    });
    const read = page
        .evaluate((): BootScreen => {
            const notice = document.getElementById('pmd-boot-notice');
            const w = window as unknown as Record<string, unknown>;
            return {
                url: location.href,
                readyState: document.readyState,
                documentAgeMs: Math.round(performance.now()),
                notice: !notice ? '(gone)' : notice.hidden ? '(hidden)' : notice.innerText.replace(/\s*\n\s*/g, ' | ').trim(),
                appRootChildren: document.querySelector('app-root')?.childElementCount ?? -1,
                bootHook: '__pmdBoot' in w,
                testApi: '__pmdTestApi' in w,
            };
        })
        .catch((error: unknown) => `could not read it: ${error instanceof Error ? error.message.split('\n')[0] : String(error)}`);
    try {
        return await Promise.race([read, slow]);
    } finally {
        clearTimeout(timer);
    }
}
