/**
 * How many uniform rows fit the box a list was handed — the one measurement
 * behind every windowed list (docs/design/29-retro-lists.md §3.6).
 *
 * Extracted rather than duplicated: `PmdCursorListDirective` uses it for
 * `pageSize="auto"` (it windows an array it already holds) and
 * `PmdIconGridDirective` uses it for the rows of a grid of icons — including
 * the register's box, whose window becomes a DATA page out of
 * `RosterQueryStore` (doc 29 §6f). Two consumers, two very different lists, but exactly one set of pixel traps — and each of the
 * three below produced a visible bug before it was written down:
 *
 * **Stride, not row height.** Rows carry a bottom margin; the space a row
 * costs is the distance to the next one, and the LAST row does not pay its
 * trailing margin — hence the `stride - height` credit. Off by that one
 * margin and a list that fits four rows exactly reports three.
 *
 * **offsetHeight/offsetTop, never getBoundingClientRect.** A dialog pane is
 * `zoom: --ui-magnification` (ui-scale.config.ts), and the two families of
 * geometry disagree under zoom: rects come back in real screen pixels,
 * `clientHeight`/`offsetHeight` in the element's own layout pixels. Divide
 * one by the other and the answer is off by the magnification — measured at
 * zoom 3 it reported ONE row for a box that held five.
 *
 * **One pixel held in reserve.** The pane zoom makes every computed height
 * fractional, so a list that rounds a hair taller than the body it sits in
 * loses its bottom row to a two-device-pixel clip. A row lost at an exact
 * fit is cheaper than a row that is there but unreadable.
 *
 * Returns `null` when there is nothing to measure — a zero-height box (an
 * unbounded container, or jsdom, which has no layout at all) or a list with
 * no rendered rows. Callers must treat that as "keep what you had": a
 * measurement that declines is the failure mode this design chooses, because
 * the alternative — measuring a list whose height comes from its own rows —
 * is circular and ratchets down to a single row.
 */
export function measureRowFit(host: HTMLElement): number | null {
    const avail = host.clientHeight;
    const first = host.children[0] as HTMLElement | undefined;
    if (avail <= 0 || !first?.offsetHeight) return null;

    const second = host.children[1] as HTMLElement | undefined;
    // A one-row window must still account for spacing. Otherwise a box
    // that fits two heights but not their gap alternates forever between
    // one row (measures two) and two rows (measures one).
    const view = host.ownerDocument?.defaultView;
    const rowStyle = view?.getComputedStyle(first);
    const hostStyle = view?.getComputedStyle(host);
    const px = (value: string | undefined) => Number.parseFloat(value ?? '') || 0;
    const spacing = px(rowStyle?.marginTop) + px(rowStyle?.marginBottom) + px(hostStyle?.rowGap);
    const stride = second
        ? Math.max(first.offsetHeight, second.offsetTop - first.offsetTop)
        : first.offsetHeight + Math.max(0, spacing);
    const fits = Math.max(1, Math.floor((avail - 1 + (stride - first.offsetHeight)) / stride));
    return Number.isFinite(fits) ? fits : null;
}
