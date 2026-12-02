import { Injectable, inject } from '@angular/core';
import { BALANCE } from '../../../shared/config/balance.config';
import { BuildVersionService } from '../../../core/services/build-version/build-version.service';
import {
    buildIssueReportSummary,
    type IssueReportSummary,
    type IssueReportTurnClock,
} from '../lib/issue-report';
import type { JoinAttemptDiagnostics, PartyConnectionDiagnostics } from '../lib/connection-diagnostics';
import { FloorSyncService } from './floor-sync.service';
import { MpEventLogService } from './mp-event-log.service';
import { PartySessionService } from './party-session.service';
import { WorldAvailabilityService } from './world-availability.service';

/**
 * The anonymised issue summary (`issue-report.ts`) as it stands now, read
 * from the services that know each part. One builder for the three places
 * that carry it: the player's Send a report (`IssueReportService`), Party
 * Status's copied connection report, and the automatic "Party link
 * degraded" report (`PartyLinkHealthService`), so the three never disagree.
 */
@Injectable({ providedIn: 'root' })
export class IssueSummaryService {
    private readonly session = inject(PartySessionService);
    private readonly eventLog = inject(MpEventLogService);
    private readonly build = inject(BuildVersionService);
    private readonly floorSync = inject(FloorSyncService);
    private readonly worldAvailability = inject(WorldAvailabilityService);

    /**
     * The summary now. The ICE routes are read from the party's links, so
     * this awaits, unless the caller already read them (`diagnostics`). The
     * connection attempts are read in or out of a party: a join that failed
     * or ended is the report most worth having.
     */
    async summary(diagnostics?: PartyConnectionDiagnostics | null): Promise<IssueReportSummary> {
        let links: PartyConnectionDiagnostics | null = diagnostics ?? null;
        if (diagnostics === undefined) {
            try {
                links = await this.session.connectionDiagnostics();
            } catch {
                // The routes are one field of many: report without them.
            }
        }
        const { location, floor } = this.session.localWhereabouts();
        return buildIssueReportSummary({
            build: this.build.version(),
            inParty: this.session.isActive(),
            connectedPeers: this.session.peers().length,
            inWorld: this.session.inWorld(),
            location,
            floor,
            log: this.eventLog.summary(),
            diagnostics: links,
            alias: peerId => this.eventLog.alias(peerId),
            attempts: links?.attempts ?? this.storedAttempts(),
            // Read wherever we are; the summary keeps them only on a floor.
            intentDelivery: this.floorSync.intentDeliveryStats(),
            turnClock: this.turnClock(),
            world: {
                state: this.session.worldState(),
                transitions: this.session.worldTransitions(),
                unavailable: this.worldAvailability.cause(),
            },
        });
    }

    /** The event log's own copy, when the live read failed. */
    private storedAttempts(): JoinAttemptDiagnostics[] {
        try {
            return this.eventLog.attemptSnapshots();
        } catch {
            return [];
        }
    }

    /**
     * The co-op turn clock: the floor's round, the players it waits on, and
     * how long the longest-waiting clock has run (each clock is its deadline,
     * `coopTurnTimeoutMs` after its turn began). Null off a floor.
     */
    private turnClock(): IssueReportTurnClock | null {
        const game = this.floorSync.roundDiagnostics();
        if (!game) return null;
        const deadlines = [...this.floorSync.turnClocks().values()];
        const started = deadlines.length > 0 ? Math.min(...deadlines) - BALANCE.coopTurnTimeoutMs : null;
        return {
            round: game.round,
            waitingOn: game.turn.waitingOn.length,
            waitedMs: started === null ? 0 : Math.max(0, Date.now() - started),
        };
    }
}
