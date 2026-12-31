/** `MouseEvent.button` → its bit in `MouseEvent.buttons`: the middle and right ones trade places. */
const BUTTON_BIT: readonly number[] = [1, 4, 2, 8, 16];

/**
 * Is this mousedown a second button, pressed while another is held?
 *
 * Pointer Events fire `pointerdown` for the FIRST button only: the next one
 * is a `pointermove` with more `buttons`, while `mousedown` fires for each.
 * So whatever answers "any press" by `pointerdown` never hears the left click
 * of a right-button hold, and listens for this one beside it. A lone button's
 * mousedown is not one, so the two never answer the same press twice.
 */
export function isChordedPress(event: Event): boolean {
    const { button, buttons } = event as MouseEvent;
    return (buttons & ~(BUTTON_BIT[button] ?? 0)) !== 0;
}
