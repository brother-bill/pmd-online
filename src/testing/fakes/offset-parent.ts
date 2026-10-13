/**
 * Make jsdom report every attached element as laid out, and return the undo.
 *
 * jsdom has no layout, so `offsetParent` is null for every element — and the
 * dialog layer's focus walk filters its ring by exactly that (a control with
 * no offset parent is hidden). Left alone, every dialog looks to the real
 * service like it has no controls at all, and a keyboard or pad path through
 * it passes vacuously or fails for jsdom's reason rather than the dialog's.
 * Pointing `offsetParent` at the parent element lets the shipped navigation
 * code run for real.
 *
 * It patches `HTMLElement.prototype`, which every spec file in the worker
 * shares (`isolate: false`), so the undo is not optional: call it in
 * `afterEach`, or in a `finally` around the one case that needs it.
 */
export function makeElementsVisible(): () => void {
    const descriptor = Object.getOwnPropertyDescriptor(HTMLElement.prototype, 'offsetParent');
    Object.defineProperty(HTMLElement.prototype, 'offsetParent', {
        configurable: true,
        get(this: HTMLElement) {
            return this.parentElement;
        },
    });
    return () => {
        if (descriptor) Object.defineProperty(HTMLElement.prototype, 'offsetParent', descriptor);
        else delete (HTMLElement.prototype as unknown as Record<string, unknown>)['offsetParent'];
    };
}
