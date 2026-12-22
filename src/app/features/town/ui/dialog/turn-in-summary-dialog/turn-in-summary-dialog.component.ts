import { ChangeDetectionStrategy, Component, inject, signal } from '@angular/core';
import { DIALOG_DATA, DialogRef } from '@angular/cdk/dialog';
import { TranslationService } from '@singularity/ngx-utils';
import { LibGameButtonDirective } from '@singularity/ngx-ui';
import { PmdDialogFrameComponent } from '../../../../../shared/components/dialog/pmd-dialog-frame/pmd-dialog-frame.component';
import { ItemIconComponent } from '../../../../../shared/components/item-icon/item-icon.component';
import { hasItemIcon } from '../../../../../shared/lib/items/item-icon';
import type { TurnInSummaryData } from './turn-in-summary';

/**
 * "Jobs turned in" (doc 82 §8): the ONE panel the square shows for every
 * daily job and story quest it turned in on arrival, after the quests'
 * scenes and before the rank-ups. A row a job (what it paid, or why it paid
 * nothing and where to finish it), then the total.
 *
 * It asks nothing, so Continue, Escape, the pad's B and the frame's X all
 * close it. Focus opens parked on the heading (no ring), so a screen reader
 * reads the heading, then the list.
 */
@Component({
    selector: 'app-turn-in-summary-dialog',
    standalone: true,
    changeDetection: ChangeDetectionStrategy.OnPush,
    imports: [ItemIconComponent, LibGameButtonDirective, PmdDialogFrameComponent],
    template: `
        <app-pmd-dialog-frame [label]="t('story.turn-in-summary.title')">
            <h2 class="title" pmdDialogHeader tabindex="-1" data-lib-focus-target cdkFocusInitial [id]="headingId">
                {{ t('story.turn-in-summary.title') }}
            </h2>
            <ul class="jobs" [attr.aria-labelledby]="headingId">
                @for (row of data.rows; track $index) {
                    <li class="job" [class.unpaid]="!row.paid">
                        <span class="job-title">{{ row.title }}</span>
                        @for (line of row.lines; track $index) {
                            <span class="job-line">@for (id of line.itemIds; track $index) {@if (showsIcon(id)) {<app-item-icon class="item-art" [itemId]="id" (failed)="iconFailed(id)" />}}{{ line.text }}</span>
                        }
                    </li>
                }
            </ul>
            @if (data.total.money > 0 || data.total.rp > 0) {
                <p class="total">{{ t('story.turn-in-summary.total', data.total) }}</p>
            }
            <div class="actions" pmdDialogFooter>
                <button type="button" libGameBtn variant="secondary" (click)="dialogRef.close()">
                    {{ t('story.turn-in-summary.continue') }}
                </button>
            </div>
        </app-pmd-dialog-frame>
    `,
    styles: [
        `
            /* Screen space (a CDK pane): real px and an explicit line-height
               for the body text; the heading's comes from styles.scss. */
            app-pmd-dialog-frame {
                width: 460px;
                max-height: calc(80dvh * var(--ui-dialog-zoom-inv, 0.3333));
            }

            .jobs {
                margin: 0;
                padding: 0;
                list-style: none;
            }

            .job {
                display: flex;
                flex-direction: column;
                gap: 2px;
                padding: 6px 0;
                font-size: 0.8125rem;
                line-height: 1.25;
            }

            .job + .job {
                border-top: 1px solid var(--pmd-panel-frame);
            }

            .job-title {
                color: var(--pmd-gold);
            }

            .item-art {
                display: inline-flex;
                width: 1.4em;
                height: 1.4em;
                margin-inline-end: 0.3em;
                vertical-align: middle;
            }

            .unpaid .job-line {
                color: var(--pmd-warn);
            }

            .total {
                margin: 8px 0 0;
                font-size: 0.875rem;
                line-height: 1.25;
            }

            .actions {
                display: flex;
                justify-content: flex-end;
            }
        `,
    ],
})
export class TurnInSummaryDialogComponent {
    private readonly trans = inject(TranslationService);
    protected readonly dialogRef = inject<DialogRef<void>>(DialogRef);
    protected readonly data = inject<TurnInSummaryData>(DIALOG_DATA);
    protected readonly headingId = 'turn-in-summary-heading';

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
