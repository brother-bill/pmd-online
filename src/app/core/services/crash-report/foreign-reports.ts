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
 * device ("filtered N foreign reports", grouped as one issue), which also
 * carries the day's expected-network counts (`expected-network.ts`) and its
 * paired party links (`paired-outcomes.ts`).
 *
 * CSP violation reports never pass through here: the browser posts them
 * straight to Sentry from the policy's `report-uri`, so their filter belongs
 * where those reports can be intercepted, not in the client.
 */

import { EXPECTED_NETWORK_KIND_IDS, type ExpectedNetworkKind } from './expected-network';
import { PAIRED_KEYS_PER_DAY_MAX, parsePairedOutcomeKey, pairedOutcomeKey, type PairedOutcome } from './paired-outcomes';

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
    /** Errors dropped as not the game's. */
    count: number;
    reasons: Partial<Record<ForeignErrorReason, number>>;
    /** The first message dropped that day, cut to `FOREIGN_SAMPLE_MAX_CHARS`. */
    sample: string;
    /**
     * Expected-network degradations reported that day, per kind
     * (`expected-network.ts`), whether or not one was sent.
     */
    network: Partial<Record<ExpectedNetworkKind, number>>;
    /**
     * Whether this device's day is one that sends expected-network events,
     * drawn once per day at `TallyRates.network`. Absent on a record written
     * before the budget existed; drawn on first use.
     */
    networkSampled?: boolean;
    /**
     * Party links paired that day, per `pairedOutcomeKey` combination
     * (`paired-outcomes.ts`). Absent until the first one.
     */
    paired?: Record<string, number>;
}

/** The summary to send: an earlier day's tally, and the rate it was sampled at. */
export interface ForeignSummary {
    day: string;
    count: number;
    reasons: Partial<Record<ForeignErrorReason, number>>;
    sample: string;
    network: Partial<Record<ExpectedNetworkKind, number>>;
    /** Present only when the day paired a party link. */
    paired?: Record<string, number>;
    sampleRate: number;
}

/** The storage a tally reads and writes: localStorage, or a spec's map. */
export interface TallyStorage {
    getItem(key: string): string | null;
    setItem(key: string, value: string): void;
}

/**
 * The two samples a tally draws, each a share of devices' days (0..1):
 * `summary`, whether an earlier day's tally is sent as the daily summary,
 * and `network`, whether today sends expected-network events at all.
 */
export interface TallyRates {
    summary: number;
    network: number;
}

const utcDay = (now: number) => new Date(now).toISOString().slice(0, 10);

const REASONS: readonly ForeignErrorReason[] = ['injected-global', 'extension-frame', 'no-own-frame'];

function parseCounts<K extends string>(value: unknown, keys: readonly K[]): Partial<Record<K, number>> {
    const counts: Partial<Record<K, number>> = {};
    if (typeof value !== 'object' || value === null) return counts;
    for (const key of keys) {
        const n = (value as Record<string, unknown>)[key];
        if (typeof n === 'number' && Number.isSafeInteger(n) && n > 0) counts[key] = n;
    }
    return counts;
}

/** Stored paired counts: known keys with whole positive counts, at most `PAIRED_KEYS_PER_DAY_MAX`; absent when none. */
function parsePaired(value: unknown): Record<string, number> | undefined {
    if (typeof value !== 'object' || value === null || Array.isArray(value)) return undefined;
    const counts: Record<string, number> = {};
    let kept = 0;
    for (const [key, n] of Object.entries(value as Record<string, unknown>)) {
        if (kept >= PAIRED_KEYS_PER_DAY_MAX) break;
        if (!parsePairedOutcomeKey(key) || typeof n !== 'number' || !Number.isSafeInteger(n) || n <= 0) continue;
        counts[key] = n;
        kept += 1;
    }
    return kept > 0 ? counts : undefined;
}

function parseTally(raw: string | null): ForeignTallyDay | null {
    if (!raw) return null;
    try {
        const value: unknown = JSON.parse(raw);
        if (typeof value !== 'object' || value === null || Array.isArray(value)) return null;
        const { day, count, reasons, sample, network, networkSampled, paired } = value as Record<string, unknown>;
        if (typeof day !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(day)) return null;
        if (typeof count !== 'number' || !Number.isSafeInteger(count) || count < 0) return null;
        return {
            day,
            count,
            reasons: parseCounts(reasons, REASONS),
            sample: typeof sample === 'string' ? sample.slice(0, FOREIGN_SAMPLE_MAX_CHARS) : '',
            network: parseCounts(network, EXPECTED_NETWORK_KIND_IDS),
            ...(typeof networkSampled === 'boolean' ? { networkSampled } : {}),
            ...withPaired(parsePaired(paired)),
        };
    } catch {
        return null;
    }
}

const networkTotal = (day: Pick<ForeignTallyDay, 'network'>) =>
    Object.values(day.network).reduce((sum: number, n) => sum + (n ?? 0), 0);

const pairedTotal = (day: Pick<ForeignTallyDay, 'paired'>) =>
    Object.values(day.paired ?? {}).reduce((sum, n) => sum + n, 0);

