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

export function hudBarFollowOffsetY(cover: number, viewHeight: number, zoom: number, max = HUD_BAR_COVER_MAX): number {
    if (!(zoom > 0) || !(viewHeight > 0) || !(cover > 0)) return 0;
    const share = Math.min(cover, max);
    // `|| 0` keeps a rounded -0 out of the camera (and out of a toBe(0))
    return -Math.round((share * viewHeight) / (2 * zoom)) || 0;
}

/** From the middle of the leader's tile to the foot of the tiles round it, and a little air. */
const LOG_CLEAR_TILES = 1.7;

/** The furthest up a log moves the leader: never into the HP bar's row. */
export const HUD_LOG_COVER_MAX = 0.7;

/**
 * The cover the follow frames the leader by while a log lies over the
 * picture's foot (a phone held upright): the bar's own, unless the log would
 * reach the leader's tile or one beside it, and then just enough more to
 * clear them. So two resting lines move nothing where the picture has room.
 * `log` is the share of the view covered up to the log's top.
 */
export function hudLogFrameCover(bar: number, log: number, viewHeight: number, tilePx: number): number {
    if (!(log > 0) || !(viewHeight > 0) || !(tilePx > 0)) return bar;
    const rest = 1 - log - (LOG_CLEAR_TILES * tilePx) / viewHeight;
    return Math.min(Math.max(Math.min(bar, HUD_BAR_COVER_MAX), 1 - 2 * rest), HUD_LOG_COVER_MAX);
}

/** The share of `frame`'s height a bar whose top is at `barTop` covers, up to `max`. */
export function hudBarCover(barTop: number, frame: { top: number; bottom: number }, max = HUD_BAR_COVER_MAX): number {
    const height = frame.bottom - frame.top;
    if (!(height > 0)) return 0;
    const covered = frame.bottom - barTop;
    if (!(covered > 0)) return 0;
    return Math.min(covered / height, max);
}

/** The share of `frame`'s height covered from the top down to `bottom`: the HP bar's (`hudBarCover`'s other end). */
export function hudTopCover(bottom: number, frame: { top: number; bottom: number }): number {
    const height = frame.bottom - frame.top;
    if (!(height > 0) || !(bottom > frame.top)) return 0;
    return Math.min((bottom - frame.top) / height, HUD_BAR_COVER_MAX);
}

/**
 * How far off the view's middle, as a share of its width, the free lane lies
 * between the party panel and a floor pill that has wrapped under the HP bar
 * (an upright phone). Whoever stands in it has both pills clear of their head.
 * 0 while the pill is beside the HP bar, where nothing hangs lower.
 */
export function hudTopLane(
    frame: { left: number; right: number },
    vitals: { bottom: number },
    pill: { left: number; top: number },
    panel: { right: number },
): number {
    const width = frame.right - frame.left;
    // A pixel of slack: boxes in a row share an edge
    if (!(width > 0) || pill.top < vitals.bottom - 1 || pill.left <= panel.right) return 0;
    const middle = (Math.max(panel.right, frame.left) + pill.left) / 2;
    return Math.max(-HUD_TOP_LANE_MAX, Math.min(0, (middle - frame.left) / width - 0.5));
}

/** The furthest off the middle anybody is stood for it. */
export const HUD_TOP_LANE_MAX = 0.25;
