import { Injectable, computed, signal, type Signal } from '@angular/core';
import { BALANCE } from '../../config/balance.config';
import type { MoveUser } from '../../lib/pokemon-data';
import { clamp } from '../../lib/util/clamp';

/** One move button the preview can stand beside. */
export interface MovePreviewAnchor {
    readonly element: HTMLElement;
    /** The move's name, as `moveDetails()` reads it. */
    readonly move: Signal<string>;
    /** Whose move it is, or null where the list is nobody's. */
    readonly user: Signal<MoveUser | null>;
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

/** The attribute a screen puts on what the card must keep clear of (`placeMovePreview`'s `avoid`). */
export const MOVE_PREVIEW_AVOID = 'data-move-preview-avoid';

/**
 * Where the card goes: on the first side in `sides` where it fits whole
 * inside `bounds`, flush against the move LIST (`region`), so it covers
 * none of the moves and a pointer can cross from the list onto it; lined up
 * with the move itself (`anchor`) along the other axis, held inside the
 * bounds. When no side fits whole, the side with the most room, clamped.
 *
 * `avoid` is what the screen marked to keep clear (`MOVE_PREVIEW_AVOID`: the
 * picker's Confirm row, the control panel's title and keys). The card takes
 * the first of those sides where it covers none of it, and on each side it
 * may slide along the list, still beside the move, or else stand further out,
 * past what is in the way. When every side covers some, the spot that covers
 * least. With nothing marked, the paragraph above is the whole rule.
 */
export function placeMovePreview(
    anchor: PreviewRect,
    region: PreviewRect,
    size: { width: number; height: number },
    bounds: { width: number; height: number },
    sides: readonly MovePreviewSide[] = MOVE_PREVIEW_SIDES,
    avoid: readonly PreviewRect[] = [],
): PreviewPlacement {
    const room: Record<MovePreviewSide, number> = {
        right: bounds.width - (region.left + region.width),
        left: region.left,
        below: bounds.height - (region.top + region.height),
        above: region.top,
    };
    const spare = (side: MovePreviewSide) => room[side] - (side === 'left' || side === 'right' ? size.width : size.height);
    const order = sides.length > 0 ? sides : MOVE_PREVIEW_SIDES;
    const whole = order.filter(side => spare(side) >= 0);
    const usable = whole.length > 0 ? whole : [...order].sort((a, b) => spare(b) - spare(a));

    let best: PreviewPlacement | null = null;
    let least = Infinity;
    for (const side of usable) {
        for (const spot of spotsOn(side, anchor, region, size, bounds, avoid)) {
            const covered = avoid.reduce((sum, area) => sum + overlapArea({ ...spot, ...size }, area), 0);
            if (covered >= least) continue;
            best = { side, ...spot };
            least = covered;
            if (covered === 0) return best;
        }
    }
    return best!;
}

/**
 * The spots to try on one side, best first: flush and level with the move;
 * slid along the list just clear of an area, nearest first, as long as it is
 * still beside the move; then further out, just past an area, nearest first.
 */
function spotsOn(
    side: MovePreviewSide,
    anchor: PreviewRect,
    region: PreviewRect,
    size: { width: number; height: number },
    bounds: { width: number; height: number },
    avoid: readonly PreviewRect[],
): { left: number; top: number }[] {
    const beside = side === 'left' || side === 'right';
    // `out` runs away from the list, `along` runs beside it.
    const out = beside ? spanX : spanY;
    const along = beside ? spanY : spanX;
    const outSize = beside ? size.width : size.height;
    const alongSize = beside ? size.height : size.width;
    const maxOut = (beside ? bounds.width : bounds.height) - outSize;
    const maxAlong = (beside ? bounds.height : bounds.width) - alongSize;
    const outward = side === 'right' || side === 'below';
    const past = (r: PreviewRect) => clamp(outward ? out(r).end : out(r).start - outSize, 0, maxOut);

    const flush = past(region);
    const level = clamp(along(anchor).start, 0, maxAlong);
    const nearest = (from: number) => (a: number, b: number) => Math.abs(a - from) - Math.abs(b - from);
    const slid = avoid
        .flatMap(area => [along(area).start - alongSize, along(area).end])
        .map(at => clamp(at, 0, maxAlong))
        .filter(at => at < along(anchor).end && at + alongSize > along(anchor).start)
        .sort(nearest(level));
    const further = avoid
        .map(past)
        .filter(at => (outward ? at > flush : at < flush))
        .sort(nearest(flush));

    return [
        { out: flush, along: level },
        ...slid.map(at => ({ out: flush, along: at })),
        ...further.map(at => ({ out: at, along: level })),
    ].map(spot => (beside ? { left: spot.out, top: spot.along } : { left: spot.along, top: spot.out }));
}

const spanX = (r: PreviewRect) => ({ start: r.left, end: r.left + r.width });
const spanY = (r: PreviewRect) => ({ start: r.top, end: r.top + r.height });

/** How many square px of `b` lie under `a`. */
function overlapArea(a: PreviewRect, b: PreviewRect): number {
    const shared = (p: { start: number; end: number }, q: { start: number; end: number }) =>
        Math.max(0, Math.min(p.end, q.end) - Math.max(p.start, q.start));
    return shared(spanX(a), spanX(b)) * shared(spanY(a), spanY(b));
}

/** The move list a button is in, which the card stands beside; the button itself outside one. */
export function moveListOf(element: HTMLElement): HTMLElement {
    return element.closest<HTMLElement>('[data-move-list]') ?? element;
}

/** Is there ground between the card and the move list? (2px: the card is placed on whole design px.) */
function standsApart(card: HTMLElement, list: HTMLElement): boolean {
    const a = card.getBoundingClientRect();
    const b = list.getBoundingClientRect();
    return a.left > b.right + 2 || b.left > a.right + 2 || a.top > b.bottom + 2 || b.top > a.bottom + 2;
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

    /** Whose move it is, for the type its forme gives the move. */
    readonly user = computed(() => this.active()?.user() ?? null);

    /** The hover's end, while the pointer crosses the ground between a move and a card that stands apart. */
    private crossing: ReturnType<typeof setTimeout> | undefined;

    hover(anchor: MovePreviewAnchor): void {
        this.keepHover();
        this.dismissed.set(null);
        this.hovered.set(anchor);
    }

    /** The pointer reached the card: the hover it came from stays. */
    keepHover(): void {
        clearTimeout(this.crossing);
    }

    /**
     * The pointer left `anchor` (or the card) for `to`: still on the card or
     * the move keeps it. A card standing apart from its list gives the pointer
     * a moment to cross to it (WCAG 1.4.13, hoverable).
     */
    unhover(to: EventTarget | null, card: HTMLElement | null): void {
        const anchor = this.hovered();
        if (!anchor) return;
        if (to instanceof Node && (anchor.element.contains(to) || card?.contains(to))) return;
        this.keepHover();
        if (!card || !standsApart(card, moveListOf(anchor.element))) {
            this.hovered.set(null);
            return;
        }
        this.crossing = setTimeout(() => {
            if (this.hovered() === anchor) this.hovered.set(null);
        }, BALANCE.movePreviewCrossMs);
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
