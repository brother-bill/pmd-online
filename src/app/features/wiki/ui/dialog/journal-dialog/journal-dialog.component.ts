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
        :host { display: block; width: min(1100px, 94vw, var(--pmd-dialog-room-w, 94vw)); --ui-dialog-zoom-inv: 1;
            /* The wiki reads in one plain face (owner, 2026-12-24), this
               window's title and edition line with it. app-wiki sets the
               same face for itself; no other dialog changes. */
            --font-family-base: system-ui, sans-serif; }
        app-pmd-dialog-frame.size-full { width: 100%; height: var(--pmd-dialog-room-h, 92dvh); max-height: var(--pmd-dialog-room-h, 92dvh); }
        /* A phone's screen: the frame is the whole safe area, and a host
           still capped to the room above would size the pane narrower than
           the frame, which the overlay then centers off by the difference. */
        :host:has(> app-pmd-dialog-frame.pmd-frame-fill) { width: auto; }
        .journal-scroll { min-height: 0; min-width: 0; overflow: auto; }
        [pmdDialogHeader] { margin: 0; }
    `],
})
export class JournalDialogComponent {
    protected readonly data = inject<{ section: string }>(DIALOG_DATA);
    private readonly translation = inject(TranslationService);
    protected t(key: string): string { return this.translation.instant(key); }
}
