import { DIALOG_DATA, DialogRef } from '@angular/cdk/dialog';
import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { LibGameButtonDirective } from '@singularity/ngx-ui';
import { TranslationService } from '@singularity/ngx-utils';

import { PmdDialogFrameComponent } from '../../../../../shared/components/dialog/pmd-dialog-frame/pmd-dialog-frame.component';

/** What to do with a changed room before leaving it. Closed any other way, decorating goes on. */
export type LeaveDecorating = 'save' | 'discard';

export interface LeaveDecoratingData {
    /** It is the yard that was changed, not a room. */
    readonly yard: boolean;
}

@Component({
    selector: 'app-leave-decorating-dialog',
    standalone: true,
    changeDetection: ChangeDetectionStrategy.OnPush,
    imports: [LibGameButtonDirective, PmdDialogFrameComponent],
    template: `
        <app-pmd-dialog-frame [label]="t('title')">
            <h2 class="title" pmdDialogHeader>{{ t('title') }}</h2>
            <p class="body">{{ t(data.yard ? 'yardBody' : 'body') }}</p>
            <div class="actions" pmdDialogFooter>
                <button type="button" libGameBtn cdkFocusInitial data-testid="leave-save" (click)="ref.close('save')">{{ t('save') }}</button>
                <button type="button" libGameBtn variant="secondary" data-testid="leave-discard" (click)="ref.close('discard')">{{ t('discard') }}</button>
                <button type="button" libGameBtn variant="secondary" data-testid="leave-stay" (click)="ref.close()">{{ t('stay') }}</button>
            </div>
        </app-pmd-dialog-frame>
    `,
    styles: [
        `
            :host { display: block; width: 360px; max-width: 100%; }
            .body { margin: 0 0 12px; font-size: max(var(--ui-text-floor, 0px), 0.8125rem); line-height: 1.5; }
            .actions { display: flex; flex-wrap: wrap; gap: 8px; justify-content: flex-end; }
        `,
    ],
})
export class LeaveDecoratingDialogComponent {
    protected readonly ref = inject<DialogRef<LeaveDecorating>>(DialogRef);
    protected readonly data = inject<LeaveDecoratingData>(DIALOG_DATA);
    private readonly translations = inject(TranslationService);

    protected t(key: 'title' | 'body' | 'yardBody' | 'save' | 'discard' | 'stay'): string {
        return this.translations.instant(`packRooms.leave.${key}`) as string;
    }
}
