import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { DIALOG_DATA, DialogRef } from '@angular/cdk/dialog';
import {
    LibGameMenuComponent,
    LibGameMenuRowDirective,
    type LibGameMenuOption,
    type LibGameMenuSelectEvent,
} from '@singularity/ngx-ui';
import { TranslationService } from '@singularity/ngx-utils';
import { bagRowAriaLabel, bagTmFacts } from '../../../../../shared/components/bag-row/bag-row-label';
import { BagRowComponent } from '../../../../../shared/components/bag-row/bag-row.component';
import { ItemBoxComponent } from '../../../../../shared/components/bag-row/item-box.component';
import { PmdDialogFrameComponent } from '../../../../../shared/components/dialog/pmd-dialog-frame/pmd-dialog-frame.component';
import { describeItem } from '../../../../../shared/config/item-registry';
import { BAG_ROW_ART_PX } from '../../../../../shared/config/list-rows.config';
import { itemNameText } from '../../../../../shared/lib/items/item-name';
import { PAGE_LANGUAGE } from '../../../../../core/services/i18n/page-language';

export interface TrawlPickData {
    /** What came to the leader, in the floor's scan order (`DungeonStateManager.takeLyingItems`). */
    readonly items: readonly { readonly itemKey: string; readonly count: number }[];
}

/** One gathered item as its row and the box under the list read it. */
interface TrawlRow {
    readonly itemKey: string;
    readonly name: string;
    readonly count: number;
}

/** One dialog is open at a time, but a closing one can overlap the next. */
let nextBoxId = 0;

/**
 * Trawl's pick (doc 95 §4): every item that lay on the floor, one
 * `lib-game-menu` row each (the bag's own row, `app-bag-row`), then "Keep
 * none". The box under the list says what the item under the cursor does,
 * as the bag's does, because the pick is a decision. Closes with the index
 * of the item kept, or null for none.
 *
 * Arrows, Home/End and typeahead from the keyboard, Enter and Space on the
 * row; the d-pad, stick and A from the pad, through the dialog's own bridge
 * (`DialogService`: the list is its arrow owner, so the menu's own pad
 * actions are off and one press is one move); a tap. It is opened with
 * `disableClose`: Escape and B do nothing, because the rest are gone for the
 * floor and a stray press on arrival must not cost the pick. Taking nothing
 * is its own row.
 */
@Component({
    selector: 'app-trawl-pick-dialog',
    standalone: true,
    changeDetection: ChangeDetectionStrategy.OnPush,
    imports: [
        PmdDialogFrameComponent,
        LibGameMenuComponent,
        LibGameMenuRowDirective,
        BagRowComponent,
        ItemBoxComponent,
    ],
    template: `
        <app-pmd-dialog-frame [label]="t('dungeon.trawl.title')">
            <h2 class="title" pmdDialogHeader>{{ t('dungeon.trawl.title') }}</h2>
            <p class="hint">{{ t('dungeon.trawl.hint') }}</p>

            <div class="items" data-pmd-arrow-owner>
                <lib-game-menu
                    [options]="options()"
                    [(activeIndex)]="cursor"
                    [ariaLabel]="t('dungeon.trawl.title')"
                    [gamepadEnabled]="false"
                    [activeDescribedBy]="boxId"
                    (selected)="pick($event)">
                    <ng-template [libGameMenuRow]="options()" let-row>
                        @if (row.value; as item) {
                        <app-bag-row [itemId]="item.itemKey" [name]="item.name" [count]="item.count" [artPx]="artPx" />
                        } @else {
                        <span>{{ row.label }}</span>
                        }
                    </ng-template>
                </lib-game-menu>
            </div>

            <!-- One height whatever the cursor is on, so the list never moves. -->
            <div class="box" pmdDialogFooter [attr.id]="boxId">
                @if (current(); as item) {
                <app-item-box [itemId]="item.itemKey" [name]="item.name" [description]="describe(item.itemKey)" />
                } @else {
                {{ t('dungeon.trawl.none_hint') }}
                }
            </div>
        </app-pmd-dialog-frame>
    `,
    styles: [
        `
            app-pmd-dialog-frame {
                width: 420px;
                max-height: calc(78dvh * var(--ui-dialog-zoom-inv, 0.3333));
            }

            .title {
                margin: 0 0 2px;
                font-size: calc(18px * var(--ui-font-scale, 1));
            }

            .hint,
            .box {
                font-size: max(var(--ui-text-floor, 0px), calc(11px * var(--ui-font-scale, 1)));
                line-height: 1.35;
            }

            .hint {
                margin: 0 0 8px;
                opacity: 0.8;
            }

            /* The frame's own padding is the list's margin, so more rows show;
               each is a 44 CSS px target whatever the pane's zoom. */
            .items {
                --lib-game-menu-border-width: 0;
                --lib-game-menu-item-min-height: calc(44px * var(--ui-dialog-zoom-inv, 0.3333));
            }

            /* ITEM_BOX_LINES (6) lines of its own text, the bag's box. */
            .box {
                height: calc(6 * 1.35em);
                overflow: hidden;
            }

            .box app-item-box {
                height: 100%;
            }
        `,
    ],
})
export class TrawlPickDialogComponent {
    private readonly dialogRef = inject<DialogRef<number | null>>(DialogRef);
    private readonly data = inject<TrawlPickData>(DIALOG_DATA);
    private readonly trans = inject(TranslationService);
    /** Read by `t()`, so everything it translates follows a language switch. */
    private readonly language = inject(PAGE_LANGUAGE);

    protected readonly artPx = BAG_ROW_ART_PX;
    protected readonly boxId = `trawl-item-box-${nextBoxId++}`;
    protected readonly describe = describeItem;
    protected readonly cursor = signal(0);

    protected readonly rows = computed<readonly TrawlRow[]>(() =>
        this.data.items.map(({ itemKey, count }) => ({
            itemKey,
            count,
            name: itemNameText(itemKey, (key, params) => this.t(key, params)),
        })),
    );

    /** The item under the cursor, or undefined on "Keep none". */
    protected readonly current = computed<TrawlRow | undefined>(() => this.rows()[this.cursor()]);

    protected readonly options = computed<LibGameMenuOption<TrawlRow>[]>(() => [
        ...this.rows().map(row => ({
            label: row.name,
            value: row,
            ariaLabel: bagRowAriaLabel(
                `${row.name}, ${row.count}`,
                { tmType: bagTmFacts(row.itemKey)?.type ?? null },
                (key, params) => this.t(key, params),
            ),
        })),
        { label: this.t('dungeon.trawl.none') },
    ]);

    protected t(key: string, params?: object): string {
        this.language();
        return String(this.trans.instant(key, params));
    }

    protected pick(event: LibGameMenuSelectEvent<TrawlRow>): void {
        this.dialogRef.close(event.option.value ? event.index : null);
    }
}
