/**
 * Where a 3D view's walk-up prompt chip sits (owner 2026-11-04: "[E] For
 * sale: plot 3" covered the walker). The chip hangs UP from its point
 * (`translate(-50%, -100%)`), and a prompt that rides on the leader, or
 * names a thing beside it, put that point at the walker's feet: the chip
 * then drew over the walker's whole body. The chip's foot goes no lower
 * than the walker's head, `gapPx` clear of it; a point already above the
 * head (a door, a sign on the far side) keeps its own place.
 *
 * Canvas px, y down. A missing head (the leader not projected) leaves the
 * point as it was.
 */
export function promptChipFootY(anchorY: number, leaderHeadY: number | null, gapPx = 4): number {
    if (leaderHeadY === null || !Number.isFinite(leaderHeadY)) return anchorY;
    return Math.min(anchorY, leaderHeadY - gapPx);
}

/**
 * `promptChipFootY` for a label that is not the prompt (a slot sign's
 * words): it hangs over its own thing, and only a label close to the
 * walker across the screen, within `clearancePx` of the head's x, can
 * cover it. That one is raised over the head; any other keeps its place.
 */
export function labelFootY(
    anchor: { readonly x: number; readonly y: number },
    leaderHead: { readonly x: number; readonly y: number } | null,
    clearancePx: number,
    gapPx = 4,
): number {
    if (!leaderHead || !Number.isFinite(leaderHead.x) || Math.abs(anchor.x - leaderHead.x) > clearancePx) return anchor.y;
    return promptChipFootY(anchor.y, leaderHead.y, gapPx);
}
