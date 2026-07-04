import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { DIALOG_DATA, DialogRef } from '@angular/cdk/dialog';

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
    template: `
        <div class="confirm-panel" role="alertdialog" [attr.aria-label]="data.title">
            <h2 class="title">{{ data.title }}</h2>
            <p class="body">{{ data.body }}</p>
            <div class="actions">
                <button type="button" class="action" (click)="dialogRef.close(true)">
                    {{ data.confirmLabel ?? 'Yes' }}
                </button>
                <button type="button" class="action" (click)="dialogRef.close(false)">
                    {{ data.cancelLabel ?? 'No' }}
                </button>
            </div>
        </div>
    `,
    styles: [
        `
            .confirm-panel {
                width: 360px;
                background: rgba(16, 24, 48, 0.97);
                border: 3px solid #f8f8f8;
                border-radius: 8px;
                padding: 16px;
                font-family: 'Pokemon-MD', sans-serif;
                color: white;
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

            .action {
                background: rgba(255, 255, 255, 0.12);
                border: 1px solid rgba(255, 255, 255, 0.35);
                border-radius: 4px;
                color: inherit;
                font: inherit;
                padding: 6px 16px;
                cursor: pointer;
            }

            .action:hover {
                background: rgba(255, 255, 255, 0.25);
            }
        `,
    ],
})
export class ConfirmDialogComponent {
    protected readonly dialogRef = inject<DialogRef<boolean>>(DialogRef);
    protected readonly data = inject<ConfirmData>(DIALOG_DATA);
}
