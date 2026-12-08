import { ChangeDetectionStrategy, Component, computed, inject, input } from '@angular/core';
import { LibIconComponent } from '@singularity/ngx-ui';
import { TranslationService } from '@singularity/ngx-utils';
import { registerOriginBadge } from '../../lib/roster/register-origin-badge';

/**
 * "Caught in Cobblemon" or "From Twitch" beside a Pokémon that came from
 * another game (`registerOriginBadge`, owner 2026-12-06), and nothing for
 * any other origin. The words are text in the flow, so they are part of
 * whatever accessible name the host builds from its content (a
 * figcaption, a row); the icon beside them is decoration (lib-icon is
 * `aria-hidden` without a label).
 */
@Component({
    selector: 'app-register-origin-badge',
    standalone: true,
    imports: [LibIconComponent],
    changeDetection: ChangeDetectionStrategy.OnPush,
    template: `
        @if (badge(); as mark) {
        <span class="origin-badge" [attr.data-origin]="mark.kind">
            <lib-icon class="origin-icon" [name]="mark.icon" />
            <span class="origin-label">{{ label() }}</span>
        </span>
        }
    `,
    styles: [
        `
            :host {
                display: inline-flex;
            }

            /* A quiet pill in the info accent, as the card's Helper badge. */
            .origin-badge {
                display: inline-flex;
                align-items: center;
                gap: 0.3em;
                padding: 0.1em 0.5em;
                border-radius: 999px;
                box-shadow: inset 0 0 0 1px var(--pmd-info);
                color: var(--pmd-info);
                line-height: 1.3;
            }

            .origin-icon {
                flex: 0 0 auto;
                font-size: 1.1em;
            }
        `,
    ],
})
export class RegisterOriginBadgeComponent {
    private readonly trans = inject(TranslationService);

    /** The register's origin, or a roster entry's; null or a PMD origin renders nothing. */
    readonly origin = input<string | null | undefined>(null);

    protected readonly badge = computed(() => registerOriginBadge(this.origin()));

    protected readonly label = computed(() => {
        const key = this.badge()?.labelKey;
        if (!key) return '';
        const value = this.trans.instant(key);
        return typeof value === 'string' ? value : key;
    });
}
