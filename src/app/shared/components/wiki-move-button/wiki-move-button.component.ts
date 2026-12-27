import { ChangeDetectionStrategy, Component, inject, input } from '@angular/core';
import { LibGameButtonDirective } from '@singularity/ngx-ui';
import { TranslationService } from '@singularity/ngx-utils';
import { CrashReportService } from '../../../core/services/crash-report/crash-report.service';
import { HANDBOOK } from '../../../core/services/handbook/handbook';
import { PAGE_LANGUAGE } from '../../../core/services/i18n/page-language';

/**
 * "Read more in the Wiki" about one move (doc 101 §8, ticket 13): the wiki
 * opens over this screen with the move open in its list, and closing it
 * puts focus back on this button, the screen as it was.
 *
 * `compact` is for a list with a button on every row: it says "Wiki", and
 * its accessible name adds which move.
 */
@Component({
    selector: 'app-wiki-move-button',
    standalone: true,
    changeDetection: ChangeDetectionStrategy.OnPush,
    imports: [LibGameButtonDirective],
    template: `
        <button
            type="button"
            libGameBtn
            variant="secondary"
            class="wiki"
            [attr.data-wiki-move]="move()"
            [attr.aria-label]="compact() ? t('story.wiki.readMore.about', { move: move() }) : null"
            (click)="open()">
            {{ t(compact() ? 'story.hub_menu.wiki' : 'story.wiki.readMore.button') }}
        </button>
    `,
    styles: [
        `
            :host {
                display: inline-flex;
                flex: none;
            }

            .wiki {
                min-height: var(--ui-target-min, 24px);
                padding: 6px 10px;
                font-size: max(var(--ui-text-floor, 0px), calc(11px * var(--ui-font-scale, 1)));
                line-height: 1.3;
            }
        `,
    ],
})
export class WikiMoveButtonComponent {
    /** The move, by name, registry English. */
    readonly move = input.required<string>();
    readonly compact = input(false);

    private readonly handbook = inject(HANDBOOK);
    private readonly crashReports = inject(CrashReportService);
    private readonly translation = inject(TranslationService);
    /** Read by `t`, so the words follow a language switch. */
    private readonly language = inject(PAGE_LANGUAGE);

    protected t(key: string, params?: Record<string, string>): string {
        this.language();
        return String(this.translation.instant(key, params));
    }

    protected open(): void {
        this.handbook.openMove(this.move()).catch(this.crashReports.reportRejection('WikiMoveButton.open'));
    }
}
