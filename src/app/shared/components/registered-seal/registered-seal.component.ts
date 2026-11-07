import { ChangeDetectionStrategy, Component, computed, inject, input } from '@angular/core';
import { TranslationService } from '@singularity/ngx-utils';
import { REGISTERED_LABEL_KEY, UNREGISTERED_LABEL_KEY } from '../../config/registry.config';

/**
 * The guild seal (doc 28 §2): a 12 px glyph AND the word beside it.
 *
 * Registration is what decides whether a Pokémon may battle another player,
 * so it is real state — and real state is never carried by colour or an icon
 * alone (WCAG 2.2 AA, 1.4.1). Both states render: sealed shows a filled gold
 * rosette next to "Registered", unsealed a hollow outline next to
 * "Unregistered", so a row's status is legible without comparing it to its
 * neighbours.
 *
 * The CDN has no seal art (probed 2026-09-10), so the glyph is the
 * two-colour primitive the brief allows — inline SVG, which scales with
 * --ui-font-scale and needs no loader.
 */
@Component({
    selector: 'app-registered-seal',
    standalone: true,
    changeDetection: ChangeDetectionStrategy.OnPush,
    template: `
        <span class="seal" [class.sealed]="registered()">
            <svg
                class="glyph"
                viewBox="0 0 12 12"
                width="12"
                height="12"
                aria-hidden="true"
                focusable="false">
                @if (registered()) {
                <!-- Filled rosette: outer ring + inner mark, two tones -->
                <circle cx="6" cy="6" r="5.2" fill="currentColor" />
                <circle cx="6" cy="6" r="3.1" fill="var(--pmd-seal-ink, #10182f)" />
                <path
                    d="M4.3 6.2 L5.5 7.5 L7.8 4.8"
                    fill="none"
                    stroke="currentColor"
                    stroke-width="1.3"
                    stroke-linecap="square" />
                } @else {
                <!-- Hollow ring: unmistakably a DIFFERENT shape, not a tint -->
                <circle
                    cx="6"
                    cy="6"
                    r="4.8"
                    fill="none"
                    stroke="currentColor"
                    stroke-width="1.2"
                    stroke-dasharray="2 1.6" />
                }
            </svg>
            @if (!glyphOnly()) {
            <span class="label">{{ label() }}</span>
            }
        </span>
    `,
    styles: [
        `
            :host {
                display: inline-flex;
            }

            .seal {
                display: inline-flex;
                align-items: center;
                gap: 3px;
                /* Unsealed is deliberately muted-but-readable: it is an
                   absence of a credential, not an error. */
                color: rgba(255, 255, 255, 0.55);
                font-size: max(var(--ui-text-floor, 0px), calc(9px * var(--ui-font-scale, 1)));
                line-height: 1;
                white-space: nowrap;
            }

            .seal.sealed {
                color: var(--pmd-gold-bright);
            }

            .glyph {
                flex: 0 0 auto;
                width: calc(12px * var(--ui-font-scale, 1));
                height: calc(12px * var(--ui-font-scale, 1));
            }

            .label {
                text-transform: uppercase;
                letter-spacing: 0.04em;
            }
        `,
    ],
})
export class RegisteredSealComponent {
    private readonly trans = inject(TranslationService);

    /** Does this Pokémon (or peer) carry the register's seal? */
    readonly registered = input.required<boolean>();

    /**
     * The rosette without the word, for a box cell too small to print it
     * (`PokemonIconComponent`). Only where the word is said elsewhere — the
     * cell's own accessible name and the detail pane beside it — because
     * the glyph alone is the icon-only seal this component exists to avoid.
     */
    readonly glyphOnly = input(false);

    protected readonly label = computed(
        () =>
            this.trans.instant(
                this.registered() ? REGISTERED_LABEL_KEY : UNREGISTERED_LABEL_KEY,
            ) as string,
    );
}
