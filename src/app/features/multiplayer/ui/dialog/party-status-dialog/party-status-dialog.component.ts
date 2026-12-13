import { statusNameKey } from '../../../../../shared/lib/status/status-name-key';
import { ChangeDetectionStrategy, Component, computed, effect, inject, signal, untracked } from '@angular/core';
import { DIALOG_DATA } from '@angular/cdk/dialog';
import { DOCUMENT } from '@angular/common';
import { TranslationService } from '@singularity/ngx-utils';
import { DialogService } from '../../../../../core/services/dialog/dialog.service';
import { PartySessionService } from '../../../services/party-session.service';
import { FloorSyncService } from '../../../services/floor-sync.service';
import { MpEventLogService } from '../../../services/mp-event-log.service';
import { IssueSummaryService } from '../../../services/issue-summary.service';
import type { LinkDegradedKind } from '../../../lib/link-health';
import type { FloorRoundDiagnostics } from '../../../lib/connection-diagnostics';
import { PmdDialogFrameComponent } from '../../../../../shared/components/dialog/pmd-dialog-frame/pmd-dialog-frame.component';
import { RankBadgeComponent } from '../../../../../shared/components/rank-badge/rank-badge.component';
import { RegisteredSealComponent } from '../../../../../shared/components/registered-seal/registered-seal.component';
import { rankBadgeView } from '../../../../../shared/config/rank.config';
import { locationLabelFor, locationRegionIcon } from '../../../lib/location-label';
import { RegionIconComponent } from '../../../../../shared/components/region-icon/region-icon.component';
import { STATUS_META } from '../../../../dungeon/lib/turn-system/status-engine';
import { PortraitLoaderService } from '../../../../../shared/lib/portraits/portrait-loader.service';
import { portraitOf, speciesPortrait } from '../../../../../shared/lib/portraits/species-portrait';
import { SpeciesArtCache } from '../../../../../shared/components/species-art-note/species-art-cache';
import {
    buildPartyStatusRows,
    type PartyStatusRow,
    type PeerConnectionView,
} from '../../../lib/party-status';
import { REPORT_RECENT_EVENTS, formatConnectionReport } from './party-connection-report';
import { PartyDiagnosticsPanelComponent } from './party-diagnostics-panel.component';
import { openIssueReport } from '../../../../../core/dialogs/issue-report.dialog';
import { LibGameButtonDirective, copyText } from '@singularity/ngx-ui';

/**
 * Each connection state's full sentence and its glyph. Static keys so
 * `validate:story-keys` can see them; the glyph is decoration — the words
 * carry the state, so nothing here is told by colour alone (WCAG 1.4.1).
 * `poor` is also painted `--pmd-warn`, on top of its word, never instead.
 */
export const CONNECTION_TEXT: Record<PeerConnectionView['state'], { key: string; glyph: string }> = {
    connected: { key: 'story.party.status.conn.connected', glyph: '●' },
    poor: { key: 'story.party.status.conn.poor', glyph: '▲' },
    measuring: { key: 'story.party.status.conn.measuring', glyph: '◌' },
    unavailable: { key: 'story.party.status.conn.unavailable', glyph: '?' },
    stale: { key: 'story.party.status.conn.stale', glyph: '⌛' },
    disconnected: { key: 'story.party.status.conn.disconnected', glyph: '✕' },
};

/** The compact form the HUD rail shows beside a teammate's name. */
export const CONNECTION_CHIP_KEY: Record<PeerConnectionView['state'], string> = {
    connected: 'story.party.status.chip.connected',
    poor: 'story.party.status.chip.poor',
    measuring: 'story.party.status.chip.measuring',
    unavailable: 'story.party.status.chip.unavailable',
    stale: 'story.party.status.chip.stale',
    disconnected: 'story.party.status.chip.disconnected',
};

/**
 * The Co-op panel's one-line hint while a link is degraded (owner
 * 2026-12-02), by cause. A link relayed to its TURN server over TCP or TLS
 * names the likely culprit before any other cause, since that is what the
 * player can change. Static keys so `validate:story-keys` can see them.
 */
