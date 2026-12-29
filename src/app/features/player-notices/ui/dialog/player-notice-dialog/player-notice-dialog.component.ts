import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { DOCUMENT } from '@angular/common';
import { DIALOG_DATA, DialogRef } from '@angular/cdk/dialog';
import { LibGameButtonDirective } from '@singularity/ngx-ui';
import { TranslatePipe } from '@ngx-translate/core';
import type { InfractionLevel, OnlineBan, PlayerNotice } from '@singularity/pmd-contracts';
import { PmdDialogFrameComponent } from '../../../../../shared/components/dialog/pmd-dialog-frame/pmd-dialog-frame.component';
import { restrictionReason } from '../../../lib/restriction';
import { documentLocale } from '../../../../../shared/lib/util/intl-locale';

/**
 * What `PlayerNoticesHostService` hands the notice dialog.
 *
 * - `notice`: the admin's notice, or null when the dialog only explains a
 *   ban (a refused join, with no ban notice left in the standing).
 * - `ban`: the ban in force, null when there is none.
 * - `restricted`: this notice is the account restriction's (or, with no
 *   notice, the dialog only explains one): it says what is closed.
 * - `appealUrl`: where the player appeals (the Discord server), null when
 *   this deployment has none.
 * - `acknowledge`: set for a notice that must be acknowledged. The dialog
 *   cannot be dismissed then, and its one action calls this; true when
 *   api-time recorded it.
 */
export interface PlayerNoticeDialogData {
    readonly notice: PlayerNotice | null;
    readonly ban: OnlineBan | null;
    readonly restricted: boolean;
    readonly appealUrl: string | null;
    readonly acknowledge: (() => Promise<boolean>) | null;
}

/** Acknowledged (recorded by api-time), put off after a failed acknowledgment, or read and closed. */
export type PlayerNoticeDialogResult = 'acknowledged' | 'later' | 'closed';

/** The heading for each level, and for a ban with no notice. */
const HEADING_KEYS: Record<InfractionLevel, string> = {
    note: 'player_notices.notice.heading.note',
    warning: 'player_notices.notice.heading.warning',
    rollback: 'player_notices.notice.heading.rollback',
    reset: 'player_notices.notice.heading.reset',
    ban: 'player_notices.notice.heading.ban',
};

/**
 * One notice from an admin about the player's account (`PlayerNotice`): its
 * summary as the admin wrote it, what was changed in the save (each value
 * before and after), the ban's end ("permanent" when it has none) and the
 * appeal link. A restriction's says what is closed and what stays open in
 * the player's language, after the admin's reason.
 *
 * A notice that must be acknowledged is an `alertdialog` opened with
 * `disableClose` and no X: the player leaves it by acknowledging. When the
 * acknowledgment fails (offline, api-time down) it says so, offers Try
 * again, and only then "Close for now", which leaves online play closed
 * (`ONLINE_PLAY_GATE`) and brings the notice back later. Any other notice
 * closes with OK, Escape, B or the X, and is acknowledged on close by the
 * host.
 */
