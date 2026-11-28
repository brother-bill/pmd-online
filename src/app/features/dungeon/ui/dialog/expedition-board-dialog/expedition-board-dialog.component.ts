import { ChangeDetectionStrategy, Component, DestroyRef, effect, inject, signal } from '@angular/core';
import { DIALOG_DATA, DialogRef } from '@angular/cdk/dialog';
import { PmdDialogFrameComponent } from '../../../../../shared/components/dialog/pmd-dialog-frame/pmd-dialog-frame.component';
import type { PmdRunState } from '../../../../../core/services/database/database.service';
import { dungeonNameById } from '../../../../../shared/config/dungeon-registry';
import { TranslationService } from '@singularity/ngx-utils';
import { ServerClock } from '../../../../../core/services/clock/server-clock.service';
import { DialogService } from '../../../../../core/services/dialog/dialog.service';
import { RescueService } from '../../../services/rescue.service';
import type { RescueJob } from '../../../services/rescue.service';
import { rescueClaimTime, hasLiveRescueDeadline } from '../../../services/rescue-claim-time';
import { PIT_ID, PIT_NAME } from '../../../../../shared/config/pit-config';
import { LibGameButtonDirective } from '@singularity/ngx-ui';
import { storyRunDisplayName } from '../../../../story/config/run-display-name';

/** One parked expedition, decorated with its rescue-job status. */
export interface ExpeditionRow {
    state: PmdRunState;
    /** 'waiting' = SOS still open (resume disabled), 'rescued' = continue OK. */
    rescueStatus?: 'waiting' | 'rescued';
    mayWithdraw?: boolean;
    rescueJob?: Pick<RescueJob, 'status' | 'claimedByName' | 'claimExpiresAt'>;
}

export interface ExpeditionBoardData {
    rows: ExpeditionRow[];
}

export type ExpeditionBoardResult =
    | { action: 'resume' | 'abandon'; state: PmdRunState }
    | undefined;

/**
 * Hub expedition board (doc 05 §4 extension): every parked run — story
 * dungeons and the pit — waits here. Resume any of them, abandon one
 * (loot returns to the bag), or "Later" keeps them all parked so the
 * player can go do something else for a change of pace.
 */
@Component({
    selector: 'app-expedition-board-dialog',
    standalone: true,
    changeDetection: ChangeDetectionStrategy.OnPush,
    imports: [LibGameButtonDirective, PmdDialogFrameComponent],
    template: `
        <app-pmd-dialog-frame label="Expedition board">
            <h2 class="title" pmdDialogHeader>Expeditions in progress</h2>
            <ul class="rows">
                @for (row of data.rows; track row.state.id) {
                <li class="row">
                    <span class="name">
                        {{ displayName(row.state) }}
                        <small class="detail">
                            B{{ row.state.floorNumber }}F
                            @if (row.state.mode === 'pit') { · Lv
                            {{ pitLeaderLevel(row.state) }} copies } · belly
                            {{ row.state.belly }}
                            @if (row.rescueStatus === 'waiting') { · 🆘 awaiting rescue }
                            @if (row.rescueStatus === 'rescued') { · 💖 rescued! }
                        </small>
                    </span>
                    @if (row.rescueJob?.status === 'claimed') {
                        <span class="detail">{{ claimText(row) }} {{ timeText(row) }}</span>
                    }
                    <span class="actions">
                        <button
                            type="button"
                            libGameBtn variant="secondary" class="action resume"
                            [disabled]="row.rescueStatus === 'waiting'"
                            [attr.aria-label]="'Resume ' + displayName(row.state)"
                            (click)="pick('resume', row.state)">
                            {{ row.rescueStatus === 'rescued' ? 'Accept & return' : 'Resume' }}
                        </button>
                        <button
                            type="button"
                            libGameBtn variant="secondary" class="action"
                            [attr.aria-label]="
                                (row.rescueStatus === 'waiting' ? 'Give up on ' : 'Abandon ') +
                                displayName(row.state)
                            "
                            [disabled]="busy() || row.mayWithdraw === false"
                            (click)="pick('abandon', row.state)">
                            {{ row.rescueStatus === 'waiting' ? 'Give up' : 'Abandon' }}
                        </button>
                    </span>
                </li>
                }
            </ul>
            @if (notice()) { <p role="status">{{ notice() }}</p> }
            <button
                pmdDialogFooter
                type="button"
                libGameBtn variant="secondary" class="action later"
                (click)="dialogRef.close(undefined)">
                Later
            </button>
        </app-pmd-dialog-frame>
    `,
    styles: [
        `
            app-pmd-dialog-frame {
                width: 440px;
                max-height: calc(60dvh * var(--ui-dialog-zoom-inv, 0.3333));
            }

            .title {
                margin: 0 0 8px;
                font-size: calc(16px * var(--ui-font-scale, 1));
            }

            .rows {
                list-style: none;
                margin: 0;
                padding: 0;
            }

            .row {
                display: flex;
                align-items: center;
                gap: 8px;
                background: rgba(255, 255, 255, 0.07);
                border: 1px solid rgba(255, 255, 255, 0.2);
                border-radius: 4px;
                padding: 6px 8px;
                margin-bottom: 4px;
                font-size: calc(13px * var(--ui-font-scale, 1));
            }

            .name {
                flex: 1;
                display: flex;
                flex-direction: column;
            }

            .detail {
                font-size: max(var(--ui-text-floor, 0px), calc(10px * var(--ui-font-scale, 1)));
                color: var(--pmd-info);
            }

            .actions {
                display: flex;
                gap: 6px;
            }

            .action {
                font-size: max(var(--ui-text-floor, 0px), calc(11px * var(--ui-font-scale, 1)));
                padding: 6px 10px;
            }

            .action.resume {
                border-color: var(--pmd-gold-bright);
                color: var(--pmd-gold-bright);
            }

            .action.later {
                margin-top: 10px;
                align-self: flex-end;
            }
        `,
    ],
})
export class ExpeditionBoardDialogComponent {
    protected readonly dialogRef =
        inject<DialogRef<ExpeditionBoardResult>>(DialogRef);
    protected readonly data = inject<ExpeditionBoardData>(DIALOG_DATA);