export const LINK_HINT_KEY: Record<LinkDegradedKind | 'tcp', string> = {
    tcp: 'story.party.status.health.tcp',
    ping: 'story.party.status.health.ping',
    buffer: 'story.party.status.health.buffer',
    rejoins: 'story.party.status.health.rejoins',
    hash: 'story.party.status.health.hash',
};

/** Keeps each open screen's heading ids unique. */
let nextDialogId = 0;

/**
 * The co-op party status screen: every member's portrait, identity, level,
 * HP and status conditions, and the MEASURED round trip to each of them —
 * read-only, from what presence already carries. A held item is not on the
 * wire (presence has no field for it), so the screen does not pretend to
 * know one; adding it is a protocol change.
 *
 * Players see it as **Reports & Connection** (owner 2026-12-02; "Co-op
 * Party" before): its title, its accessible name and the town menu's row
 * and the Play Together button that open it, because outside a party it is
 * the Connection diagnostics and Send a report.
 *
 * Reachable from the town Tab menu, the dungeon ground menu, the dungeon
 * party rail and the Play Together dialog — one opener (`openPartyStatus`)
 * for all four, like the Status panel's.
 *
 * Every number is labelled for what it is. A ping is a round trip this
 * device timed (`rttProbe` → `rttReply`), never a guessed one-way latency;
 * "measuring", "ping unavailable", "stale" and "disconnected" are words, so
 * none of them can be mistaken for 0 ms. HP from a teammate we have not heard
 * from lately says "last known" rather than passing an old number off as
 * live. The rows are a list of headed cards: a screen reader can jump member
 * to member by heading, and the only live region is the head count — per-ping
 * updates are left out of it on purpose, or it would talk every five seconds.
 * On a dungeon floor the member whose game referees it wears a crown and
 * the word "Host" (doc 51 §5), read from `FloorSyncService.hostId`. In town
 * nobody does: the town is a full mesh, and crowning whoever created the
 * party would teach a host that does not exist there.
 * Behind the members list sits the connection diagnostics view
 * (`PartyDiagnosticsPanelComponent`), reachable from the footer in or out of
 * a party, because a join that failed or ended is when it is wanted. The
 * Copy connection report beside it is the teammate-facing one and names the
 * team; the diagnostics copy and Send a report carry neither names nor the
 * room identifier.
 * The frame supplies the dialog role, focus trap and scroll owner;
 * `DialogService` supplies the gamepad, so keyboard, pad and touch all reach
 * the footer controls.
 */
