import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { DIALOG_DATA, DialogRef } from '@angular/cdk/dialog';
import { TranslationService } from '@singularity/ngx-utils';
import { WikiComponent } from '../../../../features/wiki/wiki.component';
import { PmdScrollShellComponent } from '../../scrollbar/pmd-scroll-shell.component';
import { PmdDialogScrollDirective } from '../pmd-dialog-frame/pmd-dialog-scroll.directive';
import { PmdDialogFrameComponent } from '../pmd-dialog-frame/pmd-dialog-frame.component';

/** The ordinary dialog input bridge supplies B/Escape, d-pad and A. */
@Component({
    selector: 'app-journal-dialog',
    imports: [PmdDialogFrameComponent, PmdScrollShellComponent, PmdDialogScrollDirective, WikiComponent],
    changeDetection: ChangeDetectionStrategy.OnPush,
    template: `
        <app-pmd-dialog-frame [title]="t('story.journal.title')" scroll="child" size="full">
            <p pmdDialogHeader>{{ t('story.journal.edition') }}</p>
            <app-pmd-scroll-shell fill>
                <div class="journal-scroll" appPmdDialogScroll>
                    <app-wiki [embedded]="true" [section]="data.section" />
                </div>
            </app-pmd-scroll-shell>
            <div pmdDialogFooter>
                <button type="button" data-journal-close (click)="close()">{{ t('story.journal.close') }}</button>
            </div>
        </app-pmd-dialog-frame>
    `,
    styles: [`
        :host { display: block; width: min(1100px, 94vw); --ui-dialog-zoom-inv: 1; }
        app-pmd-dialog-frame.size-full { width: 100%; height: 92dvh; max-height: 92dvh; }
        .journal-scroll { min-height: 0; min-width: 0; overflow: auto; }
        [pmdDialogHeader] { margin: 0; }
        [pmdDialogFooter] { display: flex; justify-content: flex-end; }
        button { min-height: 44px; min-width: 88px; }
    `],
})
export class JournalDialogComponent {
    protected readonly data = inject<{ section: string }>(DIALOG_DATA);
    private readonly ref = inject(DialogRef);
    private readonly translation = inject(TranslationService);
    protected t(key: string): string { return this.translation.instant(key); }
    protected close(): void { this.ref.close(); }
}
