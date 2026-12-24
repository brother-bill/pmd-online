import type { LibGamepadService } from '@singularity/ngx-ui';
import { acceptsTypedText } from '../../../shared/lib/input/typed-text';

/** Keys that are no press on their own: lone modifiers, locks, and what a soft keyboard or an IME sends. */
const NOT_A_PRESS: ReadonlySet<string> = new Set([
    'Shift', 'Control', 'Alt', 'AltGraph', 'Meta', 'Fn', 'FnLock', 'CapsLock', 'NumLock', 'ScrollLock', 'Process', 'Dead', 'Unidentified',
]);

export interface AnyPressOptions {
    /** Is the press this surface's? False (a dialog over it) leaves every input alone. */
    listening(): boolean;
    onPress(): void;
}

/** A key the browser, the system or a chat line should have instead. */
function passesThrough(event: KeyboardEvent): boolean {
    return (
        event.ctrlKey || event.altKey || event.metaKey || event.isComposing
        || NOT_A_PRESS.has(event.key) || /^F\d+$/.test(event.key)
        || acceptsTypedText(event.target as HTMLElement | null)
    );
}

/**
 * Hear the next press on anything (a key, a click or tap, a pad button or
 * stick, the touch deck) and keep it from doing anything else, until the
 * returned function is called.
 *
 * - Keys are heard on the window, in the capture phase, ahead of the
 *   overlay's own hotkeys and the scene's. A key already held is not a
 *   press, but its repeats are kept from the focused button too.
 * - The pad and the touch deck come through the lib's `interceptPresses`,
 *   which has the same rule for a button already held and keeps the
 *   release of a press it took.
 * - A pointer press is taken on the way down, and the click that follows it
 *   is dropped, even after listening has stopped: a tap's click is aimed
 *   where the finger was, which may be a button that has appeared since.
 *   `detail` is 0 for a click no pointer made (a key, the pad's A), which
 *   is never that one.
 */
export function listenForAnyPress(doc: Document, pad: LibGamepadService, options: AnyPressOptions): () => void {
    const win = doc.defaultView;
    if (!win) return () => undefined;

    const onKey = (event: KeyboardEvent): void => {
        if (!options.listening() || passesThrough(event)) return;
        event.preventDefault();
        event.stopPropagation();
        if (!event.repeat) options.onPress();
    };

    const stopDropping = (): void => {
        win.removeEventListener('click', dropClick, true);
        win.removeEventListener('pointerdown', stopDropping, true);
    };
    const dropClick = (event: MouseEvent): void => {
        if (event.detail === 0) return;
        stopDropping();
        event.preventDefault();
        event.stopPropagation();
    };
    const onPointer = (): void => {
        if (!options.listening()) return;
        win.addEventListener('click', dropClick, true);
        // The next press is a new one: its click is its own.
        win.addEventListener('pointerdown', stopDropping, true);
        options.onPress();
    };

    win.addEventListener('keydown', onKey, true);
    win.addEventListener('pointerdown', onPointer, true);
    const releasePad = pad.interceptPresses(
        input => {
            // The lib hears keys too: one that got past `onKey` was let through on purpose.
            if (input.kind === 'key' || !options.listening()) return false;
            options.onPress();
            return true;
        },
        { graceMs: 0 },
    );
    return () => {
        win.removeEventListener('keydown', onKey, true);
        win.removeEventListener('pointerdown', onPointer, true);
        releasePad();
    };
}