@Component({
    selector: 'app-party-status-dialog',
    standalone: true,
    changeDetection: ChangeDetectionStrategy.OnPush,
    imports: [
        LibGameButtonDirective,
        PmdDialogFrameComponent,
        RankBadgeComponent,
        RegisteredSealComponent,
        PartyDiagnosticsPanelComponent,
        RegionIconComponent,
    ],
    template: `
        <app-pmd-dialog-frame
            [label]="t('story.party.status.aria')"
            [title]="t('story.party.status.title')"
            [subtitle]="subtitle()">
            <div class="content">
                @if (view() === 'diagnostics') {
                <app-party-diagnostics-panel />
                } @else if (!session.isActive()) {
                <p class="notice">{{ t('story.party.status.solo') }}</p>
                } @else {
                <p class="count" role="status">
                    {{ t('story.party.status.count', { count: presentCount() }) }}
                </p>
                @if (linkHintKey(); as hintKey) {
                <!-- A degraded link says so in one plain line, with the
                     report beside it (owner 2026-12-02). -->
                <div class="link-hint">
                    <p class="hint-text" role="status">{{ t(hintKey) }}</p>
                    <button type="button" libGameBtn variant="secondary" class="hint-report" (click)="openIssueReport()">
                        {{ t('story.issueReport.open') }}
                    </button>
                </div>
                }
                <ul class="members" [attr.aria-label]="t('story.party.status.list')">
                    @for (row of rows(); track row.peerId) {
                    <!-- Each row is named by its heading, so a screen reader
                         moving item to item hears who it is first -->
                    <li
                        class="member"
                        [attr.aria-labelledby]="idBase + '-' + $index"
                        [class.self]="row.isSelf"
                        [class.gone]="row.connection?.state === 'disconnected'">
                        <!-- The species is in the words below; this is its picture -->
                        <span class="portrait" aria-hidden="true">
                            @if (art.url(row.portrait); as url) {
                            <img class="art" [src]="url" alt="" />
                            } @else {
                            <span class="placeholder">?</span>
                            }
                        </span>
                        <div class="body">
                            <h3 class="name-line" [id]="idBase + '-' + $index">
                                <app-rank-badge [rank]="rankBadge(row)" />
                                <span class="name">{{ row.name }}</span>
                                @if (row.isSelf) {
                                <span class="you">{{ t('story.party.status.you') }}</span>
                                }
                                @if (row.isHost) {
                                <!-- The word is the label; the crown is its picture -->
                                <span class="host"
                                    ><span class="crown" aria-hidden="true">👑</span>
                                    {{ t('story.party.status.host') }}</span
                                >
                                }
                            </h3>
                            <p class="detail">
                                @if (regionIcon(row); as icon) {
                                <!-- Decorative: the line beside it names the place (R4) -->
                                <app-region-icon class="where-icon" [region]="icon" [size]="16" />
                                }
                                <span class="where">{{ identityLine(row) }}</span>
                                <app-registered-seal class="seal" [registered]="row.registered" />
                            </p>
                            <div class="hp-row">
                                <span class="hp-text">{{ hpText(row) }}</span>
                                @if (row.maxHp > 0) {
                                <!-- The words beside it carry the numbers; the
                                     bar is a picture of them -->
                                <span class="hp-bar" aria-hidden="true">
                                    <span
                                        class="hp-fill"
                                        [class.low]="row.hp / row.maxHp <= 0.25"
                                        [class.stale]="row.hpFreshness === 'stale'"
                                        [style.width.%]="(row.hp / row.maxHp) * 100"></span>
                                </span>
                                }
                            </div>
                            <p class="conditions">{{ conditionsText(row) }}</p>
                            <p class="link" [attr.data-state]="row.connection?.state ?? 'self'">
                                <span class="glyph" aria-hidden="true">{{ connectionGlyph(row) }}</span>
                                {{ connectionText(row) }}
                            </p>
                        </div>
                    </li>
                    }
                </ul>
                @if (meshGaps().length > 0) {
                <!-- A member a teammate reaches and this device does not
                     (party-mesh.ts): listed apart, never as a member we hold -->
                <h3 class="gaps-heading" [id]="idBase + '-gaps'">{{ t('story.party.status.mesh.heading') }}</h3>
                <ul class="members gaps" [attr.aria-labelledby]="idBase + '-gaps'">
                    @for (gap of meshGaps(); track gap.peerId) {
                    <li class="member gone unlinked" [attr.aria-labelledby]="idBase + '-gap-' + $index">
                        <span class="portrait" aria-hidden="true">
                            @if (art.url(gap.portrait); as url) {
                            <img class="art" [src]="url" alt="" />
                            } @else {
                            <span class="placeholder">?</span>
                            }
                        </span>
                        <div class="body">
                            <h4 class="name-line" [id]="idBase + '-gap-' + $index">
                                <span class="name">{{ gap.name }}</span>
                            </h4>
                            <p class="detail">{{ gap.species }}</p>
                            <p class="link" data-state="unlinked">
                                <span class="glyph" aria-hidden="true">⇢</span>
                                {{ gap.line }}
                            </p>
                        </div>
                    </li>
                    }
                </ul>
                }
                <p class="note">{{ t('story.party.status.note') }}</p>
                @if (floorSync.hostId()) {
                <p class="note host-note">{{ t('story.party.status.host-note') }}</p>
                }
                @if (reportStatusKey(); as statusKey) {
                <p
                    class="report-status"
                    [attr.role]="reportStatus() === 'fallback' || reportStatus() === 'unavailable' ? 'alert' : 'status'">
                    {{ t(statusKey) }}
                </p>
                }
                @if (reportStatus() === 'fallback' && reportText()) {
                <div class="report-fallback">
                    <label for="party-connection-report">{{ t('story.party.status.report.fallback-label') }}</label>
                    <textarea
                        #reportField
                        id="party-connection-report"
                        rows="8"
                        readonly
                        spellcheck="false"
                        [value]="reportText()"></textarea>
                    <button type="button" libGameBtn variant="secondary" class="select-report" (click)="reportField.select()">
                        {{ t('story.party.status.report.select') }}
                    </button>
                </div>
                }
                }
            </div>

            <div class="actions" pmdDialogFooter>
                <!-- Offered in or out of a party: a join that failed or
                     ended is exactly when the diagnostics are wanted. The
                     button stays put while its words change, so focus does. -->
                <button type="button" libGameBtn variant="secondary" class="diagnostics-toggle" (click)="toggleView()">
                    {{ t(view() === 'diagnostics' ? 'story.party.status.diag.back' : 'story.party.status.diag.open') }}
                </button>
                @if (session.isActive() && view() === 'members') {
                <button
                    type="button"
                    libGameBtn variant="secondary" class="copy-report"
                    [disabled]="reportStatus() === 'preparing'"
                    (click)="copyConnectionReport()">
                    {{ t(reportStatus() === 'preparing' ? 'story.party.status.report.preparing' : 'story.party.status.report.copy') }}
                </button>
                }
                <!-- The anonymised report that goes to us (doc 51 §6); the
                     copy beside it names the team, for the player's own use. -->
                <button type="button" libGameBtn variant="secondary" class="issue-report" (click)="openIssueReport()">
                    {{ t('story.issueReport.open') }}
                </button>
            </div>
        </app-pmd-dialog-frame>
    `,
    styles: [
        `
            /* Screen space (a CDK pane): real px, --ui-font-scale is 1, and
               the pane zoom does the magnifying. The explicit line-height is
               the pane rule (CLAUDE.md, "Line boxes in screen space"). */
            app-pmd-dialog-frame {
                width: 440px;
                line-height: 1.35;
            }

            .content {
                display: flex;
                flex-direction: column;
                gap: 8px;
            }

            .notice,
            .count,
            .gaps-heading,
            .note,
            .hint-text {
                margin: 0;
                font-size: 12px;
            }

            .note {
                font-size: max(var(--ui-text-floor, 0px), 11px);
                opacity: 0.75;
            }

            .report-status {
                margin: 0;
                font-size: 12px;
            }

            .link-hint {
                display: flex;
                flex-wrap: wrap;
                align-items: center;
                justify-content: space-between;
                gap: 8px;
            }

            .hint-text {
                flex: 1 1 200px;
                color: var(--pmd-warn);
            }

            .report-fallback {
                display: flex;
                flex-direction: column;
                gap: 6px;
                font-size: 12px;
            }

            .report-fallback textarea {
                box-sizing: border-box;
                width: 100%;
                max-height: calc(26vh * var(--ui-dialog-zoom-inv));
                min-height: 120px;
                resize: vertical;
                color: inherit;
                background: rgba(0, 0, 0, 0.45);
                border: 1px solid rgba(255, 255, 255, 0.5);
                font: inherit;
                line-height: 1.35;
            }

            .actions {
                display: flex;
                flex-wrap: wrap;
                justify-content: flex-end;
                gap: 8px;
                margin-top: 8px;
            }

            .members {
                list-style: none;
                margin: 0;
                padding: 0;
                display: flex;
                flex-direction: column;
                gap: 6px;
            }

            .member {
                background: rgba(255, 255, 255, 0.06);
                border: 1px solid rgba(255, 255, 255, 0.25);
                border-radius: 4px;
                padding: 6px 8px;
                display: flex;
                align-items: flex-start;
                gap: 8px;
            }

            .portrait {
                flex: none;
                display: flex;
                align-items: center;
                justify-content: center;
                box-sizing: border-box;
                width: 40px;
                height: 40px;
                border: 1px solid rgba(255, 255, 255, 0.25);
                border-radius: 4px;
                background: rgba(0, 0, 0, 0.25);
                overflow: hidden;
            }

            .portrait .art {
                width: 100%;
                height: 100%;
                image-rendering: pixelated;
            }

            .portrait .placeholder {
                font-size: 16px;
                line-height: 1;
                opacity: 0.6;
            }

            /* A departed member's picture fades with the rest of the card's
               cues; the word "Disconnected" is still what says so */
            .member.gone .portrait {
                opacity: 0.5;
            }

            .body {
                flex: 1;
                min-width: 0;
                display: flex;
                flex-direction: column;
                gap: 3px;
            }

            .member.self {
                border-color: var(--pmd-info);
            }

            /* A second, non-colour cue for a gone member: the dashed edge.
               The words "Disconnected" and "last known" are the first. */
            .member.gone {
                border-style: dashed;
            }

            /* Sized with .count above; a heading, so its weight is reset */
            .gaps-heading {
                margin-top: 4px;
                font-weight: normal;
            }

            .name-line {
                margin: 0;
                display: flex;
                align-items: center;
                gap: 4px;
                font-size: 13px;
                font-weight: normal;
                color: var(--pmd-gold-bright);
            }

            .you {
                font-size: max(var(--ui-text-floor, 0px), 11px);
                color: white;
                opacity: 0.8;
            }

            .host {
                font-size: max(var(--ui-text-floor, 0px), 11px);
                color: white;
            }

            /* The word carries "poor"; the warn colour only repeats it */
            .link[data-state='poor'] {
                color: var(--pmd-warn);
            }

            .detail,
            .conditions,
            .link {
                margin: 0;
                font-size: max(var(--ui-text-floor, 0px), 11px);
            }

            .detail .seal {
                margin-left: 4px;
            }

            .detail .where-icon {
                margin-right: 4px;
                vertical-align: -3px;
            }

            .hp-row {
                display: flex;
                align-items: center;
                gap: 8px;
                font-size: 12px;
            }

            .hp-text {
                flex: none;
            }

            .hp-bar {
                flex: 1;
                height: 6px;
                background: rgba(255, 255, 255, 0.15);
                border-radius: 2px;
                overflow: hidden;
            }

            .hp-fill {
                display: block;
                height: 100%;
                background: #4caf50;
            }

            .hp-fill.low {
                background: #f44336;
            }

            .hp-fill.stale {
                opacity: 0.45;
            }

            .glyph {
                display: inline-block;
                width: 1.2em;
                text-align: center;
            }
        `,
    ],
})
export class PartyStatusDialogComponent {
    /**
     * Online only (co-op parties pair over public signaling relays): in the
     * community build `DialogService.open` shows the "not available in this
     * build" notice instead (`OnlineOnlyDialog`).
     */
    static readonly onlineOnly = { titleKey: 'story.party.status.title' } as const;

