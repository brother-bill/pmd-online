/**
 * Where the title screen's four lines go, given how tall each one draws.
 *
 * Every line is held to the readable floor (`addReadableWorldText`), so on a
 * phone it draws several times its authored size: a landscape iPhone shows
 * the 1080-tall game in ~390 CSS px, and the 24px legal line would otherwise
 * reach the eye at 9 CSS px (owner 2026-10-22: "by brotherbill and friends"
 * too small to read). At its authored centre a grown line would run into its
 * neighbour, so each one keeps its centre only while it fits:
 *
 * - the byline is never pushed up into the film's wordmark (its "Online"
 *   baseline is at y 356), so it grows downward from there;
 * - the footer is never pushed off the bottom edge, so it grows upward;
 * - the graphics hint stays a gap above the footer's top, and the prompt a
 *   gap above the hint's;
 * - and when that stack no longer fits under the byline (a phone held
 *   upright shows the whole 1080-tall game 180 CSS px tall, so four lines at
 *   14 CSS px and two of them wrapped are more than the screen), the
 *   graphics hint gives way: it is the one line said again elsewhere — the
 *   main menu raises the same advice as a dialog (GraphicsNoticeService).
 *
 * At the authored sizes (any desktop) every rule is slack, and every line is
 * exactly where it was placed before the floor existed. Design space: the
 * game is 1080 tall on every screen (`gameWidthForViewport` only widens it).
 */

/** The authored size of each line, world px at zoom 1 (the 16px raster grid's height). */
export const TITLE_TEXT_PX = {
    byline: 30,
    prompt: 56,
    hint: 26,
    footer: 24,
} as const;

/** Authored centres. The byline sits just under the wordmark… */
export const BYLINE_Y = 398;
/** …the prompt low, between the Job Board and the footer… */
export const PROMPT_Y = 760;
/** …the graphics hint quiet, between the prompt and the legal line. */
export const GRAPHICS_HINT_Y = 972;
export const FOOTER_Y = 1020;

/** The film's wordmark: the baseline of "Online" (scripts/title-film town-r3/core.js `WM`). */
export const WORDMARK_BASELINE_Y = 356;
/** The game's height on every screen. */
export const TITLE_SCREEN_HEIGHT = 1080;
/** The least space between two lines, or a line and an edge, once they have grown. */
export const TITLE_LINE_GAP = 8;
/** A line wraps rather than run wider than this share of the screen. */
export const TITLE_WRAP_FRACTION = 0.92;

export interface TitleLineHeights {
    byline: number;
    prompt: number;
    hint: number;
    footer: number;
}

/** Each line's centre (every line is drawn at origin 0.5, 0.5). */
export interface TitleLineYs {
    byline: number;
    prompt: number;
    hint: number;
    footer: number;
    /** False when the stack does not fit with it: the hint is hidden. */
    hintShown: boolean;
}

/**
 * `withHint` false: no hint to place at all (the graphics look fine,
 * `graphics-advice.ts`), so the prompt sits as it does when the hint gives way.
 */
export function titleLineYs(h: TitleLineHeights, withHint = true): TitleLineYs {
    const byline = Math.max(BYLINE_Y, WORDMARK_BASELINE_Y + TITLE_LINE_GAP + h.byline / 2);
    const footer = Math.min(FOOTER_Y, TITLE_SCREEN_HEIGHT - TITLE_LINE_GAP - h.footer / 2);
    const hint = Math.min(GRAPHICS_HINT_Y, footer - h.footer / 2 - TITLE_LINE_GAP - h.hint / 2);
    const prompt = Math.min(PROMPT_Y, hint - h.hint / 2 - TITLE_LINE_GAP - h.prompt / 2);
    const bylineBottom = byline + h.byline / 2;
    if (withHint && prompt - h.prompt / 2 >= bylineBottom + TITLE_LINE_GAP - 1e-9) {
        return { byline, prompt, hint, footer, hintShown: true };
    }
    const alone = Math.min(PROMPT_Y, footer - h.footer / 2 - TITLE_LINE_GAP - h.prompt / 2);
    return { byline, prompt: alone, hint, footer, hintShown: false };
}
