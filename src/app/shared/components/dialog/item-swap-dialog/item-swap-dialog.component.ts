import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { DIALOG_DATA, DialogRef } from '@angular/cdk/dialog';

export interface ItemSwapData {
    /** Name of the item on the floor tile. */
    newItemName: string;
    /** Current bag stacks the player may swap away. */
    bag: { itemKey: string; name: string; count: number }[];
}

/**
 * Full-bag step-over prompt (doc 06 §3.1, classic PMD): swap a carried
 * stack onto the tile for the new item, or leave the new item behind.
 * Closes with the swapped stack's itemKey, or null to leave it.
 */
@Component({
    selector: 'app-item-swap-dialog',
    standalone: true,
    changeDetection: ChangeDetectionStrategy.OnPush,
    template: `
        <div class="panel" role="alertdialog" aria-label="Bag is full">
            <h2 class="title">Bag full!</h2>
            <p class="body">
                You stepped on a <strong>{{ data.newItemName }}</strong> but your bag has no
                room. Swap something for it?
            </p>
            <div class="items">
                @for (row of data.bag; track row.itemKey) {
                <button
                    type="button"
                    class="action"
                    [attr.aria-label]="'Swap ' + row.name + ' for ' + data.newItemName"
                    (click)="dialogRef.close(row.itemKey)">
                    Swap {{ row.name }} @if (row.count > 1) { ×{{ row.count }} }
                </button>
                }
            </div>
            <button type="button" class="action skip" (click)="dialogRef.close(null)">
                Leave the {{ data.newItemName }}
            </button>
        </div>
    `,
    styles: [
        `
            .panel {
                width: 380px;
                max-height: calc(70dvh * var(--ui-dialog-zoom-inv, 0.3333));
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

            .items {
                display: flex;
                flex-direction: column;
                gap: 4px;
                overflow-y: auto;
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
export class ItemSwapDialogComponent {
    protected readonly dialogRef = inject<DialogRef<string | null>>(DialogRef);
    protected readonly data = inject<ItemSwapData>(DIALOG_DATA);
}
