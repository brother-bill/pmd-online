import { BALANCE } from '../../../shared/config/balance.config';
import type { WorldSessionState } from '../services/party-session.service';

/**
 * Why Zosma reads "unavailable" (owner 2026-12-02): a player saw it for a
 * while, then it worked again, and nothing anywhere said why. These are the
 * causes the Zosma row can show it for (`zosmaRowView`), as the "Town world
 * unavailable" report tags them.
 *
 *  - `directory-timeout`: `GET /worlds` did not answer within
 *    `BALANCE.worldAvailability.directoryTimeoutMs`, twice.
 *  - `directory-http-<status>`: it answered with an HTTP error.
 *  - `directory-parse`: it answered with something that is not the contract.
 *  - `directory-network`: the request failed outright (offline, DNS, TLS, a
 *    blocked host): the browser says no more than that.
 *  - `socket-lost`: the world room gave up (`worldState` is `lost`).
 *  - `relay-restart`: the relay said it was restarting (a 1012 close, or
 *    `bye{restart}`) and was not back within the room's two-minute window;
 *    until then the row reads "Zosma is restarting…", not "unavailable".
 *  - `banned`: the relay refused the hello `banned`.
 */
export type DirectoryFailureCause =
    | 'directory-timeout'
    | `directory-http-${number}`
    | 'directory-parse'
    | 'directory-network';

export type WorldUnavailableCause = DirectoryFailureCause | 'socket-lost' | 'relay-restart' | 'banned';

/** A cause as the report may carry it; anything else is not written down. */
export const WORLD_UNAVAILABLE_CAUSE = /^(?:directory-(?:timeout|parse|network|http-\d{3})|socket-lost|relay-restart|banned)$/;

/** What `worldUnavailableCause` reads: the same inputs `zosmaRowView` decides "unavailable" from. */
export interface WorldAvailabilityInput {
    /** `environment.worldUrl` is set. */
    configured: boolean;
    /** Signed in, or a test relay whose tickets need no session. */
    signedIn: boolean;
    state: WorldSessionState;
    /** `WorldDirectoryService.worlds()`: a directory to show (fresh or stale), or null. */
    directory: unknown;
    /** `WorldDirectoryService.lastLoad()?.failure`: why the last load failed, or null. */
    directoryFailure: DirectoryFailureCause | null;
}

/**
 * Why the Zosma row shows "unavailable" now, or null when it does not.
 * Mirrors `zosmaRowView`'s three unavailable faces (`zosma-row-view.spec.ts`
 * holds the two to the same verdict): a lost world, a `banned` refusal, and,
 * outside a world and signed in, a directory that failed with nothing recent
 * enough to show. A directory that has never been asked is not a failure.
 */
export function worldUnavailableCause(input: WorldAvailabilityInput): WorldUnavailableCause | null {
    if (!input.configured) return null;
    const state = input.state;
    if (state.state === 'lost') return state.reason === 'relay-restart' ? 'relay-restart' : 'socket-lost';
    if (state.state === 'refused') return state.reason === 'banned' ? 'banned' : null;
    if (state.state !== 'off' || !input.signedIn) return null;
    if (input.directory !== null || input.directoryFailure === null) return null;
    return input.directoryFailure;
}

/**
 * Whether waiting can mend it, so the row checks again by itself: the
 * directory, a relay restart that outlasted its window, or a socket the
 * room gave up on (`lost`, or no room could be opened). Not a ban, and not a socket the relay closed on purpose: `moved`
 * (another tab took the seat, which a rejoin would take back), `abuse` and
 * `idle` (a rejoin would undo the kick). Try again still asks for those.
 */
export function recoversOnItsOwn(cause: WorldUnavailableCause, state: WorldSessionState): boolean {
    if (cause === 'banned') return false;
    if (cause === 'relay-restart') return true;
    if (cause === 'socket-lost') return state.state === 'lost' && (state.reason === 'lost' || state.reason === 'unavailable');
    return true;
}

/**
 * An idle drop: the relay ended a socket that stopped answering its pings
 * (`bye{idle}`, doc 50 §5.1), most often a tab the browser froze in the
 * background. It is not an outage, since the next Join opens the world
 * again, so it is kept as a breadcrumb and reported only when it keeps
 * happening (`reportsIdleDrop`). A reconnect after it that fails is lost
 * with another reason and reported as any loss is (Sentry
 * PMD-ONLINE-52/5Q, 2026-12-14).
 */
