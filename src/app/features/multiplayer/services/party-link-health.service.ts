import { DestroyRef, Injectable, inject } from '@angular/core';
import { CrashReportService } from '../../../core/services/crash-report/crash-report.service';
import { issueReportTags } from '../lib/issue-report';
import type { LinkDegradedKind } from '../lib/link-health';
import { IssueSummaryService } from './issue-summary.service';
import { MpEventLogService } from './mp-event-log.service';

/** Where the automatic link report is filed in Sentry. */
export const LINK_HEALTH_WHERE = 'party/link-health';

/** The message of the automatic report: one Sentry issue per kind. */
export const linkDegradedMessage = (kind: LinkDegradedKind): string => `Party link degraded: ${kind}`;

/**
 * The automatic "Party link degraded" report (owner 2026-12-02): when a
 * party link stays bad (`LinkHealthMonitor`: game ping, a full send buffer,
 * repeated rejoins, a state-hash mismatch), ONE Sentry warning per kind per
 * session, sampled by `BALANCE.partyLinkHealth.reportSampleRate`, so a
 * class of fault is learned about without a player pressing anything. It is
 * an expected-network kind too (`expected-network.ts`), so the crash
 * reporter's budget (`CrashReportService.admitDegradation`) also has to let
 * it through: a sampled share of devices' days.
 *
 * It carries the same anonymised summary Send a report does
 * (`IssueSummaryService`) as one JSON string, and that summary's tags, the
 * party's report tag among them, so it can be matched with a teammate's.
 * It sends nothing on a timer: the monitor trips on what the party already
 * does, and each kind trips once.
 */
@Injectable({ providedIn: 'root' })
export class PartyLinkHealthService {
    private readonly eventLog = inject(MpEventLogService);
    private readonly summaries = inject(IssueSummaryService);
    private readonly crashReports = inject(CrashReportService);
    private readonly destroyRef = inject(DestroyRef);
    private started = false;

    /** Start listening. Idempotent; the game host calls it once at boot. */
    start(): void {
        if (this.started) return;
        this.started = true;
        this.eventLog.onLinkDegraded = kind => void this.report(kind).catch(this.crashReports.reportRejection(LINK_HEALTH_WHERE));
        this.destroyRef.onDestroy(() => { this.eventLog.onLinkDegraded = undefined; });
    }

    private async report(kind: LinkDegradedKind): Promise<void> {
        const message = linkDegradedMessage(kind);
        // An expected-network kind (`expected-network.ts`): the crash
        // reporter's budget says whether this one is sent, before the
        // summary is built for nothing.
        const admitted = this.crashReports.admitDegradation(LINK_HEALTH_WHERE, message);
        if (!admitted) return;
        const summary = await this.summaries.summary();
        this.crashReports.captureMessage(message, {
            tags: { ...issueReportTags(summary), ...admitted, kind, where: LINK_HEALTH_WHERE },
            // One string: Sentry flattens `extra` objects past three levels.
            extra: { summary: JSON.stringify(summary) },
            fingerprint: [LINK_HEALTH_WHERE, kind],
            level: 'warning',
        });
    }
}
