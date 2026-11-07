import { ChangeDetectionStrategy, Component, computed, inject, input } from '@angular/core';
import { LibGamepadButton } from '@singularity/ngx-ui';
import { InputDeviceService, type InputDevice } from '../../../core/services/input/input-device.service';

/** The face buttons' standard-layout colours, by button (the pad's own print). */
const FACE_TONE: Readonly<Record<number, 'a' | 'b' | 'x' | 'y'>> = {
    [LibGamepadButton.A]: 'a',
    [LibGamepadButton.B]: 'b',
    [LibGamepadButton.X]: 'x',
    [LibGamepadButton.Y]: 'y',
};

/** Short pad labels: what is printed on the button itself. */
const PAD_LABEL: Readonly<Record<number, string>> = {
    [LibGamepadButton.A]: 'A',
    [LibGamepadButton.B]: 'B',
    [LibGamepadButton.X]: 'X',
    [LibGamepadButton.Y]: 'Y',
    [LibGamepadButton.LB]: 'LB',
    [LibGamepadButton.RB]: 'RB',
    [LibGamepadButton.LT]: 'LT',
    [LibGamepadButton.RT]: 'RT',
    [LibGamepadButton.SELECT]: 'SELECT',
    [LibGamepadButton.START]: 'START',
    [LibGamepadButton.L3]: 'L3',
    [LibGamepadButton.R3]: 'R3',
    [LibGamepadButton.DPAD_UP]: '↑',
    [LibGamepadButton.DPAD_DOWN]: '↓',
    [LibGamepadButton.DPAD_LEFT]: '←',
    [LibGamepadButton.DPAD_RIGHT]: '→',
};

/**
 * Short key-cap prints for the named keys, matching
 * `InputDeviceService.shortcut` (a cap reading "PageUp" would be twice the
 * width of the "PgUp" every prompt sentence says).
 */
const KEY_LABEL: Readonly<Record<string, string>> = {
    arrowup: '↑',
    arrowdown: '↓',
    arrowleft: '←',
    arrowright: '→',
    enter: 'Enter',
    escape: 'Esc',
    backspace: 'Backspace',
    space: 'Space',
    ' ': 'Space',
    pageup: 'PgUp',
    pagedown: 'PgDn',
    delete: 'Del',
};

/** What one glyph draws: a key cap, a pad button, or nothing. */
export interface InputGlyphView {
    readonly kind: 'key' | 'pad' | 'none';
    readonly label: string;
    /** `face` is round (A/B/X/Y), `pill` a shoulder or system button. */
    readonly shape: 'cap' | 'face' | 'pill';
    readonly tone: 'a' | 'b' | 'x' | 'y' | null;
}

/**
 * The glyph for the active device (pure, for specs): the keyboard's first
 * bound key as a cap, the pad's first bound button as its own print, and
 * nothing on touch, where the control itself is the thing you press.
 */
export function inputGlyphView(device: InputDevice, keys: readonly string[], buttons: readonly number[]): InputGlyphView {
    if (device === 'gamepad' && buttons.length > 0) {
        const button = buttons[0];
        const tone = FACE_TONE[button] ?? null;
        return { kind: 'pad', label: PAD_LABEL[button] ?? `#${button + 1}`, shape: tone ? 'face' : 'pill', tone };
    }
    if (device === 'keyboard' && keys.length > 0) {
        const key = keys[0];
        const label = KEY_LABEL[key.toLowerCase()] ?? (key.length === 1 ? key.toUpperCase() : key);
        return { kind: 'key', label, shape: 'cap', tone: null };
    }
    return { kind: 'none', label: '', shape: 'cap', tone: null };
}

/**
 * The input hint beside a HUD control (owner 2026-11-03: "showing the input
 * control that activates it too would be nice … Need to come up with nice
 * looking input button logos/ui"): a keyboard key cap while the player is on
 * keys and mouse, the pad's own button (Y in yellow, A in green, …, a
 * shoulder as a pill) once they pick up a pad, and nothing on touch. It
 * follows `InputDeviceService`, so it switches the moment the player does.
 *
 * Decorative (`aria-hidden`): the control it sits on names its key in its
 * accessible name or `aria-keyshortcuts`, which is where a screen reader
 * gets it. Sized in `em`, so it takes the size of the words beside it.
 */
@Component({
    selector: 'app-input-glyph',
    standalone: true,
    changeDetection: ChangeDetectionStrategy.OnPush,
    host: {
        'aria-hidden': 'true',
        '[class.empty]': "view().kind === 'none'",
        '[attr.data-kind]': 'view().kind',
    },
    template: `
        @if (view(); as glyph) {
        @if (glyph.kind !== 'none') {
        <span class="glyph" [attr.data-shape]="glyph.shape" [attr.data-tone]="glyph.tone">{{ glyph.label }}</span>
        }
        }
    `,
    styles: [
        `
            :host {
                display: inline-flex;
                align-items: center;
                flex: none;
                line-height: 1;
            }

            :host(.empty) {
                display: none;
            }

            .glyph {
                display: inline-flex;
                align-items: center;
                justify-content: center;
                box-sizing: border-box;
                min-width: 1.6em;
                height: 1.6em;
                padding: 0 0.35em;
                font-family: var(--font-family-base, 'Pokemon-MD', sans-serif);
                font-size: max(var(--ui-text-floor, 0px), 0.85em);
                font-weight: bold;
                white-space: nowrap;
            }

            /* A key cap: a light cap with a deeper bottom edge, so it reads
               as a key you press rather than a label. */
            .glyph[data-shape='cap'] {
                border-radius: 0.3em;
                background: linear-gradient(180deg, #f4f7ff 0%, #d4dcef 100%);
                border: 1px solid #8c97b8;
                box-shadow: 0 0.15em 0 #6c7799;
                color: #172040;
            }

            /* A face button: round, the pad's own colour, dark letter. */
            .glyph[data-shape='face'] {
                width: 1.6em;
                padding: 0;
                border-radius: 50%;
                border: 1px solid rgba(0, 0, 0, 0.45);
                box-shadow: 0 0.12em 0 rgba(0, 0, 0, 0.45);
                color: #101010;
            }

            .glyph[data-tone='a'] {
                background: #5fd36b;
            }

            .glyph[data-tone='b'] {
                background: #ff7a6b;
            }

            .glyph[data-tone='x'] {
                background: #6fb2ff;
            }

            .glyph[data-tone='y'] {
                background: #ffd24a;
            }

            /* A shoulder or system button: a dark pill with light print. */
            .glyph[data-shape='pill'] {
                border-radius: 999px;
                background: #20283f;
                border: 1px solid #8c97b8;
                color: #ffffff;
            }
        `,
    ],
})
export class InputGlyphComponent {
    private readonly device = inject(InputDeviceService);

    /** Keyboard key tokens, as the bindings name them ("z", "f6"). */
    readonly keys = input<readonly string[]>([]);
    /** Pad buttons (`LibGamepadButton`). */
    readonly buttons = input<readonly number[]>([]);

    protected readonly view = computed(() => inputGlyphView(this.device.device(), this.keys(), this.buttons()));
}
