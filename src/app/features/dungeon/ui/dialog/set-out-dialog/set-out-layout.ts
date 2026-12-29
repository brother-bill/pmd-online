/*
 * The gate's two breakpoints, in a file of their own with no Angular in it,
 * so the e2e spec that measures the gate (gate-event-panel) can wait for the
 * dialog to have applied them for the pane it really has.
 */

/** The pane's layout, from its own width in zoomed px (doc 69 §7 "Gate breakpoints"). */
export type SetOutLayout = 'wide' | 'narrow';

/**
 * The breakpoint, in the pane's own CSS px (zoomed: a 1080p screen gives
 * the pane about 614 of them, a 1440p one about 710). ≥ 560 is the rail on
 * the left with the list and the detail beside it, which the owner's 1440p
 * monitor must get (playtest 2026-11-03); below it, a phone: the rail as a
 * strip over the list, and the detail as its own page.
 *
 * A short pane is wide from 430: a strip over the list took the map's whole
 * height on a phone on its side (owner 2026-12-27).
 */
export function setOutLayoutFor(width: number, short = false): SetOutLayout {
    return width >= (short ? 430 : 560) ? 'wide' : 'narrow';
}

/**
 * A short pane, in its own CSS px: a 1080p screen gives the gate about 330
 * of them and a phone held sideways under 300, the owner's 1440p about 380.
 * Short, the footer folds to one line so the list keeps its rows (owner:
 * "several places" at 1080p, not four).
 */
export function setOutShortFor(height: number): boolean {
    return height < 350;
}
