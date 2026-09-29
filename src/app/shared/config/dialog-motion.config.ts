/**
 * The numbers behind the dialog frame's height smoothing
 * (`pmd-dialog-frame/frame-height-smoother.ts`).
 *
 * The owner, 2026-09-29: "All dialogs in pmd online are a little jarring
 * when switching tabs/content takes up different space when items are
 * loading in. It makes the dialog container flicker as it expands to fit the
 * content." The frame now HOLDS its height while content changes, then makes
 * one eased change to where the content settled. These are the timings of
 * that, stated once so the spec that locks the machine imports them rather
 * than restating them.
 */
export const DIALOG_RESIZE = {
    /**
     * How long the frame takes to reach its new height. 180ms ease-out: long
     * enough for the eye to read the panel as one box changing size rather
     * than two boxes swapped, short enough that a player who is paging
     * through tabs is never waiting on it.
     */
    durationMs: 180,

    /** CSS easing for the height transition — fast start, gentle landing. */
    easing: 'ease-out',

    /**
     * Quiet time before the frame acts on a change. Content rarely arrives in
     * one piece — a tab switch destroys the old panel, mounts the new one
     * empty and fills it from a store a frame or three later — and every
     * piece used to be its own resize. The frame waits until the content has
     * been still this long and then moves ONCE, to where it ended up.
     */
    settleMs: 60,

    /**
     * …but never longer than this after the first change of a burst. Some
     * content never goes quiet — the story box types a character every few
     * dozen milliseconds — and a frame that only moves on silence would keep
     * the new line clipped until the typing stopped. So a GROWING frame moves
     * at the latest this long after the change began, and keeps up with the
     * text in steps of about this size.
     */
    maxWaitMs: 150,

    /**
     * Quiet time before the frame SHRINKS. Growing is safe to do as soon as
     * the content settles; shrinking is not, because the most common reason
     * a panel is short is that it has not loaded yet — and shrinking to a
     * "Loading…" line only to grow straight back is the exact flicker being
     * fixed. So a smaller panel is held at the old height this long (counted
     * from the last change, like `settleMs`) before the frame eases down.
     */
    shrinkHoldMs: 350,

    /**
     * Below this a height difference is rounding, not content: the pane
     * zoom makes every box fractional (see auto-scroll.config's
     * `overflowEpsilonPx` for the same observation about scroll heights).
     */
    epsilonPx: 0.5,
} as const;
