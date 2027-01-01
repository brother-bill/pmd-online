import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { DialogRef } from '@angular/cdk/dialog';
import { LibGameButtonDirective } from '@singularity/ngx-ui';
import { injectText } from '../../../../../core/services/i18n/inject-text';
import { PmdDialogFrameComponent } from '../../../../../shared/components/dialog/pmd-dialog-frame/pmd-dialog-frame.component';
import { BALANCE } from '../../../../../shared/config/balance.config';

/**
 * Kangaskhan on a second visit (doc 104 §6): this stretch's restock is used
 * (`BALANCE.pitRest.restockEveryFloors`).
 * It asks nothing, so Continue, Escape, the pad's B and the frame's X all
 * close it.
 */
@Component({
    selector: 'app-pit-restock-used-dialog',
    standalone: true,
    changeDetection: ChangeDetectionStrategy.OnPush,
    imports: [LibGameButtonDirective, PmdDialogFrameComponent],
    template: `
        <app-pmd-dialog-frame [label]="t('story.pit-restock.title')">
            <h2 class="title" pmdDialogHeader tabindex="-1" data-lib-focus-target cdkFocusInitial>
                {{ t('story.pit-restock.title') }}
            </h2>
            <p class="used">{{ t('story.pit-restock.used', { floors }) }}</p>
            <div class="actions" pmdDialogFooter>
                <button type="button" libGameBtn variant="secondary" (click)="dialogRef.close()">
                    {{ t('story.pit-restock.continue') }}
                </button>
            </div>
        </app-pmd-dialog-frame>
    `,
    styles: [
        `
            app-pmd-dialog-frame {
                width: 360px;
                max-height: calc(80dvh * var(--ui-dialog-zoom-inv, 0.3333));
            }

            .used {
                margin: 0;
                font-size: 0.8125rem;
                line-height: 1.3;
            }

            .actions {
                display: flex;
                justify-content: flex-end;
            }
        `,
    ],
})
export class PitRestockUsedDialogComponent {
    protected readonly t = injectText({ live: true });
    protected readonly dialogRef = inject<DialogRef<void>>(DialogRef);
    protected readonly floors = BALANCE.pitRest.restockEveryFloors;
}
