import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { DIALOG_DATA, DialogRef } from '@angular/cdk/dialog';
import { PmdDialogFrameComponent } from '../pmd-dialog-frame/pmd-dialog-frame.component';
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
    imports: [PmdDialogFrameComponent],
    template: `
        <app-pmd-dialog-frame role="dialog" aria-label="Expedition board">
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
                    <span class="actions">
                        <button
                            type="button"
                            class="pmd-button action resume"
                            [disabled]="row.rescueStatus === 'waiting'"
                            [attr.aria-label]="'Resume ' + displayName(row.state)"
                            (click)="pick('resume', row.state)">
                            {{ row.rescueStatus === 'rescued' ? 'Accept & return' : 'Resume' }}
                        </button>
                        <button
                            type="button"
                            class="pmd-button action"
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
            <button
                pmdDialogFooter
                type="button"
                class="pmd-button action later"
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
                font-size: calc(10px * var(--ui-font-scale, 1));
                color: #80d8ff;
            }

            .actions {
                display: flex;
                gap: 6px;
            }

            .action {
                font-size: calc(11px * var(--ui-font-scale, 1));
                padding: 3px 10px;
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
        return getDungeonById(state.dungeonId)?.displayName ?? state.dungeonId;
    }

    protected pitLeaderLevel(state: PmdRunState): number {
        return state.pitParty?.[0]?.level ?? 5;
    }

    protected pick(action: 'resume' | 'abandon', state: PmdRunState): void {
        this.dialogRef.close({ action, state });
    }
}
