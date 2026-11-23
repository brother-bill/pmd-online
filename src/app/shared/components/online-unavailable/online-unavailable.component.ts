import { ChangeDetectionStrategy, Component, inject, input } from '@angular/core';
import { TranslationService } from '@singularity/ngx-utils';

/**
 * What a server feature shows in a build that has no server (the community
 * build, `ONLINE_FEATURES` false): one plain statement that online features
 * are not available in this build, and that the adventure is saved on this
 * device. Never an error, a spinner or a Try again: nothing went wrong, and
 * nothing will change by waiting.
 *
 * `compact` keeps it to the one sentence, for a row inside a longer screen
 * (Settings, a dialog tab). It inherits its host's type: it is information,
 * not a warning, so it carries no color of its own.
 */
@Component({
    selector: 'app-online-unavailable',
    standalone: true,
    changeDetection: ChangeDetectionStrategy.OnPush,
    template: `
        <p class="online-unavailable-title">{{ t('online_unavailable.title') }}</p>
        @if (!compact()) {
            <p class="online-unavailable-body">{{ t('online_unavailable.body') }}</p>
        }
    `,
    styles: [
        `
            :host {
                display: block;
            }

            p {
                margin: 0;
                line-height: 1.4;
            }

            .online-unavailable-body {
                margin-top: 0.5em;
                opacity: 0.85;
            }
        `,
    ],
    host: { 'role': 'note', 'data-online-unavailable': '' },
})
export class OnlineUnavailableComponent {
    private readonly trans = inject(TranslationService);

    /** Only the one sentence, without the line about local saves. */
    readonly compact = input(false);

    protected t(key: string): string {
        return this.trans.instant(key) as string;
    }
}
