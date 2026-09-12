import { ChangeDetectionStrategy, Component, effect, inject, input } from '@angular/core';
import { DialogRef } from '@angular/cdk/dialog';
import { applyDialogName } from '../../../../core/services/dialog/dialog-name';

/**
 * The one retro dialog panel. Every game dialog projects into this frame
 * instead of hand-rolling the chrome (border-image, dark panel background,
 * MD font) — restyling the game's dialogs means editing THIS component,
 * not seventeen copies.
 *
 * It is a PANEL, not a dialog: the `role="dialog"` belongs to the CDK
 * container this frame sits inside, and so does the accessible name. Pass
 * the name as `label` (it falls back to `title`) and the frame forwards it
 * to the container — see `applyDialogName`. A frame used outside a CDK
 * dialog (the home editor's palette) carries its own role and is untouched
 * by this.
 *
 * Slots:
 * - `[pmdDialogHeader]` — projected above the body (tab strips, custom
 *   headers). For the common plain-title case pass the `title` input
 *   (and optional `subtitle`) instead.
 * - default — the body. It is the flex-grow scroll region, so a
 *   fixed-height dialog scrolls its content while the frame stays put.
 * - `[pmdDialogFooter]` — pinned below the body (confirm rows, hints).
 *
 * Scroll ownership is structural, not conventional: exactly one element
 * per dialog owns vertical scrolling, declared via the `scroll` input.
 * `scroll="body"` (default) — the frame body is the scroller and no body
 * child may be one. `scroll="child"` — a consumer element inside the body
 * (`flex: 1; min-height: 0; overflow-y: auto`) owns it and the frame
 * forces the body to `overflow-y: hidden`, so a second (double) vertical
 * scrollbar cannot appear no matter how the available space rounds —
 * inside a zoomed pane the computed heights are fractional and used to
 * round the body a pixel past its content, growing a phantom body bar
 * next to the child's. `scroll="none"` — nothing in the dialog scrolls at
 * all, because a cursor list windows its rows instead of scrolling them
 * (docs/design/29-retro-lists.md). `dialog-scroll-ownership.spec.ts`
 * audits every consumer against this contract.
 *
 * Sizing stays with each dialog: style the `app-pmd-dialog-frame`
 * element (width/height/max-*) from the consuming component's own css.
 * The frame owns look, never layout size.
 */
@Component({
    selector: 'app-pmd-dialog-frame',
    standalone: true,
    changeDetection: ChangeDetectionStrategy.OnPush,
    host: {
        '[class.scroll-child]': "scroll() === 'child'",
        '[class.scroll-none]': "scroll() === 'none'",
    },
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
                /* Never wider or taller than the real viewport.
                 *
                 * Consumers set a fixed px width (440px is the common one) and
                 * the pane then multiplies it by the pane zoom
                 * (--ui-magnification — see shared/config/ui-scale.config.ts).
                 * On a portrait phone that is at the legibility floor, 1.3,
                 * so a 440px dialog renders at 572 CSS px — into
                 * a 390px-wide screen. It overflowed off the right edge with
                 * nothing to scroll, which is why portrait was unusable while
                 * landscape (844px wide) looked fine.
                 *
                 * max-width beats the consumer's width, so this caps all of
                 * them from one place. dvw/dvh are multiplied by the zoom
                 * inside a zoomed pane, hence the --ui-dialog-zoom-inv factor
                 * (same correction the existing max-height caps use). */
                max-width: calc(96dvw * var(--ui-dialog-zoom-inv, 0.3333));
                max-height: calc(92dvh * var(--ui-dialog-zoom-inv, 0.3333));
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
                /* Now that the frame is capped to the viewport, anything with
                 * an irreducible width (grid tables, long unbroken names) has
                 * to be reachable by panning rather than clipped off-screen. */
                overflow-x: auto;
                /* Momentum scrolling + don't hand the gesture to the page
                 * behind the dialog when the body hits its end. */
                -webkit-overflow-scrolling: touch;
                overscroll-behavior: contain;
                /* The CDK pane sets touch-action on the backdrop; the body
                 * must still take vertical drags or the dialog is unreadable
                 * on a phone (the reported "can't scroll to the content"). */
                touch-action: pan-x pan-y;
                /* Flex column so a body child can itself own the scroll
                   (flex: 1; min-height: 0; overflow-y: auto in the
                   consumer's styles) when part of the body must stay
                   pinned — e.g. a title living inside an @if branch that
                   content projection can't lift into the header slot.
                   Such a consumer must declare scroll="child" (below). */
                display: flex;
                flex-direction: column;
            }

            /* scroll="child": a body child owns vertical scrolling, so the
               body itself must never grow a scrollbar. hidden (not auto):
               fractional heights from the pane zoom can round the body a
               pixel past its content, and with auto that pixel is a second
               scrollbar — with hidden it is clipped. Horizontal panning
               stays with the body either way. */
            :host(.scroll-child) .frame-body {
                overflow-y: hidden;
            }

            /* scroll="none": NOTHING in this dialog scrolls vertically — a
               cursor list renders a window of rows and moves the window with
               the cursor instead (docs/design/29-retro-lists.md), so there is
               no scroll position to own and no bar to style. Same lockdown as
               scroll-child, deliberately stated as its OWN rule rather than
               grouped with it: dialog-scroll-ownership.spec.ts asserts each
               mode's rule with a per-selector regex, and a grouped selector
               would make both assertions pass for the wrong reason. */
            :host(.scroll-none) .frame-body {
                overflow-y: hidden;
            }
        `,
    ],
})
export class PmdDialogFrameComponent {
    /** Convenience plain-text title; use the header slot for anything richer. */
    readonly title = input<string>('');
    /**
     * The dialog's accessible name, forwarded to the CDK container (the
     * element that carries `role="dialog"`). Defaults to `title`, so a
     * dialog that passes a plain title is named for free. Dialogs that
     * render their own heading — most of them — pass it explicitly.
     */
    readonly label = input<string>('');
    /** Muted line under the title. */
    readonly subtitle = input<string>('');
    /**
     * Who owns vertical scrolling — the single scroll owner per dialog.
     * 'body' (default): the frame body scrolls; the consumer must not put
     * a vertical scroller in the body. 'child': one consumer element in
     * the body scrolls and the body is forced to overflow-y: hidden.
     * 'none': nobody scrolls — the body is pinned shut and the content
     * windows itself (an `appPmdCursorList`).
     */
    readonly scroll = input<'body' | 'child' | 'none'>('body');

    /** Null when the frame is used outside a CDK dialog (home editor). */
    private readonly dialogRef = inject<DialogRef<unknown> | null>(DialogRef, {
        optional: true,
    });

    constructor() {
        // An effect, not a one-shot: the name is usually an i18n lookup or a
        // signal (a match outcome), and it has to follow them.
        effect(() => applyDialogName(this.dialogRef, this.label() || this.title()));
    }
}
