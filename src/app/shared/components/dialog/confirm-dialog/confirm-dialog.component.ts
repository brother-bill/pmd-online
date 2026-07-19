import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { DIALOG_DATA, DialogRef } from '@angular/cdk/dialog';
import { PmdDialogFrameComponent } from '../pmd-dialog-frame/pmd-dialog-frame.component';

export interface ConfirmData {
    title: string;
    body: string;
    confirmLabel?: string;
    cancelLabel?: string;
}

/** Small PMD-styled yes/no dialog; closes with true/false. */
@Component({
    selector: 'app-confirm-dialog',
    standalone: true,
    changeDetection: ChangeDetectionStrategy.OnPush,
    imports: [PmdDialogFrameComponent],
    template: `
        <app-pmd-dialog-frame role="alertdialog" [attr.aria-label]="data.title">
            <h2 class="title">{{ data.title }}</h2>
            <p class="body">{{ data.body }}</p>
            <div class="actions" pmdDialogFooter>
                <button type="button" class="pmd-button" (click)="dialogRef.close(true)">
                    {{ data.confirmLabel ?? 'Yes' }}
                </button>
                <button type="button" class="pmd-button" (click)="dialogRef.close(false)">
                    {{ data.cancelLabel ?? 'No' }}
                </button>
            </div>
        </app-pmd-dialog-frame>
    `,
    styles: [
        `
            app-pmd-dialog-frame {
                width: 360px;
            }

            .title {
                margin: 0 0 8px;
                font-size: calc(16px * var(--ui-font-scale, 1));
            }

            .body {
                margin: 0 0 14px;
                font-size: calc(13px * var(--ui-font-scale, 1));
                line-height: 1.5;
            }

            .actions {
                display: flex;
                gap: 8px;
                justify-content: flex-end;
            }
        `,
    ],
})
export class ConfirmDialogComponent {
    protected readonly dialogRef = inject<DialogRef<boolean>>(DialogRef);
    protected readonly data = inject<ConfirmData>(DIALOG_DATA);
}
