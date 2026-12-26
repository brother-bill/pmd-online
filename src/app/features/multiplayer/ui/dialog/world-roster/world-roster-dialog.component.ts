import { ChangeDetectionStrategy, Component, computed, inject } from '@angular/core';
import { DIALOG_DATA } from '@angular/cdk/dialog';
import { TranslationService } from '@singularity/ngx-utils';
import type { DialogService } from '../../../../../core/services/dialog/dialog.service';
import { PartySessionService } from '../../../services/party-session.service';
import { ChatService } from '../../../services/chat.service';
import { CrashReportService } from '../../../../../core/services/crash-report/crash-report.service';
import {
    PARTY_INVITE_OUTCOME_KEYS,
    PartyInviteService,
    type PartyInviteOutcome,
} from '../../../services/party-invite.service';
import { PmdDialogFrameComponent } from '../../../../../shared/components/dialog/pmd-dialog-frame/pmd-dialog-frame.component';
import { ZosmaRowComponent } from '../../../../restaurant/ui/dialog/zosma-row/zosma-row.component';
import { getRegion } from '../../../../../shared/config/regions/regions.config';
import { buildWorldRosterRows, worldRoomLabelKey, type WorldRosterPresence, type WorldRosterRow } from './world-roster-rows';
import { LibGameButtonDirective } from '@singularity/ngx-ui';

/**
 * The world roster (doc 50 §7a.2, §10.3, §13 `roster`): everyone in this
 * world, in any room or away: our own party by team name, everyone else by
 * pseudonym (owner, 2026-12-04).
 *
 * Each row says where they are — a town room, "away — Tiny Woods", "away
 * (Friend Area)" or a region for a known zone, or "at home" — with their party tag (colour AND a shape and letter, never colour
 * alone), "Staff" for a player wearing the owner-granted `helper` badge (#5812), "Your party" for our own party (through `wid`, so a tag collision
 * cannot make a stranger look like a teammate), and a Mute & hide toggle on
 * every stranger. Muting reuses the chat mute list, keyed on the name we see,
 * and the town hides a muted pseudonym's ghost too. Every stranger who is
 * not muted also has Invite, and the answer (joined, declined, busy, party
 * full, no answer) is read out on their row.
 *
 * It is one list that keyboard, pad and touch all reach: every control is a
 * native button in the dialog frame, which supplies the focus trap, and
 * `DialogService` drives it from a pad. That is why it was made the entry
 * point for acting on another player (§7a.2); the walk-up player card on a
 * stranger's ghost offers the same Invite and Mute & hide since #6461.
 *
 * The Zosma row heads it, so the roster is also where you join or leave.
 */
