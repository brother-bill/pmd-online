import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { DIALOG_DATA, DialogRef } from '@angular/cdk/dialog';
import type { PmdRunState } from '../../../../core/services/database/database.service';
import { getDungeonById } from '../../../config/dungeon-registry';
import { PIT_ID, PIT_NAME } from '../../../config/pit-config';

/** One parked expedition, decorated with its rescue-job status. */
export interface ExpeditionRow {
    state: PmdRunState;
    /** 'waiting' = SOS still open (resume disabled), 'rescued' = continue OK. */
    rescueStatus?: 'waiting' | 'rescued';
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
    template: `
        <div class="panel" role="dialog" aria-label="Expedition board">
            <h2 class="title">Expeditions in progress</h2>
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
                    <span class="actions">
                        <button
                            type="button"
                            class="action resume"
                            [disabled]="row.rescueStatus === 'waiting'"
                            [attr.aria-label]="'Resume ' + displayName(row.state)"
                            (click)="pick('resume', row.state)">
                            {{ row.rescueStatus === 'rescued' ? 'Accept & return' : 'Resume' }}
                        </button>
                        <button
                            type="button"
                            class="action"
                            [attr.aria-label]="
                                (row.rescueStatus === 'waiting' ? 'Give up on ' : 'Abandon ') +
                                displayName(row.state)
                            "
                            (click)="pick('abandon', row.state)">
                            {{ row.rescueStatus === 'waiting' ? 'Give up' : 'Abandon' }}
                        </button>
                    </span>
                </li>
                }
            </ul>
            <button type="button" class="action later" (click)="dialogRef.close(undefined)">
                Later
            </button>
        </div>
    `,
    styles: [
        `
            .panel {
                width: 440px;
                max-height: calc(60dvh * var(--ui-dialog-zoom-inv, 0.3333));
                display: flex;
                flex-direction: column;
                background: rgba(16, 24, 48, 0.97);
                border: 3px solid #f8f8f8;
                border-radius: 8px;
                padding: 14px;
                font-family: 'Pokemon-MD', sans-serif;
                color: white;
            }

            .title {
                margin: 0 0 8px;
                font-size: calc(16px * var(--ui-font-scale, 1));
            }

            .rows {
                list-style: none;
                margin: 0;
                padding: 0;
                overflow-y: auto;
                flex: 1 1 auto;
                min-height: 0;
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
                font-size: calc(10px * var(--ui-font-scale, 1));
                color: #80d8ff;
            }

            .actions {
                display: flex;
                gap: 6px;
            }

            .action {
                background: rgba(255, 255, 255, 0.12);
                border: 1px solid rgba(255, 255, 255, 0.35);
                border-radius: 4px;
                color: inherit;
                font: inherit;
                font-size: calc(11px * var(--ui-font-scale, 1));
                padding: 3px 10px;
                cursor: pointer;
            }

            .action:disabled {
                opacity: 0.4;
                cursor: not-allowed;
            }

            .action.resume {
                border-color: #ffd54f;
                color: #ffd54f;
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
        return getDungeonById(state.dungeonId)?.displayName ?? state.dungeonId;
    }

    protected pitLeaderLevel(state: PmdRunState): number {
        return state.pitParty?.[0]?.level ?? 5;
    }

    protected pick(action: 'resume' | 'abandon', state: PmdRunState): void {
        this.dialogRef.close({ action, state });
    }
}