const withPaired = (paired: Record<string, number> | undefined) => (paired ? { paired } : {});

/**
 * Counts, per UTC day in localStorage, the errors dropped as foreign and the
 * expected-network degradations (`expected-network.ts`), and hands back an
 * EARLIER day's counts once, the first time anything is recorded on a later
 * day: that is the summary to send. It is sampled (`TallyRates.summary`, the
 * share of devices' days that send theirs; the event says the rate, so a
 * count can be scaled back up), so a whole player base with one noisy
 * extension costs a few events a day, not one each.
 *
 * It also draws, once per device and day, whether that day sends
 * expected-network events at all (`TallyRates.network`), so a device's
 * sessions in one day agree.
 *
 * A day with nothing recorded sends nothing, and a device that records on
 * one day and never again keeps its last day's count. Storage that throws
 * (private modes) or holds garbage starts a fresh day, kept in memory for
 * the page; counting must never be what breaks error reporting.
 */
export class ForeignReportTally {
    /** Today's tally as this page last wrote it: the fallback when storage fails. */
    private memo: ForeignTallyDay | null = null;

    constructor(
        private readonly storage: () => TallyStorage | null,
        private readonly rates: TallyRates,
        private readonly random: () => number = () => Math.random(),
    ) {}

    record(reason: ForeignErrorReason, message: string, now: number): ForeignSummary | null {
        return this.update(now, current => {
            current.count += 1;
            current.reasons[reason] = (current.reasons[reason] ?? 0) + 1;
            if (!current.sample) current.sample = message.slice(0, FOREIGN_SAMPLE_MAX_CHARS);
        }).summary;
    }

    /**
     * Counts one paired party link under its combination
     * (`paired-outcomes.ts`), and hands back the earlier day's summary when
     * this is the first record of a later day. A day that already holds
     * `PAIRED_KEYS_PER_DAY_MAX` combinations adds to those and drops a new
     * one; one device never pairs that many ways in a day.
     */
    recordPaired(outcome: PairedOutcome, now: number): ForeignSummary | null {
        const key = pairedOutcomeKey(outcome);
        return this.update(now, current => {
            const paired = (current.paired ??= {});
            if (paired[key] === undefined && Object.keys(paired).length >= PAIRED_KEYS_PER_DAY_MAX) return;
            paired[key] = (paired[key] ?? 0) + 1;
        }).summary;
    }

    /**
     * Counts one expected-network degradation of `kind`, and says whether
     * today is one of this device's sampled days (`sampled`), how many of
     * the kind today holds with this one (`count`), and the
     * earlier day's summary when this is the first record of a later day.
     */
    recordExpected(kind: ExpectedNetworkKind, now: number): { sampled: boolean; count: number; summary: ForeignSummary | null } {
        let sampled = false;
        let count = 0;
        const { summary } = this.update(now, current => {
            count = (current.network[kind] ?? 0) + 1;
            current.network[kind] = count;
            sampled = current.networkSampled === true;
        });
        return { sampled, count, summary };
    }

    private update(now: number, change: (current: ForeignTallyDay) => void): { summary: ForeignSummary | null } {
        const today = utcDay(now);
        let store: TallyStorage | null = null;
        let stored: ForeignTallyDay | null = null;
        try {
            store = this.storage();
            stored = store ? parseTally(store.getItem(FOREIGN_TALLY_KEY)) : null;
        } catch {
            store = null;
        }
        if (!store) stored = this.memo;
        let summary: ForeignSummary | null = null;
        let current: ForeignTallyDay;
        if (stored && stored.day === today) {
            current = stored;
        } else {
            const anything = stored && (stored.count > 0 || networkTotal(stored) > 0 || pairedTotal(stored) > 0);
            if (stored && anything && stored.day < today && this.random() < this.rates.summary) {
                const { day, count, reasons, sample, network, paired } = stored;
                summary = { day, count, reasons, sample, network, ...withPaired(paired), sampleRate: this.rates.summary };
            }
            current = { day: today, count: 0, reasons: {}, sample: '', network: {} };
        }
        current.networkSampled ??= this.random() < this.rates.network;
        change(current);
        this.memo = current;
        try {
            store?.setItem(FOREIGN_TALLY_KEY, JSON.stringify(current));
        } catch {
            // Full or refused: today's count lives on in memory only.
        }
        return { summary };
    }
}

/**
 * The summary's message: one issue (the fingerprint), its counts in the
 * title, so the issue's events read at a glance.
 */
export function foreignSummaryMessage(summary: Pick<ForeignSummary, 'count' | 'network' | 'paired'>): string {
    const network = networkTotal(summary);
    const paired = pairedTotal(summary);
    const parts: string[] = [];
    if (summary.count > 0 || (network === 0 && paired === 0)) parts.push(`filtered ${summary.count} foreign report${summary.count === 1 ? '' : 's'}`);
    if (network > 0) parts.push(`counted ${network} expected-network degradation${network === 1 ? '' : 's'}`);
    if (paired > 0) parts.push(`${paired} paired party link${paired === 1 ? '' : 's'}`);
    return parts.join(', ');
}
