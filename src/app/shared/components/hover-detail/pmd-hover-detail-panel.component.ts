import { ChangeDetectionStrategy, Component, input, output } from '@angular/core';
import { ItemIconComponent } from '../item-icon/item-icon.component';
import { LibGameButtonDirective } from '@singularity/ngx-ui';

/**
 * One thing a player can DO to the item a card describes — Withdraw, Deposit,
 * Buy (owner, 2026-09-29: "can we add the withdraw and deposit buttons in the
 * panel that appears when hovering too? … Should be reachable via controller
 * too.").
 *
 * An action on a card is only ever a second DOOR to a button the dialog
 * already has: `run` calls the same method that button's `(click)` calls, so
 * there is one code path per move and the card cannot do something the
 * dialog's own menu refuses.
 */
export interface PmdHoverDetailAction {
    /** What the button says, already translated — like every field here. */
    label: string;
    /** Its accessible name, when the label alone does not say what it acts on. */
    ariaLabel?: string;
    /** The dialog's own handler for this move. Awaited when it returns a promise. */
    run: () => unknown;
    /** A move that cannot happen now (a stuck pile, a sold-out shelf). */
    disabled?: boolean;
    /**
     * The one move `DIALOG_DETAIL_PRIMARY` (Y / F) makes straight from the
     * focused cell, without going into the card. At most one per card.
     */
    primary?: boolean;
}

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
    /**
     * An ITEM's icon, drawn through `ItemIconComponent` so the card shows
     * the same picture the cell does (a furniture piece's own art, frame 0
     * of a strip). Wins over `iconUrl`; a card names one or the other.
     */
    iconItemId?: string;
    /**
     * The item's moves, drawn as real buttons along the card's foot. Omit
     * for a card that only describes (the card is then exactly what it was
     * before it had any).
     */
    actions?: readonly PmdHoverDetailAction[];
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
 * ## Its words are purely visual, and that is load-bearing
 *
 * `aria-hidden="true"` on everything that DESCRIBES, nothing announced. The
 * cell's own `aria-label` and the dialog's footer pane are the accessible
 * surfaces and they already say all of this; a live popout carrying the same
 * words would make a screen reader read every item twice. The roving cursor
 * is what a keyboard and a controller move, so the description is a second
 * RENDERING of the cursor's item, never a second source of it.
 *
 * The ACTIONS are the exception, and have to be: a control inside an
 * `aria-hidden` subtree is a focusable thing AT is told does not exist
 * (4.1.2). So they sit outside the hidden part, as a named group of real
 * buttons, and focus only ever arrives there on purpose — X / R from the
 * focused cell (`PmdHoverDetailDirective.enterActions`). A mouse press on one
 * does not move focus at all (`mousedown` is prevented), so pointing at the
 * card never pulls the cursor out of the grid behind the player's back.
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
    imports: [LibGameButtonDirective, ItemIconComponent],
    changeDetection: ChangeDetectionStrategy.OnPush,
    host: {
        // No aria-hidden HERE any more: the description inside is hidden,
        // the actions beside it are not — see above.
        class: 'pmd-hover-detail',
    },
    template: `
        @if (detail(); as item) {
        <div class="info" aria-hidden="true">
            <div class="head">
                @if (item.iconItemId) {
                <app-item-icon class="art" [itemId]="item.iconItemId" />
                } @else if (item.iconUrl) {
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
        </div>
        @if (item.actions?.length) {
        <!-- Tracked by position: a label carries a count that changes with
             every move, and a button rebuilt under the focus it holds drops
             that focus. -->
        <div class="actions" role="group" [attr.aria-label]="actionsLabel() || null">
            @for (action of item.actions; track $index) {
            <button
                type="button"
                libGameBtn variant="secondary" class="action"
                [class.primary]="action.primary"
                [disabled]="action.disabled"
                [attr.aria-label]="action.ariaLabel || null"
                (mousedown)="$event.preventDefault()"
                (click)="act.emit(action)">
                {{ action.label }}
            </button>
            }
        </div>
        @if (hint()) {
        <!-- The same shortcuts the cell answers to, in the device's own
             words. Decoration: the buttons carry their names. -->
        <p class="hint" aria-hidden="true">{{ hint() }}</p>
        }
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

            .actions {
                display: flex;
                flex-wrap: wrap;
                gap: 0.4em;
                margin-top: 0.5em;
            }

            /* WCAG 2.2 AA's 24 CSS px target (2.5.8) as a floor, in real
               pixels because this is screen space; the em term is what it
               grows to at every magnification above the floor. */
            .action {
                min-width: max(24px, 2.2em);
                min-height: max(24px, 2.2em);
                padding: 0.3em 0.8em;
                font-size: 1em;
                line-height: 1.2;
            }

            /* The move Y and F make — a thicker edge as well as a gold one,
               never colour alone (1.4.1), and the hint line names it. No
               bold: the pixel font has no bold face to switch to. */
            .action.primary {
                border: 2px solid var(--pmd-gold, #d4af37);
            }

            .hint {
                margin-top: 0.35em;
                font-size: 0.85em;
                line-height: 1.35;
                opacity: 0.8;
            }
        `,
    ],
})
export class PmdHoverDetailPanelComponent {
    readonly detail = input<PmdHoverDetail | null>(null);
    /** The actions group's accessible name ("Actions for Oran Berry"). */
    readonly actionsLabel = input('');
    /** The keyboard or pad shortcuts line; empty hides it. */
    readonly hint = input('');
    /** A card button was pressed. The directive runs it, so every door is one. */
    readonly act = output<PmdHoverDetailAction>();
}
