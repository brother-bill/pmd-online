/**
 * The one set of numbers behind `appAutoScrollOverflow`
 * (shared/directives/auto-scroll-overflow.directive.ts).
 *
 * Dialog text is never ellipsed here: "…" says there is more and then makes
 * sure you can never read it, which for an item description or a mission
 * brief is the same as not shipping the text at all (owner, 2026-09-21). A
 * box that overflows scrolls itself instead, and these are the four numbers
 * that decide how.
 *
 * They are stated once, in a config next to ui-scale/ui-sfx rather than in
 * the directive, for the reason every tuning number in this app is: the spec
 * that locks the state machine imports THESE, so a retune is one edit and
 * the test follows it instead of contradicting it.
 */
export const AUTO_SCROLL = {
    /**
     * Still at each end before moving on. Long enough to read the first line
     * before it slides, and to read the last one before it snaps back —
     * 1.5s is the owner's "short dwell", and both ends use the same value
     * because an asymmetric pair reads as a stutter rather than a rhythm.
     */
    dwellMs: 1500,

    /**
     * Reading speed, not travel speed. 30px/s moves a 12px line by roughly
     * two and a half line boxes per second at the app's smallest text — slow
     * enough that the eye tracks it rather than re-finding its place, and
     * the dwell at the bottom is what covers the last line either way.
     */
    speedPxPerSecond: 30,

    /**
     * The return trip is not reading, it is rewinding, so it runs 8x. Fast
     * enough to read as "back to the top" rather than as a second pass in
     * the other direction (which would be a pause-hostile thing to show a
     * reader: two directions of travel and no still frame between them).
     */
    resetPxPerSecond: 240,

    /**
     * After a manual scroll, how long the box stays where the reader put it.
     * Hover/focus pause indefinitely (WCAG 2.2.2); this is for the reader
     * who flicked a touch box and then took their finger off it — resuming
     * instantly would yank the text out from under them, and never resuming
     * would leave a half-read box parked forever.
     */
    resumeAfterManualMs: 4000,

    /**
     * Below this, "overflow" is subpixel rounding rather than text. The pane
     * zoom (--ui-magnification) makes every box height fractional, so a box
     * that fits exactly still reports a scrollHeight a whisker over its
     * clientHeight — without a floor, every label in the app would creep.
     */
    overflowEpsilonPx: 1,

    /**
     * The fade that says "there is more this way" on a box whose scrollbar
     * is hidden (the single-line labels — a horizontal bar under a 12px row
     * label is taller than the row). It is the reduced-motion affordance
     * required by the ticket, so it is drawn whether or not anything moves.
     */
    fadePx: 16,
} as const;
