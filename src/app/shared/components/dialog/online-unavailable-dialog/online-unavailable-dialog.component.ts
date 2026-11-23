import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import type { Provider } from '@angular/core';
import { DIALOG_DATA, DialogRef } from '@angular/cdk/dialog';
import { LibGameButtonDirective } from '@singularity/ngx-ui';
import { TranslationService } from '@singularity/ngx-utils';
import { PmdDialogFrameComponent } from '../pmd-dialog-frame/pmd-dialog-frame.component';
import { OnlineUnavailableComponent } from '../../online-unavailable/online-unavailable.component';
import { ONLINE_UNAVAILABLE_DIALOG } from '../../../../core/services/dialog/online-only';
import type { OnlineUnavailableDialogData } from '../../../../core/services/dialog/online-only';

/**
 * What an online-only dialog (`OnlineOnlyDialog`, `online-only.ts`) is in the
 * community build: its title, the
 * "online features are not available in this build" notice, and Close.
 * Closes with no result, as the dialog it stands in for does on Escape.
 */
@Component({
    selector: 'app-online-unavailable-dialog',
    standalone: true,
    changeDetection: ChangeDetectionStrategy.OnPush,
    imports: [LibGameButtonDirective, OnlineUnavailableComponent, PmdDialogFrameComponent],
    template: `
        <app-pmd-dialog-frame [label]="title">
            <h2 class="title" pmdDialogHeader>{{ title }}</h2>
            <app-online-unavailable class="body" />
            <div class="actions" pmdDialogFooter>
                <button type="button" libGameBtn variant="secondary" cdkFocusInitial (click)="dialogRef.close()">
                    {{ t('online_unavailable.close') }}
                </button>
            </div>
        </app-pmd-dialog-frame>
    `,
    styles: [
        `
            app-pmd-dialog-frame {
                width: 400px;
            }

            .title {
                margin: 0;
                font-size: calc(18px * var(--ui-font-scale, 1));
            }

            .body {
                font-size: calc(14px * var(--ui-font-scale, 1));
            }

            .actions {
                display: flex;
                justify-content: flex-end;
            }
        `,
    ],
})
export class OnlineUnavailableDialogComponent {
    protected readonly dialogRef = inject<DialogRef<void>>(DialogRef);
    private readonly trans = inject(TranslationService);
    private readonly data = inject<OnlineUnavailableDialogData | null>(DIALOG_DATA, { optional: true });

    protected readonly title = this.t(this.data?.titleKey ?? 'online_unavailable.title');

    protected t(key: string): string {
        return this.trans.instant(key) as string;
    }
}

/** Registers the stand-in `DialogService.open` uses for an online-only dialog (`online-only.ts`). */
export function provideOnlineUnavailableDialog(): Provider {
    return { provide: ONLINE_UNAVAILABLE_DIALOG, useValue: OnlineUnavailableDialogComponent };
}
