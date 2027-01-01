import { ChangeDetectionStrategy, Component } from '@angular/core';
import type { Provider } from '@angular/core';
import { PmdDialogFrameComponent } from '../../../../../shared/components/dialog/pmd-dialog-frame/pmd-dialog-frame.component';
import { MoveBoxComponent } from '../../../../../shared/components/move-box/move-box.component';
import { MoveColumnsDirective } from '../../../../../shared/components/move-row/move-columns.directive';
import { moveRowFacts } from '../../../../../shared/components/move-row/move-row-label';
import { MoveWaitLineComponent } from '../../../../multiplayer/ui/move-wait-line.component';
import { LibGameButtonDirective } from '@singularity/ngx-ui';
import { TranslatePipe } from '@ngx-translate/core';
import { MOVE_REPLACE_DIALOG } from '../../../../../core/dialogs/move-replace.dialog';
import { injectDialogData, injectDialogRef, provideDialog } from '../../../../../core/services/dialog/dialog-key';

export type { MoveReplaceData } from '../../../../../core/dialogs/move-replace.dialog';

/** Each open prompt's boxes get their own DOM ids. */
let nextPromptId = 0;

/**
 * Keep-4 move learning prompt (doc 03 §5): pick a move to forget for the
 * new one, or keep the current set. Closes with the forgotten move's name,
 * or null to skip learning.
 *
 * ## The five moves, side by side (owner, 2026-12-29)
 *
 * A new player had to open the wiki to compare the moves. So the new move
 * and the four known ones are all on screen, each as the menus' own move box
 * (`app-move-box`, doc 85 §3, its `compare` form): name, type, category, power, accuracy, range,
 * PP and the effect. PP is the move's full PP: the dialog is handed names,
 * not the body's spent PP.
 *
 * The new move stands above the known ones, and the five are rows of one
 * table (owner, 2026-12-29): each fact is a column down all of them
 * (`appMoveColumns`). Up and Down walk the known ones in order.
 *
 * Each known move IS its Forget button: named "Forget Ember and learn
 * Flamethrower" and described by the box inside it. The group they are in is
 * described by the new move's box, so a screen reader hears what is offered
 * before the first Forget.
 */
@Component({
    selector: 'app-move-replace-dialog',
    standalone: true,
    changeDetection: ChangeDetectionStrategy.OnPush,
    imports: [LibGameButtonDirective, MoveBoxComponent, MoveColumnsDirective, MoveWaitLineComponent, PmdDialogFrameComponent, TranslatePipe],
    template: `
        <app-pmd-dialog-frame [label]="'story.moves.replace.label' | translate">
            <h2 class="title" pmdDialogHeader>{{ 'story.moves.replace.title' | translate: { move: data.newMove } }}</h2>
            <app-move-wait-line />
            <p class="body">
                {{ (data.home ? 'story.moves.replace.body-home' : 'story.moves.replace.body') | translate: { species: data.speciesName, move: data.newMove } }}
            </p>
            <div class="moves" [appMoveColumns]="columns">
                <div class="new">
                    <h3 class="heading">{{ 'story.moves.replace.new-heading' | translate }}</h3>
                    <app-move-box class="offer" [id]="newId" [move]="data.newMove" [user]="data.user" [compare]="true" size="compact" />
                </div>
                <div class="known" role="group" [attr.aria-labelledby]="knownId" [attr.aria-describedby]="newId">
                    <h3 class="heading" [id]="knownId">{{ 'story.moves.replace.known-heading' | translate }}</h3>
                    @for (name of data.currentMoves; track name; let i = $index) {
                    <button
                        type="button"
                        libGameBtn variant="card" class="forget"
                        [attr.aria-label]="'story.moves.replace.forget-aria' | translate: { move: name, newMove: data.newMove }"
                        [attr.aria-describedby]="moveId(i)"
                        (click)="dialogRef.close(name)">
                        <app-move-box [id]="moveId(i)" [move]="name" [user]="data.user" [compare]="true" size="compact" />
                    </button>
                    }
                </div>
            </div>
            <button
                pmdDialogFooter
                type="button"
                libGameBtn variant="secondary" class="skip"
                (click)="dialogRef.close(null)">
                {{ 'story.moves.replace.skip' | translate: { move: data.newMove } }}
            </button>
        </app-pmd-dialog-frame>
    `,
    styles: [
        `
            /* Room for the new move beside the four, bounded by the screen
               the zoomed pane has. */
            app-pmd-dialog-frame {
                width: min(600px, calc(var(--pmd-dialog-room-w, 96dvw) * var(--ui-dialog-zoom-inv, 0.3333)));
            }

            .title {
                margin: 0 0 2px;
                font-size: calc(16px * var(--ui-font-scale, 1));
            }

            .body {
                margin: 0 0 4px;
                font-size: calc(13px * var(--ui-font-scale, 1));
                line-height: 1.15;
            }

            /* The new move over the four, one table of five rows. */
            .moves {
                --move-edge: var(--lib-game-btn-card-border-width, var(--lib-game-btn-border-width, 2px));

                display: flex;
                flex-direction: column;
                gap: 4px;
            }

            .known {
                display: flex;
                flex-direction: column;
                gap: 3px;
                min-width: 0;
            }

            .heading {
                margin: 0 0 2px;
                font-size: max(var(--ui-text-floor, 0px), calc(12px * var(--ui-font-scale, 1)));
                font-weight: normal;
                line-height: 1.2;
                color: var(--pmd-info);
            }

            .known .heading {
                margin: 0;
            }

            app-move-box {
                font-size: max(var(--ui-text-floor, 0px), calc(11px * var(--ui-font-scale, 1)));
                line-height: 1.15;
            }

            /* The offer is read, never pressed: an edge and no button fill.
               The same inset as a button's, so its columns are theirs. */
            .offer {
                padding: 5px 8px;
                border: var(--move-edge) solid transparent;
                box-shadow: inset 3px 0 0 var(--pmd-info);
            }

            .forget {
                padding: 5px 8px;
            }

            .skip {
                align-self: flex-end;
                padding: 7px 12px;
                font-size: calc(13px * var(--ui-font-scale, 1));
            }
        `,
    ],
})
export class MoveReplaceDialogComponent {
    static readonly dialogKey = MOVE_REPLACE_DIALOG;

    protected readonly dialogRef = injectDialogRef(MOVE_REPLACE_DIALOG);
    protected readonly data = injectDialogData(MOVE_REPLACE_DIALOG);

    /** The five rows the columns are cut for: the new move and the known ones. */
    protected readonly columns = [this.data.newMove, ...this.data.currentMoves].map(name => ({
        name,
        type: moveRowFacts(name, this.data.user).type,
    }));

    private readonly id = `move-replace-${nextPromptId++}`;
    protected readonly newId = `${this.id}-new`;
    protected readonly knownId = `${this.id}-known`;

    /** The DOM id of a known move's box, by slot. */
    protected moveId(slot: number): string {
        return `${this.id}-move-${slot}`;
    }
}

/**
 * `MOVE_REPLACE_DIALOG` is this component (the town's item use opens it by
 * key). Provided once, in `app.config.ts`.
 */
export function provideMoveReplaceDialog(): Provider {
    return provideDialog(MoveReplaceDialogComponent, { role: 'alertdialog', disableClose: true });
}
