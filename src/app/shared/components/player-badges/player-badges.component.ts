import { ChangeDetectionStrategy, Component, booleanAttribute, inject, input } from '@angular/core';
import { LibIconComponent, LibInfoTipComponent } from '@singularity/ngx-ui';
import { TranslationService } from '@singularity/ngx-utils';
import type { PlayerBadgeView } from '../../lib/player-badges/player-badges';

/**
 * A player's badges on a card (#6137): SOS Rescuer, Helper, Playtester,
 * the standings an account holds through the community's roles. The host
 * picks them with `playerBadgesOf`, which drops an id this build does not
 * know and merges the Helper flag, so Helper shows once.
 *
 * Each badge is a pill: an icon, which is decoration, and the badge's name
 * in words, so its meaning never rests on its icon or its color. A screen
 * reader hears "Badge: SOS Rescuer".
 *
 * - **On its own** (a card, a row's actions): a list named "Badges", and
 *   each pill carries ngx-ui's `lib-info-tip`, a button named "Badge: SOS
 *   Rescuer" whose description is what the badge means. Focus or a hover
 *   shows it, Enter, Space, a click or the pad's confirm pins it.
 * - **`inline`**, inside another control (a friend's row, which is one
 *   button): phrasing content only, nothing focusable, the name spoken as
 *   part of the control's own. What a badge means is offered where the
 *   same card is shown on its own.
 *
 * Nothing renders when there are no badges.
 */
@Component({
    selector: 'app-player-badges',
    standalone: true,
    imports: [LibIconComponent, LibInfoTipComponent],
    changeDetection: ChangeDetectionStrategy.OnPush,
    host: {
        '[class.inline]': 'inline()',
        '[hidden]': 'badges().length === 0',
    },
    template: `
        @if (badges().length > 0) {
        @if (inline()) {
        @for (badge of badges(); track badge.id) {
        <span class="player-badge" [attr.data-badge]="badge.id">
            <lib-icon class="player-badge-icon" [name]="badge.icon" />
            <span class="player-badge-name" aria-hidden="true">{{ t(badge.nameKey) }}</span>
            <span class="sr-only">{{ t('story.player-card.badges.badge', { name: t(badge.nameKey) }) }}</span>
        </span>
        }
        } @else {
        <ul class="player-badges" [attr.aria-label]="t('story.player-card.badges.label')">
            @for (badge of badges(); track badge.id) {
            <li class="player-badge" [attr.data-badge]="badge.id">
                <lib-icon class="player-badge-icon" [name]="badge.icon" />
                <!-- The name is the info button's too ("Badge: SOS Rescuer"):
                     said once, by the button. -->
                <span class="player-badge-name" aria-hidden="true">{{ t(badge.nameKey) }}</span>
                <lib-info-tip class="player-badge-about" position="below"
                    [label]="t('story.player-card.badges.badge', { name: t(badge.nameKey) })">
                    <span>{{ t(badge.aboutKey) }}</span>
                </lib-info-tip>
            </li>
            }
        </ul>
        }
        }
    `,
    styles: [
        `
            :host {
                display: block;
            }

            :host([hidden]) {
                display: none;
            }

            :host(.inline) {
                display: inline;
            }

            .player-badges {
                display: flex;
                flex-wrap: wrap;
                gap: 0.3em;
                margin: 0;
                padding: 0;
                list-style: none;
            }

            /* A quiet pill, as the origin mark. Each badge has its own accent,
               every one a light tone over the navy panel (AA, pinned in the
               spec); the words and the icon tell them apart, not the color. */
            .player-badge {
                --player-badge-accent: var(--pmd-info);
                display: inline-flex;
                align-items: center;
                gap: 0.3em;
                padding: 0.1em 0.2em 0.1em 0.5em;
                border-radius: 999px;
                box-shadow: inset 0 0 0 1px var(--player-badge-accent);
                color: var(--player-badge-accent);
                font-size: 0.85em;
                line-height: 1.3;
            }

            .player-badge[data-badge='sos-rescuer'] {
                --player-badge-accent: var(--pmd-warn);
            }

            .player-badge[data-badge='playtester'] {
                --player-badge-accent: var(--pmd-ok);
            }

            .player-badge-icon {
                flex: 0 0 auto;
                font-size: 1.1em;
            }

            .player-badge-about {
                --lib-info-tip-glyph-color: var(--player-badge-accent);
            }

            /* Inside a row's one line: plain inline text at the line's own
               size, with no box of its own and the row's text color, so the
               line keeps the height the row measured (a smaller inline box
               on its own baseline can grow a line box with line-height 1). */
            :host(.inline) .player-badge {
                display: inline;
                margin-left: 0.4em;
                padding: 0;
                box-shadow: none;
                color: inherit;
                font-size: inherit;
                line-height: inherit;
            }

            :host(.inline) .player-badge-icon {
                font-size: 1em;
                margin-right: 0.2em;
                vertical-align: -0.125em;
            }
        `,
    ],
})
export class PlayerBadgesComponent {
    private readonly trans = inject(TranslationService);

    /** The badges to show, from `playerBadgesOf`. */
    readonly badges = input<readonly PlayerBadgeView[]>([]);

    /** Inside another control: words only, nothing focusable (see the class doc). */
    readonly inline = input(false, { transform: booleanAttribute });

    protected t(key: string, params?: Record<string, string>): string {
        const value = this.trans.instant(key, params);
        return typeof value === 'string' ? value : key;
    }
}
