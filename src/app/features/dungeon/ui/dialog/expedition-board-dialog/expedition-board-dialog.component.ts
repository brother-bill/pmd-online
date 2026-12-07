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
import { rescueSosTimeLeft } from '../../../services/rescue-board-order';
import { getItemDef } from '../../../../../shared/config/item-registry';
import { PIT_ID, pitName } from '../../../../../shared/config/pit-config';
import { LibGameButtonDirective } from '@singularity/ngx-ui';
import { storyRunDisplayName } from '../../../../story/config/run-display-name';

/** One parked expedition, decorated with its rescue-job status. */
export interface ExpeditionRow {
    state: PmdRunState;
    /** 'waiting' = SOS still open (resume disabled), 'rescued' = continue OK. */
    rescueStatus?: 'waiting' | 'rescued';
    mayWithdraw?: boolean;
    rescueJob?: Pick<RescueJob, 'status' | 'claimedByName' | 'claimExpiresAt'> & Partial<Pick<RescueJob, 'createdAt'>>;
    /**
     * The row's name, when the id alone cannot give it: a parked raid
     * ('weekly-raid') is named for its boss, which only the raid schedule
     * knows. Without it the row falls back to the run's own name.
     */
    name?: string;
}

export interface ExpeditionBoardData {
    rows: ExpeditionRow[];
}

export type ExpeditionBoardResult =
    | { action: 'resume' | 'abandon'; state: PmdRunState }
    | undefined;

/**
 * Hub expedition board (doc 05 §4 extension): every parked run — story
 * dungeons, the pit and the weekly raid — waits here. Resume any of them, abandon one
 * (loot returns to the bag), or "Later" keeps them all parked so the
 * player can go do something else for a change of pace.
 */
