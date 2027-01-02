import { Injectable, inject } from '@angular/core';
import {
    CrashReportService as SharedCrashReportService,
    type CrashReportContext,
    type CrashReportingOptions,
} from '@singularity/ngx-utils';
import { environment } from '../../../../environments/environment';
import { BALANCE } from '../../../shared/config/balance.config';
import { BuildVersionService, DEV_BUILD_VERSION } from '../build-version/build-version.service';
import type { BuildIdentity } from '../build-version/build-identity';
import { isCutsceneCancelled } from '../../../shared/lib/cutscene-stage/cutscene-run';
import { isMediaPlayInterrupted, isMediaStartRefusal } from '../../boot/boot-sequence';
import { AppUpdateService, isStaleChunkError, type WorkerFailureReport } from '../app-update/app-update.service';
import {
    SAVE_CLOSED_BY_VERSIONCHANGE_REPORT,
    SAVE_CLOSED_REPORT,
    SAVE_REOPENED_REPORT,
    SaveDatabaseClosedService,
    isDatabaseClosedError,
    isReopenableClosedError,
    type SaveClosedDetail,
    type SaveClosedVia,
} from '../database/save-database-closed';
import { SaveDatabaseDeletedService, isBareTransactionAbort, isIndexedDbError, isSaveStorageDeletedError } from '../database/save-database-deleted';
import { SaveOpenPutAwayService } from '../database/save-open-put-away';
import { SaveDatabaseOpenError } from '../database/open-save-database';
import { SAVE_DISK_REPORT, SAVE_QUOTA_REPORT, isQuotaExceededError, isStorageDiskError } from '../database/save-storage-unavailable';
import {
    FOREIGN_SUMMARY_WHERE,
    ForeignReportTally,
    foreignErrorReason,
    foreignSummaryMessage,
    type ForeignSummary,
    type TallyStorage,
} from './foreign-reports';
import { isOwnAbort } from './own-abort';
import { ALWAYS_SENT_WHERES, expectedNetworkKind, sentFromEveryDevice, type ExpectedNetworkKind } from './expected-network';
import { deviceRegion, isPairedOutcome, type PairedOutcome } from './paired-outcomes';
import { RecentErrorRing, type RecentClientError, type UncaughtError } from './recent-errors';

export type { RecentClientError, UncaughtError } from './recent-errors';

/**
 * The `where` ngx-utils' `captureUnhandled` files under: what reached the
 * window or Angular's handler uncaught. Only there can a foreign script's
 * throw arrive; a `reportRejection` is the game's own call site.
 */
const UNHANDLED_WHERE = 'unhandled';

/** How many uncaught errors are kept: room for the noise after a throw that stopped the game, until the stop is noticed. */
const UNCAUGHT_KEPT = 20;

/**
 * Whether the page is hidden: in the background, frozen (only a hidden page
 * is frozen) or being torn down (unloading a document sets it hidden before
 * `pagehide`, HTML's "unload a document" steps).
 */
function pageHidden(): boolean {
    return typeof document !== 'undefined' && document.visibilityState === 'hidden';
}

/** localStorage throws outright in some privacy modes. */
function tallyStorage(): TallyStorage | null {
    return typeof localStorage === 'undefined' ? null : localStorage;
}

// The tracker itself (the lazy `@sentry/browser` chunk, the errors-only init,
// the dedupe and session bound, feedback) is ngx-utils' `CrashReportService`,
// shared with tt-budget and client-time. What stays here is the game's.
export {
    SENTRY_DROPPED_INTEGRATIONS,
    SENTRY_SDK_LOADER,
    sentryInitOptions,
    type CrashReportContext,
    type FeedbackAttachment,
    type FeedbackOutcome,
    type FeedbackReport,
    type SentrySdk,
} from '@singularity/ngx-utils';

/** Where and how the once-per-build service worker failure is sent (`AppUpdateService`). */
export const WORKER_FAILURE_REPORT = { where: 'app-update', message: 'service worker dropped' } as const;

/** Sentry caps a tag value at 200 characters; the whole error goes in `extra`. */
const TAG_VALUE_MAX = 200;

/**
 * The report's searchable tags and its extra: what failed, on which build
 * and browser, whether the quota looked full and whether a worker controlled
 * the page. Byte counts are rounded to whole MiB.
 */
export function workerFailureContext(failure: WorkerFailureReport): { tags: Record<string, string>; extra: Record<string, unknown> } {
    const mib = (bytes: number | null) => (bytes === null ? null : Math.round(bytes / 2 ** 20));
    return {
        tags: {
            where: WORKER_FAILURE_REPORT.where,
            event: failure.event,
            build: failure.build,
            browser: failure.browser,
            quota: failure.quota,
            controlled_at_boot: String(failure.controlledAtBoot),
            controlled_now: String(failure.controlledNow),
            error: failure.error.slice(0, TAG_VALUE_MAX),
        },
        extra: { error: failure.error, usageMiB: mib(failure.usageBytes), quotaMiB: mib(failure.quotaBytes) },
    };
}

/**
 * Where and how the once-per-device Register catalog mismatch is sent
 * (`AcquisitionCatalogMismatchService`, #7062).
 */
export const CATALOG_MISMATCH_REPORT = { where: 'acquisition', message: 'acquisition catalog mismatch' } as const;

/** How many hex characters of a catalog version a tag carries; `extra` has the whole one. */
export const CATALOG_TAG_HEX = 12;

