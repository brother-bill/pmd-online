import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { DIALOG_DATA, DialogRef } from '@angular/cdk/dialog';
import { PmdDialogFrameComponent } from '../pmd-dialog-frame/pmd-dialog-frame.component';

export interface ItemSwapData {
    /** Name of the item on the floor tile. */
    newItemName: string;
    /**
     * Current bag stacks the player may swap away, in bag order. `index` is
     * the SLOT, because one item id can own several stacks now (doc 30
     * §1.4) — the row the player clicked is the one that gets traded, not
     * whichever stack of that item the engine happens to find first.
     *
     * Sticky stacks are filtered out upstream: they cannot be dropped, so
     * offering them would be offering a button that does nothing.
     */
    bag: { index: number; itemKey: string; name: string; count: number }[];
}

/**
 * Full-bag step-over prompt (doc 06 §3.1, classic PMD): swap a carried
 * stack onto the tile for the new item, or leave the new item behind.
 * Closes with the swapped stack's bag slot index, or null to leave it.
 */
@Component({
    selector: 'app-item-swap-dialog',
    standalone: true,
    changeDetection: ChangeDetectionStrategy.OnPush,
    imports: [PmdDialogFrameComponent],
    template: `
        <app-pmd-dialog-frame label="Bag is full">
            <h2 class="title" pmdDialogHeader>Bag full!</h2>
            <p class="body">
                You stepped on a <strong>{{ data.newItemName }}</strong> but your bag has no
                room. Swap something for it?
            </p>
            <div class="items">
                @for (row of data.bag; track row.index) {
                <button
                    type="button"
                    class="pmd-button action"
                    [attr.aria-label]="'Swap ' + row.name + ' for ' + data.newItemName"
                    (click)="dialogRef.close(row.index)">
                    Swap {{ row.name }} @if (row.count > 1) { ×{{ row.count }} }
                </button>
                }
            </div>
            <button
                pmdDialogFooter
                type="button"
                class="pmd-button action skip"
                (click)="dialogRef.close(null)">
                Leave the {{ data.newItemName }}
            </button>
        </app-pmd-dialog-frame>
    `,
    styles: [
        `
            app-pmd-dialog-frame {
                width: 380px;
                max-height: calc(70dvh * var(--ui-dialog-zoom-inv, 0.3333));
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

            .items {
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
export class ItemSwapDialogComponent {
    protected readonly dialogRef = inject<DialogRef<number | null>>(DialogRef);
    protected readonly data = inject<ItemSwapData>(DIALOG_DATA);
}
