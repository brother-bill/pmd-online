import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { DIALOG_DATA, DialogRef } from '@angular/cdk/dialog';

export interface MoveReplaceData {
    speciesName: string;
    newMove: string;
    currentMoves: string[];
}

/**
 * Keep-4 move learning prompt (doc 03 §5): pick a move to forget for the
 * new one, or keep the current set. Closes with the forgotten move's name,
 * or null to skip learning.
 */
@Component({
    selector: 'app-move-replace-dialog',
    standalone: true,
    changeDetection: ChangeDetectionStrategy.OnPush,
    template: `
        <div class="panel" role="alertdialog" aria-label="Learn a new move">
            <h2 class="title">Learn {{ data.newMove }}?</h2>
            <p class="body">
                {{ data.speciesName }} wants to learn <strong>{{ data.newMove }}</strong> but
                already knows 4 moves. Forget which one?
            </p>
            <div class="moves">
                @for (move of data.currentMoves; track move) {
                <button
                    type="button"
                    class="action"
                    [attr.aria-label]="'Forget ' + move + ' and learn ' + data.newMove"
                    (click)="dialogRef.close(move)">
                    Forget {{ move }}
                </button>
                }
            </div>
            <button type="button" class="action skip" (click)="dialogRef.close(null)">
                Don't learn {{ data.newMove }}
            </button>
        </div>
    `,
    styles: [
        `
            .panel {
                width: 380px;
                background: rgba(16, 24, 48, 0.97);
                border: 3px solid #f8f8f8;
                border-radius: 8px;
                padding: 14px;
                font-family: 'Pokemon-MD', sans-serif;
                color: white;
                display: flex;
                flex-direction: column;
                gap: 8px;
            }

            .title {
                margin: 0;
                font-size: calc(16px * var(--ui-font-scale, 1));
            }

            .body {
                margin: 0;
                font-size: calc(13px * var(--ui-font-scale, 1));
                line-height: 1.5;
            }

            .moves {
                display: flex;
                flex-direction: column;
                gap: 4px;
            }

            .action {
                background: rgba(255, 255, 255, 0.12);
                border: 1px solid rgba(255, 255, 255, 0.35);
                border-radius: 4px;
                color: inherit;
                font: inherit;
                font-size: calc(13px * var(--ui-font-scale, 1));
                padding: 7px 12px;
                cursor: pointer;
                text-align: left;
            }

            .action:hover {
                background: rgba(255, 255, 255, 0.25);
            }

            .action.skip {
                opacity: 0.8;
                align-self: flex-end;
            }
        `,
    ],
})
export class MoveReplaceDialogComponent {
    protected readonly dialogRef = inject<DialogRef<string | null>>(DialogRef);
    protected readonly data = inject<MoveReplaceData>(DIALOG_DATA);
}