/**
 * What a reload would do about a catalog mismatch, from comparing this tab's
 * build with the served one: `stale-client` (the server serves another build,
 * so this tab is the old one), `same-build` (a reload brings the same bundle
 * and the same catalog, the case #7062 was reported for) or `unknown`.
 */
export type CatalogMismatchVerdict = 'stale-client' | 'same-build' | 'unknown';

/** One Register catalog mismatch, as `CrashReportService.reportCatalogMismatch` sends it. */
export interface CatalogMismatchReport {
    /** The catalog this bundle carries (`ACQUISITION_CATALOG_VERSION`). */
    readonly clientCatalog: string;
    /** The catalog api-time named in its refusal, or null when it named none. */
    readonly serverCatalog: string | null;
    readonly running: BuildIdentity;
    /** The build the server serves now, or null when it could not say. */
    readonly served: BuildIdentity | null;
    readonly verdict: CatalogMismatchVerdict;
}

/** A build's name for a tag: its main bundle, else its version, else `unknown`. */
function buildTag(build: BuildIdentity | null): string {
    return build?.main ?? build?.version ?? 'unknown';
}

/** The report's searchable tags (catalogs cut to {@link CATALOG_TAG_HEX}) and its extra (both catalogs whole). */
export function catalogMismatchContext(report: CatalogMismatchReport): { tags: Record<string, string>; extra: Record<string, unknown> } {
    return {
        tags: {
            where: CATALOG_MISMATCH_REPORT.where,
            client_catalog: report.clientCatalog.slice(0, CATALOG_TAG_HEX),
            server_catalog: report.serverCatalog?.slice(0, CATALOG_TAG_HEX) ?? 'unknown',
            running_build: buildTag(report.running),
            served_build: buildTag(report.served),
            verdict: report.verdict,
        },
        extra: {
            clientCatalog: report.clientCatalog,
            serverCatalog: report.serverCatalog,
            running: report.running,
            served: report.served,
        },
    };
}

export interface ConnectivityBreadcrumb {
    event:
        | 'attempt-start'
        | 'attempt-end'
        | 'socket-change'
        | 'pairing-failed'
        | 'peer-connected'
        | 'paired'
        | 'link-drop'
        | 'floor-desync'
        /** How the resync after a floor desync ended (`MpEventLogService.noteFloorResync`). */
        | 'floor-resync'
        /** The Zosma row went "unavailable" (`WorldAvailabilityService`, owner 2026-12-02). */
        | 'world-unavailable';
    attempt: number;
    /**
     * Enum and bucket facts for `paired` and `link-drop`, the party events
     * that are normal outcomes and so ride on the next report as breadcrumbs
     * instead of opening issues of their own (PMD-ONLINE-H, PMD-ONLINE-K).
     * Only `CONNECTIVITY_FACT_KEYS` are kept, and only short enum-like values
     * (`CONNECTIVITY_FACT_VALUE`): never a name, an id, a code or a URL.
     */
    facts?: Record<string, string>;
}

const CONNECTIVITY_EVENTS: readonly ConnectivityBreadcrumb['event'][] = [
    'attempt-start',
    'attempt-end',
    'socket-change',
    'pairing-failed',
    'peer-connected',
    'paired',
    'link-drop',
    'floor-desync',
    'floor-resync',
    'world-unavailable',
];

/** The facts a connectivity breadcrumb may carry; anything else is dropped. */
const CONNECTIVITY_FACT_KEYS: readonly string[] = [
    'ttfp', 'route', 'turn', 'intent', 'relay_gathered', 'local_types',
    'cause', 'recovered', 'recover_ms', 'was_host', 'migration_ms', 'peers',
    'round', 'host_round',
    // A floor desync's closed cause word (`DESYNC_CAUSES`), its floor and
    // whether play stopped for it; then how its resync ended, and in how long.
    'desync_cause', 'floor', 'stopped', 'resynced', 'resync_ms',
    // The party's random report tag (eight hex digits), so two players'
    // reports of one party can be matched (`party-report-tag.ts`).
    'party_tag',
    // Zosma's "unavailable" (`worldUnavailableTags`): the relay's close code,
    // the last directory try in ms, `navigator.onLine` and the loss's reason.
    'close_code', 'directory_ms', 'online', 'world_reason',
];

/** An enum or a bucket (`direct-nat`, `1-3s`, `>30s`, `host,srflx`), never free text. */
const CONNECTIVITY_FACT_VALUE = /^[a-z0-9<>+,.-]{1,32}$/i;

function connectivityFacts(facts: Record<string, string> | undefined): Record<string, string> {
    const kept: Record<string, string> = {};
    if (!facts) return kept;
    for (const key of CONNECTIVITY_FACT_KEYS) {
        const value = facts[key];
        if (typeof value === 'string' && CONNECTIVITY_FACT_VALUE.test(value)) kept[key] = value;
    }
    return kept;
}

/**
 * Where the game's reports go (`provideCrashReporting` in
 * `crash-reporting-error-handler.ts`), run in the root injector.
 *
 * `environment.sentryDsn` is the `pmd-online` project's public DSN (public by
 * design, like `googleClientId`). Only the production build sets it; empty
 * means console only, and dev and e2e must stay empty so a developer's broken
 * local save never pages anybody (`environment.spec.ts`).
 * `environment.sentryTunnel` is api-time's same-origin `/api/pmd/issues`, so
 * an ad blocker stops no report.
 *
 * `release` is `version.json`'s stamp, read at the first report rather than
 * at boot, so issues group per build; a build with no stamp (or one read
 * before the boot's fetch landed) sends none rather than calling itself
 * `dev`. The bounds are the game's tuning numbers.
 */
