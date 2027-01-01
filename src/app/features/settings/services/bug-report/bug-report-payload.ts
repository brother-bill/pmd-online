/**
 * The in-game bug report's body (#6342): `POST /pmd/reports/bug`'s
 * `BugReportRequestSchema`, built from what the client knows at the moment
 * the player opened the form.
 *
 * Anonymized by construction, like `multiplayer/lib/issue-report.ts`: the
 * builder copies CLOSED WORDS, NUMBERS and BOUNDED STRINGS out of its inputs
 * and nothing else. Every string is cut to the contract's bound and every
 * number held to its range, so a body this file builds always parses. It is
 * never handed a token, a cookie, the save (only counts out of it, the last
 * story beat, and the leader's dex number and coat: `picture-facts.ts`), a
 * name, a share code or another player, and it has no user id to send:
 * api-time takes the account from the session, and the preview names it
 * from `PmdAuthService.user()` (`BugReportService.prepare`). The raw
 * user-agent string is read here and only its browser family and major
 * version, and the OS family, leave.
 *
 * Free text (the player's words, each recent error's message) goes through
 * the contract's own `scrubReportText`, the redaction api-time applies again
 * on arrival, so the preview shows what is filed.
 *
 * Pure: no `window`, no `navigator`, no services. `BugReportService` reads
 * those and hands the values over.
 */

import {
    BUG_REPORT_LIMITS,
    scrubReportText,
    type BugReportConnection,
    type BugReportDiagnostics,
    type BugReportKind,
    type BugReportRequest,
} from '@singularity/pmd-contracts';
import { browserLabel } from '../../../../core/services/app-update/app-update.service';
import type { InputHold } from '../../../../core/scenes/base/input-holds';
import type { RecentClientError } from '../../../../core/services/crash-report/recent-errors';
import type { IssueReportChat } from '../../../multiplayer/lib/issue-report';

/** The contract's string bounds (`bug-report.ts`), each field's `max`. */
const MAX = {
    version: 64,
    revision: 64,
    scene: 64,
    location: 32,
    dungeonId: 64,
    runId: 64,
    where: 64,
    browser: 48,
    os: 48,
    language: 16,
} as const;

/** A count the game shows: an integer from 0 to 999 (`SmallCountSchema`). */
const SMALL_COUNT_MAX = 999;
/** A viewport side, in CSS px (`0..65_535`). */
const VIEWPORT_MAX = 65_535;
/** `devicePixelRatio`'s bound (`positive`, at most 16). */
const DPR_MAX = 16;
/** Below this short side, in CSS px, a touch device reads as a phone. */
const PHONE_SHORT_SIDE_MAX = 600;

/** What the scene reads when no scene is up yet (the boot, a spec). */
export const BUG_REPORT_NO_SCENE = 'none';

/** What the device row reads for a browser or OS this file cannot name. */
export const BUG_REPORT_UNKNOWN = 'unknown';

/** The dungeon run in progress, as `DungeonRunService` and the turn store know it. */
export interface BugReportRunInput {
    readonly dungeonId: string;
    readonly floor: number;
    /** `DungeonRunService.runInstanceId()`. */
    readonly runId: string;
    /** Bag slots in use (`DungeonTurnStore.inventorySlots`). */
    readonly itemsCarried: number;
    /** `DungeonRunService.partyRun()`. */
    readonly inParty: boolean;
}

/** What the browser says about itself; the service reads it off `window`. */
export interface BugReportDeviceInput {
    /** `navigator.userAgent`. Read for its families and versions only, never sent. */
    readonly userAgent: string;
    /** `innerWidth` / `innerHeight`, in CSS px. */
    readonly viewport: { readonly w: number; readonly h: number };
    readonly dpr: number;
    /** `navigator.maxTouchPoints > 0`. */
    readonly touch: boolean;
    /** The primary pointer is coarse and cannot hover (`TOUCH_DEVICE_QUERY`). */
    readonly coarse: boolean;
    /** The game's language (`TranslationService.getCurrentLang()`). */
    readonly language: string;
}

