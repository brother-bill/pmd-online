/**
 * Errors that are not the game's: thrown by what a visitor's own browser put
 * into the page (a wallet extension, an in-app browser's injected script, an
 * ad blocker's shim). Launch day (2026-12-02) sent a third of the
 * `pmd-online` project's issues from them, PMD-ONLINE-16 (`window.ethereum`)
 * and -17 (`__firefox__`) among them. They bury real faults and spend the
 * event quota, and nothing the game changes can fix them.
 *
 * `foreignErrorReason` decides, from the error alone, and only says "foreign"
 * on positive evidence: an error it cannot place (no stack, a stack with no
 * web URL in it) is the game's and is sent. `ForeignReportTally` counts what
 * it drops, so the drop is never silent: one sampled summary a day per
 * device ("filtered N foreign reports", grouped as one issue).
 *
 * CSP violation reports never pass through here: the browser posts them
 * straight to Sentry from the policy's `report-uri`, so their filter belongs
 * where those reports can be intercepted, not in the client.
 */

/** Why an error was judged not the game's. */
export type ForeignErrorReason = 'injected-global' | 'extension-frame' | 'no-own-frame';

/**
 * Globals only injected scripts touch. The game never names any of them (a
 * grep of `src/` finds none: `kitchen-transport.ts`'s `messageHandlers` is a
 * field, never `webkit.messageHandlers`), so a message that does is theirs.
 */
export const INJECTED_GLOBALS: readonly { name: string; pattern: RegExp }[] = [
    // Wallet extensions and crypto in-app browsers (PMD-ONLINE-16): Safari's
    // "undefined is not an object (evaluating 'window.ethereum.selectedAddress')".
    { name: 'window.ethereum', pattern: /\bethereum\b/i },
    // Firefox for iOS's injected script (PMD-ONLINE-17): "Can't find variable: __firefox__".
    { name: '__firefox__', pattern: /__firefox__/ },
    // Chrome for iOS's injected script, the same thing from the other browser.
    { name: '__gCrWeb', pattern: /__gCrWeb/ },
    // An iOS app's WKWebView bridge, called by a script the app injected.
    { name: 'webkit.messageHandlers', pattern: /\bwebkit\.messageHandlers\b/ },
];

/**
 * Where browser extensions' scripts live. `webkit-masked-url:` is what Safari
 * shows in a stack instead of an extension's real URL.
 */
export const EXTENSION_SCHEMES: readonly string[] = [
    'chrome-extension:',
    'moz-extension:',
    'safari-web-extension:',
    'safari-extension:',
    'webkit-masked-url:',
];

/**
 * A stack frame's script URL, in V8's `at fn (url:1:2)` / `at url:1:2` and
 * Firefox/Safari's `fn@url:1:2` alike: the URL is followed by `:line` or
 * `:line:col`. Only web and extension URLs count, so a frame with no URL
 * (`<anonymous>`, `native code`) or a file path (a unit test's own stack)
 * places nothing.
 */
const FRAME_URL =
    /((?:blob:)?(?:https?|chrome-extension|moz-extension|safari-web-extension|safari-extension|webkit-masked-url):\/\/[^\s()@]+?)(?::\d+){1,2}(?=[\s)]|$)/gim;

/** The script URLs of an error's stack frames, top (where it was thrown) first. */
export function stackFrameUrls(error: unknown): string[] {
    if (!(error instanceof Error) || typeof error.stack !== 'string') return [];
    // V8 starts the stack with `Name: message`, and a message can carry a
    // URL with a line number of its own; only the frames say where it ran.
    // Firefox and Safari start with the frames, so the message is cut only
    // where it opens the stack: after nothing but `Name: `.
    const stack = error.stack;
    const at = error.message ? stack.indexOf(error.message) : -1;
    const opens = at >= 0 && /^(?:[\w$.]*: )?$/.test(stack.slice(0, at));
    const frames = opens ? stack.slice(at + error.message.length) : stack;
    return [...frames.matchAll(FRAME_URL)].map(match => match[1]);
}

