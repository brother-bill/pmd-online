import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { DialogRef } from '@angular/cdk/dialog';
import { TranslationService } from '@singularity/ngx-utils';
import { PAGE_LANGUAGE } from '../../../../../core/services/i18n/page-language';
import { PmdDialogFrameComponent } from '../../../../../shared/components/dialog/pmd-dialog-frame/pmd-dialog-frame.component';
import { RecruitRegisterPaneComponent } from './recruit-register-pane.component';

/**
 * "Register Pokémon": the list after a run (doc 28 §3.1.17), opened by
 * `RegisterListService`. Nothing here has to be answered: Later, Escape, the
 * pad's B and the frame's X all close it, and Chansey's desk keeps the rest.
 */
@Component({
    selector: 'app-recruit-register-dialog',
    standalone: true,
    changeDetection: ChangeDetectionStrategy.OnPush,
    imports: [PmdDialogFrameComponent, RecruitRegisterPaneComponent],
    template: `
        <app-pmd-dialog-frame [label]="t('story.register.list.title')" scroll="none" fillBody="rest">
            <h2 class="title fallback-face" pmdDialogHeader>{{ t('story.register.list.title') }}</h2>
            <p class="intro" pmdDialogHeader>{{ t('story.register.list.intro') }}</p>
            <app-recruit-register-pane [inDialog]="true" (closed)="dialogRef.close()" />
        </app-pmd-dialog-frame>
    `,
    styles: [
        `
            app-pmd-dialog-frame {
                width: 560px;
            }

            .title {
                margin: 0;
                font-size: calc(16px * var(--ui-font-scale, 1));
            }

            .intro {
                margin: var(--ui-space-1) 0 0;
                font-size: max(var(--ui-text-floor, 0px), calc(11px * var(--ui-font-scale, 1)));
                line-height: 1.35;
                color: var(--pmd-info);
            }
        `,
    ],
})
export class RecruitRegisterDialogComponent {
    protected readonly dialogRef = inject<DialogRef<void>>(DialogRef);
    private readonly language = inject(PAGE_LANGUAGE);
    private readonly trans = inject(TranslationService);

    protected t(key: string): string {
        this.language();
        const value = this.trans.instant(key);
        return typeof value === 'string' ? value : key;
    }
}