/** Everything the diagnostics are built from, read by `BugReportService` at one moment. */
export interface BugReportInput {
    /** `BuildVersionService.version()`. */
    readonly version: string;
    /** The commit, or null when the build does not know (`BuildVersionService.revision()`). */
    readonly revision: string | null;
    /** The live Phaser scene's key, or null with none up. */
    readonly sceneKey: string | null;
    /** Our own presence (`PartySessionService.localWhereabouts().location`). */
    readonly location: string;
    /** `IssueSummaryService.chat()`. */
    readonly chat: IssueReportChat;
    /** `readInputHolds` of that scene: what keeps the walker still, null for a scene that cannot say. */
    readonly holds: readonly InputHold[] | null;
    /** Null outside a dungeon run. */
    readonly run: BugReportRunInput | null;
    readonly signedIn: boolean;
    /** `readLastSynced()?.savedAt`: the last cloud save this device agreed with. */
    readonly lastSyncedAt: string | null;
    /** `SyncService.pendingLocalChanges()`. */
    readonly pendingLocalChanges: boolean;
    /** `CrashReportService.recentErrors()`: errors and handled warnings, oldest first. */
    readonly errors: readonly RecentClientError[];
    /**
     * `PictureFactsService.read()`: the picture, the leader and the files that
     * did not come, as rows of the same list. They always go, so a full list
     * of errors gives up its oldest for them.
     */
    readonly facts?: readonly RecentClientError[];
    readonly device: BugReportDeviceInput;
    /**
     * The connection section (#6942), already built to the contract by
     * `IssueSummaryService.bugReportConnection` (`multiplayer/lib/issue-report.ts`);
     * null when the session had nothing online.
     */
    readonly connection: BugReportConnection | null;
}

/** `s` cut to `max` UTF-16 code units, never splitting a surrogate pair. */
function bounded(s: string, max: number): string {
    if (s.length <= max) return s;
    const cut = s.slice(0, max);
    const last = cut.charCodeAt(cut.length - 1);
    return last >= 0xd800 && last <= 0xdbff ? cut.slice(0, -1) : cut;
}

/** A whole number in `0..max`; anything else (NaN, a fraction, a negative) is held to it. */
function wholeIn(value: number, max: number): number {
    if (!Number.isFinite(value)) return 0;
    return Math.min(max, Math.max(0, Math.round(value)));
}

/**
 * `at` as `toISOString` writes it (UTC, `Z`), which is what the contract's
 * instant takes; null for anything that is not a time.
 */
function instant(at: string | null): string | null {
    if (at === null) return null;
    const ms = Date.parse(at);
    return Number.isFinite(ms) ? new Date(ms).toISOString() : null;
}

/**
 * The browser's family and major version (`Firefox 133`), or `unknown`. One
 * built on Chromium under its own name says which Chromium too, since that
 * is what draws the game: `Yandex 25 (Chromium 142)`.
 */
export function browserFamily(userAgent: string): string {
    const label = browserLabel(userAgent);
    const chromium = /Chrome\/(\d+)/.exec(userAgent);
    return bounded(chromium && !label.startsWith('Chrome ') ? `${label} (Chromium ${chromium[1]})` : label, MAX.browser);
}

/**
 * The operating system's family, with the major version for the two whose
 * version changes what works (`Android 15`, `iOS 18`); `unknown` otherwise.
 * Chromium on Android says `Android 10; K` whatever the phone runs, so that
 * one reads `Android 10 or later`.
 * An iPad asking for the desktop site sends a Mac's user agent, and reads
 * as `macOS`, which the form factor then corrects for a reader.
 */
export function osFamily(userAgent: string): string {
    if (/Android 10; K\)/.test(userAgent)) return 'Android 10 or later';
    const android = /Android (\d+)/.exec(userAgent);
    if (android) return `Android ${android[1]}`;
    const ios = /(?:iPhone|iPad|iPod).*? OS (\d+)_/.exec(userAgent);
    if (ios) return `iOS ${ios[1]}`;
    if (/Windows/.test(userAgent)) return 'Windows';
    if (/CrOS/.test(userAgent)) return 'ChromeOS';
    if (/Mac OS X|Macintosh/.test(userAgent)) return 'macOS';
    if (/Linux/.test(userAgent)) return 'Linux';
    return BUG_REPORT_UNKNOWN;
}

/**
 * Desktop unless the primary pointer is coarse; then a phone or a tablet by
 * the viewport's short side.
 */
export function formFactor(device: Pick<BugReportDeviceInput, 'coarse' | 'viewport'>): 'desktop' | 'phone' | 'tablet' {
    if (!device.coarse) return 'desktop';
    return Math.min(device.viewport.w, device.viewport.h) < PHONE_SHORT_SIDE_MAX ? 'phone' : 'tablet';
}

function deviceDiagnostics(device: BugReportDeviceInput): BugReportDiagnostics['device'] {
    const dpr = Number.isFinite(device.dpr) && device.dpr > 0 ? Math.min(device.dpr, DPR_MAX) : 1;
    return {
        browser: browserFamily(device.userAgent),
        os: osFamily(device.userAgent),
        formFactor: formFactor(device),
        touch: device.touch,
        viewport: { w: wholeIn(device.viewport.w, VIEWPORT_MAX), h: wholeIn(device.viewport.h, VIEWPORT_MAX) },
        dpr,
        language: bounded(device.language, MAX.language),
    };
}