@Component({
    selector: 'app-world-roster-dialog',
    standalone: true,
    changeDetection: ChangeDetectionStrategy.OnPush,
    imports: [LibGameButtonDirective, PmdDialogFrameComponent, ZosmaRowComponent],
    template: `
        <app-pmd-dialog-frame [label]="t('story.zosma.roster.title')">
            <h2 class="title" pmdDialogHeader>{{ t('story.zosma.roster.title') }}</h2>
            <div class="content">
                <app-zosma-row [rosterButton]="false" />
                @if (session.inWorld()) {
                <p class="count" role="status">{{ t('story.zosma.roster.count', { count: rows().length }) }}</p>
                <ul class="rows" [attr.aria-label]="t('story.zosma.roster.list')">
                    @for (row of rows(); track row.id) {
                    <li class="row" [class.self]="row.isSelf" [class.party]="row.yourParty" [class.muted]="row.muted">
                        <div class="who">
                            <span class="name">{{ row.name }}</span>
                            @if (row.tag; as tag) {
                            <!-- The words carry the tag; the coloured shape is decoration. -->
                            <span class="tag">
                                <span class="tag-shape" aria-hidden="true" [style.color]="tag.colour">{{ tag.shape }}</span>
                                {{ t('story.zosma.roster.tag', { letter: tag.letter }) }}
                            </span>
                            }
                            @if (row.helper) {
                            <!-- The opt-in Helper badge (#5812), in words. -->
                            <span class="helper">{{ t('story.zosma.roster.helper') }}</span>
                            }
                            @if (row.isSelf) {
                            <span class="marker">{{ t('story.zosma.roster.you') }}</span>
                            } @else if (row.yourParty) {
                            <span class="marker">{{ t('story.zosma.roster.your-party') }}</span>
                            }
                            @if (row.muted) {
                            <span class="marker">{{ t('story.zosma.roster.muted') }}</span>
                            }
                        </div>
                        @if (row.displayName; as shown) {
                        <!-- A party-mate's row is their team name; the name Zosma knows them by goes under it. -->
                        <p class="display-name">{{ t('story.zosma.roster.display-name', { name: shown }) }}</p>
                        }
                        <p class="where">{{ whereText(row) }}</p>
                        <div class="row-actions">
                            @if (row.canMute) {
                            <button
                                type="button"
                                libGameBtn variant="secondary" class="mute"
                                [attr.aria-pressed]="row.muted"
                                [attr.aria-label]="t('story.zosma.roster.mute-aria', { name: row.alias })"
                                (click)="toggleMute(row)">
                                {{ t('story.zosma.roster.mute') }}
                            </button>
                            }
                            @if (row.canInvite) {
                            <!-- aria-disabled, not disabled, while an invite is out: a
                                 disabled button would drop the pad's focus. The service
                                 ignores the second press. -->
                            <button
                                type="button"
                                libGameBtn variant="secondary" class="invite"
                                [attr.aria-disabled]="outcomeOf(row) === 'pending'"
                                [attr.aria-label]="t('story.zosma.invite.button-aria', { name: row.alias })"
                                (click)="invite(row)">
                                {{ t('story.zosma.invite.button') }}
                            </button>
                            }
                        </div>
                        @if (outcomeOf(row); as outcome) {
                        <p class="invite-status" role="status">{{ t(outcomeKeys[outcome], { name: row.name }) }}</p>
                        }
                    </li>
                    }
                </ul>
                @if (onlyYou()) {
                <!-- Only you: say who shows up here, and how to play with a friend
                     (owner 2026-12-02: players took the game-wide count for this list). -->
                <p class="notice only-you">{{ t('story.zosma.roster.only-you') }}</p>
                }
                } @else {
                <p class="notice">{{ t('story.zosma.roster.not-in') }}</p>
                }
            </div>
        </app-pmd-dialog-frame>
    `,
    styles: [
        `
            /* Screen space (a CDK pane): real px, --ui-font-scale is 1, and
               an explicit line-height for the body text (the heading's comes
               from styles.scss, never from here). */
            app-pmd-dialog-frame {
                width: 440px;
            }

            .content {
                display: flex;
                flex-direction: column;
                gap: 8px;
                line-height: 1.35;
            }

            .count,
            .notice {
                margin: 0;
                font-size: 12px;
            }

            .rows {
                list-style: none;
                margin: 0;
                padding: 0;
                display: flex;
                flex-direction: column;
                gap: 6px;
            }

            .row {
                display: flex;
                flex-direction: column;
                gap: 3px;
                padding: 6px 8px;
                background: rgba(255, 255, 255, 0.06);
                border: 1px solid rgba(255, 255, 255, 0.25);
                border-radius: 4px;
            }

            .row.self,
            .row.party {
                border-color: var(--pmd-info);
            }

            /* A second, non-colour cue for a muted row: the dashed edge. The
               word "Muted" is the first. */
            .row.muted {
                border-style: dashed;
            }

            .who {
                display: flex;
                flex-wrap: wrap;
                align-items: center;
                gap: 6px;
                font-size: 13px;
            }

            .name {
                color: var(--pmd-gold-bright);
            }

            .tag {
                display: inline-flex;
                align-items: center;
                gap: 2px;
                padding: 0 4px;
                border: 1px solid rgba(255, 255, 255, 0.4);
                border-radius: 3px;
                font-size: max(var(--ui-text-floor, 0px), 11px);
            }

            .marker {
                font-size: max(var(--ui-text-floor, 0px), 11px);
                opacity: 0.85;
            }

            /* The Helper badge: the tag's pill, in the info accent. */
            .helper {
                padding: 0 4px;
                border: 1px solid var(--pmd-info);
                border-radius: 3px;
                color: var(--pmd-info);
                font-size: max(var(--ui-text-floor, 0px), 11px);
            }

            .display-name,
            .where {
                margin: 0;
                font-size: max(var(--ui-text-floor, 0px), 11px);
            }

            .invite-status {
                margin: 0;
                font-size: max(var(--ui-text-floor, 0px), 11px);
                color: var(--pmd-info);
            }

            .row-actions {
                display: flex;
                flex-wrap: wrap;
                justify-content: flex-end;
                gap: 6px;
            }

            .row-actions:empty {
                display: none;
            }

            .invite[aria-disabled='true'] {
                opacity: 0.6;
            }

            .mute[aria-pressed='true'] {
                border-style: dashed;
            }
        `,
    ],
})
export class WorldRosterDialogComponent {
    /**
     * Online only (Zosma is the world relay): in the community build `DialogService.open`
     * shows the "not available in this build" notice instead
     * (`OnlineOnlyDialog`).
     */
    static readonly onlineOnly = { titleKey: 'story.zosma.roster.title' } as const;

