import { Injectable, computed, signal, type Signal } from '@angular/core';
import { clamp } from '../../lib/util/clamp';

/** One move button the preview can stand beside. */
export interface MovePreviewAnchor {
    readonly element: HTMLElement;
    /** The move's name, as `moveDetails()` reads it. */
    readonly move: Signal<string>;
    /** Where the card may go, in order of preference, beside the anchor's move list. */
    readonly sides: Signal<readonly MovePreviewSide[]>;
}

/** A side of the anchor's move list the card can stand on. */
export type MovePreviewSide = 'right' | 'left' | 'below' | 'above';

/** The default order: beside the list first, so the card never covers the moves. */
export const MOVE_PREVIEW_SIDES: readonly MovePreviewSide[] = ['right', 'left', 'below', 'above'];

/** A box in the preview layer's own px (design space inside the overlay). */
export interface PreviewRect {
    left: number;
    top: number;
    width: number;
    height: number;
}

export interface PreviewPlacement {
    left: number;
    top: number;
    side: MovePreviewSide;
}

/**
 * Where the card goes: on the first side in `sides` where it fits whole
 * inside `bounds`, flush against the move LIST (`region`), so it covers
 * none of the moves and a pointer can cross from the list onto it; lined up
 * with the move itself (`anchor`) along the other axis, held inside the
 * bounds. When no side fits whole, the side with the most room, clamped.
 */
export function placeMovePreview(
    anchor: PreviewRect,
    region: PreviewRect,
    size: { width: number; height: number },
    bounds: { width: number; height: number },
    sides: readonly MovePreviewSide[] = MOVE_PREVIEW_SIDES,
): PreviewPlacement {
    const room: Record<MovePreviewSide, number> = {
        right: bounds.width - (region.left + region.width),
        left: region.left,
        below: bounds.height - (region.top + region.height),
        above: region.top,
    };
    const need = (side: MovePreviewSide) => (side === 'left' || side === 'right' ? size.width : size.height);
    const order = sides.length > 0 ? sides : MOVE_PREVIEW_SIDES;
    const side =
        order.find(s => room[s] >= need(s)) ??
        order.reduce((best, s) => (room[s] - need(s) > room[best] - need(best) ? s : best), order[0]!);
    const maxLeft = bounds.width - size.width;
    const maxTop = bounds.height - size.height;
    switch (side) {
        case 'right':
            return { side, left: clamp(region.left + region.width, 0, maxLeft), top: clamp(anchor.top, 0, maxTop) };
        case 'left':
            return { side, left: clamp(region.left - size.width, 0, maxLeft), top: clamp(anchor.top, 0, maxTop) };
        case 'below':
            return { side, left: clamp(anchor.left, 0, maxLeft), top: clamp(region.top + region.height, 0, maxTop) };
        case 'above':
            return { side, left: clamp(anchor.left, 0, maxLeft), top: clamp(region.top - size.height, 0, maxTop) };
    }
}

let nextPreviewId = 0;

/**
 * Which move the preview card shows, and why. Three ways in, each its own
 * slot, and the card shows the first that is set:
 *
 * 1. **Hover** (a mouse or a pen over the button, or over the card itself):
 *    what the pointer is on wins, so pointing at a move while another has
 *    focus shows the one pointed at.
 * 2. **Focus** (Tab, the arrow walk, the pad's d-pad, a click): until the
 *    button loses it.
 * 3. **A tap** (touch): until the next tap anywhere else. A tap may not
 *    focus the button (Safari) and the button may hand focus on (the
 *    hop-in's moves pass it to the first target), so it holds on its own.
 *
 * Escape dismisses the card where it stands without moving focus (WCAG
 * 1.4.13); the next hover, focus or tap brings it back.
 *
 * One per app, like the overlay it draws in: a move button anywhere says
 * which move, and the one `app-move-preview` the screen mounts draws it.
 */
@Injectable({ providedIn: 'root' })
export class MovePreviewController {
    /** The card's DOM id, which every move button names in `aria-describedby`. */
    readonly id = `move-preview-${nextPreviewId++}`;

    private readonly hovered = signal<MovePreviewAnchor | null>(null);
    private readonly focused = signal<MovePreviewAnchor | null>(null);
    private readonly pinned = signal<MovePreviewAnchor | null>(null);
    private readonly dismissed = signal<MovePreviewAnchor | null>(null);

    /** The move button the card stands beside, or null when it is hidden. */
    readonly active = computed(() => {
        const anchor = this.hovered() ?? this.focused() ?? this.pinned();
        return anchor && anchor !== this.dismissed() ? anchor : null;
    });

    /** The move the card shows. */
    readonly move = computed(() => this.active()?.move() ?? null);

    hover(anchor: MovePreviewAnchor): void {
        this.dismissed.set(null);
        this.hovered.set(anchor);
    }

    /** The pointer left `anchor` (or the card) for `to`: still on the card or the move keeps it. */
    unhover(to: EventTarget | null, card: HTMLElement | null): void {
        const anchor = this.hovered();
        if (!anchor) return;
        if (to instanceof Node && (anchor.element.contains(to) || card?.contains(to))) return;
        this.hovered.set(null);
    }

    focus(anchor: MovePreviewAnchor): void {
        this.dismissed.set(null);
        this.focused.set(anchor);
        // Focus on another move answers an older tap.
        if (this.pinned() !== anchor) this.pinned.set(null);
    }

    blur(anchor: MovePreviewAnchor): void {
        if (this.focused() === anchor) this.focused.set(null);
    }

    pin(anchor: MovePreviewAnchor): void {
        this.dismissed.set(null);
        this.pinned.set(anchor);
    }

    /** A press landed on `target`: anywhere but the tapped move or the card lets the tap go. */
    pressed(target: EventTarget | null, card: HTMLElement | null): void {
        const anchor = this.pinned();
        if (!anchor) return;
        if (target instanceof Node && (anchor.element.contains(target) || card?.contains(target))) return;
        this.pinned.set(null);
    }

    /** Escape: hide the card. True when there was one to hide. */
    dismiss(): boolean {
        const anchor = this.active();
        if (!anchor) return false;
        this.dismissed.set(anchor);
        return true;
    }

    /** The button is gone: forget it in every slot. */
    release(anchor: MovePreviewAnchor): void {
        for (const slot of [this.hovered, this.focused, this.pinned, this.dismissed]) {
            if (slot() === anchor) slot.set(null);
        }
    }
}
