import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { DIALOG_DATA, DialogRef } from '@angular/cdk/dialog';
import { firstValueFrom } from 'rxjs';
import { LibGameButtonDirective } from '@singularity/ngx-ui';
import type { DialogService } from '../../../../../core/services/dialog/dialog.service';
import { PmdDialogFrameComponent } from '../../../../../shared/components/dialog/pmd-dialog-frame/pmd-dialog-frame.component';

/** What the Weekly Trial's question can be answered with. */
export type SeededChoice = 'rewarded' | 'practice' | 'retry';

/** The question, and its answers in reading order. Words, already translated. */
export interface SeededChoiceData {
    readonly title: string;
    /** What the answers mean; absent where the words before it have said so. */
    readonly body?: string;
    readonly choices: readonly { readonly id: SeededChoice; readonly label: string }[];
}

/**
 * The Weekly Trial's question before an attempt starts (doc 87 §10.3):
 * Rewarded attempt or Practice, and after a rewarded open that did not
 * happen, Try again or Practice. Every answer is a `libGameBtn` in the
 * footer, so keyboard, pad and touch press them alike.
 *
 * Not `DialogService.confirm`: there No is an answer. Here both answers can
 * start a run, so leaving has to be a third thing: the frame's X, Escape and
 * B close it with nothing, and nothing starts.
 */
@Component({
    selector: 'app-seeded-choice-dialog',
    standalone: true,
    changeDetection: ChangeDetectionStrategy.OnPush,
    imports: [LibGameButtonDirective, PmdDialogFrameComponent],
    template: `
        <app-pmd-dialog-frame [label]="data.title">
            <h2 class="title" pmdDialogHeader>{{ data.title }}</h2>
            @if (data.body) {
            <p class="body" data-testid="seeded-choice-body">{{ data.body }}</p>
            }
            <div class="actions" pmdDialogFooter>
                @for (choice of data.choices; track choice.id; let first = $first) {
                <button
                    type="button"
                    libGameBtn
                    variant="secondary"
                    [attr.data-testid]="'seeded-choice-' + choice.id"
                    [attr.cdkFocusInitial]="first ? '' : null"
                    (click)="dialogRef.close(choice.id)"
                >
                    {{ choice.label }}
                </button>
                }
            </div>
        </app-pmd-dialog-frame>
    `,
    styles: [
        `
            app-pmd-dialog-frame {
                width: 400px;
            }

            .title {
                margin: 0;
                font-size: calc(16px * var(--ui-font-scale, 1));
            }

            .body {
                margin: 0 0 calc(14px * var(--ui-chrome, 1));
                font-size: calc(13px * var(--ui-font-scale, 1));
                line-height: 1.5;
            }

            .actions {
                display: flex;
                flex-wrap: wrap;
                gap: var(--ui-space-4);
                justify-content: flex-end;
            }
        `,
    ],
})
export class SeededChoiceDialogComponent {
    protected readonly dialogRef = inject<DialogRef<SeededChoice>>(DialogRef);
    protected readonly data = inject<SeededChoiceData>(DIALOG_DATA);
}

/** Ask it over whatever is open; undefined when the player left without an answer. */
export function askSeededChoice(dialogs: DialogService, data: SeededChoiceData): Promise<SeededChoice | undefined> {
    const ref = dialogs.open<SeededChoiceDialogComponent, SeededChoiceData, SeededChoice>(
        SeededChoiceDialogComponent,
        { data },
        // The press that raised it must not answer it (`ConfirmGrace`).
        { prompt: true },
    );
    return firstValueFrom(ref.closed);
}
