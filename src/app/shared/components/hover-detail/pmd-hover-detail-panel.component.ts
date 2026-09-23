import { ChangeDetectionStrategy, Component, input } from '@angular/core';

/**
 * What a hovered cell says about itself — the SAME three facts the dialog's
 * footer pane and its action panel already carry, named once so a popout and
 * a pane cannot drift apart.
 *
 * Deliberately data and not a `TemplateRef`: a projected template would let
 * the popout render something the pane does not, which is the exact defect
 * a hover preview must not have (the player decides from the popout and acts
 * on the pane). A consumer that needs richer content should widen this
 * interface so every surface gains the field at once.
 */
export interface PmdHoverDetail {
    /** The item's name. */
    title: string;
    /** One line of facts under it — counts, price, slot cost, flags. */
    subtitle?: string;
    /** The description paragraph. */
    body?: string;
    /** Artwork, if the cell has any; the popout draws nothing when it fails. */
    iconUrl?: string;
}

/**
 * The floating detail card `PmdHoverDetailDirective` anchors directly under
 * the hovered grid cell (`hover-detail-placement.ts` owns where exactly). Created
 * imperatively by the directive and lifted into a CDK overlay pane — it is
 * never written into a consumer's template.
 *
 * ## Its width is a contract, not a style
 *
 * `20em` off one magnified font size, and stated rather than grown by
 * content: the directive measures this box to clamp the card inside the
 * grid, and it measures it while the card is still showing the PREVIOUS
 * item (see `PmdHoverDetailDirective.measure`). A width that depended on the
 * text would make that measurement a frame stale and the clamp wrong at
 * exactly the edges of the grid. Keep it content-independent.
 *
 * ## It is purely visual, and that is load-bearing
 *
 * `aria-hidden="true"` on the host, no focusable content, nothing announced.
 * The cell's own `aria-label` and the dialog's footer pane are the
 * accessible surfaces and they already say all of this; a live popout
 * carrying the same words would make a screen reader read every item twice.
 * The roving cursor is what a keyboard and a controller move, so the popout
 * is a second RENDERING of the cursor's item, never a second source of it.
 *
 * ## Screen space
 *
 * The pane is portaled out of the dialog, so it never sees
 * `zoom: var(--ui-magnification)`. Authored the way every screen-space
 * sibling is (shared/config/ui-scale.config.ts): ONE magnified font size,
 * every other length in `em` off it, and an explicit unitless `line-height`
 * because `normal` is re-resolved and re-rounded to whole device pixels at
 * every used size out here.
 */
@Component({
    selector: 'app-pmd-hover-detail-panel',
    standalone: true,
    changeDetection: ChangeDetectionStrategy.OnPush,
    host: {
        // Decorative, and mirrored by the cell's own label — see above.
        'aria-hidden': 'true',
        class: 'pmd-hover-detail',
    },
    template: `
        @if (detail(); as item) {
        <div class="head">
            @if (item.iconUrl) {
            <img class="art" [src]="item.iconUrl" alt="" />
            }
            <div class="lines">
                <p class="name">{{ item.title }}</p>
                @if (item.subtitle) {
                <p class="sub">{{ item.subtitle }}</p>
                }
            </div>
        </div>
        @if (item.body) {
        <p class="body">{{ item.body }}</p>
        }
        }
    `,
    styles: [
        `
            /* ONE magnified font size, everything else in em — the recipe for
               a surface mounted outside both the design wrapper and a CDK
               pane. 11px x the magnification is what an 11px dialog length
               renders at inside a pane, so the popout matches the footer
               pane it is standing in for. */
            :host {
                display: block;
                box-sizing: border-box;
                /* Narrow on purpose: a description is two or three lines at
                   this width, and a card wider than that stops reading as
                   "about the thing under the pointer". */
                width: 20em;
                max-width: min(20em, 92dvw);
                padding: 0.5em 0.7em;
                /* OPAQUE, and not the HUD's translucent panel colour: the
                   card lies over the row under the hovered cell, and a
                   translucent one lets those cells show through it, which
                   reads as the card painting UNDER the grid (owner,
                   2026-09-23). */
                background: rgb(12, 18, 38);
                border: 1px solid var(--pmd-gold, #d4af37);
                border-radius: 0.3em;
                font-family: var(--font-family-base, 'Pokemon-MD', sans-serif);
                font-size: calc(11px * var(--ui-magnification, 3));
                line-height: 1.35;
                color: white;
                image-rendering: pixelated;
                -webkit-font-smoothing: none;
            }

            .head {
                display: flex;
                align-items: center;
                gap: 0.5em;
            }

            .art {
                flex: 0 0 auto;
                width: 2.4em;
                height: 2.4em;
                object-fit: contain;
            }

            .lines {
                min-width: 0;
            }

            .name {
                color: var(--pmd-gold-bright, #ffd54f);
                overflow-wrap: anywhere;
            }

            .sub {
                font-size: 0.85em;
                line-height: 1.35;
                opacity: 0.85;
                overflow-wrap: anywhere;
            }

            .body {
                margin-top: 0.35em;
                opacity: 0.9;
                overflow-wrap: anywhere;
            }
        `,
    ],
})
export class PmdHoverDetailPanelComponent {
    readonly detail = input<PmdHoverDetail | null>(null);
}