export function pmdCrashReportingOptions(): CrashReportingOptions {
    const build = inject(BuildVersionService);
    return {
        dsn: environment.sentryDsn,
        tunnel: environment.sentryTunnel,
        release: () => {
            const version = build.version();
            return version !== DEV_BUILD_VERSION ? version : undefined;
        },
        maxDistinctPerSession: BALANCE.crashReportMaxDistinctPerSession,
        maxBreadcrumbs: BALANCE.mpConnectivityBreadcrumbCap,
        feedbackTimeoutMs: BALANCE.issueReportSendTimeoutMs,
    };
}

/**
 * The game's crash reporting: ngx-utils' `CrashReportService` (see there for
 * the SDK, the dedupe and feedback), plus what only the game has.
 *
 *  - The save database closing under the tab (#3123): every write from then
 *    on fails the same way, and the player is already being asked to reload,
 *    so none is sent as an error; the first marks it closed and is reported
 *    once, as a degradation (`reportSaveClosed`). Closed by a `versionchange`
 *    (a newer build retired the database) it is `info`: counted, not sent. A close the tab reopened
 *    from is reported once a page, as information (`reportSaveReopened`).
 *    A call that met Dexie's `DatabaseClosedError` with the save still
 *    open (PMD-ONLINE-G) asks for that reopen first, and the save is
 *    called lost only when the reopen fails.
 *  - Party connectivity breadcrumbs, allow-listed so nothing but the event,
 *    the attempt number and a few enum facts is recorded
 *    (`connectivityBreadcrumb`). A pairing and a graceful link drop are
 *    breadcrumbs, not issues: they are what a working party does.
 *  - A lazy chunk that failed to load (PMD-ONLINE-7) is still sent, and asks
 *    `AppUpdateService.chunkFailed` whether this tab is an old build, which
 *    saves and reloads it once (or puts the update prompt up). Every failed
 *    import ends here, whoever caught it (a scene's curtain, a dialog, an
 *    un-awaited load, a call site's own `captureException`, a router
 *    navigation).
 *  - A cutscene stopped because its scene shut down (`CutsceneCancelledError`,
 *    `cutscene-run.ts`) is not sent: the story stopped where it was and its
 *    beat stays due, which is the intended outcome, not a fault.
 *  - The browser deleting the save while it was opening (PMD-ONLINE-14,
 *    `save-database-deleted.ts`): the raw IndexedDB errors that throws go to
 *    devtools only, since the open reports the deletion once, as a
 *    degradation. Deleted under an open save, it is the closed save above.
 *  - A bare Dexie transaction abort ("AbortError: Transaction aborted",
 *    no inner error: `isBareTransactionAbort`) while the save still reads
 *    open: what the browser leaves when it takes the connection away, and
 *    it aborts the transactions BEFORE the close event fires (page teardown
 *    fires none at all). On a hidden page (background, freeze, unload) it is
 *    a breadcrumb only. On a visible one it is held
 *    `BALANCE.crashReportSaveAbortHoldMs`: a breadcrumb when the save closed
 *    or started reopening meanwhile (the closed save's own report covers
 *    it), or the page went hidden, and sent as the error it then is (a lost
 *    write) when neither happened (`absorbBareAbort`).
 *  - WebKit failing to open an IndexedDB file on disk ("UnknownError:
 *    Unable to open database file on disk", PMD-ONLINE-G4) is a state of
 *    the browser: while the save opens (or its open failed) the open reports
 *    it and the save-failed dialog shows, so the raw error is devtools only;
 *    with a save open it is one degradation a page (`absorbDiskError`).
 *  - A save write the browser refused because its storage is full
 *    (`QuotaExceededError`, PMD-ONLINE-9R) is a state of the device, not a
 *    fault: once a page, as a degradation (`SAVE_QUOTA_REPORT`). That write
 *    is lost, which is why it is still sent at all. One met while the save
 *    opens waits for the open to end: an open that failed as full storage
 *    has reported it already.
 *  - These save rules hold for a call site's own `captureException` too,
 *    not only for `reportRejection` and what reached the window
 *    (PMD-ONLINE-45: a closed save's `SaveNotWrittenError`, sent as an error
 *    by the tutorial skip's recovery and the road out).
 *  - The page put away while the save was opening, and kept by the browser
 *    (`save-open-put-away.ts`): the IndexedDB errors that leaves are not
 *    sent, since the page reloads when it comes back.
 *  - The browser refusing to start media before a gesture
 *    (`isMediaStartRefusal`, PMD-ONLINE-10) is not sent either. Every
 *    `play()` the app makes catches its own refusal; this is the backstop
 *    for one that slips past (Phaser's, or a call added later), and a
 *    console note is all it leaves.
 *  - A pending `play()` the page overtook by taking off or swapping its
 *    element's source (`isMediaPlayInterrupted`, PMD-ONLINE-1Q) is not sent:
 *    the browser's `AbortError` there means the play is no longer wanted.
 *  - A request called off on purpose (`isOwnAbort`, PMD-ONLINE-X) that
 *    reached the window uncaught is not sent: it ended as it was meant to.
 *    A call site that reports its own rejection still sends one.
 *  - An uncaught error that is not the game's (`foreignErrorReason`: a
 *    wallet extension's `window.ethereum`, Firefox for iOS's `__firefox__`,
 *    a throw from an extension's script or from no script of this origin)
 *    is not sent (PMD-ONLINE-16, -17). It is counted per day instead, and an
 *    earlier day's count goes out as one sampled "filtered N foreign
 *    reports" event (`ForeignReportTally`), so a filter that swallows a real
 *    fault is still seen.
 *  - The offline shell's worker taken away (`AppUpdateService`, 2026-12-02)
 *    is one warning per build per device, with the worker's own error text
 *    (`reportWorkerFailure`).
 *  - The Register refusing this build's acquisition catalog (#7062) is one
 *    warning per device per pair of catalogs (`reportCatalogMismatch`).
 *  - Degradations are sent on a budget (`admitDegradation`, owner
 *    2026-12-03): an `info` one is a breadcrumb, never an event, and an
 *    expected-network kind (`expected-network.ts`) is one event per kind per
 *    session on a sampled share of devices' days, and counted in the daily
 *    summary either way. The save's own reports (but the close by a
 *    `versionchange`) and real errors are not budgeted.
 *
 *  - The last few errors are kept for the bug report's diagnostics
 *    (`recentErrors`, #6342), in memory only: every one a call site
 *    captured or the deduplicated paths took as the game's, whether or not
 *    the SDK is on, and repeats the dedupe did not re-send. Not the drops
 *    that are no fault (a foreign script, a cancelled cutscene, the
 *    browser's media refusals). Beside them, every `warning` degradation
 *    (`captureDegradation`: a stopped game loop, a blocked recovery), sent
 *    or withheld by the budget: those are the "nothing happens" reports.
 *    One row per warning, and never at the cost of an error's row.
 *
 * The player's issue report (doc 51 §6) is `captureFeedback`, on the same
 * project. `provideCrashReporting()` provides this class for the shared one,
 * so `CrashReportingErrorHandler` reports through this same instance.
 */