/**
 * What Angular's global `error` listener reports when the window's
 * `ErrorEvent` carries no error object: `new Error(event.message, { cause:
 * event })`, thrown from the listener, so the wrapper's own stack is the
 * game's chunk and says nothing about where the failure was.
 */
interface ErrorEventLike {
    message: string;
    filename: string;
}

function wrappedErrorEvent(error: unknown): ErrorEventLike | null {
    if (!(error instanceof Error)) return null;
    const cause: unknown = (error as { cause?: unknown }).cause;
    if (typeof cause !== 'object' || cause === null) return null;
    const { message, filename } = cause as Partial<ErrorEventLike>;
    return typeof message === 'string' && typeof filename === 'string' ? { message, filename } : null;
}

function describeMessage(error: unknown): string {
    if (error instanceof Error) return error.message;
    if (typeof error === 'string') return error;
    return '';
}

const isExtensionUrl = (url: string) => EXTENSION_SCHEMES.some(scheme => url.toLowerCase().startsWith(scheme));

/** Whether a frame's script was served by the page's own origin (a `blob:` it made included). */
const isOwnUrl = (url: string, origin: string) =>
    origin !== '' && (url.startsWith(`${origin}/`) || url.startsWith(`blob:${origin}/`));

/**
 * Why `error` is not the game's, or null when it is (or might be):
 *
 *  1. `injected-global`: its message names a global only an injected script
 *     uses (`INJECTED_GLOBALS`).
 *  2. `extension-frame`: it was thrown in an extension's script (the TOP
 *     frame is an extension URL). An extension frame lower down is not
 *     enough: extensions that wrap `addEventListener` or `fetch` put
 *     themselves under the game's own throws.
 *  3. `no-own-frame`: its stack names scripts, and none of them is the
 *     page's own origin (`origin`, `location.origin`), where every chunk of
 *     the game is served from. A third-party script an extension added
 *     (connect.facebook.net) throws like that; the game's code never does.
 *     A cross-origin "Script error." is the same case: the browser hides
 *     the details only for a script from another origin.
 *
 * Anything else is sent: an error with no stack, a stack with no URL (a
 * rejection with a string, a frame the engine would not name), or any frame
 * of the game's own.
 */
export function foreignErrorReason(error: unknown, origin: string): ForeignErrorReason | null {
    const event = wrappedErrorEvent(error);
    const message = event ? event.message : describeMessage(error);
    if (INJECTED_GLOBALS.some(({ pattern }) => pattern.test(message))) return 'injected-global';
    if (event) {
        if (isExtensionUrl(event.filename)) return 'extension-frame';
        if (event.filename) return isOwnUrl(event.filename, origin) ? null : 'no-own-frame';
        return /^Script error\.?$/.test(event.message) ? 'no-own-frame' : null;
    }
    const urls = stackFrameUrls(error);
    if (urls.length === 0) return null;
    if (isExtensionUrl(urls[0])) return 'extension-frame';
    return urls.some(url => isOwnUrl(url, origin)) ? null : 'no-own-frame';
}

/** The `where` tag, message prefix and grouping of the daily summary. */
export const FOREIGN_SUMMARY_WHERE = 'crash-report/foreign';

/** localStorage: the tally of the day so far, per device, never synced. */
export const FOREIGN_TALLY_KEY = 'pmd:foreign-reports';

/** The longest sample message kept: enough to recognize, short enough to carry nothing much. */
export const FOREIGN_SAMPLE_MAX_CHARS = 120;

/** One device's tally for one UTC day. */
export interface ForeignTallyDay {
    /** `YYYY-MM-DD`, UTC. */
    day: string;
    count: number;
    reasons: Partial<Record<ForeignErrorReason, number>>;
    /** The first message dropped that day, cut to `FOREIGN_SAMPLE_MAX_CHARS`. */
    sample: string;
}