    private readonly trans = inject(TranslationService);
    protected readonly session = inject(PartySessionService);
    protected readonly floorSync = inject(FloorSyncService);
    private readonly dialogs = inject(DialogService);
    private readonly data = inject<PartyStatusData | null>(DIALOG_DATA, { optional: true });
    private readonly eventLog = inject(MpEventLogService);
    private readonly summaries = inject(IssueSummaryService);
    private readonly document = inject(DOCUMENT);
    /** Prefix for the row heading ids each `<li>` is labelled by. */
    protected readonly idBase = `party-status-${nextDialogId++}`;
    /**
     * Each row's portrait by species AND coat (a shiny leader shows its
     * shiny face); a missing one keeps the "?" placeholder. The cache asks
     * each subject once, so the ping tick does not re-ask.
     */
    protected readonly art = new SpeciesArtCache(inject(PortraitLoaderService));
    /** The members list, or the connection diagnostics behind it. */
    protected readonly view = signal<PartyStatusView>(this.data?.view ?? 'members');
    protected readonly reportText = signal('');
    protected readonly reportStatus = signal<'idle' | 'preparing' | 'copied' | 'fallback' | 'unavailable'>('idle');
    protected readonly reportStatusKey = computed(() => {
        switch (this.reportStatus()) {
            case 'preparing':
                return 'story.party.status.report.status-preparing';
            case 'copied':
                return 'story.party.status.report.status-copied';
            case 'fallback':
                return 'story.party.status.report.status-fallback';
            case 'unavailable':
                return 'story.party.status.report.status-unavailable';
            default:
                return null;
        }
    });

