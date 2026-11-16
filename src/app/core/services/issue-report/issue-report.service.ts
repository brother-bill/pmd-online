import { Injectable, inject } from '@angular/core';
import { BALANCE } from '../../../shared/config/balance.config';
import {
    buildIssueReportSummary,
    formatIssueReportText,
    issueReportAttachments,
    issueReportTags,
    type IssueReportSummary,
} from '../../../features/multiplayer/lib/issue-report';
import type {
    JoinAttemptDiagnostics,
    PartyConnectionDiagnostics,
} from '../../../features/multiplayer/lib/connection-diagnostics';
import type { MpLogEntry } from '../../../features/multiplayer/lib/mp-event-log';
import { BuildVersionService } from '../build-version/build-version.service';
import { CrashReportService, type FeedbackOutcome } from '../crash-report/crash-report.service';
import { FloorSyncService } from '../../../features/multiplayer/services/floor-sync.service';
import { MpEventLogService } from '../../../features/multiplayer/services/mp-event-log.service';
import { PartySessionService } from '../../../features/multiplayer/services/party-session.service';

/** One report, taken at the moment the player pressed Send. */
export interface IssueReport {
    message: string;
    summary: IssueReportSummary;
    log: MpLogEntry[];
}

/**
 * What Sentry's feedback inbox shows for a report sent with no words: the
 * log and summary are still worth having, and a pad player cannot type.
 * For the developer reading it, so not translated.
 */
export const ISSUE_REPORT_NO_MESSAGE = '(no message: sent with the log only)';

/**
 * "Experiencing issues? Send a report" (doc 51 §6): gathers the anonymised
 * summary (`issue-report.ts`), the multiplayer event log and the build, and
 * hands them to `CrashReportService.captureFeedback`.
 */
@Injectable({ providedIn: 'root' })
export class IssueReportService {
    private readonly session = inject(PartySessionService);
    private readonly eventLog = inject(MpEventLogService);
    private readonly build = inject(BuildVersionService);
    private readonly crashReports = inject(CrashReportService);
    private readonly floorSync = inject(FloorSyncService);

    /**
     * The report as it stands now. The ICE routes are read from the party's
     * links, so this awaits. The connection attempts are read in or out of a
     * party: a join that failed or ended is the report most worth having.
     */
    async prepare(message: string): Promise<IssueReport> {
        const inParty = this.session.isActive();
        let diagnostics: PartyConnectionDiagnostics | null = null;
        try {
            diagnostics = await this.session.connectionDiagnostics();
        } catch {
            // The routes are one field of many: report without them.
        }
        const attempts = diagnostics?.attempts ?? this.storedAttempts();
        const { location, floor } = this.session.localWhereabouts();
        const summary = buildIssueReportSummary({
            build: this.build.version(),
            inParty,
            connectedPeers: this.session.peers().length,
            inWorld: this.session.inWorld(),
            location,
            floor,
            log: this.eventLog.summary(),
            diagnostics,
            alias: peerId => this.eventLog.alias(peerId),
            attempts,
            // Read wherever we are; the summary keeps it only on a floor.
            intentDelivery: this.floorSync.intentDeliveryStats(),
        });
        return {
            message: message.trim().slice(0, BALANCE.issueReportMaxChars),
            summary,
            log: this.eventLog.snapshot(),
        };
    }

    /** The event log's own copy, when the live read failed. */
    private storedAttempts(): JoinAttemptDiagnostics[] {
        try {
            return this.eventLog.attemptSnapshots();
        } catch {
            return [];
        }
    }

    send(report: IssueReport): Promise<FeedbackOutcome> {
        return this.crashReports.captureFeedback({
            message: report.message || ISSUE_REPORT_NO_MESSAGE,
            tags: issueReportTags(report.summary),
            attachments: issueReportAttachments(report.summary, report.log),
        });
    }

    /** The copy fallback's text: the same message, summary and log. */
    text(report: IssueReport): string {
        return formatIssueReportText(report.message, report.summary, report.log);
    }
}
