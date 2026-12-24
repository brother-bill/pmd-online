import {
    noticeRectsIntersect,
    placeScreenNotice,
    type NoticeRect,
    type ScreenNoticePlacement,
    type ScreenNoticePlacementInput,
} from '../../../../shared/lib/screen-notice/screen-notice-placement';

/** The corners in the order they are tried: a thumb's first, where the face buttons were. */
const CORNERS: readonly { readonly x: number; readonly y: number }[] = [
    { x: 1, y: 1 },
    { x: 1, y: 0 },
    { x: 0, y: 1 },
    { x: 0, y: 0 },
];

/** How far from the first corner still counts as beside it, in the button's own widths. */
const NEAR_WIDTHS = 2;

/** True when `spot` is on the screen and `margin` clear of every obstacle. */
function isClear(spot: { readonly left: number; readonly top: number }, input: ScreenNoticePlacementInput): boolean {
    const { viewport, insets, margin, size } = input;
    const box: NoticeRect = { ...spot, right: spot.left + size.width, bottom: spot.top + size.height };
    if (box.left < insets.left || box.top < insets.top) return false;
    if (box.right > viewport.width - insets.right || box.bottom > viewport.height - insets.bottom) return false;
    // Half a pixel of give: a placement is rounded to whole pixels.
    const gap = margin - 0.5;
    return !input.obstacles.some(
        rect =>
            rect.right > rect.left &&
            rect.bottom > rect.top &&
            noticeRectsIntersect(box, {
                left: rect.left - gap,
                top: rect.top - gap,
                right: rect.right + gap,
                bottom: rect.bottom + gap,
            }),
    );
}

/**
 * Where a small button near a corner stands: bottom right, beside whatever
 * is docked there (a Friends button, the dungeon's bar), as long as that is
 * within `NEAR_WIDTHS` of its own widths of the corner. Failing that,
 * `placeScreenNotice` from each corner in turn, and of the clear spots the
 * one nearest its own corner (ties go to the earlier corner). `held`, where it stands now, is kept for
 * as long as it stays clear, so the button never moves under a finger
 * because something elsewhere on the screen did.
 */
export function placeNearCorner(
    input: Omit<ScreenNoticePlacementInput, 'anchor'>,
    held: { readonly left: number; readonly top: number } | null = null,
): ScreenNoticePlacement {
    if (held && isClear(held, input)) return { left: held.left, top: held.top, clear: true };
    const { viewport, insets, margin, size } = input;
    let best: { placement: ScreenNoticePlacement; distance: number } | null = null;
    for (const corner of CORNERS) {
        const placement = placeScreenNotice({ ...input, anchor: corner });
        const x = corner.x === 0 ? insets.left + margin : viewport.width - insets.right - margin - size.width;
        const y = corner.y === 0 ? insets.top + margin : viewport.height - insets.bottom - margin - size.height;
        const distance = Math.hypot(placement.left - x, placement.top - y);
        if (corner === CORNERS[0] && placement.clear && distance <= NEAR_WIDTHS * size.width) return placement;
        const better =
            !best ||
            (placement.clear && !best.placement.clear) ||
            (placement.clear === best.placement.clear && distance < best.distance - 1);
        if (better) best = { placement, distance };
    }
    return best!.placement;
}