/**
 * The tags of `SAVE_CLOSED_REPORT`: the trigger, what the tab knew about it,
 * and the tab's own build and visibility. `build` is `version.json` as this
 * tab read it at boot, repeated as a tag because the release is only set
 * when the stamp had landed before the first report. `visibility` says
 * whether the player was looking (a background tab is where a browser
 * closes storage on its own).
 */
export function saveClosedTags(
    via: SaveClosedVia,
    detail: SaveClosedDetail,
    tab: { build: string; visibility: string },
): Record<string, string> {
    const tags: Record<string, string> = { via };
    if (detail.at) tags['at'] = detail.at;
    if (detail.collection) tags['collection'] = detail.collection;
    if (detail.change) tags['change'] = detail.change;
    if (detail.reopen) tags['reopen'] = detail.reopen;
    tags['build'] = tab.build;
    tags['visibility'] = tab.visibility;
    return tags;
}

@Injectable({ providedIn: 'root' })
export class CrashReportService extends SharedCrashReportService {
    private readonly closedSave = inject(SaveDatabaseClosedService);
    private readonly deletedSave = inject(SaveDatabaseDeletedService);
    private readonly openPutAway = inject(SaveOpenPutAwayService);
    private readonly appUpdate = inject(AppUpdateService);
    private readonly build = inject(BuildVersionService);
    private readonly foreignTally = new ForeignReportTally(tallyStorage, {
        summary: BALANCE.crashReportForeignSummarySampleRate,
        network: BALANCE.crashReportExpectedNetworkSampleRate,
    });
    /** The expected-network kinds this session has already sent its one event for. */
    private readonly networkKindsSent = new Set<ExpectedNetworkKind>();
    /** The latest errors and handled warnings, for the bug report (`recentErrors`). Per instance, never module state. */
    private readonly recent = new RecentErrorRing({
        capacity: BALANCE.bugReport.recentErrors,
        messageChars: BALANCE.bugReport.recentErrorMessageChars,
    });
    /** The newest errors nobody caught, oldest first (`uncaughtErrors`). */
    private readonly uncaught: UncaughtError[] = [];
    /**
     * Inside ngx-utils' deduplicated path (`reportRejection`,
     * `captureUnhandled`)? That path records in `interceptDeduplicated`,
     * which every call reaches, so the `captureException` it may end in
     * records nothing a second time.
     */
    private deduplicating = false;
    /**
     * The `extra` of the degradation being sent, for the `captureMessage`
     * ngx-utils' `captureDegradation` makes inside the same call (its
     * signature has tags only). Cleared by that call, or after it.
     */
    private degradationExtra: Record<string, unknown> | null = null;
    /**
     * Bare transaction aborts a hold has let go of, while they are re-sent
     * through the path they first came by (`absorbBareAbort`): that pass
     * skips every rule they already went through.
     */
    private readonly releasedAborts = new WeakSet<object>();

    constructor() {
        super();
        this.appUpdate.reportWorkerFailuresTo(failure => this.reportWorkerFailure(failure));
    }

    /**
     * Why the offline shell's worker was taken away (owner, 2026-12-02): the
     * worker's own error text (the file or the quota), the browser, the
     * quota and who controlled the page. `AppUpdateService` sends it once per
     * build per device, so it is a warning and never re-counted here.
     */
    reportWorkerFailure(failure: WorkerFailureReport): void {
        const { tags, extra } = workerFailureContext(failure);
        this.captureMessage(WORKER_FAILURE_REPORT.message, {
            tags,
            extra,
            fingerprint: [WORKER_FAILURE_REPORT.where, WORKER_FAILURE_REPORT.message, failure.event],
            level: 'warning',
        });
    }

