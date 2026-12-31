import { heldKeyToken } from '../../config/input-bindings.config';
import { acceptsTypedText } from './typed-text';

/**
 * Which keys are down right now, by binding token — the keyboard half of a
 * HELD action (`HELD_ACTIONS`), which a walker polls every frame.
 *
 * Why not Phaser's `addKey`: a held binding is remappable, so its key is a
 * token (`'shift'`, `'b'`), not a Phaser key code, and a second table from
 * one to the other would be a second spelling of every key. This reads the
 * same `KeyboardEvent.key` the token was made from.
 *
 * Two rules make it safe to poll:
 * - **Typing is not holding.** A keydown aimed at a control that takes typed
 *   text (`acceptsTypedText`: the chat field, a team name) is not recorded,
 *   so a capital letter typed in chat does not leave a sprint held behind it.
 * - **Nothing sticks.** Each key is filed under its physical `code`, so its
 *   keyup clears it even when the `key` changed in between (Shift let go
 *   before a `1` turns its keyup into `!`), and losing focus clears every
 *   key, because the keyup of a key released in another window never comes.
 *   Keyups are honoured whatever they land on.
 *
 * Listens in the CAPTURE phase, ahead of anything that stops a key's
 * propagation (the Controls dialog's capture does, on purpose).
 */
export class HeldKeys {
    /** `KeyboardEvent.code` (or `key` when a synthetic event has none) → token. */
    private readonly down = new Map<string, string>();

    /** Token → how many times it has gone down (an auto-repeat is not one). */
    private readonly presses = new Map<string, number>();

    constructor(private readonly target: EventTarget) {
        target.addEventListener('keydown', this.onKeydown, true);
        target.addEventListener('keyup', this.onKeyup, true);
        target.addEventListener('blur', this.clear);
    }

    /**
     * Is this binding token held? A token with modifiers (`'shift+b'`, which
     * only a hand-edited store can hold) is held while every part is.
     */
    isDown(token: string): boolean {
        const held = new Set(this.down.values());
        return token.split('+').every(part => held.has(part));
    }

    /**
     * How often this one-key token has been pressed so far. A poll that kept
     * the last answer sees a press even when it was let go again before the
     * next frame, which `isDown` cannot show it.
     */
    pressCount(token: string): number {
        return this.presses.get(token) ?? 0;
    }

    /** Forget every key — the page lost focus, or a test wants a clean slate. */
    readonly clear = (): void => {
        this.down.clear();
    };

    dispose(): void {
        this.target.removeEventListener('keydown', this.onKeydown, true);
        this.target.removeEventListener('keyup', this.onKeyup, true);
        this.target.removeEventListener('blur', this.clear);
        this.down.clear();
    }

    private readonly onKeydown = (event: Event): void => {
        if (!(event instanceof KeyboardEvent) || event.isComposing) return;
        if (acceptsTypedText(event.target)) return;
        const token = heldKeyToken(event);
        this.down.set(slot(event), token);
        if (!event.repeat) this.presses.set(token, this.pressCount(token) + 1);
    };

    private readonly onKeyup = (event: Event): void => {
        if (!(event instanceof KeyboardEvent)) return;
        this.down.delete(slot(event));
    };
}

function slot(event: KeyboardEvent): string {
    return event.code || `key:${event.key.toLowerCase()}`;
}
