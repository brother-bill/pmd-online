import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { DIALOG_DATA } from '@angular/cdk/dialog';
import { TranslationService } from '@singularity/ngx-utils';
import { WikiComponent } from '../../../wiki.component';
import { PmdScrollShellComponent } from '../../../../../shared/components/scrollbar/pmd-scroll-shell.component';
import { PmdDialogScrollDirective } from '../../../../../shared/components/dialog/pmd-dialog-frame/pmd-dialog-scroll.directive';
import { PmdDialogFrameComponent } from '../../../../../shared/components/dialog/pmd-dialog-frame/pmd-dialog-frame.component';

/**
 * The ordinary dialog input bridge supplies B/Escape, d-pad and A. Closing is
 * the frame's header X, where `JournalService` puts focus on open.
 */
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
        </app-pmd-dialog-frame>
    `,
    styles: [`
        :host { display: block; width: min(1100px, 94vw, var(--pmd-dialog-room-w, 94vw)); --ui-dialog-zoom-inv: 1; }
        /* A phone's screen: the frame fills the safe area (its fill mode), so
           the host is that wide too. At 94vw the frame began a gutter in and
           ran past the screen's right edge, the game showing on the left. */
        :host:has(> app-pmd-dialog-frame.pmd-frame-fill) { width: var(--pmd-dialog-fill-w, 100dvw); }
        app-pmd-dialog-frame.size-full:not(.pmd-frame-fill) { width: 100%; height: var(--pmd-dialog-room-h, 92dvh); max-height: var(--pmd-dialog-room-h, 92dvh); }
        .journal-scroll { min-height: 0; min-width: 0; overflow: auto; }
        [pmdDialogHeader] { margin: 0; }
    `],
})
export class JournalDialogComponent {
    protected readonly data = inject<{ section: string }>(DIALOG_DATA);
    private readonly translation = inject(TranslationService);
    protected t(key: string): string { return this.translation.instant(key); }
}
