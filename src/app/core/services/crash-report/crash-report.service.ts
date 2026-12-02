import { Injectable, inject } from '@angular/core';
import {
    CrashReportService as SharedCrashReportService,
    type CrashReportingOptions,
} from '@singularity/ngx-utils';
import { environment } from '../../../../environments/environment';
import { BALANCE } from '../../../shared/config/balance.config';
import { BuildVersionService, DEV_BUILD_VERSION } from '../build-version/build-version.service';
import { isCutsceneCancelled } from '../../../shared/lib/cutscene-stage/cutscene-run';
import { isMediaStartRefusal } from '../../boot/boot-sequence';
import { AppUpdateService, isStaleChunkError } from '../app-update/app-update.service';
import { SAVE_CLOSED_REPORT, SAVE_REOPENED_REPORT, SaveDatabaseClosedService, isDatabaseClosedError, type SaveClosedDetail, type SaveClosedVia } from '../database/save-database-closed';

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

export interface ConnectivityBreadcrumb {
    event: 'attempt-start' | 'attempt-end' | 'socket-change' | 'pairing-failed' | 'peer-connected';
    attempt: number;
}

const CONNECTIVITY_EVENTS: readonly ConnectivityBreadcrumb['event'][] = [
    'attempt-start',
    'attempt-end',
    'socket-change',
    'pairing-failed',
    'peer-connected',
];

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
 *    once, as a degradation (`reportSaveClosed`). A close the tab reopened
 *    from is reported once a page, as information (`reportSaveReopened`).
 *  - Party connectivity breadcrumbs, allow-listed so nothing but the event
 *    and the attempt number is recorded (`connectivityBreadcrumb`).
 *  - A lazy chunk that failed to load (PMD-ONLINE-7) is still sent, and asks
 *    `AppUpdateService.chunkFailed` whether this tab is an old build, which
 *    puts the update prompt up. Every failed import ends here, whoever
 *    caught it (a scene's curtain, a dialog, an un-awaited load).
 *  - A cutscene stopped because its scene shut down (`CutsceneCancelledError`,
 *    `cutscene-run.ts`) is not sent: the story stopped where it was and its
 *    beat stays due, which is the intended outcome, not a fault.
 *  - The browser refusing to start media before a gesture
 *    (`isMediaStartRefusal`, PMD-ONLINE-10) is not sent either. Every
 *    `play()` the app makes catches its own refusal; this is the backstop
 *    for one that slips past (Phaser's, or a call added later), and a
 *    console note is all it leaves.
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
    private readonly appUpdate = inject(AppUpdateService);
    private readonly build = inject(BuildVersionService);

    /** Allow-listed facts only. Recording never fetches the lazy SDK. */
    connectivityBreadcrumb(value: ConnectivityBreadcrumb): void {
        if (!CONNECTIVITY_EVENTS.includes(value.event) || !Number.isSafeInteger(value.attempt) || value.attempt < 1) {
            return;
        }
        this.addBreadcrumb({
            category: 'connectivity',
            message: value.event,
            timestamp: Date.now() / 1000,
            data: { attempt: value.attempt },
        });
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
     * goes to devtools only and does not end the reopen.
     */
    reportSaveClosed(via: SaveClosedVia, detail: SaveClosedDetail = {}): void {
        if (via === 'write' && this.closedSave.state() === 'reopening') {
            console.warn('[crash-report] (save database reopening)', detail);
            return;
        }
        if (!this.closedSave.markClosed()) return;
        this.captureDegradation(SAVE_CLOSED_REPORT.where, SAVE_CLOSED_REPORT.message, this.saveClosedTags(via, detail));
    }

    /**
     * The browser closed the save and the tab opened it again with every
     * document as it was (`DatabaseService`, PMD-ONLINE-G). Sent once a page
     * (the dedupe keys on `where`), as information: on an iPhone it is every
     * app switch, and how often it works is the one thing worth counting.
     */
    reportSaveReopened(detail: SaveClosedDetail): void {
        console.info('[save] reopened after the browser closed it', detail);
        this.captureDegradation(SAVE_REOPENED_REPORT.where, SAVE_REOPENED_REPORT.message, this.saveClosedTags('close', detail), 'info');
    }

    private saveClosedTags(via: SaveClosedVia, detail: SaveClosedDetail): Record<string, string> {
        return saveClosedTags(via, detail, {
            build: this.build.version(),
            visibility: typeof document === 'undefined' ? 'unknown' : document.visibilityState,
        });
    }

    protected override interceptDeduplicated(error: unknown, where: string): boolean {
        if (isCutsceneCancelled(error)) return true;
        if (isMediaStartRefusal(error)) {
            // The browser's autoplay policy, not a fault: the screen that
            // asked has its poster or its "press anything", and the sound
            // starts on the next gesture. Devtools gets a note.
            console.info('[crash-report] media start refused by the browser (autoplay policy), not reported', { where }, error);
            return true;
        }
        if (isStaleChunkError(error)) void this.appUpdate.chunkFailed();
        if (!isDatabaseClosedError(error)) return false;
        console.error('[crash-report] (save database closed)', { where }, error);
        this.reportSaveClosed('write', { at: where });
        return true;
    }
}