    /**
     * The Register refused this build's acquisition catalog (#7062): which
     * two catalogs disagreed, which build this tab runs and which one the
     * server serves, and so whether a reload could have helped.
     * `AcquisitionCatalogMismatchService` sends it once per device per pair
     * of catalogs, so it is a warning and never re-counted here.
     */
    reportCatalogMismatch(report: CatalogMismatchReport): void {
        const { tags, extra } = catalogMismatchContext(report);
        this.captureMessage(CATALOG_MISMATCH_REPORT.message, {
            tags,
            extra,
            fingerprint: [CATALOG_MISMATCH_REPORT.where, CATALOG_MISMATCH_REPORT.message, report.verdict],
            level: 'warning',
        });
    }

    /**
     * The newest `BALANCE.bugReport.recentErrors` errors and handled
     * warnings, oldest first, for the bug report's diagnostics (#6342): when,
     * where and the error's name and message (a warning's message alone), cut
     * short. Errors are kept before warnings. A copy, never persisted.
     */
    recentErrors(): readonly RecentClientError[] {
        return this.recent.list();
    }

    override reportRejection(where: string): (error: unknown) => void {
        const report = super.reportRejection(where);
        return error => this.whileDeduplicating(() => report(error));
    }

    /**
     * The newest `UNCAUGHT_KEPT` errors that reached the window uncaught,
     * oldest first, the ones judged no fault of the game's included: whoever
     * threw it, a throw inside Phaser's frame stops the game, and the report
     * of that stop has to name it (PMD-ONLINE-CP named none). In memory only.
     */
    uncaughtErrors(): readonly UncaughtError[] {
        return [...this.uncaught];
    }

    override captureUnhandled(error: unknown): void {
        // A held abort let go comes back here: kept already, when it was thrown.
        if (!this.isReleasedAbort(error)) {
            this.uncaught.push({ at: performance.now(), error });
            if (this.uncaught.length > UNCAUGHT_KEPT) this.uncaught.shift();
        }
        this.whileDeduplicating(() => super.captureUnhandled(error));
    }

    private whileDeduplicating(capture: () => void): void {
        const outer = this.deduplicating;
        this.deduplicating = true;
        try {
            capture();
        } finally {
            this.deduplicating = outer;
        }
    }

    /** Allow-listed facts only. Recording never fetches the lazy SDK. */
    connectivityBreadcrumb(value: ConnectivityBreadcrumb): void {
        if (!CONNECTIVITY_EVENTS.includes(value.event) || !Number.isSafeInteger(value.attempt) || value.attempt < 1) {
            return;
        }
        this.addBreadcrumb({
            category: 'connectivity',
            message: value.event,
            timestamp: Date.now() / 1000,
            data: { ...connectivityFacts(value.facts), attempt: value.attempt },
        });
    }

    /**
     * One party join attempt's first link, counted in today's tally under
     * its route, account and round-trip bucket, with this browser's
     * time-zone continent added here (`paired-outcomes.ts`, doc 49
     * §7.6.4 (b)). Never an event: the counts ride on the daily summary, and
     * a facts object with any value off its enum is dropped. The first
     * record of a later day may send the earlier day's summary.
     */
    countPairedOutcome(facts: Omit<PairedOutcome, 'region'>): void {
        const outcome: PairedOutcome = { route: facts.route, account: facts.account, rtt: facts.rtt, region: deviceRegion() };
        if (!isPairedOutcome(outcome)) return;
        const summary = this.foreignTally.recordPaired(outcome, Date.now());
        if (summary) this.sendDailySummary(summary);
    }

    /**
     * The save database closed under the tab (#3123), found by a write that
     * failed (`via: 'write'`, `at` the write's `where`) or by Dexie's own
     * event (`DatabaseService`). The first marks the save closed, which stops
     * every write and puts the reload prompt up, and is reported once, as a
     * degradation; the rest change nothing.
     *
     * While the save is reopening after the browser closed it, a failed
     * write or read is what that close looks like from the inside, so it
     * goes to devtools only and does not end the reopen (the reopen's own
     * verdict carries `reopen`, and is never swallowed). So does anything
     * while the tab replaces its own database (`SaveDatabaseClosedService.replacing`).
     */
    reportSaveClosed(via: SaveClosedVia, detail: SaveClosedDetail = {}): void {
        if (this.closedSave.replacing()) {
            // The tab is replacing its own save database (a recreate): the
            // old one failing as it closes is that close, and marking the
            // save closed here refused every write of the fresh one.
            console.warn('[crash-report] (save database being replaced: its old connection failing, not a closed save)', via, detail);
            return;
        }
        if (via === 'write' && this.closedSave.state() === 'reopening' && detail.reopen === undefined) {
            // A write the close failed is the reopen's to settle.
            if (detail.change !== 'delete') {
                console.warn('[crash-report] (save database reopening)', detail);
                return;
            }
            // But a save deleted under the tab (site data cleared) has
            // nothing left to reopen: closed for good now, reported as the
            // browser's close that started the reopen, with what it was.
            via = 'close';
            detail = { ...detail, reopen: 'deleted' };
        }
        if (!this.closedSave.markClosed()) return;
        const tags = this.saveClosedTags(via, detail);
        if (via === 'versionchange' || via === 'handover') {
            // Another connection upgraded or deleted the database, or asked
            // this tab to let go of it (`save-handover.ts`): a newer
            // build retiring this one, so a tab that outlived a deploy. The
            // prompt is up all the same; the report is a count and a
            // breadcrumb (`SAVE_CLOSED_BY_VERSIONCHANGE_REPORT`).
            const report = SAVE_CLOSED_BY_VERSIONCHANGE_REPORT;
            this.captureDegradation(report.where, report.message, tags, 'info');
            return;
        }
        this.captureDegradation(SAVE_CLOSED_REPORT.where, SAVE_CLOSED_REPORT.message, tags);
    }