@Component({
    selector: 'app-expedition-board-dialog',
    standalone: true,
    changeDetection: ChangeDetectionStrategy.OnPush,
    imports: [LibGameButtonDirective, PmdDialogFrameComponent],
    template: `
        <app-pmd-dialog-frame [label]="t('story.expeditions.label')">
            <h2 class="title" pmdDialogHeader>{{ t('story.expeditions.title') }}</h2>
            <ul class="rows">
                @for (row of data.rows; track row.state.id) {
                <li class="row">
                    <span class="name">
                        {{ displayName(row) }}
                        <small class="detail">{{ detailText(row) }}</small>
                        @if (offerText(row); as offer) {
                        <small class="detail offer">{{ offer }}</small>
                        }
                    </span>
                    @if (sosText(row); as sos) {
                        <span class="detail">{{ sos }}</span>
                    }
                    <span class="actions">
                        <button
                            type="button"
                            libGameBtn variant="secondary" class="action resume"
                            [disabled]="row.rescueStatus === 'waiting'"
                            [attr.aria-label]="t('story.expeditions.aria.resume', { name: displayName(row) })"
                            (click)="pick('resume', row.state)">
                            {{ t(row.rescueStatus === 'rescued' ? 'story.expeditions.accept' : 'story.expeditions.resume') }}
                        </button>
                        <button
                            type="button"
                            libGameBtn variant="secondary" class="action"
                            [attr.aria-label]="t(row.rescueStatus === 'waiting' ? 'story.expeditions.aria.give-up' : 'story.expeditions.aria.abandon', { name: displayName(row) })"
                            [disabled]="busy() || row.mayWithdraw === false"
                            (click)="pick('abandon', row.state)">
                            {{ t(row.rescueStatus === 'waiting' ? 'story.expeditions.give-up' : 'story.expeditions.abandon') }}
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
                {{ t('story.expeditions.later') }}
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

    protected displayName(row: ExpeditionRow): string {
        if (row.name) return row.name;
        const { state } = row;
        const translate = (key: string) => String(this.trans.instant(key));
        if (state.dungeonId === PIT_ID) return pitName(translate);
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

    /** Missing keys render AS the key (doc 14 §3) rather than as blank UI. */
    protected t(key: string, params?: Record<string, string | null | undefined>): string {
        const value = this.trans.instant(key, params);
        return typeof value === 'string' ? value : key;
    }

    /** `B3F · belly 80 · awaiting rescue`, in one translated line. */
    protected detailText(row: ExpeditionRow): string {
        const parts = [this.t('story.expeditions.floor', { floor: String(row.state.floorNumber) })];
        if (row.state.mode === 'pit') parts.push(this.t('story.expeditions.pit-level', { level: String(this.pitLeaderLevel(row.state)) }));
        parts.push(this.t('story.expeditions.belly', { belly: String(row.state.belly) }));
        if (row.rescueStatus === 'waiting') parts.push(this.t('story.expeditions.awaiting'));
        if (row.rescueStatus === 'rescued') {
            parts.push(row.rescueJob?.claimedByName
                ? this.t('story.expeditions.rescued-by', { name: row.rescueJob.claimedByName })
                : this.t('story.expeditions.rescued'));
        }
        return parts.join(' · ');
    }

    /** What this SOS offers, or what it gave: '' when it offers nothing. */
    protected offerText(row: ExpeditionRow): string {
        const item = row.state.rescueRewardItem;
        if (!item || row.state.status !== 'awaiting-rescue') return '';
        const name = getItemDef(item)?.name ?? item;
        return this.t(row.rescueStatus === 'rescued' ? 'story.expeditions.offer-given' : 'story.expeditions.offer', { item: name });
    }

    /**
     * The open SOS's state: who took it and how long their claim has, or
     * how long the SOS has left on the board. '' for anything else.
     */
    protected sosText(row: ExpeditionRow): string {
        const job = row.rescueJob;
        if (row.rescueStatus !== 'waiting' || !job) return '';
        if (job.status === 'claimed') {
            const time = rescueClaimTime(job.claimExpiresAt, this.now());
            return `${this.t(job.claimedByName ? 'story.rescue.claimed-by' : 'story.rescue.claimed', { name: job.claimedByName })} ` +
                this.t(time === '0h 0m' ? 'story.rescue.revalidate' : time ? 'story.rescue.time-left' : 'story.rescue.time-unavailable', { time });
        }
        const left = job.createdAt ? rescueSosTimeLeft({ createdAt: job.createdAt }, this.now()) : null;
        return left ? this.t('story.expeditions.sos-left', { time: left }) : '';
    }

    protected async pick(action: 'resume' | 'abandon', state: PmdRunState): Promise<void> {
        if (this.busy()) return;
        if (action === 'abandon' && state.status === 'awaiting-rescue') {
            const row = this.data.rows.find(row => row.state === state);
            if (row?.mayWithdraw === false) return;
            // A rescued SOS has nothing left to withdraw: the rescuer has the
            // offer, and the way on is Accept & return.
            if (row?.rescueStatus === 'rescued') {
                this.notice.set(this.t('story.expeditions.already-rescued'));
                return;
            }
            const name = row?.rescueJob?.status === 'claimed' ? row.rescueJob.claimedByName : null;
            const confirmed = await this.dialogs.confirm({
                title: String(this.trans.instant('story.rescue.withdraw-title')),
                body: String(this.trans.instant(name ? 'story.rescue.withdraw-claimed' : 'story.rescue.withdraw-body', { name })) +
                    (state.rescueRewardItem
                        ? ` ${this.t('story.expeditions.offer-returns', { item: getItemDef(state.rescueRewardItem)?.name ?? state.rescueRewardItem })}`
                        : ''),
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
                    // Rescued in the meantime: the offer is theirs and the
                    // run goes on, so say that rather than "try again".
                    this.notice.set(this.t(job?.status === 'rescued' ? 'story.expeditions.already-rescued' : 'story.rescue.unavailable'));
                    return;
                }
            }
        }
        if (!this.closed()) this.dialogRef.close({ action, state });
    }
}
