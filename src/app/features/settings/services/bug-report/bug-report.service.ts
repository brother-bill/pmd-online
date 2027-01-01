import { DOCUMENT } from '@angular/common';
import { HttpClient } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import {
    BUG_REPORT_ERROR_CODES,
    BugReportConnectionSchema,
    BugReportResponseSchema,
    pmdReports,
    type BugReportConnection,
    type BugReportKind,
    type BugReportRequest,
} from '@singularity/pmd-contracts';
import { TranslationService } from '@singularity/ngx-utils';
import { merge } from 'rxjs';
import { PmdAuthService } from '../../../../core/services/auth/pmd-auth.service';
import { BuildVersionService, DEV_BUILD_VERSION } from '../../../../core/services/build-version/build-version.service';
import { CrashReportService } from '../../../../core/services/crash-report/crash-report.service';
import { readInputHolds } from '../../../../core/scenes/base/input-holds';
import { SceneService } from '../../../../core/services/scene/scene.service';
import { readLastSynced } from '../../../../core/services/sync/last-synced';
import { SyncService } from '../../../../core/services/sync/sync.service';
import { TOUCH_DEVICE_QUERY } from '../../../../core/services/touch-device/touch-device.service';
import { BALANCE } from '../../../../shared/config/balance.config';
import { ONLINE_FEATURES } from '../../../../shared/lib/http/online-features';
import type { PmdRequestRefused } from '../../../../shared/lib/http/pmd-request';
import { pmdRoute } from '../../../../shared/lib/http/pmd-route';
import { DungeonTurnStore } from '../../../dungeon/lib/turn-system/dungeon-turn.store';
import { DungeonRunService } from '../../../dungeon/services/dungeon-run.service';
import { IssueSummaryService } from '../../../multiplayer/services/issue-summary.service';
import { MpEventLogService } from '../../../multiplayer/services/mp-event-log.service';
import { PartySessionService } from '../../../multiplayer/services/party-session.service';
import {
    buildBugReportDiagnostics,
    buildBugReportRequest,
    formatBugReportText,
    type BugReportDeviceInput,
    type BugReportInput,
} from './bug-report-payload';
import { PictureFactsService } from './picture-facts.service';

/**
 * The rows the report dialog shows before Send, one per part of what is
 * filed. `value` is the part as it is sent (a diagnostics section is its
 * JSON), so the preview cannot say less than the request; the dialog names
 * each `field` in the player's language.
 *
 * - `account`: the signed-in account's id, or `guest`. Not in the body:
 *   api-time takes it from the session, and this row is how the player
 *   learns the report is filed under it.
 * - `kind`, `text`: what the player chose and wrote (`text` scrubbed).
 * - the rest: each `BugReportDiagnostics` section, `connection` (#6942)
 *   included: `null` when this session had nothing online.
 */
export type BugReportPreviewField =
    | 'account'
    | 'kind'
    | 'text'
    | 'build'
    | 'screen'
    | 'run'
    | 'sync'
    | 'errors'
    | 'device'
    | 'connection';

/**
 * What Sentry's feedback inbox shows for a report sent with no words: the
 * diagnostics are still worth having, and a pad player cannot type. For the
 * developer reading it, so not translated.
 */
export const ISSUE_REPORT_NO_MESSAGE = '(no message: sent with the log only)';

/** What the account row reads for a guest. The dialog translates it. */
export const BUG_REPORT_GUEST = 'guest';

export interface BugReportPreviewRow {
    readonly field: BugReportPreviewField;
    readonly value: string;
}

/** The account session a report was prepared under. */
interface ReportOwner {
    readonly version: number;
    readonly userId: number | null;
    readonly signedIn: boolean;
}

/** One report, taken at the moment the player opened (or refreshed) the form. */
export interface PreparedBugReport {
    readonly request: BugReportRequest;
    readonly preview: readonly BugReportPreviewRow[];
    /** Whose session the preview named; `send` refuses a report the account moved under. */
    readonly owner: ReportOwner;
}

