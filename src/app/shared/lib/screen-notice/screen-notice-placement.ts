/**
 * Where a screen notice stands (owner 2026-11-30: Auto's "lowered the video
 * quality" line sat under the chat in the bottom left). The notice is one
 * box in screen space, and everything it must never cover or be covered by
 * (the chat, the HUD dock, the touch deck, a 3D view's HUD, the banners)
 * declares itself with `SCREEN_NOTICE_AVOID_ATTR`. This module is the rule
 * alone, over plain rectangles in client px, so it is held by unit specs
 * at every screen shape without a browser.
 *
 * The rule:
 * - The notice stays inside the viewport less the safe-area insets and a
 *   margin (`ScreenNoticePlacementInput.margin`).
 * - Every obstacle is grown by the margin, so the notice never touches one.
 * - Candidate spots are the bounds' edges and center on each axis, and each
 *   obstacle's outside edges (left of it, right of it, above it, below it),
 *   every pairing of an x and a y, clamped into the bounds.
 * - The clear spot nearest the preferred anchor (bottom center, where a
 *   toast is looked for, unless the caller names another) wins; ties go to the earlier candidate.
 * - With no clear spot (a screen full of controls) the one covering the
 *   least obstacle area wins, then the nearest. `clear` says which it was.
 */

/** The attribute an element wears to keep every screen notice off it. */
export const SCREEN_NOTICE_AVOID_ATTR = 'data-screen-notice-avoid';

/** A box in client px. */
export interface NoticeRect {
    readonly left: number;
    readonly top: number;
    readonly right: number;
    readonly bottom: number;
}

/** The safe-area insets, in client px (`env(safe-area-inset-*)`). */
export interface NoticeInsets {
    readonly top: number;
    readonly right: number;
    readonly bottom: number;
    readonly left: number;
}

export const NO_INSETS: NoticeInsets = { top: 0, right: 0, bottom: 0, left: 0 };

export interface ScreenNoticePlacementInput {
    /** The layout viewport, client px. */
    readonly viewport: { readonly width: number; readonly height: number };
    readonly insets: NoticeInsets;
    /** The gap kept from the screen's (safe) edges and from every obstacle. */
    readonly margin: number;
    /** The notice's own box. */
    readonly size: { readonly width: number; readonly height: number };
    /** What the notice must stay off. */
    readonly obstacles: readonly NoticeRect[];
    /**
     * Where it stands with nothing in the way, as a share of the bounds on
     * each axis (0 is left or top). Absent, bottom center: a toast's place.
     */
    readonly anchor?: { readonly x: number; readonly y: number };
}

export interface ScreenNoticePlacement {
    /** The notice's top-left corner, client px. */
    readonly left: number;
    readonly top: number;
    /** True when the spot touches no obstacle. */
    readonly clear: boolean;
}

/** True when two boxes share any area (touching edges do not). */
export function noticeRectsIntersect(a: NoticeRect, b: NoticeRect): boolean {
    return a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom;
}

function overlapArea(a: NoticeRect, b: NoticeRect): number {
    const w = Math.min(a.right, b.right) - Math.max(a.left, b.left);
    const h = Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top);
    return w > 0 && h > 0 ? w * h : 0;
}

function clampInto(value: number, low: number, high: number): number {
    // An oversized notice keeps its start edge in view.
    return high < low ? low : Math.min(Math.max(value, low), high);
}

/** Where the notice goes: see the module's note for the rule. */
export function placeScreenNotice(input: ScreenNoticePlacementInput): ScreenNoticePlacement {
    const { viewport, insets, margin, size } = input;
    const minX = insets.left + margin;
    const minY = insets.top + margin;
    const maxX = viewport.width - insets.right - margin - size.width;
    const maxY = viewport.height - insets.bottom - margin - size.height;
    const midX = (minX + maxX) / 2;
    const midY = (minY + maxY) / 2;
    const anchor = input.anchor ?? { x: 0.5, y: 1 };
    const anchorX = minX + (maxX - minX) * anchor.x;
    const anchorY = minY + (maxY - minY) * anchor.y;

    const grown = input.obstacles
        .filter(rect => rect.right > rect.left && rect.bottom > rect.top)
        .map(rect => ({
            left: rect.left - margin,
            top: rect.top - margin,
            right: rect.right + margin,
            bottom: rect.bottom + margin,
        }));

    // The anchor first, so it wins a tie.
    const xs = [anchorX, midX, minX, maxX];
    const ys = [anchorY, maxY, minY, midY];
    for (const rect of grown) {
        xs.push(rect.right, rect.left - size.width);
        ys.push(rect.bottom, rect.top - size.height);
    }
    const seenX = new Set<number>();
    const seenY = new Set<number>();
    const clampedXs = xs.map(x => clampInto(x, minX, maxX)).filter(x => !seenX.has(x) && seenX.add(x));
    const clampedYs = ys.map(y => clampInto(y, minY, maxY)).filter(y => !seenY.has(y) && seenY.add(y));

    let best: { left: number; top: number; covered: number; distance: number } | null = null;
    for (const top of clampedYs) {
        for (const left of clampedXs) {
            const box = { left, top, right: left + size.width, bottom: top + size.height };
            let covered = 0;
            for (const rect of grown) covered += overlapArea(box, rect);
            const distance = Math.hypot(left - anchorX, top - anchorY);
            if (!best || covered < best.covered || (covered === best.covered && distance < best.distance)) {
                best = { left, top, covered, distance };
            }
        }
    }
    // `xs` and `ys` are never empty, so neither is the loop.
    const chosen = best ?? { left: clampInto(anchorX, minX, maxX), top: clampInto(anchorY, minY, maxY), covered: 0 };
    return { left: Math.round(chosen.left), top: Math.round(chosen.top), clear: chosen.covered === 0 };
}
