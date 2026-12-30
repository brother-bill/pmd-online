import { ChangeDetectionStrategy, Component, DestroyRef, computed, effect, inject, signal } from '@angular/core';
import { DIALOG_DATA, DialogRef } from '@angular/cdk/dialog';
import { PmdDialogFrameComponent } from '../../../../../shared/components/dialog/pmd-dialog-frame/pmd-dialog-frame.component';
import type { PmdRunState } from '../../../../../core/services/database/database.service';
import { parkedRunPoke } from '../../../../../core/services/save/sos-wallet';
import { BALANCE } from '../../../../../shared/config/balance.config';
import { dungeonNameById } from '../../../../../shared/config/dungeon-registry';
import { TranslationService } from '@singularity/ngx-utils';
import { ServerClock } from '../../../../../core/services/clock/server-clock.service';
import { DialogService } from '../../../../../core/services/dialog/dialog.service';
import { RescueService } from '../../../services/rescue.service';
import type { RescueJob } from '../../../services/rescue.service';
import { rescueShortTime, hasLiveRescueDeadline } from '../../../services/rescue-claim-time';
import { posterClaimText, withdrawSosText } from '../../../services/rescue-claim-text';
import { rescueSosTimeLeft } from '../../../services/rescue-board-order';
import { PIT_ID, pitName } from '../../../../../shared/config/pit-config';
import { LibGameButtonDirective } from '@singularity/ngx-ui';
import { storyRunDisplayName } from '../../../../story/config/run-display-name';
import { ItemIconComponent } from '../../../../../shared/components/item-icon/item-icon.component';
import { hasItemIcon } from '../../../../../shared/lib/items/item-icon';
import { POKE_MONEY_ITEM_ID } from '../../../../../shared/config/item-registry';
import { documentLocale } from '../../../../../shared/lib/util/intl-locale';
import { itemNameText } from '../../../../../shared/lib/items/item-name';

/** One parked expedition, decorated with its rescue-job status. */
export interface ExpeditionRow {
    state: PmdRunState;
    /** 'waiting' = SOS still open (resume disabled), 'rescued' = continue OK. */
    rescueStatus?: 'waiting' | 'rescued';
    mayWithdraw?: boolean;
    /**
     * The SOS as `GET /pmd/rescues/mine` gave it. `startedAt` says whether
     * the claimer has set out, and `releasableAt` when the poster may
     * release them: both the server's, never worked out here.
     */
    rescueJob?: Pick<RescueJob, 'status' | 'claimedByName' | 'claimExpiresAt'> &
        Partial<Pick<RescueJob, 'createdAt' | 'startedAt' | 'releasableAt'>>;
    /**
     * The row's name, when the id alone cannot give it: a parked raid
     * ('weekly-raid') is named for its boss, which only the raid schedule
     * knows. Without it the row falls back to the run's own name.
     */
    name?: string;
}

/** One kind of item the run carries: its stacks added together. */
export interface HeldItem {
    key: string;
    count: number;
    /** The item's name and count, which is how a screen reader reads it. */
    label: string;
    /** The visible count (`×3`); hidden from a screen reader, which reads `label`. */
    countText: string;
}

export interface ExpeditionBoardData {
    rows: ExpeditionRow[];
}

export type ExpeditionBoardResult =
    | {
          action: 'resume' | 'abandon';
          state: PmdRunState;
          /** On a resume: the board learned while it was open that this SOS was answered, and by whom (null: no name). */
          rescuedBy?: string | null;
      }
    | undefined;

/**
 * Hub expedition board (doc 05 §4 extension): every parked run — story
 * dungeons, the pit and the weekly raid — waits here. Resume any of them, abandon one
 * (loot returns to the bag), or the frame's X keeps them all parked so the
 * player can go do something else for a change of pace (#6130).
 *
 * The opener passes `disableClose`, so a stray outside click, Escape or the
 * pad's B never dismisses the board; the X is the one explicit Close
 * (`explicitClose`), and it closes with `undefined`, which parks everything.
 * It hides while a withdraw or release request is in flight
 * (`[closable]="!busy()"`), so a close can never race `rescue.cancel()`.
 */