    protected displayName(state: PmdRunState): string {
        if (state.dungeonId === PIT_ID) return PIT_NAME;
        const translate = (key: string) => String(this.trans.instant(key));
        return storyRunDisplayName(state.dungeonId, translate) ?? dungeonNameById(translate, state.dungeonId) ?? state.dungeonId;
    }

    protected pitLeaderLevel(state: PmdRunState): number {
        return state.pitParty?.[0]?.level ?? 5;
    }

    private readonly dialogs = inject(DialogService);
    private readonly rescue = inject(RescueService);
    private readonly trans = inject(TranslationService);
    private readonly destroyRef = inject(DestroyRef);
    private readonly clock = inject(ServerClock);
    protected readonly now = signal(this.clock.now().getTime());
    protected readonly busy = signal(false);
    protected readonly notice = signal('');
    private readonly closed = signal(false);

    constructor() {
        const subscription = this.dialogRef.closed?.subscribe(() => this.closed.set(true));
        this.destroyRef.onDestroy(() => subscription?.unsubscribe());
        this.destroyRef.onDestroy(() => this.closed.set(true));
        effect(onCleanup => {
            const live = () => this.data.rows.some(row => row.rescueJob?.status === 'claimed' &&
                hasLiveRescueDeadline(row.rescueJob.claimExpiresAt, this.clock.now().getTime()));
            if (this.closed() || !live()) return;
            const timer = setInterval(() => {
                if (this.closed()) return;
                this.now.set(this.clock.now().getTime());
                if (!live()) clearInterval(timer);
            }, 1000);
            onCleanup(() => clearInterval(timer));
        });
    }

    protected claimText(row: ExpeditionRow): string {
        return String(this.trans.instant(row.rescueJob?.claimedByName ? 'story.rescue.claimed-by' : 'story.rescue.claimed',
            { name: row.rescueJob?.claimedByName }));
    }

    protected timeText(row: ExpeditionRow): string {
        const time = rescueClaimTime(row.rescueJob?.claimExpiresAt, this.now());
        return String(this.trans.instant(time === '0h 0m' ? 'story.rescue.revalidate' : time ? 'story.rescue.time-left' : 'story.rescue.time-unavailable', { time }));
    }

    protected async pick(action: 'resume' | 'abandon', state: PmdRunState): Promise<void> {
        if (this.busy()) return;
        if (action === 'abandon' && state.status === 'awaiting-rescue') {
            const row = this.data.rows.find(row => row.state === state);
            if (row?.mayWithdraw === false) return;
            const name = row?.rescueJob?.status === 'claimed' ? row.rescueJob.claimedByName : null;
            const confirmed = await this.dialogs.confirm({
                title: String(this.trans.instant('story.rescue.withdraw-title')),
                body: String(this.trans.instant(name ? 'story.rescue.withdraw-claimed' : 'story.rescue.withdraw-body', { name })),
                confirmLabel: String(this.trans.instant('story.rescue.withdraw')),
                cancelLabel: String(this.trans.instant('story.rescue.keep-waiting')),
                defaultTo: 'cancel',
            });
            if (!confirmed || this.closed()) return;
            this.busy.set(true);
            if (state.rescueJobId != null) {
                const job = await this.rescue.cancel(state.rescueJobId);
                if (this.closed()) return;
                if (!job || (job.status !== 'cancelled' && job.status !== 'expired')) {
                    this.busy.set(false);
                    this.notice.set(String(this.trans.instant('story.rescue.unavailable')));
                    return;
                }
            }
        }
        if (!this.closed()) this.dialogRef.close({ action, state });
    }
}
