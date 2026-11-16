import { ChangeDetectionStrategy, Component, input } from '@angular/core';

/**
 * One face in the gate's Local wildlife section (doc 69 §4.1): the species'
 * portrait, a skeleton while it loads, or a "?" for a tier still hidden.
 *
 * `app-pokemon-icon` draws the same placeholder, but no loading skeleton
 * and no hidden tier; a wild species in a table needs both, so this is the
 * small tile the doc asks for.
 * Not interactive: the species' NAME is always in the tile's text (hidden
 * visually), so a screen reader hears "Pidgey" whether or not the face has
 * arrived, and a loading tile is never an unnamed hole.
 */
@Component({
    selector: 'app-wildlife-tile',
    standalone: true,
    changeDetection: ChangeDetectionStrategy.OnPush,
    host: {
        '[attr.data-state]': 'state()',
        '[attr.title]': 'label()',
    },
    template: `
        @switch (state()) {
            @case ('face') {
                <img class="face" [src]="url()" alt="" width="40" height="40" />
            }
            @case ('hidden') {
                <span class="mark" aria-hidden="true">?</span>
            }
            @case ('none') {
                <span class="mark initial" aria-hidden="true">{{ initial() }}</span>
            }
            @default {
                <span class="skeleton" aria-hidden="true"></span>
            }
        }
        <span class="sr-only">{{ label() }}</span>
    `,
    styles: [
        `
            :host {
                position: relative;
                display: inline-grid;
                place-items: center;
                width: var(--ui-icon-cell);
                height: var(--ui-icon-cell);
                box-sizing: border-box;
                border: 1px solid rgba(255, 255, 255, 0.28);
                border-radius: calc(6px * var(--ui-chrome, 1));
                background: rgba(0, 0, 0, 0.3);
                line-height: 1;
            }

            :host([data-state='hidden']) {
                border-style: dashed;
            }

            .face {
                width: calc(40px * var(--ui-chrome, 1));
                height: calc(40px * var(--ui-chrome, 1));
                image-rendering: pixelated;
                border-radius: var(--ui-radius-sm);
            }

            .mark {
                font-size: 20px;
                font-weight: bold;
                color: var(--pmd-gold-bright);
            }

            .initial {
                font-size: 16px;
                color: var(--pmd-info);
            }

            /* The shimmer stops under reduced motion (doc 69 §6.3). */
            .skeleton {
                width: var(--ui-icon-lg);
                height: var(--ui-icon-lg);
                border-radius: 50%;
                background: linear-gradient(90deg, rgba(255, 255, 255, 0.08), rgba(255, 255, 255, 0.22), rgba(255, 255, 255, 0.08));
                background-size: 200% 100%;
                animation: wildlife-shimmer 1.2s linear infinite;
            }

            @keyframes wildlife-shimmer {
                to {
                    background-position: -200% 0;
                }
            }

            @media (prefers-reduced-motion: reduce) {
                .skeleton {
                    animation: none;
                }
            }

            :host-context(.wildlife-still) .skeleton {
                animation: none;
            }

            .sr-only {
                position: absolute;
                width: 1px;
                height: 1px;
                overflow: hidden;
                clip: rect(0 0 0 0);
                white-space: nowrap;
            }
        `,
    ],
})
export class WildlifeTileComponent {
    /** 'face' (url known), 'loading', 'none' (no portrait exists), 'hidden' (a "?" tier). */
    readonly state = input.required<'face' | 'loading' | 'none' | 'hidden'>();
    readonly url = input<string | null>(null);
    /** The species name, or the hidden tier's sentence. */
    readonly label = input.required<string>();

    protected initial(): string {
        return this.label().charAt(0).toUpperCase();
    }
}