/** The summary to send: an earlier day's tally, and the rate it was sampled at. */
export interface ForeignSummary extends ForeignTallyDay {
    sampleRate: number;
}

/** The storage a tally reads and writes: localStorage, or a spec's map. */
export interface TallyStorage {
    getItem(key: string): string | null;
    setItem(key: string, value: string): void;
}

const utcDay = (now: number) => new Date(now).toISOString().slice(0, 10);

const REASONS: readonly ForeignErrorReason[] = ['injected-global', 'extension-frame', 'no-own-frame'];

function parseTally(raw: string | null): ForeignTallyDay | null {
    if (!raw) return null;
    try {
        const value: unknown = JSON.parse(raw);
        if (typeof value !== 'object' || value === null || Array.isArray(value)) return null;
        const { day, count, reasons, sample } = value as Record<string, unknown>;
        if (typeof day !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(day)) return null;
        if (typeof count !== 'number' || !Number.isSafeInteger(count) || count < 0) return null;
        const counts: ForeignTallyDay['reasons'] = {};
        if (typeof reasons === 'object' && reasons !== null) {
            for (const reason of REASONS) {
                const n = (reasons as Record<string, unknown>)[reason];
                if (typeof n === 'number' && Number.isSafeInteger(n) && n > 0) counts[reason] = n;
            }
        }
        return { day, count, reasons: counts, sample: typeof sample === 'string' ? sample.slice(0, FOREIGN_SAMPLE_MAX_CHARS) : '' };
    } catch {
        return null;
    }
}

/**
 * Counts the errors dropped as foreign, per UTC day, in localStorage, and
 * hands back an EARLIER day's count once, the first time something is
 * dropped on a later day: that is the summary to send. It is sampled
 * (`sampleRate`, the share of devices' days that send theirs; the event says
 * the rate, so a count can be scaled back up), so a whole player base with
 * one noisy extension costs a few events a day, not one each.
 *
 * A day with nothing dropped sends nothing, and a device that drops on one
 * day and never again keeps its last day's count. Storage that throws
 * (private modes) or holds garbage starts a fresh day; counting must never
 * be what breaks error reporting.
 */
export class ForeignReportTally {
    constructor(
        private readonly storage: () => TallyStorage | null,
        private readonly sampleRate: number,
        private readonly random: () => number = Math.random,
    ) {}

    record(reason: ForeignErrorReason, message: string, now: number): ForeignSummary | null {
        const today = utcDay(now);
        let store: TallyStorage | null = null;
        let stored: ForeignTallyDay | null = null;
        try {
            store = this.storage();
            stored = parseTally(store?.getItem(FOREIGN_TALLY_KEY) ?? null);
        } catch {
            store = null;
        }
        let summary: ForeignSummary | null = null;
        let current: ForeignTallyDay;
        if (stored && stored.day === today) {
            current = stored;
        } else {
            if (stored && stored.day < today && stored.count > 0 && this.random() < this.sampleRate) {
                summary = { ...stored, sampleRate: this.sampleRate };
            }
            current = { day: today, count: 0, reasons: {}, sample: '' };
        }
        current.count += 1;
        current.reasons[reason] = (current.reasons[reason] ?? 0) + 1;
        if (!current.sample) current.sample = message.slice(0, FOREIGN_SAMPLE_MAX_CHARS);
        try {
            store?.setItem(FOREIGN_TALLY_KEY, JSON.stringify(current));
        } catch {
            // Full or refused: today's count is lost, the drop still happens.
        }
        return summary;
    }
}

/** The summary's message: one issue (the fingerprint), its count in the title. */
export const foreignSummaryMessage = (summary: ForeignSummary) =>
    `filtered ${summary.count} foreign report${summary.count === 1 ? '' : 's'}`;
