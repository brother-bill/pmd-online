import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { LibGameCheckboxDirective, LibGameChoiceDirective } from '@singularity/ngx-ui';
import { TranslationService } from '@singularity/ngx-utils';

import { HelperBadgeService } from '../../../../multiplayer/services/helper-badge.service';

/**
 * Settings → Account → Helper badge (#5812, owner 2026-12-06): one opt-in
 * toggle. On, other players see "Helper" on this player's card and beside
 * their name in the Zosma roster, the game's half of the Discord server's
 * self-assign Helper role. Off by default.
 *
 * It needs no server: a party-mate sees it over P2P too, so it shows in the
 * community build as well. The hint says what turning it on means, since it
 * is shown to strangers.
 *
 * One ngx-ui choice row (`libGameChoice` + `libGameCheckbox`): the whole row
 * is the 44px tap target and wears the focus ring while its box has focus,
 * and the box's native Space toggles it from a keyboard (the pad's A clicks it).
 */
@Component({
    imports: [LibGameChoiceDirective, LibGameCheckboxDirective],
    selector: 'app-helper-badge-row',
    standalone: true,
    changeDetection: ChangeDetectionStrategy.OnPush,
    template: `
        <h2 class="title controls-title">{{ t('story.settings.account.helper.title') }}</h2>
        <label libGameChoice class="toggle-row">
            <input
                id="helper-badge-toggle"
                type="checkbox"
                libGameCheckbox
                aria-describedby="helper-badge-hint"
                data-testid="settings-helper-badge"
                [checked]="badge.on()"
                (change)="onToggle($event)" />
            <span class="toggle-label">{{ t('story.settings.account.helper.label') }}</span>
            <span class="state" aria-hidden="true">
                {{ badge.on() ? t('story.settings.account.helper.on') : t('story.settings.account.helper.off') }}
            </span>
        </label>
        <p id="helper-badge-hint" class="chat-hint">{{ t('story.settings.account.helper.hint') }}</p>
    `,
    styles: [
        `
            :host {
                display: block;
            }

            .title {
                margin: 0 0 calc(14px * var(--ui-chrome, 1));
                font-size: calc(16px * var(--ui-font-scale, 1));
            }

            .controls-title {
                margin-top: var(--ui-space-4);
                padding-top: var(--ui-space-5);
                border-top: 1px solid rgba(255, 255, 255, 0.2);
            }

            .toggle-row {
                margin-bottom: var(--ui-space-5);
                padding: 0 var(--ui-space-3);
                font-size: calc(13px * var(--ui-font-scale, 1));
                line-height: 1.3;
            }

            .toggle-label {
                flex: 1;
                min-width: 0;
            }

            .state {
                text-align: right;
            }

            .chat-hint {
                margin: calc(-1 * var(--ui-space-3)) 0 var(--ui-space-5);
                font-size: max(var(--ui-text-floor, 0px), calc(10px * var(--ui-font-scale, 1)));
                line-height: 1.5;
            }
        `,
    ],
})
export class HelperBadgeRowComponent {
    private readonly trans = inject(TranslationService);
    protected readonly badge = inject(HelperBadgeService);

    protected onToggle(event: Event): void {
        this.badge.set((event.target as HTMLInputElement).checked);
    }

    protected t(key: string): string {
        return this.trans.instant(key) as string;
    }
}
