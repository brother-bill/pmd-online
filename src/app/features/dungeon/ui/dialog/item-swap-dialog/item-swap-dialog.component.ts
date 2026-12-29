import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { DIALOG_DATA, DialogRef } from '@angular/cdk/dialog';
import { TranslationService } from '@singularity/ngx-utils';
import { translateLine, type LogLine } from '../../../../../shared/lib/log-line/log-line';
import { itemNameText } from '../../../../../shared/lib/items/item-name';
import { itemSentence, type ItemSentence } from '../../../../../shared/lib/items/item-sentence';
import { ItemMentionComponent } from '../../../../../shared/components/item-icon/item-mention.component';
import { bagTmFacts } from '../../../../../shared/components/bag-row/bag-row-label';
import { MoveBoxComponent } from '../../../../../shared/components/move-box/move-box.component';
import { PmdDialogFrameComponent } from '../../../../../shared/components/dialog/pmd-dialog-frame/pmd-dialog-frame.component';
import { LibGameButtonDirective } from '@singularity/ngx-ui';

export interface ItemSwapData {
    /** The item on the floor tile. */
    newItemKey: string;
    /**
     * The same item with its article, for the sentence that names "a" one
     * ("You stepped on an Apple…"): `indefiniteItem(itemKey)`, resolved here
     * in the active language like any nested log param.
     */
    newItem: LogLine;
    /** The item was kept from a Trawl (doc 95 §4), not stepped on: the sentence says so. */
    trawled?: boolean;
    /**
     * Current bag stacks the player may swap away, in bag order. `index` is
     * the SLOT, because one item id can own several stacks now (doc 30
     * §1.4) — the row the player clicked is the one that gets traded, not
     * whichever stack of that item the engine happens to find first.
     *
     * Sticky stacks are filtered out upstream: they cannot be dropped, so
     * offering them would be offering a button that does nothing.
     */
    bag: { index: number; itemKey: string; count: number }[];
    /**
     * Bag slots in use and the bag's cap — `capacity.bag`, the same count
     * the menus show. Slots, not rows: sticky stacks are left out of `bag`
     * but still take room, so `bag.length` would undercount.
     */
    used: number;
    max: number;
}

/**
 * Full-bag step-over prompt (doc 06 §3.1, classic PMD): swap a carried
 * stack onto the tile for the new item, or leave the new item behind. A TM
 * on the floor says what its move does (`app-move-box`, owner 2026-12-29).
 * Closes with the swapped stack's bag slot index, or null to leave it.
 */
@Component({
    selector: 'app-item-swap-dialog',
    standalone: true,
    changeDetection: ChangeDetectionStrategy.OnPush,
    imports: [ItemMentionComponent, LibGameButtonDirective, MoveBoxComponent, PmdDialogFrameComponent],
    template: `
        <app-pmd-dialog-frame [label]="t('dungeon.swap.label')">
            <h2 class="title" pmdDialogHeader>{{ t('dungeon.swap.title') }}</h2>
            <!-- The glyphs are for the eye; the sentence is what is read -->
            <p class="capacity" pmdDialogHeader>
                <span aria-hidden="true">{{ t('capacity.bag', fill) }}</span>
                <span class="sr-only">{{ t('capacity.aria.bag', fill) }}</span>
            </p>
            @let line = body();
            <p class="body">{{ line.before }}<app-item-mention [itemId]="data.newItemKey">{{ newItem() }}</app-item-mention>{{ line.after }}</p>
            @if (newMove; as move) {
            <app-move-box class="move" size="compact" [move]="move" [whole]="true" />
            }
            <div class="items">
                @for (row of data.bag; track row.index) {
                <button
                    type="button"
                    libGameBtn variant="secondary" class="action"
                    [attr.aria-label]="
                        t('dungeon.swap.ariaLabel', { name: itemName(row.itemKey), item: itemName(data.newItemKey) })
                    "
                    (click)="dialogRef.close(row.index)">
                    <app-item-mention [itemId]="row.itemKey">{{ t('dungeon.swap.swap', { name: itemName(row.itemKey) }) }}</app-item-mention>
                    @if (row.count > 1) { ×{{ row.count }} }
                </button>
                }
            </div>
            <button
                pmdDialogFooter
                type="button"
                libGameBtn variant="secondary" class="action skip"
                (click)="dialogRef.close(null)">
                {{ t('dungeon.swap.leave', { item: itemName(data.newItemKey) }) }}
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
                margin: 0 0 4px;
                font-size: calc(16px * var(--ui-font-scale, 1));
            }

            .capacity {
                margin: 0 0 8px;
                font-size: max(var(--ui-text-floor, 0px), calc(11px * var(--ui-font-scale, 1)));
                line-height: 1.5;
                color: var(--pmd-gold-bright);
                white-space: nowrap;
            }

            .sr-only {
                position: absolute;
                width: 1px;
                height: 1px;
                overflow: hidden;
                clip: rect(0 0 0 0);
                white-space: nowrap;
            }

            .body {
                margin: 0 0 8px;
                font-size: calc(13px * var(--ui-font-scale, 1));
                line-height: 1.5;
            }

            .move {
                margin: 0 0 8px;
                font-size: max(var(--ui-text-floor, 0px), calc(11px * var(--ui-font-scale, 1)));
                line-height: 1.35;
                color: var(--pmd-info);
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
    private readonly trans = inject(TranslationService);

    /** The move the TM on the floor teaches, or null for any other item. */
    protected readonly newMove = bagTmFacts(this.data.newItemKey)?.move ?? null;

    protected readonly fill = { used: this.data.used, max: this.data.max };

    protected t(key: string, params?: Record<string, string | number>): string {
        return String(this.trans.instant(key, params));
    }

    protected itemName(itemKey: string): string {
        return itemNameText(itemKey, (key, params) => this.t(key, params));
    }

    /** The sentence, cut around the new item so its picture sits beside its name. */
    protected body(): ItemSentence {
        const key = this.data.trawled ? 'dungeon.swap.body_trawl' : 'dungeon.swap.body';
        return itemSentence(key, {}, (k, params) => this.t(k, params));
    }

    protected newItem(): string {
        return translateLine(this.data.newItem, (key, params) => this.t(key, params));
    }
}