@Component({
    selector: 'app-expedition-board-dialog',
    standalone: true,
    changeDetection: ChangeDetectionStrategy.OnPush,
    imports: [ItemIconComponent, LibGameButtonDirective, PmdDialogFrameComponent],
    template: `
        <app-pmd-dialog-frame [label]="t('story.expeditions.label')" [explicitClose]="true" [closable]="!busy()">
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
                        @let held = heldItems(row);
                        @let poke = pokeText(row);
                        @if (held.length > 0 || poke) {
                        <!-- What the run carries (#6130): a list named for the
                             run, its Poké first, each item read as its name
                             and count. Not interactive. -->
                        <span class="held" role="list" [attr.aria-label]="t('story.expeditions.held', { name: displayName(row) })">
                            @if (poke) {
                            <span class="held-item poke" role="listitem">
                                @if (showsIcon(pokeItemId)) {
                                <app-item-icon class="held-art" [itemId]="pokeItemId" (failed)="iconFailed(pokeItemId)" />
                                <span class="sr-only">{{ poke }}</span>
                                <span class="held-count" aria-hidden="true">{{ pokeAmount(row) }}</span>
                                } @else {
                                <span class="held-count">{{ poke }}</span>
                                }
                            </span>
                            }
                            @for (item of held; track item.key) {
                            <span class="held-item" role="listitem">
                                @if (showsIcon(item.key)) {
                                <app-item-icon class="held-art" [itemId]="item.key" (failed)="iconFailed(item.key)" />
                                } @else {
                                <span class="held-art glyph" aria-hidden="true">?</span>
                                }
                                <span class="sr-only">{{ item.label }}</span>
                                <span class="held-count" aria-hidden="true">{{ item.countText }}</span>
                            </span>
                            }
                        </span>
                        }
                    </span>
                    @if (sosText(row); as sos) {
                        <span class="detail">{{ sos }}</span>
                    }
                    @if (releaseLockText(row); as locked) {
                        <span class="detail" [id]="releaseHintId(row)">{{ locked }}</span>
                    }
                    <span class="actions">
                        @if (mayRelease(row)) {
                        <!-- Release, never Withdraw's penalty: the SOS goes
                             back on the board. Disabled until the server's
                             releasableAt, and the line beside it says when. -->
                        <button
                            type="button"
                            libGameBtn variant="secondary" class="action release"
                            [disabled]="busy() || releaseLocked(row)"
                            [attr.aria-label]="releaseName(row)"
                            [attr.aria-describedby]="releaseLocked(row) ? releaseHintId(row) : null"
                            (click)="release(row)">
                            {{ t('story.rescue.release') }}
                        </button>
                        }
                        <button
                            type="button"
                            libGameBtn variant="secondary" class="action resume"
                            [disabled]="statusOf(row) === 'waiting'"
                            [attr.aria-label]="t('story.expeditions.aria.resume', { name: displayName(row) })"
                            (click)="pick('resume', row.state)">
                            {{ t(statusOf(row) === 'rescued' ? 'story.expeditions.accept' : 'story.expeditions.resume') }}
                        </button>
                        <button
                            type="button"
                            libGameBtn variant="secondary" class="action withdraw"
                            [attr.aria-label]="t(statusOf(row) === 'waiting' ? 'story.expeditions.aria.give-up' : 'story.expeditions.aria.abandon', { name: displayName(row) })"
                            [disabled]="busy() || row.mayWithdraw === false"
                            (click)="pick('abandon', row.state)">
                            {{ t(statusOf(row) === 'waiting' ? 'story.expeditions.give-up' : 'story.expeditions.abandon') }}
                        </button>
                    </span>
                </li>
                }
            </ul>
            @if (notice()) { <p role="status">{{ notice() }}</p> }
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

            /* Wraps inside the name column, so a full bag grows the row
               downward and never widens the dialog. */
            .held {
                display: flex;
                flex-wrap: wrap;
                gap: 2px 6px;
                margin-top: 2px;
                min-width: 0;
            }

            .held-item {
                display: inline-flex;
                align-items: center;
                gap: 2px;
            }

            .held-art {
                flex: 0 0 auto;
                width: 20px;
                height: 20px;
            }

            .held-art.glyph {
                display: flex;
                align-items: center;
                justify-content: center;
                font-size: calc(13px * var(--ui-font-scale, 1));
                line-height: 1;
            }

            .held-count {
                font-size: max(var(--ui-text-floor, 0px), calc(10px * var(--ui-font-scale, 1)));
                line-height: 1.2;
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

    protected readonly pokeItemId = POKE_MONEY_ITEM_ID;
    private readonly dialogs = inject(DialogService);
    private readonly rescue = inject(RescueService);
    private readonly trans = inject(TranslationService);
    private readonly destroyRef = inject(DestroyRef);
    private readonly clock = inject(ServerClock);
    protected readonly now = signal(this.clock.now().getTime());
    protected readonly busy = signal(false);
    protected readonly notice = signal('');
    private readonly closed = signal(false);
    /** Items whose every icon link failed: drawn as the "?" glyph instead. */
    private readonly brokenIcons = signal<ReadonlySet<string>>(new Set());
    /**
     * A row's SOS as this visit changed it (a release puts it back on the
     * board), keyed by the run's id. The rows themselves are the opener's
     * data and are never written.
     */
    private readonly jobUpdates = signal<ReadonlyMap<string, NonNullable<ExpeditionRow['rescueJob']>>>(new Map());

    constructor() {
        const subscription = this.dialogRef.closed?.subscribe(() => this.closed.set(true));
        this.destroyRef.onDestroy(() => subscription?.unsubscribe());
        this.destroyRef.onDestroy(() => this.closed.set(true));
        effect(onCleanup => {
            const live = () => this.data.rows.some(row => {
                const job = this.jobOf(row);
                const now = this.clock.now().getTime();
                return job?.status === 'claimed' &&
                    (hasLiveRescueDeadline(job.claimExpiresAt, now) || hasLiveRescueDeadline(job.releasableAt, now));
            });
            this.jobUpdates();
            if (this.closed() || !live()) return;
            const timer = setInterval(() => {
                if (this.closed()) return;
                this.now.set(this.clock.now().getTime());
                if (!live()) clearInterval(timer);
            }, 1000);
            onCleanup(() => clearInterval(timer));
        });
        const awaiting = computed(() => !this.closed() && this.data.rows.some(row => this.awaitsBoard(row)));
        effect(onCleanup => {
            if (!awaiting()) return;
            const timer = setInterval(() => void this.reread(), BALANCE.expeditionBoardRereadMs);
            onCleanup(() => clearInterval(timer));
        });
    }

    /** An SOS on the board that this row still shows as waiting. */
    private awaitsBoard(row: ExpeditionRow): boolean {
        return this.statusOf(row) === 'waiting' && row.state.rescueJobId != null;
    }

    /**
     * Ask the board again about the rows still waiting (player report
     * 2026-12-29: rescued while this stood open, and Resume stayed
     * disabled). An SOS that ended is left to the review, which settles it.
     */
    private async reread(): Promise<void> {
        if (this.busy()) return;
        const mine = await this.rescue.listMine();
        if (this.closed() || this.busy()) return;
        for (const row of this.data.rows) {
            const job = this.awaitsBoard(row) && mine.find(candidate => candidate.id === row.state.rescueJobId);
            if (!job || job.status === 'cancelled' || job.status === 'expired') continue;
            this.updateJob(row, job);
            if (job.status === 'rescued') this.notice.set(this.t('story.expeditions.already-rescued'));
        }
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
        const status = this.statusOf(row);
        if (status === 'waiting') parts.push(this.t('story.expeditions.awaiting'));
        if (status === 'rescued') {
            const name = this.jobOf(row)?.claimedByName;
            parts.push(name
                ? this.t('story.expeditions.rescued-by', { name })
                : this.t('story.expeditions.rescued'));
        }
        return parts.join(' · ');
    }

    /**
     * What the run carries, one entry per item kind with its stacks'
     * counts added, in the bag's order. Its Poké is `pokeText`'s.
     */
    protected heldItems(row: ExpeditionRow): readonly HeldItem[] {
        const counts = new Map<string, number>();
        for (const stack of row.state.inventory ?? []) {
            if (!stack?.itemKey || !(stack.count > 0)) continue;
            counts.set(stack.itemKey, (counts.get(stack.itemKey) ?? 0) + stack.count);
        }
        return [...counts].map(([key, count]) => ({
            key,
            count,
            label: this.t('story.expeditions.held-item', { name: this.itemName(key), count: String(count) }),
            countText: this.t('story.expeditions.held-count', { count: String(count) }),
        }));
    }

    /** The Poké the run holds, found on it or gone down with its SOS: '' for none. */
    protected pokeText(row: ExpeditionRow): string {
        const poke = parkedRunPoke(row.state);
        return poke > 0 ? this.t('story.expeditions.poke', { money: String(poke) }) : '';
    }

    /** The same amount beside the coin, its digits grouped as the page's language writes them. */
    protected pokeAmount(row: ExpeditionRow): string {
        return parkedRunPoke(row.state).toLocaleString(documentLocale());
    }

    private itemName(itemKey: string): string {
        return itemNameText(itemKey, (key, params) => String(this.trans.instant(key, params)));
    }

    protected showsIcon(itemKey: string): boolean {
        return hasItemIcon(itemKey) && !this.brokenIcons().has(itemKey);
    }

    protected iconFailed(itemKey: string): void {
        this.brokenIcons.update(set => new Set(set).add(itemKey));
    }

    /** What this SOS offers, or what it gave: '' when it offers nothing. */
    protected offerText(row: ExpeditionRow): string {
        const item = row.state.rescueRewardItem;
        if (!item || row.state.status !== 'awaiting-rescue') return '';
        return this.t(this.statusOf(row) === 'rescued' ? 'story.expeditions.offer-given' : 'story.expeditions.offer', { item: this.itemName(item) });
    }

    /**
     * The open SOS's state: who took it and how long their claim has, or
     * how long the SOS has left on the board. '' for anything else.
     */
    protected sosText(row: ExpeditionRow): string {
        const job = this.jobOf(row);
        if (this.statusOf(row) !== 'waiting' || !job) return '';
        if (job.status === 'claimed') return posterClaimText(job, this.now(), (key, params) => this.t(key, params));
        const left = job.createdAt ? rescueSosTimeLeft({ createdAt: job.createdAt }, this.now()) : null;
        return left ? this.t('story.expeditions.sos-left', { time: left }) : '';
    }

    /** The row's SOS: this visit's copy after a release, the opener's otherwise. */
    protected jobOf(row: ExpeditionRow): ExpeditionRow['rescueJob'] {
        return this.jobUpdates().get(row.state.id) ?? row.rescueJob;
    }

    /** The opener's word on the row, unless this visit learned that its SOS was answered. */
    protected statusOf(row: ExpeditionRow): ExpeditionRow['rescueStatus'] {
        return row.rescueStatus === 'waiting' && this.jobOf(row)?.status === 'rescued' ? 'rescued' : row.rescueStatus;
    }

    /** Release is the poster's, on their SOS while someone holds its claim. */
    protected mayRelease(row: ExpeditionRow): boolean {
        return this.statusOf(row) === 'waiting' && row.mayWithdraw !== false &&
            row.state.rescueJobId != null && this.jobOf(row)?.status === 'claimed';
    }

    /** Until the server's `releasableAt`; a row without one leaves the call to the server. */
    protected releaseLocked(row: ExpeditionRow): boolean {
        return hasLiveRescueDeadline(this.jobOf(row)?.releasableAt, this.now());
    }

    /** `Release opens in 42m · no collapse penalty`, or '' when Release is open. */
    protected releaseLockText(row: ExpeditionRow): string {
        if (!this.mayRelease(row) || !this.releaseLocked(row)) return '';
        return this.t('story.rescue.release-locked', { time: rescueShortTime(this.jobOf(row)?.releasableAt, this.now()) });
    }

    protected releaseHintId(row: ExpeditionRow): string {
        return `expedition-release-${row.state.id}`;
    }

    protected releaseName(row: ExpeditionRow): string {
        const name = this.jobOf(row)?.claimedByName;
        return name ? this.t('story.rescue.release-name', { name }) : this.t('story.rescue.release-name-unnamed');
    }

    /**
     * Release the claimer: the SOS goes back on the board, the run stays
     * parked, and no penalty applies (Withdraw is the one that applies it).
     */
    protected async release(row: ExpeditionRow): Promise<void> {
        const jobId = row.state.rescueJobId;
        if (this.busy() || !this.mayRelease(row) || this.releaseLocked(row) || jobId == null) return;
        const name = this.jobOf(row)?.claimedByName;
        const confirmed = await this.dialogs.confirm({
            title: name ? this.t('story.rescue.release-title', { name }) : this.t('story.rescue.release-title-unnamed'),
            body: this.t('story.rescue.release-body'),
            confirmLabel: this.t('story.rescue.release'),
            cancelLabel: this.t('story.rescue.keep-waiting'),
            defaultTo: 'cancel',
        });
        if (!confirmed || this.closed()) return;
        this.busy.set(true);
        try {
            const result = await this.rescue.release(jobId);
            if (this.closed()) return;
            if (result.kind === 'released') {
                // An SOS that was no longer claimed is answered as it is:
                // rescued in the meantime is the good news, anything else
                // (expired, withdrawn) is no longer the player's to release.
                if (result.job.status === 'rescued') {
                    await this.showRescued(row, result.job);
                    return;
                }
                this.updateJob(row, result.job);
                this.notice.set(this.t(result.job.status === 'open' ? 'story.rescue.released' : 'story.rescue.release-refused'));
                return;
            }
            if (result.kind === 'too-soon') {
                // Nothing changed: read when Release does open, so the row says it.
                const job = (await this.rescue.listMine()).find(candidate => candidate.id === jobId);
                if (this.closed()) return;
                if (job) this.updateJob(row, job);
            }
            this.notice.set(this.t({
                'too-soon': 'story.rescue.release-too-soon',
                refused: 'story.rescue.release-refused',
                unavailable: 'story.rescue.release-unavailable',
            }[result.kind]));
        } finally {
            if (!this.closed()) this.busy.set(false);
        }
    }

    /**
     * The SOS was answered while the board stood open: the row turns into
     * Accept & return, which is what the notice says to press. The server
     * names the rescuer only in the player's own list, so it is read again;
     * without an answer the row says "rescued!" alone.
     */
    private async showRescued(row: ExpeditionRow, job: RescueJob): Promise<void> {
        const listed = (await this.rescue.listMine()).find(candidate => candidate.id === job.id);
        if (this.closed()) return;
        this.updateJob(row, listed?.status === 'rescued' ? listed : { ...job, claimedByName: null });
        this.notice.set(this.t('story.expeditions.already-rescued'));
    }

    private updateJob(row: ExpeditionRow, job: RescueJob): void {
        this.now.set(this.clock.now().getTime());
        this.jobUpdates.update(map => new Map(map).set(row.state.id, {
            status: job.status,
            claimedByName: job.claimedByName,
            claimExpiresAt: job.claimExpiresAt,
            createdAt: job.createdAt,
            startedAt: job.startedAt,
            releasableAt: job.releasableAt,
        }));
    }

    protected async pick(action: 'resume' | 'abandon', state: PmdRunState): Promise<void> {
        if (this.busy()) return;
        if (action === 'abandon' && state.status === 'awaiting-rescue') {
            const row = this.data.rows.find(row => row.state === state);
            if (row?.mayWithdraw === false) return;
            // A rescued SOS has nothing left to withdraw: the rescuer has the
            // offer, and the way on is Accept & return.
            if (row && this.statusOf(row) === 'rescued') {
                this.notice.set(this.t('story.expeditions.already-rescued'));
                return;
            }
            const job = row && this.jobOf(row);
            const name = job?.status === 'claimed' ? job.claimedByName : null;
            const confirmed = await this.dialogs.confirm({
                title: String(this.trans.instant('story.rescue.withdraw-title')),
                body: withdrawSosText(name, state, (key, params) => this.t(key, params)) +
                    (state.rescueRewardItem
                        ? ` ${this.t('story.expeditions.offer-returns', { item: this.itemName(state.rescueRewardItem) })}`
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
                    // Rescued in the meantime: the offer is theirs and the
                    // run goes on, so say that rather than "try again".
                    if (row && job?.status === 'rescued') await this.showRescued(row, job);
                    else this.notice.set(this.t('story.rescue.withdraw-unavailable'));
                    this.busy.set(false);
                    return;
                }
            }
        }
        const answered = action === 'resume' ? this.jobUpdates().get(state.id) : undefined;
        const rescued = answered?.status === 'rescued' ? { rescuedBy: answered.claimedByName ?? null } : {};
        if (!this.closed()) this.dialogRef.close({ action, state, ...rescued });
    }
}
