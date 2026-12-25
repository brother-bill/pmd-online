import type { ConsoleMessage, Page } from '@playwright/test';

/** The reads in progress, for `stopConsoleArgs`. */
const reading: { page: Page; listener: (message: ConsoleMessage) => void }[] = [];

/**
 * Every console line's arguments, as values, so a tags object can be read.
 *
 * Each argument is a round trip the page answers between two frames, and a
 * floor logs some 2,900 lines. A listener left on the worker's shared page
 * costs the tests after it 18,000 of those: at 2560x1440 no asset reached the
 * page for 80 s behind them (2026-12-24). So a spec that calls this passes
 * `stopConsoleArgs` to its `test.afterEach`.
 */
export function consoleArgs(page: Page): unknown[][] {
    const lines: unknown[][] = [];
    const listener = (message: ConsoleMessage) => {
        void Promise.all(message.args().map(arg => arg.jsonValue().catch(() => null))).then(args => lines.push(args));
    };
    page.on('console', listener);
    reading.push({ page, listener });
    return lines;
}

/** Stop every read `consoleArgs` started. */
export function stopConsoleArgs(): void {
    for (const { page, listener } of reading.splice(0)) page.off('console', listener);
}