/**
 * The scene's key, then what the player could see of the chat and the log
 * (one setting, `log`) and, on a map, what holds the walker still:
 * `HubWorldScene (chat locked, log show, input free)`, or `input chat+lock`
 * with the first two holds. In the scene's string
 * because api-time refuses a whole report over a key its contract does not
 * name, and the connection section, which has the room, is null for a player
 * alone. The key is what is cut when both do not fit.
 */
function sceneDiagnostics(sceneKey: string | null, chat: IssueReportChat, holds: readonly InputHold[] | null): string {
    const input = holds === null ? '' : `, input ${holds.slice(0, 2).join('+') || 'free'}`;
    const facts = ` (chat ${chat.unlocked ? 'unlocked' : 'locked'}, log ${chat.ui}${input})`;
    return bounded(sceneKey ?? BUG_REPORT_NO_SCENE, MAX.scene - facts.length) + facts;
}

function runDiagnostics(run: BugReportRunInput | null): BugReportDiagnostics['run'] {
    if (!run) return null;
    return {
        dungeonId: bounded(run.dungeonId, MAX.dungeonId),
        floor: wholeIn(run.floor, SMALL_COUNT_MAX),
        runId: bounded(run.runId, MAX.runId),
        itemsCarried: wholeIn(run.itemsCarried, SMALL_COUNT_MAX),
        inParty: run.inParty,
    };
}

/**
 * The newest `recentErrorsMax` errors and handled warnings, oldest first,
 * each message through `scrubReportText` at the contract's per-message
 * bound. One whose time cannot be read is left out rather than sent with a
 * made-up one.
 */
function errorDiagnostics(errors: readonly RecentClientError[]): BugReportDiagnostics['errors'] {
    const readable = errors.flatMap(error => {
        const at = instant(error.at);
        if (at === null) return [];
        return [{
            at,
            where: bounded(error.where, MAX.where),
            message: scrubReportText(error.message, BUG_REPORT_LIMITS.errorMessageMaxChars),
        }];
    });
    return readable.slice(-BUG_REPORT_LIMITS.recentErrorsMax);
}

/** The errors there is room for beside the facts. One with no readable time takes no room. */
function newestErrors({ errors, facts }: BugReportInput): readonly RecentClientError[] {
    const room = BUG_REPORT_LIMITS.recentErrorsMax - (facts?.length ?? 0);
    return room > 0 ? errors.filter(error => instant(error.at) !== null).slice(-room) : [];
}

/** `BugReportDiagnosticsSchema`'s shape out of `input`, and nothing more. */
export function buildBugReportDiagnostics(input: BugReportInput): BugReportDiagnostics {
    return {
        build: {
            version: bounded(input.version, MAX.version),
            revision: input.revision === null ? null : bounded(input.revision, MAX.revision),
        },
        screen: {
            scene: sceneDiagnostics(input.sceneKey, input.chat, input.holds),
            location: bounded(input.location, MAX.location),
        },
        run: runDiagnostics(input.run),
        sync: {
            signedIn: input.signedIn,
            lastUploadAt: instant(input.lastSyncedAt),
            pendingLocalChanges: input.pendingLocalChanges,
        },
        errors: errorDiagnostics([...newestErrors(input), ...(input.facts ?? [])]),
        device: deviceDiagnostics(input.device),
        connection: input.connection,
    };
}

/**
 * The player's words as they are filed: scrubbed and cut by
 * `scrubReportText`, then trimmed. Empty is none (api-time trims a blank
 * text to none as well).
 */
export function bugReportText(text: string): string {
    return scrubReportText(text.trim()).trim();
}

/** The request body: the kind, the scrubbed text when there is any, the diagnostics. */
export function buildBugReportRequest(kind: BugReportKind, text: string, diagnostics: BugReportDiagnostics): BugReportRequest {
    const filed = bugReportText(text);
    return { kind, ...(filed ? { text: filed } : {}), diagnostics };
}

/**
 * The copy fallback's text, when neither api-time nor the crash tracker
 * took the report: the kind, the player's (scrubbed) words and the
 * diagnostics as JSON, for a player to paste into the community channel.
 * For the developer reading it, so not translated.
 */
export function formatBugReportText(request: BugReportRequest): string {
    return [
        `kind: ${request.kind}`,
        `text: ${request.text ?? ''}`,
        'diagnostics:',
        JSON.stringify(request.diagnostics, null, 2),
    ].join('\n');
}