@Component({
    selector: 'app-player-notice-dialog',
    standalone: true,
    changeDetection: ChangeDetectionStrategy.OnPush,
    imports: [LibGameButtonDirective, PmdDialogFrameComponent, TranslatePipe],
    template: `
        <app-pmd-dialog-frame [label]="headingKey | translate">
            <h2 class="title" pmdDialogHeader>{{ headingKey | translate }}</h2>

            @if (notice; as notice) {
                <p class="sent">{{ 'player_notices.notice.sent' | translate: { date: formatDate(notice.createdAt) } }}</p>
                @if (summary) {
                    <p class="summary" id="player-notice-summary" data-testid="player-notice-summary">{{ summary }}</p>
                }
                @if (notice.changes.length > 0) {
                    <table class="changes" data-testid="player-notice-changes">
                        <caption>{{ 'player_notices.notice.changes_caption' | translate }}</caption>
                        <thead>
                            <tr>
                                <th scope="col">{{ 'player_notices.changes.what' | translate }}</th>
                                <th scope="col">{{ 'player_notices.changes.before' | translate }}</th>
                                <th scope="col">{{ 'player_notices.changes.after' | translate }}</th>
                            </tr>
                        </thead>
                        <tbody>
                            @for (change of notice.changes; track $index) {
                                <tr>
                                    <th scope="row">{{ change.label }}</th>
                                    <td>{{ change.before }}</td>
                                    <td>{{ change.after }}</td>
                                </tr>
                            }
                        </tbody>
                    </table>
                }
            }

            @if (banLineKey(); as line) {
                <p class="ban" data-testid="player-notice-ban">{{ line | translate: { date: banUntil() } }}</p>
            }

            @if (data.restricted) {
                <div id="player-notice-closed" data-testid="player-notice-closed">
                    <p class="closed">{{ 'player_notices.restriction.closed' | translate }}</p>
                    <p class="closed">{{ 'player_notices.restriction.open' | translate }}</p>
                    <p class="closed" id="player-notice-appeal-hint">{{ 'player_notices.restriction.appeal' | translate }}</p>
                </div>
            }

            @if (data.appealUrl; as appealUrl) {
                @if (!data.restricted) {
                    <p class="appeal-hint" id="player-notice-appeal-hint">{{ 'player_notices.appeal.hint' | translate }}</p>
                }
                <a libGameBtn variant="secondary" class="action appeal" data-testid="player-notice-appeal"
                    [href]="appealUrl" target="_blank" rel="noopener noreferrer"
                    aria-describedby="player-notice-appeal-hint"
                    >{{ 'player_notices.appeal.link' | translate }}<span class="sr-only"> {{ 'discordLink.newTab' | translate }}</span></a
                >
            }

            <p class="status" role="status">
                @if (failed()) {
                    {{ 'player_notices.notice.ack_failed' | translate }}
                }
            </p>

            <div class="actions" pmdDialogFooter>
                @if (data.acknowledge) {
                    @if (failed()) {
                        <button type="button" libGameBtn variant="secondary" class="action" data-testid="player-notice-later"
                            (click)="later()">
                            {{ 'player_notices.notice.later' | translate }}
                        </button>
                    }
                    <button type="button" libGameBtn class="action" data-testid="player-notice-acknowledge"
                        cdkFocusInitial [attr.aria-busy]="busy() || null" [attr.aria-describedby]="describedBy" (click)="acknowledge()">
                        {{ (failed() ? 'player_notices.notice.retry' : 'player_notices.notice.acknowledge') | translate }}
                    </button>
                } @else {
                    <button type="button" libGameBtn variant="secondary" class="action" data-testid="player-notice-close"
                        cdkFocusInitial [attr.aria-describedby]="describedBy" (click)="dialogRef.close('closed')">
                        {{ 'player_notices.notice.close' | translate }}
                    </button>
                }
            </div>
        </app-pmd-dialog-frame>
    `,
    styles: [
        `
            app-pmd-dialog-frame {
                width: 520px;
            }

            .title {
                margin: 0;
                font-size: calc(16px * var(--ui-font-scale, 1));
            }

            .sent,
            .summary,
            .ban,
            .closed,
            .appeal-hint,
            .status {
                margin: 0 0 8px;
                font-size: calc(13px * var(--ui-font-scale, 1));
                /* Explicit, never normal: this is screen space. */
                line-height: 1.35;
            }

            .sent {
                opacity: 0.8;
            }

            /* The admin's text, line breaks kept as written. */
            .summary {
                white-space: pre-line;
                overflow-wrap: anywhere;
            }

            .ban {
                color: var(--pmd-gold);
            }

            .status:empty {
                margin: 0;
            }

            .changes {
                width: 100%;
                margin-bottom: 8px;
                table-layout: fixed;
                border-collapse: collapse;
                font-size: calc(12px * var(--ui-font-scale, 1));
                line-height: 1.3;
            }

            .changes caption {
                text-align: left;
                padding: var(--ui-space-2, 4px) var(--ui-space-3, 6px);
                font-size: calc(13px * var(--ui-font-scale, 1));
                color: var(--pmd-gold);
            }

            .changes th,
            .changes td {
                padding: var(--ui-space-2, 4px) var(--ui-space-3, 6px);
                text-align: left;
                vertical-align: top;
                overflow-wrap: anywhere;
            }

            /* White at 0.5 is >= 4.6:1 on the frame's navy (WCAG 1.4.11). */
            .changes tbody tr {
                border-top: calc(1px * var(--ui-chrome, 1)) solid rgba(255, 255, 255, 0.5);
            }

            .changes thead th {
                font-weight: normal;
                opacity: 0.8;
            }

            .changes tbody th {
                font-weight: normal;
            }

            .appeal {
                display: flex;
                margin-bottom: 8px;
            }

            .actions {
                display: flex;
                justify-content: flex-end;
                flex-wrap: wrap;
                gap: var(--ui-space-3, 6px);
            }

            /* A finger's 44 CSS px at every zoom (2.5.5). */
            .action {
                --lib-game-btn-font-size: calc(14px * var(--ui-font-scale, 1));
                min-height: calc(44 * var(--ui-real-px, 1px));
                padding: var(--ui-space-3, 6px);
                align-items: center;
                justify-content: center;
            }
        `,
    ],
})
export class PlayerNoticeDialogComponent {
    protected readonly dialogRef = inject<DialogRef<PlayerNoticeDialogResult>>(DialogRef);
    protected readonly data = inject<PlayerNoticeDialogData>(DIALOG_DATA);
    private readonly document = inject(DOCUMENT);

