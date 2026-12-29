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

/** What left the bag for storage, a row an item. */
export interface BagExtrasData {
    readonly moved: readonly MovedExtra[];
    /**
     * The bag had more stacks than `slots`, the team is setting out with one
     * stack of each item, or permanent boosts above their limit came back.
     */
    readonly why: 'slots' | 'set-out' | 'boost-limit';
}

/** Each reason's heading and first line. Static keys so `validate:story-keys` can see them. */
const WORDS: Readonly<Record<BagExtrasData['why'], { title: string; intro: string }>> = {
    slots: { title: 'story.bag.limit.moved.title', intro: 'story.bag.limit.moved.intro' },
    'set-out': { title: 'story.bag.limit.moved.title', intro: 'story.bag.limit.moved.set-out' },
    'boost-limit': { title: 'story.boost_limit.returned.title', intro: 'story.boost_limit.returned.intro' },
};

/**
 * "Extra items moved to storage" (doc 104 §7): the ONE message for everything
 * the square moved out of the bag, and why, and for what permanent boosts
 * above their limit came back as. A row says how many copies went,
 * and how many of them are locked because storage is full.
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
        <app-pmd-dialog-frame [label]="title">
            <h2 class="title" pmdDialogHeader tabindex="-1" data-lib-focus-target cdkFocusInitial [id]="headingId">
                {{ title }}
            </h2>
            <p class="intro">{{ intro }}</p>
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

    private readonly data = inject<BagExtrasData>(DIALOG_DATA);
    protected readonly title = this.t(WORDS[this.data.why].title);
    protected readonly intro = this.t(WORDS[this.data.why].intro);
    protected readonly rows = this.data.moved.map(({ itemId, qty, locked }) => ({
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
