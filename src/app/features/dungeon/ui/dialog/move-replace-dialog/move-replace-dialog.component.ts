import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import type { Provider } from '@angular/core';
import { PmdDialogFrameComponent } from '../../../../../shared/components/dialog/pmd-dialog-frame/pmd-dialog-frame.component';
import { MoveRowComponent } from '../../../../../shared/components/move-row/move-row.component';
import {
    moveRowAriaLabel,
    moveRowFacts,
    type MoveRowFacts,
    type MoveRowPp,
} from '../../../../../shared/components/move-row/move-row-label';
import { getPMDMove } from '../../../../../shared/lib/pokemon-data';
import { MoveWaitLineComponent } from '../../../../multiplayer/ui/move-wait-line.component';
import { LibGameButtonDirective } from '@singularity/ngx-ui';
import { TranslatePipe, TranslateService } from '@ngx-translate/core';
import { MOVE_REPLACE_DIALOG } from '../../../../../core/dialogs/move-replace.dialog';
import { injectDialogData, injectDialogRef, provideDialog } from '../../../../../core/services/dialog/dialog-key';

export type { MoveReplaceData } from '../../../../../core/dialogs/move-replace.dialog';

/** One "Forget" button: what its `app-move-row` draws, and the button's name. */
interface ForgetRow extends MoveRowFacts {
    readonly name: string;
    /**
     * The move's full PP, `now/max` at its max: the dialog is handed names,
     * not the body's spent PP, so this is the figure the move card shows.
     */
    readonly pp: MoveRowPp;
    /** "Forget Ember and learn Flamethrower, Ember, Fire, Special, power 40, 25 of 25 PP". */
    readonly aria: string;
}

/**
 * Keep-4 move learning prompt (doc 03 §5): pick a move to forget for the
 * new one, or keep the current set. Closes with the forgotten move's name,
 * or null to skip learning.
 *
 * Each Forget button draws its move as `app-move-row` (doc 85 §3, §10):
 * type badge, name, category glyph, power and PP in columns, so the four
 * read as a table and the player compares them before giving one up. The
 * button keeps its name (`story.moves.replace.forget-aria`) with the row's
 * words after it (`moveRowAriaLabel`), which say what the badge and the
 * glyph draw.
 */
@Component({
    selector: 'app-move-replace-dialog',
    standalone: true,
    changeDetection: ChangeDetectionStrategy.OnPush,
    imports: [LibGameButtonDirective, MoveRowComponent, MoveWaitLineComponent, PmdDialogFrameComponent, TranslatePipe],
    template: `
        <app-pmd-dialog-frame [label]="'story.moves.replace.label' | translate">
            <h2 class="title" pmdDialogHeader>{{ 'story.moves.replace.title' | translate: { move: data.newMove } }}</h2>
            <app-move-wait-line />
            <p class="body">
                {{ (data.home ? 'story.moves.replace.body-home' : 'story.moves.replace.body') | translate: { species: data.speciesName, move: data.newMove } }}
            </p>
            <div class="moves">
                @for (row of rows; track row.name) {
                <button
                    type="button"
                    libGameBtn variant="secondary" class="action forget"
                    [attr.aria-label]="row.aria"
                    (click)="dialogRef.close(row.name)">
                    <app-move-row
                        [name]="row.name"
                        [type]="row.type"
                        [category]="row.category"
                        [power]="row.power"
                        [pp]="row.pp" />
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

            /* The row fills the button, so the four columns line up. */
            .action.forget {
                display: flex;
                align-items: center;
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
    private readonly translate = inject(TranslateService);

    /** One row per move the Pokémon knows, in slot order. */
    protected readonly rows: readonly ForgetRow[] = this.data.currentMoves.map(name => this.forgetRow(name));

    private forgetRow(name: string): ForgetRow {
        const t = (key: string, params?: Record<string, unknown>): string => String(this.translate.instant(key, params));
        const full = getPMDMove(name).pp;
        const row = { name, ...moveRowFacts(name), pp: { now: full, max: full } };
        const forget = t('story.moves.replace.forget-aria', { move: name, newMove: this.data.newMove });
        return { ...row, aria: `${forget}, ${moveRowAriaLabel(row, t)}` };
    }
}

/**
 * `MOVE_REPLACE_DIALOG` is this component (the town's item use opens it by
 * key). Provided once, in `app.config.ts`.
 */
export function provideMoveReplaceDialog(): Provider {
    return provideDialog(MoveReplaceDialogComponent, { role: 'alertdialog', disableClose: true });
}
