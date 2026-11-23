/**
 * Where the front door's two films sit in the game's box (owner 2026-11-23,
 * watching production: the title loop was stretched while the intro kept its
 * black bars, so the handover jumped on every window that is not 16:9).
 *
 * ONE rule for both, so the intro's last frame and the loop's first frame
 * land on the same rectangle at every window size: the intro's `<video>`
 * (`TitleVideoService`, in CSS px of the intro layer) and the title screen's
 * poster and loop (`TitleScene`, in game px of its camera) both place
 * themselves with `filmRect`. Both boxes are the canvas's own box, so the
 * same rule over the same box is the same picture.
 *
 * The rule is CONTAIN: the whole 16:9 frame, scaled to the box's height or
 * width (whichever is tighter), centered, black in what is left. Never
 * stretched, and never cropped. Cover was the other choice, and it fails
 * the films on the boxes the game actually has. The game's box runs from
 * 16:9 to 22:9 (`game-aspect.ts`), and a 1080-row film covered in a wider
 * box loses rows top and bottom, `540 × (1 − (16/9) / aspect)` each:
 *
 * | window            | game box        | contain                  | cover: rows lost top and bottom |
 * |-------------------|-----------------|--------------------------|----------------------------------|
 * | 16:9              | 16:9            | the whole frame, no bars | none (the same picture)          |
 * | 16:10             | 16:9, page bands | the whole frame, no bars | none (the same picture)          |
 * | 4:3               | 16:9, page bands | the whole frame, no bars | none (the same picture)          |
 * | 21:9              | 21:9            | side bars, 11.9 % each   | 129 each                         |
 * | phone upright (390×844, touch) | 2.16:1 strip | side bars, 8.9 % each | 96 each                    |
 *
 * (16:10 and 4:3 windows are TALLER than the game, which keeps its 16:9 box
 * and leaves the page's own bands above and below it, outside the canvas.)
 * A touch phone's game is long side over short side either way up, so the
 * upright phone's strip is as wide as the phone held sideways. The film's
 * wordmark "PMD" stands from about row 90 (`scripts/title-film`, `WM.pmd`:
 * 228 px type on a 256 baseline) and the intro's burned-in caption from row
 * 992 (`magma.js`), so cover would graze the wordmark on that phone, cut it
 * at 21:9, and drop the caption entirely on both. Contain keeps every row.
 */

/** The films' frame (`TITLE_INTRO_VIDEO`, `TITLE_SCREEN_VIDEO`): 1920×1080, 16:9. */
export const TITLE_FILM_FRAME = { width: 1920, height: 1080 } as const;

/** A rectangle in the box's own units, from the box's top-left corner. */
export interface FilmRect {
    x: number;
    y: number;
    width: number;
    height: number;
}

/**
 * The film's picture in a `boxWidth` × `boxHeight` box: contained, centered.
 * A box with no area (not laid out yet, a hidden layer) gets an empty
 * rectangle at its origin rather than NaN.
 */
export function filmRect(
    boxWidth: number,
    boxHeight: number,
    frame: { width: number; height: number } = TITLE_FILM_FRAME,
): FilmRect {
    if (!(boxWidth > 0) || !(boxHeight > 0) || !(frame.width > 0) || !(frame.height > 0)) {
        return { x: 0, y: 0, width: 0, height: 0 };
    }
    const scale = Math.min(boxWidth / frame.width, boxHeight / frame.height);
    const width = frame.width * scale;
    const height = frame.height * scale;
    return { x: (boxWidth - width) / 2, y: (boxHeight - height) / 2, width, height };
}

/**
 * True when `inner` lies wholly inside `outer`, give or take `slackPx` on
 * each edge (a layout's sub-pixel rounding). The Skip control's rule: inside
 * the picture, never straddling its edge into a bar.
 */
export function rectInside(inner: FilmRect, outer: FilmRect, slackPx = 0): boolean {
    return (
        inner.x >= outer.x - slackPx &&
        inner.y >= outer.y - slackPx &&
        inner.x + inner.width <= outer.x + outer.width + slackPx &&
        inner.y + inner.height <= outer.y + outer.height + slackPx
    );
}