    /**
     * Rebuilt on any presence, membership or link change, and on the
     * session's ping tick — which is what moves a row to "stale" when
     * nothing arrives at all.
     */
    protected readonly rows = computed(() => {
        this.session.statusClock();
        return buildPartyStatusRows({
            self: this.session.localPresence(),
            peers: this.session.peers(),
            departed: this.session.departedPeers(),
            connectionFor: peerId => this.session.connectionFor(peerId),
            now: Date.now(),
            floorHostId: this.floorSync.hostId(),
            // Each row's own coat, in the forme its body is in now (`face`).
        }).map(row => ({ ...row, portrait: portraitOf({ species: row.face, shiny: row.shiny }) }));
    });

    /**
     * The degraded-link hint's key, or null while every link is fine. Read
     * on the session's ping tick, like the rows; reading it sends nothing.
     */
    protected readonly linkHintKey = computed(() => {
        this.session.statusClock();
        if (!this.session.isActive()) return null;
        const hint = this.eventLog.linkHint();
        if (hint.kinds.length === 0) return null;
        return LINK_HINT_KEY[hint.relayedOverTcp ? 'tcp' : hint.kinds[0]];
    });

    /**
     * Party members a teammate reaches and this device does not, each with
     * the line that says through whom and whether it is still retrying. One
     * already on the list above (a teammate gone quiet) is not repeated.
     */
    protected readonly meshGaps = computed(() => {
        this.session.statusClock();
        const present = new Map(this.session.peers().map(peer => [peer.peerId, peer.name]));
        return this.session.meshGaps()
            .filter(gap => !present.has(gap.peerId))
            .map(gap => {
                const via = gap.via.map(id => present.get(id) || this.t('story.party.status.mesh.someone')).join(', ');
                const key = this.session.meshGapGaveUp(gap.peerId) ? 'story.party.status.mesh.gave-up' : 'story.party.status.mesh.line';
                return {
                    peerId: gap.peerId,
                    name: gap.name || this.t('story.party.status.mesh.someone'),
                    species: gap.species,
                    // The mesh report names the member's species only (`MeshGap`):
                    // no coat travels with it, so this is the species' own face.
                    portrait: speciesPortrait(gap.species),
                    line: this.t(key, { via }),
                };
            });
    });

