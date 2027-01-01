import { DestroyRef, Directive, ElementRef, inject, input } from '@angular/core';
import type { MoveUser } from '../../lib/pokemon-data';
import { MOVE_PREVIEW_SIDES, MovePreviewController, type MovePreviewAnchor, type MovePreviewSide } from './move-preview.controller';

/**
 * A move button whose move's details show in the preview card
 * (`app-move-preview`) by every input there is:
 *
 * - **Mouse or pen**: pointing at it shows the card, and leaving it hides
 *   the card, unless the pointer went onto the card itself.
 * - **Keyboard and pad**: focus shows it (Tab, the arrow walk, the d-pad's
 *   walk, which focuses each control in turn), blur hides it.
 * - **Touch**: a tap shows it, and a tap anywhere else hides it.
 * - **Escape** hides it where it stands, focus staying put (and that press
 *   does nothing else; the next Escape is the screen's).
 *
 * The host stays the screen's own `libGameBtn` (its ring, its click); this
 * only adds the card, and `aria-describedby` naming it, so a screen reader
 * reads the details with the button. The card stands beside the closest
 * `[data-move-list]` around the button, so it never covers the other moves.
 */
@Directive({
    selector: '[appMovePreview]',
    standalone: true,
    host: {
        '[attr.aria-describedby]': 'controller.id',
        '(pointerenter)': 'onPointerEnter($event)',
        '(pointerleave)': 'onPointerLeave($event)',
        '(pointerup)': 'onPointerUp($event)',
        '(focus)': 'controller.focus(anchor)',
        '(blur)': 'controller.blur(anchor)',
        '(keydown.escape)': 'onEscape($event)',
    },
})
export class MovePreviewDirective {
    /** The move, by name. */
    readonly appMovePreview = input.required<string>();
    /** Whose move it is, for the type its forme gives the move. */
    readonly movePreviewUser = input<MoveUser | null>(null);
    /** The sides of the move list the card may stand on, in order. */
    readonly movePreviewSides = input<readonly MovePreviewSide[]>(MOVE_PREVIEW_SIDES);

    protected readonly controller = inject(MovePreviewController);
    protected readonly anchor: MovePreviewAnchor = {
        element: inject<ElementRef<HTMLElement>>(ElementRef).nativeElement,
        move: this.appMovePreview,
        user: this.movePreviewUser,
        sides: this.movePreviewSides,
    };

    constructor() {
        inject(DestroyRef).onDestroy(() => this.controller.release(this.anchor));
    }

    protected onPointerEnter(event: PointerEvent): void {
        // A finger has no hover: its pointerenter is the tap, handled on pointerup.
        if (event.pointerType !== 'touch') this.controller.hover(this.anchor);
    }

    protected onPointerLeave(event: PointerEvent): void {
        if (event.pointerType !== 'touch') this.controller.unhover(event.relatedTarget, this.card());
    }

    protected onPointerUp(event: PointerEvent): void {
        if (event.pointerType === 'touch') this.controller.pin(this.anchor);
    }

    protected onEscape(event: Event): void {
        if (event.defaultPrevented || !this.controller.dismiss()) return;
        event.preventDefault();
        event.stopPropagation();
    }

    private card(): HTMLElement | null {
        return this.anchor.element.ownerDocument.getElementById(this.controller.id)?.closest('app-move-preview') ?? null;
    }
}
