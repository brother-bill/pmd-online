/**
 * The dungeon camera's framing offset for the HUD's bottom bar (doc 69 §12
 * risk 1, ticket H10).
 *
 * The bar covers the bottom of the view (about 14% of it on a desktop), so a
 * leader centred in the canvas sits low in what is left. The camera follows
 * with a vertical offset of half the covered height instead, which centres
 * the leader in the uncovered part. `cover` is the share of the view's
 * height the bar covers from the bottom (0 when it is folded away: a
 * cutscene, a phone's scripted scene); the overlay measures it and the
 * scene applies it every frame.
 *
 * Phaser centres the camera on `target - followOffset`, so a NEGATIVE y
 * moves the view down and the leader up. Whole world px, so the
 * screen-pixel grid (`camera-pixel-grid.ts`) is not handed a fraction.
 * Pure: framing only, nothing in the turn system reads the camera.
 */

/** No bar covers more than this share of the view (a guard against a bad measure). */
export const HUD_BAR_COVER_MAX = 0.4;

export function hudBarFollowOffsetY(cover: number, viewHeight: number, zoom: number): number {
    if (!(zoom > 0) || !(viewHeight > 0) || !(cover > 0)) return 0;
    const share = Math.min(cover, HUD_BAR_COVER_MAX);
    // `|| 0` keeps a rounded -0 out of the camera (and out of a toBe(0))
    return -Math.round((share * viewHeight) / (2 * zoom)) || 0;
}

/** The share of `frame`'s height a bar whose top is at `barTop` covers. */
export function hudBarCover(barTop: number, frame: { top: number; bottom: number }): number {
    const height = frame.bottom - frame.top;
    if (!(height > 0)) return 0;
    const covered = frame.bottom - barTop;
    if (!(covered > 0)) return 0;
    return Math.min(covered / height, HUD_BAR_COVER_MAX);
}

/** The share of `frame`'s height covered from the top down to `bottom`: the HP bar's (`hudBarCover`'s other end). */
export function hudTopCover(bottom: number, frame: { top: number; bottom: number }): number {
    const height = frame.bottom - frame.top;
    if (!(height > 0) || !(bottom > frame.top)) return 0;
    return Math.min((bottom - frame.top) / height, HUD_BAR_COVER_MAX);
}
