import { ChangeDetectionStrategy, Component, computed, inject } from '@angular/core';
import { TranslationService } from '@singularity/ngx-utils';
import { PAGE_LANGUAGE } from '../../../core/services/i18n/page-language';
import { translateLine } from '../../../shared/lib/log-line/log-line';
import { MoveWaitNoticeService } from '../services/move-wait-notice.service';

/**
 * "Your party is waiting for you", inside the dialog a move is chosen in
 * (`MoveWaitNoticeService`). Always in the page and empty with nothing to
 * say, so its first words are a change a screen reader hears. The text
 * changes at most every 30 seconds, never each second.
 */
@Component({
    selector: 'app-move-wait-line',
    standalone: true,
    changeDetection: ChangeDetectionStrategy.OnPush,
    template: `<p role="status" aria-live="polite" aria-atomic="true">{{ text() }}</p>`,
    styles: [
        `
            :host {
                display: block;
            }

            p {
                margin: 0;
                color: var(--pmd-warn);
                font-size: max(var(--ui-text-floor, 0px), calc(13px * var(--ui-font-scale, 1)));
                line-height: 1.3;
            }

            p:not(:empty) {
                margin-bottom: 8px;
            }
        `,
    ],
})
export class MoveWaitLineComponent {
    private readonly notice = inject(MoveWaitNoticeService);
    private readonly trans = inject(TranslationService);
    private readonly language = inject(PAGE_LANGUAGE);

    protected readonly text = computed(() => {
        this.language();
        const line = this.notice.line();
        return line ? translateLine(line, (key, params) => String(this.trans.instant(key, params))) : '';
    });
}
