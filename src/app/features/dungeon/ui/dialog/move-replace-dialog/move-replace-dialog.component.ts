import { ChangeDetectionStrategy, Component } from '@angular/core';
import type { Provider } from '@angular/core';
import { PmdDialogFrameComponent } from '../../../../../shared/components/dialog/pmd-dialog-frame/pmd-dialog-frame.component';
import { LibGameButtonDirective } from '@singularity/ngx-ui';
import { TranslatePipe } from '@ngx-translate/core';
import { MOVE_REPLACE_DIALOG } from '../../../../../core/dialogs/move-replace.dialog';
import { injectDialogData, injectDialogRef, provideDialog } from '../../../../../core/services/dialog/dialog-key';

export type { MoveReplaceData } from '../../../../../core/dialogs/move-replace.dialog';

/**
 * Keep-4 move learning prompt (doc 03 §5): pick a move to forget for the
 * new one, or keep the current set. Closes with the forgotten move's name,
 * or null to skip learning.
 */
@Component({
    selector: 'app-move-replace-dialog',
    standalone: true,
    changeDetection: ChangeDetectionStrategy.OnPush,
    imports: [LibGameButtonDirective, PmdDialogFrameComponent, TranslatePipe],
    template: `
        <app-pmd-dialog-frame [label]="'story.moves.replace.label' | translate">
            <h2 class="title" pmdDialogHeader>{{ 'story.moves.replace.title' | translate: { move: data.newMove } }}</h2>
            <p class="body">
                {{ (data.home ? 'story.moves.replace.body-home' : 'story.moves.replace.body') | translate: { species: data.speciesName, move: data.newMove } }}
            </p>
            <div class="moves">
                @for (move of data.currentMoves; track move) {
                <button
                    type="button"
                    libGameBtn variant="secondary" class="action"
                    [attr.aria-label]="'story.moves.replace.forget-aria' | translate: { move, newMove: data.newMove }"
                    (click)="dialogRef.close(move)">
                    {{ 'story.moves.replace.forget' | translate: { move } }}
                </button>
                }
            </div>
            <button
                pmdDialogFooter
                type="button"
                libGameBtn variant="secondary" class="action skip"
                (click)="dialogRef.close(null)">
                {{ 'story.moves.replace.skip' | translate: { move: data.newMove } }}
            </button>
        </app-pmd-dialog-frame>
    `,
    styles: [
        `
            app-pmd-dialog-frame {
                width: 380px;
            }

            .title {
                margin: 0 0 8px;
                font-size: calc(16px * var(--ui-font-scale, 1));
            }

            .body {
                margin: 0 0 8px;
                font-size: calc(13px * var(--ui-font-scale, 1));
                line-height: 1.5;
            }

            .moves {
                display: flex;
                flex-direction: column;
                gap: 4px;
            }

            .action {
                font-size: calc(13px * var(--ui-font-scale, 1));
                padding: 7px 12px;
                text-align: left;
            }

            .action.skip {
                opacity: 0.8;
                align-self: flex-end;
                margin-top: 8px;
            }
        `,
    ],
})
export class MoveReplaceDialogComponent {
    static readonly dialogKey = MOVE_REPLACE_DIALOG;

    protected readonly dialogRef = injectDialogRef(MOVE_REPLACE_DIALOG);
    protected readonly data = injectDialogData(MOVE_REPLACE_DIALOG);
}

/**
 * `MOVE_REPLACE_DIALOG` is this component (the town's item use opens it by
 * key). Provided once, in `app.config.ts`.
 */
export function provideMoveReplaceDialog(): Provider {
    return provideDialog(MoveReplaceDialogComponent, { role: 'alertdialog', disableClose: true });
}
