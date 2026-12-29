import { LibGamepadButton, libGamepadDeviceFamily } from '@singularity/ngx-ui';
import { PAD_STICK } from '../../../shared/config/input-bindings.config';

/**
 * Which maker's printing a text prompt names a pad button in.
 *
 * ngx-ui's `LibGamepadDeviceFamily` has a fourth, `generic`, for a pad of
 * unknown make; its drawn glyph is a position diamond, which text cannot
 * be. A text prompt names such a pad (and the touch deck) the Xbox way,
 * which is what every prompt said before families existed.
 */
export type PadFamily = 'xbox' | 'playstation' | 'nintendo';

/** Every family, for specs and tables that sweep them. */
export const PAD_FAMILIES: readonly PadFamily[] = ['xbox', 'playstation', 'nintendo'];

/**
 * The family a `Gamepad.id` names: ngx-ui's detection (vendor id first,
 * then the product name), the same one `<lib-game-glyph>` draws by, with
 * an unknown pad read as Xbox.
 */
export function padFamilyOf(id: string): PadFamily {
    const family = libGamepadDeviceFamily(id);
    return family === 'generic' ? 'xbox' : family;
}

const B = LibGamepadButton;

/** The buttons that read the same on every pad. */
const SHARED_GLYPHS: Readonly<Record<number, string>> = {
    [B.DPAD_UP]: '↑', [B.DPAD_DOWN]: '↓', [B.DPAD_LEFT]: '←', [B.DPAD_RIGHT]: '→',
    [PAD_STICK.RIGHT_LEFT]: 'R←', [PAD_STICK.RIGHT_RIGHT]: 'R→', [PAD_STICK.RIGHT_UP]: 'R↑', [PAD_STICK.RIGHT_DOWN]: 'R↓',
};

/**
 * What each family prints, by W3C standard-mapping index. The index is the
 * button's POSITION, so a Nintendo pad's bottom face button (index 0,
 * `LibGamepadButton.A`) is its B, and its right one its A.
 */
const FAMILY_GLYPHS: Readonly<Record<PadFamily, Readonly<Record<number, string>>>> = {
    xbox: {
        [B.A]: 'Ⓐ', [B.B]: 'Ⓑ', [B.X]: 'Ⓧ', [B.Y]: 'Ⓨ',
        [B.LB]: 'LB', [B.RB]: 'RB', [B.LT]: 'LT', [B.RT]: 'RT',
        [B.SELECT]: 'SELECT', [B.START]: 'START', [B.L3]: 'L3', [B.R3]: 'R3',
    },
    playstation: {
        [B.A]: '✕', [B.B]: '○', [B.X]: '□', [B.Y]: '△',
        [B.LB]: 'L1', [B.RB]: 'R1', [B.LT]: 'L2', [B.RT]: 'R2',
        [B.SELECT]: 'CREATE', [B.START]: 'OPTIONS', [B.L3]: 'L3', [B.R3]: 'R3',
    },
    nintendo: {
        [B.A]: 'Ⓑ', [B.B]: 'Ⓐ', [B.X]: 'Ⓨ', [B.Y]: 'Ⓧ',
        [B.LB]: 'L', [B.RB]: 'R', [B.LT]: 'ZL', [B.RT]: 'ZR',
        [B.SELECT]: '−', [B.START]: '+', [B.L3]: 'LS', [B.R3]: 'RS',
    },
};

/**
 * A pad button as text, for canvas prompts and Angular hints alike, in the
 * printing of `family` (Xbox when the caller has no pad to go by). An index
 * no table names shows its 1-based number.
 *
 * What this returns is drawn, not spoken: `✕` or `Ⓐ` read aloud is a symbol's
 * name. A screen-reader hint names the button with `padButtonName`
 * (`shared/lib/controls-labels`).
 */
export function padGlyph(button: number, family: PadFamily = 'xbox'): string {
    return FAMILY_GLYPHS[family][button] ?? SHARED_GLYPHS[button] ?? `#${button + 1}`;
}
