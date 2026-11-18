import type { InputDevice } from '../../../../../core/services/input/input-device.service';
import { padGlyph } from '../../../../../core/services/input/input-device.service';
import { padFamilyOf } from '../../../../../core/services/input/pad-glyphs';
import { KITCHEN_KEYS, TOUCH_PAD_ID, kitchenPadButtons } from '../../input/kitchen-bindings';
import type { PromptVerb } from './prompt-model';

/**
 * A verb → the player's own glyph for it (doc 45 §16.3), from the same two
 * places the input reads: `KITCHEN_KEYS` for the keyboard and
 * `kitchenPadButtons` for a pad or the touch deck, drawn with the app's
 * `padGlyph` — the source every other canvas prompt and the home editor's
 * legend use. The device is `InputDeviceService`'s: the one the player last
 * touched, so a pad player sees Ⓧ (□ on a PlayStation pad, Ⓨ on a Nintendo
 * one: `padFamilyOf` the pad's id) and a touch player the deck's Ⓑ.
 *
 * Key names other than a letter come back as an i18n key (`space`), which
 * the view resolves — "Space" is a word.
 */
export function promptGlyph(
    verb: PromptVerb,
    device: InputDevice,
    pad: Pick<Gamepad, 'id'> | null,
): { text: string } | { key: string } {
    if (device === 'keyboard') {
        const name = KITCHEN_KEYS[verb];
        return name.length === 1 ? { text: name } : { key: `story.restaurant.prompt.key.${name.toLowerCase()}` };
    }
    const deck = device === 'touch' || pad?.id === TOUCH_PAD_ID;
    const buttons = kitchenPadButtons(deck ? { id: TOUCH_PAD_ID } : pad);
    return { text: padGlyph(buttons[verb], deck || !pad ? 'xbox' : padFamilyOf(pad.id)) };
}