    protected readonly notice = this.data.notice;
    protected readonly headingKey = this.data.restricted
        ? 'player_notices.notice.heading.restricted'
        : HEADING_KEYS[this.notice?.level ?? 'ban'];
    protected readonly summary = this.data.restricted
        ? restrictionReason(this.notice?.summary ?? '')
        : (this.notice?.summary ?? '');
    /** A restriction's reason and what it closes, read out with the button focus lands on. */
    protected readonly describedBy = this.data.restricted
        ? [...(this.summary ? ['player-notice-summary'] : []), 'player-notice-closed'].join(' ')
        : null;

    protected readonly busy = signal(false);
    protected readonly failed = signal(false);

    /**
     * The ban line: until when, or for good, when one is in force; "has
     * ended" for a ban notice whose ban is over; nothing otherwise.
     */
    protected readonly banLineKey = computed(() => {
        const ban = this.data.ban;
        if (ban) return ban.until === null ? 'player_notices.ban.permanent' : 'player_notices.ban.until';
        return this.notice?.level === 'ban' ? 'player_notices.ban.ended' : null;
    });

    protected readonly banUntil = computed(() => {
        const until = this.data.ban?.until;
        return until ? this.formatDate(until) : '';
    });

    protected formatDate(iso: string): string {
        const date = new Date(iso);
        if (Number.isNaN(date.getTime())) return iso;
        return new Intl.DateTimeFormat(documentLocale(this.document), { dateStyle: 'long', timeStyle: 'short' }).format(date);
    }

    protected async acknowledge(): Promise<void> {
        const send = this.data.acknowledge;
        if (!send || this.busy()) return;
        this.busy.set(true);
        let recorded = false;
        try {
            recorded = await send();
        } catch {
            recorded = false;
        }
        this.busy.set(false);
        if (recorded) {
            this.dialogRef.close('acknowledged');
            return;
        }
        this.failed.set(true);
    }

    protected later(): void {
        this.dialogRef.close('later');
    }
}
