import { LibGamepadButton } from '@singularity/ngx-ui';

/**
 * The service's two station verbs and where they live (doc 45 §6.1).
 *
 * | Action   | Keyboard | Pad | Touch deck |
 * |----------|----------|-----|------------|
 * | Interact | E        | A   | A          |
 * | Work     | Space    | X   | B          |
 *
 * Move is the walker's own three input worlds (`kitchen-move-input.ts`, the
 * scene's) and is not repeated here. The touch deck is a virtual pad
 * (`virtual-pad.ts`) that `activeGamepad()` hands back like a real one, so
 * the only thing that tells the two pad rows apart is the pad's id: on a
 * real pad B is "back" by every convention in this game, and on the deck
 * it is the button under the thumb that is not A.
 *
 * Why these are not rows in `input-bindings.config.ts` yet: that file is the
 * remap store for the home/plot surfaces and is outside this ticket's reach.
 * Moving the two rows there (so a remap reaches the kitchen) is a one-line
 * change per row at the call sites below — `KITCHEN_KEYS` and
 * `kitchenPadButtons` are the only places the kitchen names a key.
 */

/** Phaser key names (`Phaser.Input.Keyboard.KeyCodes` members). */
export const KITCHEN_KEYS = {
    interact: 'E',
    work: 'SPACE',
} as const;

/** The id `virtualGamepad()` reports — the touch deck, not a real pad. */
export const TOUCH_PAD_ID = 'virtual-touch-pad';

export interface KitchenPadButtons {
    interact: number;
    work: number;
}

const REAL_PAD: KitchenPadButtons = { interact: LibGamepadButton.A, work: LibGamepadButton.X };
const TOUCH_DECK: KitchenPadButtons = { interact: LibGamepadButton.A, work: LibGamepadButton.B };

/** Which buttons mean interact and work on this pad. */
export function kitchenPadButtons(pad: Pick<Gamepad, 'id'> | null): KitchenPadButtons {
    return pad?.id === TOUCH_PAD_ID ? TOUCH_DECK : REAL_PAD;
}

/** The two verbs' state on one pad poll. */
export function readKitchenPad(pad: Pick<Gamepad, 'id' | 'buttons'> | null): { interact: boolean; work: boolean } {
    if (!pad) return { interact: false, work: false };
    const buttons = kitchenPadButtons(pad);
    return {
        interact: pad.buttons[buttons.interact]?.pressed ?? false,
        work: pad.buttons[buttons.work]?.pressed ?? false,
    };
}