/**
 * How a send ended. Never a rejection.
 *
 * - `sent`: api-time filed it as ticket `ticketId` (201). `ticketId` is null
 *   when the answer was a 2xx this build could not read: filed, number
 *   unknown, and never sent a second time through the fallback.
 * - `report-limit`: past one of `BUG_REPORT_LIMITS`' caps (429
 *   `report-limit`). Not a fallback: the cap is the operator's.
 * - `rate-limited`: any other 429 (the route's throttle). Not a fallback.
 * - `offline`: no answer at all within `BALANCE.bugReport.sendTimeoutMs`
 *   (a network error, a timeout). The player can try again.
 * - `account-changed`: the account session moved after the preview was
 *   shown, before api-time answered. Nothing was filed that the player saw
 *   named; the dialog prepares the report again and shows the new preview.
 * - `fallback-sent`: api-time could not take it (an api-time without the
 *   route's 404 or 405, the 503 `reports-closed`, any 5xx, or another
 *   refusal), and Sentry's feedback inbox did, with the same text and
 *   diagnostics.
 * - `fallback-copy`: neither took it (or this build has no server): `text`
 *   is the report for the player to copy.
 */
export type BugReportOutcome =
    | { readonly outcome: 'sent'; readonly ticketId: number | null }
    | { readonly outcome: 'report-limit' | 'rate-limited' | 'offline' | 'account-changed' | 'fallback-sent' }
    | { readonly outcome: 'fallback-copy'; readonly text: string };

/** Why a report went to the fallback, as its `fallback` tag in Sentry. Closed words. */
export type BugReportFallbackReason = 'no-route' | 'reports-closed' | 'server-error' | 'refused' | 'signed-out' | 'no-server';

/**
 * "Report a bug" (#6342): builds the report (`bug-report-payload.ts`) from
 * the game's state and files it with api-time (`POST /pmd/reports/bug`), on
 * the session when signed in and as a guest otherwise. Where api-time
 * cannot take it, it goes to the crash tracker's feedback inbox
 * (`CrashReportService.captureFeedback`) with the multiplayer event log
 * beside it, and failing that the player gets the text to copy.
 *
 * The connection section (#6942) is `IssueSummaryService.bugReportConnection`,
 * which reads the party's links (ICE stats), so `prepare` awaits: the rows
 * the dialog shows are built from the request itself, and never say less
 * than what is sent.
 */
@Injectable({ providedIn: 'root' })
export class BugReportService {
    private readonly http = inject(HttpClient);
    private readonly auth = inject(PmdAuthService);
    private readonly build = inject(BuildVersionService);
    private readonly crashReports = inject(CrashReportService);
    private readonly scenes = inject(SceneService);
    private readonly sync = inject(SyncService);
    private readonly party = inject(PartySessionService);
    private readonly run = inject(DungeonRunService);
    private readonly turns = inject(DungeonTurnStore);
    private readonly summaries = inject(IssueSummaryService);
    private readonly eventLog = inject(MpEventLogService);
    private readonly picture = inject(PictureFactsService);
    private readonly translation = inject(TranslationService);
    private readonly online = inject(ONLINE_FEATURES);
    private readonly window = inject(DOCUMENT).defaultView;

    /** A report already on its way answers a second Send with the same promise. */
    private readonly sends = new WeakMap<PreparedBugReport, Promise<BugReportOutcome>>();

    /**
     * The report as the game stands now, and the rows the dialog shows for
     * it. Awaits the connection section (the party's links are read for
     * their ICE routes) and the picture's facts (the loop is watched for a
     * moment); everything else is read after them, at one moment.
     */
    async prepare(kind: BugReportKind, text: string): Promise<PreparedBugReport> {
        const [connection, facts] = await Promise.all([this.readConnection(), this.picture.read()]);
        const owner = this.readOwner();
        const request = buildBugReportRequest(kind, text, buildBugReportDiagnostics({ ...this.readInput(owner, connection), facts }));
        return { request, preview: previewRows(request, owner), owner };
    }