    /**
     * The browser closed the save and the tab opened it again with every
     * document as it was (`DatabaseService`, PMD-ONLINE-G). Sent once a page
     * (the dedupe keys on `where`), as information: on an iPhone it is every
     * app switch, and how often it works is the one thing worth counting.
     * `via` is what started it: the browser's `close`, or a call that met a
     * connection Dexie had lost (`write`, with the call's `at`).
     */
    reportSaveReopened(detail: SaveClosedDetail, via: SaveClosedVia = 'close'): void {
        console.info('[save] reopened after its connection closed', via, detail);
        this.captureDegradation(SAVE_REOPENED_REPORT.where, SAVE_REOPENED_REPORT.message, this.saveClosedTags(via, detail), 'info');
    }

    /**
     * A degradation through the budget (`expected-network.ts`) first: sent
     * as before when `admitDegradation` lets it through, with the budget's
     * tags added, and only a breadcrumb otherwise. `extra` (not searched on:
     * a stack, a long detail) rides on the event when one is sent.
     *
     * A `warning` is kept for the player's own bug report first
     * (`recentErrors`), whatever the budget then says: its `where` and
     * message only, never the tags or `extra`.
     */
    override captureDegradation(
        where: string,
        message: string,
        tags: Record<string, string> = {},
        level: 'warning' | 'info' = 'warning',
        extra?: Record<string, unknown>,
    ): void {
        if (level === 'warning') this.recent.recordWarning(message, where);
        const admitted = this.admitDegradation(where, message, level);
        if (!admitted) return;
        this.degradationExtra = extra && Object.keys(extra).length ? extra : null;
        try {
            super.captureDegradation(where, message, { ...tags, ...admitted }, level);
        } finally {
            this.degradationExtra = null;
        }
    }

    /** Adds a degradation's `extra` (see `captureDegradation`) to the message it sends. */
    override captureMessage(message: string, context: CrashReportContext): void {
        const extra = this.degradationExtra;
        this.degradationExtra = null;
        super.captureMessage(message, this.withRunningBundle(extra ? { ...context, extra: { ...context.extra, ...extra } } : context));
    }

    /**
     * Whether a degradation may become a Sentry event (owner, 2026-12-03),
     * and the tags to add when it may: null means withheld, and it is left
     * as a breadcrumb on the next real report instead.
     *
     *  - The save's own reports (`ALWAYS_SENT_WHERES`) always pass, unless
     *    the report is a kind (the close by a `versionchange`, at `info`).
     *  - `info` never does: an outcome, not a fault.
     *  - An expected-network kind is counted in today's tally, always, and
     *    passes only on a sampled day and only the first time this session,
     *    tagged with its kind and `sample_rate` so a count scales back up.
     *    One every device sends (`sentFromEveryDevice`) passes on any day,
     *    `BALANCE.crashReportRepeatedDropsPerDay` times.
     *  - Anything else passes untouched.
     *
     * A caller that sends its own `captureMessage` (link health, which builds
     * a summary first) asks here before it builds anything.
     */
    admitDegradation(where: string, message: string, level: 'warning' | 'info' = 'warning'): Record<string, string> | null {
        const kind = expectedNetworkKind(where, message);
        if (!kind && ALWAYS_SENT_WHERES.includes(where)) return {};
        let sampled = false;
        let countToday = 0;
        if (kind) {
            const recorded = this.foreignTally.recordExpected(kind, Date.now());
            sampled = recorded.sampled;
            countToday = recorded.count;
            if (recorded.summary) this.sendDailySummary(recorded.summary);
        }
        if (level === 'info') return this.withhold(where, message, level, kind, 'info');
        if (!kind) return {};
        if (sentFromEveryDevice(kind)) {
            if (countToday > BALANCE.crashReportRepeatedDropsPerDay) return this.withhold(where, message, level, kind, 'sent enough today');
            return { budget_kind: kind, sample_rate: '1' };
        }
        if (!sampled) return this.withhold(where, message, level, kind, 'unsampled day');
        if (this.networkKindsSent.has(kind)) return this.withhold(where, message, level, kind, 'already sent this session');
        this.networkKindsSent.add(kind);
        return { budget_kind: kind, sample_rate: String(BALANCE.crashReportExpectedNetworkSampleRate) };
    }

    private withhold(where: string, message: string, level: 'warning' | 'info', kind: ExpectedNetworkKind | null, why: string): null {
        console.info(`[crash-report] (degradation not sent: ${why})`, { where }, message);
        this.addBreadcrumb({
            category: 'degradation',
            message,
            timestamp: Date.now() / 1000,
            data: kind ? { where, level, kind } : { where, level },
        });
        return null;
    }

    private saveClosedTags(via: SaveClosedVia, detail: SaveClosedDetail): Record<string, string> {
        return saveClosedTags(via, detail, {
            build: this.build.version(),
            visibility: typeof document === 'undefined' ? 'unknown' : document.visibilityState,
        });
    }

