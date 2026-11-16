/**
 * Is this wheel turn the camera's? (Owner, playtest 2026-11-03: scrolling the
 * battle log or the Quick Chat list said "Your eyes won't pull that far!",
 * the locked-zoom refusal.)
 *
 * The rule: the wheel zooms, or is refused, only when it turned over the
 * game canvas itself. A wheel over any DOM surface (the log, Quick Chat, a
 * card) is that surface's: it scrolls when it can and does nothing when it
 * cannot, and the scene never answers it. Phaser listens on the canvas, so
 * this is a guard for the edge where a DOM layer lets a wheel through
 * (`pointer-events: none`) or the input plugin is pointed at a wider target.
 *
 * A wheel with no DOM event behind it (a synthetic one, in a spec or a
 * probe) is the camera's, as it was before this rule.
 */
export function wheelReachesCamera(event: { readonly target: EventTarget | null } | null | undefined, canvas: EventTarget | null): boolean {
    if (!event || !canvas) return true;
    return event.target === canvas;
}