    private readonly trans = inject(TranslationService);
    private readonly chat = inject(ChatService);
    protected readonly session = inject(PartySessionService);
    private readonly invites = inject(PartyInviteService);
    private readonly crashReports = inject(CrashReportService);
    private readonly data = inject<WorldRosterDialogData | null>(DIALOG_DATA, { optional: true });

    /** What a row says about the invite we sent them (doc 50 §7a.2). */
    protected readonly outcomeKeys = PARTY_INVITE_OUTCOME_KEYS;

    /** Nobody in this world but you: the roster says who shows up here, and how to meet a friend. */
    protected readonly onlyYou = computed(() => this.session.worldRoster().length <= 1);

    protected readonly rows = computed(() => {
        const selfId = this.session.worldSelfId();
        const self = this.session.localPresence();
        const presence = new Map<string, WorldRosterPresence>();
        for (const peer of this.session.peers()) {
            if (peer.wid) presence.set(peer.wid, peer);
        }
        if (selfId !== null) presence.set(selfId, self);
        const rows = buildWorldRosterRows({
            roster: this.session.worldRoster(),
            selfId: this.session.worldSelfId(),
            partyWorldIds: new Set(
                this.session
                    .peers()
                    .map(peer => peer.wid ?? '')
                    .filter(wid => wid !== ''),
            ),
            isMuted: alias => this.chat.isMuted(alias),
            presenceOf: id => presence.get(id),
            translate: key => this.t(key),
        });
        // Opened from the dungeon gate's Invite (doc 69 §13 Q3): only the
        // players you can ask along, never yourself or your own party.
        return this.data?.invitableOnly ? rows.filter(row => row.canInvite) : rows;
    });

    protected t(key: string, params?: object): string {
        return String(this.trans.instant(key, params));
    }

    protected whereText(row: WorldRosterRow): string {
        switch (row.where.kind) {
            case 'room':
                return this.t(worldRoomLabelKey(row.where.room));
            case 'zone': {
                // On a region map or in a friend area: out of town, not at home.
                const region = row.where.placeKey ? getRegion(row.where.placeKey) : undefined;
                const place = region ? this.t(`${region.keyBase}.name`) : this.t('story.party.location.zone');
                return this.t('story.zosma.roster.away', { dungeon: place });
            }
            case 'away':
                return row.where.dungeonName === null
                    ? this.t('story.zosma.roster.away-somewhere')
                    : this.t('story.zosma.roster.away', { dungeon: row.where.dungeonName });
            case 'home':
                return this.t('story.zosma.roster.home');
        }
    }

    protected toggleMute(row: WorldRosterRow): void {
        if (row.canMute) this.chat.toggleMute(row.alias);
    }

    protected outcomeOf(row: WorldRosterRow): PartyInviteOutcome | null {
        return this.invites.outcomes().get(row.id) ?? null;
    }

    protected invite(row: WorldRosterRow): void {
        if (!row.canInvite) return;
        this.invites.invite(row.id).catch(this.crashReports.reportRejection('WorldRoster.invite'));
    }
}

/** What the roster can be opened with. */
export interface WorldRosterDialogData {
    /** List only the players an Invite can reach (the dungeon gate's door). */
    invitableOnly?: boolean;
}

/**
 * The ways in: the Zosma row's "Who's here" and the town Tab menu (the
 * whole roster), and the dungeon gate's Invite (`invitableOnly`).
 */
export function openWorldRoster(dialogService: DialogService, data?: WorldRosterDialogData): void {
    // Unchanged call shape without data: the hub menu's callers pin it.
    if (!data) {
        dialogService.open(WorldRosterDialogComponent);
        return;
    }
    dialogService.open<WorldRosterDialogComponent, WorldRosterDialogData>(WorldRosterDialogComponent, { data });
}