    /** Files `report` (or falls back). Never rejects. */
    send(report: PreparedBugReport): Promise<BugReportOutcome> {
        const pending = this.sends.get(report);
        if (pending) return pending;
        const send = this.file(report).catch(() => this.fallBack(report.request, 'refused'));
        this.sends.set(report, send);
        return send;
    }

    private async file(report: PreparedBugReport): Promise<BugReportOutcome> {
        // No server in this build: no request at all, not even the tracker's.
        if (!this.online) return { outcome: 'fallback-copy', text: formatBugReportText(report.request) };
        if (!this.current(report.owner)) return { outcome: 'account-changed' };

        // A session that starts, here or in another tab, while the request is
        // out would let a renewal file the report under an account the
        // preview never named: stop waiting for it.
        const abort = new AbortController();
        const moved = merge(this.auth.sessionStarted$, this.auth.sessionChangedElsewhere$)
            .subscribe(() => abort.abort());
        const answer = await pmdRoute(pmdReports.pmdFileBugReport, { body: report.request }, {
            http: this.http,
            schema: BugReportResponseSchema,
            timeoutMs: BALANCE.bugReport.sendTimeoutMs,
            ...(report.owner.signedIn ? { session: this.auth } : {}),
            signal: abort.signal,
        }).finally(() => moved.unsubscribe());

        if (answer.ok) return { outcome: 'sent', ticketId: answer.data.ticketId };
        // A 2xx this build could not read was still filed.
        if (answer.refusal === 'malformed') return { outcome: 'sent', ticketId: null };
        if (answer.refusal === 'aborted' || !this.current(report.owner)) return { outcome: 'account-changed' };
        if (answer.status === null) return { outcome: 'offline' };
        if (answer.status === 429) {
            return { outcome: errorCode(answer) === BUG_REPORT_ERROR_CODES.reportLimit ? 'report-limit' : 'rate-limited' };
        }
        return this.fallBack(report.request, fallbackReason(answer));
    }

    /**
     * The same text and diagnostics to Sentry's feedback inbox, with the
     * multiplayer event log beside them (`mp-event-log.json`, aliases and no
     * payloads, as the issue report before #6342 attached it); the copy text
     * when that is blocked or missing.
     */
    private async fallBack(request: BugReportRequest, reason: BugReportFallbackReason): Promise<BugReportOutcome> {
        let sent = false;
        try {
            sent = (await this.crashReports.captureFeedback({
                message: request.text ?? ISSUE_REPORT_NO_MESSAGE,
                tags: { report: 'bug-report', kind: request.kind, fallback: reason, build: request.diagnostics.build.version },
                attachments: [
                    { filename: 'bug-report.json', data: JSON.stringify(request), contentType: 'application/json' },
                    { filename: 'mp-event-log.json', data: JSON.stringify(this.eventLog.snapshot()), contentType: 'application/json' },
                ],
            })) === 'sent';
        } catch {
            /* a tracker that throws took nothing: the copy fallback below */
        }
        return sent ? { outcome: 'fallback-sent' } : { outcome: 'fallback-copy', text: formatBugReportText(request) };
    }

    /**
     * The connection section, checked against the contract before it goes
     * into a request: a section api-time would refuse (a 400 for the whole
     * report) is left out and reported, never sent. Null when the read fails.
     */
    private async readConnection(): Promise<BugReportConnection | null> {
        let connection: BugReportConnection | null;
        try {
            connection = await this.summaries.bugReportConnection();
        } catch (error) {
            this.crashReports.reportRejection('bug-report-connection')(error);
            return null;
        }
        if (connection === null) return null;
        const checked = BugReportConnectionSchema.safeParse(connection);
        if (checked.success) return checked.data;
        const paths = checked.error.issues.slice(0, 5).map(issue => issue.path.join('.')).join(', ');
        this.crashReports.reportRejection('bug-report-connection')(new Error(`connection section refused at ${paths}`));
        return null;
    }

