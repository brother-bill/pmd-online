import { LibGamepadButton } from '@singularity/ngx-ui';
import type { DialogPageInputService } from '../app/core/services/input/dialog-page-input.service';

/** A button as a pad reports it: its travel and the browser's own bit. */
export interface FakeButton {
    value: number;
    pressed: boolean;
}

/**
 * A synthetic W3C `Gamepad` — jsdom has no Gamepad API, and these are the
 * only fields any reader in this app looks at. A bare number is a digital
 * press (`value` = that number, `pressed` = it is above zero); an object says
 * both halves separately, which is how a spec states a trigger whose
 * `pressed` bit disagrees with its travel.
 */
export function fakeGamepad(
    buttons: Readonly<Record<number, number | FakeButton>> = {},
    { index = 0, mapping = 'standard' }: { index?: number; mapping?: GamepadMappingType } = {},
): Gamepad {
    const list = Array.from({ length: 17 }, (_, i): FakeButton => {
        const state = buttons[i];
        if (state === undefined) return { value: 0, pressed: false };
        return typeof state === 'number' ? { value: state, pressed: state > 0 } : state;
    });
    return {
        id: 'fake-pad',
        index,
        connected: true,
        mapping,
        timestamp: 0,
        axes: [0, 0, 0, 0],
        buttons: list.map(b => ({ ...b, touched: b.pressed })),
    } as unknown as Gamepad;
}

/** One full pull and release of LT (-1) or RT (+1): exactly one page turn. */
export function pullPageTrigger(pages: DialogPageInputService, direction: 1 | -1): void {
    const trigger = direction === 1 ? LibGamepadButton.RT : LibGamepadButton.LT;
    pages.sample(fakeGamepad({ [trigger]: 1 }), 0);
    pages.sample(fakeGamepad(), 0);
}
