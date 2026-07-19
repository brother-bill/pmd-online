import { ChangeDetectionStrategy, Component, input } from '@angular/core';

/**
 * The one retro dialog panel. Every game dialog projects into this frame
 * instead of hand-rolling the chrome (border-image, dark panel background,
 * MD font) — restyling the game's dialogs means editing THIS component,
 * not seventeen copies.
 *
 * Slots:
 * - `[pmdDialogHeader]` — projected above the body (tab strips, custom
 *   headers). For the common plain-title case pass the `title` input
 *   (and optional `subtitle`) instead.
 * - default — the body. It is the flex-grow scroll region, so a
 *   fixed-height dialog scrolls its content while the frame stays put.
 * - `[pmdDialogFooter]` — pinned below the body (confirm rows, hints).
 *
 * Sizing stays with each dialog: style the `app-pmd-dialog-frame`
 * element (width/height/max-*) from the consuming component's own css.
 * The frame owns look, never layout size.
 */
@Component({
    selector: 'app-pmd-dialog-frame',
    standalone: true,
    changeDetection: ChangeDetectionStrategy.OnPush,
    template: `
        @if (title()) {
            <h2 class="frame-title">{{ title() }}</h2>
        }
        @if (subtitle()) {
            <p class="frame-subtitle">{{ subtitle() }}</p>
        }
        <ng-content select="[pmdDialogHeader]" />
        <div class="frame-body">
            <ng-content />
        </div>
        <ng-content select="[pmdDialogFooter]" />
    `,
    styles: [
        `
            :host {
                display: flex;
                flex-direction: column;
                box-sizing: border-box;
                /* Positioning context for floated adornments (speaker
                   portraits, advance hints) — they anchor to the frame and
                   escape the body scroll clip */
                position: relative;
                /* Overridable for deviants (story text box runs 0.95) —
                   set --pmd-dialog-frame-bg on the frame element */
                background: var(--pmd-dialog-frame-bg, rgba(16, 24, 48, 0.97));
                /* Solid white is the fallback until the ui-overlay asset
                   loader publishes --pmd-menu-border (main-menu 9-slice) */
                border: 6px solid #f8f8f8;
                border-image: var(--pmd-menu-border);
                border-radius: 8px;
                padding: 14px 18px;
                font-family: var(--font-family-base, 'Pokemon-MD', sans-serif);
                color: white;
                image-rendering: pixelated;
            }

            .frame-title {
                margin: 0 0 2px;
                font-size: 18px;
                font-weight: normal;
            }

            .frame-subtitle {
                margin: 0 0 10px;
                font-size: 11px;
                opacity: 0.75;
            }

            .frame-body {
                flex: 1;
                min-height: 0;
                overflow-y: auto;
                /* Flex column so a body child can itself own the scroll
                   (flex: 1; min-height: 0; overflow-y: auto in the
                   consumer's styles) when part of the body must stay
                   pinned — e.g. a title living inside an @if branch that
                   content projection can't lift into the header slot.
                   When a child scrolls, the body fits and never does. */
                display: flex;
                flex-direction: column;
            }
        `,
    ],
})
export class PmdDialogFrameComponent {
    /** Convenience plain-text title; use the header slot for anything richer. */
    readonly title = input<string>('');
    /** Muted line under the title. */
    readonly subtitle = input<string>('');
}