    protected override interceptDeduplicated(error: unknown, where: string): boolean {
        if (this.isReleasedAbort(error)) return false;
        if (where === UNHANDLED_WHERE && this.dropForeign(error)) return true;
        if (isCutsceneCancelled(error)) return true;
        if (where === UNHANDLED_WHERE && isOwnAbort(error)) {
            // The probe that API recovery overtook (PMD-ONLINE-X).
            console.info('[crash-report] a request aborted on purpose, not reported', { where }, error);
            return true;
        }
        if (isMediaStartRefusal(error)) {
            // The browser's autoplay policy, not a fault: the screen that
            // asked has its poster or its "press anything", and the sound
            // starts on the next gesture. Devtools gets a note.
            console.info('[crash-report] media start refused by the browser (autoplay policy), not reported', { where }, error);
            return true;
        }
        if (isMediaPlayInterrupted(error)) {
            // A pending play() the page overtook by swapping the element's
            // source (PMD-ONLINE-1Q): the play nobody wanted any more.
            console.info('[crash-report] media play() interrupted by a source change, not reported', { where }, error);
            return true;
        }
        // Before the dedupe: a repeat the tracker does not re-send is still
        // the latest error the player met.
        this.recent.record(error, where);
        if (isStaleChunkError(error)) void this.appUpdate.chunkFailed();
        // A held abort let go is sent again by the path it came by, under
        // the same dedupe: `captureUnhandled`'s `where` or the rejection's.
        return this.absorbSaveFailure(error, where, () =>
            where === UNHANDLED_WHERE ? this.captureUnhandled(error) : this.reportRejection(where)(error),
        );
    }

    /**
     * A call site's own capture (`tutorial-skip/recovery`, `district/road-out`
     * catch and send what they caught) meets the same save rules as the
     * deduplicated paths: a write the closed save refused is the closed
     * save's one report, not an error of its own. PMD-ONLINE-45 was 21
     * `SaveNotWrittenError`s that came this way. A failed open
     * (`SaveDatabaseOpenError`) is reported by the open itself.
     */
    override captureException(error: unknown, context: CrashReportContext): void {
        const where = context.tags['where'] ?? 'direct';
        // A held abort let go comes back here: recorded and judged already.
        if (this.isReleasedAbort(error)) return super.captureException(error, this.withRunningBundle(context));
        if (!this.deduplicating) {
            this.recent.record(error, where);
            // A call site that sends what it caught (the road out between
            // two maps, the commonest lazy load there is) never passed
            // through `interceptDeduplicated`: an old tab's missing chunk
            // there went to Sentry and nothing else (PMD-ONLINE-7).
            if (isStaleChunkError(error)) void this.appUpdate.chunkFailed();
        }
        if (!(error instanceof SaveDatabaseOpenError) && this.absorbSaveFailure(error, where, () => this.captureException(error, context))) {
            return;
        }
        super.captureException(error, this.withRunningBundle(context));
    }

    /**
     * `context` with the main bundle this tab runs as its `running_main` tag
     * (`main-<hash>.js`). The release is `version.json` as the server had it,
     * which on a tab the service worker answered from its cache names a newer
     * build than the code that failed (PMD-ONLINE-HV); the bundle is that
     * code, and `version.json`'s `build.main` says which release shipped it.
     * Unchanged when the page cannot name its bundle (the dev server).
     */
    private withRunningBundle(context: CrashReportContext): CrashReportContext {
        const main = this.build.runningMain();
        return main ? { ...context, tags: { ...context.tags, running_main: main } } : context;
    }

    /**
     * The save's failures that are not errors of their own, wherever they
     * were caught: true when dealt with here (reported as the state they
     * are, or to devtools only, or held for a moment). `release` sends it as
     * it would have been sent, for a hold that lets it go.
     */
    private absorbSaveFailure(error: unknown, where: string, release: () => void): boolean {
        if (this.openPutAway.absorbs(error)) {
            console.info('[crash-report] (page put away while the save was opening, not reported: it reloads)', { where }, error);
            return true;
        }
        if (this.deletedSave.absorbs(error)) {
            // The browser deleted the save while it was opening
            // (PMD-ONLINE-14): the open reports that once, as a degradation.
            console.warn('[crash-report] (save deleted while opening, not reported: the open reports it)', { where }, error);
            return true;
        }
        if (isSaveStorageDeletedError(error)) {
            // Deleted under an open save: that save is closed (#3123).
            console.error('[crash-report] (save database deleted)', { where }, error);
            this.reportSaveClosed('write', { at: where, change: 'delete' });
            return true;
        }
        if (this.closedSave.isClosed() && isIndexedDbError(error)) {
            // Every request in flight when the save closed fails with it (the
            // aborts a site-data clear leaves after an open that had already
            // finished): already reported, as the closed save.
            console.error('[crash-report] (save database closed: an IndexedDB error after it)', { where }, error);
            return true;
        }
        if (isStorageDiskError(error)) return this.absorbDiskError(error, where);
        if (isBareTransactionAbort(error)) return this.absorbBareAbort(error, where, release);
        if (isQuotaExceededError(error)) {
            // The browser's storage is full (PMD-ONLINE-9R): a state of the
            // device, and this write is lost. Once a page, as a degradation.
            console.error('[crash-report] (save write refused: storage full)', { where }, error);
            // An open that fails of it reports it itself, and RxDB leaves the
            // same refusals unhandled meanwhile: one failure, one report.
            this.deletedSave.onceOpened(reported => {
                if (!reported) this.captureDegradation(SAVE_QUOTA_REPORT.where, SAVE_QUOTA_REPORT.message, { at: where });
            });
            return true;
        }
        if (!isDatabaseClosedError(error)) return false;
        if (isReopenableClosedError(error) && this.closedSave.reopenAfterFailure({ at: where })) {
            // Dexie lost its connection with no `close` the tab heard
            // (PMD-ONLINE-G): the save is reopened, and only a reopen that
            // fails calls it lost, reporting it then.
            console.warn('[crash-report] (save connection lost: reopening the save)', { where }, error);
            return true;
        }
        console.error('[crash-report] (save database closed)', { where }, error);
        // A read too: RxDB's COL21 on a closed collection counts (PMD-ONLINE-1J,
        // `getTownRecords`). Still `write`: a failed call, whichever it was.
        this.reportSaveClosed('write', { at: where });
        return true;
    }