    /** Us plus everyone still connected — the departed are not counted. */
    protected readonly presentCount = computed(() => this.session.peers().length + 1);

    protected readonly subtitle = computed(() => {
        const code = this.session.shareCode();
        return code ? this.t('story.party.status.code', { code }) : '';
    });

    constructor() {
        // One portrait per member as they appear: a teammate who joins
        // while the screen is open gets theirs too.
        effect(() => {
            const subjects = [...this.rows(), ...this.meshGaps()].map(row => row.portrait);
            untracked(() => void this.art.load(subjects));
        });
    }

    protected t(key: string, params?: object): string {
        return String(this.trans.instant(key, params));
    }

    protected rankBadge(row: PartyStatusRow) {
        return rankBadgeView(row.rankTier, row.badge);
    }

    /** The region icon beside the location line (doc 69 R4), or null in town. */
    protected regionIcon(row: PartyStatusRow) {
        return locationRegionIcon(row);
    }

    /** "Pikachu · Lv 12 · Tiny Woods B3F" (plus "in a scene" while one is playing). */
    protected identityLine(row: PartyStatusRow): string {
        const parts = [row.species];
        if (row.level !== null) parts.push(this.t('story.party.status.level', { level: row.level }));
        parts.push(locationLabelFor(row, (key, params) => this.t(key, params)));
        if (row.inCutscene) parts.push(this.t('story.party.in-scene'));
        return parts.join(' · ');
    }

