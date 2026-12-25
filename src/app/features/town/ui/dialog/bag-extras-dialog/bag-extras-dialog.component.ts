import { ChangeDetectionStrategy, Component, inject, signal } from '@angular/core';
import { DIALOG_DATA, DialogRef } from '@angular/cdk/dialog';
import { TranslationService } from '@singularity/ngx-utils';
import { LibGameButtonDirective } from '@singularity/ngx-ui';
import type { MovedExtra } from '../../../../../core/services/save/save.service';
import { PAGE_LANGUAGE } from '../../../../../core/services/i18n/page-language';
import { PmdDialogFrameComponent } from '../../../../../shared/components/dialog/pmd-dialog-frame/pmd-dialog-frame.component';
import { ItemIconComponent } from '../../../../../shared/components/item-icon/item-icon.component';
import { hasItemIcon } from '../../../../../shared/lib/items/item-icon';
import { itemNameLang, itemNameText } from '../../../../../shared/lib/items/item-name';

/** What left the bag for storage on this visit, a row an item. */
export interface BagExtrasData {
    readonly moved: readonly MovedExtra[];
}

/**
 * "Extra items moved to storage" (doc 104 §7): the ONE message for everything
 * the square moved out of a bag that had more stacks than slots. A row says how many copies
 * went, and how many of them are locked because storage is full.
 *
 * It asks nothing, so Continue, Escape, the pad's B and the frame's X all
 * close it. Focus opens parked on the heading (no ring), so a screen reader
 * reads the heading, then the list.
 */
@Component({
    selector: 'app-bag-extras-dialog',
    standalone: true,
    changeDetection: ChangeDetectionStrategy.OnPush,
    imports: [ItemIconComponent, LibGameButtonDirective, PmdDialogFrameComponent],
    template: `
        <app-pmd-dialog-frame [label]="t('story.bag.limit.moved.title')">
            <h2 class="title" pmdDialogHeader tabindex="-1" data-lib-focus-target cdkFocusInitial [id]="headingId">
                {{ t('story.bag.limit.moved.title') }}
            </h2>
            <p class="intro">{{ t('story.bag.limit.moved.intro') }}</p>
            <ul class="extras" [attr.aria-labelledby]="headingId">
                @for (row of rows; track row.itemId) {
                    <li class="extra">
                        <span class="art" aria-hidden="true">
                            @if (showsIcon(row.itemId)) {
                                <app-item-icon [itemId]="row.itemId" (failed)="iconFailed(row.itemId)" />
                            }
                        </span>
                        <span [attr.lang]="row.lang">{{ row.text }}</span>
                        @if (row.locked) {
                            <!-- The space keeps the two apart where the gap is not drawn -->
                            <span class="locked">{{ ' ' + row.locked }}</span>
                        }
                    </li>
                }
            </ul>
            <div class="actions" pmdDialogFooter>
                <button type="button" libGameBtn variant="secondary" (click)="dialogRef.close()">
                    {{ t('story.bag.limit.moved.continue') }}
                </button>
            </div>
        </app-pmd-dialog-frame>
    `,
    styles: [
        `
            /* Screen space (a CDK pane): real px and an explicit line-height
               for the body text; the heading's comes from styles.scss. */
            app-pmd-dialog-frame {
                width: 400px;
                max-height: calc(80dvh * var(--ui-dialog-zoom-inv, 0.3333));
            }

            .intro {
                margin: 0 0 6px;
                font-size: 0.8125rem;
                line-height: 1.25;
            }

            .extras {
                margin: 0;
                padding: 0;
                list-style: none;
            }

            .extra {
                display: flex;
                flex-wrap: wrap;
                align-items: center;
                gap: 2px 6px;
                padding: 4px 0;
                font-size: 0.8125rem;
                line-height: 1.25;
            }

            .art {
                display: inline-flex;
                flex: none;
                width: 1.4em;
                height: 1.4em;
            }

            .art app-item-icon {
                width: 100%;
                height: 100%;
            }

            .locked {
                color: var(--pmd-warn);
            }

            .actions {
                display: flex;
                justify-content: flex-end;
            }
        `,
    ],
})
export class BagExtrasDialogComponent {
    private readonly trans = inject(TranslationService);
    private readonly language = inject(PAGE_LANGUAGE);
    protected readonly dialogRef = inject<DialogRef<void>>(DialogRef);
    protected readonly headingId = 'bag-extras-heading';

    protected readonly rows = inject<BagExtrasData>(DIALOG_DATA).moved.map(({ itemId, qty, locked }) => ({
        itemId,
        text: this.t('story.bag.limit.moved.row', {
            item: itemNameText(itemId, (key, params) => this.t(key, params)),
            count: qty,
        }),
        lang: itemNameLang(itemId, this.language()),
        locked: locked > 0 ? this.t('story.bag.limit.locked', { count: locked }) : '',
    }));

    /** Items whose picture would not load: the name stands alone. */
    private readonly brokenIcons = signal<ReadonlySet<string>>(new Set());

    protected showsIcon(itemId: string): boolean {
        return hasItemIcon(itemId) && !this.brokenIcons().has(itemId);
    }

    protected iconFailed(itemId: string): void {
        this.brokenIcons.update(ids => new Set(ids).add(itemId));
    }

    protected t(key: string, params?: Record<string, string | number>): string {
        const value = this.trans.instant(key, params);
        return typeof value === 'string' ? value : key;
    }
}