export function isIdleDrop(cause: WorldUnavailableCause, state: WorldSessionState): boolean {
    return cause === 'socket-lost' && state.state === 'lost' && state.reason === 'idle';
}

/**
 * Whether the session's `drops`th idle drop (from 1) goes to the report:
 * from `BALANCE.worldAvailability.idleDropsBeforeReport` on.
 */
export function reportsIdleDrop(drops: number): boolean {
    return drops >= BALANCE.worldAvailability.idleDropsBeforeReport;
}

/** The wait before re-check `step` (from 0): `recheckMinMs`, doubling, capped at `recheckMaxMs`. */
export function recheckDelayMs(step: number): number {
    const { recheckMinMs, recheckMaxMs } = BALANCE.worldAvailability;
    const n = Math.max(0, Math.min(Math.floor(step), 16));
    return Math.min(recheckMaxMs, recheckMinMs * 2 ** n);
}

/** What the report says about the moment, besides the cause. Numbers and booleans only. */
export interface WorldUnavailableFacts {
    /** The loss's reason (`moved`, `lost`, …), or null for a cause that is not a loss. */
    reason: string | null;
    /** The last close code a world socket heard, or null. */
    lastCloseCode: number | null;
    /** Tries made: the room's connections for a socket cause, the directory's tries for a directory cause. */
    attempts: number;
    /** How long the last directory try took, or null when none has ended. */
    directoryMs: number | null;
    /** `navigator.onLine`, or null where there is no navigator. */
    online: boolean | null;
    /** The idle drops this session has had so far (`isIdleDrop`), this one included. */
    idleDrops: number;
}

/** Where the report is filed in Sentry, and its message: one issue per cause (the fingerprint). */
export const WORLD_UNAVAILABLE_WHERE = 'world/availability';
export const WORLD_UNAVAILABLE_MESSAGE = 'Town world unavailable';

/**
 * The causes that are the server's, sent as before whatever the browser
 * thought of its connection: the relay restarting past its window, a ban, a
 * directory 5xx, and an answer that is not the contract.
 */
function isServerCause(cause: WorldUnavailableCause): boolean {
    return cause === 'relay-restart' || cause === 'banned' || cause === 'directory-parse' || /^directory-http-5\d\d$/.test(cause);
}

/**
 * What the report asks the crash reporter's budget with
 * (`CrashReportService.admitDegradation`, `expected-network.ts`), never what
 * it sends: `Town world unavailable: <cause>`, or `: offline` when the
 * browser said it was offline and the cause is not the server's. The
 * weather causes (`socket-lost`, `directory-network`, `directory-timeout`)
 * and `offline` are expected-network kinds (2026-12-12); any other cause is
 * not, and goes as before.
 */
export function worldUnavailableBudgetMessage(cause: WorldUnavailableCause, online: boolean | null): string {
    const key = online === false && !isServerCause(cause) ? 'offline' : cause;
    return `${WORLD_UNAVAILABLE_MESSAGE}: ${key}`;
}

const word = (value: string | null, allowed: RegExp): string => (value !== null && allowed.test(value) ? value : 'none');
const whole = (value: number | null): string =>
    value !== null && Number.isFinite(value) && value >= 0 ? String(Math.round(value)) : 'none';

/**
 * The report's tags: the cause, the loss's reason, the last close code,
 * the tries made, the last directory try's milliseconds, whether the
 * browser thought it was online and the session's idle drops so far (a
 * failed reconnect after one says so). No name, no id, no URL: every value is a
 * closed word or a number.
 */
export function worldUnavailableTags(cause: WorldUnavailableCause, facts: WorldUnavailableFacts): Record<string, string> {
    return {
        where: WORLD_UNAVAILABLE_WHERE,
        cause: word(cause, WORLD_UNAVAILABLE_CAUSE),
        reason: word(facts.reason, /^[a-z-]{1,16}$/),
        close_code: whole(facts.lastCloseCode),
        attempts: whole(facts.attempts),
        directory_ms: whole(facts.directoryMs),
        online: facts.online === null ? 'unknown' : String(facts.online),
        idle_drops: whole(facts.idleDrops),
    };
}