    protected hpText(row: PartyStatusRow): string {
        if (row.hpFreshness === 'unknown') return this.t('story.party.status.hp-unknown');
        return this.t(row.hpFreshness === 'stale' ? 'story.party.status.hp-stale' : 'story.party.hp', {
            hp: row.hp,
            max: row.maxHp,
        });
    }

    /** Glyphs come from the status registry; names from `dungeon.status.name.*`. */
    protected conditionsText(row: PartyStatusRow): string {
        if (row.statuses.length === 0) return this.t('story.party.status.conditions-none');
        const list = row.statuses
            .map(type => `${STATUS_META[type].glyph} ${this.t(statusNameKey(type))}`)
            .join(', ');
        return this.t('story.party.status.conditions', { list });
    }

    protected connectionGlyph(row: PartyStatusRow): string {
        return row.connection ? CONNECTION_TEXT[row.connection.state].glyph : '★';
    }

    protected connectionText(row: PartyStatusRow): string {
        if (!row.connection) return this.t('story.party.status.conn.self');
        return this.t(CONNECTION_TEXT[row.connection.state].key, { ms: row.connection.rttMs ?? 0 });
    }

    /** Collect and copy diagnostics only after the player activates this control. */
    protected async copyConnectionReport(): Promise<void> {
        if (!this.session.isActive() || this.reportStatus() === 'preparing') return;
        this.reportText.set('');
        this.reportStatus.set('preparing');
        try {
            const links = await this.session.connectionDiagnostics();
            // The link health numbers and the party's report tag, from the
            // same anonymised summary Send a report carries.
            const health = await this.summaries.summary(links).catch(() => undefined);
            const diagnostics = {
                ...links,
                // The game half (owner playtest 2026-10-06): the report used
                // to carry transport facts only, and the fault was game state.
                game: this.aliasedRoundDiagnostics(),
                recentEvents: this.eventLog.snapshot().slice(-REPORT_RECENT_EVENTS),
            };
            const members = this.session.peers().map(({ peerId, name, species }) => ({ peerId, name, species }));
            const report = formatConnectionReport(diagnostics, members, (key, params) => this.t(key, params), health);
            this.reportText.set(report);

            // copyText, not libCopy: the text exists only once the press has
            // collected it, and the directive copies what it holds AT the press.
            if (await copyText(report, this.document)) {
                this.reportText.set('');
                this.reportStatus.set('copied');
            } else {
                this.reportStatus.set('fallback');
            }
        } catch {
            this.reportStatus.set('unavailable');
        }
    }

    /** The floor's round state with every peer id swapped for its event-log alias. */
    private aliasedRoundDiagnostics(): FloorRoundDiagnostics | null {
        const game = this.floorSync.roundDiagnostics();
        if (!game) return null;
        const alias = (peerId: string) => this.eventLog.alias(peerId);
        return {
            ...game,
            hostId: game.hostId === null ? null : alias(game.hostId),
            turn: { ...game.turn, waitingOn: game.turn.waitingOn.map(alias) },
        };
    }

    protected toggleView(): void {
        this.view.update(view => (view === 'diagnostics' ? 'members' : 'diagnostics'));
    }

    protected openIssueReport(): void {
        openIssueReport(this.dialogs);
    }
}

export type PartyStatusView = 'members' | 'diagnostics';

export interface PartyStatusData {
    /** Which view opens first; the members list unless asked otherwise. */
    view?: PartyStatusView;
}

/**
 * The one way in. Four entry points open this screen — the town Tab menu,
 * the dungeon ground menu, the dungeon party rail and Play Together (which
 * opens it on the diagnostics after a join that failed or ended).
 */
export function openPartyStatus(dialogService: DialogService, data?: PartyStatusData): void {
    if (data) dialogService.open<PartyStatusDialogComponent, PartyStatusData>(PartyStatusDialogComponent, { data });
    else dialogService.open(PartyStatusDialogComponent);
}
