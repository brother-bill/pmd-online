import { Injectable, inject } from '@angular/core';
import { BALANCE } from '../../../../shared/config/balance.config';
import {
    formatIssueReportText,
    issueReportAttachments,
    issueReportTags,
    type IssueReportSummary,
} from '../../../multiplayer/lib/issue-report';
import type { MpLogEntry } from '../../../../shared/lib/net/mp-event-log';
import { CrashReportService, type FeedbackOutcome } from '../../../../core/services/crash-report/crash-report.service';
import { IssueSummaryService } from '../../../multiplayer/services/issue-summary.service';
import { MpEventLogService } from '../../../multiplayer/services/mp-event-log.service';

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
    private readonly summaries = inject(IssueSummaryService);
    private readonly eventLog = inject(MpEventLogService);
    private readonly crashReports = inject(CrashReportService);

    /**
     * The report as it stands now (`IssueSummaryService.summary`, which
     * reads the party's links and so awaits), and the event log beside it.
     */
    async prepare(message: string): Promise<IssueReport> {
        const summary = await this.summaries.summary();
        return {
            message: message.trim().slice(0, BALANCE.issueReportMaxChars),
            summary,
            log: this.eventLog.snapshot(),
        };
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
