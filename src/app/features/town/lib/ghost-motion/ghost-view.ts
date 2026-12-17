/**
 * Whether a square ghost is near enough the camera's view to be drawn
 * (#5460 step 2, doc 50 §5.3).
 *
 * Zosma's Square holds everyone in its room, and at 199 ghosts the client's
 * p99 frame time was 1.83x the empty Square's: every ghost was positioned,
 * y-sorted and animated each frame wherever it stood, while the camera (zoom
 * 3) shows about a third of the map. A ghost this says is out of view keeps
 * its place (its track is still sampled and its sprite still moved), but is
 * hidden and not animated until it comes back.
 *
 * Phaser-free: the scene hands in its camera's `worldView`, and a spec plain
 * numbers.
 */

/** The camera's view in world px (the slice of Phaser's `worldView` read here). */
export interface GhostViewRect {
    readonly x: number;
    readonly y: number;
    readonly width: number;
    readonly height: number;
}

/** How far past the view a ghost still counts as in it (`BALANCE.townGhostCull*`). */
export interface GhostViewMargins {
    /** World px past each edge that still counts as in view. */
    readonly marginPx: number;
    /** World px further still that a ghost already in view must cross to leave it. */
    readonly hysteresisPx: number;
}

/**
 * True when `point` (a ghost's feet, world px) is in `view` grown by the
 * margin, edges included.
 *
 * Hysteresis: a ghost `wasInView` keeps counting as in view until it is past
 * the margin AND the band beyond it, so one standing or pacing on the edge
 * does not flicker. A ghost out of view comes back as soon as it is inside the
 * margin.
 *
 * A view with no area is a camera that has not drawn a frame yet: there is
 * nothing to cull against, so everything counts as in view. A point that is
 * not a number is nowhere, and never in view.
 */
export function ghostInView(
    point: { readonly x: number; readonly y: number },
    view: GhostViewRect,
    margins: GhostViewMargins,
    wasInView: boolean,
): boolean {
    if (!(view.width > 0) || !(view.height > 0)) return true;
    if (!Number.isFinite(point.x) || !Number.isFinite(point.y)) return false;
    const grow = margins.marginPx + (wasInView ? margins.hysteresisPx : 0);
    return (
        point.x >= view.x - grow &&
        point.x <= view.x + view.width + grow &&
        point.y >= view.y - grow &&
        point.y <= view.y + view.height + grow
    );
}