    /**
     * WebKit could not open an IndexedDB file on disk ("UnknownError: Unable
     * to open database file on disk", PMD-ONLINE-G4: Mobile Safari, iOS 18.7,
     * `where=unhandled`, most before the release was stamped). A state of the
     * browser, never sent as an error:
     *
     *  - while the save is opening, or its open failed, the open reports it
     *    once (`save/storage-unavailable`, `storage: disk`) and the
     *    save-failed dialog tells the player: devtools and a breadcrumb only;
     *  - with a save open (a reopen, another database) it is one degradation
     *    a page (`SAVE_DISK_REPORT`).
     */
    private absorbDiskError(error: unknown, where: string): boolean {
        if (this.deletedSave.openState() !== 'open') {
            console.warn('[crash-report] (save storage could not open on disk, not reported: the open reports it)', { where }, error);
            this.addBreadcrumb({
                category: 'save',
                message: 'IndexedDB could not open its file on disk',
                timestamp: Date.now() / 1000,
                data: { where },
            });
            return true;
        }
        console.error('[crash-report] (IndexedDB could not open its file on disk)', { where }, error);
        this.captureDegradation(SAVE_DISK_REPORT.where, SAVE_DISK_REPORT.message, { at: where });
        return true;
    }

    /**
     * A bare Dexie transaction abort while the save reads open (Sentry:
     * "AbortError: Transaction aborted", `where=unhandled`, 447 events).
     * IndexedDB aborts a connection's transactions before its `close` event
     * fires, and page teardown fires no close at all, so the state that
     * would explain it has not arrived yet:
     *
     *  - on a hidden page (background, freeze, unload) it is a breadcrumb;
     *  - on a visible one it is held `BALANCE.crashReportSaveAbortHoldMs`.
     *    If the save closed, started reopening or was replaced by this
     *    tab in that time (its close count moved), the open failed on a
     *    deletion, or the page went hidden, it is a breadcrumb; the closed
     *    save reports itself. One met while the tab replaces its own
     *    database is a breadcrumb at once.
     *    Otherwise it is sent, through `release`, as the error it is: a
     *    write lost on a visible page with the save open.
     */
    private absorbBareAbort(error: unknown, where: string, release: () => void): boolean {
        if (this.isReleasedAbort(error)) return false;
        if (pageHidden()) {
            this.noteBareAbort(where, 'page hidden', error);
            return true;
        }
        if (this.closedSave.replacing()) {
            // The tab is closing its own database to open a fresh one.
            this.noteBareAbort(where, 'save being replaced', error);
            return true;
        }
        if (typeof error !== 'object' || error === null) return false;
        const closures = this.closedSave.closeCount();
        setTimeout(() => {
            if (this.closedSave.closeCount() !== closures || this.closedSave.isClosed()) {
                this.noteBareAbort(where, 'save closed', error);
            } else if (this.deletedSave.absorbs(error)) {
                this.noteBareAbort(where, 'save deleted while opening', error);
            } else if (pageHidden()) {
                this.noteBareAbort(where, 'page hidden', error);
            } else {
                this.releasedAborts.add(error);
                try {
                    release();
                } finally {
                    this.releasedAborts.delete(error);
                }
            }
        }, BALANCE.crashReportSaveAbortHoldMs);
        return true;
    }

    private isReleasedAbort(error: unknown): boolean {
        return typeof error === 'object' && error !== null && this.releasedAborts.has(error);
    }

    /** A bare transaction abort that is not sent: devtools, and a breadcrumb on the next real report. */
    private noteBareAbort(where: string, why: string, error: unknown): void {
        console.info(`[crash-report] (transaction aborted, not reported: ${why})`, { where }, error);
        this.addBreadcrumb({
            category: 'save',
            message: 'transaction aborted',
            timestamp: Date.now() / 1000,
            data: { where, why },
        });
    }

    /**
     * Whether `error` is not the game's and was dropped: counted, noted in
     * the console, never sent. The first one dropped on a later day may send
     * the earlier day's count (sampled), outside the session bound.
     */
    private dropForeign(error: unknown): boolean {
        const reason = foreignErrorReason(error, typeof location === 'undefined' ? '' : location.origin);
        if (reason === null) return false;
        console.info('[crash-report] not the game\'s (an extension or injected script), not reported', { reason }, error);
        const message = error instanceof Error ? `${error.name}: ${error.message}` : typeof error === 'string' ? error : typeof error;
        const summary = this.foreignTally.record(reason, message, Date.now());
        if (summary) this.sendDailySummary(summary);
        return true;
    }

    /**
     * An earlier day's tally, as one sampled info event grouped as one issue:
     * the foreign errors dropped, the expected-network degradations counted
     * and the party links paired (`extra.paired`, only on a day that paired
     * one). Outside the session bound.
     */
    private sendDailySummary(summary: ForeignSummary): void {
        this.captureMessage(foreignSummaryMessage(summary), {
            level: 'info',
            tags: { where: FOREIGN_SUMMARY_WHERE, day: summary.day, sample_rate: String(summary.sampleRate) },
            extra: {
                count: summary.count,
                reasons: summary.reasons,
                sample: summary.sample,
                network: summary.network,
                ...(summary.paired ? { paired: summary.paired } : {}),
            },
            fingerprint: [FOREIGN_SUMMARY_WHERE],
        });
    }
}