    private readInput(owner: ReportOwner, connection: BugReportConnection | null): BugReportInput {
        const revision = this.build.revision();
        const runActive = this.run.isActive();
        const whereabouts = this.party.localWhereabouts();
        return {
            version: this.readVersion(),
            revision: revision?.app ?? revision?.singularity ?? null,
            sceneKey: this.scenes.getCurrentScene()?.scene.key ?? null,
            location: whereabouts.location,
            chat: this.summaries.chat(),
            holds: readInputHolds(this.scenes.getCurrentScene()),
            run: runActive
                ? {
                    dungeonId: this.run.dungeon()?.id ?? '',
                    floor: this.turns.floorNumber(),
                    runId: this.run.runInstanceId(),
                    itemsCarried: this.turns.inventorySlots(),
                    inParty: this.run.partyRun(),
                }
                : null,
            signedIn: owner.signedIn,
            lastSyncedAt: readLastSynced()?.savedAt ?? null,
            pendingLocalChanges: this.sync.pendingLocalChanges(),
            errors: this.crashReports.recentErrors(),
            device: this.readDevice(),
            connection,
        };
    }

    /**
     * The release, or the main bundle this page runs when `version.json` was
     * never read: `dev` alone said nothing about which build it was.
     */
    private readVersion(): string {
        const version = this.build.version();
        const main = this.build.runningMain();
        return version === DEV_BUILD_VERSION && main ? `${version} (${main})` : version;
    }

    private readDevice(): BugReportDeviceInput {
        const win = this.window;
        let coarse = false;
        try {
            coarse = win?.matchMedia?.(TOUCH_DEVICE_QUERY).matches === true;
        } catch {
            /* no media queries: read as a fine pointer */
        }
        return {
            userAgent: win?.navigator.userAgent ?? '',
            viewport: { w: win?.innerWidth ?? 0, h: win?.innerHeight ?? 0 },
            dpr: win?.devicePixelRatio ?? 1,
            touch: (win?.navigator.maxTouchPoints ?? 0) > 0,
            coarse,
            language: this.translation.getCurrentLang() || 'en',
        };
    }

    private readOwner(): ReportOwner {
        return { version: this.auth.accountVersion, userId: this.auth.user()?.id ?? null, signedIn: this.auth.isSignedIn() };
    }

    private current(owner: ReportOwner): boolean {
        const now = this.readOwner();
        return owner.version === now.version && owner.userId === now.userId && owner.signedIn === now.signedIn;
    }
}

/** The preview: the account, then each part of the body as it is sent. */
function previewRows(request: BugReportRequest, owner: ReportOwner): BugReportPreviewRow[] {
    const { diagnostics } = request;
    const account = owner.signedIn && owner.userId !== null ? String(owner.userId) : BUG_REPORT_GUEST;
    return [
        { field: 'account', value: account },
        { field: 'kind', value: request.kind },
        { field: 'text', value: request.text ?? '' },
        { field: 'build', value: JSON.stringify(diagnostics.build) },
        { field: 'screen', value: JSON.stringify(diagnostics.screen) },
        { field: 'run', value: JSON.stringify(diagnostics.run) },
        { field: 'sync', value: JSON.stringify(diagnostics.sync) },
        { field: 'errors', value: JSON.stringify(diagnostics.errors) },
        { field: 'device', value: JSON.stringify(diagnostics.device) },
        { field: 'connection', value: JSON.stringify(diagnostics.connection ?? null) },
    ];
}

function fallbackReason(answer: PmdRequestRefused): BugReportFallbackReason {
    if (answer.status === 404 || answer.status === 405) return 'no-route';
    if (answer.status === 503 && errorCode(answer) === BUG_REPORT_ERROR_CODES.reportsClosed) return 'reports-closed';
    if (answer.refusal === 'signed-out') return 'signed-out';
    if (answer.refusal === 'unavailable') return 'server-error';
    return 'refused';
}

/** api-time's refusal code: its body's `message` (or `code`). */
function errorCode(answer: PmdRequestRefused): unknown {
    const body = answer.body;
    if (!body || typeof body !== 'object') return null;
    if ('message' in body) return body.message;
    return 'code' in body ? body.code : null;
}
